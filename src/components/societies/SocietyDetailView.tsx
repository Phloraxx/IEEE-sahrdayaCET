import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ArrowUpRight, Pencil, Plus } from "lucide-react";
import { Link } from "react-router";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { logoSrc } from "@/components/SocietyStrip";
import { People } from "@/features/societies/ProfilePeople";
import { Portrait } from "@/features/societies/Portrait";
import { useAuth } from "@/lib/auth-context";
import { htmlToPlainText } from "@/lib/rich-text";
import { getWorkspaceMe } from "@/lib/data/workspace.client";
import { formatDateShort } from "@/lib/dates";
import { isPastEvent } from "@/lib/event-lifecycle";
import { getSocietyPalette } from "@/lib/society-presentation";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import type { SocietyPageData } from "@/server/public/society-detail.server";
import type { Society } from "@/types";

export function SocietyDetailView({ page, directory }: { page: SocietyPageData; directory: Society[] }) {
  const { society, members, events } = page;
  const { user } = useAuth();
  const workspace = useQuery({
    queryKey: ["workspace-me", user?.id],
    queryFn: getWorkspaceMe,
    enabled: Boolean(user?.id),
    staleTime: 30000,
    retry: 1,
  });
  const canEdit = hasScopedWorkspaceCapability(workspace.data, "events.edit", { societyId: society.id });
  const code = society.slug.replace(/^ieee-/, "");
  const palette = getSocietyPalette(code);
  const now = Date.now();
  const programme = events
    .map((e) => ({ ...e, past: e.status === "completed" || isPastEvent(e, now) }))
    .sort((a, b) => Number(a.past) - Number(b.past) || (a.past ? -1 : 1) * a.date.localeCompare(b.date));
  const index = directory.findIndex((s) => s.id === society.id);
  const bio = htmlToPlainText(society.bio).trim();
  return (
    <>
      <Navbar />
      <main className="dir-page">
        <header
          data-testid="society-profile-hero"
          id="about"
          className="dir-profile"
          style={{ borderTop: `5px solid ${palette.accent}` }}
        >
          <div className="dir-width">
            <Link
              to={`/societies#${society.slug}`}
              className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-ieee-blue"
            >
              <ArrowLeft size={17} /> All societies
            </Link>
            <div className="grid items-center gap-6 md:grid-cols-[1.7fr_1fr] md:gap-14">
              <div
                className="dir-mark md:order-last"
                style={{ background: palette.soft, color: palette.dark }}
              >
                <Portrait
                  key={code}
                  src={logoSrc({ ...society, slug: code })}
                  alt=""
                  fallback={<span className="text-3xl font-bold uppercase">{code}</span>}
                />
              </div>
              <div className="min-w-0">
                <p className="dir-kicker" style={{ color: palette.dark }}>
                  IEEE {code}
                </p>
                <h1>{society.name}</h1>
                {bio && <p className="mt-5 max-w-prose text-base leading-relaxed text-slate-600">{bio}</p>}
                <div className="mt-6 flex flex-wrap gap-3">
                  {members.length > 0 && (
                    <Button
                      asChild
                      className="h-11 rounded-full bg-ieee-blue px-5 text-white hover:bg-[#004d7c]"
                    >
                      <a href="#people">Meet the team</a>
                    </Button>
                  )}
                  <Button variant="outline" asChild className="h-11 rounded-full px-5">
                    <a href="#activity">Events · {events.length}</a>
                  </Button>
                  {/^https:\/\//i.test(society.defaultWhatsappLink) && (
                    <Button variant="ghost" className="h-11" asChild>
                      <a href={society.defaultWhatsappLink} target="_blank" rel="noopener noreferrer">
                        Join community <ArrowUpRight />
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </header>
        <div className="dir-width">
          {members.length > 0 && (
            <section id="people" className="scroll-mt-20 py-12">
              <h2 className="mb-7">Chapter team</h2>
              <People members={members} />
            </section>
          )}
          <section id="activity" className="scroll-mt-20 border-t border-slate-200 py-12">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2>Events</h2>
              <div className="flex flex-wrap gap-2">
                {canEdit && (
                  <Button variant="outline" asChild>
                    <Link to={`/admin/events/new?society=${society.id}`}>
                      <Plus />
                      Add event
                    </Link>
                  </Button>
                )}
                <Button variant="link" asChild className="h-11 text-ieee-blue">
                  <Link
                    to={
                      events.length
                        ? `/events?society=${encodeURIComponent(society.name)}#archive`
                        : "/events"
                    }
                  >
                    {events.length ? "Full programme" : "Browse all events"}
                    <ArrowRight />
                  </Link>
                </Button>
              </div>
            </div>
            {!events.length && <p>No events published yet.</p>}
            {programme.slice(0, 5).map((e) => (
              <div key={e.id} className="flex items-center gap-2 border-t border-slate-200">
                <Link
                  className="flex min-w-0 flex-1 items-center gap-3 py-5 hover:text-ieee-blue"
                  to={`/events/${e.slug}`}
                >
                  <div className="grid flex-1 items-center gap-1 sm:grid-cols-[11rem_1fr]">
                    <time className="text-sm font-medium text-slate-600">
                      {formatDateShort(e.date)}
                      {!e.past ? " · Upcoming" : ""}
                    </time>
                    <span className="text-lg font-semibold tracking-tight">{e.title}</span>
                  </div>
                  <ArrowUpRight size={18} />
                </Link>
                {canEdit && (
                  <Button variant="ghost" asChild>
                    <Link to={`/admin/events/${e.id}/edit`} aria-label={`Edit ${e.title}`}>
                      <Pencil />
                    </Link>
                  </Button>
                )}
              </div>
            ))}
          </section>
          <nav
            aria-label="Other societies"
            className="flex justify-between gap-4 border-t border-slate-200 py-8"
          >
            {[directory[index - 1], directory[index + 1]].map((s, i) =>
              s ? (
                <Link
                  key={s.slug}
                  className="flex min-h-11 items-center gap-2 text-sm font-medium text-ieee-blue last:ml-auto"
                  to={`/societies/${s.slug}`}
                >
                  {i === 0 ? <ArrowLeft size={16} /> : null}
                  {s.name}
                  {i === 1 ? <ArrowRight size={16} /> : null}
                </Link>
              ) : null,
            )}
          </nav>
        </div>
      </main>
      <Footer />
    </>
  );
}
