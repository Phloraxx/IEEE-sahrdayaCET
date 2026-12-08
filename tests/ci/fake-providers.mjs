/**
 * Loopback fake provider for tests: Google token/userinfo + PayGate.
 *
 * Both the release gate and the browser suite need the same two things:
 *
 * - OAuth exchange endpoints that answer an access token and a userinfo record,
 *   so the app's real `google.server.ts` path can be exercised without Google;
 * - a PayGate session endpoint with idempotency, a status read and a
 *   `mark-paid` hook, so paid initiation works without money.
 *
 * The servers only ever bind to loopback. Nothing here knows a production
 * secret, and the app's production fetches are redirected only by
 * `release-gate-preload.mjs`, which refuses a non-loopback origin.
 */

import { createServer } from "node:http";

export const PAYGATE_API_KEY = "release-gate-paygate-api-key-0123456789abcdef";
export const PAYGATE_WEBHOOK_SECRET = "release-gate-webhook-secret-0123456789abcdef";
export const FAKE_ACCESS_TOKEN = "release-gate-access-token";

export const DEFAULT_PROVIDER_IDENTITY = {
  sub: "release-gate-provider-subject",
  email: "provider-user@example.test",
  email_verified: true,
  name: "Release Gate Provider User",
};

function readBody(request) {
  return new Promise((resolveBody) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
  });
}

/** Everything a fake provider needs to fold out its environment. */
export function providerEnv(origin) {
  return {
    PAYGATE_URL: origin,
    PAYGATE_API_KEY,
    PAYGATE_WEBHOOK_SECRET,
    PAYGATE_SANDBOX: "1",
    PAYGATE_STATUS_READ: "1",
  };
}

/**
 * Start the provider. Resolves once it is listening.
 *
 * @param {{ port?: number, identity?: typeof DEFAULT_PROVIDER_IDENTITY }} [options]
 * @returns {Promise<{ origin: string, close: () => Promise<void> }>}
 */
export async function startFakeProviders({ port = 0, identity = DEFAULT_PROVIDER_IDENTITY } = {}) {
  const paygatePayments = new Map();
  const paygateByIdempotency = new Map();
  let paygateSeq = 0;

  const server = createServer(async (request, response) => {
    const urlPath = (request.url || "/").split("?")[0];

    if (request.method === "POST" && urlPath === "/token") {
      await readBody(request);
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ access_token: FAKE_ACCESS_TOKEN, id_token: null }));
      return;
    }

    if (request.method === "GET" && urlPath === "/userinfo") {
      if (request.headers.authorization !== `Bearer ${FAKE_ACCESS_TOKEN}`) {
        response.writeHead(401, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(identity));
      return;
    }

    if (request.method === "POST" && urlPath === "/v1/payments") {
      if (
        request.headers["x-api-key"] !== PAYGATE_API_KEY &&
        request.headers.authorization !== `Bearer ${PAYGATE_API_KEY}`
      ) {
        response.writeHead(401, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: { code: "unauthorized", message: "bad key" } }));
        return;
      }
      const idempotency = String(request.headers["idempotency-key"] || "");
      const existing = idempotency ? paygateByIdempotency.get(idempotency) : null;
      if (existing) {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(existing));
        return;
      }
      const raw = await readBody(request);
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
      if (idempotency) paygateByIdempotency.set(idempotency, payment);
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

  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolveListen);
  });

  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolveClose) => server.close(resolveClose)),
  };
}
