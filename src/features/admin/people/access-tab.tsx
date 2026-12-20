import type { SocietyOptions } from "./shared";
import { Link, useSearchParams } from "react-router";
import { KeyRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { roleLabel } from "@/lib/workspace-permissions";
import { formatDateShort } from "@/lib/dates";
import type { listAssignments } from "@/server/workspace/service";
import { FetcherCommand, Field, Empty } from "./shared";

type Assignments = Awaited<ReturnType<typeof listAssignments>>["assignments"];
export function AccessTab({
  wide,
  societies,
  assignments,
  scopeType,
  scopeId,
  isPlatformAdmin,
}: {
  wide: boolean;
  societies: SocietyOptions;
  assignments: Assignments;
  scopeType: "branch" | "society";
  scopeId: string;
  isPlatformAdmin: boolean;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigateScope = (next: { scope?: string; society?: string }) => {
    const params = new URLSearchParams(searchParams);
    if (next.scope) params.set("scope", next.scope);
    if (next.society !== undefined) {
      if (next.society) params.set("society", next.society);
      else params.delete("society");
    }
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
      <Card>
        <CardContent className="p-6">
          <h2 className="text-sm font-semibold">Access review</h2>
          <p className="my-4 text-sm leading-6 text-muted-foreground">{isPlatformAdmin && <>Choose User, Execom or Admin in <Link className="underline" to="/admin/people">Members</Link>. </>}For one event, assign check-in from its Team tab. Existing appointments stay in effect until removed or expired.</p>
          <div className="grid gap-4">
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
          </div>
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
