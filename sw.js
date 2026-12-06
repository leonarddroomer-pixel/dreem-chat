// Service worker: keeps the app shell and Firebase SDK on the phone so the app opens instantly, even offline.
const CACHE = "dreem-chat-v39-1";
const SDK = "https://www.gstatic.com/firebasejs/11.0.2/";
const SHELL = ["./", "index.html", "app.css", "js/ui.js", "js/store.js", "js/config.js", "manifest.json", "icon.svg", "icon-192.png", "icon-512.png",
  SDK + "firebase-app.js", SDK + "firebase-auth.js", SDK + "firebase-firestore.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
// cache:"reload" above bypasses the browser's HTTP cache, so a new version really gets the new files.
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  const mine = u.origin === location.origin, sdk = u.href.startsWith(SDK);
  if (!mine && !sdk) return; // Firestore/Auth traffic goes straight to the network
  // Cache first for speed; refresh in the background so updates arrive on the next open.
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
// Push from the dreem Chat server (FCM data message): show it unless the app is open on screen.
self.addEventListener("push", e => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = j.data || j; } catch (err) {}
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const open = cs.find(c => c.visibilityState === "visible");
    // A location request: if the app is on screen, answer straight away; otherwise ask the person to tap.
    if (d.type === "locate") {
      if (open) { open.postMessage({ locate: true }); return; }
      return self.registration.showNotification(d.title || "Location requested", { body: d.body || "Tap to share where you are", tag: "locate", renotify: true, requireInteraction: true, icon: "icon-192.png", badge: "icon-192.png", data: { locate: true } });
    }
    // Stay quiet only if the app is the window actually in use (focused); a PC window behind others still pings.
    if (cs.some(c => c.visibilityState === "visible" && c.focused)) return;
    return self.registration.showNotification(d.title || "dreem Chat", { body: d.body || "", tag: d.chatId || "dreem", renotify: true, icon: "icon-192.png", badge: "icon-192.png", data: { chat: d.chatId } });
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const data = e.notification.data || {}, chat = data.chat, locate = !!data.locate;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    if (cs.length) { cs[0].focus(); cs[0].postMessage({ chat, locate }); } else self.clients.openWindow(locate ? "./?locate=1" : "./");
  }));
});
