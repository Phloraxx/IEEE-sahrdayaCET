
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Users } from "lucide-react";
import { toast } from "sonner";
import { PanelHeader } from "@/components/admin/panel-header";
import { SearchField, useDebouncedValue } from "@/components/admin/search-field";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth-context";
import { listAdminUsers, updateAdminMembership, updateAdminUserRole } from "@/lib/data/admin-users.client";
import { formatDateCell} from "@/lib/dates";
import { adminMeta } from "@/lib/admin-meta";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  avatar: string;
  created: string;
  registrationsCount: number;
}

interface UsersResponse {
  users: UserRow[];
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
}

const ROLE_BADGE: Record<
  string,
  "default" | "secondary" | "outline" | "destructive"
> = {
  admin: "default",
  chair: "secondary",
  content: "secondary",
  user: "outline",
};

function UsersSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-lg" />
      ))}
    </div>
  );
}

export default function AdminUsers() {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const [inputValue, setInputValue] = useState("");
  const debouncedSearch = useDebouncedValue(inputValue, 300);
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page") || 1) || 1);
  const [roleFilter, setRoleFilter] = useState("all");
  const [pendingRoleChange, setPendingRoleChange] = useState<{ user: UserRow; role: string } | null>(null);

  const [membershipUser, setMembershipUser] = useState<UserRow | null>(null);
  const membershipMutation = useMutation({
    mutationFn: ({ id, ...input }: { id: string; membershipId: string; validThrough: string; note: string; revoke: boolean }) =>
      updateAdminMembership(id, input),
    onSuccess: (_, input) => {
      setMembershipUser(null);
      toast.success(input.revoke ? "Membership verification revoked" : "Membership verified");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const { data, isLoading } = useQuery<UsersResponse>({
    queryKey: ["admin-users", { search: debouncedSearch, roleFilter, page }],
    queryFn: () => listAdminUsers({ search: debouncedSearch, role: roleFilter, page, perPage: 40 }),
    placeholderData: keepPreviousData,
  });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) => updateAdminUserRole(id, role),
    onSuccess: () => {
      setPendingRoleChange(null);
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success("User role updated");
    },
    onError: (error: Error) => {
      toast.error(error?.message || "Failed to update role. Please try again.");
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });
  const filteredUsers = data?.users ?? [];
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage <= 1) next.delete("page"); else next.set("page", String(nextPage));
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PanelHeader
        eyebrow="Users"
        title="Manage Users"
        description={`${data?.total ?? 0} registered user${data?.total === 1 ? "" : "s"}.`}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField
          label="Search users"
          placeholder="Search by name or email…"
          value={inputValue}
          onChange={(nextValue) => {
            setInputValue(nextValue);
            setPage(1);
          }}
          className="max-w-sm flex-1"
        />
        <Select value={roleFilter} onValueChange={(value) => { setRoleFilter(value); setPage(1); }}>
          <SelectTrigger className="w-[160px]" aria-label="Filter by role">
            <SelectValue placeholder="All roles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
            <SelectItem value="chair">Chair</SelectItem>
            <SelectItem value="content">Content</SelectItem>
            <SelectItem value="user">User</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <UsersSkeleton />
      ) : !filteredUsers.length ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
          <Users className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium text-foreground">No users found</p>
        </div>
      ) : (
        <UserList
          rows={filteredUsers}
          currentUserId={currentUser?.id}
          isAdmin={currentUser?.role === "admin"}
          onRoleChange={(row, role) => setPendingRoleChange({ user: row, role })}
          onMembershipChange={setMembershipUser}
        />
      )}
      <Dialog open={Boolean(membershipUser)} onOpenChange={(open) => { if (!open && !membershipMutation.isPending) setMembershipUser(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>IEEE membership verification</DialogTitle>
            <DialogDescription>{membershipUser?.name || membershipUser?.email}. Verify the member’s evidence before approving the discount.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={(event) => {
            event.preventDefault();
            if (!membershipUser || membershipMutation.isPending) return;
            const form = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
            membershipMutation.mutate({
              id: membershipUser.id,
              membershipId: String(form.get("membershipId") ?? ""),
              validThrough: String(form.get("validThrough") ?? ""),
              note: String(form.get("note") ?? ""),
              revoke: form.get("decision") === "revoke",
            });
          }}>
            <Label htmlFor="membership-id">Membership ID</Label>
            <Input id="membership-id" name="membershipId" maxLength={80} required />
            <Label htmlFor="membership-valid-through">Valid through</Label>
            <Input id="membership-valid-through" name="validThrough" type="date" required />
            <Label htmlFor="membership-note">Evidence reference or reason for revocation</Label>
            <Input id="membership-note" name="note" required />
            <DialogFooter>
              <Button type="submit" name="decision" value="revoke" variant="outline" formNoValidate disabled={membershipMutation.isPending}>Revoke</Button>
              <Button type="submit" name="decision" value="verify" disabled={membershipMutation.isPending}>Verify membership</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(pendingRoleChange)} onOpenChange={(open) => { if (!open && !roleMutation.isPending) setPendingRoleChange(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm role change</DialogTitle>
            <DialogDescription>
              Change {pendingRoleChange?.user.name || pendingRoleChange?.user.email}&apos;s platform role from{" "}
              <span className="font-medium text-foreground">{pendingRoleChange?.user.role}</span> to{" "}
              <span className="font-medium text-foreground">{pendingRoleChange?.role}</span>? Existing active sessions for this user will be invalidated.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={roleMutation.isPending} onClick={() => setPendingRoleChange(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!pendingRoleChange || roleMutation.isPending}
              onClick={() => {
                if (pendingRoleChange) roleMutation.mutate({ id: pendingRoleChange.user.id, role: pendingRoleChange.role });
              }}
            >
              {roleMutation.isPending ? "Updating…" : "Confirm change"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {data && data.total > data.perPage && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Page {data.page} · {data.total} users</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</Button>
            <Button type="button" variant="outline" size="sm" disabled={!data.hasMore} onClick={() => setPage(data.page + 1)}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}

interface UserListProps {
  rows: UserRow[];
  currentUserId: string | undefined;
  isAdmin: boolean;
  onRoleChange: (user: UserRow, role: string) => void;
  onMembershipChange: (user: UserRow) => void;
}

function UserList({
  rows,
  currentUserId,
  isAdmin,
  onRoleChange,
  onMembershipChange,
}: UserListProps) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border">
      <div className="hidden grid-cols-[1.6fr_1.4fr_120px_120px] gap-4 px-4 py-2.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground md:grid">
        <span>Name</span>
        <span>Email</span>
        <span>Role</span>
        <span>Joined</span>
      </div>
      {rows.map((u) => {
        const canEditRole = isAdmin && u.id !== currentUserId;
        return (
          <div
            key={u.id}
            className="grid grid-cols-1 gap-3 px-4 py-3 transition-colors hover:bg-muted/40 md:grid-cols-[1.6fr_1.4fr_120px_120px] md:items-center md:gap-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              {u.avatar ? (
                <img
                  src={u.avatar}
                  alt=""
                  className="h-8 w-8 shrink-0 rounded-full object-cover"
                />
              ) : (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
                  {(u.name || u.email).charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground line-clamp-1">
                  {u.name || "—"}
                </p>
                <p className="text-xs text-muted-foreground line-clamp-1 md:hidden">
                  {u.email}
                </p>
              </div>
            </div>
            <div className="text-sm text-muted-foreground line-clamp-1">
              {u.email}
            </div>
            <div>
              {canEditRole ? (
                <Select
                  value={u.role}
                  onValueChange={(role) => { if (role !== u.role) onRoleChange(u, role); }}
                >
                  <SelectTrigger
                    className="h-7 w-[100px] text-xs"
                    aria-label={`Role for ${u.name || u.email}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(u.role === "chair" || u.role === "content") && (
                      <SelectItem value={u.role} disabled>
                        {u.role === "chair" ? "Chair (legacy)" : "Content (legacy)"}
                      </SelectItem>
                    )}
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="user">User</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Badge variant={ROLE_BADGE[u.role] ?? "outline"}>
                  {u.role}
                </Badge>
              )}
            </div>
            <div className="font-mono text-xs tabular-nums text-muted-foreground">
              <span className="md:hidden text-[10px] font-medium uppercase tracking-wider text-muted-foreground/70">
                Joined ·{" "}
              </span>
              {formatDateCell(u.created)}
              {isAdmin && <Button type="button" variant="ghost" size="sm" className="mt-1 block" onClick={() => onMembershipChange(u)}>Membership</Button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const meta = () => adminMeta("Users");
