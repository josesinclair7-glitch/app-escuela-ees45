// Service Worker PWA — Gestión Escolar Integral E.E.S. N° 45 (Fase 7 Módulo 1)
const CACHE_NAME = "gei-ees45-shell-v2";
const PRECACHE_URLS = ["/manifest.json", "/escudo-ees45.jpeg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // No interceptar APIs (gestionadas con IndexedDB), streams HMR de Next.js ni payloads RSC
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_next/webpack-hmr") ||
    url.pathname.startsWith("/__nextjs") ||
    url.searchParams.has("_rsc") ||
    (req.headers.get("accept") || "").includes("text/event-stream")
  ) {
    return;
  }

  const isNavigation = req.mode === "navigate";

  // Network-first con respaldo en caché offline seguro (solo navegaciones caen a "/")
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => {
          if (hit) return hit;
          if (isNavigation) return caches.match("/login") || caches.match("/");
          return Response.error();
        }),
      ),
  );
});
