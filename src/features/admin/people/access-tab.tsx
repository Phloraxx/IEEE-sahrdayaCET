import type { SocietyOptions } from "./shared";
import { useFetcher, useSearchParams } from "react-router";
import { useState } from "react";
import { KeyRound, Search, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CANONICAL_ROLE_CAPABILITIES } from "@/lib/capabilities";
import { formatDateShort } from "@/lib/dates";
import {
  roleLabel,
  roleSupportsScope,
  WORKSPACE_ROLE_DEFINITIONS,
  type WorkspaceRoleCode,
} from "@/lib/workspace-permissions";
import type { listAssignments } from "@/server/workspace/service";
import { FetcherCommand, Field, Empty } from "./shared";

type Assignments = Awaited<ReturnType<typeof listAssignments>>["assignments"];
type PersonResult = { id: string; name: string; email: string };

export function AccessTab({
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
