/**
 * In-app backup.
 *
 * `VACUUM INTO` gives a consistent snapshot without blocking writers (it reads
 * through WAL), and the uploads tree is added around it. The archive is a
 * `.tar.gz` plus a `manifest.json`, kept on the `BACKUP_DIR` volume and rotated.
 *
 * The snapshot is taken on a *separate read-only connection* so the app's shared
 * connection is not held during the copy. `tar` runs as a child process, which
 * matters because the SQLite driver is synchronous: a big synchronous copy would
 * stall every request on the event loop.
 */

import { Worker } from "node:worker_threads";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
	closeSync,
	createReadStream,
	existsSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { getEnv } from "@/lib/env.server";
import { timestampForFilename } from "./clock";

const execFileAsync = promisify(execFile);

export interface BackupResult {
	archive: string;
	bytes: number;
	sha256: string;
	dbBytes: number;
	uploadFiles: number;
	/** Upload paths the snapshot's rows reference, for the coherence check. */
	referencedFiles: number;
	pruned: number;
}

export function backupDirectory(): string {
	return process.env.BACKUP_DIR?.trim() || "/app/backups";
}

export function backupKeep(): number {
	const parsed = Number.parseInt(process.env.BACKUP_KEEP ?? "", 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : 14;
}

/** Archives are environment-prefixed so two environments can share a volume. */
export function backupPrefix(): string {
	const env = (process.env.DEPLOY_ENV || "unknown").trim().toLowerCase() || "unknown";
	return `ieee-${env}`;
}

function listBackups(): string[] {
	const dir = backupDirectory();
	if (!existsSync(dir)) return [];
	const prefix = `${backupPrefix()}-`;
	return readdirSync(dir)
		.filter((name) => name.startsWith(prefix) && name.endsWith(".tar.gz"))
		.sort();
}

/** mtime of the newest archive for this environment, or 0. */
export function latestBackupMs(): number {
	const files = listBackups();
	if (!files.length) return 0;
	const newest = files[files.length - 1] as string;
	try {
		return statSync(join(backupDirectory(), newest)).mtimeMs;
	} catch {
		return 0;
	}
}

interface Snapshot {
	dbBytes: number;
	uploadFiles: number;
	referencedFiles: number;
	schemaVersion: string;
	tables: number;
	uploadsEntry: string;
}

// Use a standalone Node entry so the worker never boots SSR or its scheduler.
function snapshotDatabase(dbPath: string, snapshot: string, uploads: string): Promise<Snapshot> {
	return new Promise((accept, reject) => {
		const worker = new Worker(resolve("src/server/jobs/backup-worker.mjs"), {
			workerData: { dbPath, snapshot, uploads },
			execArgv: [],
		});
		let result: Snapshot | undefined;
		worker.once("message", (value: Snapshot) => { result = value; });
		worker.once("error", reject);
		worker.once("exit", (code) => {
			if (code === 0 && result) accept(result);
			else reject(new Error(`Backup worker exited without a snapshot (code ${code})`));
		});
	});
}

async function sha256File(path: string): Promise<string> {
	const hash = createHash("sha256");
	await new Promise<void>((resolve, reject) => {
		const stream = createReadStream(path);
		stream.on("data", (chunk) => hash.update(chunk));
		stream.on("error", reject);
		stream.on("end", () => resolve());
	});
	return hash.digest("hex");
}

const BACKUP_LOCK_STALE_MS = 60 * 60 * 1000;

function acquireBackupLock(directory: string): () => void {
	const lockPath = join(directory, ".backup.lock");
	for (let attempt = 0; attempt < 2; attempt += 1) {
		try {
			const fd = openSync(lockPath, "wx");
			writeFileSync(fd, `${process.pid}\n${new Date().toISOString()}\n`);
			closeSync(fd);
			return () => {
				rmSync(lockPath, { force: true });
			};
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			try {
				const stat = statSync(lockPath);
				if (Date.now() - stat.mtimeMs > BACKUP_LOCK_STALE_MS) {
					rmSync(lockPath, { force: true });
					continue;
				}
				const owner = readFileSync(lockPath, "utf8").split("\n")[0]?.trim();
				throw new Error(`another backup is already running (lock ${lockPath}, pid ${owner || "unknown"})`);
			} catch (inner) {
				if ((inner as NodeJS.ErrnoException).code === "ENOENT") continue;
				throw inner;
			}
		}
	}
	throw new Error(`could not acquire backup lock at ${lockPath}`);
}

/**
 * Take one backup and rotate older archives for this environment.
 *
 * Throws on any failure (concurrent backup lock, unwritable directory,
 * integrity check, tar) so the scheduler can record it and retry later rather
 * than silently writing nothing.
 */
export async function runBackup(): Promise<BackupResult> {
	const env = getEnv();
	const dbPath = env.SQLITE_PATH;
	if (!existsSync(dbPath)) throw new Error(`database not found: ${dbPath}`);

	const directory = backupDirectory();
	mkdirSync(directory, { recursive: true });
	const releaseLock = acquireBackupLock(directory);

	const temp = mkdtempSync(join(tmpdir(), "ieee-backup-"));
	try {
		const snapshot = join(temp, "portal.db");

		const { dbBytes, uploadFiles, referencedFiles, schemaVersion, tables, uploadsEntry } =
			await snapshotDatabase(dbPath, snapshot, env.UPLOADS_DIR);
		writeFileSync(
			join(temp, "manifest.json"),
			JSON.stringify(
				{
					createdAt: new Date().toISOString(),
					deployEnv: process.env.DEPLOY_ENV ?? "",
					database: "portal.db",
					dbBytes,
					schemaVersion,
					tables,
					uploadsEntry,
					uploadFiles,
					// Rows the snapshot says point at an upload. A restore compares
					// this with the uploads tree it extracted; see backup-verify.ts.
					referencedFiles,
				},
				null,
				2,
			),
		);

		const archive = join(directory, `${backupPrefix()}-${timestampForFilename(Date.now())}.tar.gz`);

		// One `-C` only: BusyBox tar (the Alpine runtime) applies a second `-C`
		// after the file operands as a literal name and fails. The uploads tree is
		// staged as a symlink inside the temp directory and `-h` dereferences it,
		// so the archive still has a top-level `uploads/` entry. GNU tar behaves
		// the same way, which is what the host rehearsal runs.
		const args = ["-czhf", archive, "-C", temp, "portal.db", "manifest.json"];
		if (existsSync(env.UPLOADS_DIR)) {
			symlinkSync(env.UPLOADS_DIR, join(temp, "uploads"), "dir");
			args.push("uploads");
		}
		try {
			await execFileAsync("tar", args, { maxBuffer: 4 * 1024 * 1024 });
		} catch (error) {
			// Never leave a half-written archive behind: rotation would keep it.
			rmSync(archive, { force: true });
			throw error;
		}

		const bytes = statSync(archive).size;
		const sha256 = await sha256File(archive);

		const keep = backupKeep();
		const files = listBackups();
		const excess = files.slice(0, Math.max(0, files.length - keep));
		for (const name of excess) rmSync(join(directory, name), { force: true });

		return { archive, bytes, sha256, dbBytes, uploadFiles, referencedFiles, pruned: excess.length };
	} finally {
		rmSync(temp, { recursive: true, force: true });
		releaseLock();
	}
}
