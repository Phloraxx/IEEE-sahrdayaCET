/**
 * Workspace capability and role tables — the browser-safe half of the
 * authorization model.
 *
 * These tables used to live in `src/server/authz/capabilities.ts`, so the
 * one browser-side consumer (`src/lib/workspace-permissions.ts`) runtime-
 * imported a server module and shipped all of them to public pages. They
 * are pure data with no imports, so they live here and the server module
 * re-exports them alongside the decision functions (which stay server-side
 * because they are the enforcement half). Browser code imports only this
 * module; see the ESLint boundary rule in `eslint.config.mjs`.
 */

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

export const ALL_CAPABILITIES = [
	"workspace.view",
	"events.view",
	"events.create",
	"events.edit",
	"events.publish",
	"events.cancel",
	"events.archive",
	"events.complete",
	"registrations.view",
	"registrations.manage",
	"registrations.manual",
	"checkin.manage",
	"finance.view",
	"finance.manage",
	"societies.view",
	"societies.edit",
	"assignments.manage",
	"content.manage",
	"execom.manage",
	"reports.view",
	"technical.manage",
	"certificates.view",
	"certificates.manage_templates",
	"certificates.issue",
	"certificates.send",
	"certificates.revoke",
] as const;

export type Capability = (typeof ALL_CAPABILITIES)[number];

/** The legacy `users.role` values. */
export const USER_ROLES = ["admin", "chair", "user", "content"] as const;
export type UserRole = (typeof USER_ROLES)[number];

// ---------------------------------------------------------------------------
// Canonical roles
// ---------------------------------------------------------------------------

export const CANONICAL_ROLE_CAPABILITIES = {
	organizer: [
		"workspace.view",
		"events.view",
		"events.create",
		"events.edit",
		"events.publish",
		"events.cancel",
		"events.archive",
		"events.complete",
		"registrations.view",
		"registrations.manage",
		"registrations.manual",
		"checkin.manage",
		"assignments.manage",
		"societies.view",
		"societies.edit",
		"reports.view",
		"certificates.view",
		"certificates.manage_templates",
		"certificates.issue",
		"certificates.send",
		"certificates.revoke",
	],
	finance: ["workspace.view", "events.view", "finance.view", "finance.manage"],
	registration_staff: [
		"workspace.view",
		"events.view",
		"registrations.view",
		"registrations.manage",
		"registrations.manual",
	],
	checkin_staff: ["workspace.view", "events.view", "registrations.view", "checkin.manage"],
	content_editor: ["workspace.view", "events.view", "societies.view", "content.manage"],
} as const satisfies Record<string, readonly Capability[]>;

export type CanonicalRole = keyof typeof CANONICAL_ROLE_CAPABILITIES;

/**
 * Historical role codes, aliased onto canonical roles so existing records keep
 * working without a data rewrite. Copied verbatim from the legacy hook.
 */
export const ROLE_ALIASES: Record<string, CanonicalRole> = {
	branch_chair: "organizer",
	branch_vice_chair: "organizer",
	branch_secretary: "organizer",
	branch_joint_secretary: "organizer",
	branch_counselor: "organizer",
	branch_faculty_coordinator: "organizer",
	branch_treasurer: "finance",
	branch_content: "content_editor",
	branch_webmaster: "content_editor",
	society_faculty: "organizer",
	society_chair: "organizer",
	society_vice_chair: "organizer",
	society_secretary: "organizer",
	society_treasurer: "finance",
	society_content: "content_editor",
	event_lead: "organizer",
	event_registration: "registration_staff",
	event_checkin: "checkin_staff",
	event_content: "content_editor",
	event_finance: "finance",
};

/**
 * `society_team` was a genuine view-only historical assignment. It is not
 * offered for new grants, but retaining its narrow capabilities avoids silently
 * escalating or breaking an existing directory assignment.
 */
export const ROLE_CAPABILITIES: Record<string, readonly Capability[]> = {
	...CANONICAL_ROLE_CAPABILITIES,
	society_team: ["workspace.view", "events.view", "societies.view"],
};

// Apply the aliases so ROLE_CAPABILITIES is complete.
for (const [alias, canonical] of Object.entries(ROLE_ALIASES)) {
	ROLE_CAPABILITIES[alias] = CANONICAL_ROLE_CAPABILITIES[canonical];
}

export type ScopeType = "branch" | "society" | "event";

/** Which scopes each canonical role may be granted at. */
/** Human labels for the canonical roles. One table, shared with the client. */
export const CANONICAL_ROLE_LABELS: Record<CanonicalRole, string> = {
	organizer: "Organizer",
	finance: "Finance",
	registration_staff: "Registration Staff",
	checkin_staff: "Check-in Staff",
	content_editor: "Content Editor",
};

export const CANONICAL_ROLE_SCOPES: Record<CanonicalRole, readonly ScopeType[]> = {
	organizer: ["branch", "society", "event"],
	finance: ["branch", "society", "event"],
	registration_staff: ["event"],
	checkin_staff: ["event"],
	content_editor: ["branch", "society", "event"],
};

