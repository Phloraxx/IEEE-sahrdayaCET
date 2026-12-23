// Network-only navigation. Never save a request URL, document response, API or ticket.
const CACHE = "ieee-offline-shell-v1";
const FALLBACK = "/offline.html";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const response = await fetch(FALLBACK, {
        credentials: "omit",
        cache: "reload",
        redirect: "error",
      });
      if (
        !response.ok ||
        !(await response.clone().text()).includes("ieee-static-offline")
      )
        throw new Error("Missing offline page");
      const cache = await caches.open(CACHE);
      await cache.put(FALLBACK, response);
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("ieee-offline-shell-") && name !== CACHE)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    /^\/(api|auth|_|files|admin|healthz)(\/|$)/i.test(url.pathname) ||
    /\.[a-z0-9]+$/i.test(url.pathname)
  )
    return;
  event.respondWith(
    fetch(request).catch(async () => {
      const fallback = await (await caches.open(CACHE)).match(FALLBACK);
      return fallback || Response.error();
    }),
  );
});
