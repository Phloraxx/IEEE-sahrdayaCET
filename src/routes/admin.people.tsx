/**
 * `/admin/people` — the one place people are administered.
 *
 * Members (accounts, roles, membership evidence), the executive committee
 * directory, and workspace appointments were three separate pages, each loading
 * its own copy of the same facts through the browser API. They are three tabs of
 * one workspace now: one loader answers the tab that was asked for, and every
 * write is an intent on this route's action.
 */
import { Link, useFetcher, useLoaderData, useNavigation, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useEffect, useState } from "react";
import { KeyRound, Pencil, Plus, Search, Trash2, UserCheck, Users, X } from "lucide-react";

import { PanelHeader } from "@/components/admin/panel-header";
import { SearchField } from "@/components/admin/search-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { buildFileUrl } from "@/lib/records";
import { CANONICAL_ROLE_CAPABILITIES } from "@/lib/capabilities";
import { formatDateCell, formatDateShort } from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";
import {
  roleLabel,
  roleSupportsScope,
  WORKSPACE_ROLE_DEFINITIONS,
  type WorkspaceRoleCode,
} from "@/lib/workspace-permissions";
import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listAdminUsers, changeUserRole } from "@/server/admin/service";
import { setVerifiedMembership } from "@/server/registration/membership";
import { listAssignments, createAssignment, deactivateAssignment, searchUsers } from "@/server/workspace/service";
import { listExecom, listSocietyOptions } from "@/server/admin/directory";
import { createCatalogRecord, deleteCatalogRecord, updateCatalogRecord } from "@/server/admin/catalog";
import { storeImageUpload } from "@/server/uploads/store";
import { parseExecomDelete, parseExecomSave } from "@/server/admin/boundary-schemas";

const TABS = [
  { id: "members", label: "Members" },
  { id: "execom", label: "Executive committee" },
  { id: "access", label: "Access & roles" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function isTab(value: string | null): value is Tab {
  return TABS.some((tab) => tab.id === value);
}

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor, workspace } = await requireWorkspace(request);
    const url = new URL(request.url);
    const requested = url.searchParams.get("tab");
    const tab: Tab = isTab(requested) ? requested : "members";
    const isAdmin = actor.role === "admin";
    const wide = workspace.branchCapabilities.includes("assignments.manage");
    const managed = workspace.assignments.filter(
      (a) => a.scopeType === "society" && a.capabilities.includes("assignments.manage"),
    );
    if (!wide && !managed.length) throw new Response(null, { status: 403 });

    if (tab === "members") {
      // The directory is administrator-only by policy, not by capability: an
      // admin capability must not widen a `self` collection.
      if (!isAdmin) return { tab, isAdmin, isPlatformAdmin: false, workspace: null, members: null, actorId: actor.id, committee: [] };
      const members = await listAdminUsers(actor, {
        q: url.searchParams.get("q") ?? undefined,
        role: url.searchParams.get("role") ?? undefined,
        page: Number(url.searchParams.get("page") ?? 1) || 1,
        perPage: 9,
      });
      // One identity: the committee entry (if any) for people on this page, so
      // the inspector can show account + committee together without a second tab.
      const pageIds = new Set(members.users.map((u) => u.id));
      const pageEmails = new Set(members.users.map((u) => u.email.toLowerCase()));
      const committee = (await listExecom())
        .filter((e) => pageIds.has(e.userId) || pageEmails.has(e.email.toLowerCase()))
        .map((e) => ({ id: e.id, name: e.name, position: e.position, societyName: e.societyName, term: e.term, email: e.email, userId: e.userId }));
      return { tab, isAdmin, isPlatformAdmin: false, workspace: null, members, actorId: actor.id, committee };
    }

    if (tab === "execom") {
      if (!isAdmin) throw new Response(null, { status: 403 });
      const [execom, societies] = await Promise.all([listExecom(), listSocietyOptions()]);
      // Duplicate-aware create: account matches for the "check first" step.
      const check = url.searchParams.get("check")?.trim() ?? "";
      const accountMatches = check.length >= 2 ? (await listAdminUsers(actor, { q: check, perPage: 5 })).users : [];
      return {
        tab,
        isAdmin,
        isPlatformAdmin: false,
        workspace: null,
        execom,
        societies,
        accountMatches,
        check,
        editingId: url.searchParams.get("member") ?? "",
      };
    }

    // access
    const scopeType: "branch" | "society" =
      !wide || url.searchParams.get("scope") === "society" ? "society" : "branch";
    const scopeId = scopeType === "society" ? url.searchParams.get("society") || managed[0]?.societyId || "" : "";
    if (!wide && !managed.some((a) => a.societyId === scopeId)) throw new Response(null, { status: 403 });
    const [societies, assignments] = await Promise.all([
      listSocietyOptions(),
      scopeType === "society" && !scopeId
        ? Promise.resolve({ assignments: [] })
        : listAssignments(actor, scopeType, scopeId).catch((error: unknown) => {
            // A society this caller cannot administer is not a fault; the panel
            // simply shows nothing and the create form stays closed for it.
            if (error instanceof AppError && error.status === 403) return { assignments: [] };
            throw error;
          }),
    ]);
    const userQuery = url.searchParams.get("person") ?? "";
    const people =
      userQuery.trim().length >= 2
        ? await searchUsers(actor, userQuery.trim(), scopeType, scopeId).catch(() => ({ users: [] }))
        : { users: [] };

    return {
      tab,
      isAdmin,
      isPlatformAdmin: workspace.legacyRole === "admin",
      workspace,
      actorId: actor.id,
      wide,
      societies: societies.filter((s) => wide || managed.some((a) => a.societyId === s.id)),
      assignments,
      people,
      scopeType,
      scopeId,
      userQuery,
    };
  });

/** Every write on this workspace is a named command, never a row edit. */
export async function action({ request }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const tab = String(form.get("tab") ?? "members");

  try {
    switch (intent) {
      case "role": {
        await changeUserRole(actor, String(form.get("userId") ?? ""), String(form.get("role") ?? ""));
        return { ok: true, message: "Role updated" };
      }
      case "membership": {
        await setVerifiedMembership(actor, String(form.get("userId") ?? ""), {
          decision: String(form.get("decision") ?? ""),
          membershipId: String(form.get("membershipId") ?? ""),
          validThrough: String(form.get("validThrough") ?? ""),
          note: String(form.get("note") ?? ""),
        });
        return {
          ok: true,
          message: form.get("decision") === "revoke" ? "Membership verification revoked" : "Membership verified",
        };
      }
      case "assignment-create": {
        await createAssignment(actor, {
          userId: form.get("userId"),
          roleCode: form.get("roleCode"),
          scopeType: form.get("scopeType"),
          societyId: form.get("societyId"),
          title: form.get("title"),
          term: form.get("term"),
          startsAt: form.get("startsAt"),
          endsAt: form.get("endsAt"),
        });
        return { ok: true, message: "Assignment added" };
      }
      case "assignment-deactivate": {
        await deactivateAssignment(actor, String(form.get("assignmentId") ?? ""));
        return { ok: true, message: "Assignment removed" };
      }
      case "execom-save": {
        // The committee directory row. Workspace linkage fields ride along in
        // the form but the catalog does not write them: appointments are made
        // on the Access tab, never from a directory entry.
        const candidate: Record<string, unknown> = {};
        for (const field of [
          "name",
          "position",
          "department",
          "batch",
          "section",
          "sectionId",
          "order",
          "linkedin",
          "instagram",
          "portfolio",
          "email",
          "phone",
          "society",
          "memberId",
        ]) {
          const value = form.get(field);
          if (value !== null) candidate[field] = String(value);
        }
        const { memberId, ...fields } = parseExecomSave(candidate);
        const payload: Record<string, unknown> = {
          ...fields,
          society: fields.society === "__none__" ? "" : fields.society,
        };
        const saved = memberId
          ? await updateCatalogRecord(actor, "execom", memberId, payload)
          : await createCatalogRecord(actor, "execom", payload);
        const id = String(saved.id ?? memberId);
        const photo = form.get("photo");
        if (photo instanceof File && photo.size > 0) {
          await storeImageUpload({ actor, collection: "execom", recordId: id, field: "photo", file: photo });
        }
        return { ok: true, message: memberId ? "Committee member saved" : "Committee member added" };
      }
      case "execom-delete": {
        await deleteCatalogRecord(
          actor,
          "execom",
          parseExecomDelete({ memberId: String(form.get("memberId") ?? "") }).memberId,
        );
        return { ok: true, message: "Committee member removed" };
      }
      default:
        return { ok: false, error: `Unknown command: ${intent}`, tab };
    }
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message, tab };
    throw error;
  }
}

export default function AdminPeople() {
  const data = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const [personSearch, setPersonSearch] = useState(searchParams.get("q") ?? searchParams.get("person") ?? "");

  const setTab = (tab: Tab) => setSearchParams(tab === "members" ? {} : { tab }, { replace: true });

  // One search for the one identity, whatever tab is open: administrators land
  // on the account directory, everyone else on Access (their only people view),
  // and the committee tab filters by the same term.
  const onPersonSearchChange = (value: string) => {
    setPersonSearch(value);
    // Live-drive the current tab's search (members q / execom q); on Access the
    // scoped account search runs on the Find button, as before.
    if (data.tab === "access") return;
    const params = new URLSearchParams(searchParams);
    if (value.trim()) params.set("q", value.trim());
    else params.delete("q");
    params.delete("page");
    setSearchParams(params, { replace: true });
  };

  const submitPersonSearch = () => {
    const term = personSearch.trim();
    const params = new URLSearchParams();
    if (data.isAdmin && data.tab !== "access") {
      if (data.tab === "execom") params.set("tab", "execom");
      if (term) params.set("q", term);
    } else {
      params.set("tab", "access");
      if (term) params.set("person", term);
      // Preserve the access scope already chosen.
      if (searchParams.get("scope")) params.set("scope", searchParams.get("scope")!);
      if (searchParams.get("society")) params.set("society", searchParams.get("society")!);
    }
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">People</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.isAdmin
              ? data.tab === "members"
                ? "Changing a member’s role ends their active sessions."
                : data.tab === "access"
                  ? "Assign a role and choose where it applies."
                  : "These profiles appear on the public committee page."
              : "Manage appointments within your assignment."}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <SearchField
            label="Find a person"
            placeholder="Name or college email — accounts, committee and access follow the same search"
            value={personSearch}
            onChange={onPersonSearchChange}
          />
        </div>
        <Button type="button" variant="outline" onClick={submitPersonSearch}>
          <Search className="h-4 w-4" /> Find person
        </Button>
      </div>

      <div className="tabs">
        {TABS.filter((t) => data.isAdmin || t.id === "access").map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setTab(tab.id)}
            aria-current={data.tab === tab.id ? "page" : undefined}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className={busy ? "opacity-60 transition-opacity" : undefined}>
        {data.tab === "members" &&
          (data.isAdmin ? (
            <MembersTab members={data.members} actorId={data.actorId} committee={data.committee} />
          ) : (
            <NotAllowed what="The account directory" />
          ))}
        {data.tab === "execom" && (
          <ExecomTab
            execom={data.execom}
            societies={data.societies}
            editingId={data.editingId}
            isAdmin={data.isAdmin}
            accountMatches={data.accountMatches}
            check={data.check}
          />
        )}
        {data.tab === "access" && (
          <AccessTab
            key={data.scopeType + data.scopeId}
            wide={data.wide}
            societies={data.societies}
            assignments={data.assignments.assignments}
            people={data.people.users}
            scopeType={data.scopeType}
            scopeId={data.scopeId}
            userQuery={data.userQuery}
            isPlatformAdmin={data.isPlatformAdmin}
            actorId={data.actorId}
          />
        )}
      </div>
    </div>
  );
}

function NotAllowed({ what }: { what: string }) {
  return (
    <Card>
      <CardContent className="p-8 text-sm text-muted-foreground">
        {what} is available to branch administrators only.
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

type MembersResult = Awaited<ReturnType<typeof listAdminUsers>>;

function MembersTab({
  members,
  actorId,
  committee,
}: {
  members: MembersResult;
  actorId: string;
  committee: Array<{ id: string; name: string; position: string; societyName: string; term: string; email: string; userId: string }>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [membershipUser, setMembershipUser] = useState<MembersResult["users"][number] | null>(null);
  const [roleChange, setRoleChange] = useState<{ user: MembersResult["users"][number]; role: string } | null>(
    null,
  );
  const [identityUser, setIdentityUser] = useState<MembersResult["users"][number] | null>(null);

  const update = (next: Record<string, string | undefined>) => {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(next)) {
      if (!value || value === "all") params.delete(key);
      else params.set(key, value);
    }
    if ("q" in next || "role" in next) params.delete("page");
    setSearchParams(params, { replace: true });
  };

  const page = members.page;
  const stats = [
    { label: "Accounts", value: members.total },
    { label: "Page", value: `${page} of ${Math.max(1, Math.ceil(members.total / members.perPage))}` },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Select value={searchParams.get("role") ?? "all"} onValueChange={(value) => update({ role: value })}>
          <SelectTrigger className="w-[170px]" aria-label="Filter by role">
            <SelectValue placeholder="All roles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
            <SelectItem value="chair">Chair (legacy)</SelectItem>
            <SelectItem value="content">Content (legacy)</SelectItem>
            <SelectItem value="user">User</SelectItem>
          </SelectContent>
        </Select>
        {stats.map((stat) => (
          <span key={stat.label} className="hidden font-mono text-xs text-muted-foreground sm:inline">
            {stat.label} <span className="tabular-nums text-foreground">{stat.value}</span>
          </span>
        ))}
      </div>

      {members.users.length === 0 ? (
        <Empty
          icon={<Users className="h-8 w-8 text-muted-foreground/40" />}
          title="No accounts match"
          detail="Try a different search term or role."
        />
      ) : (
        <div className="people-list directory-list divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          <div className="hidden grid-cols-[1.6fr_1.4fr_130px_120px] gap-4 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground md:grid">
            <span>Name</span>
            <span>Email</span>
            <span>Role</span>
            <span>Joined</span>
          </div>
          {members.users.map((user) => (
            <div
              key={user.id}
              className="record grid gap-3 px-4 py-3 transition-colors hover:bg-muted/40 md:grid-cols-[1.6fr_1.4fr_130px_120px] md:items-center md:gap-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                {user.avatar ? (
                  <img src={user.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
                    {(user.name || user.email).charAt(0).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <button
                    type="button"
                    className="truncate text-sm font-medium hover:underline"
                    aria-haspopup="dialog"
                    onClick={() => setIdentityUser(user)}
                  >
                    {user.name || "—"}
                  </button>
                  <p className="truncate text-xs text-muted-foreground md:hidden">{user.email}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {user.registrationsCount} registration{user.registrationsCount === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              <div className="truncate text-sm text-muted-foreground">{user.email}</div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={user.role === "admin" ? "default" : "outline"}>{user.role}</Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRoleChange({ user, role: user.role })}
                >
                  Change
                </Button>
              </div>
              <div className="font-mono text-xs tabular-nums text-muted-foreground">
                {formatDateCell(user.createdAt)}
                <button
                  type="button"
                  className="mt-1 block text-xs font-medium text-foreground/70 underline-offset-2 hover:underline"
                  onClick={() => setMembershipUser(user)}
                >
                  Membership
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {members.total > members.perPage && (
        <Pagination
          page={page}
          hasMore={members.hasMore}
          total={members.total}
          noun="accounts"
          onPage={(next) => update({ page: next > 1 ? String(next) : undefined })}
        />
      )}

      {membershipUser && <MembershipDialog user={membershipUser} onClose={() => setMembershipUser(null)} />}
      {roleChange && <RoleDialog state={roleChange} actorId={actorId} onClose={() => setRoleChange(null)} />}
      {identityUser && (
        <PersonInspector
          user={identityUser}
          committee={committee.find((c) => c.userId === identityUser.id || c.email.toLowerCase() === identityUser.email.toLowerCase())}
          onClose={() => setIdentityUser(null)}
          onChangeRole={() => {
            setRoleChange({ user: identityUser, role: identityUser.role });
            setIdentityUser(null);
          }}
          onMembership={() => {
            setMembershipUser(identityUser);
            setIdentityUser(null);
          }}
        />
      )}
    </div>
  );
}

/** One identity, together: account, committee presence, and the doors to access/membership. */
function PersonInspector({
  user,
  committee,
  onClose,
  onChangeRole,
  onMembership,
}: {
  user: MembersResult["users"][number];
  committee?: { id: string; name: string; position: string; societyName: string; term: string; email: string; userId: string };
  onClose: () => void;
  onChangeRole: () => void;
  onMembership: () => void;
}) {
  return (
    <Dialog title="One person" onClose={onClose}>
      <div className="grid gap-3 text-sm">
        <div>
          <p className="text-base font-semibold">{user.name || user.email}</p>
          <p className="text-muted-foreground">{user.email}</p>
        </div>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
          <dt className="text-muted-foreground">Account role</dt>
          <dd>
            <Badge variant={user.role === "admin" ? "default" : "outline"}>{user.role}</Badge>
          </dd>
          <dt className="text-muted-foreground">Joined</dt>
          <dd className="tabular-nums">{formatDateCell(user.createdAt)}</dd>
          <dt className="text-muted-foreground">Registrations</dt>
          <dd className="tabular-nums">{user.registrationsCount}</dd>
          <dt className="text-muted-foreground">Committee</dt>
          <dd>
            {committee
              ? `${committee.position} · ${committee.societyName || "Student Branch"}${committee.term ? ` · ${committee.term}` : ""}`
              : "No committee profile"}
          </dd>
          <dt className="text-muted-foreground">Workspace access</dt>
          <dd>
            <Link className="text-primary hover:underline" to={`/admin/people?tab=access&person=${encodeURIComponent(user.email)}`}>
              Open in Access &amp; roles
            </Link>
            <span className="block text-xs text-muted-foreground">Appointments, terms and revocation live there for this same person.</span>
          </dd>
        </dl>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onMembership}>
            Membership evidence
          </Button>
          <Button type="button" variant="outline" onClick={onChangeRole}>
            Change role…
          </Button>
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

const ACCOUNT_ROLES = [
  { value: "user", label: "User — member account only" },
  { value: "chair", label: "Chair (legacy) — workspace.view baseline; real powers come from assignments" },
  { value: "content", label: "Content (legacy) — workspace.view + content.manage baseline" },
  { value: "admin", label: "Admin — full branch access, including finance, settings and role changes" },
] as const;

function RoleDialog({
  state,
  actorId,
  onClose,
}: {
  state: { user: MembersResult["users"][number]; role: string };
  actorId: string;
  onClose: () => void;
}) {
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const pending = fetcher.state !== "idle";
  const [role, setRole] = useState(state.role);
  const changed = role !== state.user.role;
  const isSelf = state.user.id === actorId;

  return (
    <Dialog title="Confirm role change" onClose={onClose}>
      <fetcher.Form method="post" className="grid gap-4">
        <input type="hidden" name="intent" value="role" />
        <input type="hidden" name="userId" value={state.user.id} />
        <input type="hidden" name="role" value={role} />
        <p className="text-sm text-muted-foreground">
          Change <strong className="text-foreground">{state.user.name || state.user.email}</strong> from{" "}
          <strong className="text-foreground">{state.user.role}</strong> — the new role takes effect on their next
          request, and the change is audit-logged.
        </p>
        <Field label="New account role">
          {/* Native select: this dialog is a native <dialog> (top layer), where a
              portalled Radix Select renders underneath it and cannot be clicked. */}
          <select
            aria-label="New account role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {ACCOUNT_ROLES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-1.5 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground" role="note">
          {!changed && <p>Same role selected — nothing would change. Pick a different role to proceed.</p>}
          {changed && role === "admin" && (
            <p>
              <strong className="text-foreground">Granting admin</strong> gives full branch-wide access (finance,
              technical settings, and changing other people&apos;s roles). Their active sessions are revoked and they
              must sign in again.
            </p>
          )}
          {changed && state.user.role === "admin" && role !== "admin" && (
            <p>
              <strong className="text-foreground">Removing admin:</strong> if this is the last administrator, the
              server refuses the change. Their active sessions are revoked either way.
            </p>
          )}
          {changed && state.user.role !== "admin" && role !== "admin" && (
            <p>
              Their active sessions are revoked; scoped assignments (society/event roles) are unaffected and keep
              applying within their scope.
            </p>
          )}
          {isSelf && changed && (
            <p>
              <strong className="text-foreground">This is your own account.</strong> If you remove your admin role
              you will lose administrator access immediately after saving.
            </p>
          )}
        </div>
        {fetcher.data?.error && (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {fetcher.data.error}
          </p>
        )}
        {fetcher.data?.ok && (
          <p role="status" className="text-sm text-success">
            Role updated.{" "}
            <button type="button" className="underline" onClick={onClose}>
              Close
            </button>
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || !changed}>
            {pending ? "Updating…" : "Confirm change"}
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}

function MembershipDialog({ user, onClose }: { user: MembersResult["users"][number]; onClose: () => void }) {
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const pending = fetcher.state !== "idle";
  if (fetcher.data?.ok) onClose();

  return (
    <Dialog title="IEEE membership verification" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        {user.name || user.email}. Verify the member&apos;s evidence before approving the discount — the decision
        is recorded against this account.
      </p>
      <fetcher.Form method="post" className="mt-4 grid gap-3">
        <input type="hidden" name="intent" value="membership" />
        <input type="hidden" name="userId" value={user.id} />
        <Label htmlFor="membership-id">Membership ID</Label>
        <Input id="membership-id" name="membershipId" maxLength={80} required />
        <Label htmlFor="membership-valid-through">Valid through</Label>
        <Input id="membership-valid-through" name="validThrough" type="date" required />
        <Label htmlFor="membership-note">Evidence reference or reason for revocation</Label>
        <Input id="membership-note" name="note" required />
        {fetcher.data?.error && (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {fetcher.data.error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button type="submit" name="decision" value="revoke" variant="outline" formNoValidate disabled={pending}>
            Revoke
          </Button>
          <Button type="submit" name="decision" value="verify" disabled={pending}>
            {pending ? "Saving…" : "Verify membership"}
          </Button>
        </div>
      </fetcher.Form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Executive committee
// ---------------------------------------------------------------------------

type ExecomRow = Awaited<ReturnType<typeof listExecom>>[number];
type SocietyOptions = Awaited<ReturnType<typeof listSocietyOptions>>;

function ExecomTab({
  execom,
  societies,
  editingId,
  isAdmin,
  accountMatches,
  check,
}: {
  execom: ExecomRow[];
  societies: SocietyOptions;
  editingId: string;
  isAdmin: boolean;
  accountMatches: MembersResult["users"];
  check: string;
}) {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  useEffect(() => setSearch(searchParams.get("q") ?? ""), [searchParams]);
  const filtered = search.trim()
    ? execom.filter((member) =>
        [member.name, member.position, member.department, member.email, member.phone]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      )
    : execom;

  if (editingId) {
    const editing = execom.find((member) => member.id === editingId);
    if (!editing && editingId !== "new") {
      return (
        <Card>
          <CardContent className="p-8 text-sm">
            That committee member no longer exists.{" "}
            <Link className="underline" to="/admin/people?tab=execom">
              Back to the directory
            </Link>
          </CardContent>
        </Card>
      );
    }
    if (!isAdmin) return <NotAllowed what="Editing the committee directory" />;
    return <ExecomForm member={editing} societies={societies} execom={execom} accountMatches={accountMatches} check={check} />;
  }

  return (
    <div className="space-y-5">
      <PanelHeader
        eyebrow="Committee"
        title="Executive committee"
        description={`${execom.length} entr${execom.length === 1 ? "y" : "ies"}. Titles are human-facing; permissions come from workspace roles.`}
        actions={
          isAdmin ? (
            <Button size="sm" className="gap-1.5" asChild>
              <Link to="/admin/people?tab=execom&member=new">
                <Plus className="h-3.5 w-3.5" />
                Add member
              </Link>
            </Button>
          ) : undefined
        }
      />
      {filtered.length === 0 ? (
        <Empty
          icon={<UserCheck className="h-8 w-8 text-muted-foreground/40" />}
          title={execom.length ? "No members match" : "No committee members"}
          detail={execom.length ? "Try a different search term." : "Add the first member to build the directory."}
        />
      ) : (
        <div className="people-list directory-list divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          <div className="hidden grid-cols-[1.5fr_1fr_88px_72px_1fr_88px] gap-4 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground md:grid">
            <span>Name</span>
            <span>Position</span>
            <span>Dept</span>
            <span>Batch</span>
            <span>Contact</span>
            <span className="sr-only">Actions</span>
          </div>
          {filtered.map((member) => (
            <div
              key={member.id}
              className="record grid gap-3 px-4 py-3 transition-colors hover:bg-muted/40 md:grid-cols-[1.5fr_1fr_88px_72px_1fr_88px] md:items-center md:gap-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                {member.photo ? (
                  <img
                    src={
                      member.photo.startsWith("http")
                        ? member.photo
                        : buildFileUrl("execom", member.id, member.photo)
                    }
                    alt=""
                    className="h-8 w-8 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
                    {member.name.charAt(0).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{member.name}</p>
                  <p className="truncate text-xs text-muted-foreground md:hidden">{member.position}</p>
                </div>
              </div>
              <div className="truncate text-sm text-muted-foreground">{member.position}</div>
              <div className="text-sm text-muted-foreground">{member.department || "—"}</div>
              <div className="font-mono text-xs tabular-nums text-muted-foreground">{member.batch || "—"}</div>
              <div className="truncate text-xs text-muted-foreground">
                {member.email || member.phone || "—"}
                <span className="ml-2 hidden text-xs text-muted-foreground md:inline">{member.societyName}</span>
              </div>
              <div className="flex items-center justify-end gap-1">
                {isAdmin ? (
                  <>
                    <Link
                      to={`/admin/people?tab=execom&member=${member.id}`}
                      aria-label={`Edit ${member.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Link>
                    <FetcherCommand
                      intent="execom-delete"
                      fields={{ memberId: member.id }}
                      label=""
                      ariaLabel={`Remove ${member.name} from the committee`}
                      confirmMessage={`Remove ${member.name} from the public committee directory? Their account and appointments will remain.`}
                      variant="destructive"
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                    />
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ExecomForm({
  member,
  societies,
  execom = [],
  accountMatches = [],
  check = "",
}: {
  member?: ExecomRow;
  societies: SocietyOptions;
  execom?: ExecomRow[];
  accountMatches?: MembersResult["users"];
  check?: string;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const pending = fetcher.state !== "idle";
  const [review, setReview] = useState<FormData | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [checkTerm, setCheckTerm] = useState(check);
  const [duplicateAck, setDuplicateAck] = useState(false);
  const isEdit = Boolean(member);
  const checkDone = check.trim().length >= 2;
  const execomMatches = checkDone
    ? execom.filter((e) =>
        `${e.name} ${e.email} ${e.phone}`.toLowerCase().includes(check.trim().toLowerCase()),
      )
    : [];
  const hasMatches = execomMatches.length > 0 || accountMatches.length > 0;
  const runCheck = () => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", "execom");
    params.set("member", "new");
    if (checkTerm.trim()) params.set("check", checkTerm.trim());
    else params.delete("check");
    setSearchParams(params, { replace: true });
  };

  return (
    <Card>
      <CardContent className="p-5">
        {!isEdit && (
          <section className="mb-3 grid gap-2 rounded-lg border border-border bg-muted/20 p-3" aria-labelledby="execom-check-title">
            <h2 id="execom-check-title" className="text-sm font-semibold">
              1 · Check for an existing person first{" "}
              <span className="font-normal text-xs text-muted-foreground">
                — creating a second profile splits their identity. Search by name or email before creating.
              </span>
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-52 flex-1">
                <label htmlFor="execom-duplicate-check" className="sr-only">
                  Check name or email
                </label>
                <Input
                  id="execom-duplicate-check"
                  placeholder="Name or email to check for duplicates…"
                  value={checkTerm}
                  onChange={(e) => setCheckTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      runCheck();
                    }
                  }}
                />
              </div>
              <Button type="button" variant="outline" onClick={runCheck}>
                <Search className="h-4 w-4" /> Check
              </Button>
            </div>
            {checkDone && !hasMatches && (
              <p role="status" className="text-xs text-success">
                No existing committee profile or account matches “{check}” — safe to create a new person.
              </p>
            )}
            {hasMatches && (
              <div className="grid gap-2" role="alert">
                <p className="text-xs font-semibold text-warning">
                  Possible duplicate found — review before creating:
                </p>
                {execomMatches.map((match) => (
                  <p key={match.id} className="text-xs text-muted-foreground">
                    Committee: <strong className="text-foreground">{match.name}</strong> ({match.email || match.phone}) —{" "}
                    <Link className="text-primary hover:underline" to={`/admin/people?tab=execom&member=${match.id}`}>
                      edit the existing profile instead
                    </Link>
                  </p>
                ))}
                {accountMatches.map((match) => (
                  <p key={match.id} className="text-xs text-muted-foreground">
                    Account: <strong className="text-foreground">{match.name || match.email}</strong> ({match.email}) ·{" "}
                    {match.role} — this already has an account; a committee profile would only add the public listing.
                    Grant workspace access separately under Access &amp; roles.
                  </p>
                ))}
                <label className="flex items-start gap-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={duplicateAck}
                    onChange={(e) => setDuplicateAck(e.target.checked)}
                    className="mt-0.5"
                  />
                  I checked — this is a separate committee profile for the same person, or a genuinely different person.
                </label>
              </div>
            )}
          </section>
        )}
        <fetcher.Form
          method="post"
          encType="multipart/form-data"
          className="grid gap-4"
          onSubmit={(ev) => {
            if (!review) {
              ev.preventDefault();
              setReview(new FormData(ev.currentTarget));
            }
          }}
        >
          <input type="hidden" name="intent" value="execom-save" />
          <input type="hidden" name="memberId" value={member?.id ?? ""} />
          <div hidden={!!review} className="person-editor space-y-4">
            <section className="grid gap-4 border-b border-border pb-4">
              <h2 className="text-sm font-semibold tracking-tight">Identity</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" required>
                  <Input
                    aria-label="Name"
                    name="name"
                    defaultValue={member?.name ?? ""}
                    maxLength={100}
                    required
                  />
                </Field>
                <Field label="Position" required>
                  <Input
                    aria-label="Position"
                    name="position"
                    defaultValue={member?.position ?? ""}
                    placeholder="e.g. Chairperson"
                    maxLength={100}
                    required
                  />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Society">
                  <Select name="society" defaultValue={member?.societyId || "__none__"}>
                    <SelectTrigger aria-label="Society">
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">None</SelectItem>
                      {societies.map((society) => (
                        <SelectItem key={society.id} value={society.id}>
                          {society.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Display order">
                  <Input
                    aria-label="Display order"
                    name="order"
                    type="number"
                    min="0"
                    defaultValue={String(member?.order ?? 0)}
                  />
                </Field>
              </div>
            </section>

            <section className="grid gap-4 border-b border-border pb-4">
              <h2 className="text-sm font-semibold tracking-tight">Academic</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Department">
                  <Input
                    aria-label="Department"
                    name="department"
                    defaultValue={member?.department ?? ""}
                    placeholder="e.g. CSE"
                    maxLength={50}
                  />
                </Field>
                <Field label="Batch">
                  <Input
                    aria-label="Batch"
                    name="batch"
                    defaultValue={member?.batch ?? ""}
                    placeholder="e.g. 2024"
                    maxLength={50}
                  />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Section">
                  <Input aria-label="Section" name="section" defaultValue={member?.section ?? ""} maxLength={50} />
                </Field>
                <Field label="Section ID">
                  <Input aria-label="Section ID" name="sectionId" defaultValue={member?.sectionId ?? ""} />
                </Field>
              </div>
            </section>

            <section className="grid gap-4 border-b border-border pb-4">
              <h2 className="text-sm font-semibold tracking-tight">Contact</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Email">
                  <Input aria-label="Email" name="email" type="email" defaultValue={member?.email ?? ""} />
                </Field>
                <Field label="Phone">
                  <Input aria-label="Phone" name="phone" defaultValue={member?.phone ?? ""} />
                </Field>
                <Field label="LinkedIn">
                  <Input
                    aria-label="LinkedIn"
                    name="linkedin"
                    type="url"
                    defaultValue={member?.linkedin ?? ""}
                    placeholder="https://linkedin.com/in/…"
                  />
                </Field>
                <Field label="Instagram">
                  <Input
                    aria-label="Instagram"
                    name="instagram"
                    type="url"
                    defaultValue={member?.instagram ?? ""}
                    placeholder="https://instagram.com/…"
                  />
                </Field>
                <Field label="Portfolio">
                  <Input
                    aria-label="Portfolio"
                    name="portfolio"
                    type="url"
                    defaultValue={member?.portfolio ?? ""}
                    placeholder="https://example.com"
                  />
                </Field>
              </div>
            </section>

            <section className="grid gap-1.5">
              <Label htmlFor="execom-photo">Profile photo</Label>
              <Input id="execom-photo" name="photo" type="file" accept="image/*" />
              {member?.photo && (
                <p className="text-xs text-muted-foreground">Leave empty to keep the current photo.</p>
              )}
            </section>
          </div>
          {review && (
            <section className="inbox">
              <small>Committee profile preview</small>
              <h2>{String(review.get("name"))}</h2>
              <p>
                {String(review.get("position"))} ·{" "}
                {societies.find((s) => s.id === review.get("society"))?.name || "Student Branch"}
              </p>
              <small>
                {["department", "batch", "section", "email", "phone", "linkedin", "instagram", "portfolio"]
                  .map((key) => review.get(key))
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <p className="mt-4">
                This profile appears in the directory. Grant workspace access separately under Access &amp; roles.
              </p>
              <Button type="button" variant="outline" onClick={() => setReview(null)}>
                Edit details
              </Button>
            </section>
          )}
          {fetcher.data?.ok && (
            <p role="status">
              Profile saved. <Link to="?tab=execom">Return to the committee</Link>
            </p>
          )}
          {fetcher.data?.error && <p role="alert">{fetcher.data.error}</p>}
          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" asChild>
              <Link to="/admin/people?tab=execom">Cancel</Link>
            </Button>
            <Button
              type="submit"
              disabled={
                pending ||
                !!fetcher.data?.ok ||
                (!isEdit && (!checkDone || (hasMatches && !duplicateAck)) && !review)
              }
              title={!isEdit && !checkDone && !review ? "Run the duplicate check first" : undefined}
            >
              {pending ? "Saving…" : !review ? "Review profile" : isEdit ? "Save changes" : "Add member"}
            </Button>
          </div>
        </fetcher.Form>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

type Assignments = Awaited<ReturnType<typeof listAssignments>>["assignments"];
type PersonResult = { id: string; name: string; email: string };

function AccessTab({
  wide,
  societies,
  assignments,
  people,
  scopeType,
  scopeId,
  userQuery,
  isPlatformAdmin,
  actorId,
}: {
  wide: boolean;
  societies: SocietyOptions;
  assignments: Assignments;
  people: PersonResult[];
  scopeType: "branch" | "society";
  scopeId: string;
  userQuery: string;
  isPlatformAdmin: boolean;
  actorId: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<PersonResult | null>(null);
  const [roleCode, setRoleCode] = useState<string>(wide ? "organizer" : "content_editor");
  const [review, setReview] = useState<FormData | null>(null);
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const selfGrant = Boolean(selected && selected.id === actorId);
  const duplicateActive = Boolean(
    selected &&
      assignments.some(
        (a) => a.active && a.userId === selected.id && (a.accessRole || a.roleCode) === roleCode,
      ),
  );

  const navigateScope = (next: { scope?: string; society?: string }) => {
    const params = new URLSearchParams(searchParams);
    if (next.scope) params.set("scope", next.scope);
    if (next.society !== undefined) {
      if (next.society) params.set("society", next.society);
      else params.delete("society");
    }
    setSearchParams(params, { replace: true });
  };

  const roles = (Object.keys(WORKSPACE_ROLE_DEFINITIONS) as WorkspaceRoleCode[]).filter(
    (role) => roleSupportsScope(role, scopeType) && (wide || role === "content_editor"),
  );

  return (
    <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
      <Card>
        <CardContent className="p-6">
          <h2 className="text-sm font-semibold">Add an assignment</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            An appointment grants capabilities inside its scope only. Titles are descriptive; the role code is what
            grants permission.
          </p>
          <fetcher.Form
            method="post"
            className="mt-5 grid gap-4"
            onSubmit={(ev) => {
              if (!review) {
                ev.preventDefault();
                setReview(new FormData(ev.currentTarget));
              }
            }}
          >
            <input type="hidden" name="intent" value="assignment-create" />
            <input type="hidden" name="scopeType" value={scopeType} />
            <input type="hidden" name="societyId" value={scopeType === "society" ? scopeId : ""} />
            <input type="hidden" name="userId" value={selected?.id ?? ""} />
            <Field label="Scope">
              <Select value={scopeType} onValueChange={(value) => navigateScope({ scope: value, society: "" })}>
                <SelectTrigger aria-label="Scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {wide && <SelectItem value="branch">Student Branch</SelectItem>}
                  <SelectItem value="society">Society / Chapter</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {scopeType === "society" && (
              <Field label="Society">
                <Select
                  value={scopeId || "__none__"}
                  onValueChange={(value) => navigateScope({ society: value === "__none__" ? "" : value })}
                >
                  <SelectTrigger aria-label="Society">
                    <SelectValue placeholder="Select society" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select society</SelectItem>
                    {societies.map((society) => (
                      <SelectItem key={society.id} value={society.id}>
                        {society.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field label="Role">
              <Select name="roleCode" value={roleCode} onValueChange={(v) => { setRoleCode(v); setReview(null); }}>
                <SelectTrigger aria-label="Role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role} value={role}>
                      {roleLabel(role)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Find account">
              {selected ? (
                <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{selected.name || selected.email}</p>
                    <p className="truncate text-xs text-muted-foreground">{selected.email}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => { setSelected(null); setReview(null); }}
                    aria-label="Clear selected account"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <div className="flex gap-2">
                    <Input
                      name="person"
                      defaultValue={userQuery}
                      placeholder="Name or college email"
                      aria-label="Search account"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.currentTarget.parentElement?.querySelector("button")?.click();
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={(e) => {
                        const params = new URLSearchParams(searchParams);
                        params.set("tab", "access");
                        params.set("person", e.currentTarget.parentElement?.querySelector("input")?.value || "");
                        setSearchParams(params, { replace: true });
                      }}
                    >
                      <Search />
                      Find
                    </Button>
                  </div>
                  {userQuery.trim().length >= 2 && (
                    <div className="max-h-44 overflow-y-auto rounded-lg border border-border">
                      {people.length ? (
                        people.map((candidate) => (
                          <button
                            key={candidate.id}
                            type="button"
                            className="block w-full border-b border-border px-3 py-2 text-left last:border-b-0 hover:bg-muted"
                            onClick={() => { setSelected(candidate); setReview(null); }}
                          >
                            <p className="text-sm font-medium">{candidate.name || candidate.email}</p>
                            <p className="text-xs text-muted-foreground">{candidate.email}</p>
                          </button>
                        ))
                      ) : (
                        <p className="px-3 py-4 text-xs text-muted-foreground">No matching accounts.</p>
                      )}
                    </div>
                  )}
                </>
              )}
            </Field>
            <Field label="Display title">
              <Input aria-label="Display title" name="title" placeholder={roleLabel(roleCode)} />
              <p className="text-xs text-muted-foreground">
                Optional human-facing title; it does not change permissions.
              </p>
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Term">
                <Input aria-label="Term" name="term" placeholder="2026–27" />
              </Field>
              <Field label="Starts">
                <Input aria-label="Starts" name="startsAt" type="date" />
              </Field>
              <Field label="Ends">
                <Input aria-label="Ends" name="endsAt" type="date" />
              </Field>
            </div>
            {scopeType === "branch" && !isPlatformAdmin && (
              <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground">
                Branch appointments are visible here, but only a platform administrator can grant or remove
                branch-level access.
              </p>
            )}
            {fetcher.data?.error && (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {fetcher.data.error}
              </p>
            )}
            {selfGrant && (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs leading-5 text-destructive">
                You selected your own account. Self-granting an assignment is forbidden — the server will refuse it.
                Choose another person, or ask a platform administrator.
              </p>
            )}
            {duplicateActive && (
              <p role="alert" className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs leading-5 text-warning">
                This person already has an active {roleLabel(roleCode)} assignment in this scope. The server will
                refuse a duplicate — check Current appointments before saving.
              </p>
            )}
            {review && selected && (
              <section className="grid gap-2 rounded-lg border border-border bg-muted/20 p-4 text-sm" aria-labelledby="assignment-review-title">
                <h3 id="assignment-review-title" className="font-semibold">
                  Before you grant this access
                </h3>
                <p>
                  <strong>{selected.name || selected.email}</strong> will gain <strong>{roleLabel(roleCode)}</strong>{" "}
                  {scopeType === "branch"
                    ? "at Student Branch scope"
                    : `in ${societies.find((s) => s.id === scopeId)?.name || "the selected society"}`}
                  {String(review.get("title") || "") ? ` (title: ${String(review.get("title"))})` : ""}. This takes
                  effect on their next request and is audit-logged.
                </p>
                <p className="text-xs leading-5 text-muted-foreground">
                  Capabilities in scope:{" "}
                  {(CANONICAL_ROLE_CAPABILITIES[roleCode as keyof typeof CANONICAL_ROLE_CAPABILITIES] ?? []).join(", ")}
                  . Nothing outside this scope changes; the display title alone grants nothing.
                  {String(review.get("term") || "") ? ` Term: ${String(review.get("term"))}.` : ""}
                  {String(review.get("startsAt") || "") || String(review.get("endsAt") || "")
                    ? ` Window: ${String(review.get("startsAt") || "now")} → ${String(review.get("endsAt") || "no end")}.`
                    : ""}
                </p>
                {scopeType === "branch" && (
                  <p className="text-xs leading-5 text-muted-foreground">
                    Branch-level appointments can only be granted by a platform administrator; scoped roles cannot be
                    escalated from here.
                  </p>
                )}
                <Button type="button" variant="outline" size="sm" onClick={() => setReview(null)} disabled={fetcher.state !== "idle"}>
                  Back to edit
                </Button>
              </section>
            )}
            <Button
              type="submit"
              className="gap-2"
              disabled={
                (scopeType === "branch" && !isPlatformAdmin) ||
                !selected ||
                selfGrant ||
                fetcher.state !== "idle" ||
                (scopeType === "society" && !scopeId)
              }
            >
              <KeyRound className="h-4 w-4" />
              {fetcher.state !== "idle" ? "Granting…" : review ? "Grant assignment" : "Review assignment"}
            </Button>
            {fetcher.data?.ok && <p className="text-xs text-success">Saved.</p>}
          </fetcher.Form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-6">
          <h2 className="text-sm font-semibold">Current appointments</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Deactivation keeps the record; history is never deleted.
          </p>
          <div className="mt-4 space-y-2">
            {assignments.length === 0 ? (
              <Empty
                icon={<KeyRound className="h-6 w-6 text-muted-foreground/40" />}
                title="No assignments in this scope"
              />
            ) : (
              assignments.map((assignment) => (
                <div
                  key={assignment.id}
                  className={`rounded-xl border border-border p-4 ${assignment.active ? "" : "bg-muted/30 opacity-70"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold">
                          {assignment.userName || assignment.userEmail}
                        </p>
                        <Badge variant={assignment.active ? "secondary" : "outline"}>
                          {assignment.active ? "Active" : "Inactive"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {assignment.title || roleLabel(assignment.accessRole || assignment.roleCode)} ·{" "}
                        {roleLabel(assignment.accessRole || assignment.roleCode)}
                      </p>
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        {assignment.term || "No term"} · {assignmentWindow(assignment.startsAt, assignment.endsAt)}
                      </p>
                    </div>
                    {assignment.active &&
                      (isPlatformAdmin ||
                        (scopeType === "society" && (wide || assignment.accessRole === "content_editor"))) && (
                        <FetcherCommand
                          intent="assignment-deactivate"
                          fields={{ assignmentId: assignment.id }}
                          label="Remove"
                          confirmMessage={`Remove ${assignment.userName || assignment.userEmail}'s ${roleLabel(assignment.accessRole || assignment.roleCode)} access in this scope? It stops applying on their next request; the appointment record and its history are kept, not deleted.`}
                          variant="destructive"
                        />
                      )}
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared pieces used more than once in this workspace
// ---------------------------------------------------------------------------

/** A command button that posts one named intent and confirms first. */
function FetcherCommand({
  intent,
  fields,
  label,
  ariaLabel,
  confirmMessage,
  variant,
  icon,
}: {
  intent: string;
  fields: Record<string, string>;
  label: string;
  ariaLabel?: string;
  confirmMessage: string;
  variant?: "outline" | "destructive";
  icon?: React.ReactNode;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [confirming, setConfirming] = useState(false);
  const pending = fetcher.state !== "idle";

  if (!confirming) {
    return (
      <Button
        type="button"
        variant={variant ?? "outline"}
        size="sm"
        aria-label={ariaLabel}
        disabled={pending}
        onClick={() => setConfirming(true)}
        className={label ? "gap-1.5" : "h-8 w-8 p-0"}
      >
        {icon}
        {label}
      </Button>
    );
  }

  return (
    <fetcher.Form method="post" className="flex items-center gap-2">
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <span className="text-xs text-muted-foreground">{confirmMessage}</span>
      <Button type="submit" variant={variant ?? "outline"} size="sm" disabled={pending}>
        {pending ? "Working…" : "Confirm"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </fetcher.Form>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label>
        {label}
        {required ? " *" : ""}
      </Label>
      {children}
    </div>
  );
}

function Empty({ icon, title, detail }: { icon: React.ReactNode; title: string; detail?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
      {icon}
      <p className="text-sm font-medium">{title}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

function Pagination({
  page,
  hasMore,
  total,
  noun,
  onPage,
}: {
  page: number;
  hasMore: boolean;
  total: number;
  noun: string;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs text-muted-foreground">
        Page {page} · {total} {noun}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={!hasMore} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <dialog
      className="desk-dialog"
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onCancel={onClose}
      aria-label={title}
    >
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function assignmentWindow(startsAt: string, endsAt: string) {
  if (!startsAt && !endsAt) return "No expiry";
  return `${startsAt ? formatDateShort(startsAt) : "Now"} → ${endsAt ? formatDateShort(endsAt) : "No end"}`;
}

/**
 * Type-ahead for linking an account.
 *
 * This is a query, not a page read: it runs while someone types, against the
 * existing authenticated search endpoint. Keeping it out of the route loader is
 * what stops every keystroke from re-rendering the whole workspace.
 */
export const meta = () => adminMeta("People");
