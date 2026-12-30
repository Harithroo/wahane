const CACHE_NAME = "wahane-cache-v6";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./guide-data.js",
  "./app.js",
  "./features.js",
  "./manifest.json",
  "./public/icons.woff2",
  "./public/icon-192.svg",
  "./public/icon-512.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
});

const NETWORK_FIRST = ["document", "script", "style"];

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const cachePut = (response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
    }
    return response;
  };

  if (NETWORK_FIRST.includes(event.request.destination)) {
    event.respondWith(
      fetch(event.request).then(cachePut).catch(() =>
        caches.match(event.request, { ignoreSearch: true }).then((cached) => cached || (event.request.destination === "document" ? caches.match("./index.html") : Response.error()))
      )
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then(cachePut).catch(() => Response.error());
    })
  );
});
