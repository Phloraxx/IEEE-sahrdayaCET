import type { MembersResult } from "./shared";
import { Link, useFetcher, useSearchParams } from "react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Users, UserRound, Pencil } from "lucide-react";

import { RecordSheet } from "@/components/admin/record-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateCell } from "@/lib/dates";
import { Field, Empty, Pagination } from "./shared";

export function MembersTab({
  members,
  actorId,
  committee,
}: {
  members: MembersResult;
  actorId: string;
  committee: Array<{
    id: string;
    name: string;
    position: string;
    societyName: string;
    term: string;
    email: string;
    userId: string;
  }>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [membershipUser, setMembershipUser] = useState<
    MembersResult["users"][number] | null
  >(null);
  const [roleChange, setRoleChange] = useState<{
    user: MembersResult["users"][number];
    role: string;
  } | null>(null);
  const [identityUser, setIdentityUser] = useState<
    MembersResult["users"][number] | null
  >(null);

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
    {
      label: "Page",
      value: `${page} of ${Math.max(1, Math.ceil(members.total / members.perPage))}`,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Select
          value={searchParams.get("role") ?? "all"}
          onValueChange={(value) => update({ role: value })}
        >
          <SelectTrigger className="w-[170px]" aria-label="Filter by role">
            <SelectValue placeholder="All roles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
            <SelectItem value="execom">Execom</SelectItem>
            <SelectItem value="chair">Chair (legacy)</SelectItem>
            <SelectItem value="content">Content (legacy)</SelectItem>
            <SelectItem value="user">User</SelectItem>
          </SelectContent>
        </Select>
        {stats.map((stat) => (
          <span
            key={stat.label}
            className="hidden font-mono text-xs text-muted-foreground sm:inline"
          >
            {stat.label}{" "}
            <span className="tabular-nums text-foreground">{stat.value}</span>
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
            <span>Manage</span>
          </div>
          {members.users.map((user) => (
            <div
              key={user.id}
              className="record grid gap-3 px-4 py-3 transition-colors hover:bg-muted/40 md:grid-cols-[1.6fr_1.4fr_130px_120px] md:items-center md:gap-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                {user.avatar ? (
                  <img
                    src={user.avatar}
                    alt=""
                    className="h-8 w-8 shrink-0 rounded-full object-cover"
                  />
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
                  <p className="truncate text-xs text-muted-foreground md:hidden">
                    {user.email}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {user.registrationsCount} registration
                    {user.registrationsCount === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              <div className="truncate text-sm text-muted-foreground">
                {user.email}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={user.role === "admin" ? "default" : "outline"}>
                  {user.role}
                </Badge>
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
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIdentityUser(user)}
                >
                  <Pencil size={14} />
                  Edit
                </Button>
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
          onPage={(next) =>
            update({ page: next > 1 ? String(next) : undefined })
          }
        />
      )}

      <RecordSheet
        title={
          roleChange
            ? "Confirm role change"
            : membershipUser
              ? "IEEE membership verification"
              : "Edit member"
        }
        icon={<UserRound size={18} />}
        onClose={() => {
          setIdentityUser(null);
          setMembershipUser(null);
          setRoleChange(null);
        }}
      >
        {membershipUser ? (
          <MembershipDialog
            user={membershipUser}
            onClose={() => setMembershipUser(null)}
          />
        ) : roleChange ? (
          <RoleDialog
            state={roleChange}
            actorId={actorId}
            onClose={() => setRoleChange(null)}
          />
        ) : (
          identityUser && (
            <PersonInspector
              key={identityUser.id}
              user={identityUser}
              committee={committee.find(
                (c) =>
                  c.userId === identityUser.id ||
                  c.email.toLowerCase() === identityUser.email.toLowerCase(),
              )}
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
          )
        )}
      </RecordSheet>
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
  committee?: {
    id: string;
    name: string;
    position: string;
    societyName: string;
    term: string;
    email: string;
    userId: string;
  };
  onClose: () => void;
  onChangeRole: () => void;
  onMembership: () => void;
}) {
  const save = useFetcher<{ ok: boolean; error?: string }>();
  const pending = save.state !== "idle";
  useEffect(() => {
    if (!pending && save.data?.ok) {
      toast.success("Member updated");
      onClose();
    }
  }, [save.data, pending, onClose]);
  return (
    <div className="grid gap-5 text-sm">
      <save.Form
        method="post"
        className="grid gap-4 border-b pb-5"
        preventScrollReset
      >
        <input type="hidden" name="intent" value="profile" />
        <input type="hidden" name="userId" value={user.id} />
        <input type="hidden" name="version" value={user.updatedAt} />
        <label className="grid gap-2">
          Display name
          <Input
            name="name"
            maxLength={150}
            required
            defaultValue={user.name}
          />
        </label>
        <label className="grid gap-2">
          {user.canEditEmail ? "Email" : "Sign-in email"}
          <Input
            name="email"
            type="email"
            maxLength={254}
            required
            readOnly={!user.canEditEmail}
            className="read-only:bg-muted read-only:text-muted-foreground"
            defaultValue={user.email}
          />
        </label>
        {!user.canEditEmail && (
          <small className="text-muted-foreground">
            Change the ticket email on the registration.
          </small>
        )}
        {!pending && save.data?.error && (
          <p role="alert" className="text-destructive">
            {save.data.error}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save member"}
        </Button>
      </save.Form>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
        <dt className="text-muted-foreground">Account role</dt>
        <dd>
          <Badge variant={user.role === "admin" ? "default" : "outline"}>
            {user.role}
          </Badge>
        </dd>
        <dt className="text-muted-foreground">Joined</dt>
        <dd className="tabular-nums">{formatDateCell(user.createdAt)}</dd>
        <dt className="text-muted-foreground">Registrations</dt>
        <dd>
          {user.registrationsCount ? (
            <Link
              className="font-medium text-primary underline"
              to={`/admin/events/registrations?member=${encodeURIComponent(user.id)}`}
            >
              View registrations ({user.registrationsCount})
            </Link>
          ) : (
            "None"
          )}
        </dd>
        <dt className="text-muted-foreground">Committee</dt>
        <dd>
          {committee
            ? `${committee.position} · ${committee.societyName || "Student Branch"}${committee.term ? ` · ${committee.term}` : ""}`
            : "No committee profile"}
        </dd>
        <dt className="text-muted-foreground">Workspace access</dt>
        <dd>
          <Link
            className="text-primary hover:underline"
            to={`/admin/people?tab=access&person=${encodeURIComponent(user.email)}`}
          >
            Open in Access &amp; roles
          </Link>
        </dd>
      </dl>
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onMembership}>
          Membership
        </Button>
        <Button type="button" variant="outline" onClick={onChangeRole}>
          Change role
        </Button>
        <Button type="button" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

const ACCOUNT_ROLES = [
  { value: "user", label: "User — member account only" },
  {
    value: "execom",
    label: "Execom — branch-wide attendee lookup and check-in",
  },
  {
    value: "admin",
    label:
      "Admin — full branch access, including finance, settings and role changes",
  },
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
  const fetcher = useFetcher<{
    ok: boolean;
    message?: string;
    error?: string;
  }>();
  const pending = fetcher.state !== "idle";
  const [role, setRole] = useState(state.role);
  const changed = role !== state.user.role;
  const isSelf = state.user.id === actorId;

  return (
    <fetcher.Form method="post" className="grid gap-4">
      <input type="hidden" name="intent" value="role" />
      <input type="hidden" name="userId" value={state.user.id} />
      <input type="hidden" name="role" value={role} />
      <p className="text-sm text-muted-foreground">
        Change{" "}
        <strong className="text-foreground">
          {state.user.name || state.user.email}
        </strong>{" "}
        from <strong className="text-foreground">{state.user.role}</strong> —
        the new role takes effect on their next request, and the change is
        audit-logged.
      </p>
      <Field label="New account role">
        <Select value={role} onValueChange={setRole} disabled={pending}>
          <SelectTrigger className="w-full" aria-label="New account role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {!ACCOUNT_ROLES.some((o) => o.value === state.role) && (
              <SelectItem value={state.role} disabled>
                {state.role} (legacy)
              </SelectItem>
            )}
            {ACCOUNT_ROLES.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div
        className="grid gap-1.5 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground"
        role="note"
      >
        {!changed && (
          <p>
            Same role selected — nothing would change. Pick a different role to
            proceed.
          </p>
        )}
        {changed && role === "admin" && (
          <p>
            <strong className="text-foreground">Granting admin</strong> gives
            full branch-wide access (finance, technical settings, and changing
            other people&apos;s roles). Their active sessions are revoked and
            they must sign in again.
          </p>
        )}
        {changed && state.user.role === "admin" && role !== "admin" && (
          <p>
            <strong className="text-foreground">Removing admin:</strong> if this
            is the last administrator, the server refuses the change. Their
            active sessions are revoked either way.
          </p>
        )}
        {changed && role !== "admin" && (
          <p>
            Active assignments will be retired and sessions revoked.{" "}
            {role === "execom"
              ? "They can look up attendees and scan tickets at every branch event. For a single event, use Event → Team instead."
              : "They will have no workspace access."}
          </p>
        )}
        {isSelf && changed && (
          <p>
            <strong className="text-foreground">
              This is your own account.
            </strong>{" "}
            If you remove your admin role you will lose administrator access
            immediately after saving.
          </p>
        )}
      </div>
      {fetcher.data?.error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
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
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={pending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !changed}>
          {pending ? "Updating…" : "Confirm change"}
        </Button>
      </div>
    </fetcher.Form>
  );
}

function MembershipDialog({
  user,
  onClose,
}: {
  user: MembersResult["users"][number];
  onClose: () => void;
}) {
  const fetcher = useFetcher<{
    ok: boolean;
    message?: string;
    error?: string;
  }>();
  const pending = fetcher.state !== "idle";
  useEffect(() => {
    if (fetcher.data?.ok) onClose();
  }, [fetcher.data, onClose]);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {user.name || user.email}. Verify the member&apos;s evidence before
        approving the discount — the decision is recorded against this account.
      </p>
      <fetcher.Form method="post" className="mt-4 grid gap-3">
        <input type="hidden" name="intent" value="membership" />
        <input type="hidden" name="userId" value={user.id} />
        <Label htmlFor="membership-id">Membership ID</Label>
        <Input id="membership-id" name="membershipId" maxLength={80} required />
        <Label htmlFor="membership-valid-through">Valid through</Label>
        <Input
          id="membership-valid-through"
          name="validThrough"
          type="date"
          required
        />
        <Label htmlFor="membership-note">
          Evidence reference or reason for revocation
        </Label>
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
          <Button
            type="submit"
            name="decision"
            value="revoke"
            variant="outline"
            formNoValidate
            disabled={pending}
          >
            Revoke
          </Button>
          <Button
            type="submit"
            name="decision"
            value="verify"
            disabled={pending}
          >
            {pending ? "Saving…" : "Verify membership"}
          </Button>
        </div>
      </fetcher.Form>
    </>
  );
}
