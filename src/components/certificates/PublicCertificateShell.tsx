import type { ReactNode } from "react";
import { Link } from "react-router";
import { ShieldCheck, RotateCcw } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function PublicCertificateShell({
  children,
  lookup = false,
}: {
  children: ReactNode;
  lookup?: boolean;
}) {
  return (
    <div className="bg-[#f1f6fb] text-[#0b2542]">
      <Navbar />
      <main className="relative isolate min-h-[82svh] overflow-hidden px-4 pb-20 pt-12 md:pt-36">
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 -z-10 h-[22rem] bg-[radial-gradient(#00629b22_1px,transparent_1px)] [background-size:20px_20px] [mask-image:linear-gradient(black,transparent)]"
        />
        <div className="mx-auto max-w-2xl">
          <header className="mb-7 text-center">
            <div className="mb-5 inline-grid size-14 place-items-center rounded-2xl bg-ieee-blue text-white shadow-lg shadow-sky-800/15">
              <ShieldCheck size={32} />
            </div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[.17em] text-ieee-blue">
              IEEE Sahrdaya
            </p>
            <h1 className="text-[clamp(2.05rem,5vw,3.8rem)] font-semibold leading-[1.06] tracking-[-.06em]">
              {lookup ? "Verify a certificate" : "Certificate record"}
              <span className="text-ieee-blue">.</span>
            </h1>
          </header>
          {children}
          {!lookup && (
            <div className="mt-6 text-center">
              <Button variant="link" className="min-h-11 text-ieee-blue" asChild>
                <Link to="/verify">Look up a Credential ID</Link>
              </Button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
export function ServiceUnavailable() {
  return (
    <Card role="alert" className="gap-3 bg-white p-6 text-center">
      <h2 className="text-xl font-semibold">Verification unavailable</h2>
      <p>We couldn’t check this certificate. Please try again.</p>
      <Button
        onClick={() => window.location.reload()}
        className="mx-auto h-11 rounded-full bg-ieee-blue px-6 text-white"
      >
        <RotateCcw />
        Try again
      </Button>
    </Card>
  );
}
