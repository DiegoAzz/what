const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function receiptReviewUrl(orderId?: string, businessId?: string): string | undefined {
  if (typeof orderId !== "string" || !uuid.test(orderId)) return;
  if (typeof businessId !== "string" || !uuid.test(businessId)) return;
  return `/dashboard/comprobantes/${orderId}?businessId=${businessId}`;
}
