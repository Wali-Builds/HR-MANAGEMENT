const CACHE_NAME = "hr-self-service-shell-v1";
const APP_SHELL = [
  "/index.html",
  "/manifest.webmanifest",
  "/apple-touch-icon.png",
  "/pwa-icon-192.png",
  "/pwa-icon-512.png",
  "/favicon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);

    const index = await cache.match("/index.html");
    const html = await index?.text();
    if (html) {
      const assetPaths = [...html.matchAll(/(?:src|href)="([^"]+\.m?js|[^"]+\.css)"/g)]
        .map((match) => match[1])
        .filter((path) => path.startsWith("/assets/"));
      await cache.addAll(assetPaths);
    }
  })());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => Promise.all(
      cacheNames
        .filter((cacheName) => cacheName.startsWith("hr-self-service-") && cacheName !== CACHE_NAME)
        .map((cacheName) => caches.delete(cacheName)),
    )),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const requestUrl = new URL(request.url);

  if (
    request.method !== "GET" ||
    requestUrl.origin !== self.location.origin ||
    requestUrl.pathname === "/api" ||
    requestUrl.pathname.startsWith("/api/")
  ) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (
        await caches.match("/index.html") ?? Response.error()
      )),
    );
    return;
  }

  if (
    requestUrl.pathname.startsWith("/assets/") ||
    ["/favicon.svg", "/apple-touch-icon.png", "/pwa-icon-192.png", "/pwa-icon-512.png"].includes(requestUrl.pathname)
  ) {
    event.respondWith((async () => {
      const cachedResponse = await caches.match(request);
      if (cachedResponse) {
        void fetch(request)
          .then((response) => {
            if (!response.ok) return;
            return caches.open(CACHE_NAME).then((cache) => cache.put(request, response));
          })
          .catch(() => undefined);
        return cachedResponse;
      }

      return fetch(request).then((response) => {
        if (response.ok) {
          const responseCopy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, responseCopy));
        }
        return response;
      });
    })());
  }
});
