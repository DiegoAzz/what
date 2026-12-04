"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, MessageSquare, Minus, Plus, Search, ShoppingBag, Trash2 } from "lucide-react";
import { formatMoney } from "@/lib/currency";
import { getMenuCategory, menuCategories, menuCategoryKey } from "@/lib/menu-categories";
import { cartItemKey, itemSubtotal, orderItemKey, orderItemLabel, resolveOrderItem, type CartItem } from "@/lib/order-items";
import type { OrderReviewSummary } from "@/lib/order-review";
import { orderableQuantity, type ProductOption } from "@/lib/product-options";
import type { StaffDraftState, StaffOpenBill } from "@/lib/staff-table-draft";
import type { TableRoundStatus } from "@/lib/table-bills";
import OrderReviewDialog from "@/components/OrderReviewDialog";
import ProductOrderPicker from "@/components/ProductOrderPicker";
import SessionIdentity, { type SessionIdentityDetails } from "@/components/SessionIdentity";
import StorefrontDialog from "@/components/StorefrontDialog";
import TableChat from "@/components/TableChat";

type Menu = {
  tableName: string;
  businessName: string;
  currency: string;
  openBill?: StaffOpenBill | null;
  products: { id: string; name: string; price: string; stock: number; track_stock: boolean; short_desc: string; image_url: string | null; menu_category?: string | null; order_options?: ProductOption[] }[];
};
type Submission = { requestId: string; currency?: string; tableBillId?: string; draftVersion?: number; items: (CartItem & { price: number; optionNames?: string[] })[]; observations: string };
type LocalDraft = StaffDraftState & { pending?: Submission };
const roundLabels: Record<TableRoundStatus, string> = {
  pending: "Pendiente en cocina", preparing: "En preparación", ready: "Lista", delivered: "Servida", cancelled: "Cancelada",
};
const categoryOrder = new Map<string, number>(menuCategories.map((category, index) => [menuCategoryKey(category), index]));

function writeLocalDraft(key: string, state: LocalDraft) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw || (JSON.parse(raw) as LocalDraft).version <= state.version) window.localStorage.setItem(key, JSON.stringify(state));
  } catch { /* El borrador también se guarda en el servidor. */ }
}

function nextDraftVersion(previous: number) {
  return Math.max(Date.now(), previous + 1);
}

export default function TableMenu({ tableId, initialBillId, startFresh, staff }: {
  tableId: string; initialBillId: string; startFresh: boolean;
  staff?: { businessId: string; userId: string; tableName: string; canManageBills: boolean; identity: SessionIdentityDetails; initialDraft: StaffDraftState | null };
}) {
  const staffMode = Boolean(staff);
  const tablesHref = staff ? `/mesero?businessId=${staff.businessId}` : "";
  const api = staff ? `/api/client/comandas/tandas/${tableId}?businessId=${staff.businessId}` : `/api/mesa/${encodeURIComponent(tableId)}`;
  const draftKey = staff ? `pedido-mesero:${staff.businessId}:${staff.userId}:${tableId}` : "";
  const initialDraft = staff?.initialDraft;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [cart, setCart] = useState<CartItem[]>(() => initialDraft?.draft?.items ?? []);
  const [confirmClear, setConfirmClear] = useState(false);
  const [cartReset, setCartReset] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [search, setSearch] = useState("");
  const [orderId, setOrderId] = useState("");
  const [tableBillId, setTableBillId] = useState(initialBillId);
  const [billClosed, setBillClosed] = useState(false);
  const storageKey = `comanda-mesa:${tableId}`;
  const [review, setReview] = useState<OrderReviewSummary | null>(null);
  const [observations, setObservations] = useState(() => initialDraft?.draft?.observations ?? "");
  const [draftBillId, setDraftBillId] = useState(() => initialDraft?.draft?.billId ?? null);
  const [draftStatus, setDraftStatus] = useState(initialDraft?.draft ? "Borrador guardado" : "");
  const draftRef = useRef<StaffDraftState>(initialDraft ?? { version: 0, draft: null });
  const draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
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

  const syncDraft = useCallback(async (state: StaffDraftState) => {
    try {
      const response = await fetch(api, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(state), keepalive: true,
      });
      if (draftRef.current !== state) return;
      setDraftStatus(response.ok ? (state.draft ? "Borrador guardado" : "Carrito vacío")
        : response.status === 409 ? "Hay un borrador más reciente. Actualiza para retomarlo." : "Borrador pendiente de sincronizar.");
    } catch {
      if (draftRef.current === state) setDraftStatus("Borrador pendiente de sincronizar.");
    }
  }, [api]);

  useEffect(() => {
    if (!draftKey) return;
    const hydrate = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(draftKey);
        if (!stored) return;
        const local = JSON.parse(stored) as LocalDraft;
        const serverVersion = initialDraft?.version ?? 0;
        if (!Number.isSafeInteger(local.version) || local.version < serverVersion ||
            (local.version === serverVersion && !initialDraft?.draft)) return;
        const { pending: inFlight, ...state } = local;
        if (local.version > serverVersion) {
          draftRef.current = state;
          setDraftBillId(state.draft?.billId ?? null);
          setCart(state.draft?.items ?? []);
          setObservations(state.draft?.observations ?? "");
          setDraftStatus("Retomando borrador…");
          void syncDraft(state);
        }
        if (inFlight) {
          pending.current = inFlight;
          setRetry(true);
          setError("Reintenta el envío para recuperar el resultado de la tanda.");
        }
      } catch { /* Si este navegador no permite guardar, se usa la copia del servidor. */ }
    }, 0);
    return () => {
      window.clearTimeout(hydrate);
      if (draftTimer.current !== undefined) {
        clearTimeout(draftTimer.current);
        draftTimer.current = undefined;
        void syncDraft(draftRef.current);
      }
    };
  }, [draftKey, initialDraft, syncDraft]);

  useEffect(() => {
    if (staffMode) return;
    const timer = window.setTimeout(() => {
      try {
        if (startFresh) window.sessionStorage.removeItem(storageKey);
        else if (initialBillId) window.sessionStorage.setItem(storageKey, initialBillId);
        else setTableBillId(window.sessionStorage.getItem(storageKey) ?? "");
      } catch { /* El menú también funciona sin almacenamiento. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialBillId, staffMode, startFresh, storageKey]);

  function rememberBill(id: string) {
    setTableBillId(id);
    setBillClosed(false);
    if (staffMode) return;
    try {
      if (id) window.sessionStorage.setItem(storageKey, id);
      else window.sessionStorage.removeItem(storageKey);
    } catch { /* La sesión actual conserva el estado. */ }
  }

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const reading = ++revision.current;
    try {
      const response = await fetch(api, { cache: "no-store", signal });
      if (signal?.aborted || reading !== revision.current) return;
      if (!response.ok) {
        if (response.status === 403 || response.status === 404) {
          setMenu(null);
          setMenuError(response.status === 403 ? "Tu sesión no tiene acceso. Vuelve a ingresar al panel de meseros." : "Esta mesa no está disponible para recibir pedidos.");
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
  const searchKey = menuCategoryKey(search);
  const visibleProducts = searchKey ? products.filter((product) =>
    menuCategoryKey(`${product.name} ${getMenuCategory(product)} ${product.short_desc}`).includes(searchKey),
  ) : currentCategory?.products;

  const productsById = new Map(products.map((product) => [product.id, product]));
  const remaining = new Map(products.map((product) => [product.id, Math.min(orderableQuantity(product), 99)]));
  const lines = cart.flatMap((selection) => {
    const product = productsById.get(selection.productId);
    const quantity = Math.min(selection.quantity, remaining.get(selection.productId) ?? 0);
    const line = product && quantity > 0 ? resolveOrderItem(product, { ...selection, quantity }) : null;
    if (!line) return [];
    remaining.set(selection.productId, (remaining.get(selection.productId) ?? 0) - quantity);
    return [line];
  });
  const count = lines.reduce((sum, item) => sum + item.quantity, 0);
  const total = itemSubtotal(lines);
  const changed = count !== cart.reduce((sum, item) => sum + item.quantity, 0);
  const expectedBillId = tableBillId || menu?.openBill?.id || "";
  const staleDraft = Boolean(staff && menu && draftBillId && menu.openBill?.id !== draftBillId);

  function saveDraft(items: CartItem[], note: string) {
    if (!draftKey) return;
    const state: StaffDraftState = {
      version: nextDraftVersion(draftRef.current.version),
      draft: items.length ? { billId: draftBillId || expectedBillId || null, items, observations: note } : null,
    };
    draftRef.current = state;
    setDraftBillId(state.draft?.billId ?? null);
    writeLocalDraft(draftKey, state);
    setDraftStatus("Guardando borrador…");
    clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      draftTimer.current = undefined;
      void syncDraft(state);
    }, 220);
  }

  function addToCart(productId: string, quantity: number, optionIds: string[]) {
    if (staleDraft || quantity > (remaining.get(productId) ?? 0)) return false;
    const next = { productId, quantity, optionIds };
    const key = cartItemKey(next);
    const existing = cart.find((item) => cartItemKey(item) === key);
    if (!existing && cart.length >= 50) {
      setError("Tu pedido admite hasta 50 combinaciones. Quita una del carrito antes de agregar otra.");
      return false;
    }
    setError("");
    const items = existing
      ? cart.map((item) => cartItemKey(item) === key ? { ...item, quantity: item.quantity + quantity } : item)
      : [...cart, next];
    setCart(items);
    saveDraft(items, observations);
    return true;
  }

  function removeFromCart(key: string, all = false) {
    const items = cart.flatMap((item) => {
      if (cartItemKey(item) !== key) return [item];
      return all || item.quantity === 1 ? [] : [{ ...item, quantity: item.quantity - 1 }];
    });
    setCart(items);
    saveDraft(items, items.length ? observations : "");
    if (!items.length) {
      setObservations("");
      if (staleDraft) rememberBill(menu?.openBill?.id ?? "");
    }
    setError("");
  }

  function clearCart() {
    if (busy || retry) return;
    setCart([]);
    setCartReset((current) => current + 1);
    setObservations("");
    saveDraft([], "");
    if (staleDraft) rememberBill(menu?.openBill?.id ?? "");
    setError("");
    setConfirmClear(false);
  }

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
      ...(expectedBillId ? { tableBillId: expectedBillId } : {}),
      ...(staff && draftRef.current.version ? { draftVersion: draftRef.current.version } : {}),
      items: (review?.items ?? []).map(({ productId, quantity, unitPrice, options }) => ({
        productId, quantity, price: Math.round(unitPrice * 100),
        ...(options ? { optionIds: options.map(({ id }) => id), optionNames: options.map(({ name }) => name) } : {}),
      })),
      observations,
    };
    pending.current = submission;
    if (draftKey) writeLocalDraft(draftKey, { ...draftRef.current, pending: submission });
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
        if (draftKey) writeLocalDraft(draftKey, draftRef.current);
        setRetry(false);
        setReview(null);
        setError(data.error || "No se pudo enviar el pedido.");
        if (data.code === "BILL_CLOSED") setBillClosed(true);
        await refresh();
        return;
      }
      setOrderId(data.orderId);
      rememberBill(data.orderId);
      setReview(null);
      setCart([]);
      setObservations("");
      if (draftKey && submission.draftVersion === draftRef.current.version) {
        clearTimeout(draftTimer.current);
        draftTimer.current = undefined;
        draftRef.current = { version: submission.draftVersion, draft: null };
        setDraftBillId(null);
        writeLocalDraft(draftKey, draftRef.current);
        setDraftStatus("");
      }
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
    if (staleDraft || !lines.length) return;
    setError("");
    setReview({ items: lines, currency: menu?.currency || "COP", subtotal: total, total, shipping: 0, shippingPending: false, fulfillment: menu?.tableName ?? "Pedido en mesa" });
  }

  return (
    <main className="min-h-dvh bg-stone-50 text-stone-900">
      <header className="bg-emerald-950 px-5 py-6 text-white sm:py-8">
        <div className="mx-auto max-w-4xl">
          {staff && <Link href={tablesHref} className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-lg border border-emerald-600 px-3 text-sm font-semibold"><ArrowLeft className="size-4" /> Volver a mesas</Link>}
          {menu && <p className="mb-1 text-sm font-medium text-emerald-200">{staff ? menu.businessName : menu.tableName}</p>}
          <h1 className="font-serif text-2xl font-semibold [overflow-wrap:anywhere] sm:text-4xl">{staff?.tableName ?? menu?.businessName ?? "Menú de mesa"}</h1>
          <div className="mt-3">
            {staff ? <SessionIdentity {...staff.identity} /> : <Link href="/" className="inline-flex min-h-11 items-center rounded-lg border border-emerald-600 px-3 text-sm font-semibold">Acceso del equipo</Link>}
          </div>
        </div>
      </header>
      {menu && !staff && (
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
        {staff && menu?.openBill && <details open className="mb-4 rounded-2xl border border-emerald-200 bg-white">
          <summary className="cursor-pointer rounded-2xl px-4 py-3 text-sm font-bold text-emerald-950">
            Comanda abierta #{menu.openBill.id.slice(0, 8).toUpperCase()} · {menu.openBill.rounds.length} {menu.openBill.rounds.length === 1 ? "tanda" : "tandas"}
          </summary>
          <div className="space-y-2 px-4 pb-4">
            {menu.openBill.requested && <p className="text-sm font-medium text-amber-900">La mesa pidió la cuenta.</p>}
            <ol aria-label="Tandas enviadas" className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
              {menu.openBill.rounds.map((round, index) => (
                <li key={round.id} className="rounded-lg bg-stone-100 p-2.5 text-sm">
                  <div className="flex flex-wrap justify-between gap-1 font-semibold">
                    <span>Tanda {index + 1}</span><span className="text-xs text-emerald-900">{roundLabels[round.status]}</span>
                  </div>
                  <ul className="mt-1 space-y-0.5">{round.items.map((item, i) => <li key={i}>{item}</li>)}</ul>
                  {round.observations && <p className="mt-1 whitespace-pre-wrap text-xs text-amber-900">{round.observations}</p>}
                </li>
              ))}
            </ol>
          </div>
        </details>}
        {orderId ? (
          <div className="mx-auto my-8 max-w-md space-y-4 rounded-2xl border border-emerald-200 bg-white p-6">
            <CheckCircle2 className="size-7 text-emerald-700" />
            <h2 className="text-xl font-bold">Tanda enviada a cocina</h2>
            <p className="text-sm">Los productos se sumaron a la comanda #{orderId.slice(0, 8).toUpperCase()}.</p>
            <div className="flex flex-wrap gap-2 text-sm font-semibold">
              {staff?.canManageBills && <Link href={`${tablesHref}&comanda=${orderId}`} className="rounded-lg bg-emerald-900 px-4 py-2.5 text-white">Ver comanda y cobrar</Link>}
              {!staff && <>
                <a href={`/pedido/${orderId}`} className="rounded-lg bg-emerald-900 px-4 py-2.5 text-white">Ver comanda y pedir la cuenta</a>
                <a href={`/pedido/${orderId}#corregir-pedido`} className="rounded-lg border border-stone-300 px-4 py-2.5">Corregir tanda</a>
              </>}
              <button type="button" onClick={() => setOrderId("")} className="rounded-lg border border-stone-300 px-4 py-2.5">Agregar más productos</button>
            </div>
          </div>
        ) : (
          <>
            {menuError && <p className="mb-4 rounded-lg bg-amber-100 p-3 text-sm" role="status">{menuError}</p>}
            {!menu && !menuError && <p className="text-sm text-stone-600" role="status">Cargando menú…</p>}
            {menu && (
              <>
                {tableBillId && (!staff || staff.canManageBills) && <Link href={staff ? `${tablesHref}&comanda=${tableBillId}` : `/pedido/${tableBillId}`} className="mb-3 inline-flex min-h-11 items-center rounded-lg border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-950">Ver comanda de la mesa</Link>}
                {staff && <label className="mb-3 flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 focus-within:border-emerald-800">
                  <Search className="size-4 shrink-0 text-stone-500" aria-hidden="true" />
                  <input type="search" aria-label="Buscar productos" placeholder="Buscar productos" value={search} onChange={(event) => setSearch(event.target.value)} className="min-h-11 w-full text-base outline-none" />
                </label>}
                {categories.length > 1 && (
                  <nav aria-label="Categorías del menú" className="sticky top-0 z-10 -mx-3 mb-3 flex max-h-[35dvh] flex-wrap gap-2 overflow-y-auto border-b border-stone-200 bg-stone-50 px-3 py-2 sm:-mx-5 sm:px-5">
                    {categories.map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={!searchKey && currentCategory?.key === key}
                        onClick={() => { setSearch(""); selectCategory(key); }}
                        className="min-h-11 max-w-full rounded-full border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold [overflow-wrap:anywhere] aria-pressed:border-emerald-900 aria-pressed:bg-emerald-900 aria-pressed:text-white"
                      >
                        {label}
                      </button>
                    ))}
                  </nav>
                )}
                <h2 className="mb-3 font-serif text-2xl font-semibold [overflow-wrap:anywhere]">{searchKey ? "Resultados de búsqueda" : currentCategory?.label ?? "Menú"}</h2>
                {!currentCategory && <p className="text-sm text-stone-600">No hay productos disponibles en este momento.</p>}
                {searchKey && currentCategory && !visibleProducts?.length && <p className="text-sm text-stone-600">No encontramos productos con esa búsqueda.</p>}
                <ul key={cartReset} className="grid gap-3 sm:grid-cols-2">
                  {visibleProducts?.map((product) => {
                    const quantity = lines.filter((line) => line.productId === product.id).reduce((sum, line) => sum + line.quantity, 0);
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
                            {!product.order_options?.length && <div className="flex items-center gap-1" aria-label={`Cantidad de ${product.name}`}>
                              <button type="button" aria-label={`Quitar una unidad de ${product.name}`} disabled={!quantity || busy || retry} onClick={() => removeFromCart(product.id)} className="grid size-11 place-items-center rounded-lg border border-stone-200 disabled:opacity-35"><Minus className="size-4" /></button>
                              <span className="w-6 text-center text-sm font-semibold">{quantity}</span>
                              <button type="button" aria-label={`Agregar una unidad de ${product.name}`} disabled={!remaining.get(product.id) || busy || retry || staleDraft} onClick={() => addToCart(product.id, 1, [])} className="grid size-11 place-items-center rounded-lg bg-emerald-900 text-white disabled:opacity-35"><Plus className="size-4" /></button>
                            </div>}
                          </div>
                          {product.order_options?.length ? (
                            <details className="mt-2">
                              <summary className="cursor-pointer py-2 text-sm font-semibold text-emerald-900">Elegir opciones {quantity > 0 ? `· ${quantity} en el carrito` : ""}</summary>
                              <ProductOrderPicker options={product.order_options} basePrice={product.price} currency={menu.currency}
                                busy={busy || retry || staleDraft} available={remaining.get(product.id)} label="Agregar al carrito"
                                onAdd={(count, ids) => addToCart(product.id, count, ids)} />
                            </details>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {cart.length > 0 && (
                  <details className="mt-4 rounded-2xl border border-stone-200 bg-white px-3">
                    <summary className="cursor-pointer py-3 text-sm font-semibold">Editar carrito</summary>
                    <ul className="divide-y divide-stone-200">
                      {cart.map((selection) => {
                        const key = cartItemKey(selection);
                        const line = lines.find((item) => orderItemKey(item) === key);
                        const label = line ? orderItemLabel(line) : `${productsById.get(selection.productId)?.name ?? "Producto retirado"} · opciones o unidades no disponibles`;
                        return (
                          <li key={key} className="flex items-center justify-between gap-2 py-2 text-sm">
                            <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                            <button type="button" disabled={busy || retry} onClick={() => removeFromCart(key, !line)}
                              aria-label={line ? `Quitar una unidad de ${label}` : `Quitar ${label}`} className="min-h-10 shrink-0 rounded-lg border border-stone-300 px-2 text-sm disabled:opacity-50">Quitar</button>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </>
            )}
          </>
        )}
      </section>
      {(!showChat || !menu) && !orderId && (menu || retry) && (
        <footer className="sticky bottom-0 z-20 border-t border-stone-200 bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_#0000000a] sm:px-5">
          <div className="mx-auto max-w-4xl space-y-2">
            {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
            {staleDraft && !retry && <p className="text-sm text-amber-900" role="status">La comanda de este borrador se cerró. Vacía el carrito para empezar otro pedido.</p>}
            {draftStatus && <p className="text-xs font-medium text-emerald-900" role="status">{draftStatus}</p>}
            {changed && !retry && <p className="text-sm text-amber-900" role="status">El menú cambió. El total refleja las unidades y opciones disponibles.</p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-sm"><span className="block text-stone-600">{count} {count === 1 ? "unidad" : "unidades"}</span><strong>{formatMoney(total, menu?.currency)}</strong></p>
              <div className="flex flex-wrap items-center gap-2">
                {cart.length > 0 && <button type="button" disabled={busy || retry} onClick={() => setConfirmClear(true)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-45">
                  <Trash2 className="size-4" aria-hidden="true" /> Vaciar carrito
                </button>}
                {billClosed ? (staff
                  ? <Link href={tablesHref} className="inline-flex min-h-11 items-center rounded-lg border border-emerald-800 px-3 font-semibold">Elegir mesa</Link>
                  : <button type="button" onClick={() => { rememberBill(""); setError(""); }} className="min-h-11 rounded-lg border border-emerald-800 px-3 font-semibold">Empezar nueva comanda</button>
                ) : <button type="button" onClick={reviewOrder} disabled={busy || (!retry && (staleDraft || !count))} className="flex min-h-11 items-center gap-2 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-45">
                  <ShoppingBag className="size-4" />
                  {busy ? "Enviando…" : retry ? "Reintentar envío" : expectedBillId ? "Revisar productos para agregar" : "Revisar pedido"}
                </button>}
              </div>
            </div>
          </div>
        </footer>
      )}
      {confirmClear && (
        <StorefrontDialog title="¿Vaciar carrito?" onClose={() => setConfirmClear(false)}>
          <div className="space-y-4 p-4">
            <p className="text-sm text-slate-700">Se quitarán todos los productos que tienes en el carrito.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setConfirmClear(false)} className="min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold">Conservar carrito</button>
              <button type="button" onClick={clearCart} className="min-h-11 rounded-lg bg-rose-800 px-3 text-sm font-semibold text-white hover:bg-rose-900">Vaciar carrito</button>
            </div>
          </div>
        </StorefrontDialog>
      )}
      {review && (
        <OrderReviewDialog
          review={review}
          observations={observations}
          observationsReadOnly={retry}
          onObservationsChange={(note) => { setObservations(note); saveDraft(cart, note); }}
          busy={busy}
          error={error}
          onBack={() => setReview(null)}
          onConfirm={sendOrder}
        />
      )}
    </main>
  );
}
