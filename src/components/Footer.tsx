import { useState } from "react";
import { ArrowUpRight, Mail, MapPin, Phone } from "lucide-react";
import { Link } from "react-router";
import { BRANCH_SOCIAL_LINKS } from "@/lib/social-links";

function PartnerLogo({
  src,
  alt,
  label,
  width,
  height,
  invert = false,
}: {
  src: string;
  alt: string;
  label: string;
  width: number;
  height: number;
  invert?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-xs font-semibold tracking-wide text-white/85">
        <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-ieee-light-blue" fill="none" aria-hidden="true">
          <rect x="2" y="2" width="16" height="16" rx="4" stroke="currentColor" strokeWidth="1.5" />
          <path d="M6 10h8M10 6v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span>{label}</span>
      </span>
    );
  }

  return (
    <img
      loading="lazy"
      src={src}
      alt={alt}
      width={width}
      height={height}
      onError={() => setFailed(true)}
      className={`h-auto max-h-9 w-full max-w-[7rem] object-contain sm:h-11 sm:max-h-none sm:w-auto sm:max-w-none lg:h-16 ${
        invert ? "brightness-0 invert" : "brightness-100"
      }`}
    />
  );
}

const policyLinks = [
  { label: "About Us", href: "/about" },
  { label: "Infinia", href: "/infinia" },
  { label: "Contact Us", href: "/contact" },
  { label: "Programme Fees", href: "/pricing" },
  { label: "Shipping & Delivery", href: "/shipping-and-delivery-policy" },
  { label: "Terms & Conditions", href: "/terms-and-conditions" },
  { label: "Privacy Policy", href: "/privacy-policy" },
  { label: "Refund & Cancellation", href: "/refund-and-cancellation-policy" },
];

interface FooterProps {
  mobileActionClearance?: boolean;
}

const Footer: React.FC<FooterProps> = ({ mobileActionClearance = false }) => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="relative z-20 overflow-hidden text-white">
      {/* The footer's edge: rounded top corners and a wide, shallow bite out of
          the middle. It is drawn as a stretched SVG band so the bite keeps a
          fixed depth while the width scales, and so the cutout shows whatever
          the page has behind the footer instead of a guessed paper colour.
          The band and the body below share one fill, so the seam is invisible. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 44"
        preserveAspectRatio="none"
        className="block -mb-px h-9 w-full text-gray-950 md:h-11"
      >
        <path
          fill="currentColor"
          d="M0 44V0H372C392 0 400 26 420 26H780C800 26 808 0 828 0H1200V44Z"
        />
      </svg>

      <div className="bg-gray-950">
        {/* Main Footer */}
        <div className="container mx-auto px-4">
          {/* Upper Section - Branding + Links + Contact */}
          <div className="py-12 md:py-20 border-b border-white/10">
            <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:gap-8">
              {/* Branding */}
              <div className="md:col-span-5">
                <h2 className="font-pixel text-3xl md:text-5xl text-white leading-tight tracking-tight">
                  IEEE
                </h2>
                <h3 className="font-pixel text-xl md:text-3xl text-ieee-light-blue leading-tight tracking-tight mt-1">
                  SAHRDAYA
                </h3>
                <div className="flex gap-3 mt-6 font-mono text-[9px] tracking-[0.3em] text-white/60 uppercase">
                  <span>Innovate</span>
                  <span className="text-ieee-blue">~</span>
                  <span>Connect</span>
                  <span className="text-ieee-blue">~</span>
                  <span>Inspire</span>
                </div>
                <p className="text-sm text-white/50 mt-6 max-w-sm leading-relaxed font-sans">
                  The world&apos;s largest technical professional organization
                  dedicated to advancing technology for the benefit of humanity.
                </p>
              </div>

              {/* Quick Links */}
              <div className="md:col-span-3 md:col-start-7">
                <div className="font-mono text-[10px] font-bold tracking-[0.3em] text-white/85 uppercase mb-6">
                  Quick Links
                </div>
                <nav className="grid grid-cols-2 gap-x-5 gap-y-1 md:flex md:flex-col md:space-y-4">
                  {[
                    {
                      label: "IEEE Kerala Section",
                      href: "https://ieeekerala.org/",
                    },
                    { label: "IEEE LINK", href: "https://ieee-link.org/" },
                    {
                      label:
                        "Sahrdaya College of Engineering and Technology (Autonomous)",
                      href: "https://www.sahrdaya.ac.in",
                    },
                    {
                      label: "IEEE Xplore",
                      href: "https://ieeexplore.ieee.org/Xplore/home.jsp",
                    },
                    {
                      label: "IEEE Students",
                      href: "https://students.ieee.org/",
                    },
                    {
                      label: "IEEE Region R10",
                      href: "https://www.ieeer10.org/",
                    },
                  ].map((link) => (
                    <a
                      key={link.label}
                      href={link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`group flex min-h-11 items-center justify-between py-1 text-sm text-white/60 transition-colors duration-300 hover:text-white ${
                        link.label.startsWith("Sahrdaya") ? "col-span-2 md:col-span-1" : ""
                      }`}
                    >
                      <span className="font-sans">{link.label}</span>
                      <ArrowUpRight className="w-3 h-3 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-300" />
                    </a>
                  ))}
                </nav>
              </div>

              {/* Contact */}
              <div className="md:col-span-4 md:col-start-10">
                <div className="font-mono text-[10px] font-bold tracking-[0.3em] text-white/85 uppercase mb-6">
                  Contact
                </div>
                <div className="space-y-2 md:space-y-4">
                  <a
                    href="mailto:ieee@sahrdaya.ac.in"
                    className="group flex min-h-11 items-start gap-3 py-1 text-sm text-white/60 transition-colors duration-300 hover:text-white"
                  >
                    <Mail className="w-4 h-4 mt-0.5 text-ieee-blue shrink-0" />
                    <span className="font-sans">ieee@sahrdaya.ac.in</span>
                  </a>
                  <a
                    href="tel:+919746222670"
                    className="group flex min-h-11 items-start gap-3 py-1 text-sm text-white/60 transition-colors duration-300 hover:text-white"
                  >
                    <Phone className="w-4 h-4 mt-0.5 text-ieee-blue shrink-0" />
                    <span className="font-sans">
                      +91 97462 22670 - Anil Antony
                    </span>
                  </a>
                  <a
                    href="https://maps.app.goo.gl/zeFMTMfB3fPeBNHq9"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex min-h-11 items-start gap-3 py-1 text-sm text-white/60 transition-colors duration-300 hover:text-white"
                  >
                    <MapPin className="w-4 h-4 mt-0.5 text-ieee-blue shrink-0" />
                    <span className="font-sans leading-relaxed">
                      Sahrdaya College of
                      <br />
                      Engineering &amp; Technology,
                      <br />
                      Kodakara, Thrissur, Kerala
                    </span>
                  </a>
                </div>
              </div>
            </div>
          </div>
          {/* Logos Row */}
          <div className="border-b border-white/10 py-7 md:py-10">
            <div className="grid grid-cols-3 items-stretch divide-x divide-white/40 sm:flex sm:items-center sm:justify-center sm:gap-8 sm:divide-x-0 md:gap-16">
              <a
                href="https://ieee-link.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 min-w-0 items-center justify-center px-2 opacity-70 transition-opacity duration-300 hover:opacity-100 sm:px-0"
              >
                <PartnerLogo
                  src="/IEEELink_footer.png"
                  alt="IEEE LINK"
                  label="IEEE LINK"
                  width={314}
                  height={76}
                  invert
                />
              </a>
              <a
                href="https://www.sahrdaya.ac.in"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 min-w-0 items-center justify-center px-2 opacity-70 transition-opacity duration-300 hover:opacity-100 sm:px-0"
              >
                <PartnerLogo
                  src="/sahrdaya_footer.png"
                  alt="Sahrdaya College of Engineering and Technology"
                  label="Sahrdaya College"
                  width={1623}
                  height={531}
                  invert
                />
              </a>
              <a
                href="https://ieeekerala.org"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 min-w-0 items-center justify-center px-2 opacity-80 transition-opacity duration-300 hover:opacity-100 sm:px-0"
              >
                <PartnerLogo
                  src="/keralaSection_footer.png"
                  alt="IEEE Kerala Section"
                  label="IEEE Kerala Section"
                  width={557}
                  height={135}
                />
              </a>
            </div>
          </div>

          <nav aria-label="Branch and attendee links" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 border-b border-white/10 py-5">
            {[
              { label: "Events", href: "/events" },
              { label: "Societies & Affinity Groups", href: "/societies" },
              { label: "Team", href: "/full-execom" },
              { label: "My events", href: "/my-events" },
              { label: "Verify a certificate", href: "/verify" },
            ].map(link => <Link key={link.href} to={link.href} className="inline-flex min-h-11 items-center text-sm font-semibold text-white/80 hover:text-white">{link.label}</Link>)}
          </nav>

          {/* Policy Links */}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-white/10 py-4 md:gap-x-6 md:gap-y-3 md:py-5">
            {policyLinks.map((policy) => (
              <Link
                key={policy.href}
                to={policy.href}
                className="inline-flex min-h-11 items-center px-1 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-white/50 transition-colors hover:text-ieee-light-blue md:text-[9px] md:tracking-[0.16em]"
              >
                {policy.label}
              </Link>
            ))}
          </div>

          {/* Bottom Bar */}
          <div className={`flex flex-col items-center justify-between gap-3 px-1 pb-5 pt-5 md:flex-row md:gap-4 md:px-0 md:pt-6 ${mobileActionClearance ? "md:pb-20 lg:pb-6" : "md:pb-6"}`}>
            <div className="text-center font-mono text-[10px] tracking-wider text-white/60 md:text-left">
              &copy; {currentYear} IEEE SAHRDAYA SB &mdash; ALL RIGHTS RESERVED
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 md:gap-6">
              {/* Social Links */}
              {[...BRANCH_SOCIAL_LINKS, { label: "GitHub", href: "https://github.com/IEEE-Sahrdaya" }].map((social) => (
                <a
                  key={social.label}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center px-2 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-white/60 transition-colors duration-300 hover:text-ieee-blue md:tracking-[0.2em]"
                >
                  {social.label}
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Closing wordmark: a row of its own on phones, a sliced watermark
            behind the bottom bar from md up. Phones have no room under the
            socials — the fixed dock owns the last 65px — so the mark takes
            flow space there and the dock clearance moves below it. */}
        <div
          className="pointer-events-none select-none md:absolute md:bottom-0 md:left-0 md:right-0 md:overflow-hidden"
          aria-hidden="true"
        >
          <div className="-mt-[30px] px-4 text-center font-pixel text-[7vw] text-white/35 whitespace-nowrap tracking-tighter leading-none md:mt-0 md:px-0 md:text-[6vw] md:translate-y-[30%]">
            IEEE SAHRDAYA
          </div>
        </div>

        {/* Clears the fixed mobile dock. */}
        <div
          aria-hidden="true"
          className={`${mobileActionClearance ? "h-[calc(10rem+env(safe-area-inset-bottom,0px))]" : "h-[calc(5.5rem+env(safe-area-inset-bottom,0px))]"} md:h-0`}
        />
      </div>
    </footer>
  );
};

export default Footer;
