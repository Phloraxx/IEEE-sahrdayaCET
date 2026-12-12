import { Link, useFetcher } from "react-router";
import { useState } from "react";
import type { AdminRegistrationRow } from "@/server/admin/service";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/dates";
import { Button } from "@/components/ui/button";

export function Register({ rows, manage }: { rows: AdminRegistrationRow[]; manage: boolean }) {
  const mail = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const [selected, setSelected] = useState<string[]>([]);
  const eligible = rows.filter((r) => manage && r.ticketId && r.registrationStatus === "confirmed" && r.userEmail);
  const chosen = eligible.filter((r) => selected.includes(r.id));
  return (
    <div>
      {eligible.length > 0 && (
        <div className="flex flex-wrap items-center gap-4 mb-4 text-sm">
          <label>
            <input
              type="checkbox"
              checked={chosen.length === eligible.length}
              onChange={(e) => setSelected(e.target.checked ? eligible.map((r) => r.id) : [])}
            />{" "}
            Select eligible tickets on this page
          </label>
          {chosen.length > 0 && (
            <Button
              variant="outline"
              disabled={mail.state !== "idle"}
              onClick={() => {
                if (!window.confirm(`Send ticket emails again to ${chosen.length} selected attendees?`)) return;
                const form = new FormData();
                form.set("command", "tickets");
                chosen.forEach((row) => form.append("registrationId", row.id));
                void mail.submit(form, { method: "post", action: "/admin/events/registrations" });
                setSelected([]);
              }}
            >
              Resend tickets ({chosen.length})
            </Button>
          )}
        </div>
      )}
      {mail.state !== "idle" ? (
        <p role="status">Queuing tickets…</p>
      ) : (
        mail.data && <p role={mail.data.ok ? "status" : "alert"}>{mail.data.message || mail.data.error}</p>
      )}
      {rows.map((r) => {
        const conflict = r.registrationStatus === "cancelled" && r.paymentStatus === "paid";
        return (
          <div key={r.id} className="register-row record">
            <div className="flex gap-3 items-center">
              {eligible.includes(r) && (
                <input
                  type="checkbox"
                  aria-label={`Select ticket for ${r.userName}`}
                  checked={selected.includes(r.id)}
                  onChange={(e) =>
                    setSelected(e.target.checked ? [...selected, r.id] : selected.filter((id) => id !== r.id))
                  }
                />
              )}
              <Link className="font-semibold hover:underline" to={`/admin/registrations/${r.id}`}>
                <span>{r.userName || r.userEmail}</span>
                <small>{r.ticketId || r.userEmail}</small>
              </Link>
            </div>
            <div>
              {r.eventTitle}
              <small>{formatDateTime(r.registrationDate || r.createdAt)}</small>
            </div>
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={r.registrationStatus} kind="registration" />
              {r.checkedIn && <span>Present</span>}
              {r.paymentStatus && <StatusBadge kind="payment" status={r.paymentStatus} />}
              {r.amount !== undefined && <span>₹{r.amount.toLocaleString("en-IN")}</span>}
            </div>
            <Link className="text-primary" to={`/admin/registrations/${r.id}`}>
              Details
            </Link>
            {(conflict || r.manualReview) && (
              <strong className="text-danger col-span-full">
                {conflict
                  ? "Paid but cancelled. Check the refund before releasing funds."
                  : r.reviewReason || "Payment needs review"}
              </strong>
            )}
          </div>
        );
      })}
    </div>
  );
}
