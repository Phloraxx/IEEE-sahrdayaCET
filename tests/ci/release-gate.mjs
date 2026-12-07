/**
 * The release gate, end to end, on a host.
 *
 *   1. build the app (`bun run build`, unless RELEASE_GATE_SKIP_BUILD=1 for when
 *      the caller already built it — CI does, in an earlier step);
 *   2. seed a synthetic database with `tests/ci/seed.mjs`;
 *   3. start a fake Google token/userinfo provider on loopback;
 *   4. start the compiled server on loopback with every provider faked and the
 *      job runner off, preloading `tests/ci/release-gate-preload.mjs` so the
 *      app's own `fetch` calls reach the fake provider;
 *   5. run the two `release-gate-*.e2e.ts` specs (HTTP contract + browser);
 *   6. stop everything and delete the gate database.
 *
 * Deliberately not the whole Playwright suite: that needs staging fixtures and
 * real OAuth, and it stays documented as a local, manually-run suite. This
 * script is the deterministic, self-contained subset a release is gated on.
 *
 * Safety: loopback only; a temporary data directory; the seed refuses any path
 * that is not named `release-gate*.sqlite`; nothing reads an environment file,
 * a backup or a production volume.
 */

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
// Locally the host Bun may be older than the CI pin; when this script runs under
// 1.4.5 (CI, or `npx bun@1.4.5 tests/ci/release-gate.mjs`), reuse that binary so
// child processes run the same version. Nothing is downloaded here.
const hostBunIsPinned = /^1\.4\.5/.test(process.versions.bun || "");
const bun = process.env.RELEASE_GATE_BUN || (hostBunIsPinned ? process.execPath : "bun");
if (!/^1\.4\.5/.test(process.versions.bun || "") && !process.env.RELEASE_GATE_BUN) {
	console.warn(
		`[release-gate] host bun is ${process.versions.bun}; CI pins 1.4.5. ` +
			"Run `npx bun@1.4.5 tests/ci/release-gate.mjs` (or set RELEASE_GATE_BUN) to match CI.",
	);
}
const port = Number(process.env.RELEASE_GATE_PORT || 3210);
const appUrl = `http://127.0.0.1:${port}`;
const providerPort = Number(process.env.RELEASE_GATE_PROVIDER_PORT || 0) || undefined;
const dataDir = process.env.RELEASE_GATE_DATA_DIR?.trim() || mkdtempSync(join(tmpdir(), "release-gate-"));
const keepData = process.env.RELEASE_GATE_KEEP === "1" || Boolean(process.env.RELEASE_GATE_DATA_DIR);

function log(message) {
	console.log(`[release-gate] ${message}`);
}

function child(command, args, env, capture = false) {
	let output = "";
	const proc = spawn(command, args, {
		cwd: root,
		env: { ...process.env, ...env },
		stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
	});
	if (capture) {
		proc.stdout.on("data", (chunk) => {
			output += chunk.toString();
			process.stdout.write(chunk);
		});
	}
	const done = new Promise((resolveDone, reject) => {
		proc.on("error", reject);
		proc.on("exit", (code, signal) => {
			if (code === 0) resolveDone(output);
			else reject(new Error(`${command} ${args.join(" ")} exited ${code ?? signal}`));
		});
	});
	return { proc, done };
}

async function waitForHealth(url, timeoutMs) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			if ((await fetch(`${url}/healthz`)).ok) return;
		} catch {
			// not listening yet
		}
		await new Promise((resolveWait) => setTimeout(resolveWait, 250));
	}
	throw new Error(`${url}/healthz did not become healthy within ${timeoutMs} ms`);
}

/** The identity the fake provider returns for a successful exchange. */
const providerIdentity = {
	sub: "release-gate-provider-subject",
	email: "provider-user@example.test",
	email_verified: true,
	name: "Release Gate Provider User",
};

const PAYGATE_API_KEY = "release-gate-paygate-api-key-0123456789abcdef";
const PAYGATE_WEBHOOK_SECRET = "release-gate-webhook-secret-0123456789abcdef";
const paygatePayments = new Map();
const paygateByIdempotency = new Map();
let paygateSeq = 0;

function readProviderBody(request) {
	return new Promise((resolveBody) => {
		const chunks = [];
		request.on("data", (c) => chunks.push(c));
		request.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
	});
}

const fakeProvider = createServer(async (request, response) => {
	const urlPath = (request.url || "/").split("?")[0];
	if (request.method === "POST" && urlPath === "/token") {
		await readProviderBody(request);
		response.writeHead(200, { "Content-Type": "application/json" });
		response.end(JSON.stringify({ access_token: "release-gate-access-token", id_token: null }));
		return;
	}
	if (request.method === "GET" && urlPath === "/userinfo") {
		if (request.headers.authorization !== "Bearer release-gate-access-token") {
			response.writeHead(401, { "Content-Type": "application/json" });
			response.end(JSON.stringify({ error: "unauthorized" }));
			return;
		}
		response.writeHead(200, { "Content-Type": "application/json" });
		response.end(JSON.stringify(providerIdentity));
		return;
	}
	if (request.method === "POST" && urlPath === "/v1/payments") {
		if (request.headers["x-api-key"] !== PAYGATE_API_KEY && request.headers.authorization !== `Bearer ${PAYGATE_API_KEY}`) {
			response.writeHead(401, { "Content-Type": "application/json" });
			response.end(JSON.stringify({ error: { code: "unauthorized", message: "bad key" } }));
			return;
		}
		const idem = String(request.headers["idempotency-key"] || "");
		const existing = idem ? paygateByIdempotency.get(idem) : null;
		if (existing) {
			response.writeHead(200, { "Content-Type": "application/json" });
			response.end(JSON.stringify(existing));
			return;
		}
		const raw = await readProviderBody(request);
		const body = JSON.parse(raw || "{}");
		const amount = Number(body.amount || 0);
		paygateSeq += 1;
		const id = `pg_rg_${paygateSeq}`;
		const nowIso = new Date().toISOString();
		const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
		const payment = {
			id,
			status: "pending",
			requested_amount: `${amount.toFixed(2)}`,
			payable_amount: `${amount}.37`,
			external_id: String(body.external_id || ""),
			metadata: body.metadata || {},
			transaction_note: `PayGate ${id}`,
			upi_uri: `upi://pay?pa=ieee@upi&pn=IEEE&am=${amount}.37&tr=${id}`,
			expires_at: expiresAt,
			created_at: nowIso,
			paid_at: "",
		};
		paygatePayments.set(id, payment);
		if (idem) paygateByIdempotency.set(idem, payment);
		response.writeHead(201, { "Content-Type": "application/json" });
		response.end(JSON.stringify(payment));
		return;
	}
	if (request.method === "GET" && urlPath.startsWith("/v1/payments/")) {
		const id = decodeURIComponent(urlPath.slice("/v1/payments/".length));
		const payment = paygatePayments.get(id);
		if (!payment) {
			response.writeHead(404, { "Content-Type": "application/json" });
			response.end(JSON.stringify({ error: { code: "not_found", message: "not found" } }));
			return;
		}
		response.writeHead(200, { "Content-Type": "application/json" });
		response.end(JSON.stringify(payment));
		return;
	}
	if (request.method === "POST" && urlPath.startsWith("/__test/mark-paid/")) {
		const id = decodeURIComponent(urlPath.slice("/__test/mark-paid/".length));
		const payment = paygatePayments.get(id);
		if (!payment) {
			response.writeHead(404, { "Content-Type": "application/json" });
			response.end(JSON.stringify({ error: "not_found" }));
			return;
		}
		payment.status = "paid";
		payment.paid_at = new Date().toISOString();
		response.writeHead(200, { "Content-Type": "application/json" });
		response.end(JSON.stringify(payment));
		return;
	}
	response.writeHead(404, { "Content-Type": "application/json" });
	response.end(JSON.stringify({ error: "not found" }));
});

let app = null;
let providerListening = false;
let ok = false;

try {
	if (process.env.RELEASE_GATE_SKIP_BUILD === "1") {
		log("using the existing build/");
	} else {
		log("building the app");
		await child(bun, ["run", "build"], {}).done;
	}

	log(`seeding into ${dataDir}`);
	const seedOutput = await child(bun, ["tests/ci/seed.mjs"], { RELEASE_GATE_DATA_DIR: dataDir }, true).done;
	const dbPath = /RELEASE_GATE_SQLITE_PATH=(.+)/.exec(seedOutput)?.[1]?.trim();
	if (!dbPath) throw new Error("tests/ci/seed.mjs did not print RELEASE_GATE_SQLITE_PATH");
	// The app creates a missing database on boot, so an unseeded start would come
	// up healthy and empty. Fail here instead, before the app is spawned.
	await child(bun, ["tests/ci/assert-seeded.mjs", dbPath], {}, true).done;

	await new Promise((resolveListen, reject) => {
		fakeProvider.once("error", reject);
		fakeProvider.listen(providerPort ?? 0, "127.0.0.1", resolveListen);
	});
	providerListening = true;
	const providerOrigin = `http://127.0.0.1:${fakeProvider.address().port}`;
	log(`fake Google token/userinfo provider on ${providerOrigin}`);

	// The seed is asserted before the app is started, so it already covers the
	// "missing database" case here. This is the same file the gate spec reads.
	const buildInfoPath = resolve(root, "build", "build-info.json");

	const env = {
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
		RELEASE_GATE_PROVIDER_ORIGIN: providerOrigin,
		MAIL_DELIVERY_MODE: "disabled",
		JOBS_ENABLED: "0",
		PAYGATE_URL: providerOrigin,
		PAYGATE_API_KEY: PAYGATE_API_KEY,
		PAYGATE_WEBHOOK_SECRET: PAYGATE_WEBHOOK_SECRET,
		PAYGATE_SANDBOX: "1",
		PAYGATE_STATUS_READ: "1",
		RENDER_CACHE_TTL_SECONDS: "0",
	};

	log(`starting the compiled app on ${appUrl} (provenance: ${buildInfoPath})`);
	app = child(
		process.env.RELEASE_GATE_NODE || "node",
		["--import", "./tests/ci/release-gate-preload.mjs", "./node_modules/@react-router/serve/bin.js", "./build/server/index.js"],
		env,
	);
	app.proc.on("exit", (code, signal) => {
		if (!ok) console.error(`[release-gate] app exited early (${code ?? signal})`);
	});

	await waitForHealth(appUrl, 90_000);
	log("app is healthy; running the release-gate specs");

	await child(
		bun,
		// No file arguments: the dedicated config's testMatch picks exactly the
		// two gate specs. Passing paths here is fragile (Playwright resolves them
		// as regular expressions against the test dir).
		["x", "playwright", "test", "--config", "playwright.release-gate.config.ts"],
		{
			RELEASE_GATE: "1",
			RELEASE_GATE_APP_URL: appUrl,
			RELEASE_GATE_SQLITE_PATH: dbPath,
			RELEASE_GATE_DATA_DIR: dataDir,
			RELEASE_GATE_PROVIDER_ORIGIN: providerOrigin,
			RELEASE_GATE_WEBHOOK_SECRET: PAYGATE_WEBHOOK_SECRET,
			// When CI built the image inputs, the gate also proves they landed.
			RELEASE_GATE_EXPECT_TREE: process.env.GIT_TREE || "",
			RELEASE_GATE_EXPECT_COMMIT: process.env.GIT_COMMIT || "",
			CI: process.env.CI || "",
		},
	).done;

	ok = true;
	log("release gate passed");
} catch (error) {
	console.error(`[release-gate] FAILED: ${error instanceof Error ? error.message : String(error)}`);
} finally {
	if (app && !app.proc.killed) app.proc.kill("SIGTERM");
	if (providerListening) await new Promise((resolveClose) => fakeProvider.close(resolveClose));
	if (keepData) log(`gate data kept at ${dataDir}`);
	else rmSync(dataDir, { recursive: true, force: true });
}

process.exit(ok ? 0 : 1);
