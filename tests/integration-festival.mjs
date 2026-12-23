/** Temporary synthetic database only; the payment provider never uses the network. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac } from "node:crypto";
const dir = mkdtempSync(join(tmpdir(), "festival-test-"));
const secret = "fixture-only-festival-test-0000000000";
Object.assign(process.env, {
  SQLITE_PATH: join(dir, "test.sqlite"),
  UPLOADS_DIR: dir,
  APP_SECRET: secret,
  APP_URL: "http://localhost:5173",
  GOOGLE_CLIENT_ID: "fixture",
  GOOGLE_CLIENT_SECRET: secret,
  DEPLOY_ENV: "local",
  PAYGATE_URL: "https://provider.invalid",
  PAYGATE_API_KEY: secret,
  PAYGATE_WEBHOOK_SECRET: secret,
  PAYGATE_CLIENT_NAMESPACE: "local",
  PAYGATE_SANDBOX: "true",
  NODE_ENV: "test",
  MAIL_DELIVERY_MODE: "disabled",
  SMTP_HOST: "127.0.0.1",
  SMTP_FROM: "fixture@example.invalid",
  MAIL_REDIRECT_TO: "capture@example.invalid",
  MAIL_DAILY_LIMIT: "1500",
});
const { checkDatabase, query, closeDatabase } =
  await import("../src/lib/db.server.ts");
const { createRegistration } =
  await import("../src/server/registration/create.ts");
const { dashboard, editFestival } =
  await import("../src/server/admin/festival.server.ts");
const { offer, switchTrack } =
  await import("../src/server/festival/booking.server.ts");
const { saveDraft, readDraft } =
  await import("../src/server/festival/draft.server.ts");
const { account } = await import("../src/server/festival/account.server.ts");
const { startPayment } = await import("../src/server/payments/initiate.ts");
const { reconcileExpiredRegistrations } =
  await import("../src/server/payments/reconcile.ts");
const { action } = await import("../src/routes/api.webhooks.paygate.ts");
const { runOutboxPass } = await import("../src/server/mail/worker.ts");
const { festivalPublic } =
  await import("../src/server/public/festival.server.ts");
const now = Date.now(),
  iso = (n) => new Date(now + n * 60000).toISOString();
const form = (obj) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
};
const row = async (sql) => (await query(sql)).rows[0];
async function edit(intent, fields = {}) {
  const { e } = await dashboard();
  await editFestival(
    "test-admin",
    form({ revision: String(e.revision), intent, ...fields }),
  );
}
async function burst(label, count, fn) {
  const latency = [],
    start = performance.now();
  const result = await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const begin = performance.now();
      const r = await fn(i);
      latency.push(performance.now() - begin);
      return r;
    }),
  );
  const total = performance.now() - start;
  latency.sort((a, b) => a - b);
  console.log(label, {
    count,
    ms: Math.round(total),
    perSecond: Math.round((count * 1000) / total),
    p50p95p99ms: [50, 95, 99].map((n) =>
      Math.round(latency[Math.ceil((count * n) / 100) - 1]),
    ),
  });
  return result;
}
try {
  await checkDatabase();
  await query(
    `INSERT INTO users(id,email,name,role) VALUES('test-admin','admin@example.invalid','Fixture','admin')`,
  );
  await query(
    `INSERT INTO events(id,title,slug,status,date,end_date,venue,registration_start,registration_deadline,registration_mode,max_capacity,approval_status,finance_approval_status,refund_policy,price,base_fee_paise) VALUES('test','Synthetic','synthetic','draft',?,?,'Test',?,?,'internal',500,'approved','approved','Synthetic only',500,50000)`,
    [iso(260), iso(350), iso(-60), iso(220)],
  );
  await edit("link", { event: "test" });
  await query(`UPDATE events SET status='published',registration_open=1`);
  await assert.rejects(edit("sales", { enable: "yes" }));
  const entry = {
    editor: "Fixture",
    source: "Test",
    rights: "Text only",
    fallback: "Explore",
    state: "published",
    approve: "yes",
  };
  for (const section of ["Pass terms", "Eligibility"])
    await edit("content", { ...entry, section, copy: section });
  await edit("content", {
    ...entry,
    section: "Speakers",
    copy: "NOT_RELEASED",
    state: "draft",
  });
  assert(!JSON.stringify(await festivalPublic()).includes("NOT_RELEASED"));
  await edit("policy", {
    selection: "required",
    cutoff: iso(90).slice(0, 16),
  }).catch(() => {
    throw Error("Policy failed");
  });
  for (let i = 0; i < 6; i++) {
    await query(
      `INSERT INTO event_sessions(id,event_id,title,starts_at,ends_at,venue) VALUES(?,'test','Fixture',?,?,'Test')`,
      [String(i), iso(290), iso(310)],
    );
    await edit("track", {
      session: String(i),
      capacity: i < 2 ? "84" : "83",
      instructor: "Synthetic",
      prerequisites: "None",
      release: "yes",
    });
  }
  await edit("sales", { enable: "yes" });
  const { e } = await dashboard();
  const { revision } = await offer(e, now);
  assert.equal((await offer(e, Date.parse(iso(220)))).open, false);
  await query(
    `WITH RECURSIVE seq(x) AS (SELECT 0 UNION ALL SELECT x+1 FROM seq WHERE x<549) INSERT INTO users(id,email,name) SELECT 'u'||x,'u'||x||'@example.invalid','Synthetic' FROM seq`,
  );
  const input = (i) => ({
    eventId: "test",
    userId: "u" + i,
    formResponses: {
      name: "Synthetic",
      email: `u${i}@example.invalid`,
      college: "Synthetic",
      phone: "0000000000",
      termsRevision: revision,
      quotePaise: 50000,
      workshop: String(i % 6),
    },
  });
  const draft = form({
    intent: "save",
    eventId: "test",
    owner: "u0",
    college: "Synthetic",
  });
  await saveDraft("u0", draft, now);
  await assert.rejects(saveDraft("u0", draft, now));
  assert.equal(await readDraft("u0", now + 7 * 86400000), null);
  await edit("pause", { desk: "reservation", reason: "Test" });
  assert.equal((await createRegistration(input(0))).ok, false);
  await edit("resume", { desk: "reservation" });
  const results = await burst("registration", 550, (i) =>
    createRegistration(input(i)),
  );
  const successful = results.filter((x) => x.ok);
  assert.equal(successful.length, 500, JSON.stringify(results[0]));
  assert.equal(await readDraft("u0"), null);
  const repeat = await createRegistration(input(0));
  assert.equal(repeat.registrationId, results[0].registrationId);
  const adjustments = Array.from({ length: 599 }, (_, i) => i + 1).filter(
    (n) => n % 100,
  );
  assert.equal(adjustments.length, 594);
  await edit("pause", { desk: "checkout", reason: "Outage" });
  assert.equal(
    (await startPayment(repeat.registrationId, "u0", () => assert.fail())).code,
    "CHECKOUT_PAUSED",
  );
  await edit("resume", { desk: "checkout" });
  const payments = [];
  await burst("fake checkout", 500, async (i) => {
    const total = ((50000 + adjustments[i]) / 100).toFixed(2),
      id = `fixture-${i}`;
    const paid = await startPayment(
      results[i].registrationId,
      "u" + i,
      async (_, request) => {
        const body = JSON.parse(request.body);
        const payment = {
          id,
          status: "pending",
          requested_amount: "500.00",
          payable_amount: total,
          external_id: body.external_id,
          metadata: body.metadata,
          upi_uri: `upi://pay?pa=fixture@invalid&am=${total}&tr=${id}`,
          transaction_note: `PayGate ${id}`,
          expires_at: iso(15),
          created_at: iso(0),
          paid_at: "",
        };
        payments[i] = payment;
        return Response.json(payment, { status: 201 });
      },
    );
    assert(paid.ok, JSON.stringify(paid));
  });
  const seen = new Set();
  for (const limit of [20, 100]) {
    const start = performance.now();
    const out = await reconcileExpiredRegistrations({
      pollLimit: limit,
      now: now + limit * 1000,
      random: () => 0.5,
      probeProvider: async (r) => {
        assert(!seen.has(r.id));
        seen.add(r.id);
        return { kind: "unavailable", reason: "rate_limited" };
      },
    });
    console.log("outage", {
      reads: out.polled,
      held: out.keptForProvider,
      ms: Math.round(performance.now() - start),
    });
    assert.equal(out.polled, limit);
    assert.equal(out.released, 0);
  }
  await edit("pause", { desk: "reservation", reason: "Test" });
  async function notify(i) {
    const body = {
      id: `event-${i}`,
      type: "payment.paid",
      data: {
        payment: {
          ...payments[i],
          status: "paid",
          paid_at: new Date().toISOString(),
        },
      },
    };
    const raw = JSON.stringify(body),
      timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", secret)
      .update(`${timestamp}.${raw}`)
      .digest("hex");
    const headers = {
      "Content-Type": "application/json",
      "X-PayGate-Event-Id": body.id,
      "X-PayGate-Timestamp": timestamp,
      "X-PayGate-Signature": `v1=${signature}`,
    };
    const request = new Request("http://localhost/api/webhooks/paygate", {
      method: "POST",
      headers,
      body: raw,
    });
    const r = await action({ request, params: {}, context: {} });
    assert.equal(r.status, 200, await r.text());
  }
  await burst("signed fake payments", 500, notify);
  await burst("replays", 500, notify);
  assert((await account("u0")).ticket);
  await edit("resume", { desk: "reservation" });
  await assert.rejects(switchTrack("u0", "1"));
  assert.equal(
    (
      await row(
        `SELECT session_id FROM festival_assignments JOIN registrations ON registrations.id=registration_id WHERE user_id='u0'`,
      )
    ).session_id,
    "0",
  );
  const stats = await row(
    `SELECT count(DISTINCT ticket_id) tickets,(SELECT registered_count FROM events) seats,(SELECT count(*) FROM notification_outbox) messages,(SELECT count(DISTINCT collected_paise) FROM payments) amounts,(SELECT sum(collected_paise) FROM payments) collected FROM registrations WHERE registration_status='confirmed'`,
  );
  console.log(stats);
  assert.deepEqual(stats, {
    tickets: 500,
    seats: 500,
    messages: 1000,
    amounts: 500,
    collected: 25000000 + adjustments.slice(0, 500).reduce((a, b) => a + b),
  });
  assert.equal((await runOutboxPass()).blocked, 25);
  const { setTransportForTesting } =
    await import("../src/server/mail/transport.server.ts");
  let captured = 0;
  setTransportForTesting({
    sendMail: async (mail) => {
      assert.equal(mail.to, "capture@example.invalid");
      assert(mail.html && mail.text);
      captured++;
      return { accepted: [mail.to] };
    },
  });
  process.env.MAIL_DELIVERY_MODE = "redirect";
  const start = performance.now();
  for (let i = 0; i < 40; i++) {
    const pass = await runOutboxPass();
    assert.equal(pass.sent, 25, JSON.stringify(pass.errors.slice(0, 1)));
  }
  assert.equal(captured, 1000);
  console.log("mail", { ms: Math.round(performance.now() - start), captured });
  assert.equal(
    (
      await row(
        `SELECT count(*) n FROM notification_outbox WHERE status='pending'`,
      )
    ).n,
    0,
  );
} finally {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
}
