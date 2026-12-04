import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { withTransaction } from "@/lib/db";
import { orderPurgeConfirmation } from "@/lib/order-deletion";
import { tableIdPattern } from "@/lib/restaurant-table";
import { requireClientBusiness } from "@/lib/tenant";

const denied = () => NextResponse.json({ error: "No autorizado para este negocio." }, { status: 403 });

export async function DELETE(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json") || Number(request.headers.get("content-length")) > 4096) {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.businessId !== "string" || !tableIdPattern.test(body.businessId)) return denied();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx || ctx.business.id !== body.businessId) return denied();

  const all = body.scope === "all";
  const orderId: unknown = all ? null : body.orderId;
  if ((!all && (body.scope !== "order" || typeof orderId !== "string" || !tableIdPattern.test(orderId))) ||
      (all && (body.confirmation !== orderPurgeConfirmation || !Number.isSafeInteger(body.expectedCount) || body.expectedCount < 1))) {
    return NextResponse.json({ error: "Revisa la confirmación del borrado." }, { status: 400 });
  }
  const password: unknown = body.password;
  if (typeof password !== "string" || !password || Buffer.byteLength(password, "utf8") > 1024) {
    return NextResponse.json({ error: "Ingresa la contraseña con la que entras al panel." }, { status: 400 });
  }

  const result = await withTransaction(async (client) => {
    const { rows: [actor] } = await client.query<{ password_hash: string; attempts: number; locked: boolean }>(
      `SELECT u.password_hash,
         CASE WHEN u.order_delete_locked_until <= NOW() THEN 0 ELSE u.order_delete_attempts END AS attempts,
         COALESCE(u.order_delete_locked_until > NOW(), FALSE) AS locked
       FROM users u JOIN businesses b ON b.id = $2
       WHERE u.id = $1 AND (u.id = b.owner_id OR u.role = 'superadmin') FOR UPDATE OF u`,
      [ctx.user.userId, ctx.business.id],
    );
    if (!actor) return { kind: "denied" } as const;
    if (actor.locked) return { kind: "locked" } as const;
    if (!await bcrypt.compare(password, actor.password_hash)) {
      const count = actor.attempts + 1;
      await client.query(
        `UPDATE users SET order_delete_attempts = $2,
           order_delete_locked_until = CASE WHEN $2 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END
         WHERE id = $1`, [ctx.user.userId, count],
      );
      return { kind: count >= 5 ? "locked" : "password" } as const;
    }
    await client.query(
      "UPDATE users SET order_delete_attempts = 0, order_delete_locked_until = NULL WHERE id = $1",
      [ctx.user.userId],
    );

    const { rows: orders } = await client.query<{ id: string; active_bill: boolean }>(
      `SELECT id, is_table_bill AND status <> 'cancelled' AND (paid_at IS NULL OR status <> 'delivered') AS active_bill
       FROM orders WHERE business_id = $1 AND ($2::uuid IS NULL OR id = $2) ORDER BY id FOR UPDATE`,
      [ctx.business.id, orderId],
    );
    if (all && orders.length !== body.expectedCount) return { kind: "changed", count: orders.length } as const;
    if (orders.length === 0) return { kind: "missing" } as const;
    if (orders.some(({ active_bill }) => active_bill)) return { kind: "active_bill" } as const;
    const deleted = await client.query<{ session_id: string }>(
      "DELETE FROM orders WHERE business_id = $1 AND id = ANY($2::uuid[]) RETURNING session_id",
      [ctx.business.id, orders.map(({ id }) => id)],
    );
    await client.query(
      `UPDATE sessions s SET step = 'INICIO', selected_product_id = NULL, captured_data = '{}'::jsonb, bot_paused = FALSE
       WHERE s.business_id = $1 AND s.id = ANY($2::uuid[])
         AND s.advisor_requested_at IS NULL AND s.advisor_media_started_at IS NULL
         AND (s.step IN ('ESPERANDO_PAGO', 'ESPERANDO_COMPROBANTE', 'ENTREGADO')
              OR (s.step = 'MODO_HUMANO' AND s.captured_data ? '_receiptOrderId'))
         AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id = s.id AND o.business_id = $1 AND o.status = 'pending')`,
      [ctx.business.id, [...new Set(deleted.rows.map(({ session_id }) => session_id))]],
    );
    return { kind: "deleted", count: deleted.rows.length } as const;
  });
  if (result.kind === "denied") return denied();
  if (result.kind === "password") return NextResponse.json({ error: "La contraseña es incorrecta." }, { status: 401 });
  if (result.kind === "locked") return NextResponse.json({ error: "Demasiados intentos. Vuelve a intentarlo en 15 minutos." }, { status: 429 });
  if (result.kind === "missing") return NextResponse.json({ error: "El pedido ya no está disponible." }, { status: 404 });
  if (result.kind === "changed") return NextResponse.json({ error: "Cambió la cantidad de pedidos. Revisa el nuevo total.", count: result.count }, { status: 409 });
  if (result.kind === "active_bill") return NextResponse.json({ error: "Termina las comandas en curso antes de eliminar estos pedidos." }, { status: 409 });
  return NextResponse.json({ deleted: result.count });
}
