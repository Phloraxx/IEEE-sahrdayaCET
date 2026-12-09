/**
 * Boot the compiled app on loopback against a seeded gate database and fetch a
 * path as a chosen persona. A debugging aid for the audit work; not part of the
 * release gate.
 *
 *   node scripts/audit/probe.mjs /admin/data-health [email]
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { providerEnv, startFakeProviders } from "../../tests/ci/fake-providers.mjs";

const root = resolve(import.meta.dirname, "../..");
const target = process.argv[2] || "/";
const email = process.argv[3] || "admin@ci.example.test";
const port = 3412;
const appUrl = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "probe-"));

function run(command, args, env = {}, quiet = false) {
	return new Promise((resolveRun, reject) => {
		const proc = spawn(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: quiet ? ["ignore", "ignore", "inherit"] : "inherit" });
		proc.on("exit", (code) => (code === 0 ? resolveRun() : reject(new Error(`${args.join(" ")} ${code}`))));
	});
}

const seed = await new Promise((resolveSeed, reject) => {
	let out = "";
	const proc = spawn(process.execPath, ["tests/ci/seed.mjs"], { cwd: root, env: { ...process.env, RELEASE_GATE_DATA_DIR: dataDir }, stdio: ["ignore", "pipe", "inherit"] });
	proc.stdout.on("data", (c) => (out += c));
	proc.on("exit", (code) => (code === 0 ? resolveSeed(out) : reject(new Error("seed failed"))));
});
const dbPath = /RELEASE_GATE_SQLITE_PATH=(.+)/.exec(seed)?.[1]?.trim();
const db = new DatabaseSync(dbPath);
const user = db.prepare("SELECT id, email, role FROM users WHERE email = ?").get(email);
if (!user) {
	console.error(`no user ${email}`);
	process.exit(1);
}
const token = randomBytes(32).toString("base64url");
const now = new Date().toISOString();
db.prepare(
	`INSERT INTO sessions (id, user_id, token_hash, created_at, last_seen_at, expires_at, user_agent, ip_hash)
	 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
).run(`probe-${randomBytes(6).toString("hex")}`, user.id, createHash("sha256").update(token).digest("hex"), now, now, new Date(Date.now() + 86400e3).toISOString(), "probe", "probe");
db.close();

const provider = await startFakeProviders({ port: 0 });
const app = spawn("node", ["--import", "./tests/ci/release-gate-preload.mjs", "./node_modules/@react-router/serve/bin.js", "./build/server/index.js"], {
	cwd: root,
	stdio: ["ignore", "ignore", "inherit"],
	env: {
		...process.env,
		PORT: String(port),
		NODE_ENV: "test",
		DEPLOY_ENV: "test",
		SITE_URL: appUrl,
		APP_URL: appUrl,
		ALLOWED_ORIGINS: appUrl,
		SQLITE_PATH: dbPath,
		UPLOADS_DIR: join(dataDir, "uploads"),
		APP_SECRET: "release-gate-app-secret-0123456789abcdef",
		CERTIFICATE_RENDER_CAPABILITY_KEY: "release-gate-render-test-key-0123456789",
		CERTIFICATE_FONT_DIR: resolve(root, "tests/fixtures/fonts"),
		GOOGLE_CLIENT_ID: "release-gate.apps.example.test",
		GOOGLE_CLIENT_SECRET: "release-gate-not-a-real-secret",
		RELEASE_GATE_PROVIDER_ORIGIN: provider.origin,
		MAIL_DELIVERY_MODE: "disabled",
		JOBS_ENABLED: "0",
		...providerEnv(provider.origin),
		RENDER_CACHE_TTL_SECONDS: "0",
	},
});

try {
	for (let i = 0; i < 200; i += 1) {
		try {
			if ((await fetch(`${appUrl}/healthz`)).ok) break;
		} catch {
			/* not up */
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	const response = await fetch(new URL(target, appUrl), {
		headers: { Cookie: `__Host-ieee_session=${Buffer.from(JSON.stringify(token)).toString("base64")}` },
		redirect: "manual",
	});
	const body = await response.text();
	console.log(`\n=== ${target} as ${email} → ${response.status} ${response.headers.get("location") ?? ""}`);
	if (process.argv.includes("--html")) console.log(body.slice(0, 4000));
	else {
		const text = body.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
		console.log(text.slice(0, 1200));
	}
} finally {
	app.kill("SIGTERM");
	await provider.close();
	rmSync(dataDir, { recursive: true, force: true });
}
