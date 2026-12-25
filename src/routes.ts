import { index, layout, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  route("install", "routes/install.tsx"),
  route("search-index.json", "routes/search-index.ts"),
  route("healthz", "routes/healthz.ts"),
  // Sign-in. These three modules existed but were never mounted, so every
  // `requireUser` redirect to /auth/google answered 404 — sign-in was broken.
  route("auth/google", "routes/auth.google.ts"),
  route("auth/google/callback", "routes/auth.google.callback.ts"),
  route("auth/logout", "routes/auth.logout.ts"),
  // Public file serving from the uploads volume (replaces the legacy /api/files).
  route("files/:collection/:recordId/:filename", "routes/files.$collection.$recordId.$filename.ts"),
  // Admin form uploads: one image, one column, capability-checked.
  route("api/admin/societies/:id/:field/:filename", "routes/api.admin-societies.$id.$field.$filename.ts"),
  route("api/uploads/:collection/:recordId/:field", "routes/api.uploads.$collection.$recordId.$field.ts"),

  // Registration command surface (phase 2). Replaces the legacy /api/*
  // routes with app-server endpoints.
  route("api/registrations/:id/payment", "routes/api.registrations.$id.payment.ts"),
  route("api/registrations/:id/payment/reconcile", "routes/api.registrations.$id.payment.reconcile.ts"),
  // Attendee surfaces the browser already called but the port had not grown.
  route("api/events/:id/coupons", "routes/api.events.$id.coupons.ts"),
  route("api/webhooks/paygate", "routes/api.webhooks.paygate.ts"),

  // Generic collection surface (phase 4). Replaces the browser's direct
  // Record collection access; policy-gated and filter-allow-listed.

  // Workspace surface (phase 4). Same authorization calls the legacy hooks
  // made, so the rules did not drift.
  route("api/festival-draft", "routes/api.festival-draft.ts"),
  route("api/session", "routes/api.session.ts"),
  route("api/workspace/me", "routes/api.workspace.me.ts"),
  route("api/workspace/assignments", "routes/api.workspace.assignments.ts"),
  route("api/workspace/assignments/:id", "routes/api.workspace.assignments.$id.ts"),
  route("api/workspace/users/search", "routes/api.workspace.users.search.ts"),
  route("api/workspace/profile", "routes/api.workspace.profile.ts"),
  route("api/workspace/events/:id/workflow", "routes/api.workspace.events.$id.workflow.ts"),
  route("api/workspace/check-in", "routes/api.workspace.check-in.ts"),

  // Admin surface (phase 4). Branch capabilities see every event; a scoped actor
  // sees only the events where they hold the capability.
  // The administrative surfaces read through their route loaders and write
  // through their route actions, so the browser API they used to call is gone.

  // Attendance V2 (phase 5). Append-only records; state is derived from history.
  route("api/events/:id/attendance/sessions", "routes/api.events.$id.attendance.sessions.ts"),
  route("api/events/:id/attendance/qualification/lock", "routes/api.events.$id.attendance.qualification.lock.ts"),
  route("api/events/:id/attendance/qualification/reopen", "routes/api.events.$id.attendance.qualification.reopen.ts"),
  route("api/event-sessions/:id", "routes/api.event-sessions.$id.ts"),
  route("api/workspace/attendance/context", "routes/api.workspace.attendance.context.ts"),
  route("api/workspace/attendance/sessions/:id/state", "routes/api.workspace.attendance.sessions.$id.state.ts"),
  route("api/workspace/attendance/check-in", "routes/api.workspace.attendance.check-in.ts"),
  route("api/workspace/attendance/correct", "routes/api.workspace.attendance.correct.ts"),

  // Certificates (phase 6). The asset route is the only way to read template
  // artwork, and it is capability-gated with the filename pinned to the row.
  route("api/events/:eventId/certificate-templates", "routes/api.events.$eventId.certificate-templates.ts"),
  route("api/certificate-templates/:id", "routes/api.certificate-templates.$id.ts"),
  route("api/certificate-templates/:id/assets/:field/:filename", "routes/api.certificate-templates.$id.assets.$field.$filename.ts"),
  route("api/certificate-templates/:id/publish", "routes/api.certificate-templates.$id.publish.ts"),
  route("api/certificate-templates/:id/archive", "routes/api.certificate-templates.$id.archive.ts"),
  route("api/certificate-templates/:id/new-version", "routes/api.certificate-templates.$id.new-version.ts"),
  route("api/certificate-templates/:id/test-email", "routes/api.certificate-templates.$id.test-email.ts"),
  route("api/events/:eventId/certificates/candidates", "routes/api.events.$eventId.certificates.candidates.ts"),
  route("api/events/:eventId/certificates/audience/preview", "routes/api.events.$eventId.certificates.audience.preview.ts"),
  route("api/events/:eventId/certificates/issue", "routes/api.events.$eventId.certificates.issue.ts"),
  route("api/events/:eventId/certificates/:certificateId/revoke", "routes/api.events.$eventId.certificates.$certificateId.revoke.ts"),
  route("api/events/:eventId/certificates/:certificateId/supersede", "routes/api.events.$eventId.certificates.$certificateId.supersede.ts"),
  route("api/events/:eventId/certificate-batches", "routes/api.events.$eventId.certificate-batches.ts"),
  route("api/events/:eventId/certificate-batches/:batchId/delivery", "routes/api.events.$eventId.certificate-batches.$batchId.delivery.ts"),
  route("api/events/:eventId/certificate-batches/:batchId/send", "routes/api.events.$eventId.certificate-batches.$batchId.send.ts"),
  route("api/events/:eventId/certificate-batches/:batchId/retry-failed", "routes/api.events.$eventId.certificate-batches.$batchId.retry-failed.ts"),
  route("api/events/:eventId/certificate-mail/readiness", "routes/api.events.$eventId.certificate-mail.readiness.ts"),
  route("api/certificates/registry", "routes/api.certificates.registry.ts"),
  route("api/certificates/verify/:token", "routes/api.certificates.verify.$token.ts"),
  route("api/certificates/verify-id/:credentialId", "routes/api.certificates.verify-id.$credentialId.ts"),
  route("api/certificates/render/:token/manifest", "routes/api.certificates.render.$token.manifest.ts"),
  route("api/certificates/render/:token/render-base", "routes/api.certificates.render.$token.render-base.ts"),
  route("_", "routes/oauth-popup-result.tsx"),
  route("robots.txt", "routes/robots.ts"),
  route("sitemap.xml", "routes/sitemap.ts"),
  layout("routes/branch-layout.tsx", [
    index("routes/index.tsx"),
    route("events", "routes/events.tsx"),
    route("infinia", "routes/infinia.tsx"),
    route("infinia/campus", "routes/infinia.campus.tsx"),
    route("infinia/:year", "routes/infinia.$year.tsx"),
    route("societies", "routes/societies.tsx"),
  ]),
  route("flagships", "routes/flagships.tsx"),
  route("flagships/:slug/:year", "routes/flagships.$slug.$year.tsx"),
  route("flagships/:slug", "routes/flagships.$slug.tsx"),
  route("events/:slug/calendar.ics", "routes/events.$slug.calendar.ts"),
  // Static sibling of events/:slug (like societies/wie): the bespoke story
  // chunk must only ship for this slug, not for every event detail.
  route("events/sustainx", "routes/events_.sustainx.tsx"),
  route("events/:slug", "routes/events.$slug.tsx"),
  route("my-infinia", "routes/my-infinia.tsx"),
  route("my-infinia/calendar.ics", "routes/my-infinia-calendar.ts"),
  route("my-events", "routes/my-events.tsx"),
  route("societies/wie", "routes/societies_.wie.tsx"),
  route("societies/:slug", "routes/societies_.$slug.tsx"),
  route("full-execom", "routes/full-execom.tsx"),
  route("blog/:slug", "routes/retired-articles.ts"),
  route("about", "routes/about.tsx"),
  route("contact", "routes/contact.tsx"),
  route("pricing", "routes/pricing.tsx"),
  route("shipping-and-delivery-policy", "routes/shipping-and-delivery-policy.tsx"),
  route("terms-and-conditions", "routes/terms-and-conditions.tsx"),
  route("privacy-policy", "routes/privacy-policy.tsx"),
  route("refund-and-cancellation-policy", "routes/refund-and-cancellation-policy.tsx"),
  route("register/:eventId", "routes/register.$eventId.tsx"),
  route("payment/:registrationId", "routes/payment.$registrationId.tsx"),
  route("ticket/:ticketId/qr.png", "routes/ticket-qr.$ticketId.ts"),
  route("registrations/:id/receipt.pdf", "routes/registration-receipt.$id.ts"),
  route("ticket/:ticketId", "routes/ticket.$ticketId.tsx"),
  route("c/:token/certificate.png", "routes/certificate-png.$token.ts"),
  route("c/:token/certificate.pdf", "routes/certificate-pdf.$token.ts"),
  route("c/:token", "routes/c.$token.tsx"),
  route("verify", "routes/verify.tsx"),

  route("admin", "routes/admin.tsx", [
    index("routes/admin.dashboard.tsx"),
    route("infinia", "routes/admin.infinia.tsx"),
    route("find", "routes/admin.find.ts"),
    route("dashboard", "routes/admin.dashboard-redirect.ts"),
    // Seven principal destinations. Everything a page used to do on its own is a
    // tab inside one of them; the old addresses are redirects.
    route("people", "routes/admin.people.tsx"),
    route("finance", "routes/admin.finance.tsx"),
    // Canonical Societies workspace. The old /admin/website address mounts
    // the same module (POST-safe: a stale page posting there still reaches
    // the action) until bookmarks and printed links have had time to move.
    route("societies", "routes/admin.website.tsx", { id: "admin-societies" }),
    route("website", "routes/admin.website.tsx", { id: "admin-website-legacy" }),
    route("settings", "routes/admin.settings.tsx"),
    route("events", "routes/admin.events.index.tsx"),
    route("events/export.csv", "routes/admin.events-export.ts"),
    route("events/new", "routes/admin.events.new.tsx"),
    route("events/registrations", "routes/admin.events.registrations.tsx"),
    route("events/registrations.csv", "routes/admin.events.registrations-export.ts"),
    route("events/certificates", "routes/admin.events.certificates.tsx"),
    route("events/certificates.csv", "routes/admin.events.certificates-export.ts"),
    route("events/:id", "routes/admin.events.$id.tsx"),
    // The scan desk is an imperative tool (camera, keyboard wedge), not a report.
    route("database", "routes/admin.database.tsx"),
    route("mail/compose", "routes/admin.mail.compose.tsx"),
    route("mail", "routes/admin.mail.tsx"),
    route("schedule", "routes/admin.schedule.tsx"),
    route("check-in", "routes/admin.check-in.tsx"),
    route("check-in/roster", "routes/admin.check-in.roster.ts"),
    // Legacy addresses, kept as redirects.
    route("payments", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-payments" }),
    route("data-health", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-data-health" }),
    route("users", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-users" }),
    route("access", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-access" }),
    route("execom", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-execom" }),
    route("execom/new", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-execom-new" }),
    route("execom/:id/edit", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-execom-edit" }),
    route("registrations", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-registrations" }),
    // The attendee drawer is still its own page; it is the last admin surface on
    // the old transport and gets rebuilt with the event workspace tabs.
    route("registrations/:id", "routes/admin.registrations.$id.tsx"),
    route("certificates", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-certificates" }),
    route("societies/new", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-societies-new" }),
    route("societies/:id/edit", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-societies-edit" }),
    route("events/:id/edit", "routes/admin.legacy-redirect.ts", { id: "admin-legacy-event-edit" }),
  ]),
] satisfies RouteConfig;
