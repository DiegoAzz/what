"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, MessageSquare, Minus, Plus, ShoppingBag } from "lucide-react";
import { formatMoney } from "@/lib/currency";
import { getMenuCategory, menuCategories, menuCategoryKey } from "@/lib/menu-categories";
import type { OrderReviewSummary } from "@/lib/order-review";
import OrderReviewDialog from "@/components/OrderReviewDialog";
import TableChat from "@/components/TableChat";

type Menu = {
  tableName: string;
  businessName: string;
  currency: string;
  products: { id: string; name: string; price: string; stock: number; short_desc: string; image_url: string | null; menu_category?: string | null }[];
};
type Submission = { requestId: string; currency?: string; items: { productId: string; price: number; quantity: number }[]; observations: string };
const categoryOrder = new Map<string, number>(menuCategories.map((category, index) => [menuCategoryKey(category), index]));

export default function TableMenu({ tableId }: { tableId: string }) {
  const api = `/api/mesa/${encodeURIComponent(tableId)}`;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [selectedCategory, setSelectedCategory] = useState("");
  const [orderId, setOrderId] = useState("");
  const [review, setReview] = useState<OrderReviewSummary | null>(null);
  const [observations, setObservations] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState("");
  const [menuError, setMenuError] = useState("");
  const [showChat, setShowChat] = useState(false);
  const [chatOpened, setChatOpened] = useState(false);
  const [unreadReply, setUnreadReply] = useState(false);
  const pending = useRef<Submission | null>(null);
  const submitting = useRef(false);
  const revision = useRef(0);
  const menuSection = useRef<HTMLElement>(null);
  const markUnread = useCallback(() => setUnreadReply(true), []);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const reading = ++revision.current;
    try {
      const response = await fetch(api, { cache: "no-store", signal });
      if (signal?.aborted || reading !== revision.current) return;
      if (!response.ok) {
        if (response.status === 404) {
          setMenu(null);
          setMenuError("Esta mesa no está disponible para recibir pedidos.");
          return;
        }
        throw new Error("Menú no disponible");
      }
      const data: Menu = await response.json();
      if (signal?.aborted || reading !== revision.current) return;
      setMenu(data);
      setMenuError("");
    } catch {
      if (!signal?.aborted && reading === revision.current) setMenuError("No se pudo actualizar el menú. Inténtalo de nuevo.");
    }
  }, [api]);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => void refresh(controller.signal);
    const initial = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 6000);
    return () => {
      controller.abort();
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [refresh]);

  const products = menu?.products ?? [];
  const groups = new Map<string, { key: string; label: string; products: Menu["products"] }>();
  for (const product of products) {
    const label = getMenuCategory(product);
    const key = menuCategoryKey(label);
    const group = groups.get(key);
    if (group) group.products.push(product);
    else groups.set(key, { key, label, products: [product] });
  }
  const categories = [...groups.values()].sort((a, b) => {
    const orderA = categoryOrder.get(a.key) ?? menuCategories.length - 1.5;
    const orderB = categoryOrder.get(b.key) ?? menuCategories.length - 1.5;
    return orderA - orderB || a.label.localeCompare(b.label, "es");
  });
  const currentCategory = groups.get(selectedCategory) ?? categories[0];

  const lines = products.flatMap((product) => {
    const quantity = Math.min(quantities[product.id] ?? 0, product.stock);
    return quantity ? [{ productId: product.id, name: product.name, quantity, unitPrice: Number(product.price) }] : [];
  });
  const count = lines.reduce((sum, item) => sum + item.quantity, 0);
  const total = lines.reduce((sum, item) => sum + Math.round(item.unitPrice * 100) * item.quantity, 0) / 100;
  const changed = count !== Object.values(quantities).reduce((sum, quantity) => sum + quantity, 0);

  function selectCategory(key: string) {
    setSelectedCategory(key);
    const section = menuSection.current;
    if (section && section.getBoundingClientRect().top < 0) section.scrollIntoView({ block: "start" });
  }

  async function sendOrder() {
    if (submitting.current || (!review?.items.length && !pending.current)) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const submission = pending.current ?? {
      requestId: crypto.randomUUID(),
      currency: review?.currency,
      items: (review?.items ?? []).map(({ productId, quantity, unitPrice }) => ({ productId, quantity, price: Math.round(unitPrice * 100) })),
      observations,
    };
    pending.current = submission;
    try {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submission),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status >= 500) throw new Error("Resultado no confirmado");
        pending.current = null;
        setRetry(false);
        setReview(null);
        setError(data.error || "No se pudo enviar el pedido.");
        await refresh();
        return;
      }
      setOrderId(data.orderId);
      setReview(null);
      setQuantities({});
      setObservations("");
      pending.current = null;
      setRetry(false);
      await refresh();
    } catch {
      setRetry(true);
      setError("No pudimos confirmar el envío. Reintenta para consultar el mismo pedido.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function reviewOrder() {
    if (retry) {
      void sendOrder();
      return;
    }
    if (!lines.length) return;
    setError("");
    setReview({ items: lines, currency: menu?.currency || "COP", subtotal: total, total, shipping: 0, shippingPending: false, fulfillment: menu?.tableName ?? "Pedido en mesa" });
  }

  return (
    <main className="min-h-dvh bg-stone-50 text-stone-900">
      <header className="bg-emerald-950 px-5 py-6 text-white sm:py-8">
        <div className="mx-auto max-w-4xl">
          {menu && <p className="mb-1 text-sm font-medium text-emerald-200">{menu.tableName}</p>}
          <h1 className="font-serif text-2xl font-semibold [overflow-wrap:anywhere] sm:text-4xl">{menu?.businessName ?? "Menú de mesa"}</h1>
        </div>
      </header>
      {menu && (
        <nav aria-label="Opciones de la mesa" className="mx-auto flex max-w-4xl flex-wrap gap-2 px-3 pt-3 sm:px-5">
          <button type="button" aria-pressed={!showChat} onClick={() => setShowChat(false)} className="flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold aria-pressed:border-emerald-900 aria-pressed:bg-emerald-100">
            <ShoppingBag className="size-4" aria-hidden="true" /> Menú y pedido
          </button>
          <button type="button" aria-pressed={showChat} onClick={() => {
            setChatOpened(true);
            setUnreadReply(false);
            setShowChat(true);
          }} className="flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold aria-pressed:border-emerald-900 aria-pressed:bg-emerald-100">
            <MessageSquare className="size-4" aria-hidden="true" /> Preguntar
            {unreadReply && <span className="rounded-full bg-emerald-900 px-2 py-0.5 text-xs text-white">Respuesta nueva</span>}
          </button>
          {unreadReply && <span className="sr-only" role="status">Tienes una respuesta nueva del personal.</span>}
        </nav>
      )}
      {chatOpened && <TableChat api={`${api}/chat`} open={showChat && Boolean(menu)} onUnread={markUnread} />}
      <section hidden={showChat && Boolean(menu)} ref={menuSection} className="mx-auto max-w-4xl px-3 py-4 sm:px-5 sm:py-5">
        {orderId ? (
          <div className="mx-auto my-8 max-w-md space-y-4 rounded-2xl border border-emerald-200 bg-white p-6">
            <CheckCircle2 className="size-7 text-emerald-700" />
            <h2 className="text-xl font-bold">Pedido enviado</h2>
            <p className="text-sm">El personal recibió el pedido #{orderId.slice(0, 8).toUpperCase()}.</p>
            <div className="flex flex-wrap gap-2 text-sm font-semibold">
              <a href={`/pedido/${orderId}`} className="rounded-lg bg-emerald-900 px-4 py-2.5 text-white">Ver estado del pedido</a>
              <button type="button" onClick={() => setOrderId("")} className="rounded-lg border border-stone-300 px-4 py-2.5">Hacer otro pedido</button>
            </div>
          </div>
        ) : (
          <>
            {menuError && <p className="mb-4 rounded-lg bg-amber-100 p-3 text-sm" role="status">{menuError}</p>}
            {!menu && !menuError && <p className="text-sm text-stone-600" role="status">Cargando menú…</p>}
            {menu && (
              <>
                {categories.length > 1 && (
                  <nav aria-label="Categorías del menú" className="sticky top-0 z-10 -mx-3 mb-3 flex max-h-[35dvh] flex-wrap gap-2 overflow-y-auto border-b border-stone-200 bg-stone-50 px-3 py-2 sm:-mx-5 sm:px-5">
                    {categories.map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={currentCategory?.key === key}
                        onClick={() => selectCategory(key)}
                        className="min-h-11 max-w-full rounded-full border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold [overflow-wrap:anywhere] aria-pressed:border-emerald-900 aria-pressed:bg-emerald-900 aria-pressed:text-white"
                      >
                        {label}
                      </button>
                    ))}
                  </nav>
                )}
                <h2 className="mb-3 font-serif text-2xl font-semibold [overflow-wrap:anywhere]">{currentCategory?.label ?? "Menú"}</h2>
                {!currentCategory && <p className="text-sm text-stone-600">No hay productos disponibles en este momento.</p>}
                <ul className="grid gap-3 sm:grid-cols-2">
                  {currentCategory?.products.map((product) => {
                    const quantity = Math.min(quantities[product.id] ?? 0, product.stock);
                    return (
                      <li key={product.id} className="flex gap-3 overflow-hidden rounded-2xl border border-stone-200 bg-white p-3">
                        {product.image_url && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img src={product.image_url} alt="" loading="lazy" className="size-16 shrink-0 rounded-xl object-cover min-[380px]:size-20 sm:size-24" onError={(event) => { event.currentTarget.hidden = true; }} />
                        )}
                        <div className="min-w-0 flex-1">
                          <h3 className="font-semibold [overflow-wrap:anywhere]">{product.name}</h3>
                          <p className="mt-0.5 text-sm text-stone-600 [overflow-wrap:anywhere]">{product.short_desc}</p>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-emerald-900">{formatMoney(product.price, menu.currency)}</span>
                            <div className="flex items-center gap-1" aria-label={`Cantidad de ${product.name}`}>
                              <button type="button" aria-label={`Quitar una unidad de ${product.name}`} disabled={!quantity || busy || retry} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity - 1 }))} className="grid size-11 place-items-center rounded-lg border border-stone-200 disabled:opacity-35"><Minus className="size-4" /></button>
                              <span className="w-6 text-center text-sm font-semibold">{quantity}</span>
                              <button type="button" aria-label={`Agregar una unidad de ${product.name}`} disabled={quantity >= Math.min(product.stock, 99) || busy || retry} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity + 1 }))} className="grid size-11 place-items-center rounded-lg bg-emerald-900 text-white disabled:opacity-35"><Plus className="size-4" /></button>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      {(!showChat || !menu) && !orderId && (menu || retry) && (
        <footer className="sticky bottom-0 z-20 border-t border-stone-200 bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_#0000000a] sm:px-5">
          <div className="mx-auto max-w-4xl space-y-2">
            {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
            {changed && !retry && <p className="text-sm text-amber-900" role="status">El menú cambió. El total refleja las unidades disponibles.</p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm"><span className="block text-stone-600">{count} {count === 1 ? "unidad" : "unidades"}</span><strong>{formatMoney(total, menu?.currency)}</strong></p>
              <button type="button" onClick={reviewOrder} disabled={busy || (!retry && !count)} className="flex min-h-11 items-center gap-2 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-45">
                <ShoppingBag className="size-4" />
                {busy ? "Enviando…" : retry ? "Reintentar envío" : "Revisar pedido"}
              </button>
            </div>
          </div>
        </footer>
      )}
      {review && (
        <OrderReviewDialog
          review={review}
          observations={observations}
          observationsReadOnly={retry}
          onObservationsChange={setObservations}
          busy={busy}
          error={error}
          onBack={() => setReview(null)}
          onConfirm={sendOrder}
        />
      )}
    </main>
  );
}
