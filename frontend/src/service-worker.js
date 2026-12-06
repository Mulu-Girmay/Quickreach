import { NavigationRoute, registerRoute } from "workbox-routing";
import {
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";

precacheAndRoute(self.__WB_MANIFEST);
registerRoute(
  new NavigationRoute(createHandlerBoundToURL("/index.html")),
);

self.addEventListener("message", (event) => {
  if (event.origin && event.origin !== self.location.origin) return;
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    const parsed = event.data ? event.data.json() : {};
    if (parsed && typeof parsed === "object") payload = parsed;
  } catch (error) {
    console.error("Push notification payload is invalid:", error);
  }
  const title = payload.title || "QuickReach";
  const options = {
    body: payload.body || "",
    icon: "/quickreach-icon.svg",
    badge: "/quickreach-icon.svg",
    tag: payload.tag || "quickreach-emergency",
    data: {
      url: payload.url || "/",
      ...payload.data,
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(
    event.notification?.data?.url || "/",
    self.location.origin,
  ).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url === targetUrl && "focus" in client) {
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
