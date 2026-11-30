// Service worker: lets the app open with no connection.
// App files are network-first: online you always get the latest version
// (so updates show straight away), offline you get the last copy saved here.
// The pinned supabase-js library never changes, so it's cache-first.
// Requests to the Supabase database are left alone (store.js keeps its own
// offline copy of your data).
const CACHE = "organiser-v1";
const SHELL = ["./", "index.html", "store.js", "config.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png"];
const LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.min.js";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...SHELL, LIB])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (req.url === LIB) {
    e.respondWith(caches.match(LIB).then((hit) => hit || fetch(req)));
    return;
  }
  if (new URL(req.url).origin !== location.origin) return; // Supabase API etc.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // no-cache: check with the server (cheap if unchanged) instead of
      // trusting the browser's 10-minute copy, so new versions appear at once.
      const res = await fetch(req, { cache: "no-cache" });
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      return (await cache.match(req, { ignoreSearch: true }))
        || (req.mode === "navigate" ? cache.match("index.html") : Response.error());
    }
  })());
});
