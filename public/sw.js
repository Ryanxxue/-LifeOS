/* LifeOS service worker: offline shell + runtime cache. Bump VERSION on release. */
const VERSION = "v1";
const SHELL_CACHE = `lifeos-shell-${VERSION}`;
const RUNTIME_CACHE = `lifeos-runtime-${VERSION}`;
const OFFLINE_URL = "/offline.html";

const PRECACHE = [
  OFFLINE_URL,
  "/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        PRECACHE.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => {}),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

function isCacheable(response) {
  if (!response || !response.ok || response.type === "opaque") return false;
  const cc = response.headers.get("cache-control") || "";
  return !/no-store|private/i.test(cc);
}

async function put(cacheName, request, response) {
  if (!isCacheable(response)) return response;
  const cache = await caches.open(cacheName);
  await cache.put(request, response.clone()).catch(() => {});
  return response;
}

async function networkFirstPage(request) {
  try {
    const response = await fetch(request);
    return await put(RUNTIME_CACHE, request, response);
  } catch {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const shell = await caches.match(OFFLINE_URL);
    if (shell) return shell;
    return new Response("离线，且没有可用缓存。", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  return put(RUNTIME_CACHE, request, response);
}

async function networkFirstAsset(request) {
  try {
    const response = await fetch(request);
    return await put(RUNTIME_CACHE, request, response);
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw new Error("offline");
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/^\/(api|auth)\//.test(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
    return;
  }

  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    /\.(?:js|css|woff2?|png|jpe?g|svg|webp|avif|ico)$/.test(url.pathname);

  if (isStatic) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirstAsset(request));
});
