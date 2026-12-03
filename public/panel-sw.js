self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    // Un aviso sin datos válidos abre el panel.
  }
  const attention = /^(advisor-|table-chat-|chat-call-|order-|receipt-)/.test(data?.tag || "");
  event.waitUntil(self.registration.showNotification(data?.title || "Aviso de WhatSaaS", {
    body: data?.body || "Abre el panel para revisar tus pedidos.",
    tag: data?.tag,
    ...(attention && { renotify: true, vibrate: [90, 70, 90] }),
    icon: "/tienda-icon-192.png",
    data: { url: data?.url || "/dashboard" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);
    if (target.origin !== self.location.origin || !/^\/dashboard(?:\/|$)/.test(target.pathname)) return;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => client.url === target.href);
    if (existing) await existing.focus();
    else await self.clients.openWindow(target.href);
  })());
});
