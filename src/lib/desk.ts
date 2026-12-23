import type { WorkspaceMe } from "./workspace-permissions";

export function destinations(w: WorkspaceMe) {
  const has = (key: WorkspaceMe["capabilities"][number]) =>
    w.capabilities.includes(key);
  const wide = (key: WorkspaceMe["capabilities"][number]) =>
    w.branchCapabilities.includes(key);
  const admin = w.legacyRole === "admin";
  const society = (key: WorkspaceMe["capabilities"][number]) =>
    wide(key) ||
    w.assignments.some(
      (a) => a.scopeType === "society" && a.capabilities.includes(key),
    );
  const entries: [string, string, boolean][] = [
    [
      "Overview",
      "/admin",
      has("registrations.manage") ||
        (!has("events.view") && !has("checkin.manage")),
    ],
    ["INFINIA", "/admin/infinia", admin && wide("events.publish")],
    ["Events", "/admin/events", has("events.view")],
    ["Registrations", "/admin/events/registrations", has("registrations.view")],
    ["Schedule", "/admin/schedule", w.legacyRole === "execom"],
    ["Check-in", "/admin/check-in", has("checkin.manage")],
    ["Finance", "/admin/finance", !admin && wide("finance.view")],
    ["Certificates", "/admin/events/certificates", has("certificates.view")],
    ["Mail", "/admin/mail", admin],
    [
      "People",
      admin ? "/admin/people" : "/admin/people?tab=access",
      admin || society("assignments.manage"),
    ],
    ["Societies", "/admin/societies", society("societies.view")],
    ["Database", "/admin/database", admin],
    ["Settings", "/admin/settings", wide("technical.manage")],
  ];
  return entries
    .filter(([, , visible]) => visible)
    .map(([label, to]) => ({ label, to }));
}
export function readPreference(cookies: string, id: string, key: string) {
  return (
    cookies
      .split(/;\s*/)
      .find((c) => c.startsWith(`desk-${id}-${key}=`))
      ?.slice(`desk-${id}-${key}=`.length) || ""
  );
}
export function remember(id: string, key: string, value: string) {
  // Router navigations request /admin.data, outside the /admin cookie path.
  // Keep record paths off public page and asset requests.
  for (const path of key === "recent" ? ["/admin", "/admin.data"] : ["/admin"]) {
    document.cookie = `desk-${id}-${key}=${value}; Path=${path}; SameSite=Lax; Max-Age=31536000${location.protocol === "https:" ? "; Secure" : ""}`;
  }
}
