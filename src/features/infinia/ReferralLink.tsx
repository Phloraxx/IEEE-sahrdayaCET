import { useState } from "react";

export function ReferralLink({ code }: { code: string }) {
  const [status, setStatus] = useState("");
  const path = `/infinia?ref=${encodeURIComponent(code)}`;
  return (
    <button
      type="button"
      className="cursor-pointer text-sm font-semibold underline underline-offset-4"
      aria-label={`Copy referral link for ${code}`}
      onClick={async () => {
        const url = new URL(path, window.location.origin).href;
        try {
          await navigator.clipboard.writeText(url);
          setStatus("Copied");
          window.setTimeout(() => setStatus(""), 2000);
        } catch {
          window.prompt("Copy your referral link", url);
        }
      }}
    >
      <span aria-live="polite">{status || "Copy link"}</span>
    </button>
  );
}
