import type { OrderFulfillment } from "./order-fulfillment";

export type KitchenTicket = {
  orderId: string;
  roundId: string | null;
  roundNumber: number | null;
  tableName: string | null;
  fulfillment: OrderFulfillment | null;
  observations: string | null;
  status: "pending" | "paid" | "preparing";
  items: string[];
};

export type DriverDelivery = {
  id: string;
  name: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  total: string;
  currency: string;
  cashDue: boolean;
};
