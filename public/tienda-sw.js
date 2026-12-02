self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.mode !== "navigate" || url.origin !== self.location.origin || !url.pathname.startsWith("/tienda/")) return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tienda sin conexión</title><main><h1>Estás sin conexión</h1><p>Conéctate a internet y recarga para volver al chat y a tus pedidos.</p></main></html>',
    { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 503 }
  )));
});
