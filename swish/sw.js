// sw.js — app-shell cache. Numbers-only privacy; never caches video.
// NETWORK-FIRST for the same-origin shell so a deploy always reaches the
// installed PWA (cache is only the offline fallback) — the Gata stale-SW lesson.
const CACHE = "swish-v12";
// The body-reading model lives on two outside hosts and is pinned by version. Keep
// one copy, so a gym with no signal can still read a shot after the first time.
const BRAIN = "swish-brain-1";
const isBrain = (u) => (u.hostname === "cdn.jsdelivr.net" && u.pathname.includes("/@mediapipe/"))
  || (u.hostname === "storage.googleapis.com" && u.pathname.startsWith("/mediapipe-models/"));
const SHELL = [
  "./",
  "./index.html",
  "./css/app.css?v=12",
  "./js/app.js?v=12",
  "./js/pose.js?v=12",
  "./js/analyze.js?v=12",
  "./js/store.js?v=12",
  "./js/drills.js?v=12",
  "./js/ai.js?v=12",
  "./js/coaches.js?v=12",
  "./js/billing.js?v=12",
  "./manifest.webmanifest",
  "./icons/icon.svg?v=7",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== BRAIN).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (isBrain(url)) {
    e.respondWith(caches.open(BRAIN).then(async c => {
      const hit = await c.match(req.url);
      if (hit && !(hit.type === "opaque" && req.mode === "cors")) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === "opaque") c.put(req.url, res.clone()).catch(() => {});
      return res;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;

  // network-first: fresh code wins, cache is the offline fallback.
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then(c => c || caches.match("./index.html")))
  );
});
