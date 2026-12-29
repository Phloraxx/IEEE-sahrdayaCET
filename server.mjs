/**
 * The production server.
 *
 * `react-router-serve` builds the request URL from the socket protocol, which
 * inside the container is plain http: Caddy terminates TLS in front of it. React
 * Router's CSRF check compares that URL's origin with the browser's `Origin`
 * header, so every fetcher/action submission behind the proxy answered 400
 * "request.url origin does not match origin header" while plain resource
 * routes (which skip that check) kept working.
 *
 * Trusting the first proxy hop makes Express derive the protocol from
 * `X-Forwarded-Proto`, which Caddy sets from the public request. One hop only:
 * anything further out is the CDN, whose headers we do not take instructions
 * from beyond the hop Caddy already sanitises.
 *
 * Everything else — static assets, compression, the morgan log format — matches
 * what `react-router-serve`'s CLI sets up, so the served surface does not change.
 */
import { join, posix } from "node:path";
import compression from "compression";
import express from "express";
import morgan from "morgan";
import { createRequestHandler } from "@react-router/express";
import { canonicalRedirectPath } from "./src/lib/canonical-path.mjs";

const buildModule = await import("./build/server/index.js");
// The server build's manifest (publicPath, assetsBuildDirectory) is exported
// from the module namespace, which is how react-router-serve reads it.
const build = buildModule;

const app = express();
// Explicit opt-in only (S-02): forwarded headers are trusted solely when
// TRUST_PROXY is set to 1/true/on/yes. Unset fails closed in every
// environment, so an origin reachable directly cannot be fed a spoofed
// CF-Connecting-IP / X-Forwarded-Proto by a caller. Deployments behind
// Cloudflare + Caddy must set TRUST_PROXY=1 (see docker-compose.yml).
const trustProxy = ["1", "true", "on", "yes"].includes(
  String(process.env.TRUST_PROXY ?? "").trim().toLowerCase(),
);
app.set("trust proxy", trustProxy ? 1 : false);
app.disable("x-powered-by");

// Canonical public paths, before React Router sees the request: its
// trailing-slash handling redirects /Events to /Events/ before route
// middleware runs, which would preserve the wrong case. The rule lives in
// src/lib/canonical-path.mjs, shared with root.tsx's dev-server middleware.
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const url = new URL(req.originalUrl, "http://internal");
  const canonical = canonicalRedirectPath(url.pathname);
  if (canonical === null) return next();
  res.redirect(301, `${canonical}${url.search}`);
});
app.use(compression());
app.use(["/sw.js", "/offline.html", "/site.webmanifest"], (_req, res, next) => {
  res.setHeader("Cache-Control", "no-cache");
  next();
});
app.use(
  posix.join(build.publicPath, "assets"),
  express.static(join(build.assetsBuildDirectory, "assets"), {
    immutable: true,
    maxAge: "1y",
  }),
);
// Let the router own directory URLs. On macOS /events also matches public/Events.
app.use(build.publicPath, express.static(build.assetsBuildDirectory, { maxAge: "1h", redirect: false }));
app.use(express.static("public", { maxAge: "1h", redirect: false }));

// Authenticated documents must never be stored against a heuristic cache
// entry. Anonymous public HTML gets its shared-cache directive from
// `src/server/http/cache.ts` (via root middleware / entry.server); a request
// carrying the session cookie is deliberately excluded there, but nothing
// replaced it, so the response went out with no Cache-Control at all and a
// browser could heuristically cache a signed-in page (Last-Modified is set
// upstream of Cloudflare). Set the private directive here, after the static
// mounts (hashed assets keep their immutable year) and before React Router:
// route handlers that set their own Cache-Control still override this.
// The cookie-name containment check mirrors `isCacheablePublicDocument`.
const sessionCookieName = process.env.SESSION_COOKIE_NAME || "__Host-ieee_session";
app.use((req, res, next) => {
  if (
    (req.method === "GET" || req.method === "HEAD") &&
    req.headers.cookie?.includes(`${sessionCookieName}=`)
  ) {
    res.setHeader("Cache-Control", "private, no-store");
  }
  next();
});

app.use(morgan("tiny"));
app.all(
  "*",
  createRequestHandler({
    build: buildModule,
    mode: process.env.NODE_ENV,
  }),
);

const port = Number(process.env.PORT || 3000);
const server = process.env.HOST ? app.listen(port, process.env.HOST, onListen) : app.listen(port, onListen);

// One graceful-shutdown path (F6). On SIGTERM/SIGINT: stop accepting new
// connections, give in-flight requests SHUTDOWN_TIMEOUT_MS (default 15s) to
// finish, then force-close whatever remains — behind Caddy keep-alive,
// server.close() alone can wait forever on idle sockets and the platform
// would SIGKILL mid-request. After HTTP drains, await the scheduler hook
// the app entry publishes on globalThis (stop scheduling, await any tick,
// checkpoint + close the SQLite connection), then exit. A hard overall
// deadline guarantees the process still exits if a tick hangs.
const parsedShutdownTimeout = Number(process.env.SHUTDOWN_TIMEOUT_MS || 15_000);
const SHUTDOWN_TIMEOUT_MS =
  Number.isFinite(parsedShutdownTimeout) && parsedShutdownTimeout > 0 ? parsedShutdownTimeout : 15_000;
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] received ${signal}; shutting down`);

  const hardDeadline = setTimeout(() => {
    console.error("[server] shutdown deadline exceeded; exiting");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS * 2);
  hardDeadline.unref?.();

  const forceTimer = setTimeout(() => {
    console.error(
      `[server] graceful close did not finish within ${SHUTDOWN_TIMEOUT_MS}ms; closing remaining connections`,
    );
    server.closeAllConnections?.();
  }, SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref?.();

  await new Promise((resolve) => server.close(() => resolve()));
  clearTimeout(forceTimer);

  try {
    const hook = globalThis.__ieeeShutdownServerModules;
    if (typeof hook === "function") await hook();
  } catch (err) {
    console.error("[server] scheduler/database shutdown failed:", err);
  }
  clearTimeout(hardDeadline);
  process.exit(0);
}
["SIGTERM", "SIGINT"].forEach((signal) => {
  process.once(signal, () => void shutdown(signal));
});

function onListen() {
  console.log(`[server] listening on ${port}`);
}
