import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList, LogOut } from "lucide-react";
import DiningRoom from "@/components/DiningRoom";
import LoginForm from "@/components/LoginForm";
import SessionIdentity from "@/components/SessionIdentity";
import StaffTableHistory from "@/components/StaffTableHistory";
import TableBillsPanel from "@/components/TableBillsPanel";
import TableMenu from "@/components/TableMenu";
import { clearSessionCookie, getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { tableIdPattern } from "@/lib/restaurant-table";
import { staffModules } from "@/lib/staff-modules";
import type { StaffDiningTable } from "@/lib/staff-table-draft";
import { readStaffDraft } from "@/lib/staff-table-draft-server";
import { requireTableOrderingBusiness, staffDestination } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Tomar pedidos",
  robots: { index: false, follow: false },
};

function idParam(value: string | undefined) {
  return typeof value === "string" && tableIdPattern.test(value) ? value : "";
}

async function signOut() {
  "use server";
  await clearSessionCookie();
  redirect("/mesero");
}

export default async function StaffPage({ searchParams }: {
  searchParams: Promise<{ mesa?: string; comanda?: string; businessId?: string; vista?: string; actor?: string; pagina?: string }>;
}) {
  const params = await searchParams;
  const businessId = idParam(params.businessId);
  const home = businessId ? `/mesero?businessId=${businessId}` : "/mesero";
  const user = await getSessionUser();
  if (!user) return (
    <main className="grid min-h-dvh place-items-center bg-slate-950 px-4 py-8 text-white">
      <section className="w-full max-w-sm space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <ClipboardList className="size-9 rounded-lg bg-emerald-400 p-2 text-slate-950" />
        <div>
          <h1 className="text-2xl font-bold">Tomar pedidos</h1>
          <p className="mt-1 text-sm text-slate-300">Ingresa con tu cuenta del restaurante.</p>
        </div>
        <LoginForm destination={home} submitLabel="Ingresar" />
      </section>
    </main>
  );

  const ctx = await requireTableOrderingBusiness(businessId);
  if (!ctx && user.role === "staff") {
    const destination = await staffDestination(user.userId);
    if (destination !== "/mesero") redirect(destination);
  }
  if (!ctx?.business.enable_physical || (businessId && ctx.business.id !== businessId)) return (
    <main className="grid min-h-dvh place-items-center bg-slate-950 px-4 text-white">
      <section className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <h1 className="text-xl font-bold">Acceso a pedidos</h1>
        <p className="text-sm text-slate-300">Tu cuenta no tiene acceso al equipo de mesas de este restaurante.</p>
        <form action={signOut}><button className="min-h-11 rounded-lg border border-slate-600 px-3 text-sm font-semibold">Cerrar sesión</button></form>
      </section>
    </main>
  );

  const { business } = ctx;
  const canManageBills = user.role !== "staff";
  const identity = { name: user.name || user.email, role: user.role === "staff" ? staffModules.waiter.label
    : user.role === "superadmin" ? "Superadministrador" : "Administrador" };
  const showHistory = params.vista === "historial";
  const requestedPage = Number(params.pagina);
  const historyPage = Number.isSafeInteger(requestedPage) && Number.isSafeInteger(requestedPage * 20) && requestedPage > 0 ? requestedPage - 1 : 0;
  const tables = showHistory ? [] : (await query<StaffDiningTable>(
    `SELECT t.id, t.name, o.id AS "billId", o.bill_requested_at IS NOT NULL AS requested, d.payload IS NOT NULL AS "hasDraft",
       EXISTS (SELECT 1 FROM table_bill_rounds r WHERE r.order_id = o.id AND r.staff_user_id = $2 AND r.status <> 'cancelled') AS attended
     FROM restaurant_tables t LEFT JOIN orders o ON o.restaurant_table_id = t.id
       AND o.is_table_bill AND o.paid_at IS NULL AND o.status <> 'cancelled'
     LEFT JOIN staff_table_drafts d ON d.table_id = t.id AND d.user_id = $2
     WHERE t.business_id = $1 AND t.active`, [business.id, user.userId],
  )).rows;
  tables.sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
  const tableId = idParam(params.mesa);
  const focusId = idParam(params.comanda);
  const selected = tables.find((table) => table.id === tableId);
  if (selected) {
    const expectedBill = focusId || selected.billId || "";
    const initialDraft = await readStaffDraft(selected.id, user.userId);
    return <TableMenu key={`${selected.id}:${expectedBill}`} tableId={selected.id} initialBillId={expectedBill} startFresh={false}
      staff={{ businessId: business.id, userId: user.userId, tableName: selected.name, canManageBills, identity, initialDraft }} />;
  }

  const staffHome = `/mesero?businessId=${business.id}`;
  return (
    <main className="min-h-dvh bg-slate-950 px-4 py-5 text-slate-100 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="min-w-0 space-y-1.5">
            <p className="text-sm font-semibold text-emerald-300">{business.name}</p>
            <h1 className="text-2xl font-bold">Tomar pedidos</h1>
            <SessionIdentity {...identity} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageBills && <Link href={`/dashboard?businessId=${business.id}&tab=orders&view=comandas`} className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 text-sm font-semibold">Volver al panel</Link>}
            <form action={signOut}><button className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm font-semibold"><LogOut className="size-4" /> Salir</button></form>
          </div>
        </header>
        <nav aria-label="Vistas de atención" className="flex flex-wrap gap-2">
          <Link href={staffHome} aria-current={showHistory ? undefined : "page"} className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 text-sm font-semibold aria-[current=page]:border-emerald-500 aria-[current=page]:text-emerald-200">Salón</Link>
          <Link href={`${staffHome}&vista=historial`} aria-current={showHistory ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 text-sm font-semibold aria-[current=page]:border-emerald-500 aria-[current=page]:text-emerald-200">Historial de atención</Link>
        </nav>
        {showHistory ? <StaffTableHistory businessId={business.id} userId={canManageBills ? null : user.userId}
          actor={canManageBills ? idParam(params.actor) : ""} page={historyPage} /> : <section aria-labelledby="staff-tables" className="space-y-3">
          {params.mesa && <p role="status" className="rounded-lg border border-amber-900 p-3 text-sm text-amber-200">Esta mesa ya no está disponible. Elige otra mesa.</p>}
          <DiningRoom tables={tables} home={staffHome} />
        </section>}
        {canManageBills && !showHistory && <div className="space-y-3 border-t border-slate-800 pt-5">
          <h2 className="text-lg font-bold">Comandas y cobros</h2>
          <TableBillsPanel key={focusId} businessId={business.id} focusId={focusId} showTakeOrder={false} />
        </div>}
      </div>
    </main>
  );
}
