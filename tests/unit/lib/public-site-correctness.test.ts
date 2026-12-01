import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("public site correctness invariants", () => {
  it("uses the same visible 13-society source on Home and the directory", () => {
    const home = read("src/server/public/home.server.ts");
    const directory = read("src/server/public/societies.server.ts");
    const route = read("src/routes/index.tsx");
    const now = read("src/components/home/NowAtSahrdaya.tsx");
    // Phase 1: both pages read the same repo function, whose SQL filters hidden.
    expect(home).toContain("listPublicSocieties");
    expect(directory).toContain("listPublicSocieties");
    expect(read("src/server/public/repo.server.ts")).toContain("is_hidden = 0");
    expect(route).toContain("societyCount={societies.length}");
    expect(now).toContain("societyCount");
  });

  it("keeps the handpicked Event Showcase explicitly curated", () => {
    const showcase = read("src/components/EventsShowcase.tsx");
    expect(showcase).toContain("const eventImages = [");
    expect(showcase).toContain("'/Events/");
    expect(showcase).not.toContain("fetchEvents(");
  });

  it("renders programme calendar parts with shared India-time helpers", () => {
    const index = read("src/features/events/EventsPageClient.tsx");
    const poster = read("src/components/events/PosterCard.tsx");
    const note = read("src/components/events/FieldNote.tsx");
    const row = read("src/components/events/AnnotatedEventCard.tsx");
    expect(index).toContain("formatMonthYear(event.date)");
    expect(poster).toContain("formatDay(event.date)");
    expect(note).toContain("formatMonth(event.date)");
    expect(index).not.toContain("date.getDate()");
    expect(poster).not.toContain("date.getDate()");
    expect(note).not.toContain("date.getDate()");
    expect(row).toContain("formatWeekdayShort(event.date)");
    expect(row).not.toContain("date.getDate()");
  });
  it("uses structured time-TBC data from schema through public and registration paths", () => {
    const migration = read("pb_migrations/202608280001_event_time_tbc.js");
    const publicEvents = read("src/server/public/events.server.ts");
    const registration = read("src/server/public/registration.server.ts");
    const form = read("src/features/admin/events/event-form.tsx");
    expect(migration).toContain('new BoolField({ name: "timeTbc" })');
    expect(migration).toContain('"hardware-hackathon-2026"');
    expect(publicEvents).toContain("timeTbc");
    expect(registration).toContain("timeTbc");
    expect(form).toContain("Time to be confirmed");
    expect(form).toContain("timeTbc: form.timeTbc");
  });

  it("keeps PocketBase registration/payment expiry semantics aligned with time-TBC events", () => {
    const helper = read("pb_hooks/event-time-helpers.js");
    expect(helper).toContain('event.getBool("timeTbc")');
    for (const path of [
      "pb_hooks/registration-create.pb.js",
      "pb_hooks/registration-status.pb.js",
      "pb_hooks/pricing-preview.pb.js",
    ]) {
      const source = read(path);
      expect(source).toContain('event-time-helpers.js');
      expect(source).toContain('eventTime.eventEndDate(event)');
    }
    expect(existsSync(resolve(process.cwd(), "pb_hooks/coupon-preview.pb.js"))).toBe(false);
  });
});

describe("Home redesign invariants", () => {
  it("uses real Home programme data instead of the old fake bento feed", () => {
    const route = read("src/routes/index.tsx");
    const now = read("src/components/home/NowAtSahrdaya.tsx");
    expect(route).toContain("<NowAtSahrdaya");
    expect(route).not.toContain("<WhatsHappening");
    expect(now).toContain('to={`/events/${lead.slug}`}');
    expect(route).not.toContain("Call for Papers");
  });

  it("keeps the Home narrative and curated showcase semantics", () => {
    const people = read("src/components/Execom.tsx");
    const showcase = read("src/components/EventsShowcase.tsx");
    expect(read("src/components/home/NowAtSahrdaya.tsx")).not.toContain('index="01"');
    expect(people).toContain("THE EXECOM");
    expect(showcase).toContain('aria-label="Past events gallery"');
    expect(showcase).toContain("-rotate-3 scale-110");
    expect(showcase).toContain("Deliberately curated archive");
    expect(showcase).toContain("bg-white py-16");
  });

  it("uses the shared public core roster without repeating the home figures", () => {
    const route = read("src/routes/index.tsx");
    const people = read("src/components/Execom.tsx");
    const home = read("src/server/public/home.server.ts");
    expect(route).toContain("members={loaderData.coreTeam ?? []}");
    expect(home).toContain("fetchExecomData()");
    expect(home).toContain('member.sectionId === "core"');
    expect(route).toContain("execomCount={execomCount}");
    expect(route).toContain("societyCount={societies.length}");
    expect(people).not.toContain("execomMembers");
    // The figures live once, in the home section; the Execom section does not
    // repeat them (the society total previously appeared there as a second
    // "Societies" figure).
    expect(people).not.toContain("execomCount");
    expect(people).not.toContain("societyCount");
    expect(people).not.toContain("SpecChips");
    expect(people).not.toContain("100+");
    expect(people).not.toContain("value: 80");
    expect(people).not.toContain("value: 14");
  });

  it("resolves the Web Master tagline and keeps social links reachable without hover", () => {
    const people = read("src/components/Execom.tsx");
    expect(people).toContain('"web master": "DIGITAL ARCHITECT"');
    expect(people).toContain("sm:opacity-0 sm:group-hover:opacity-100");
    expect(people).not.toContain("opacity: isHovered ? 1 : 0");
  });

  it("disallows crawling on non-production robots.txt", () => {
    const robots = read("src/routes/robots.ts");
    expect(robots).toContain('Disallow: /');
    expect(robots).not.toContain('"User-agent: *\\nDisallow:\\n"');
  });
});

describe("Event detail redesign invariants", () => {
  it("presents the event as a ticket and always has an artwork surface", () => {
    const detail = read("src/routes/events.$slug.tsx");
    expect(detail).toContain('data-testid="event-programme-hero"');
    expect(detail).toContain("Programme / {formatYear(event.date)}");
    expect(detail).toContain("<EventArtworkPreview");
    expect(detail).toContain("stampInitials");
    expect(detail).toContain("Admit one");
  });

  it("keeps registration logic intact and hands back to the programme", () => {
    const detail = read("src/routes/events.$slug.tsx");
    expect(detail).toContain("getMyEventRegistration(event.id)");
    expect(detail).toContain("registrationAvailable");
    expect(detail).toContain("getEventLifecycleSnapshot(event)");
    expect(detail).toContain("lifecycle.registration.available");
    expect(detail).toContain("backHref");
    expect(detail).toContain("backLabel");
    expect(detail).not.toContain("More from the programme.");
  });
});
