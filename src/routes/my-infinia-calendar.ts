import { localDay } from "@/lib/festival";
import type { LoaderFunctionArgs } from "react-router";
import { requireUser } from "@/server/auth/session.server";
import { personalSchedule } from "@/server/festival/account.server";
const date = (s: string) =>
  new Date(s)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z/, "Z");
const text = (s: string) =>
  s.replace(/[\\;,]/g, "\\$&").replace(/[\r\n]+/g, "\\n");
export async function loader({ request }: LoaderFunctionArgs) {
  const { user } = await requireUser(request);
  const { event, session } = await personalSchedule(user.id);
  if (!event) throw new Response(null, { status: 404 });
  const entry = (
    id: string,
    title: string,
    venue: string,
    start: string,
    end: string,
  ) => [
    "BEGIN:VEVENT",
    `UID:infinia-3-${id}@ieeesahrdaya.com`,
    `DTSTAMP:${date(new Date().toISOString())}`,
    ...(event.time_tbc && id === "festival"
      ? [
          `DTSTART;VALUE=DATE:${localDay(start).replaceAll("-", "")}`,
          `DTEND;VALUE=DATE:${localDay(new Date(Date.parse(end) + 86400000).toISOString()).replaceAll("-", "")}`,
        ]
      : [`DTSTART:${date(start)}`, `DTEND:${date(end)}`]),
    `SUMMARY:${text(title)}`,
    `LOCATION:${text(venue)}`,
    "END:VEVENT",
  ];
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//IEEE Sahrdaya//Festival//EN",
    ...entry("festival", event.title, event.venue, event.date, event.end_date),
    ...(!event.time_tbc && session?.starts_at
      ? entry(
          "workshop",
          session.title,
          session.venue,
          session.starts_at,
          session.ends_at,
        )
      : []),
    "END:VCALENDAR",
    "",
  ];
  return new Response(lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="infinia.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
