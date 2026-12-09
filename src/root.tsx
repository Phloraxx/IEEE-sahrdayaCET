import { useEffect } from "react";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import { AuthProvider } from "@/lib/auth-context";
import { allow, clientKey, ruleFor } from "@/server/http/rate-limit";
import {
	isCacheablePublicDocument,
	PUBLIC_DOCUMENT_CACHE_CONTROL,
} from "@/server/http/cache";
import { APP_URL } from "@/lib/constants";
import { securityHeaders } from "@/lib/security-headers";
import { isMutationOriginAllowed } from "@/server/http/origin";
import { ORGANIZATION_SAME_AS } from "@/lib/social-links";
import "@/features/globals.css";
// Latin subsets only. The default entry points ship cyrillic, greek,
// vietnamese and latin-ext faces plus a `.woff` fallback for every one of them —
// 434 KB of font files for a site whose copy is English. The browser only ever
// downloaded the latin `.woff2`, so this is a build-size fix rather than a
// transfer fix, but it also stops four dead `@font-face` rules being parsed.
//
// Geist has no per-subset entry point; its `index.css` is already woff2-only and
// `unicode-range` keeps the browser on the latin file.
import "@fontsource-variable/geist";
import "@fontsource/press-start-2p/latin-400.css";
import "@fontsource/caveat/latin-400.css";

/**
 * Mirrors the default in `@/lib/env.server`.
 *
 * `root.tsx` is a shared module, so it must not import `env.server` — that would
 * pull server-only code into the client bundle. The middleware below never runs
 * in the browser, so reading `process.env` here is safe; the same pattern is
 * already used by `headers()` at the bottom of this file.
 */
const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "__Host-ieee_session";

const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": `${APP_URL}/#organization`,
  name: "IEEE Sahrdaya Student Branch",
  alternateName: "IEEE Sahrdaya SB",
  url: APP_URL,
  logo: {
    "@type": "ImageObject",
    url: `${APP_URL}/ieee-logo-square.png`,
    contentUrl: `${APP_URL}/ieee-logo-square.png`,
    width: 512,
    height: 512,
  },
  description:
    "Official IEEE Student Branch at Sahrdaya College of Engineering & Technology, Thrissur, Kerala, India.",
  sameAs: ORGANIZATION_SAME_AS,
  parentOrganization: {
    "@type": "Organization",
    name: "IEEE Kerala Section",
    url: "https://ieeekerala.org",
  },
  address: {
    "@type": "PostalAddress",
    addressLocality: "Thrissur",
    addressRegion: "Kerala",
    addressCountry: "IN",
  },
};

const websiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${APP_URL}/#website`,
  name: "IEEE Sahrdaya Student Branch",
  alternateName: "IEEE Sahrdaya SB",
  url: APP_URL,
  inLanguage: "en-IN",
  publisher: { "@id": `${APP_URL}/#organization` },
};

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#00629B" />
        <Meta />
        <Links />
        {/* Exactly how the pre-rewrite site shipped the icon: one transparent
            SVG that paints the mark white and inverts itself to black under
            prefers-color-scheme: light. No .ico, no raster apple icon. */}
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/favicon.svg" />
        <link rel="manifest" href="/site.webmanifest" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema).replace(/</g, "\\u003c") }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var s=localStorage.getItem('ieee-theme');var a=location.pathname.indexOf('/admin')===0;if(s==='dark'||(s!=='light'&&a))document.documentElement.classList.add('dark');}catch(e){}})()",
          }}
        />
      </head>
      <body className="font-sans antialiased">
        <a
          href="#main-content"
          onClick={(event) => {
            const target = document.querySelector<HTMLElement>('[data-page-content]') || document.querySelector<HTMLElement>('main h1') || document.querySelector<HTMLElement>('main');
            if (target) { event.preventDefault(); target.tabIndex = -1; target.focus(); target.scrollIntoView({ block: 'start' }); }
          }}
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[150] focus:bg-white focus:text-ieee-blue focus:px-4 focus:py-2 focus:rounded focus:shadow-lg"
        >
          Skip to content
        </a>
        <div id="main-content" tabIndex={-1}>{children}</div>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

/**
 * `nosniff` on every response, including JSON and short-circuited errors.
 *
 * Document responses get it from `securityHeaders()`, but resource routes answer
 * through their own helpers and a 403/429 is built before a route runs at all.
 */
async function nosniffMiddleware(
	{ request: _request }: { request: Request },
	next: () => Promise<Response>,
): Promise<Response> {
	const response = await next();
	if (!response.headers.has("X-Content-Type-Options")) {
		response.headers.set("X-Content-Type-Options", "nosniff");
	}
	return response;
}

/**
 * Cross-site mutation guard.
 *
 * Runs before the rate limiter so a forged request is rejected without spending
 * a bucket. The policy lives in `@/server/http/origin`; this is the wiring.
 */
async function originGuardMiddleware(
	{ request }: { request: Request },
	next: () => Promise<Response>,
): Promise<Response> {
	// Provider webhooks authenticate with an HMAC over the raw body, not with a
	// cookie, and some providers send an Origin header. The signature is the
	// control there; rejecting the request first would turn a valid delivery into
	// a 403.
	if (new URL(request.url).pathname.startsWith("/api/webhooks/")) return next();

	const allowed = isMutationOriginAllowed(request, {
		allowedOrigins: process.env.ALLOWED_ORIGINS,
		siteUrl: process.env.SITE_URL,
		appUrl: process.env.APP_URL,
		requestOrigin: new URL(request.url).origin,
	});

	if (allowed) return next();

	const { pathname } = new URL(request.url);
	const json = pathname.startsWith("/api/");
	return new Response(
		json ? JSON.stringify({ error: "Cross-origin request rejected" }) : "Cross-origin request rejected",
		{
			status: 403,
			headers: {
				"Content-Type": json ? "application/json" : "text/plain; charset=utf-8",
				"Cache-Control": "no-store",
			},
		},
	);
}

/**
 * Rate limiting at the single place every request passes through.
 *
 * `react-router.config.ts` enables `v8_middleware`, so this runs before any
 * loader or action. The rule is chosen by path and method: `/auth/*` is tight,
 * the payment webhook is generous, and any non-GET `/api/*` request is bounded.
 */
async function rateLimitMiddleware(
	{ request }: { request: Request },
	next: () => Promise<Response>,
): Promise<Response> {
	const rule = ruleFor(request);
	if (rule && !allow(`${rule.bucket ?? rule.limit}:${clientKey(request)}`, rule)) {
		return new Response(JSON.stringify({ error: "Too many requests" }), {
			status: 429,
			headers: { "Content-Type": "application/json", "Retry-After": "60", "Cache-Control": "no-store" },
		});
	}
	return next();
}

/**
 * Shared-cache directives for anonymous public documents.
 *
 * Runs on the way back out, so it only ever annotates a response React Router
 * already produced. The decision itself lives in `@/server/http/cache` — this
 * function is the wiring, not the policy.
 */
async function publicCacheMiddleware(
	{ request }: { request: Request },
	next: () => Promise<Response>,
): Promise<Response> {
	const response = await next();

	// Only a successful, complete document is worth caching. A 3xx, a 4xx from
	// an error boundary, or a 5xx must never be pinned in a shared cache.
	if (response.status !== 200) return response;

	if (!isCacheablePublicDocument(request, SESSION_COOKIE_NAME)) {
		return response;
	}

	response.headers.set("Cache-Control", PUBLIC_DOCUMENT_CACHE_CONTROL);
	return response;
}


/** Static first segments whose canonical spelling is lowercase. */
const CANONICAL_FIRST_SEGMENTS = new Set([
	"events", "societies", "infinia", "flagships", "about", "contact", "pricing",
	"full-execom", "my-events", "verify", "admin", "register", "payment", "ticket",
	"terms-and-conditions", "privacy-policy", "refund-and-cancellation-policy",
	"shipping-and-delivery-policy",
]);

/**
 * One canonical spelling per public document.
 *
 * React Router matches static segments case-insensitively, so `/EVENTS` and
 * `/About` used to answer 200 with the same document, `/Events` redirected to
 * the wrong-case trailing-slash URL, and every trailing-slash variant
 * duplicated its page. Canonicalise before routing: strip trailing slashes
 * and lowercase known static segments, preserving the query string and the
 * `.data` suffix data requests carry. Dynamic segments (slugs, tokens, ids)
 * are case-sensitive data and are never touched here; slug casing is handled
 * by the slug loaders, which can check the database.
 */
async function canonicalPathMiddleware(
	{ request }: { request: Request },
	next: () => Promise<Response>,
): Promise<Response> {
	const method = request.method.toUpperCase();
	if (method !== "GET" && method !== "HEAD") return next();

	const url = new URL(request.url);
	const { pathname } = url;
	// The production probe canaries /_/ (the OAuth popup page) at 200 with its
	// trailing slash; exempt that exact path from slash canonicalisation.
	if (pathname === "/_/") return next();
	if (
		pathname.startsWith("/api/") ||
		pathname.startsWith("/files/") ||
		pathname.startsWith("/auth/")
	) {
		return next();
	}

	const isData = pathname.endsWith(".data");
	const basePath = isData ? pathname.slice(0, -".data".length) : pathname;
	// File-looking paths are assets, not documents: /Events/<photo>.jpg is a
	// static public file whose directory really is capitalised on disk, and
	// lowercasing it would redirect to a route that does not serve it.
	const lastSegment = basePath.split("/").filter(Boolean).at(-1) ?? "";
	if (lastSegment.includes(".")) return next();
	const segments = basePath.split("/").filter(Boolean);

	const first = segments[0]?.toLowerCase();
	if (first && CANONICAL_FIRST_SEGMENTS.has(first)) segments[0] = first;
	if (segments[0] === "societies" && segments[1]?.toLowerCase() === "wie") segments[1] = "wie";
	if (segments[0] === "flagships" && segments[1]) segments[1] = segments[1].toLowerCase();

	const canonical = `/${segments.join("/")}${isData ? ".data" : ""}`;
	if (canonical === pathname) return next();

	return new Response(null, {
		status: 301,
		headers: {
			Location: `${canonical}${url.search}`,
			"Cache-Control": "public, max-age=86400, immutable",
		},
	});
}

export const middleware = [canonicalPathMiddleware, nosniffMiddleware, originGuardMiddleware, rateLimitMiddleware, publicCacheMiddleware];

export function headers() {
  // The Content-Security-Policy is set in `entry.server.tsx`, not here: it needs
  // the per-request script nonce, which only exists once the document is being
  // rendered. See `src/lib/csp.ts` for the policy and why it needs a nonce.
  return securityHeaders();
}

export default function App() {
  // A hydration signal for browser tests. The suite needs to know when React
  // owns an SSR-rendered controlled input before typing into it; `fill()` on a
  // page whose bundle has not run sets the DOM value with no listener, and the
  // interaction silently disappears. The attribute is inert in production and
  // is set only from the client, so SSR output never carries it.
  useEffect(() => {
    document.documentElement.dataset.hydrated = "true";
  }, []);

  // No `MotionConfig` here on purpose. It pulled framer-motion into the root
  // chunk, so every route — including `/about` and the legal pages, which
  // animate nothing — downloaded ~40 KB gzipped of animation runtime.
  //
  // Reduced motion is still honoured everywhere: `globals.css` zeroes CSS
  // animations and transitions under `prefers-reduced-motion`, and the
  // components that actually animate call `useReducedMotion()` themselves.
  // The root carries only what every document needs: the session. Query
  // caching, the toast host and the animation runtime belong to the routes that
  // use them (see `components/app-providers.tsx`), because a public content
  // page that ships them pays for features it never runs.
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}

export function ErrorBoundary({ error }: { error: unknown }) {
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const is404 = status === 404;
  const forbidden = status === 403;
  return (
    <main data-page-content tabIndex={-1} className="flex min-h-screen items-center justify-center bg-white px-5 text-center">
      <div className="max-w-md">
        <p className="mb-4 font-pixel text-5xl text-ieee-blue">{is404 ? '404' : forbidden ? '403' : '!'}</p>
        <h1 className="mb-3 text-2xl font-bold text-gray-900">{is404 ? 'Page not found' : forbidden ? 'Access unavailable' : 'Content temporarily unavailable'}</h1>
        <p className="mb-6 text-sm leading-6 text-gray-600">{is404 ? 'This page may have moved or is no longer published.' : forbidden ? 'Sign in with an account that has access, or contact the branch for help.' : 'We could not load this page. Please try again in a moment.'}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {!is404 && !forbidden && <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-full bg-ieee-blue px-6 text-sm font-semibold text-white">Try again</button>}
          <Link to="/" className="inline-flex min-h-11 items-center rounded-full border border-gray-300 px-6 text-sm font-semibold text-gray-700">Go home</Link>
          <Link to="/contact" className="inline-flex min-h-11 items-center px-3 text-sm font-semibold text-ieee-blue">Contact the branch</Link>
        </div>
      </div>
    </main>
  );
}
