import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
	clean,
	isValidEmail,
	MailDeliveryBlockedError,
	normalizeEmail,
	prepare,
	resolveDelivery,
} from "@/server/mail/policy";
import { clientKey, proxyTrustEnabled } from "@/server/http/rate-limit";

const MAIL_KEYS = ["DEPLOY_ENV", "MAIL_DELIVERY_MODE", "MAIL_ALLOWLIST", "MAIL_REDIRECT_TO"] as const;
const savedMail = Object.fromEntries(MAIL_KEYS.map((k) => [k, process.env[k]]));
const savedProxy = process.env.TRUST_PROXY;
const savedNodeEnv = process.env.NODE_ENV;
const savedDeployEnv = process.env.DEPLOY_ENV;

afterEach(() => {
	for (const k of MAIL_KEYS) {
		const v = savedMail[k];
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
	if (savedProxy === undefined) delete process.env.TRUST_PROXY;
	else process.env.TRUST_PROXY = savedProxy;
	if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
	else process.env.NODE_ENV = savedNodeEnv;
	if (savedDeployEnv === undefined) delete process.env.DEPLOY_ENV;
	else process.env.DEPLOY_ENV = savedDeployEnv;
});

function liveEnv() {
	for (const k of MAIL_KEYS) delete process.env[k];
	process.env.DEPLOY_ENV = "production";
	process.env.MAIL_DELIVERY_MODE = "live";
}

describe("S-01 mail header injection (centralised in policy)", () => {
	it("clean() strips CR/LF so no template subject can inject headers", () => {
		expect(clean("Hi\r\nBcc: victim@x.com")).not.toMatch(/[\r\n]/);
		expect(clean("  a\nb\rc  ")).toBe("a b c");
	});

	it("normalizeEmail strips CR/LF and lowercases", () => {
		expect(normalizeEmail(" A@X.COM\r\n")).toBe("a@x.com");
		expect(normalizeEmail("a@x.com\r\nBcc: v@x.com")).not.toMatch(/[\r\n]/);
	});

	it("prepare() in live mode strips CR/LF from the subject for every template", () => {
		liveEnv();
		const out = prepare("student@example.com", {
			subject: "Your Ticket for Evil\r\nBcc: victim@x.com",
			html: "<p>x</p>",
			text: "x",
		});
		expect(out.subject).not.toMatch(/[\r\n]/);
		// The payload is folded into inert subject text, never a header line:
		// no CRLF means "Bcc:" cannot start a new header.
		expect(out.subject).toBe("Your Ticket for Evil Bcc: victim@x.com");
	});

	it("prepare()/resolveDelivery reject malformed or header-carrying recipients", () => {
		liveEnv();
		for (const bad of ["not-an-email", "a b@c.com", "a@c.com\r\nBcc: v@x.com", "<a@c.com>", "a@c", "a@.com", "@c.com", "a@@c.com"]) {
			expect(isValidEmail(bad), bad).toBe(false);
			expect(() => prepare(bad, { subject: "s", html: "", text: "" }), bad).toThrow(MailDeliveryBlockedError);
			expect(resolveDelivery({ deployEnv: "production", mode: "live", recipient: bad }).allowed, bad).toBe(false);
		}
		expect(isValidEmail("first.last+tag@sub.example.co")).toBe(true);
	});

	it("redirect mode also validates the intended recipient and the redirect target", () => {
		for (const k of MAIL_KEYS) delete process.env[k];
		process.env.DEPLOY_ENV = "staging";
		process.env.MAIL_DELIVERY_MODE = "redirect";
		process.env.MAIL_REDIRECT_TO = "qa@example.com";
		expect(() => prepare("bad\nBcc: v@x.com", { subject: "s", html: "", text: "" })).toThrow(MailDeliveryBlockedError);
		process.env.MAIL_REDIRECT_TO = "not an email";
		expect(() => prepare("student@example.com", { subject: "s", html: "", text: "" })).toThrow(MailDeliveryBlockedError);
	});
});

describe("S-02 proxy trust gating (fail closed)", () => {
	const req = () =>
		new Request("http://x/", {
			headers: { "CF-Connecting-IP": "9.9.9.9", "X-Forwarded-For": "1.1.1.1, 2.2.2.2" },
		});

	it("does not trust forwarded headers when TRUST_PROXY is unset, even in production", () => {
		delete process.env.TRUST_PROXY;
		process.env.NODE_ENV = "production";
		expect(proxyTrustEnabled()).toBe(false);
		expect(clientKey(req())).toBe("direct");
	});

	it("does not trust forwarded headers when TRUST_PROXY is unset outside production", () => {
		delete process.env.TRUST_PROXY;
		process.env.NODE_ENV = "development";
		delete process.env.DEPLOY_ENV;
		expect(proxyTrustEnabled()).toBe(false);
		expect(clientKey(req())).toBe("direct");
	});

	it("trusts forwarded headers only on explicit opt-in", () => {
		process.env.TRUST_PROXY = "1";
		expect(proxyTrustEnabled()).toBe(true);
		expect(clientKey(req())).toBe("9.9.9.9");
		process.env.TRUST_PROXY = "0";
		expect(proxyTrustEnabled()).toBe(false);
		expect(clientKey(req())).toBe("direct");
	});
});

describe("F6 graceful shutdown wiring", () => {
	it("server.mjs guards SHUTDOWN_TIMEOUT_MS against non-numeric values", () => {
		// Number("soon") is NaN, and setTimeout(fn, NaN) fires immediately —
		// a garbage env value must fall back to the default, not force-close.
		const src = readFileSync("server.mjs", "utf8");
		expect(src).toMatch(/Number\.isFinite\(parsedShutdownTimeout\)/);
		expect(src).not.toMatch(/const SHUTDOWN_TIMEOUT_MS =\s*Number\(/);
	});

	it("stopScheduler resolves, disables the runner, and publishes a server shutdown hook", async () => {
		const prev = process.env.JOBS_ENABLED;
		process.env.JOBS_ENABLED = "1";
		try {
			const { startScheduler, stopScheduler, schedulerStatus } = await import(
				"@/server/jobs/scheduler.server"
			);
			startScheduler();
			expect(schedulerStatus().enabled).toBe(true);
			const hook = (
				globalThis as unknown as { __ieeeShutdownServerModules?: unknown }
			).__ieeeShutdownServerModules;
			expect(typeof hook).toBe("function");
			await stopScheduler();
			expect(schedulerStatus().enabled).toBe(false);
		} finally {
			if (prev === undefined) delete process.env.JOBS_ENABLED;
			else process.env.JOBS_ENABLED = prev;
		}
	});
});

describe("F3 migration rehearsal script", () => {
	it("dry-run validates inputs and fails closed on a missing schema file", () => {
		const dir = mkdtempSync(join(tmpdir(), "ieee-mig-"));
		try {
			const schema = join(dir, "prev-schema.sql");
			writeFileSync(schema, "CREATE TABLE t (id INTEGER);\n", "utf8");
			expect(() =>
				execFileSync("bash", ["scripts/migration-rehearsal.sh", "--dry-run", "--from-schema", schema, "--expect-version", "6"], {
					stdio: "pipe",
				}),
			).not.toThrow();
			let code = 0;
			try {
				execFileSync("bash", ["scripts/migration-rehearsal.sh", "--dry-run", "--from-schema", join(dir, "nope.sql"), "--expect-version", "6"], {
					stdio: "pipe",
				});
			} catch (e) {
				code = (e as { status?: number }).status ?? 1;
			}
			expect(code).not.toBe(0);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("rejects a vacuous rehearsal (--from-version not below --expect-version)", () => {
		const dir = mkdtempSync(join(tmpdir(), "ieee-mig-"));
		try {
			const schema = join(dir, "prev-schema.sql");
			writeFileSync(schema, "CREATE TABLE t (id INTEGER);\n", "utf8");
			const run = (extra: string[]) =>
				spawnSync("bash", ["scripts/migration-rehearsal.sh", "--dry-run", "--from-schema", schema, ...extra], {
					encoding: "utf8",
				});
			// Equal or greater "from" versions would rehearse nothing.
			expect(run(["--from-version", "6", "--expect-version", "6"]).status).not.toBe(0);
			expect(run(["--from-version", "7", "--expect-version", "6"]).status).not.toBe(0);
			expect(run(["--from-version", "six", "--expect-version", "6"]).status).not.toBe(0);
			// A real one-step jump is accepted and says it will stamp the marker.
			const ok = run(["--from-version", "5", "--expect-version", "6"]);
			expect(ok.status).toBe(0);
			expect(ok.stdout).toMatch(/user_version=5/);
			// Leading zeros must not be read as octal by the comparisons.
			expect(run(["--from-version", "05", "--expect-version", "06"]).status).toBe(0);
			expect(run(["--from-version", "06", "--expect-version", "06"]).status).not.toBe(0);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("fails with a named error, not an unbound-variable abort, when a flag value is missing", () => {
		const run = spawnSync("bash", ["scripts/migration-rehearsal.sh", "--dry-run", "--from-schema"], {
			encoding: "utf8",
		});
		expect(run.status).not.toBe(0);
		expect(run.stderr).toMatch(/--from-schema requires a value/);
	});
});

describe("production-health probe diagnostics", () => {
	it("names the failing assert instead of exiting silently on a bare grep", () => {
		const yml = readFileSync(".github/workflows/production-health.yml", "utf8");
		expect(yml).toMatch(/::error::missing security header/);
		expect(yml).toMatch(/::error::TLS certificate/);
		expect(yml).not.toMatch(/Dokploy/);
	});
});

describe("PR migration rehearsal source", () => {
	it("pairs historical DDL with its actual version and refuses unsafe sources", () => {
		const dir = mkdtempSync(join(tmpdir(), "rehearsal-source-"));
		const dest = join(dir, "output.sql");
		const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
		const select = (base: string, version: string) => spawnSync("bash", [
			join(process.cwd(), "scripts/ci-rehearsal-source.sh"), base, version, dest,
		], { cwd: dir, encoding: "utf8" });
		const commit = (version: number, table: string) => {
			writeFileSync(join(dir, "src/lib/db-migrate.server.ts"), `export const SCHEMA_VERSION = ${version};\n`);
			writeFileSync(join(dir, "sqlite/schema.sql"), `CREATE TABLE ${table}(id INTEGER);`);
			git("add", "src", "sqlite");
			git("-c", "user.name=fixture", "-c", "user.email=test@example.org", "-c", "commit.gpgsign=false", "commit", "-qm", table);
			return git("rev-parse", "HEAD");
		};
		try {
			git("init", "-q");
			mkdirSync(join(dir, "src/lib"), { recursive: true });
			mkdirSync(join(dir, "sqlite"));
			const old = commit(5, "previous");
			expect(select(old, "5").status).not.toBe(0);
			const base = commit(6, "current_schema");
			expect(select(base, "6").stdout.trim()).toBe("5");
			expect(readFileSync(dest, "utf8")).toContain("previous");
			expect(select(base, "7").stdout.trim()).toBe("6");
			expect(readFileSync(dest, "utf8")).toContain("current_schema");
			expect(select(base, "5").status).not.toBe(0);
			commit(6, "unversioned_change");
			expect(select(base, "6").status).not.toBe(0);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
