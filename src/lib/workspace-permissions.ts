import { ALL_CAPABILITIES, ROLE_ALIASES } from "@/server/authz/capabilities";

export const WORKSPACE_ROLE_DEFINITIONS = {
  organizer: { label: "Organizer", scopes: ["branch", "society", "event"] },
  finance: { label: "Finance", scopes: ["branch", "society", "event"] },
  registration_staff: { label: "Registration Staff", scopes: ["event"] },
  checkin_staff: { label: "Check-in Staff", scopes: ["event"] },
  content_editor: { label: "Content Editor", scopes: ["branch", "society", "event"] },
} as const;

export type WorkspaceRoleCode = keyof typeof WORKSPACE_ROLE_DEFINITIONS;
export type WorkspaceScopeType = "branch" | "society" | "event";

/** Single source of truth shared with `@/server/authz/capabilities`. */
export const HISTORICAL_ROLE_ALIASES: Record<string, WorkspaceRoleCode> = ROLE_ALIASES;

export function canonicalWorkspaceRole(roleCode: string): WorkspaceRoleCode | "" {
  if (roleCode in WORKSPACE_ROLE_DEFINITIONS) return roleCode as WorkspaceRoleCode;
  return HISTORICAL_ROLE_ALIASES[roleCode] ?? "";
}

export function roleSupportsScope(roleCode: WorkspaceRoleCode, scope: WorkspaceScopeType): boolean {
  return (WORKSPACE_ROLE_DEFINITIONS[roleCode].scopes as readonly string[]).includes(scope);
}

/**
 * One list, re-exported.
 *
 * The capability vocabulary used to be defined twice — here and in
 * `server/authz/capabilities.ts` — and the two had to be kept in sync by hand.
 */
export const WORKSPACE_CAPABILITIES = ALL_CAPABILITIES;

export type WorkspaceCapability = (typeof WORKSPACE_CAPABILITIES)[number];

export interface WorkspaceAssignment {
  id: string;
  userId: string;
  /** Raw storage code; use accessRole for the simplified role vocabulary. */
  roleCode: string;
  accessRole?: WorkspaceRoleCode | "";
  title: string;
  scopeType: WorkspaceScopeType;
  societyId: string;
  eventId: string;
  term: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  source: string;
  createdBy?: string;
  notes: string;
  capabilities: WorkspaceCapability[];
  userName?: string;
  userEmail?: string;
  societyName?: string;
  eventTitle?: string;
}

export interface WorkspaceMe {
  hasWorkspace: boolean;
  legacyRole: string;
  capabilities: WorkspaceCapability[];
  branchCapabilities: WorkspaceCapability[];
  assignments: WorkspaceAssignment[];
}

/**
 * The permission facts the workspace helpers read.
 *
 * Deliberately narrower than `WorkspaceMe`: `/api/session` answers these four
 * fields without loading the assignment list, and both shapes satisfy it.
 */
export interface WorkspaceAccess {
  hasWorkspace: boolean;
  legacyRole: string;
  capabilities: readonly WorkspaceCapability[];
  branchCapabilities: readonly WorkspaceCapability[];
}

export function hasWorkspaceCapability(
  workspace: WorkspaceAccess | null | undefined,
  capability: WorkspaceCapability,
): boolean {
  return Boolean(workspace?.capabilities.includes(capability));
}


export function hasScopedWorkspaceCapability(
  workspace: WorkspaceMe | null | undefined,
  capability: WorkspaceCapability,
  context: { societyId?: string; eventId?: string } = {},
): boolean {
  if (!workspace) return false;
  if (workspace.branchCapabilities.includes(capability)) return true;
  return workspace.assignments.some((assignment) => {
    if (!assignment.active || !assignment.capabilities?.includes(capability)) return false;
    if (assignment.scopeType === "branch") return true;
    if (assignment.scopeType === "society") return Boolean(context.societyId) && assignment.societyId === context.societyId;
    if (assignment.scopeType === "event") return Boolean(context.eventId) && assignment.eventId === context.eventId;
    return false;
  });
}

export function canAccessWorkspacePath(
  workspace: WorkspaceAccess | null | undefined,
  pathname: string,
): boolean {
  if (!workspace?.hasWorkspace) return false;
  const path = pathname.replace(/\/$/, "") || "/";
  if (path === "/admin") return true;
  const has = (capability: WorkspaceCapability) => hasWorkspaceCapability(workspace, capability);
  const branchHas = (capability: WorkspaceCapability) => workspace.branchCapabilities.includes(capability);
  if (path === "/admin/dashboard") return has("registrations.view") || has("reports.view") || branchHas("technical.manage");
  if (path === "/admin/events" || path.startsWith("/admin/events/")) return has("events.view");
  if (path === "/admin/registrations") return has("registrations.view");
  if (path.startsWith("/admin/registrations/")) return has("registrations.view") || has("finance.view");
  if (path === "/admin/certificates" || path.startsWith("/admin/certificates/")) return has("certificates.view");
  if (path === "/admin/payments" || path.startsWith("/admin/payments/")) return branchHas("finance.view");
  if (path === "/admin/check-in" || path.startsWith("/admin/check-in/")) return has("checkin.manage");
  if (path === "/admin/data-health" || path.startsWith("/admin/data-health/")) return branchHas("technical.manage");
  if (path === "/admin/societies" || path.startsWith("/admin/societies/")) return has("societies.view");
  if (path === "/admin/access" || path.startsWith("/admin/access/")) return has("assignments.manage");
  if (path === "/admin/users" || path.startsWith("/admin/users/")) return workspace.legacyRole === "admin";
  if (path === "/admin/execom" || path.startsWith("/admin/execom/")) return workspace.legacyRole === "admin";
  return false;
}

export function preferredWorkspacePath(workspace: WorkspaceAccess | null | undefined): string {
  if (!workspace?.hasWorkspace) return "/";
  const has = (capability: WorkspaceCapability) => hasWorkspaceCapability(workspace, capability);
  if (has("checkin.manage") && !has("registrations.manage") && !has("events.edit")) return "/admin/check-in";
  if (has("technical.manage") || has("registrations.view")) return "/admin/dashboard";
  if (workspace.branchCapabilities?.includes("finance.view")) return "/admin/payments";
  if (has("events.view")) return "/admin/events";
  if (has("societies.view")) return "/admin/societies";
  return "/admin";
}

export function roleLabel(roleCode: string): string {
  const canonical = canonicalWorkspaceRole(roleCode);
  return canonical ? WORKSPACE_ROLE_DEFINITIONS[canonical].label : roleCode.replaceAll("_", " ");
}
