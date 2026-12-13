import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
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
import { IeeeMark } from "./IeeeMark";
import { DockEvents, DockHome, DockSocieties } from "./MobileDockGlyphs";
import { MobileMascot } from "./MobileMascot";

function InfiniaSymbol() {
  return <span className="block h-[11px] w-5 shrink-0 bg-current" style={{ mask: "url(/infinia-symbol.svg) center / contain no-repeat" }} />;
}

function ExecutiveBadge({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M12 1.5 22 5v6c0 5.4-4.9 9.6-10 11.5C6.9 20.6 2 16.4 2 11V5L12 1.5Zm0 4-1.8 3.6-4 .6 2.9 2.8-.7 4 3.6-1.9 3.6 1.9-.7-4 2.9-2.8-4-.6L12 5.5Z" />
    </svg>
  );
}

const navItems = [
  { label: "HOME", Glyph: DockHome, href: "/" },
  { label: "EVENTS", Glyph: DockEvents, href: "/events" },
  { label: "INFINIA", Glyph: InfiniaSymbol, href: "/infinia" },
  { label: "SOCIETIES", Glyph: DockSocieties, href: "/societies" },
  { label: "EXECOM", Glyph: ExecutiveBadge, href: "/full-execom" },
];

const mobilePrimaryItems = [
  { label: "Home", href: "/", Glyph: DockHome },
  { label: "Events", href: "/events", Glyph: DockEvents },
  { label: "Societies", href: "/societies", Glyph: DockSocieties },
] as const;

const mobileHelpItems = [
  { label: "Contact & support", href: "/contact" },
  { label: "Verify a certificate", href: "/verify" },
  { label: "Event pricing", href: "/pricing" },
  { label: "About the branch", href: "/about" },
] as const;

/**
 * One cell of the dock. The label sits with the same 32px icon slot in every
 * cell so the four baselines line up — the mascot is 16x32 and the glyphs are
 * 20px, and without the slot the "More" label rides higher than the rest.
 *
 * The active state is the plate + glyph pop defined by `.mobile-dock-cell` in
 * globals.css: a tinted rounded plate behind the solid glyph, keyed off
 * `aria-current`, so the shape carries the state and not the colour alone.
 */
const mobileCellClass =
  "mobile-dock-cell relative flex min-w-0 flex-1 select-none touch-manipulation flex-col items-center justify-center gap-1 rounded-[18px] px-0.5 py-1.5 text-[9px] font-semibold uppercase leading-none tracking-[0.03em] transition duration-150 min-[380px]:text-[10px] min-[380px]:tracking-[0.06em] [-webkit-tap-highlight-color:transparent] active:scale-[0.97] focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00629B]";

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
  const [showUserMenu, setShowUserMenu] = useState(false);
  const handoffToLoginRef = useRef(false);
  const loginFromMobile = useRef(false);
  const mobileMoreRef = useRef<HTMLButtonElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userMenuTriggerRef = useRef<HTMLButtonElement>(null);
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

  useEffect(() => {
    const closeDesktopMenu = () => {
      if (window.innerWidth >= 768) setMobileMenuOpen(false);
    };
    window.addEventListener("resize", closeDesktopMenu);
    return () => window.removeEventListener("resize", closeDesktopMenu);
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

  const closeUserMenu = () => {
    const menu = userMenuRef.current;
    if (menu && "hidePopover" in menu && menu.matches(":popover-open")) menu.hidePopover();
    setShowUserMenu(false);
  };

  // A popover in the top layer ignores the relative wrapper as its
  // containing block in Chromium (it resolves to the full-height root,
  // putting top-[calc(100%+8px)] thousands of pixels down the page), so
  // absolute offsets from the trigger never land under the chip.
  // Position the open menu explicitly from the trigger rect instead;
  // the classes still position the no-popover-API fallback, in-flow.
  const positionUserMenu = () => {
    const menu = userMenuRef.current;
    const trigger = userMenuTriggerRef.current;
    if (!menu || !trigger || !menu.matches(":popover-open")) return;
    const rect = trigger.getBoundingClientRect();
    menu.style.position = "fixed";
    menu.style.top = `${rect.bottom + 8}px`;
    menu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
    menu.style.left = "auto";
  };

  useEffect(() => {
    if (!showUserMenu) return;
    const reposition = () => positionUserMenu();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, { passive: true });
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition);
    };
  }, [showUserMenu]);

  const handleMobileDialogClose = () => {
    setMobileMenuOpen(false);
    if (handoffToLoginRef.current) {
      handoffToLoginRef.current = false;
      return;
    }
    // Use the current trigger after navigation has replaced the page shell.
    const trigger = getMobileMoreTrigger();
    if (window.innerWidth < 768 && trigger) trigger.focus();
  };

  const getMobileMoreTrigger = () => mobileMoreRef.current?.isConnected
    ? mobileMoreRef.current
    : document.querySelector<HTMLButtonElement>("[data-mobile-more-trigger]");

  const handleLogout = () => {
    signOut();
    closeUserMenu();
  };

  const renderAuth = () => {
    if (loading) return null;
    if (!authenticatedUser) {
      return (
        <button
          onClick={() => { loginFromMobile.current = false; setIsLoginModalOpen(true); }}
          className="min-h-9 whitespace-nowrap rounded-full px-3 py-2 text-[10px] font-bold tracking-wide text-blue-600 transition-all hover:bg-white/50 md:px-3 md:text-[11px]"
        >
          SIGN IN
        </button>
      );
    }
    // Native popover (auto = light dismiss + Esc): replaces Radix
    // DropdownMenu, whose shared chunk rode into every public page. The
    // toggle event keeps aria-expanded honest; item clicks hide explicitly.
    // Browsers without the Popover API ignore popoverTarget, so there the
    // menu is state-driven (`hidden` until opened) — this branch only ever
    // renders client-side (auth resolves after hydration), so the feature
    // check cannot mismatch SSR.
    const supportsPopover =
      typeof HTMLDivElement !== "undefined" && "showPopover" in HTMLDivElement.prototype;
    return (
      <div className="relative">
        <button
          type="button"
          ref={userMenuTriggerRef}
          popoverTarget="user-account-menu"
          onClick={() => {
            // Fallback for browsers without the Popover API (pre-18.4
            // Safari): popoverTarget is ignored there, so drive visibility
            // from state instead (the menu div gets `hidden` below).
            if (userMenuRef.current && !("showPopover" in userMenuRef.current)) {
              setShowUserMenu((open) => !open);
            }
          }}
          aria-expanded={showUserMenu}
          aria-label="Open account menu"
          aria-haspopup="menu"
          aria-controls="user-account-menu"
          className="flex min-h-9 items-center gap-2 whitespace-nowrap rounded-full px-3 py-2 text-[10px] font-bold tracking-wide text-blue-600 transition-all hover:bg-white/50 md:px-3 md:text-[11px]"
        >
          <User className="h-3 w-3 md:h-4 md:w-4" />
          <span className="hidden md:inline">{authenticatedUser.name?.split(" ")[0]}</span>
        </button>
        <div
          id="user-account-menu"
          ref={userMenuRef}
          popover="auto"
          role="menu"
          tabIndex={-1}
          aria-label="Account menu"
          onToggle={(event) => {
            const open = (event as unknown as { newState?: string }).newState === "open";
            setShowUserMenu(open);
            if (open) positionUserMenu();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeUserMenu();
              userMenuTriggerRef.current?.focus();
            }
          }}
          className={`absolute right-0 top-[calc(100%+8px)] z-[120] m-0 [inset:auto] min-w-[200px] overflow-hidden rounded-xl border border-gray-100 bg-white p-0 shadow-xl focus:outline-none ${supportsPopover || showUserMenu ? "" : "hidden"}`}
        >
            <div className="border-b border-gray-50 bg-gray-50/50 px-4 py-3">
              <p className="text-sm font-bold text-gray-900">{authenticatedUser.name}</p>
              <p className="mt-0.5 truncate font-mono text-[10px] text-gray-500">
                {authenticatedUser.email}
              </p>
            </div>
            <Link
              to="/my-events"
              prefetch="intent"
              role="menuitem"
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-xs font-bold tracking-wide text-blue-600 transition-colors hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
              onClick={closeUserMenu}
            >
              <CalendarDays className="h-4 w-4" />
              My Events
            </Link>
            {hasWorkspace && (
              <>
                <div className="h-px bg-gray-100" />
                <Link
                  to={workspacePath}
                  prefetch="intent"
                  role="menuitem"
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-xs font-bold tracking-wide text-blue-600 transition-colors hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
                  onClick={closeUserMenu}
                >
                  <LayoutDashboard className="h-4 w-4" />
                  IEEE Workspace
                </Link>
              </>
            )}
            <div className="h-px bg-gray-100" />
            <button
              type="button"
              role="menuitem"
              onClick={handleLogout}
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-xs font-bold tracking-wide text-red-500 transition-colors hover:bg-red-50 focus:bg-red-50 focus:outline-none"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
        </div>
      </div>
    );
  };

  const isNavItemActive = (item: NavItem) => {
    if (item.href.startsWith("/#")) {
      return (
        pathname === "/" && activeSection.includes(item.href.replace("/#", ""))
      );
    }
    if (item.href === "/") return pathname === "/" && !hash;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const desktopNav = useRef<HTMLElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const highlighted = hovered ?? focused ?? navItems.find(isNavItemActive)?.href;

  useLayoutEffect(() => {
    const nav = desktopNav.current;
    if (!nav || !highlighted) return;
    const links = nav.querySelectorAll("a");
    const target = Array.from(links).find(link => link.getAttribute("href") === highlighted);
    if (!target) return;
    const measure = () => {
      nav.style.setProperty("--tab-left", `${target.offsetLeft}px`);
      nav.style.setProperty("--tab-width", `${target.offsetWidth}px`);
    };
    measure();
    // Font loading and desktop breakpoint changes can shift earlier links too.
    const observer = new ResizeObserver(measure);
    links.forEach(link => observer.observe(link));
    return () => observer.disconnect();
  }, [highlighted]);

  const onInfinia = pathname === "/infinia" || pathname.startsWith("/infinia/");
  const isMoreActive =
    pathname === "/full-execom" ||
    pathname === "/flagships" || pathname.startsWith("/flagships/") ||
    pathname.startsWith("/my-events") ||
    mobileHelpItems.some((item) => pathname === item.href) ||
    (pathname === "/" && hash === "#execom");

  /** One tab of the floating dock: glyph over label, ink when current. */
  const renderMobileTab = ({ label, href, Glyph }: (typeof mobilePrimaryItems)[number]) => {
    const isActive = isNavItemActive({ label: label.toUpperCase(), href });
    return (
      <Link
        key={label}
        to={href}
        viewTransition={pathname !== href}
        prefetch="viewport"
        onClick={() => returnToTop(isActive)}
        aria-current={isActive ? "page" : undefined}
        className={`${mobileCellClass} ${isActive ? "text-[#111315]" : "text-[#646d77] hover:text-[#111315]"}`}
      >
        <span aria-hidden="true" className="mobile-dock-glyph flex h-7 items-center justify-center">
          <Glyph className="h-5 w-5" />
        </span>
        <span className="truncate">{label}</span>
      </Link>
    );
  };

  return (
    <>
        <nav
          aria-label="Mobile site navigation"
          className={`branch-nav fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-[101] transition-opacity md:hidden ${mobileMenuOpen ? "pointer-events-none opacity-0" : "opacity-100"}`}
        >
          <div className="relative">
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-[26px] border border-black/[0.06] bg-white shadow-[0_12px_28px_rgba(6,17,29,0.14)]"
            />
            <div className="relative flex items-center gap-0.5 p-1.5">
              {mobilePrimaryItems.slice(0, 2).map(renderMobileTab)}
              {/* The flagship, sitting in the row: the desktop rainbow, masked
                  to the IEEE diamond. Temporary placement while we judge it. */}
              <Link
                to="/infinia"
                viewTransition={pathname !== "/infinia"}
                prefetch="viewport"
                aria-label="Infinia"
                aria-current={onInfinia ? "page" : undefined}
                className={`${mobileCellClass} text-[#111315]`}
              >
                <span aria-hidden="true" className="mobile-dock-glyph flex h-7 items-center justify-center">
                  <IeeeMark className="h-7 w-7" />
                </span>
              </Link>
              {mobilePrimaryItems.slice(2).map(renderMobileTab)}
              <button
                  type="button"
                  ref={mobileMoreRef}
                  data-mobile-more-trigger
                  aria-label="Open more navigation"
                  aria-haspopup="dialog"
                  onClick={() => { setShowUserMenu(false); setMobileMenuOpen(true); }}
                  aria-current={isMoreActive ? "page" : undefined}
                  aria-controls="mobile-site-navigation"
                  aria-expanded={mobileMenuOpen}
                  className={`${mobileCellClass} ${isMoreActive ? "text-[#111315]" : "text-[#646d77] hover:text-[#111315]"}`}
                >
                  <span aria-hidden="true" className="mobile-dock-glyph flex h-7 items-center justify-center">
                    <MobileMascot pixel={2} placement="dock" />
                  </span>
                  <span>More</span>
                </button>
            </div>
          </div>
        </nav>

        {/*
          Was a `motion.div` with `initial={false}`, which starts at the animate
          target — it never animated anything. Keeping it meant every page that
          renders the navbar carried framer-motion for a no-op wrapper.
        */}
        <div
          className={`branch-nav pointer-events-none fixed left-0 right-0 top-6 z-[100] hidden justify-center px-4 transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none md:flex ${
            navHidden ? "-translate-y-[160%] opacity-0" : "translate-y-0 opacity-100"
          }`}
        >
          <div className="pointer-events-auto flex max-w-[98vw] items-center gap-1 rounded-full border border-white/20 bg-white/95 px-1.5 py-1 shadow-lg shadow-black/5 backdrop-blur-md">
            <nav
              aria-label="Primary navigation"
              ref={desktopNav}
              onMouseLeave={() => setHovered(null)}
              className="relative flex min-w-0 items-center gap-1 overflow-x-auto no-scrollbar"
            >
              <svg aria-hidden="true" className="absolute size-0">
                <filter id="desktop-goo" x="-25%" y="-100%" width="150%" height="300%">
                  <feGaussianBlur stdDeviation="4.5" />
                  <feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 24 -11" />
                </filter>
              </svg>
              {highlighted && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ filter: "url(#desktop-goo)" }}>
                  <span className="branch-droplet" />
                  <span className="branch-pill" />
                </div>
              )}
              {navItems.map((item) => {
                const { Glyph } = item;
                const lit = item.href === highlighted;
                const isActive = isNavItemActive(item);
                return (
                  <Link
                    key={item.label}
                    to={item.href}
                    viewTransition={pathname !== item.href}
                    prefetch="viewport"
                    aria-current={isActive ? "page" : undefined}
                    onMouseEnter={() => setHovered(item.href)}
                    onFocus={event => {
                      if (event.currentTarget.matches(":focus-visible")) setFocused(item.href);
                    }}
                    onBlur={() => setFocused(null)}
                    className={`branch-tab relative inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide motion-safe:transition-colors lg:px-3 ${
                      lit ? "text-white [--calendar-cells:#00629B] [nav:not([style])_&]:bg-[#00629B]" : "text-gray-600"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`branch-glyph flex shrink-0 items-center justify-center ${lit ? "motion-safe:scale-105" : ""}`}
                    >
                      <Glyph className="size-4" />
                    </span>
                    <span className={!lit && item.label === "INFINIA" ? "infinia-nav-rainbow" : undefined}>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="mx-1 h-4 w-px shrink-0 bg-gray-300" />
            {renderAuth()}
          </div>
        </div>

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
            className="mobile-nav-sheet m-0 fixed left-[calc(0.75rem+env(safe-area-inset-left,0px))] right-[calc(0.75rem+env(safe-area-inset-right,0px))] bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] top-auto z-[102] max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto rounded-[28px] border border-black/10 bg-white/[0.96] p-0 shadow-2xl shadow-black/20 backdrop-blur-2xl backdrop:bg-[#06111d]/35 backdrop:backdrop-blur-[2px] md:hidden"
          >
            <h2 id="mobile-site-navigation-title" className="sr-only">
              Site navigation
            </h2>
            <p id="mobile-site-navigation-description" className="sr-only">
              Navigate the IEEE Sahrdaya website and account areas.
            </p>
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-black/[0.08] bg-white/90 px-4 py-3 backdrop-blur-xl">
              <Link
                to="/"
                viewTransition={pathname !== "/"}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl pr-3"
                aria-label="IEEE Sahrdaya SB — home"
              >
                {/* Mark and wordmark are separate: the diamond stays a crisp
                    24px square, the branch name is set as type. */}
                <IeeeMark className="h-6 w-6 shrink-0 text-[#00629B]" />
                <span className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-[#111315]">
                  IEEE Sahrdaya SB
                </span>
              </Link>
              <div className="flex items-center gap-3">
                <MobileMascot placement="sheet" />
                <button
                    type="button"
                    onClick={() => mobileDialogRef.current?.close()}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/[0.045] text-[#17202b] transition-colors hover:bg-black/[0.08]"
                    aria-label="Close menu"
                  >
                    <X className="h-5 w-5" />
                  </button>
              </div>
            </div>

            <div className="px-3 pb-4 pt-3">
              <p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">
                Explore
              </p>
              <nav
                className="grid gap-1"
                aria-label="Mobile primary navigation"
              >
                {navItems.map((item, index) => {
                  const isActive = isNavItemActive(item);
                  return (
                    <Link
                      key={item.label}
                      to={item.href}
                      viewTransition={pathname !== item.href}
                      prefetch="intent"
                      onClick={() => setMobileMenuOpen(false)}
                      aria-current={isActive ? "page" : undefined}
                      className={`group flex min-h-[54px] items-center gap-3 rounded-2xl px-4 transition-colors ${isActive ? "bg-[#00629B] text-white" : "text-[#1e2732] hover:bg-black/[0.045]"}`}
                    >
                      <span
                        className={`w-5 font-mono text-[9px] ${isActive ? "text-white/55" : "text-black/58"}`}
                      >
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className={`flex-1 text-sm font-bold tracking-[0.06em] ${item.label === "INFINIA" ? `infinia-nav-rainbow${  isActive ? " infinia-nav-rainbow-light" : ""}` : ""}`}>
                        {item.label}
                      </span>
                      {isActive ? (
                        <span className="text-[9px] font-bold uppercase tracking-[0.12em] text-white/70">
                          Here
                        </span>
                      ) : (
                        <ChevronRight className="h-4 w-4 text-black/25 transition-transform group-hover:translate-x-0.5" />
                      )}
                    </Link>
                  );
                })}
              </nav>

              <div className="mt-3 border-t border-black/[0.08] pt-3">
                <p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[0.18em] text-black/58">
                  Account
                </p>
                {loading ? (
                  <div className="mx-1 h-12 animate-pulse rounded-2xl bg-black/[0.04]" />
                ) : !authenticatedUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      handoffToLoginRef.current = true;
                      loginFromMobile.current = true;
                      setMobileMenuOpen(false);
                      setIsLoginModalOpen(true);
                    }}
                    className="flex min-h-[52px] w-full items-center justify-between rounded-2xl bg-[#e9f6fc] px-4 text-left text-sm font-bold text-[#00629B] transition-colors hover:bg-[#dff1fa]"
                  >
                    <span className="flex items-center gap-3">
                      <User className="h-4 w-4" />
                      Sign in
                    </span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <div className="space-y-1">
                    <div className="mb-2 rounded-2xl bg-black/[0.035] px-4 py-3">
                      <p className="truncate text-sm font-bold text-[#111315]">
                        {authenticatedUser.name}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-black/58">
                        {authenticatedUser.email}
                      </p>
                    </div>
                    <Link
                      to="/my-events"
                      prefetch="intent"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex min-h-[50px] items-center gap-3 rounded-2xl px-4 text-sm font-semibold text-[#1e2732] hover:bg-black/[0.045]"
                    >
                      <CalendarDays className="h-4 w-4 text-[#00629B]" />
                      <span className="flex-1">My Events</span>
                      <ChevronRight className="h-4 w-4 text-black/25" />
                    </Link>
                    {hasWorkspace && (
                      <Link
                        to={workspacePath}
                        prefetch="intent"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex min-h-[50px] items-center gap-3 rounded-2xl px-4 text-sm font-semibold text-[#1e2732] hover:bg-black/[0.045]"
                      >
                        <LayoutDashboard className="h-4 w-4 text-[#00629B]" />
                        <span className="flex-1">IEEE Workspace</span>
                        <ChevronRight className="h-4 w-4 text-black/25" />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        handleLogout();
                        setMobileMenuOpen(false);
                      }}
                      className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-semibold text-red-600 hover:bg-red-50 focus:bg-red-50 focus:outline-none"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
              <div className="mt-3 border-t border-black/[0.08] pt-3">
                <p className="px-3 pb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-black/60">Help & branch</p>
                <nav className="grid gap-1" aria-label="Mobile help navigation">
                  {mobileHelpItems.map((item) => {
                    const isActive = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        to={item.href}
                        viewTransition={pathname !== item.href}
                        prefetch="intent"
                        onClick={() => setMobileMenuOpen(false)}
                        aria-current={isActive ? "page" : undefined}
                        className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl px-4 text-sm font-semibold ${isActive ? "bg-[#e9f6fc] text-[#00629B]" : "text-[#1e2732] hover:bg-black/[0.045]"}`}
                      >
                        <span>{item.label}</span>
                        <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      </Link>
                    );
                  })}
                </nav>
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
