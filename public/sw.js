/*
 * Fern's service worker. Deliberately small:
 * - Pages always come from the network. Only when there is no network does it show a cached offline page, so an
 *   installed Fern opens to a message instead of the browser's error. No app page, data or account detail is ever
 *   cached here, so nothing stale or private outlives a sign-out.
 * - It shows reminder notifications for the page (Android allows notifications only through a service worker),
 *   and a tap on one brings Fern forward, or opens it.
 * Reminders still fire only while Fern is open: waking a closed app needs server push, which Fern does not send yet.
 */
const CACHE = "fern-offline-v1";
// The signed-in app's pages: only these run the code that records a "Going to bed" tap.
const APP_PAGES = ["/today", "/virtual-home", "/pages", "/briefings", "/vault", "/passwords", "/tasks", "/projects", "/calendar", "/flow", "/habits", "/sleep", "/money", "/settings"];
const isAppPage = (url) => { const path = new URL(url).pathname; return APP_PAGES.some((p) => path === p || path.startsWith(p + "/")); };
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.mode !== "navigate") return; // everything else goes straight to the network
  event.respondWith(fetch(request).catch(async () => (await caches.match(OFFLINE_URL)) ?? Response.error()));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const bed = event.action === "bed"; // "Going to bed" on the wind-down nudge
  const url = (event.notification.data && event.notification.data.url) || "/today";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      const app = windows.find((w) => new URL(w.url).origin === self.location.origin && isAppPage(w.url));
      if (bed && app) {
        app.postMessage({ type: "fern:bed" }); // the open app page records the tap
        return app.focus();
      }
      if (bed) return self.clients.openWindow("/sleep?bed=1"); // the Sleep page records it as it loads
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
