import { paymentCopy } from "@/lib/payment-copy";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronRight } from "lucide-react";
import { Link, useFetcher } from "react-router";
import { useState } from "react";
import type { AdminRegistrationRow } from "@/server/admin/service";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/dates";
import { Button } from "@/components/ui/button";

/**
 * The registration queue rows. When `onOpen` is supplied (Registrations queue,
 * event Attendees tab) the same detail opens inline as a dialog over this
 * list; without it rows fall back to the standalone detail URL (deep links).
 * Bulk ticket resend names its exact scope (count + what the selection covers)
 * before confirming, and partial failures are enumerated by the action.
 */
export function Register({
  rows,
  manage,
  onOpen,
  bulkScopeLabel = "selected eligible tickets on this page",
}: {
  rows: AdminRegistrationRow[];
  manage: boolean;
  onOpen?: (row: AdminRegistrationRow) => void;
  bulkScopeLabel?: string;
}) {
  const mail = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmingBulk, setConfirmingBulk] = useState(false);
  const eligible = rows.filter(
    (r) =>
      manage &&
      r.ticketId &&
      r.registrationStatus === "confirmed" &&
      r.userEmail,
  );
  const chosen = eligible.filter((r) => selected.includes(r.id));

  const open = (row: AdminRegistrationRow) => {
    if (onOpen) onOpen(row);
  };

  return (
    <div>
      {eligible.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
          <Label className="flex items-center gap-3">
            <Checkbox
              checked={
                chosen.length === eligible.length
                  ? true
                  : chosen.length
                    ? "indeterminate"
                    : false
              }
              onCheckedChange={(ticked) =>
                setSelected(ticked === true ? eligible.map((r) => r.id) : [])
              }
            />{" "}
            Select eligible tickets on this page
          </Label>
          {chosen.length > 0 && !confirmingBulk && (
            <Button
              variant="outline"
              disabled={mail.state !== "idle"}
              onClick={() => setConfirmingBulk(true)}
            >
              Resend tickets ({chosen.length})
            </Button>
          )}
          {confirmingBulk && chosen.length > 0 && (
            <span
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Confirm bulk ticket resend"
            >
              <span role="alert">
                Queue ticket emails again for {chosen.length} attendee
                {chosen.length === 1 ? "" : "s"} — scope: {bulkScopeLabel}.
                Nothing else is sent.
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={mail.state !== "idle"}
                onClick={() => {
                  const form = new FormData();
                  form.set("command", "tickets");
                  chosen.forEach((row) =>
                    form.append("registrationId", row.id),
                  );
                  void mail.submit(form, {
                    method: "post",
                    action: "/admin/events/registrations",
                  });
                  setSelected([]);
                  setConfirmingBulk(false);
                }}
              >
                {mail.state !== "idle"
                  ? "Queuing…"
                  : `Yes, queue ${chosen.length} ticket${chosen.length === 1 ? "" : "s"}`}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={mail.state !== "idle"}
                onClick={() => setConfirmingBulk(false)}
              >
                Cancel
              </Button>
            </span>
          )}
          {chosen.length === 0 && (
            <span className="text-xs text-muted-foreground">
              {eligible.length} eligible for ticket resend
            </span>
          )}
        </div>
      )}
      {mail.state !== "idle" ? (
        <p role="status">Queuing tickets…</p>
      ) : (
        mail.data && (
          <p role={mail.data.ok ? "status" : "alert"}>
            {mail.data.message || mail.data.error}
          </p>
        )
      )}
      {rows.map((r) => {
        const conflict =
          r.registrationStatus === "cancelled" && r.paymentStatus === "paid";
        const trigger = onOpen ? (
          <button
            type="button"
            className="text-left font-semibold hover:underline"
            data-registration-row={r.id}
            aria-haspopup="dialog"
            onClick={() => open(r)}
          >
            <span>{r.userName || r.userEmail}</span>
            <small className="block font-normal text-muted-foreground">
              {r.ticketId || r.userEmail}
            </small>
          </button>
        ) : (
          <Link
            className="font-semibold hover:underline"
            to={`/admin/registrations/${r.id}`}
          >
            <span>{r.userName || r.userEmail}</span>
            <small className="block font-normal text-muted-foreground">
              {r.ticketId || r.userEmail}
            </small>
          </Link>
        );
        return (
          <div
            key={r.id}
            className="register-row record"
            data-selected={selected.includes(r.id)}
          >
            <div className="flex items-center gap-3">
              {eligible.includes(r) && (
                <Checkbox
                  aria-label={`Select ticket for ${r.userName}`}
                  checked={selected.includes(r.id)}
                  onCheckedChange={(ticked) =>
                    setSelected(
                      ticked === true
                        ? [...selected, r.id]
                        : selected.filter((id) => id !== r.id),
                    )
                  }
                />
              )}
              {trigger}
            </div>
            <div>
              {r.eventTitle}
              <small>{formatDateTime(r.registrationDate || r.createdAt)}</small>
            </div>
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={r.registrationStatus} kind="registration" />
              {r.checkedIn && <span>Present</span>}
              {r.paymentStatus && r.paymentStatus !== "not_required" && (
                <StatusBadge kind="payment" status={r.paymentStatus} />
              )}
              {r.manualConfirmation && <span>Manual</span>}
              {r.amount !== undefined && r.amount > 0 && (
                <span className="tabular-nums">
                  ₹{r.amount.toLocaleString("en-IN")}
                </span>
              )}
            </div>
            {onOpen ? (
              <Button
                type="button"
                variant="ghost"
                className="row-detail"
                aria-haspopup="dialog"
                onClick={() => open(r)}
              >
                Details <ChevronRight />
              </Button>
            ) : (
              <Link
                className="text-primary"
                to={`/admin/registrations/${r.id}`}
              >
                Details
              </Link>
            )}
            {(conflict || r.manualReview) && (
              <strong className="col-span-full text-danger">
                {conflict
                  ? "Paid but cancelled. Check the refund before releasing funds."
                  : paymentCopy(r.reviewReason || "") || "Payment needs review"}
              </strong>
            )}
          </div>
        );
      })}
    </div>
  );
}
