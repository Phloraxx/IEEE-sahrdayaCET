import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase, query } from "@/lib/db.server";
import { runBackup } from "@/server/jobs/backup";
import { verifyArchive } from "@/server/jobs/backup-verify";

describe("Phase II backup locking, archive verification, and WAL checkpoint", () => {
	let rootDir = "";
	let dbPath = "";
	let uploadsDir = "";
	let backupDir = "";
	let prevEnv: Record<string, string | undefined> = {};

	beforeAll(async () => {
		rootDir = mkdtempSync(join(tmpdir(), "ieee-p2-rel-"));
		dbPath = join(rootDir, "portal.db");
		uploadsDir = join(rootDir, "uploads");
		backupDir = join(rootDir, "backups");
		mkdirSync(join(uploadsDir, "events", "evt-1"), { recursive: true });
		mkdirSync(backupDir, { recursive: true });
		writeFileSync(join(uploadsDir, "events", "evt-1", "banner.png"), "png-data");

		prevEnv = {
			SQLITE_PATH: process.env.SQLITE_PATH,
			UPLOADS_DIR: process.env.UPLOADS_DIR,
			BACKUP_DIR: process.env.BACKUP_DIR,
			DEPLOY_ENV: process.env.DEPLOY_ENV,
			APP_SECRET: process.env.APP_SECRET,
			GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
			GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
		};

		await closeDatabase();
		process.env.SQLITE_PATH = dbPath;
		process.env.UPLOADS_DIR = uploadsDir;
		process.env.BACKUP_DIR = backupDir;
		process.env.DEPLOY_ENV = "staging";
		process.env.APP_SECRET = "test-secret-that-is-at-least-32-bytes-long";
		process.env.GOOGLE_CLIENT_ID = "test";
		process.env.GOOGLE_CLIENT_SECRET = "test";

		await query(
			`INSERT INTO events (id, title, slug, date, status, banner)
			 VALUES ('evt-1', 'Backup Test Event', 'backup-test-event', '2027-01-01T00:00:00.000Z', 'published', 'banner.png')`,
		);
	});

	afterAll(async () => {
		await closeDatabase();
		for (const [key, value] of Object.entries(prevEnv)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		rmSync(rootDir, { recursive: true, force: true });
	});

	it("creates a verified backup archive and releases the backup lock", async () => {
		const result = await runBackup();
		expect(existsSync(result.archive)).toBe(true);
		expect(existsSync(join(backupDir, ".backup.lock"))).toBe(false);
		expect(result.referencedFiles).toBe(1);
		expect(result.uploadFiles).toBe(1);

		const verified = await verifyArchive({
			path: result.archive,
			format: "tar.gz",
			expectedSha256: result.sha256,
		});
		expect(verified.ok).toBe(true);
		expect(verified.hasManifest).toBe(true);
		expect(verified.uploadsFiles).toBe(1);
	});

	it("refuses concurrent backup runs while the backup lock is held", async () => {
		const lockPath = join(backupDir, ".backup.lock");
		writeFileSync(lockPath, "99999\n2026-12-07T00:00:00.000Z\n");
		try {
			await expect(runBackup()).rejects.toThrow(/another backup is already running/);
		} finally {
			rmSync(lockPath, { force: true });
		}
	});

	it("checkpoints WAL cleanly when closing the database", async () => {
		await query(
			`INSERT INTO events (id, title, slug, date, status)
			 VALUES ('evt-wal', 'WAL Test', 'wal-test', '2027-01-02T00:00:00.000Z', 'draft')`,
		);
		const walPath = `${dbPath}-wal`;
		// A write in WAL mode must leave a sidecar; asserting that first stops the
		// "it is gone, so it must be checkpointed" assertion from passing when it
		// never existed at all.
		expect(existsSync(walPath)).toBe(true);
		closeDatabase();
		expect(!existsSync(walPath) || statSync(walPath).size === 0).toBe(true);
	});
});
