import { redirect } from "next/navigation";
import { ClipboardList, LogOut } from "lucide-react";
import LoginForm from "@/components/LoginForm";
import SessionIdentity from "@/components/SessionIdentity";
import StaffWork from "@/components/StaffWork";
import { clearSessionCookie, getSessionUser } from "@/lib/auth";
import { staffModules } from "@/lib/staff-modules";
import { requireStaffModule, staffDestination } from "@/lib/tenant";

async function signOut(href: string) {
  "use server";
  await clearSessionCookie();
  redirect(href === "/cocina" ? href : "/domiciliario");
}

export default async function StaffModulePage({ module }: { module: "kitchen" | "driver" }) {
  const { href, label } = staffModules[module];
  const title = module === "kitchen" ? "Cocina" : "Mis entregas";
  const user = await getSessionUser();
  if (!user) return (
    <main className="grid min-h-dvh place-items-center bg-slate-950 px-4 py-8 text-white">
      <section className="w-full max-w-sm space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <ClipboardList className="size-9 rounded-lg bg-emerald-400 p-2 text-slate-950" />
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="mt-1 text-sm text-slate-300">Ingresa con tu cuenta del restaurante.</p>
        </div>
        <LoginForm submitLabel="Ingresar" />
      </section>
    </main>
  );
  const ctx = await requireStaffModule(module);
  if (!ctx) {
    const destination = user.role === "staff" ? await staffDestination(user.userId) : "/";
    if (destination !== href) redirect(destination);
  }
  if (!ctx) redirect("/mesero");

  return (
    <main className="min-h-dvh bg-slate-950 px-4 py-5 text-slate-100 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="min-w-0 space-y-1.5">
            <p className="text-sm font-semibold text-emerald-300">{ctx.business.name}</p>
            <h1 className="text-2xl font-bold">{title}</h1>
            <SessionIdentity name={user.name || user.email} role={label} />
          </div>
          <form action={signOut.bind(null, href)}><button className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm font-semibold"><LogOut className="size-4" /> Salir</button></form>
        </header>
        <StaffWork module={module} />
      </div>
    </main>
  );
}
