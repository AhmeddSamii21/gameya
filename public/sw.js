// Service worker for Gameya (جمعية).
// Cache-first for same-origin static assets, network-first for navigations
// with fallback to the cached index page. Firebase requests are never cached.

const CACHE_NAME = "gameya-v22";

const SCOPE_URL = new URL("./", self.location.href);
const INDEX_URL = new URL("index.html", SCOPE_URL).href;

const STATIC_EXTENSIONS = [
  ".js",
  ".css",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".webp",
  ".ico",
  ".webmanifest",
];

const NEVER_CACHE = ["googleapis.com", "firebaseapp.com", "firestore"];

function isNeverCache(url) {
  const href = url.href.toLowerCase();
  return NEVER_CACHE.some((part) => href.includes(part));
}

function isStaticAsset(request, url) {
  if (url.origin !== self.location.origin) return false;
  if (
    ["script", "style", "font", "image", "worker", "manifest"].includes(
      request.destination,
    )
  ) {
    return true;
  }
  const pathname = url.pathname.toLowerCase();
  return STATIC_EXTENSIONS.some((ext) => pathname.endsWith(ext));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      self.skipWaiting(),
      (async () => {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.add(INDEX_URL);
        } catch {
          // Index page could not be precached; onlines navigations will
          // still populate the cache on their first successful load.
        }
      })(),
    ]),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (isNeverCache(url)) return;

  // Navigations: network-first, falling back to the cached index page.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(INDEX_URL, response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(CACHE_NAME);
          const cached =
            (await cache.match(INDEX_URL)) || (await cache.match(request));
          if (cached) return cached;
          throw new Error("Offline and no cached index page available");
        }
      })(),
    );
    return;
  }

  // Static assets: cache-first, filling the cache from the network.
  if (isStaticAsset(request, url)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      })(),
    );
  }
});
