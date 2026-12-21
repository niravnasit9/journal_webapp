self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Network-first pass-through so live trading data & auth stay fresh
});

// Handle server-sent Web Push payloads (for when app is closed)
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "ProfitPulse", body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "ProfitPulse Alert";
  const options = {
    body: payload.body || payload.message || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: payload.tag || "profitpulse-alert",
    data: { url: payload.url || payload.href || "/dashboard/notifications" },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// Open the target page when user taps an outside-app notification
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/dashboard/notifications";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          if ("navigate" in client) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
