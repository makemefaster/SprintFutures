const CACHE_NAME = "sprintfutures-v12";
const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./staff.html",
  "./admin.html",
  "./sprint.html",
  "./keirin.html",
  "./live.html",
  "./firebase-config.js",
  "./js/utils.js",
  "./js/ladder-engine.js",
  "./js/ladder-ui.js",
  "https://cdn.tailwindcss.com",
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap",
  "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js",
  "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : null)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  // Never intercept live Realtime Database traffic
  if (url.includes("firebaseio.com") || url.includes("googleapis.com/identitytoolkit")) return;

  // Network-first for same-origin app files so updates deploy immediately
  if (url.startsWith(self.location.origin)) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Cache-first for external CDNs (Tailwind, Fonts, Firebase SDK)
  event.respondWith(
    caches.match(event.request).then((response) => response || fetch(event.request))
  );
});
