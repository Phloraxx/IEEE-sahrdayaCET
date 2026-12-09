import { Outlet, useLoaderData, useLocation, useNavigation } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppProviders } from "@/components/app-providers";
import { AdminGuard } from "@/components/admin/admin-guard";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { AdminTopbar } from "@/components/admin/admin-topbar";
import { PageTransition } from "@/components/admin/page-transition";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";
import { preferredWorkspacePath } from "@/lib/workspace-permissions";
import { requireWorkspace } from "@/server/admin/guard";


export const meta = () => [
  { name: "robots", content: "noindex, nofollow" },
];

/**
 * Server-side gate.
 *
 * The workspace gate is a client component, so an unauthenticated request for
 * `/admin` used to answer `200` with an empty document and only redirect once
 * JavaScript ran. A crawler, a no-JS client, or anything reading the status code
 * saw a successful page. Answering the redirect on the server makes the status
 * honest; the client guard still handles a session that lacks a workspace.
 */
/**
 * The gate, answered once.
 *
 * The layout already needed the caller's workspace for the sidebar and topbar.
 * Returning it here — instead of letting the shell fetch `/api/workspace/me`
 * again — is what makes an administrative page one document load plus one
 * request, rather than one document plus a client round trip.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace } = await requireWorkspace(request);
  return {
    workspace,
    homePath: preferredWorkspacePath(workspace),
  };
}

function useTheme() {
  // Admin defaults to dark. The inline script in __root.tsx already
  // toggled the `dark` class before paint on any /admin route, so SSR
  // and the first client render match. We sync React state to that
  // class here.
  const [theme, setTheme] = useState<"light" | "dark">("dark");

  useEffect(() => {
    if (typeof document === "undefined") return;
    const isDark = document.documentElement.classList.contains("dark");
    setTheme(isDark ? "dark" : "light");
  }, []);

  const toggle = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("ieee-theme", next);
      } catch {
        /* localStorage unavailable */
      }
      document.documentElement.classList.toggle("dark", next === "dark");
      return next;
    });
  }, []);

  return { theme, toggle };
}

export default function AdminLayoutRoute() {
  // The provider must be above the component that queries, not inside it.
  return (
    <AppProviders>
      <AdminLayout />
    </AppProviders>
  );
}

function AdminLayout() {
  const { user } = useAuth();
  const { workspace } = useLoaderData<typeof loader>();
  const location = useLocation();
  const navigation = useNavigation();
  const isNavigating = navigation.state !== "idle";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { theme, toggle } = useTheme();
  const openTriggerRef = useRef<HTMLElement | null>(null);

  // Escape-to-close + body scroll lock when the mobile drawer is open
  useEffect(() => {
    if (!sidebarOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSidebarOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      openTriggerRef.current?.focus();
    };
  }, [sidebarOpen]);

  const openSidebar = (e: React.MouseEvent<HTMLElement>) => {
    openTriggerRef.current = e.currentTarget;
    setSidebarOpen(true);
  };

  return (
    <AdminGuard>
      <div className="vh-admin flex w-full min-w-0 vh-h-screen-dynamic overflow-hidden bg-background text-foreground">
        {/* Skip-to-main link — keyboard only */}
        <a
          href="#primary-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg focus:outline-none"
        >
          Skip to main content
        </a>

        <AdminSidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          userRole={user?.role ?? ""}
          userEmail={user?.email ?? undefined}
          workspace={workspace}
          theme={theme}
          onThemeToggle={toggle}
        />

        <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
          <AdminTopbar
            onOpenSidebar={openSidebar}
            sidebarOpen={sidebarOpen}
            isNavigating={isNavigating}
            workspace={workspace}
          />

          <main
            id="primary-content"
            tabIndex={-1}
            className="min-w-0 flex-1 overflow-y-auto focus:outline-none"
          >
            <div
              className={cn(
                "mx-auto w-full min-w-0 max-w-[1600px] px-4 py-5 sm:px-5 sm:py-6 md:px-6 md:py-7 transition-opacity duration-300 ease-out",
                isNavigating ? "opacity-60" : "opacity-100",
              )}
            >
              <PageTransition key={location.pathname}>
                <Outlet />
              </PageTransition>
            </div>
          </main>
        </div>
      </div>
    </AdminGuard>
  );
}
