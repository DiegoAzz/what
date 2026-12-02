"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ReceiptReviewActions({ businessId, orderId }: { businessId: string; orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  async function confirmPayment() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/client/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, orderId, status: "paid" }),
      });
      if (!res.ok) throw new Error("Solicitud rechazada");
      setConfirmed(true);
      router.refresh();
    } catch {
      setError("No se pudo confirmar el pago. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-300">Verifica que el dinero haya ingresado antes de confirmar.</p>
      <button type="button" disabled={busy || confirmed} onClick={confirmPayment} className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">
        {confirmed ? "Revisando estado…" : busy ? "Confirmando…" : "Confirmar pago"}
      </button>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </div>
  );
}
