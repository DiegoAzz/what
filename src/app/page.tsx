import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import LoginForm from "@/components/LoginForm";
import { receiptReviewUrl } from "@/lib/payment-review-link";
import { staffDestination } from "@/lib/tenant";
import { Bot, CheckCircle2, Layers, MessageSquare, ShoppingBag } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ pedido?: string; businessId?: string }>;
}) {
  const { pedido, businessId } = await searchParams;
  const destination = receiptReviewUrl(pedido, businessId);
  const user = await getSessionUser();
  if (user) {
    if (user.role === "staff") redirect(await staffDestination(user.userId));
    redirect(destination || (user.role === "superadmin" ? "/admin" : "/dashboard"));
  }

  return (
    <main className="flex-1 flex items-center justify-center p-6 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950/30">
      <div className="max-w-4xl w-full grid md:grid-cols-2 gap-8 items-center">
        {/* Left: Platform Pitch */}
        <div className="space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-medium">
            <Bot className="w-3.5 h-3.5" />
            WhatsApp Business Cloud API Oficial
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-white leading-tight">
            Automatiza ventas digitales y físicas por WhatsApp sin complicaciones
          </h1>

          <p className="text-sm text-slate-300 leading-relaxed">
            Plataforma multi-negocio con embudo interactivo (botones y listas oficiales), captura automática de pedidos, inbox multi-asesor y entrega inmediata.
          </p>

          <div className="space-y-2.5 text-sm text-slate-300">
            <div className="flex items-center gap-2.5">
              <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Catálogo mixto: productos digitales y físicos con stock</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Embudo configurable sin IA (cero alucinaciones ni costos extra)</span>
            </div>
            <div className="flex items-center gap-2.5">
              <MessageSquare className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Inbox en vivo para pausar el bot y responder manualmente</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>100% compatible con Meta Cloud API oficial</span>
            </div>
          </div>
        </div>

        {/* Right: Login Card */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-white">Iniciar sesión</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Accede como Administrador de plataforma o como Negocio cliente.
            </p>
          </div>
          <LoginForm destination={destination} />
        </div>
      </div>
    </main>
  );
}
