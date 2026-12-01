import { getRecordsClient } from "@/lib/records-client";

export async function downloadRegistrationReceipt(registrationId: string): Promise<void> {
  const client = getRecordsClient();
  const response = await fetch(
    `${client.baseURL}/api/registrations/${encodeURIComponent(registrationId)}/receipt`,
    { credentials: "same-origin" },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error || "Receipt could not be downloaded");
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const disposition = response.headers.get("content-disposition") || "";
  const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || `receipt-${registrationId}.pdf`;
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
