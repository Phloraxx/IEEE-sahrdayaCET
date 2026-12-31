import { useState } from "react";
import { Form } from "react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ReferralLink } from "@/features/infinia/ReferralLink";
import type { referralReport } from "@/server/festival/referrals.server";

type Report = Awaited<ReturnType<typeof referralReport>>;

function download(rows: Report) {
  const cell = (value: string | number) => {
    const text = String(value)
      .replace(/^[=+\-@]/, "'$&")
      .replaceAll('"', '""');
    return `"${text}"`;
  };
  const lines = rows.map((r) =>
    [r.name, r.email, r.code, r.paid, r.pending].map(cell).join(","),
  );
  const url = URL.createObjectURL(
    new Blob([["Name,Email,Code,Paid,Pending", ...lines].join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.download = "infinia-referrals.csv";
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReferralDesk({
  rows,
  revision,
  busy,
}: {
  rows: Report;
  revision: number;
  busy: boolean;
}) {
  const [search, setSearch] = useState("");
  const filtered = rows.filter((r) =>
    `${r.name} ${r.email} ${r.code}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Referrals</h2>
        <Button
          variant="outline"
          size="sm"
          disabled={!rows.length}
          onClick={() => download(rows)}
        >
          Export CSV
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Only confirmed, paid passes count. Pending payments are separate. No
        discounts or rewards.
      </p>
      <details open={!rows.length}>
        <summary className="cursor-pointer font-semibold">
          Add referral codes
        </summary>
        <Form method="post" className="mt-3 grid gap-3" key={revision}>
          <input type="hidden" name="revision" value={revision} />
          <input type="hidden" name="intent" value="referrals" />
          <label className="text-sm">
            Paste name and Google email, one pair per line. Separate with a
            comma or tab. Existing codes stay the same.
            <textarea
              className="mt-2 block w-full rounded-lg border bg-transparent p-3"
              rows={4}
              required
              name="roster"
              maxLength={60000}
              placeholder="Name, email@example.org"
            />
          </label>
          <Button className="referralSubmit" disabled={busy}>
            Generate codes
          </Button>
        </Form>
      </details>
      {!!rows.length && (
        <>
          <input
            type="search"
            className="rounded-lg border bg-transparent p-3 text-sm"
            aria-label="Search referrals"
            placeholder="Search name, email or code"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="divide-y">
            {filtered.map((r) => (
              <li
                key={r.code}
                className="flex flex-wrap items-center gap-x-5 gap-y-2 py-4"
              >
                <div className="referralIdentity min-w-0 break-words">
                  <strong>{r.name}</strong>
                  <p className="text-sm text-muted-foreground">{r.email}</p>
                </div>
                <div className="flex items-center gap-3">
                  <code>{r.code}</code>
                  <ReferralLink code={r.code} />
                </div>
                <div className="text-sm tabular-nums">
                  <strong>{r.paid} paid</strong> · {r.pending} pending
                </div>
              </li>
            ))}
          </ul>
          {!filtered.length && <p>No matching referrals.</p>}
        </>
      )}
    </Card>
  );
}
