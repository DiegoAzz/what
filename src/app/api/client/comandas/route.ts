import { after, NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { tableIdPattern } from "@/lib/restaurant-table";
import { tablePaymentLabels, type TableBillAllocation, type TablePaymentMethod, type TableRoundStatus } from "@/lib/table-bills";
import { advanceTableRound, collectTableBill, lockTableBill, readTableBills } from "@/lib/table-bills-server";
import { requireClientBusiness } from "@/lib/tenant";
import { notifyOrderReady } from "@/lib/order-ready-push";

const privateResponse = { headers: { "Cache-Control": "private, no-store" } };
const forbidden = () => NextResponse.json({ error: "No autorizado." }, { status: 403, ...privateResponse });
const invalid = () => NextResponse.json({ error: "Revisa los datos de la comanda." }, { status: 400, ...privateResponse });
const nextRoundStatuses = ["preparing", "ready", "delivered", "cancelled"];

function uuid(value: unknown): value is string {
  return typeof value === "string" && tableIdPattern.test(value);
}

function readAllocation(input: unknown): input is TableBillAllocation {
  if (!input || typeof input !== "object") return false;
  const { lineId, quantity } = input as Partial<TableBillAllocation>;
  return typeof lineId === "string" && lineId.length <= 43 && typeof quantity === "number" && Number.isInteger(quantity) && quantity > 0;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const requested = params.get("businessId");
  if (requested && !uuid(requested)) return invalid();
  const ctx = await requireClientBusiness(requested);
  if (!ctx || (requested && ctx.business.id !== requested) || !ctx.business.enable_physical) return forbidden();
  const focus = params.get("orderId");
  if (focus && !uuid(focus)) return invalid();
  const bills = await readTableBills(ctx.business.id, params.get("view") === "closed", focus);
  return NextResponse.json({ bills }, privateResponse);
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json") || Number(request.headers.get("content-length")) > 100000) return invalid();
  const body = await request.json().catch(() => null);
  if (!uuid(body?.orderId) || (body.businessId !== undefined && !uuid(body.businessId))) return invalid();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx || (body.businessId && ctx.business.id !== body.businessId) || !ctx.business.enable_physical) return forbidden();

  const { orderId, roundId, status, requestId, revision, method, allocations } = body;
  const payer = typeof body.payer === "string" ? body.payer.trim() : "";
  const paying = body.action === "collect";
  if (paying) {
    if (!uuid(requestId) || !Number.isInteger(revision) || revision < 1 ||
        typeof method !== "string" || !Object.hasOwn(tablePaymentLabels, method) || payer.length > 80 || payer.includes("\0") ||
        (allocations !== null && (!payer || !Array.isArray(allocations) || !allocations.length || !allocations.every(readAllocation)))) return invalid();
  } else if (body.action !== "round" || !uuid(roundId) || !nextRoundStatuses.includes(status)) return invalid();

  const updated = await withTransaction(async (client) => {
    const bill = await lockTableBill(client, ctx.business.id, orderId);
    if (!bill) return null;
    return paying ? collectTableBill(client, bill, { requestId: requestId.toLowerCase(), revision, payer: payer || null, method: method as TablePaymentMethod, allocations })
      : advanceTableRound(client, ctx.business.id, bill, roundId, status as TableRoundStatus);
  });
  if (updated === null) return NextResponse.json({ error: "Comanda no encontrada." }, { status: 404, ...privateResponse });
  if (!updated) return NextResponse.json({ error: "La comanda cambió. Revisa las tandas y el saldo antes de continuar." }, { status: 409, ...privateResponse });
  if (!paying && status === "ready") after(async () => {
    const ready = await query("SELECT 1 FROM orders WHERE id = $1 AND status = 'ready'", [orderId]);
    if (ready.rowCount) await notifyOrderReady(orderId, "dine_in").catch(() => undefined);
  });
  return NextResponse.json({ ok: true }, privateResponse);
}
