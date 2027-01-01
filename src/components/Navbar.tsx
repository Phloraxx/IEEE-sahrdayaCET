import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigation } from "react-router";
import {
  Download,
  Search,
  BadgeCheck,
  Users,
  Building2,
  ReceiptText,
  MessageCircle,
  CalendarDays,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  User,
  X,
} from "lucide-react";
import { type NavItem } from "@/types";
import { useAuth } from "@/lib/auth-context";
import { trapDialogTab } from "@/lib/dialog-focus-trap";
import LoginModal from "./LoginModal";
import { DockEvents, DockHome, DockSocieties } from "./MobileDockGlyphs";
import { MobileMascot } from "./MobileMascot";

function InfiniaSymbol() {
  return <span className="block h-[13px] w-6 shrink-0 bg-current md:h-[11px] md:w-5" style={{ mask: "url(/infinia-symbol.svg) center / contain no-repeat" }} />;
}

function NavLabel({ label }: { label: string }) {
  if (label !== "INFINIA") return <span>{label}</span>;
  return <span className="inline-flex h-[1lh] items-center">
    <span className="sr-only">{label}</span>
    <span aria-hidden="true" className="block w-[4.85em] bg-current"
      style={{ aspectRatio: "1050 / 156", mask: "url('/media/infinia/lettering.svg') center / contain no-repeat" }} />
  </span>;
}

const navItems = [
  { label: "HOME", Glyph: DockHome, href: "/" },
  { label: "EVENTS", Glyph: DockEvents, href: "/events" },
  { label: "INFINIA", Glyph: InfiniaSymbol, href: "/infinia" },
  { label: "SOCIETIES", Glyph: DockSocieties, href: "/societies" },
];


const mobileHelpItems = [
  { label: "Branch teams", short: "Teams", href: "/teams", Glyph: Users },
  { label: "Contact & support", short: "Contact", href: "/contact", Glyph: MessageCircle },
  { label: "Verify a certificate", short: "Verify", href: "/verify", Glyph: BadgeCheck },
  { label: "Workshop & seminar fees", short: "Fees", href: "/pricing", Glyph: ReceiptText },
  { label: "Install website", short: "Install", href: "/install", Glyph: Download },
  { label: "About the branch", short: "About", href: "/about", Glyph: Building2 },
] as const;

/**
 * Tapping the tab you are already on scrolls back to the top, the way native
 * docks behave. A tab that is not current navigates as usual and leaves the
 * scroll position alone.
 */
function returnToTop(isActive: boolean) {
  if (!isActive) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
}


export default function Navbar() {
  const [activeSection, setActiveSection] = useState("/");
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const handoffToLoginRef = useRef(false);
  const loginFromMobile = useRef(false);
  const mobileMoreRef = useRef<HTMLButtonElement>(null);
  const mobileDialogRef = useRef<HTMLDialogElement>(null);
  const { pathname, hash } = useLocation();
  const [navHidden, setNavHidden] = useState(false);
  const { user, status, hasWorkspace, workspacePath, signOut } = useAuth();
  const authenticatedUser = status === "authenticated" ? user : null;
  const loading = status === "loading";

  useEffect(() => {
    setActiveSection(`${pathname || "/"}${hash || ""}`);
    setMobileMenuOpen(false);
  }, [hash, pathname]);

  /*
    The floating pill reserves no height of its own, so content scrolling under
    it is simply covered. Step out of the way on the way down, come back on the
    way up.
  */
  useEffect(() => {
    let lastY = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        const delta = y - lastY;
        if (Math.abs(delta) < 6) return;
        setNavHidden(delta > 0 && y > 160);
        lastY = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Native <dialog> for the mobile sheet: rendered only while open (so a
  // closed sheet leaves no hidden dialog in the accessibility tree, matching
  // the old Radix unmount), promoted with showModal on mount.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const dialog = mobileDialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Native <dialog> does not lock body scroll the way Radix did; the
    // sheet is a modal surface, so lock the background while it is open.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  const handleMobileDialogClose = () => {
    setMobileMenuOpen(false);
    if (handoffToLoginRef.current) {
      handoffToLoginRef.current = false;
      return;
    }
    // Use the current trigger after navigation has replaced the page shell.
    const trigger = getMobileMoreTrigger();
    if (trigger) trigger.focus();
  };

  const getMobileMoreTrigger = () => mobileMoreRef.current?.isConnected
    ? mobileMoreRef.current
    : document.querySelector<HTMLButtonElement>("[data-mobile-more-trigger]");

  const openMore = (event: React.MouseEvent<HTMLButtonElement>) => {
    mobileMoreRef.current = event.currentTarget;
    setHovered(null);
    setMobileMenuOpen(true);
  };

  const isNavItemActive = (item: NavItem) => {
    if (item.href.startsWith("/#")) {
      return (
        pathname === "/" && activeSection.includes(item.href.replace("/#", ""))
      );
    }
    if (item.href === "/societies" && pathname === "/teams") return true;
    if (item.href === "/") return pathname === "/";
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const { location: pending } = useNavigation();
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [touch, setTouch] = useState<{ index: number; released: boolean } | null>(null);
  const isMoreActive =
    pathname === "/flagships" || pathname.startsWith("/flagships/") ||
    pathname.startsWith("/my-events") ||
    (pathname !== "/teams" && mobileHelpItems.some((item) => pathname === item.href));

  const more = navItems.length;
  const active = isMoreActive ? more + 1 : navItems.findIndex(isNavItemActive);
  const target = pending ? navItems.findIndex(item => item.href === pending.pathname) : -1;
  // Touch generates pointerleave before the router receives the click. Keep
  // the highlight through that handoff, even when the next page is cached.
  useEffect(() => {
    if (!touch?.released) return;
    if (mobileMenuOpen || touch.index === (target >= 0 ? target : active)) {
      setTouch(null);
      return;
    }
    // A gesture may end without a click (e.g. releasing outside the link).
    const fallback = window.setTimeout(() => setTouch(null), 450);
    return () => window.clearTimeout(fallback);
  }, [touch, active, target, mobileMenuOpen]);

  const lit = mobileMenuOpen || isLoginModalOpen ? more + 1
    : touch?.index ?? hovered ?? focused ?? (target >= 0 ? target : active);

  const tabProps = (index: number) => ({
    className: "branch-tab relative isolate flex min-w-[44px] flex-auto touch-manipulation select-none flex-col items-center justify-center gap-1 px-0.5 py-2 text-[clamp(8px,2.54vw,10px)] font-bold uppercase leading-none md:tracking-wide md:min-w-0 md:min-h-11 md:flex-none md:flex-row md:gap-2 md:px-5 md:py-1 md:text-[11px]",
    "data-split": lit === index || undefined,
    "data-before": lit === index + 1 || undefined,
    "data-after": lit === index - 1 && index > 0 || undefined,
    "aria-current": active === index ? "page" as const : undefined,
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse") setHovered(index);
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary || e.button !== 0) return;
      setHovered(null);
      setFocused(null);
      setTouch({ index, released: false });
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (e.isPrimary && e.pointerType !== "mouse") {
        setTouch(current => current && { ...current, released: true });
      }
    },
    onPointerCancel: () => setTouch(null),
    onFocus: (e: React.FocusEvent) => {
      if (e.currentTarget.matches(":focus-visible")) setFocused(index);
    },
    onBlur: () => setFocused(null),
  });

  return (
    <>
      <nav aria-label="Primary navigation"
        onPointerLeave={() => setHovered(null)}
        className={`branch-nav fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-[101] mx-auto flex max-w-md drop-shadow-[0_4px_12px_rgba(0,26,48,0.15)] md:top-6 md:bottom-auto md:w-fit md:max-w-none ${navHidden ? "md:-translate-y-[160%] md:opacity-0 md:focus-within:translate-y-0 md:focus-within:opacity-100" : ""}`}>
        {navItems.map(({ label, href, Glyph }, index) => (
          <Link key={href} {...tabProps(index)} to={href} viewTransition={pathname !== href} prefetch="viewport"
            aria-label={label[0] + label.slice(1).toLowerCase()}
            onClick={(event) => {
              if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
              if (href === "/infinia" && pathname === href) {
                // Avoid a second router reset cutting off the active-tab scroll.
                event.preventDefault();
                history.replaceState(history.state, "", pathname + window.location.search);
                const instant = document.querySelector(".infinia3.quiet") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                window.scrollTo({ top: 0, behavior: instant ? "instant" : "smooth" });
                return;
              }
              returnToTop(active === index);
            }}>
            <span aria-hidden="true" className="branch-glyph"><Glyph className="size-5 md:size-4" /></span>
            <NavLabel label={label} />
          </Link>
        ))}
        <button type="button" {...tabProps(more)} aria-current={undefined}
          aria-label="Search site" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k"
          onClick={() => window.dispatchEvent(new CustomEvent("branch:find", {
            detail: pathname === "/events" ? "Events" : pathname === "/societies" ? "Societies" : pathname === "/teams" ? "ExeCom" : "All"
          }))}>
          <Search className="branch-glyph size-5 md:size-4" aria-hidden="true"/>
          <span>Search</span>
          <kbd aria-hidden="true" className="branch-search-key hidden xl:inline text-[10px] opacity-75" />
        </button>
        <button type="button" {...tabProps(more+1)} data-mobile-more-trigger
          aria-label="Open more navigation" aria-haspopup="dialog" onClick={openMore}
          aria-controls="mobile-site-navigation" aria-expanded={mobileMenuOpen}>
          <span aria-hidden="true" className="branch-glyph"><MobileMascot pixel={1.25} placement="dock" /></span>
          <span>More</span>
        </button>
      </nav>

        {mobileMenuOpen && (
          /* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- backdrop click is a pointer enhancement; Esc (cancel) and the labelled close button are the keyboard paths */
          <dialog
            ref={mobileDialogRef}
            id="mobile-site-navigation"
            aria-labelledby="mobile-site-navigation-title"
            aria-describedby="mobile-site-navigation-description"
            onClose={handleMobileDialogClose}
            onKeyDown={trapDialogTab}
            onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
            className="mobile-nav-sheet fixed inset-x-0 top-auto bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] mx-auto my-0 w-[calc(100%-1.5rem)] max-w-md max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto rounded-[28px] border-0 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/25 md:top-20 md:bottom-auto"
          >
            <h2 id="mobile-site-navigation-title" className="sr-only">Site navigation</h2>
            <p id="mobile-site-navigation-description" className="sr-only">Branch links and account actions</p>
            <div className="p-2">
              <button type="button" aria-keyshortcuts="Control+k Meta+k" aria-label="Search website" onClick={()=>{
                mobileDialogRef.current?.close();
                window.dispatchEvent(new Event('branch:find'));
              }} className="flex min-h-11 w-full items-center gap-3 rounded-[20px] bg-sky-50 px-4 text-sm font-semibold text-ieee-blue">
                <Search size={16}/> Search website <kbd className="ml-auto text-xs">⌘ / Ctrl K</kbd>
              </button>
              <nav className="grid grid-cols-2 py-1" aria-label="Mobile help navigation">
                {mobileHelpItems.map(({ href, label, short, Glyph }) => (
                  <Link key={href} to={href} aria-label={label}
                    aria-current={pathname === href ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-11 items-center gap-2.5 rounded-full px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100 aria-[current=page]:bg-slate-100 aria-[current=page]:text-[#00629B]"
                  >
                    <Glyph className="size-4 text-[#00629B]" />{short}
                  </Link>
                ))}
              </nav>
              <div className="flex items-end gap-2 pt-2">
                <div className="min-w-0 flex-1">
                  {loading ? (
                    <div className="mx-1 h-12 animate-pulse rounded-2xl bg-slate-100" />
                  ) : !authenticatedUser ? (
                    <button
                      type="button"
                      onClick={() => {
                        handoffToLoginRef.current = true;
                        loginFromMobile.current = true;
                        setMobileMenuOpen(false);
                        setIsLoginModalOpen(true);
                      }}
                      className="flex min-h-11 w-full items-center justify-between rounded-full bg-[#00629B] px-4 text-left text-sm font-bold text-white transition-colors hover:bg-[#004f80]"
                    >
                      <span className="flex items-center gap-3">
                        <User className="h-4 w-4" />
                        Sign in
                      </span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <div className="space-y-1">
                      <Link
                        to="/my-events"
                        prefetch="intent"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex min-h-[50px] items-center gap-3 rounded-2xl px-4 text-sm font-semibold text-slate-900 hover:bg-slate-100"
                      >
                        <CalendarDays className="h-4 w-4 text-[#00629B]" />
                        <span className="flex-1">My Events</span>
                        <ChevronRight className="h-4 w-4 text-slate-500" />
                      </Link>
                      {hasWorkspace && (
                        <Link
                          to={workspacePath}
                          prefetch="intent"
                          onClick={() => setMobileMenuOpen(false)}
                          className="flex min-h-[50px] items-center gap-3 rounded-2xl px-4 text-sm font-semibold text-slate-900 hover:bg-slate-100"
                        >
                          <LayoutDashboard className="h-4 w-4 text-[#00629B]" />
                          <span className="flex-1">IEEE Workspace</span>
                          <ChevronRight className="h-4 w-4 text-slate-500" />
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          signOut();
                          setMobileMenuOpen(false);
                        }}
                        className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-semibold text-rose-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  )}
                </div>
                <button type="button" aria-label="Close menu"
                  onClick={() => mobileDialogRef.current?.close()}
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-900"
                >
                  <X className="size-5" />
                </button>
              </div>
            </div>
          </dialog>
        )}

      <LoginModal
        returnFocus={() => loginFromMobile.current ? getMobileMoreTrigger() : null}
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
      />
    </>
  );
}
