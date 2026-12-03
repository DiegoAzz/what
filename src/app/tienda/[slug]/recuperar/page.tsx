"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

export default function ResetStorefrontPassword() {
  const { slug } = useParams<{ slug: string }>();
  const store = `/tienda/${encodeURIComponent(slug)}`;
  const [working, setWorking] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) return;
    const fields = new FormData(event.currentTarget);
    const password = fields.get("password");
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (!token) {
      setError("Abre el enlace que recibiste por correo o solicita uno nuevo en la tienda.");
      return;
    }
    if (password !== fields.get("confirm")) {
      setError("Las contraseñas deben coincidir.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      const result = await fetch(`/api${store}/cuenta/recuperar`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset", token, password }),
      });
      const data = await result.json();
      if (!result.ok) {
        setError(data.error || "No se pudo cambiar la contraseña.");
        return;
      }
      window.history.replaceState(null, "", window.location.pathname);
      setComplete(true);
    } catch {
      setError("No se pudo conectar con la tienda. Inténtalo de nuevo.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <main className="min-h-dvh bg-stone-100 px-4 py-12 text-slate-900">
      <section className="mx-auto max-w-md space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <h1 className="text-xl font-bold">{complete ? "Contraseña actualizada" : "Cambia tu contraseña"}</h1>
        {complete ? (
          <p role="status" className="text-sm text-slate-700">Vuelve a la tienda e inicia sesión con la contraseña nueva.</p>
        ) : (
          <form onSubmit={reset} className="space-y-3">
            <label className="grid gap-1 text-sm font-medium">
              Contraseña nueva
              <input name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password"
                className="rounded-lg border border-stone-300 px-3 py-2 text-base" />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Confirma tu contraseña nueva
              <input name="confirm" type="password" required minLength={8} maxLength={72} autoComplete="new-password"
                className="rounded-lg border border-stone-300 px-3 py-2 text-base" />
            </label>
            <p className="text-xs text-slate-600">Usa al menos 8 caracteres.</p>
            {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
            <button type="submit" disabled={working} className="min-h-11 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {working ? "Guardando…" : "Guardar contraseña"}
            </button>
          </form>
        )}
        <Link href={store} className="inline-flex min-h-10 items-center text-sm font-semibold text-sky-900 underline">Volver a la tienda</Link>
      </section>
    </main>
  );
}
