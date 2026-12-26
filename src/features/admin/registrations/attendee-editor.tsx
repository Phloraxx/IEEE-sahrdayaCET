import { useFetcher } from "react-router";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PROGRAMMES, SEMESTERS } from "@/lib/academic-options";
import type { AdminRegistrationRow } from "@/server/admin/service";

export function AttendeeEditor({ reg }: { reg: AdminRegistrationRow }) {
  const save = useFetcher<{ ok: boolean; error?: string }>();
  const [editing, setEditing] = useState(false);
  const [programme, setProgramme] = useState(reg.programmeCode);
  const meta = reg.editor;
  if (!meta) return null;
  const data = reg.formResponses ?? {};
  const busy = save.state !== "idle";
  const track = meta.workshops.find((w) => w.id === meta.assigned);
  const input = (
    label: string,
    name: string,
    value: unknown,
    required = false,
    type = "text",
    maxLength = 150,
  ) => (
    <label className="grid gap-1.5 min-w-0">
      {label}
      <Input
        name={name}
        defaultValue={String(value ?? "")}
        required={required}
        type={type}
        maxLength={maxLength}
      />
    </label>
  );
  const select =
    "h-10 rounded-md border border-input bg-background px-2 w-full min-w-0";
  return (
    <div className="grid gap-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {track && <strong>{track.title}</strong>}
        {!editing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setEditing(true);
              setProgramme(reg.programmeCode);
            }}
          >
            <Pencil size={15} /> Edit registration
          </Button>
        )}
      </div>
      {editing && (
        <save.Form
          method="post"
          action={`/admin/registrations/${encodeURIComponent(reg.id)}`}
          preventScrollReset
          className="rounded-xl border p-4"
        >
          <fieldset disabled={busy} className="grid gap-4 min-w-0">
            <legend className="font-semibold mb-4">Attendee details</legend>
            <input type="hidden" name="intent" value="attendee" />
            <input type="hidden" name="version" defaultValue={reg.updatedAt} />
            {input("Name on pass", "name", reg.userName, true)}
            {input("Ticket email", "email", reg.userEmail, true, "email", 254)}
            {input("Phone", "phone", reg.userPhone, meta.festival, "tel", 32)}
            {input(
              "College",
              "college",
              data.college,
              meta.festival,
              "text",
              240,
            )}
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <label className="grid gap-1.5 min-w-0">
                Programme
                <select
                  name="programmeCode"
                  className={select}
                  value={programme}
                  onChange={(e) => setProgramme(e.target.value)}
                >
                  <option value="">None</option>
                  {PROGRAMMES.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5">
                Semester
                <select
                  name="semester"
                  className={select}
                  defaultValue={reg.semester}
                >
                  <option value="">None</option>
                  {SEMESTERS.map((s) => (
                    <option key={s.code}>{s.code}</option>
                  ))}
                </select>
              </label>
            </div>
            {programme === "OTHER" ? (
              input("Branch", "branch", data.branch, true)
            ) : (
              <input
                type="hidden"
                name="branch"
                value={
                  programme === reg.programmeCode
                    ? String(data.branch ?? "")
                    : (PROGRAMMES.find((p) => p.code === programme)?.label ??
                      "")
                }
              />
            )}
            {meta.festival && (
              <>
                {meta.assigned && (
                  <label className="grid gap-1.5">
                    Workshop
                    <select
                      name="workshop"
                      className={select}
                      defaultValue={meta.assigned}
                    >
                      {meta.workshops.map((w) => (
                        <option
                          key={w.id}
                          value={w.id}
                          disabled={
                            w.id !== meta.assigned &&
                            (w.full ||
                              reg.checkedIn ||
                              reg.registrationStatus === "cancelled")
                          }
                        >
                          {w.title}
                          {w.full && w.id !== meta.assigned ? " (full)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {reg.ieeeMember &&
                  input(
                    "IEEE membership ID",
                    "ieeeMembershipId",
                    reg.ieeeMemberId,
                    true,
                    "text",
                    9,
                  )}
                {input(
                  "Referral code",
                  "referralCode",
                  data.referralCode,
                  false,
                  "text",
                  32,
                )}
              </>
            )}
            {save.data?.error && !busy && (
              <p role="alert" className="text-destructive">
                {save.data.error}
              </p>
            )}
            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setEditing(false)}
              >
                Cancel
              </Button>
              <Button type="submit">
                {busy ? "Saving…" : "Save registration"}
              </Button>
            </div>
          </fieldset>
        </save.Form>
      )}
    </div>
  );
}
