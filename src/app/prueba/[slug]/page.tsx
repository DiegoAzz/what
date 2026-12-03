import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays, MessageSquare, Utensils } from "lucide-react";
import { notFound } from "next/navigation";
import { query } from "@/lib/db";
import { salesDemoExpiration } from "@/lib/sales-demos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Demo de WhatSaaS", robots: { index: false, follow: false } };

export default async function SalesDemoPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { rows: [demo] } = await query<{
    name: string; expires_at: string; active: boolean; suspended: boolean; table_id: string | null; enable_appointments: boolean;
  }>(
    `SELECT b.name, b.expires_at, b.enable_appointments,
         (b.subscription_status <> 'suspended' AND b.expires_at > NOW()) AS active,
         (b.subscription_status = 'suspended') AS suspended,
         (SELECT t.id FROM restaurant_tables t WHERE t.business_id = b.id AND t.active ORDER BY t.name LIMIT 1) AS table_id
     FROM businesses b WHERE b.slug = $1 AND b.demo_profile IS NOT NULL`,
    [slug],
  );
  if (!demo) notFound();
  const paths = [
    { name: "Probar el chat", href: `/tienda/${encodeURIComponent(slug)}`, Icon: MessageSquare },
    ...(demo.table_id ? [{ name: "Pedir desde una mesa", href: `/mesa/${demo.table_id}`, Icon: Utensils }] : []),
    ...(demo.enable_appointments ? [{ name: "Ver la fila de turnos", href: `/turnos/${encodeURIComponent(slug)}`, Icon: CalendarDays }] : []),
  ];

  return (
    <main className="min-h-dvh bg-slate-950 px-4 py-12 text-slate-100 sm:py-20">
      <div className="mx-auto max-w-lg">
        <p className="text-sm font-semibold text-emerald-300">WhatSaaS</p>
        <h1 className="mt-3 break-words text-3xl font-bold sm:text-4xl">{demo.name}</h1>
        {demo.active ? (
          <>
            <p className="mt-3 text-sm text-slate-300">Usa datos ficticios. Los pedidos y cobros son de demostración.</p>
            <p className="mt-2 text-xs text-slate-400">Disponible hasta {salesDemoExpiration(demo.expires_at)} (Colombia).</p>
            <div className="mt-6 grid gap-2">
              {paths.map(({ name, href, Icon }) => (
                <Link key={href} href={href} className="flex min-h-14 items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 font-medium hover:border-emerald-500 hover:bg-slate-800">
                  <Icon aria-hidden="true" className="size-5 shrink-0 text-emerald-300" />
                  <span className="flex-1">{name}</span>
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-slate-400" />
                </Link>
              ))}
            </div>
          </>
        ) : <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          {demo.suspended ? "Esta demo está suspendida. Contacta a quien te compartió el enlace para solicitar acceso."
            : "Esta demo ya venció. Pide una nueva vigencia a quien te compartió el enlace."}
        </p>}
      </div>
    </main>
  );
}
