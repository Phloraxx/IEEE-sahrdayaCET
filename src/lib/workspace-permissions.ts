import { ALL_CAPABILITIES, CANONICAL_ROLE_LABELS, CANONICAL_ROLE_SCOPES, ROLE_ALIASES, type CanonicalRole } from "@/server/authz/capabilities";

/**
 * Role definitions, derived from the server's canonical tables.
 *
 * This used to be a second hand-written copy of the same facts (labels and
 * scopes per role) that had to be kept in sync with `authz/capabilities` by
 * discipline. There is one table now; the client only shapes it for display.
 */
export type WorkspaceRoleCode = CanonicalRole;

export const WORKSPACE_ROLE_DEFINITIONS: Record<
  WorkspaceRoleCode,
  { label: string; scopes: readonly WorkspaceScopeType[] }
> = Object.fromEntries(
  (Object.keys(CANONICAL_ROLE_SCOPES) as CanonicalRole[]).map((role) => [
    role,
    { label: CANONICAL_ROLE_LABELS[role], scopes: [...CANONICAL_ROLE_SCOPES[role]] },
  ]),
) as unknown as Record<WorkspaceRoleCode, { label: string; scopes: readonly WorkspaceScopeType[] }>;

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

export function roleLabel(roleCode: string): string {
  const canonical = canonicalWorkspaceRole(roleCode);
  return canonical ? WORKSPACE_ROLE_DEFINITIONS[canonical].label : roleCode.replaceAll("_", " ");
}
