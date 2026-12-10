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
app.set("trust proxy", 1);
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
app.use(
  posix.join(build.publicPath, "assets"),
  express.static(join(build.assetsBuildDirectory, "assets"), {
    immutable: true,
    maxAge: "1y",
  }),
);
app.use(build.publicPath, express.static(build.assetsBuildDirectory));
app.use(express.static("public", { maxAge: "1h" }));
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
["SIGTERM", "SIGINT"].forEach((signal) => {
  process.once(signal, () => server?.close(console.error));
});

function onListen() {
  console.log(`[server] listening on ${port}`);
}
