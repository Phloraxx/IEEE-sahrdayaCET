import { useEffect } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "@/lib/auth-context";

/**
 * Client-side session check.
 *
 * The server has already decided whether this request may see an administrative
 * page — `/admin/*` answers 302 or 403 before anything renders. This guard only
 * handles the one thing the server cannot: a session that ends while the tab is
 * open (another tab signed out, or the session expired). It used to re-fetch the
 * whole workspace from the browser, which duplicated the layout loader's query
 * and produced a second request on every administrative page.
 */
export function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user, status } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (status === "unauthenticated" || (status === "authenticated" && !user)) {
      navigate("/", { replace: true });
    }
  }, [status, user, navigate]);

  if (status === "loading") {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) return null;
  return <>{children}</>;
}
