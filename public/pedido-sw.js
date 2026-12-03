self.addEventListener("push", (event) => {
  let notice;
  try {
    notice = event.data?.json();
  } catch {
    return;
  }
  if (notice?.kind !== "order-ready" || !validOrderId(notice.orderId)) return;

  const { orderId, title, body } = notice;
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body,
      tag: `order-ready-${orderId}`,
      renotify: true,
      requireInteraction: true,
      silent: false,
      vibrate: [350, 140, 350, 140, 500],
      icon: "/tienda-icon-192.png",
      data: { orderId },
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).pathname === `/pedido/${orderId}`) {
          client.postMessage({ kind: "order-ready", orderId });
        }
      }
    }),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const orderId = event.notification.data?.orderId;
  if (!validOrderId(orderId)) return;
  event.waitUntil((async () => {
    const target = new URL(`/pedido/${orderId}`, self.location.origin);
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => {
      const url = new URL(client.url);
      return url.origin === target.origin && url.pathname === target.pathname;
    });
    if (existing) await existing.focus();
    else await self.clients.openWindow(target.href);
  })());
});

function validOrderId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
