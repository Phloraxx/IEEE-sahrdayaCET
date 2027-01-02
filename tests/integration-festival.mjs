/** Temporary synthetic database only; the payment provider never uses the network. */
import { mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, copyFileSync } from "node:fs";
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
const {
  checkDatabase,
  query,
  closeDatabase,
  withTransaction,
  getDatabaseSync,
} = await import("../src/lib/db.server.ts");
const { createRegistration } =
  await import("../src/server/registration/create.ts");
const { dashboard, editFestival } =
  await import("../src/server/admin/festival.server.ts");
const { setInterest,interestReport } = await import("../src/server/festival/interest.server.ts");
const { myReferral, referralReport } = await import("../src/server/festival/referrals.server.ts");
const { offer, publicOffer } = await import("../src/server/festival/booking.server.ts");
const { guide } = await import("../src/server/public/festival.server.ts");
const { account, personalSchedule } =
  await import("../src/server/festival/account.server.ts");
const { startPayment } = await import("../src/server/payments/initiate.ts");
const { reconcileExpiredRegistrations } =
  await import("../src/server/payments/reconcile.ts");
const { action } = await import("../src/routes/api.webhooks.paygate.ts");
const { runOutboxPass } = await import("../src/server/mail/worker.ts");
mock.timers.enable({
  apis: ["Date"],
  now: Date.parse("2026-12-30T11:00:00+05:30"),
});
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
    `INSERT INTO events(id,title,slug,status,date,end_date,venue,registration_start,registration_deadline,registration_mode,max_capacity,approval_status,finance_approval_status,refund_policy,price,base_fee_paise) VALUES('test','INFINIA Synthetic','synthetic','draft',?,?,'Test',?,?,'internal',300,'approved','approved','Synthetic only',1600,160000)`,
    ["2027-01-16T02:30:00Z", "2027-01-17T15:30:00Z", iso(-60), iso(220)],
  );
  await edit("link", { event: "test" });
  // Use the real domain command and rollback so the remaining legacy fixture
  // still exercises independently-created sessions.
  const { withTransaction } = await import("../src/lib/db.server.ts");
  const setup = {
    confirmed:"yes", start:"2027-01-01T18:00", deadline:"2027-01-15T23:59",
    eventStart:"2027-01-16T09:00",eventEnd:"2027-01-17T18:00",workshopStart:"10:00",
    workshops: JSON.stringify(Array.from({length:6},(_,i)=>({title:"Workshop "+i,instructor:"Fixture",prerequisites:"None"}))),
  };
  await assert.rejects(edit("setup",{...setup,workshopStart:"17:00"}),/three-hour/);
  await assert.rejects(edit("setup",{...setup,workshops:"[]"}),/six distinct/);
  await assert.rejects(withTransaction(async()=>{
    await edit("setup",setup);
    const ready = await dashboard();
    assert.equal(ready.tracks.length,6);
    assert.equal(ready.event.registration_start,"2027-01-01T12:30:00.000Z");
    assert.equal(ready.event.ieee_member_discount_percent,25);
    assert.equal(ready.event.registration_open,0);
    assert.equal(ready.e.sales_enabled,0);
    assert.equal(ready.tracks[5].title,"Workshop 5");
    await assert.rejects(edit("setup",setup),/already exist/);
    throw Error("rollback fixture setup");
  }),/rollback fixture setup/);
  const roster = "Pip Test,admin@example.invalid\nPip Two\tpip2@example.invalid\nFest,fest@example.invalid";
  await edit("referrals", { roster });
  await edit("referrals", { roster });
  await assert.rejects(edit("referrals",{roster:"Extra,extra@example.invalid\nConflict,admin@example.invalid"}));
  assert.deepEqual((await referralReport("test")).map(r=>r.code), ["FEST","PIP","PIP02"]);
  assert.equal(await myReferral("test-admin"),null);
  await query("UPDATE users SET email_verified=1 WHERE id='test-admin'");
  assert.deepEqual(await myReferral("test-admin"),{code:"PIP",points:0,paid:0,pending:0});
  await query(`UPDATE events SET status='published',registration_open=1`);
  await assert.rejects(edit("sales", { enable: "yes" }));
  // Only a synthetic booking policy, never a website content editor.
  await assert.rejects(edit("content", { section: "Speakers" }));
  const source = {
    terms: "Fixture terms",
    eligibility: "Synthetic",
    workshops: [],
  };
  for (let i = 0; i < 6; i++) {
    source.workshops.push({
      title: `Track ${i}`,
      instructor: "Synthetic",
      prerequisites: "None",
    });
    await query(
      `INSERT INTO event_sessions(id,event_id,title,starts_at,ends_at,venue) VALUES(?,'test',?,?,?,'Main Block')`,
      [String(i), `Track ${i}`, "2027-01-17T04:30:00Z", "2027-01-17T07:30:00Z"],
    );
  }
  await assert.rejects(edit("policy", { selection: "deferred" }));
  const prepareForm = form({
    intent: "prepare",
    revision: (await dashboard()).e.revision,
  });
  await assert.rejects(
    editFestival("test-admin", prepareForm, { ...source, eligibility: "" }),
  );
  assert.equal((await dashboard()).tracks.length, 0);
  await editFestival("test-admin", prepareForm, source);
  await assert.rejects(editFestival("test-admin", prepareForm, source));
  await assert.rejects(
    edit("track", {
      session: "0",
      capacity: "51",
      release: "yes",
      instructor: "Synthetic",
      prerequisites: "None",
    }),
  );
  assert.equal((await offer((await dashboard()).e, now)).choices.length, 0);
  assert.equal((await guide()).workshops.length, 0);
  assert.equal((await guide()).workshopState, "closed");
  assert.equal(
    (await guide(Date.parse("2026-12-28T00:00:00+05:30"))).workshopState,
    "soon",
  );
  assert.equal(
    (await guide(Date.parse("2027-01-18T00:00:00+05:30"))).workshopState,
    "ended",
  );
  await query("UPDATE events SET price=1000,base_fee_paise=100000");
  await assert.rejects(edit("sales", { enable: "yes" }));
  await query("UPDATE events SET price=1600,base_fee_paise=160000");
  await edit("sales", { enable: "yes" });
  assert.equal((await guide(Date.parse(iso(-61)))).workshops.length, 0);
  assert.equal((await guide(Date.parse(iso(-61)))).workshopState, "soon");
  assert.equal((await guide()).workshopState, "open");
  assert.deepEqual(
    (await guide()).workshops.map((w) => w.availability),
    Array(6).fill("Open"),
  );
  const { e } = await dashboard();
  const { revision } = await offer(e, now);
  for (const dto of [await publicOffer(e,now), await guide()]) {
    assert.doesNotMatch(JSON.stringify(dto), /"(left|capacity|used|occupied)":/);
  }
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
      phone: "9000000000",
      ieeeMembershipId: "",
      isIeeeMember: false,
      termsRevision: revision,
      quotePaise: 160000,
      workshop: String(i % 6),
    },
  });
  assert.equal((await offer(e, Date.parse(iso(-61)))).choices.length, 0);
  assert.equal((await offer(e, Date.parse(iso(-60)))).choices.length, 6);
  assert(
    (await guide()).workshops.every((t) => !t.venue && !t.start && !t.end),
  );
  assert(
    (await offer(e, now)).choices.every(
      (t) => !t.venue && !t.starts_at && !t.ends_at,
    ),
  );
  // Publishing controls are independent of sales, and all default to the safe preview.
  await assert.rejects(edit("toggle", { desk: "unexpected", enable: "yes" }));
  await assert.rejects(edit("toggle", { desk: "entry", enable: "maybe" }));
  const toggle = (desk, on) =>
    edit("toggle", { desk, enable: on ? "yes" : "no" });
  assert.doesNotMatch((await guide()).notice, /₹/);
  await toggle("prices", true);
  assert.match((await guide()).notice, /₹1600.*₹1200/);
  assert.doesNotMatch((await guide(Date.parse(iso(-61)))).notice, /₹/);
  await toggle("prices", false);
  await assert.rejects(toggle("seats", false));
  await toggle("instructors", false);
  assert(
    (await guide()).workshops.every((t) => !("left" in t) && !t.instructor),
  );
  await assert.rejects(toggle("seats", true));
  await toggle("instructors", true);
  // Announced dates, unpublished timetable: bookings are independent of
  // public session hours. Partial dates must still fail readiness.
  await query("UPDATE events SET time_tbc=1");
  assert.equal((await dashboard()).open,false);
  await query("UPDATE events SET date='2027-01-15T18:30:00.000Z',end_date='2027-01-17T18:29:59.000Z'");
  assert.equal((await dashboard()).open,true);
  assert.equal((await guide()).workshops.length,6);
  assert((await guide()).workshops.every(t=>!t.start && !t.end && !t.venue));
  await assert.rejects(toggle("timetable",true),/Confirm event times/);
  await query("UPDATE events SET time_tbc=0,date='2027-01-16T02:30:00Z',end_date='2027-01-17T15:30:00Z'");
  await toggle("timetable", true);
  assert((await guide()).workshops.every((t) => t.start && t.venue && t.end));
  assert(
    (await offer(e, now)).choices.every(
      (t) => t.starts_at && t.venue && t.ends_at,
    ),
  );
  await toggle("timetable", false);
  assert(
    (await guide()).workshops.every((t) => !t.start && !t.venue && !t.end),
  );
  await toggle("entry", true);
  assert.equal((await dashboard()).event.check_in_enabled, 1);
  await edit("sales", { enable: "no" });
  assert.equal((await dashboard()).event.registration_open, 0);
  assert.equal((await dashboard()).open, false);
  await edit("sales", { enable: "yes" });
  assert.equal((await dashboard()).event.registration_open, 1);
  assert.equal((await dashboard()).open, true);
  await toggle("scanners", true);
  assert.equal(
    (await dashboard()).tracks.filter(
      (t) => t.attendance_enabled && t.check_in_enabled,
    ).length,
    6,
  );
  await toggle("scanners", false);
  assert.equal(
    (await dashboard()).tracks.filter((t) => t.check_in_enabled).length,
    0,
  );
  await toggle("entry", false);
  await assert.rejects(toggle("scanners", true));
  await setInterest("u500",true);
  assert.equal((await interestReport("test")).length,0);
  const noChoice = input(0);
  delete noChoice.formResponses.workshop;
  assert(!(await createRegistration(noChoice)).ok);
  await edit("pause", { desk: "reservation" });
  assert.equal((await createRegistration(input(0))).ok, false);
  await edit("resume", { desk: "reservation" });
  const results = await burst("registration", 550, (i) =>
    createRegistration(input(i)),
  );
  const successful = results.filter((x) => x.ok);
  assert.equal(successful.length, 300, JSON.stringify(results[0]));
  assert.deepEqual(
    (await guide()).workshops.map((w) => w.availability),
    Array(6).fill("Full"),
  );
  assert.equal((await account("u500")).action.label,"I’m interested");
  await setInterest("u0",true);
  await setInterest("u500",true);
  await setInterest("u500",true);
  assert.equal((await interestReport("test")).length,1);
  assert.equal((await account("u500")).interested,true);
  assert.equal((await dashboard()).occupied,300);
  assert.equal((await row("SELECT count(*) n FROM event_waitlist")).n,0);
  await setInterest("u500",false);
  assert.equal((await interestReport("test")).length,0);
  const repeat = await createRegistration(input(0));
  assert.equal(repeat.registrationId, results[0].registrationId);
  const adjustments = Array.from({ length: 599 }, (_, i) => i + 1).filter(
    (n) => n % 100,
  );
  assert.equal(adjustments.length, 594);
  await edit("pause", { desk: "checkout" });
  assert.equal(
    (await startPayment(repeat.registrationId, "u0", () => assert.fail())).code,
    "CHECKOUT_PAUSED",
  );
  await edit("resume", { desk: "checkout" });
  const payments = [];
  await burst("fake checkout", 300, async (i) => {
    const total = ((160000 + adjustments[i]) / 100).toFixed(2),
      id = `fixture-${i}`;
    const paid = await startPayment(
      results[i].registrationId,
      "u" + i,
      async (_, request) => {
        const body = JSON.parse(request.body);
        const payment = {
          id,
          status: "pending",
          requested_amount: "1600.00",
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
  await edit("pause", { desk: "reservation" });
  async function notify(i, state = "paid") {
    const body = {
      id: `event-${i}-${state}`,
      type: `payment.${state}`,
      data: {
        payment: {
          ...payments[i],
          status: state,
          paid_at: state === "paid" ? new Date().toISOString() : "",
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
  // A finance confirmation and the later automatic callback must share one order.
  const {runRegistrationCommand} = await import('../src/server/admin/operations-commands.ts');
  const finance = {id:'test-admin',role:'admin'};
  const order = results[250].registrationId;
  const proof = {action:'confirm-payment', orderId:'fixture-250', amountPaise:160000+adjustments[250], reference:'UTR-250'};
  await assert.rejects(runRegistrationCommand({id:'u250',role:'user'}, order, proof));
  await assert.rejects(runRegistrationCommand(finance,order,{...proof,reference:''}),{code:'REFERENCE_REQUIRED'});
  await assert.rejects(runRegistrationCommand(finance,order,{...proof,amountPaise:160000}),{code:'CHECKOUT_CHANGED'});
  await assert.rejects(runRegistrationCommand(finance,order,{...proof,orderId:'other'}),{code:'CHECKOUT_CHANGED'});
  await query(`INSERT INTO payments(id,registration_id,event_id,provider,provider_order_id,status,confirmation_source,base_fee_paise,final_fee_paise)
    SELECT 'current-250',id,event_id,'paygate','fixture-250','pending','paygate',160000,160000 FROM registrations WHERE id=?`,[order]);
  // A retry can coexist with a failed QR. Never bypass a second live order or a review.
  await query(`INSERT INTO payments(id,registration_id,event_id,provider,provider_order_id,status,confirmation_source)
    SELECT 'previous-250',registration_id,event_id,'paygate','older-250','pending','paygate'
    FROM payments WHERE provider_order_id='fixture-250'`);
  await assert.rejects(runRegistrationCommand(finance,order,proof),{code:'LEDGER_CHANGED'});
  await query("UPDATE payments SET status='failed',manual_review=1 WHERE id='previous-250'");
  await assert.rejects(runRegistrationCommand(finance,order,proof),{code:'LEDGER_CHANGED'});
  await query("UPDATE payments SET manual_review=0 WHERE id='previous-250'");
  // The latest QR can expire before the phone reports the credit; the registration still holds the seat.
  await query("UPDATE registrations SET payment_data=json_set(payment_data,'$.providerStatus','expired') WHERE id=?",[order]);
  await assert.rejects(runRegistrationCommand(finance,order,proof),{code:'LEDGER_CHANGED'});
  await query("UPDATE payments SET status='failed' WHERE id='current-250'");
  const manuallyPaid = await runRegistrationCommand(finance,order,proof);
  assert.equal(manuallyPaid.registration.manualConfirmation.reference,proof.reference);
  assert.equal(manuallyPaid.registration.provider,'manual');
  assert(manuallyPaid.registration.ticketId);
  assert.deepEqual(await row("SELECT status,collected_paise FROM payments WHERE id='previous-250'"),{status:'failed',collected_paise:0});
  await assert.rejects(runRegistrationCommand(finance,results[251].registrationId,{...proof,orderId:'fixture-251',amountPaise:160000+adjustments[251]}),{code:'REFERENCE_USED'});
  await burst("signed fake payments", 300, notify);
  await burst("replays", 300, notify);
  assert.deepEqual(await row(`SELECT COUNT(*) AS n, SUM(collected_paise) AS total, confirmation_source AS source FROM payments WHERE provider_order_id='fixture-250'`),{n:1,total:proof.amountPaise,source:'admin'});
  await query(
    `UPDATE festival_editions SET override_mode='live',override_until=?`,
    [iso(400)],
  );
  await query(`UPDATE events SET check_in_enabled=0`);
  const confirmed = await account("u0");
  assert(confirmed.ticket);
  assert.equal(confirmed.qrState, "eligible");
  assert.equal(confirmed.action.label, "Show my ticket");
  await query(`UPDATE events SET check_in_enabled=1`);
  assert.equal((await account("u0")).action.label, "Show my ticket");
  assert.equal(
    (await account("u0", Date.parse("2027-01-17T15:30:00Z"))).qrState,
    "past",
  );
  await query(
    `UPDATE festival_editions SET override_mode=NULL,override_until=NULL`,
  );
  await edit("resume", { desk: "reservation" });
  await assert.rejects(
    edit("policy", { selection: "required", cutoff: "2027-01-07T08:00" }),
  );
  assert.equal(
    (
      await row(
        `SELECT session_id FROM festival_assignments JOIN registrations ON registrations.id=registration_id WHERE user_id='u0'`,
      )
    ).session_id,
    "0",
  );
  const stats = await row(
    `SELECT count(DISTINCT ticket_id) tickets,(SELECT registered_count FROM events) seats,(SELECT count(*) FROM notification_outbox) messages,(SELECT count(DISTINCT collected_paise) FROM payments WHERE collected_paise>0) amounts,(SELECT sum(collected_paise) FROM payments) collected FROM registrations WHERE registration_status='confirmed'`,
  );
  console.log(stats);
  assert.deepEqual(stats, {
    tickets: 300,
    seats: 300,
    messages: 300,
    amounts: 300,
    collected: 48000000 + adjustments.slice(0, 300).reduce((a, b) => a + b),
  });
  // The ledger above includes 300 different matching adjustments; revenue does not.
  assert.equal((await dashboard()).stats.collected, 48000000);
  const { paymentsSummary } = await import("../src/server/admin/service-payments.ts");
  const { summary } = await paymentsSummary(finance);
  assert.equal(summary.grossCollectedAmount, 480000);
  assert.equal(summary.manualCollectedAmount + summary.paygateCollectedAmount, 480000);
  const { addToSummary, emptySummary } = await import("../src/server/admin/operations-shared.ts");
  const eventTotals = addToSummary(emptySummary(), [
    { id: "member", final_fee_paise: 120000, collected_paise: 122501, refunded_paise: 122501 },
    { id: "pending", final_fee_paise: 160000, collected_paise: 0 },
  ]);
  assert.equal(eventTotals.paidAmount, 1200);
  assert.equal(eventTotals.refundedAmount, 1200);
  {
    const admin = { id: "test-admin", role: "admin" };
    const { editAttendee, editMember } =
      await import("../src/server/admin/corrections.server.ts");
    const { listAdminUsers } =
      await import("../src/server/admin/service-users.ts");
    const { getRegistration } =
      await import("../src/server/admin/service-registrations.ts");
    const asForm = (fields) => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      return form;
    };
    const member = (await listAdminUsers(admin, { q: "u0@example.invalid" }))
      .users[0];
    const profile = asForm({
      userId: member.id,
      name: "Corrected name",
      email: member.email,
      version: member.updatedAt,
    });
    await assert.rejects(editMember({ id: "u1", role: "user" }, profile), {
      code: "FORBIDDEN",
    });
    await editMember(admin, profile);
    await assert.rejects(editMember(admin, profile), { code: "STALE" });
    assert.equal(
      (await listAdminUsers(admin, { q: "Corrected name" })).users[0].id,
      member.id,
    );
    const regId = repeat.registrationId;
    const { runRegistrationCommand: command } =
      await import("../src/server/admin/operations-commands.ts");
    await assert.rejects(
      command({ id: "u0", role: "user" }, regId, { action: "cancel-paid" }),
      { code: "FORBIDDEN" },
    );
    const initial = (await getRegistration(admin, regId)).registration;
    await command(admin, regId, { action: "cancel-paid" });
    const cancelled = (await getRegistration(admin, regId)).registration;
    assert.equal(cancelled.registrationStatus, "cancelled");
    assert.equal(cancelled.paymentStatus, "paid");
    assert.equal((await dashboard()).occupied, 299);
    process.env.MAIL_DELIVERY_MODE = "redirect";

    const {sendClaimedRow} = await import("../src/server/mail/send.ts");
    const ticketMail=()=>row(`SELECT * FROM notification_outbox WHERE registration_id='${regId}' AND kind='ticket'`);
    assert.equal((await sendClaimedRow(await ticketMail())).status,"failed");
    assert.match((await ticketMail()).last_error,/NOTIFICATION_NO_LONGER_ELIGIBLE/);
    await command(admin, regId, { action: "restore" });
    assert.equal((await ticketMail()).status,"pending");
    process.env.MAIL_DELIVERY_MODE = "disabled";

    assert.equal((await dashboard()).occupied, 300);
    assert.equal(
      (await getRegistration(admin, regId)).registration.ticketId,
      initial.ticketId,
    );
    const pass = (await getRegistration(admin, regId)).registration;
    const correction = asForm({
      version: pass.updatedAt,
      name: "New Test",
      email: "new@example.invalid",
      phone: "9000000000",
      college: "New College",
      semester: "S2",
      programmeCode: "CSE",
      branch: "CSE",
      workshop: "1",
      referralCode: "FEST",
    });
    await assert.rejects(
      editAttendee({ id: "u0", role: "user" }, regId, correction),
      { code: "FORBIDDEN" },
    );
    await assert.rejects(editAttendee(admin, regId, correction), {
      code: "WORKSHOP",
    });
    correction.set("workshop", "0");
    await editAttendee(admin, regId, correction);
    assert.equal((await referralReport("test")).find(r=>r.code==="FEST").paid,1);
    await assert.rejects(editAttendee(admin, regId, correction), {
      code: "STALE",
    });
    const changed = (await getRegistration(admin, regId)).registration;
    assert.equal(changed.userName, "New Test");
    assert.equal(changed.ticketId, pass.ticketId);
    assert.equal(
      changed.formResponses.termsRevision,
      pass.formResponses.termsRevision,
    );
    assert.equal(
      (
        await row(
          `SELECT recipient FROM notification_outbox WHERE registration_id=(SELECT id FROM registrations WHERE user_id='u0')`,
        )
      ).recipient,
      "new@example.invalid",
    );
    assert.equal((await runOutboxPass()).blocked, 25);
    process.env.MAIL_DELIVERY_MODE = "allowlist";
    process.env.MAIL_ALLOWLIST = "capture@example.invalid";
    assert.equal((await runOutboxPass()).sent, 0);
    process.env.MAIL_ALLOWLIST = "new@example.invalid";
    const { setTransportForTesting: mockSmtp } =
      await import("../src/server/mail/transport.server.ts");
    mockSmtp({
      sendMail: async (m) => {
        assert.equal(m.to, "new@example.invalid");
        assert(m.text.includes("New Test"));
        return { accepted: [m.to] };
      },
    });
    assert.equal((await runOutboxPass({ limit: 1 })).sent, 1);
    assert.equal((await runOutboxPass()).sent, 0);
  }
  const { setTransportForTesting } =
    await import("../src/server/mail/transport.server.ts");
  let captured = 0;
  // A confirmed ticket must include its entry QR before the desk opens.
  await query("UPDATE events SET check_in_enabled=0");
  setTransportForTesting({
    sendMail: async (mail) => {
      assert.equal(mail.to, "capture@example.invalid");
      assert(
        mail.html.includes("cid:infinia-entry") &&
          mail.text.includes("16–17 January 2027"),
      );
      assert.equal(
        mail.attachments.filter((a) => a.contentType === "application/pdf")
          .length,
        1,
      );
      assert(
        mail.attachments.some(
          (a) => a.cid === "infinia-entry@ieeesahrdaya.com",
        ),
      );
      captured++;
      return { accepted: [mail.to] };
    },
  });
  process.env.MAIL_DELIVERY_MODE = "redirect";
  const start = performance.now();
  for (let i = 0; i < 12; i++) {
    const pass = await runOutboxPass();
    assert.equal(
      pass.sent,
      i === 11 ? 24 : 25,
      JSON.stringify(pass.errors.slice(0, 1)),
    );
  }
  assert.equal(captured, 299);
  await query("UPDATE events SET check_in_enabled=1");
  console.log("mail", { ms: Math.round(performance.now() - start), captured });
  assert.equal(
    (
      await row(
        `SELECT count(*) n FROM notification_outbox WHERE status='pending'`,
      )
    ).n,
    0,
  );
  // Keep each scanner in its own transaction: nested calls share the same lock.
  const snapshot = join(dir, "before-gates.sqlite");
  await getDatabaseSync().backup(snapshot);
  {
    const { attendanceCheckIn, correctAttendance } =
      await import("../src/server/attendance/service.ts");
    const operator = { id: "test-admin", role: "admin" };
    await query(
      `UPDATE event_sessions SET attendance_enabled=1,check_in_enabled=1`,
    );
    const tickets = (
      await query(
        `SELECT r.id,r.ticket_id ticketId,a.session_id sessionId FROM registrations r JOIN festival_assignments a ON a.registration_id=r.id WHERE r.registration_status='confirmed' ORDER BY r.user_id`,
      )
    ).rows;
    assert.equal(tickets.length, 300);
    const { createAssignment } =
      await import("../src/server/workspace/service.ts");
    const gates = {};
    for (let i = 0; i < 9; i++) {
      const id = `operator-${i}`;
      await query("INSERT INTO users(id,email) VALUES(?,?)", [
        id,
        `${id}@example.invalid`,
      ]);
      await createAssignment(operator, {
        userId: id,
        roleCode: "event_checkin",
        scopeType: "event",
        eventId: "test",
        startsAt: iso(-30),
        endsAt: iso(i === 8 ? -1 : 30),
      });
      gates["gate" + i] = { id, role: "user" };
    }
    const scan = (i, deviceId, sessionId = tickets[i].sessionId) =>
      attendanceCheckIn(gates[deviceId] ?? operator, {
        eventId: "test",
        sessionId,
        deviceId,
        ticketId: tickets[i].ticketId,
        idempotencyKey: `device-${deviceId}-${i}-${sessionId}`,
      });
    await assert.rejects(scan(0, "gate8"), { code: "FORBIDDEN" });
    await assert.rejects(
      correctAttendance(gates.gate0, {
        registrationId: tickets[0].id,
        sessionId: tickets[0].sessionId,
        action: "manual_add",
        note: "Not authorised",
      }),
      { code: "FORBIDDEN" },
    );
    const wrong = tickets[0].sessionId === "0" ? "1" : "0";
    await assert.rejects(scan(0, "gate0", wrong), { code: "WRONG_WORKSHOP" });
    await assert.rejects(
      correctAttendance(operator, {
        registrationId: tickets[0].id,
        sessionId: wrong,
        action: "manual_add",
        note: "Fixture correction",
      }),
      { code: "WRONG_WORKSHOP" },
    );
    await query(`UPDATE events SET attendance_qualification_locked=1`);
    await assert.rejects(scan(0, "desk"), {
      code: "ATTENDANCE_QUALIFICATION_LOCKED",
    });
    await query(`UPDATE events SET attendance_qualification_locked=0`);
    await edit("pause", {
      desk: "reservation",
      reason: "Admission rehearsal",
    });
    assert.equal((await personalSchedule("u0")).workshopCredit, false);
    const race = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) => scan(0, "gate" + i)),
    );
    assert.equal(
      race.filter((x) => x.status === "fulfilled").length,
      1,
      JSON.stringify(race.map((x) => x.reason?.code)),
    );
    assert.equal(
      race.filter((x) => x.reason?.code === "ALREADY_PRESENT").length,
      7,
    );
    const pass = await personalSchedule("u0");
    assert(
      pass.checkedIn &&
        pass.workshopCredit &&
        !("choices" in pass) &&
        !pass.session.starts_at &&
        !pass.session.venue,
    );
    assert.equal(pass.session.venue, "");
    assert.equal((await personalSchedule("u1")).workshopCredit, false);
    assert(
      (await scan(0, "gate" + race.findIndex((x) => x.status === "fulfilled")))
        .replayed,
    );
    const testMember=tickets[1];
    await query("UPDATE registrations SET ieee_member_id='012345678' WHERE id=?",[testMember.id]);
    const proofScan=(memberProof)=>attendanceCheckIn(gates.gate2,{...testMember,eventId:"test",idempotencyKey:"verify-ticket-01",deviceId:"gate2",memberProof});
    await assert.rejects(proofScan(),{code:"MEMBER_PROOF_REQUIRED"});
    await assert.rejects(proofScan("112345678"),{code:"MEMBER_PROOF_REQUIRED"});
    await proofScan("012345678");
    assert.equal((await row("SELECT count(*) n FROM admin_audit_log WHERE action='festival.member-proof'")).n,1);
    await assert.rejects(scan(1,"gate1"),{code:"ALREADY_PRESENT"});
    await burst("workshop check-in", 298, (i) => scan(i + 2, "gate" + (i % 8)));
    assert.equal(
      (await row(`SELECT count(*) n FROM attendance_records`)).n,
      300,
    );
    assert.equal(
      (
        await row(
          `SELECT count(DISTINCT registration_id) n FROM attendance_records`,
        )
      ).n,
      300,
    );
    assert.equal(
      (await row(`SELECT checked_in_count FROM events`)).checked_in_count,
      300,
    );
    assert.equal(
      (
        await row(
          "SELECT count(DISTINCT operator_id) n FROM attendance_records",
        )
      ).n,
      8,
    );
    await edit("resume", { desk: "reservation" });
    assert.equal((await personalSchedule("u0")).session.session_id, "0");
    console.log(
      "PASS: expired shift and volunteer correction denied, wrong workshop denied, manual credit denied, attendance lock, eight-way duplicate race, replay, 300 distinct admissions, checked-in assignment retained",
    );
  }
  closeDatabase();
  copyFileSync(snapshot, process.env.SQLITE_PATH);
  await checkDatabase();
  const releaseSeat = async (n) => {
    await query(
      `UPDATE registrations SET registration_status='cancelled' WHERE user_id=?`,
      ["u" + n],
    );
    await query(`UPDATE events SET registered_count=registered_count-1`);
  };
  const { joinWaitlist, getWaitlistState } =
    await import("../src/server/registration/attendee-surfaces.ts");
  const { reconcileEventWaitlist } =
    await import("../src/server/registration/waitlist.ts");
  const { campaign } = await import("../src/server/public/festival.server.ts");
  await query(`UPDATE events SET waitlist_enabled=1,check_in_enabled=1`);
  assert.equal((await campaign()).full, true);
  assert.equal((await account("u500")).action.label, "Join waitlist");
  const actor = { id: "u500", role: "user", email: "u500@example.invalid" };
  assert.equal((await getWaitlistState(actor, "test")).capacity, 300);
  await joinWaitlist(actor, "test", {});
  await reconcileEventWaitlist("test", new Date().toISOString());
  assert.equal((await getWaitlistState(actor, "test")).state.status, "waiting");
  const track = {
    session: "0",
    capacity: "85",
    release: "yes",
    prerequisites: "None",
    instructor: "Synthetic",
  };
  await assert.rejects(edit("track", track));
  await releaseSeat(294);
  await reconcileEventWaitlist("test", new Date().toISOString());
  assert.equal(
    (await account("u500")).action.label,
    "Claim seat before expiry",
  );
  await assert.rejects(edit("track", { ...track, capacity: "84" }));
  const claim = (i, workshop = "0") => ({
    ...input(i),
    formResponses: { ...input(i).formResponses, workshop },
  });
  const competing = await Promise.all([
    createRegistration(claim(501)),
    createRegistration(claim(500)),
  ]);
  assert(!competing[0].ok);
  assert(competing[1].ok, JSON.stringify(competing[1]));
  await releaseSeat(288);
  // Even an obsolete switch deadline must not offer a change to another track.
  await query("UPDATE festival_editions SET switch_until=?", [iso(90)]);
  const locked = await personalSchedule("u1");
  assert.equal(locked.session.session_id, "1");
  assert(!("choices" in locked));
  assert((await createRegistration(claim(507))).ok);
  await releaseSeat(282);
  await releaseSeat(276);
  await query(
    `INSERT INTO societies(id,name,slug) VALUES('test','Test','test')`,
  );
  await query(
    `INSERT INTO coupons(id,event_id,society_id,code,discount_percent,max_uses,is_active) VALUES('test','test','test','ONLYONE',10,1,1)`,
  );
  // A referral attributes the pass, but cannot stack a coupon on either fare.
  const declared = (i) => ({
    ...claim(i),
    formResponses: {
      ...claim(i).formResponses,
      quotePaise: 120000,
      ieeeMembershipId: "012345678",
      referralCode: "PIP",
    },
  });
  for (const change of [
    { ieeeMembershipId: "bad" },
    { referralCode: "**" },
    { referralCode: "UNKNOWN" },
    { quotePaise: 160000 },
    { ieeeMembershipId: "" },
  ]) {
    const candidate = declared(501);
    Object.assign(candidate.formResponses, change);
    assert.equal((await createRegistration(candidate)).ok, false);
  }
  assert.equal(
    (await createRegistration({ ...declared(501), couponCode: "ONLYONE" })).ok,
    false,
  );
  assert.equal((await row("SELECT used_count FROM coupons")).used_count, 0);
  const discounted = await Promise.all(
    [501, 502].map((i) => createRegistration(declared(i))),
  );
  assert.equal(
    discounted.filter((x) => x.ok).length,
    1,
    JSON.stringify(discounted),
  );
  assert.equal(discounted.find((x) => !x.ok)?.code, "MEMBER_CLAIM_CONFLICT");
  const member = await row(
    `SELECT final_fee_paise, discount_paise, json_extract(form_responses,'$.referralCode') ref FROM registrations WHERE ieee_member_id='012345678'`,
  );
  assert.equal(member.final_fee_paise, 120000);
  assert.equal(member.discount_paise, 40000);
  assert.equal(member.ref, "PIP");
  const friend = claim(503);
  friend.formResponses.referralCode = "pip";
  const delayed = await createRegistration(friend);
  assert(delayed.ok);
  assert.deepEqual(await myReferral("test-admin"),{code:"PIP",points:0,paid:0,pending:2});
  assert.equal((await referralReport("test")).find(r=>r.code==="PIP").pending,2);
  const late = await startPayment(
    delayed.registrationId,
    "u503",
    async (_, req) => {
      const body = JSON.parse(req.body);
      payments[503] = {
        ...payments[0],
        id: "late-503",
        transaction_note: "PayGate late-503",
        created_at: new Date().toISOString(),
        external_id: body.external_id,
        metadata: body.metadata,
        payable_amount: "1605.99",
        upi_uri: "upi://pay?pa=fixture@invalid&am=1605.99&tr=late-503",
      };
      return Response.json(payments[503], { status: 201 });
    },
  );
  assert(late.ok, JSON.stringify(late));
  await notify(503, "cancelled");
  assert.equal(
    (
      await row(
        `SELECT registration_status FROM registrations WHERE user_id='u503'`,
      )
    ).registration_status,
    "cancelled",
  );
  assert((await createRegistration(claim(504))).ok);
  await notify(503);
  const review = await row(
    `SELECT registration_status,ticket_id,json_extract(payment_data,'$.manualReview') review FROM registrations WHERE user_id='u503'`,
  );
  assert.equal(review.registration_status, "cancelled");
  assert(!review.ticket_id);
  assert.equal(review.review, 1);
  assert.equal(
    (
      await row(
        `SELECT count(*) n FROM festival_assignments a JOIN registrations r ON r.id=a.registration_id WHERE a.session_id='0' AND r.registration_status<>'cancelled'`,
      )
    ).n,
    50,
  );
  assert((await campaign()).full);
  const queueUser = (i) => ({
    id: "u" + i,
    role: "user",
    email: `u${i}@example.invalid`,
  });
  await joinWaitlist(queueUser(505), "test", {});
  await joinWaitlist(queueUser(506), "test", {});
  await query(`UPDATE event_waitlist SET joined_at=? WHERE user_id='u505'`, [
    iso(-2),
  ]);
  await releaseSeat(270);
  await reconcileEventWaitlist("test", new Date().toISOString());
  assert((await account("u505")).wait);
  const boundary = new Date().toISOString();
  await query(
    `UPDATE event_waitlist SET offer_expires_at=? WHERE user_id='u505'`,
    [boundary],
  );
  assert.equal((await account("u505", Date.parse(boundary))).wait, null);
  const promotion = await reconcileEventWaitlist("test", boundary);
  assert.equal(promotion.expired, 1);
  assert.equal(promotion.offered, 1);
  assert((await account("u506")).wait);
  assert(!(await createRegistration(claim(505))).ok);
  console.log("PASS: QR state under pause, offer expiry and next promotion");
  console.log(
    "PASS: block waitlist, reserved offer claim, final workshop choice, one ID per member pass and referral attribution, late payment after reuse",
  );
} finally {
  mock.timers.reset();
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
}
