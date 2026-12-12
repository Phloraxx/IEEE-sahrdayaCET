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
import { useState } from "react";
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
      if (!isAdmin) return { tab, isAdmin, isPlatformAdmin: false, workspace: null, members: null };
      const members = await listAdminUsers(actor, {
        q: url.searchParams.get("q") ?? undefined,
        role: url.searchParams.get("role") ?? undefined,
        page: Number(url.searchParams.get("page") ?? 1) || 1,
        perPage: 9,
      });
      return { tab, isAdmin, isPlatformAdmin: false, workspace: null, members };
    }

    if (tab === "execom") {
      if (!isAdmin) throw new Response(null, { status: 403 });
      const [execom, societies] = await Promise.all([listExecom(), listSocietyOptions()]);
      return {
        tab,
        isAdmin,
        isPlatformAdmin: false,
        workspace: null,
        execom,
        societies,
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
  const [, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";

  const setTab = (tab: Tab) => setSearchParams(tab === "members" ? {} : { tab }, { replace: true });

  return (
    <div className="space-y-6">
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
          (data.isAdmin ? <MembersTab members={data.members} /> : <NotAllowed what="The account directory" />)}
        {data.tab === "execom" && (
          <ExecomTab
            execom={data.execom}
            societies={data.societies}
            editingId={data.editingId}
            isAdmin={data.isAdmin}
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

function MembersTab({ members }: { members: MembersResult }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [membershipUser, setMembershipUser] = useState<MembersResult["users"][number] | null>(null);
  const [roleChange, setRoleChange] = useState<{ user: MembersResult["users"][number]; role: string } | null>(
    null,
  );
  const [query, setQuery] = useState(searchParams.get("q") ?? "");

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
        <SearchField
          label="Search accounts"
          placeholder="Search by name or email…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            update({ q: value || undefined });
          }}
          className="max-w-sm flex-1"
        />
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
                  <p className="truncate text-sm font-medium">{user.name || "—"}</p>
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
      {roleChange && <RoleDialog state={roleChange} onClose={() => setRoleChange(null)} />}
    </div>
  );
}

function RoleDialog({
  state,
  onClose,
}: {
  state: { user: MembersResult["users"][number]; role: string };
  onClose: () => void;
}) {
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const pending = fetcher.state !== "idle";

  return (
    <Dialog title="Confirm role change" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Change <strong className="text-foreground">{state.user.name || state.user.email}</strong> from{" "}
        <strong className="text-foreground">{state.user.role}</strong> to{" "}
        <strong className="text-foreground">{state.role}</strong>? Their active sessions are revoked.
      </p>
      {fetcher.data?.error && (
        <p
          role="alert"
          className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {fetcher.data.error}
        </p>
      )}
      <fetcher.Form method="post" className="mt-5 flex justify-end gap-2">
        <input type="hidden" name="intent" value="role" />
        <input type="hidden" name="userId" value={state.user.id} />
        <input type="hidden" name="role" value={state.role} />
        <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Updating…" : "Confirm change"}
        </Button>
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
}: {
  execom: ExecomRow[];
  societies: SocietyOptions;
  editingId: string;
  isAdmin: boolean;
}) {
  const [search, setSearch] = useState("");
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
    return <ExecomForm member={editing} societies={societies} />;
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
      <SearchField
        label="Search committee members"
        placeholder="Search members…"
        value={search}
        onChange={setSearch}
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

function ExecomForm({ member, societies }: { member?: ExecomRow; societies: SocietyOptions }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const pending = fetcher.state !== "idle";
  const [review, setReview] = useState<FormData | null>(null);
  const isEdit = Boolean(member);

  return (
    <Card>
      <CardContent className="p-6">
        <fetcher.Form
          method="post"
          encType="multipart/form-data"
          className="grid gap-6"
          onSubmit={(ev) => {
            if (!review) {
              ev.preventDefault();
              setReview(new FormData(ev.currentTarget));
            }
          }}
        >
          <input type="hidden" name="intent" value="execom-save" />
          <input type="hidden" name="memberId" value={member?.id ?? ""} />
          <div hidden={!!review} className="person-editor space-y-6">
            <section className="grid gap-4 border-b border-border pb-6">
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

            <section className="grid gap-4 border-b border-border pb-6">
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

            <section className="grid gap-4 border-b border-border pb-6">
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
            <Button type="submit" disabled={pending || !!fetcher.data?.ok}>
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
}: {
  wide: boolean;
  societies: SocietyOptions;
  assignments: Assignments;
  people: PersonResult[];
  scopeType: "branch" | "society";
  scopeId: string;
  userQuery: string;
  isPlatformAdmin: boolean;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<PersonResult | null>(null);
  const [roleCode, setRoleCode] = useState<string>(wide ? "organizer" : "content_editor");
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();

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
          <fetcher.Form method="post" className="mt-5 grid gap-4">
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
              <Select name="roleCode" value={roleCode} onValueChange={setRoleCode}>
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
                    onClick={() => setSelected(null)}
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
                            onClick={() => setSelected(candidate)}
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
            <Button
              type="submit"
              className="gap-2"
              disabled={
                (scopeType === "branch" && !isPlatformAdmin) ||
                !selected ||
                fetcher.state !== "idle" ||
                (scopeType === "society" && !scopeId)
              }
            >
              <KeyRound className="h-4 w-4" />
              Add assignment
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
                          confirmMessage={`Remove ${assignment.userName || assignment.userEmail}'s access?`}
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
