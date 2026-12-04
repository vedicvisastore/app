/* VedicVisa service worker: only for back-in-stock notifications (src/server/web-push.ts).
   Pushes carry no data; we ask the store what to show. No caching here. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let n = null;
      try {
        const r = await fetch("/api/trpc/alerts.latest", { credentials: "include" });
        n = (await r.json())?.result?.data?.json ?? null;
      } catch {}
      const title = n ? `${n.name} is back in stock` : "Back in stock at VedicVisa";
      await self.registration.showNotification(title, {
        body: n ? "Tap to see it before it sells out again." : "Something you asked about is available again.",
        icon: n?.image || "/brand/logo-round.jpg",
        badge: "/brand/logo-round.jpg",
        data: { url: n?.url || "/" },
        tag: "vv-back-in-stock",
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) if (w.url === url && "focus" in w) return w.focus();
      return self.clients.openWindow(url);
    })(),
  );
});
