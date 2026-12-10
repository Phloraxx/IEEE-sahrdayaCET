#!/usr/bin/env node
/**
 * Measures what the browser actually downloads for a public page.
 *
 * Boots the compiled app on loopback against a seeded synthetic database (the
 * same seed the release gate uses), requests a handful of URLs, and sums the
 * JavaScript, CSS and HTML each document asks for. No real provider, no real
 * mail, no production data.
 *
 *   node scripts/audit/measure-payload.mjs            # table
 *   node scripts/audit/measure-payload.mjs --json     # machine readable
 *   node scripts/audit/measure-payload.mjs --check    # fail past .metrics/payload-budgets.json
 *
 * Budgets are per-page total gzip (html+js+css) ceilings, set from a fresh
 * measurement with ~5% headroom (tightened from ~10.5% in the v2 perf audit
 * after re-measurement showed page-to-page variance of only a few bytes).
 * The release gate runs --check, so a chunk regression (e.g. framer-motion
 * creeping back onto a light page) fails the gate instead of a commit message.
 *
 * The numbers are lab measurements of one build on one machine. They are
 * comparable with each other, not with field Core Web Vitals.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { providerEnv, startFakeProviders } from "../../tests/ci/fake-providers.mjs";

const root = resolve(import.meta.dirname, "../..");
const port = Number(process.env.PAYLOAD_PORT || 3311);
const appUrl = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(join(tmpdir(), "payload-"));
const PAGES = (process.env.PAYLOAD_PAGES || "/,/events,/events/ci-release-gate-demo,/societies,/about,/pricing,/contact").split(",");

function child(command, args, env = {}, capture = false) {
	let output = "";
	// The app's own boot logging goes to the same stdout the JSON is written to,
	// so its output is piped and dropped rather than inherited.
	const proc = spawn(command, args, {
		cwd: root,
		env: { ...process.env, ...env },
		stdio: capture ? ["ignore", "pipe", "inherit"] : ["ignore", "ignore", "inherit"],
	});
	if (capture) proc.stdout.on("data", (chunk) => { output += chunk.toString(); });
	const done = new Promise((resolveDone, reject) => {
		proc.on("error", reject);
		proc.on("exit", (code, signal) => (code === 0 ? resolveDone(output) : reject(new Error(`${args.join(" ")} exited ${code ?? signal}`))));
	});
	return { proc, done };
}

async function waitForHealth(url, timeoutMs) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			if ((await fetch(`${url}/healthz`)).ok) return;
		} catch {
			/* not up yet */
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	throw new Error(`${url}/healthz did not become healthy`);
}

/** Every asset URL a document asks for: scripts, modulepreloads, stylesheets. */
function assetsIn(html) {
	const urls = new Set();
	for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) urls.add(match[1]);
	for (const match of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"[^>]*>/g)) urls.add(match[1]);
	for (const match of html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)) urls.add(match[1]);
	return [...urls];
}

const gzipCache = new Map();
async function gzipSize(url) {
	if (gzipCache.has(url)) return gzipCache.get(url);
	const response = await fetch(new URL(url, appUrl));
	const body = Buffer.from(await response.arrayBuffer());
	const size = gzipSync(body, { level: 9 }).length;
	gzipCache.set(url, size);
	return size;
}

let app = null;
let provider = null;
const result = { pages: {}, total: 0 };

try {
	await child(process.execPath, ["tests/ci/seed.mjs"], { RELEASE_GATE_DATA_DIR: dataDir }, true).done;
	const dbPath = join(dataDir, "release-gate.sqlite");
	provider = await startFakeProviders({ port: 0 });
	app = child("node", ["--import", "./tests/ci/release-gate-preload.mjs", "./server.mjs"], {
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
	});
	await waitForHealth(appUrl, 90_000);

	for (const page of PAGES) {
		const response = await fetch(new URL(page, appUrl));
		const html = await response.text();
		const assets = assetsIn(html);
		let jsRaw = 0;
		let jsGzip = 0;
		let cssGzip = 0;
		const js = [];
		for (const asset of assets) {
			const size = await gzipSize(asset);
			if (asset.endsWith(".css")) cssGzip += size;
			else {
				jsGzip += size;
				js.push({ asset, gzip: size });
			}
		}
		js.sort((a, b) => b.gzip - a.gzip);
		// Raw sizes of the same chunks, for the "decoded" number.
		for (const entry of js) {
			const responseAsset = await fetch(new URL(entry.asset, appUrl));
			jsRaw += Buffer.from(await responseAsset.arrayBuffer()).length;
		}
		result.pages[page] = {
			status: response.status,
			htmlGzip: gzipSync(Buffer.from(html), { level: 9 }).length,
			htmlBytes: Buffer.byteLength(html),
			jsGzip,
			jsRaw,
			cssGzip,
			chunkCount: js.length,
			topChunks: js.slice(0, 6),
		};
	}

	if (process.argv.includes("--check")) {
		const budgets = JSON.parse(readFileSync(resolve(root, ".metrics", "payload-budgets.json"), "utf8")).pages;
		const failures = [];
		for (const [page, m] of Object.entries(result.pages)) {
			const total = m.htmlGzip + m.jsGzip + m.cssGzip;
			const budget = budgets[page]?.totalGzipMax;
			if (m.status !== 200) failures.push(`${page}: status ${m.status}`);
			else if (budget === undefined) failures.push(`${page}: no budget in .metrics/payload-budgets.json`);
			else if (total > budget) failures.push(`${page}: ${total} gz > budget ${budget}`);
			else console.log(`[payload] ${page}: ${total} gz within budget ${budget}`);
		}
		if (failures.length) throw new Error(`payload budget failures:\n${failures.join("\n")}`);
	}

	if (process.argv.includes("--json")) {
		process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
	} else {
		console.log("page                 status  html gz  js gz   js raw   css gz  chunks");
		for (const [page, m] of Object.entries(result.pages)) {
			console.log(
				`${page.padEnd(20)} ${String(m.status).padStart(6)} ${String(m.htmlGzip).padStart(8)} ${String(m.jsGzip).padStart(7)} ${String(m.jsRaw).padStart(8)} ${String(m.cssGzip).padStart(8)} ${String(m.chunkCount).padStart(7)}`,
			);
			for (const chunk of m.topChunks.slice(0, 4)) {
				console.log(`  ${String(chunk.gzip).padStart(6)} gz  ${chunk.asset.replace(/^.*\/assets\//, "")}`);
			}
		}
	}
} finally {
	if (app && !app.proc.killed) app.proc.kill("SIGTERM");
	if (provider) await provider.close();
	rmSync(dataDir, { recursive: true, force: true });
}
