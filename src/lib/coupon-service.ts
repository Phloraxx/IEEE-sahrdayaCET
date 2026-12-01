import type { AppClient } from "@/lib/records-client";

/** Atomically reconcile one event's coupon set through its command route. */
export async function reconcileCoupons(
  client: AppClient,
  eventId: string,
  incoming: Array<{
    id?: string;
    code: string;
    discountPercent: number;
    maxUses: number;
    expiresAt?: string;
    isActive: boolean;
  }>,
): Promise<void> {
  await client.send(`/api/events/${encodeURIComponent(eventId)}/coupons`, {
    method: "PUT",
    body: { coupons: incoming },
  });
}
