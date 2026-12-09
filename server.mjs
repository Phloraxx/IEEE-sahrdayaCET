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
 * Logging and compression match what `react-router-serve` provided, so the
 * container log format downstream tooling reads does not change.
 */
import compression from "compression";
import express from "express";
import morgan from "morgan";
import { createRequestHandler } from "@react-router/express";

const app = express();
app.set("trust proxy", 1);
app.use(morgan("tiny"));
app.use(compression());
app.all(
  "*",
  createRequestHandler({
    build: await import("./build/server/index.js"),
  }),
);

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`[server] listening on ${port}`);
});
