import { Download, Plus } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { Form } from "react-router";
import { Button } from "@/components/ui/button";
import { Avatar } from "radix-ui";
import { Crown, Trophy, Search } from "lucide-react";
import { AnimatedCounter } from "@/components/ui/animated-counter";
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
    [r.name, r.email, r.code, r.paid, r.pending, r.points, r.rank ?? ""]
      .map(cell)
      .join(","),
  );
  const url = URL.createObjectURL(
    new Blob(
      [["Name,Email,Code,Paid,Pending,Points,Rank", ...lines].join("\r\n")],
      {
        type: "text/csv;charset=utf-8",
      },
    ),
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
  const [pendingOnly, setPendingOnly] = useState(false);
  const query = search.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (!pendingOnly || r.pending > 0) &&
      `${r.name} ${r.email} ${r.code}`.toLowerCase().includes(query),
  );
  const leaders = rows.filter((r) => r.rank !== null && r.rank <= 3);
  return (
    <section className="referralBoard">
      <Collapsible
        defaultOpen={!rows.length}
        key={rows.length ? "roster" : "empty"}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>
            <Trophy size={22} />
            Referral leaderboard
          </h2>
          <div className="flex flex-wrap gap-2">
            {rows.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => download(rows)}
              >
                <Download /> Export all (CSV)
              </Button>
            )}
            {rows.length > 0 && (
              <CollapsibleTrigger asChild>
                <Button size="sm">
                  <Plus /> Add codes
                </Button>
              </CollapsibleTrigger>
            )}
          </div>
        </div>
        <CollapsibleContent>
          <Form
            method="post"
            className="mt-4 grid gap-3 rounded-lg bg-muted p-4"
            key={revision}
          >
            <input type="hidden" name="revision" value={revision} />
            <input type="hidden" name="intent" value="referrals" />
            <label className="grid gap-1">
              <strong>Add referral codes</strong>
              Paste up to 300 names and Google emails, one pair per line.
              Separate with a comma or tab, without a header. Existing codes
              stay the same.
              <Textarea
                className="mt-2 bg-background"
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
        </CollapsibleContent>
      </Collapsible>
      {rows.length > 0 && (
        <>
          <Podium leaders={leaders} />
          <div className="referralTools">
            <label className="referralSearch">
              <Search size={16} aria-hidden="true" />
              <Input
                type="search"
                aria-label="Search referrals"
                placeholder="Search by name, email or code"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox
                checked={pendingOnly}
                onCheckedChange={(v) => setPendingOnly(v === true)}
              />{" "}
              With pending payments
            </label>
            <span role="status" className="text-muted-foreground tabular-nums">
              {filtered.length} of {rows.length} codes
            </span>
          </div>
          {filtered.length ? (
            <ol aria-label="Referral standings" className="referralList">
              <li aria-hidden="true" className="referralRow referralHeader">
                <span>Rank</span>
                <span>Referrer</span>
                <span>Referral code</span>
                <span>Paid</span>
                <span>Pending</span>
                <span>Points</span>
              </li>
              {filtered.map((r) => (
                <li key={r.code} className="referralRow">
                  <span className="place" data-rank={r.rank}>
                    {r.rank ? (
                      <>
                        <span className="sr-only">Rank </span>#{r.rank}
                      </>
                    ) : (
                      "—"
                    )}
                  </span>
                  <div className="referralName">
                    <strong>{r.name}</strong>
                    <span>{r.email}</span>
                  </div>
                  <div className="referralCode">
                    <code>{r.code}</code>
                    <ReferralLink code={r.code} />
                  </div>
                  <span className="referralPaid">
                    {r.paid}
                    <span className="referralUnit"> paid</span>
                  </span>
                  <span className="referralPending">
                    {r.pending}
                    <span className="referralUnit"> pending</span>
                  </span>
                  <strong className="referralPoints">
                    {r.points}
                    <span className="referralUnit">
                      {r.points === 1 ? " pt" : " pts"}
                    </span>
                  </strong>
                </li>
              ))}
            </ol>
          ) : (
            <div className="border-t pt-4 text-center">
              No matching referrals.{" "}
              <Button
                variant="link"
                onClick={() => {
                  setSearch("");
                  setPendingOnly(false);
                }}
              >
                Clear filters
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// Trophy UI's podium layout, with equal heights for ties and no empty places.
function Podium({ leaders }: { leaders: Report }) {
  const stepped = leaders.length === 3 && leaders[1]?.rank === 2;
  return (
    <div className="standingsStage">
      {leaders.length ? (
        <div
          className="podium"
          data-stepped={stepped}
          data-shared={leaders.length > 3}
        >
          {leaders.map((r) => (
            <div key={r.code} className="podiumPlace" data-rank={r.rank}>
              <div className="medallion">
                {r.rank === 1 && <Crown size={24} aria-hidden="true" />}
                <Avatar.Root aria-hidden="true">
                  <Avatar.Fallback>
                    {r.name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0])
                      .join("")
                      .toUpperCase()}
                  </Avatar.Fallback>
                </Avatar.Root>
                <b>#{r.rank}</b>
              </div>
              <strong>{r.name}</strong>
              <div className="score">
                <AnimatedCounter value={r.points} />{" "}
                {r.points === 1 ? "pt" : "pts"}
              </div>
              <span>
                {r.paid} paid {r.paid === 1 ? "pass" : "passes"}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="podiumEmpty">
          <Trophy size={32} />
          The first confirmed, paid referral takes the lead.
        </div>
      )}
      <div className="scoreKey">
        <span>
          <b>1 pt</b> Sahrdaya
        </span>
        <span>
          <b>2 pts</b> Other colleges
        </span>
        <span>Confirmed paid passes only</span>
      </div>
    </div>
  );
}
