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

const buildModule = await import("./build/server/index.js");
// The server build's manifest (publicPath, assetsBuildDirectory) is exported
// from the module namespace, which is how react-router-serve reads it.
const build = buildModule;

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Canonical public paths, before React Router sees the request: its
// trailing-slash handling redirects /Events to /Events/ before route
// middleware runs, which would preserve the wrong case. The same rule lives
// in root.tsx for the dev server; keep the two in step.
const CANONICAL_FIRST_SEGMENTS = new Set([
  "events", "societies", "infinia", "flagships", "about", "contact", "pricing",
  "full-execom", "my-events", "verify", "admin", "register", "payment", "ticket",
  "terms-and-conditions", "privacy-policy", "refund-and-cancellation-policy",
  "shipping-and-delivery-policy",
]);
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const url = new URL(req.originalUrl, "http://internal");
  const { pathname } = url;
  if (pathname === "/_/") return next(); // probe canary, see root.tsx
  if (pathname.startsWith("/api/") || pathname.startsWith("/files/") || pathname.startsWith("/auth/")) return next();
  const isData = pathname.endsWith(".data");
  const basePath = isData ? pathname.slice(0, -".data".length) : pathname;
  // File-looking paths are assets (/Events/<photo>.jpg is a static public
  // file), not documents to canonicalise. Mirrors root.tsx; keep in step.
  const lastSegment = basePath.split("/").filter(Boolean).at(-1) ?? "";
  if (lastSegment.includes(".")) return next();
  const segments = basePath.split("/").filter(Boolean);
  const first = segments[0]?.toLowerCase();
  if (first && CANONICAL_FIRST_SEGMENTS.has(first)) segments[0] = first;
  if (segments[0] === "societies" && segments[1]?.toLowerCase() === "wie") segments[1] = "wie";
  if (segments[0] === "flagships" && segments[1]) segments[1] = segments[1].toLowerCase();
  const canonical = `/${segments.join("/")}${isData ? ".data" : ""}`;
  if (canonical === pathname) return next();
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
app.use(build.publicPath, express.static(build.assetsBuildDirectory, { maxAge: "1h" }));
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
