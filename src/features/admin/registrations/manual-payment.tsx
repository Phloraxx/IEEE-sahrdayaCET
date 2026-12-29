import { useId, useState } from "react";
import { useFetcher } from "react-router";
import { BadgeCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { ManualQuote } from "@/lib/offline-payment";

export function ManualPayment({
  id,
  name,
  quote,
  disabled,
}: {
  id: string;
  name: string;
  quote: ManualQuote;
  disabled: boolean;
}) {
  const evidence = useId();
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [reference, setReference] = useState("");
  const busy = fetcher.state !== "idle";
  const amount = (quote.amountPaise / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
  });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled || busy}>
          <BadgeCheck size={15} /> Record manual payment
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record manual payment</DialogTitle>
          <DialogDescription>
            {name} · {quote.orderId ? "UPI" : "Desk payment"}
          </DialogDescription>
        </DialogHeader>
        <fetcher.Form
          method="post"
          action={`/admin/registrations/${encodeURIComponent(id)}`}
          className="grid gap-4"
        >
          <input type="hidden" name="intent" value="confirm-payment" />
          <input type="hidden" name="orderId" value={quote.orderId} />
          <input type="hidden" name="amountPaise" value={quote.amountPaise} />
          <div className="rounded-xl border p-4">
            <strong className="text-2xl tabular-nums">{amount}</strong>
            <p className="mt-1 text-sm text-muted-foreground">
              {quote.orderId
                ? "Check this exact credit in the bank statement. Do not collect a second payment."
                : "Only confirm money already received at the desk."}
            </p>
          </div>
          <Label htmlFor={evidence}>
            {quote.orderId
              ? "UPI reference (UTR)"
              : "Receipt or transaction reference"}
          </Label>
          <Input
            id={evidence}
            name="reference"
            required
            maxLength={100}
            autoComplete="off"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
          <p className="text-sm text-muted-foreground">
            This issues the ticket and records your confirmation as manual.
          </p>
          {!busy && fetcher.data?.error && (
            <p role="alert" className="text-sm text-destructive">
              {fetcher.data.error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy || !reference.trim()}>
              {busy ? "Recording…" : `Confirm ${amount} received`}
            </Button>
          </DialogFooter>
        </fetcher.Form>
      </DialogContent>
    </Dialog>
  );
}
