import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  BadgeCheck,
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

function ExecutiveBadge({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M12 1.5 22 5v6c0 5.4-4.9 9.6-10 11.5C6.9 20.6 2 16.4 2 11V5L12 1.5Zm0 4-1.8 3.6-4 .6 2.9 2.8-.7 4 3.6-1.9 3.6 1.9-.7-4 2.9-2.8-4-.6L12 5.5Z" />
    </svg>
  );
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
  { label: "EXECOM", Glyph: ExecutiveBadge, href: "/full-execom" },
];

const mobilePrimaryItems = navItems.filter(item => item.href !== "/full-execom");

const mobileHelpItems = [
  { label: "Contact & support", short: "Contact", href: "/contact", Glyph: MessageCircle },
  { label: "Verify a certificate", short: "Verify", href: "/verify", Glyph: BadgeCheck },
  { label: "Programme fees", short: "Fees", href: "/pricing", Glyph: ReceiptText },
  { label: "About the branch", short: "About", href: "/about", Glyph: Building2 },
] as const;

const mobileCellClass =
  "branch-tab mobile-dock-cell isolate relative flex min-w-0 flex-1 select-none touch-manipulation flex-col items-center justify-center gap-1 rounded-[18px] px-0.5 py-1.5 text-[9px] font-bold uppercase leading-none tracking-[0.03em] motion-safe:transition-colors min-[380px]:text-[10px] min-[380px]:tracking-[0.06em] [-webkit-tap-highlight-color:transparent] focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00629B]";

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

  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const highlighted = hovered ?? focused ?? navItems.find(isNavItemActive)?.href;

  const isMoreActive =
    pathname === "/full-execom" ||
    pathname === "/flagships" || pathname.startsWith("/flagships/") ||
    pathname.startsWith("/my-events") ||
    mobileHelpItems.some((item) => pathname === item.href) ||
    (pathname === "/" && hash === "#execom");

  const activeTab = isMoreActive ? mobilePrimaryItems.length : mobilePrimaryItems.findIndex(isNavItemActive);
  const splitProps = (index: number) => ({
    "data-split": activeTab === index || undefined,
    "data-before": activeTab === index + 1 || undefined,
    "data-after": activeTab >= 0 && activeTab === index - 1 || undefined,
  });
  const renderMobileTab = ({ label, href, Glyph }: (typeof mobilePrimaryItems)[number], index: number) => {
    const isActive = activeTab === index;
    return (
      <Link
        key={label}
        {...splitProps(index)}
        aria-label={label[0] + label.slice(1).toLowerCase()}
        to={href}
        viewTransition={pathname !== href}
        prefetch="viewport"
        onClick={() => returnToTop(isActive)}
        aria-current={isActive ? "page" : undefined}
        className={`${mobileCellClass} ${isActive ? "text-white [--calendar-cells:#00629B]" : "text-gray-600"}`}
      >
        <span aria-hidden="true" className="branch-glyph flex h-7 items-center justify-center">
          <Glyph className="h-5 w-5" />
        </span>
        <NavLabel label={label} />
      </Link>
    );
  };

  return (
    <>
        <nav
          aria-label="Mobile site navigation"
          className={`branch-nav fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-[101] transition-opacity md:hidden ${mobileMenuOpen ? "pointer-events-none opacity-0" : "opacity-100"}`}
        >
          <div className="mx-auto max-w-md drop-shadow-[0_4px_12px_rgba(0,26,48,0.18)]">
            <div className="flex items-stretch">
              {mobilePrimaryItems.map(renderMobileTab)}
              <button
                  {...splitProps(mobilePrimaryItems.length)}
                  type="button"
                  ref={mobileMoreRef}
                  data-mobile-more-trigger
                  aria-label="Open more navigation"
                  aria-haspopup="dialog"
                  onClick={() => { setShowUserMenu(false); setMobileMenuOpen(true); }}
                  aria-current={isMoreActive ? "page" : undefined}
                  aria-controls="mobile-site-navigation"
                  aria-expanded={mobileMenuOpen}
                  className={`${mobileCellClass} ${isMoreActive ? "text-white [--calendar-cells:#00629B]" : "text-gray-600"}`}
                >
                  <span aria-hidden="true" className="branch-glyph flex h-7 items-center justify-center">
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
          <div className="pointer-events-auto flex max-w-full items-center drop-shadow-[0_3px_8px_rgba(0,26,48,0.13)]">
            <nav
              aria-label="Primary navigation"
              onMouseLeave={() => setHovered(null)}
              className="flex min-w-0 items-center overflow-x-auto no-scrollbar"
            >
              {navItems.map((item, index) => {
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
                    data-split={lit || undefined}
                    data-before={(highlighted && navItems[index + 1]?.href === highlighted) || undefined}
                    data-after={(highlighted && navItems[index - 1]?.href === highlighted) || undefined}
                    className={`branch-tab relative isolate inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap px-4 py-1 text-[11px] font-bold tracking-wide motion-safe:transition-colors ${
                      lit ? "text-white [--calendar-cells:#00629B]" : "text-gray-600"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`branch-glyph flex shrink-0 items-center justify-center ${lit ? "motion-safe:scale-105" : ""}`}
                    >
                      <Glyph className="size-4" />
                    </span>
                    <NavLabel label={item.label} />
                  </Link>
                );
              })}
            </nav>
            <div className="branch-account flex min-h-10 shrink-0 items-center rounded-r-xl bg-white pr-1 empty:hidden">
              {renderAuth()}
            </div>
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
            className="mobile-nav-sheet fixed inset-x-0 top-auto bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] mx-auto my-0 w-[calc(100%-1.5rem)] max-w-md max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto rounded-[28px] border-0 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/25 md:hidden"
          >
            <h2 id="mobile-site-navigation-title" className="sr-only">Site navigation</h2>
            <p id="mobile-site-navigation-description" className="sr-only">Branch links and account actions</p>
            <div className="p-2">
              <Link
                to="/full-execom"
                aria-current={pathname === "/full-execom" ? "page" : undefined}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-12 items-center gap-3 rounded-full px-4 text-base font-bold hover:bg-slate-100 aria-[current=page]:bg-slate-100"
              >
                <ExecutiveBadge className="size-5 text-[#00629B]" />
                Execom
                <ChevronRight className="ml-auto size-4 text-slate-500" />
              </Link>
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
                          handleLogout();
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
