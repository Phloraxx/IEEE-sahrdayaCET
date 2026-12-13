import type { listAdminUsers } from "@/server/admin/service";
import type { listSocietyOptions } from "@/server/admin/directory";
import { useFetcher } from "react-router";
import { useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";

export type MembersResult = Awaited<ReturnType<typeof listAdminUsers>>;
export type SocietyOptions = Awaited<ReturnType<typeof listSocietyOptions>>;

export function NotAllowed({ what }: { what: string }) {
  return (
    <Card>
      <CardContent className="p-8 text-sm text-muted-foreground">
        {what} is available to branch administrators only.
      </CardContent>
    </Card>
  );
}

/** A command button that posts one named intent and confirms first. */
export function FetcherCommand({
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

export function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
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

export function Empty({ icon, title, detail }: { icon: React.ReactNode; title: string; detail?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
      {icon}
      <p className="text-sm font-medium">{title}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

export function Pagination({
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

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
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
