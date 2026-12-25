/* HKPopLive service worker: network-first, cache fallback. No tracking. */
const CACHE = "hkpoplive-v4";
const CORE = ["./", "index.html", "assets/style.css", "assets/engine.js",
  "assets/i18n.js", "assets/app.js", "assets/icon.svg",
  "data/population.json", "data/border.json", "data/districts.json", "data/extra.json"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
