export const orderPurgeConfirmation = "VACIAR PEDIDOS";

export type OrderDeletionTarget = { scope: "order"; id: string } | { scope: "all"; count: number };
