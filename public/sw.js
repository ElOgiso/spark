const CACHE_NAME = "spark-cache-v1";
const OFFLINE_URL = "/index.html";

// Files to cache immediately on install
const PRECACHE_ASSETS = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-maskable.svg"
];

// Install Event
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log("[Service Worker] Pre-caching app shell");
      return cache.addAll(PRECACHE_ASSETS);
    })
  );
});

// Activate Event
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            console.log("[Service Worker] Deleting old cache:", cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event
self.addEventListener("fetch", (event) => {
  // Only handle GET requests
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  // If it's a navigation request, serve the index.html app shell from cache if offline
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(() => {
        return caches.match(OFFLINE_URL);
      })
    );
    return;
  }

  // Stale-While-Revalidate strategy for static assets
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch((err) => {
        console.log("[Service Worker] Fetch failed, serving cached asset if available", err);
      });

      return cachedResponse || fetchPromise;
    })
  );
});

// Message Event (for updates)
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// Push Event (item 6): show the server-sent notification; payload is
// JSON {title, body, url} from api/runtime/push.ts.
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (err) {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "Spark";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "A Spark task finished.",
      icon: "/icons/icon.svg",
      badge: "/icons/icon.svg",
      tag: "spark-task",
      data: { url: safeClickPath(payload.url) },
    })
  );
});

// Click target must be a same-origin absolute path, never a URL the
// payload could use to send the user off-site.
function safeClickPath(raw) {
  return typeof raw === "string" && raw.length <= 512 &&
    /^\/(?!\/)[^\s\\]*$/.test(raw) && !raw.includes("://")
    ? raw
    : "/chat";
}

// Notification click: focus Spark if open, otherwise open the target.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = safeClickPath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          if ("navigate" in client) client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
