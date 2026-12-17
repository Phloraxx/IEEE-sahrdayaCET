import { publicMeta } from "@/lib/public-meta";
import { useLoaderData, useRevalidator } from 'react-router'
import { fetchHomeData, type HomeData } from '@/server/public/home.server'
import { Hero } from '@/components/Hero'
import { StarsBackground } from '@/components/ui/stars-background'
import { ShootingStars } from '@/components/ui/shooting-stars'
import { TechnicalDetails } from '@/components/TechnicalDetails'
import { NowAtSahrdaya } from '@/components/home/NowAtSahrdaya'
import { Execom } from '@/components/Execom'
import { EventsShowcase } from '@/components/EventsShowcase'
import Footer from '@/components/Footer'
import { FloatingAction } from '@/components/FloatingAction'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { CanonicalLink } from "@/components/CanonicalLink";

const description = "Explore IEEE Sahrdaya Student Branch at Sahrdaya College of Engineering and Technology, Kodakara, Kerala. Find events, workshops and student societies.";

export const meta = () => publicMeta({
  path: "/",
  title: "IEEE Sahrdaya Student Branch | Technical Education in Kodakara",
  description,
});

export async function loader(): Promise<HomeData> {
  return fetchHomeData();
}

export default function Home() {
  const revalidator = useRevalidator();
  const loaderData = (useLoaderData<typeof loader>() || {}) as HomeData
  const upcomingEvents = loaderData.upcomingEvents ?? []
  const upcomingCount = loaderData.upcomingCount ?? 0
  const pastCount = loaderData.pastCount ?? 0
  const societies = loaderData.societies ?? []
  const execomCount = loaderData.execomCount ?? 0

  return (
    <>
      <CanonicalLink path="/" />
    <div className="relative w-full bg-white text-gray-900 font-sans selection:bg-ieee-blue/20">
      <main data-page-content tabIndex={-1}>
      {/* The hero stays pinned inside this stage while the programme rises over
          it; see .hero-stage / .hero-handoff in globals.css. */}
      <div className="hero-stage relative isolate">
        <div className="sticky top-0 h-dvh overflow-hidden">
          <StarsBackground starDensity={0.0004} allStarsTwinkle starColor="#1e293b" />
          <ShootingStars starColor="#00629b" trailColor="#0099D6" minDelay={1500} maxDelay={4000} minSpeed={8} maxSpeed={20} starWidth={12} starHeight={2} />
          <ShootingStars starColor="#00629b" trailColor="#0099D6" minDelay={2000} maxDelay={5000} minSpeed={12} maxSpeed={25} starWidth={10} starHeight={1} />
          <ShootingStars starColor="#0099D6" trailColor="#00629b" minDelay={3000} maxDelay={6000} minSpeed={10} maxSpeed={22} starWidth={8} starHeight={1} />
          <div className="relative z-10 h-full">
            <TechnicalDetails />
            <Hero />
          </div>
        </div>
      </div>
      <ErrorBoundary>
        <div className="hero-handoff relative z-10">
          {loaderData.unavailable?.length > 0 && <div role="status" className="mx-auto max-w-5xl px-5 py-6 text-sm text-gray-600">Some {loaderData.unavailable.join(", ")} information is temporarily unavailable. <button type="button" onClick={() => void revalidator.revalidate()} disabled={revalidator.state === "loading"} className="ml-2 inline-flex min-h-11 items-center font-semibold text-ieee-blue">{revalidator.state === "loading" ? "Retrying…" : "Try again"}</button></div>}
          {!loaderData.unavailable?.some(section => section === "programme" || section === "communities") && <NowAtSahrdaya events={upcomingEvents} societies={societies} upcomingCount={upcomingCount} pastCount={pastCount} societyCount={societies.length} execomCount={execomCount} />}
          <Execom members={loaderData.coreTeam ?? []} />
          {/* Intentionally hardcoded visual showcase; live event data is used above. */}
          <EventsShowcase />

        </div>
      </ErrorBoundary>
      </main>
      <Footer />
      {/* Page-level so it survives the hero's stacking context and stays on the floor. */}
      <FloatingAction />
    </div>
    </>
  )
}
