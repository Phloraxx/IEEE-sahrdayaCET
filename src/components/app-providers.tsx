/**
 * Providers only the interactive application surfaces need.
 *
 * Query caching and the toast surface used to live in `root.tsx`, which meant
 * every public content page — including the legal pages, which query nothing
 * and toast nothing — shipped `@tanstack/react-query` and `sonner` in its
 * first chunk. Public pages now get the auth context only; a route that
 * genuinely needs these mounts them around its own tree.
 */
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";

export function AppProviders({
  children,
  toaster = true,
}: {
  children: React.ReactNode;
  /** False for a route that queries but never raises a toast. */
  toaster?: boolean;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {toaster ? <Toaster /> : null}
    </QueryClientProvider>
  );
}
