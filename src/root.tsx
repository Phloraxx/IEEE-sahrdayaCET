import { Shortcuts } from "@/features/discovery/Shortcuts";
import { useEffect } from "react";
import {
  useLocation,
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
import { BUSINESS_INFO, BRANCH_IDENTITY, COLLEGE_NAME } from "@/lib/business-info";
import { ORGANIZATION_SAME_AS } from "@/lib/social-links";
import { canonicalRedirectPath } from "@/lib/canonical-path.mjs";
import "@/features/globals.css";
import recoveryStyles from "@/features/recovery.css?url";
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
  description: BRANCH_IDENTITY,
  email: BUSINESS_INFO.email,
  location: {
    "@type": "CollegeOrUniversity",
    name: COLLEGE_NAME,
    url: "https://www.sahrdaya.ac.in",
  },
  sameAs: ORGANIZATION_SAME_AS,
  parentOrganization: {
    "@type": "Organization",
    name: "IEEE Kerala Section",
    url: "https://ieeekerala.org",
  },
  address: {
    "@type": "PostalAddress",
    streetAddress: `${COLLEGE_NAME}, P.B. No. 17`,
    addressLocality: "Kodakara, Thrissur",
    postalCode: "680684",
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
            prefers-color-scheme: light. Use a separate solid raster icon for installation. */}
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/app-180.png" />
        <link rel="manifest" href="/site.webmanifest" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema).replace(/</g, "\\u003c") }}
        />
        {/* Pinned startup script: theme and the Chrome prompt can both precede hydration. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var s=localStorage.getItem('ieee-theme');var a=location.pathname.indexOf('/admin')===0;if(!a&&s==='dark')document.documentElement.classList.add('dark');}catch(e){}})();window.addEventListener('beforeinstallprompt',window.__holdInstall=function(e){e.preventDefault();window.__pendingInstall=e},{once:true})",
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
    if (/^\/(?:my-infinia|register|admin\/infinia)(?:\.data|$|\/)/.test(new URL(request.url).pathname)) {
      response.headers.set('Cache-Control','private, no-store');
      return response;
    }

	// Only a successful, complete document is worth caching. A 3xx, a 4xx from
	// an error boundary, or a 5xx must never be pinned in a shared cache.
	if (response.status !== 200) return response;

	if (!isCacheablePublicDocument(request, SESSION_COOKIE_NAME)) {
		return response;
	}

	response.headers.set("Cache-Control", PUBLIC_DOCUMENT_CACHE_CONTROL);
	return response;
}

/**
 * One canonical spelling per public document. The rule itself lives in
 * `@/lib/canonical-path.mjs`, shared with `server.mjs` (the production
 * Express edge has no React Router until after this redirect); this
 * middleware is the dev-server twin. See that module for the contract:
 * known-segment lowercasing, trailing-slash stripping, `.data` handling,
 * and the `/_/`, `/api/`, `/files/`, `/auth/` and file-looking exemptions.
 */
async function canonicalPathMiddleware(
	{ request }: { request: Request },
	next: () => Promise<Response>,
): Promise<Response> {
	const method = request.method.toUpperCase();
	if (method !== "GET" && method !== "HEAD") return next();

	const url = new URL(request.url);
	const canonical = canonicalRedirectPath(url.pathname);
	if (canonical === null) return next();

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
      <Shortcuts />
      <Outlet />
    </AuthProvider>
  );
}

export function ErrorBoundary({ error }: { error: unknown }) {
  const location=useLocation();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const [title,copy] = ({
    401:["Sign in again", "Your session may have ended. Open My Events to sign in again."],
    403:["Access unavailable", "Use an account with access, or contact the branch for help."],
    404:["Page not found", "This page may have moved or is no longer published."],
    410:["This page has retired", "Browse current events or contact us for help finding an older programme."],
    429:["Take a short break", "There have been too many requests. Wait a minute before trying again."]
  } as Record<number,string[]>)[status] ?? ["Content temporarily unavailable", "Please try again in a moment. If you already paid, check My Events before making another payment."];
  const discovery = status===404 || status===410;
  return <main data-page-content tabIndex={-1} className="branch-error">
    <title>{title} | IEEE Sahrdaya</title>
    <link rel="stylesheet" href={recoveryStyles} precedence="recovery" />
    <header>
      <Link to="/" aria-label="IEEE Sahrdaya home"><img src="/Ieee.svg" width="127" height="38" alt="IEEE Sahrdaya" /></Link>
      <Link to="/contact">Contact the branch <span aria-hidden="true">↗</span></Link>
    </header>
    <div className="relay-message">
      <p className="font-pixel relay-code">{status}</p>
      <h1>{title}</h1>
      <p className="relay-detail">{copy}</p>
      <nav aria-label="Page recovery">
        {status>=500 ? <Link reloadDocument to={location}>Try again</Link> : <Link to="/"><span aria-hidden="true">←</span> Go home</Link>}
        <Link to={discovery?"/events":"/my-events"}>{discovery?"Browse events":"My Events"} <span aria-hidden="true">↗</span></Link>
      </nav>
    </div>
    <div className="relay-sky" aria-hidden="true"><i /><i /><i /></div>
  </main>;
}
