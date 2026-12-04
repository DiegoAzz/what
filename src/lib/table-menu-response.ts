import { after, NextResponse } from "next/server";
import { tableOrderCancellationCookie, tableOrderCancellationCookieOptions } from "./order-customer-cancellation";
import { notifyOrderCreated } from "./panel-push";
import { tableIdPattern } from "./restaurant-table";
import { readStaffOpenBill } from "./staff-table-draft-server";
import { readTableMenu, submitTableMenuRound, type StaffOrder } from "./table-menu-server";

const privateResponse = { headers: { "Cache-Control": "private, no-store" } };
const unavailable = () => failure("Esta mesa no está disponible para recibir pedidos.", 404);

function failure(error: string, status: number, code?: string) {
  return NextResponse.json({ error, code }, { status, ...privateResponse });
}

export async function tableMenuGet(tableId: string, businessId?: string) {
  if (!tableIdPattern.test(tableId)) return unavailable();
  const menu = await readTableMenu(tableId, businessId);
  if (!menu) return unavailable();
  return NextResponse.json(businessId ? { ...menu, openBill: await readStaffOpenBill(tableId, businessId) } : menu, privateResponse);
}

export async function tableMenuPost(tableId: string, request: Request, staff?: StaffOrder) {
  if (!tableIdPattern.test(tableId)) return unavailable();
  const result = await submitTableMenuRound(tableId, request, staff);
  if (result.kind === "unavailable") return unavailable();
  if (result.kind === "invalid") return failure(result.error, result.status);
  if (result.kind === "closed") {
    return failure("La comanda ya se cerró. Revisa la cuenta antes de empezar otra.", 409, "BILL_CLOSED");
  }
  if (result.kind === "conflict") return failure("Vuelve a revisar el pedido antes de enviarlo.", 409);
  if (result.kind === "draft_changed") return failure("El borrador cambió o ya se envió. Actualiza la mesa para ver el pedido.", 409, "DRAFT_CHANGED");
  if (result.kind === "changed") {
    return failure("Cambió el precio, las opciones o la disponibilidad. Revisa el carrito actualizado y vuelve a enviarlo.", 409);
  }
  if (result.kind === "created" && !result.table.demo_profile) {
    after(async () => {
      await notifyOrderCreated(result.table.business_id, result.orderId, result.table.name, "round")
        .catch(() => console.error("[Aviso de pedido en mesa] No se pudo enviar el aviso"));
    });
  }
  const response = NextResponse.json(staff ? { orderId: result.orderId } : { orderId: result.orderId, total: result.total }, {
    status: result.kind === "created" ? 201 : 200, ...privateResponse,
  });
  if (!staff) {
    const options = tableOrderCancellationCookieOptions(result.orderId);
    response.cookies.set(tableOrderCancellationCookie(result.orderId), result.requestId,
      result.isBill ? { ...options, maxAge: 12 * 60 * 60 } : options);
  }
  return response;
}
