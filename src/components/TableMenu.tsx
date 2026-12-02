"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Minus, Plus, ShoppingBag } from "lucide-react";
import { formatMoney } from "@/lib/currency";

type Menu = {
  tableName: string;
  businessName: string;
  currency: string;
  products: { id: string; name: string; price: string; stock: number; short_desc: string; image_url: string | null }[];
};
type Submission = { requestId: string; items: { productId: string; price: number; quantity: number }[] };

export default function TableMenu({ tableId }: { tableId: string }) {
  const api = `/api/mesa/${encodeURIComponent(tableId)}`;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [orderId, setOrderId] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState("");
  const [menuError, setMenuError] = useState("");
  const pending = useRef<Submission | null>(null);
  const submitting = useRef(false);
  const revision = useRef(0);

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

  const lines = (menu?.products ?? []).flatMap((product) => {
    const quantity = Math.min(quantities[product.id] ?? 0, product.stock);
    return quantity ? [{ productId: product.id, quantity, price: Math.round(Number(product.price) * 100) }] : [];
  });
  const count = lines.reduce((sum, item) => sum + item.quantity, 0);
  const total = lines.reduce((sum, item) => sum + item.price * item.quantity, 0) / 100;
  const changed = count !== Object.values(quantities).reduce((sum, quantity) => sum + quantity, 0);

  async function sendOrder() {
    if (submitting.current || (!lines.length && !pending.current)) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const submission = pending.current ?? { requestId: crypto.randomUUID(), items: lines };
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
        setError(data.error || "No se pudo enviar el pedido.");
        await refresh();
        return;
      }
      setOrderId(data.orderId);
      setQuantities({});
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

  return (
    <main className="min-h-dvh bg-stone-50 text-stone-900">
      <header className="bg-emerald-950 px-5 py-6 text-white sm:py-8">
        <div className="mx-auto max-w-4xl">
          {menu && <p className="mb-1 text-sm font-medium text-emerald-200">{menu.tableName}</p>}
          <h1 className="font-serif text-3xl font-semibold sm:text-4xl">{menu?.businessName ?? "Menú de mesa"}</h1>
        </div>
      </header>
      <section className="mx-auto max-w-4xl px-4 py-5 sm:px-5">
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
                <h2 className="mb-3 font-serif text-2xl font-semibold">Menú</h2>
                {!menu.products.length && <p className="text-sm text-stone-600">No hay productos disponibles en este momento.</p>}
                <ul className="grid gap-3 sm:grid-cols-2">
                  {menu.products.map((product) => {
                    const quantity = Math.min(quantities[product.id] ?? 0, product.stock);
                    return (
                      <li key={product.id} className="flex gap-3 overflow-hidden rounded-2xl border border-stone-200 bg-white p-3">
                        {product.image_url && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img src={product.image_url} alt="" loading="lazy" className="size-20 shrink-0 rounded-xl object-cover sm:size-24" onError={(event) => { event.currentTarget.hidden = true; }} />
                        )}
                        <div className="min-w-0 flex-1">
                          <h3 className="font-semibold">{product.name}</h3>
                          <p className="mt-0.5 text-sm text-stone-600">{product.short_desc}</p>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-emerald-900">{formatMoney(product.price, menu.currency)}</span>
                            <div className="flex items-center gap-1" aria-label={`Cantidad de ${product.name}`}>
                              <button type="button" aria-label={`Quitar una unidad de ${product.name}`} disabled={!quantity || busy || retry} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity - 1 }))} className="grid size-10 place-items-center rounded-lg border border-stone-200 disabled:opacity-35"><Minus className="size-4" /></button>
                              <span className="w-6 text-center text-sm font-semibold">{quantity}</span>
                              <button type="button" aria-label={`Agregar una unidad de ${product.name}`} disabled={quantity >= Math.min(product.stock, 99) || busy || retry} onClick={() => setQuantities((current) => ({ ...current, [product.id]: quantity + 1 }))} className="grid size-10 place-items-center rounded-lg bg-emerald-900 text-white disabled:opacity-35"><Plus className="size-4" /></button>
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
      {!orderId && (menu || retry) && (
        <footer className="sticky bottom-0 border-t border-stone-200 bg-white px-4 py-3 shadow-[0_-4px_20px_#0000000a]">
          <div className="mx-auto max-w-4xl space-y-2">
            {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
            {changed && !retry && <p className="text-sm text-amber-900" role="status">El menú cambió. El total refleja las unidades disponibles.</p>}
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm"><span className="block text-stone-600">{count} {count === 1 ? "unidad" : "unidades"}</span><strong>{formatMoney(total, menu?.currency)}</strong></p>
              <button type="button" onClick={sendOrder} disabled={busy || (!retry && !count)} className="flex min-h-11 items-center gap-2 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-45">
                <ShoppingBag className="size-4" />
                {busy ? "Enviando…" : retry ? "Reintentar envío" : "Enviar pedido"}
              </button>
            </div>
          </div>
        </footer>
      )}
    </main>
  );
}
