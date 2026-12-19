import { Checkbox } from "@/components/ui/checkbox";
import type { MembersResult, SocietyOptions } from "./shared";
import { Link, useFetcher, useSearchParams } from "react-router";
import { useEffect, useState } from "react";
import { Pencil, Plus, Search, Trash2, UserCheck } from "lucide-react";

import { PanelHeader } from "@/components/admin/panel-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { buildFileUrl } from "@/lib/records";
import type { listExecom } from "@/server/admin/directory";
import { NotAllowed, FetcherCommand, Field, Empty } from "./shared";

type ExecomRow = Awaited<ReturnType<typeof listExecom>>[number];

export function ExecomTab({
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
                <Label className="flex items-start gap-2 text-xs text-foreground">
                  <Checkbox checked={duplicateAck}
                    onCheckedChange={(ticked) => setDuplicateAck(ticked === true)}
                    className="mt-0.5"
                  />
                  I checked — this is a separate committee profile for the same person, or a genuinely different person.
                </Label>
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
