import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { fulfillOrderPaid } from "@/lib/funnel";
import { requireClientBusiness } from "@/lib/tenant";
import { buildWhatsAppConfig } from "@/lib/whatsapp";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const res = await query(
    `SELECT o.*, p.name AS product_name
     FROM orders o
     JOIN products p ON p.id = o.product_id
     WHERE o.business_id = $1
     ORDER BY o.created_at DESC
     LIMIT 100`,
    [ctx.business.id]
  );

  return NextResponse.json({ orders: res.rows });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const orderId = String(body.orderId || "");
  const status = String(body.status || "");
  if (!orderId || !status) return NextResponse.json({ error: "Datos incompletos" }, { status: 400 });

  // Verificar que pertenezca al negocio
  const ownRes = await query("SELECT id FROM orders WHERE id = $1 AND business_id = $2", [
    orderId,
    ctx.business.id,
  ]);
  if (ownRes.rowCount === 0) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });

  if (status === "paid") {
    const waConfig = buildWhatsAppConfig(ctx.business);
    const result = await fulfillOrderPaid(orderId, Boolean(waConfig.dryRun));
    return NextResponse.json(result);
  }

  if (["pending", "shipped", "delivered", "cancelled"].includes(status)) {
    await query("UPDATE orders SET status = $2 WHERE id = $1", [orderId, status]);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
}
