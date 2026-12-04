import type { CartItem } from "./order-items";
import type { TableRoundStatus } from "./table-bills";

export type StaffDraftState = {
  version: number;
  draft: { billId: string | null; items: CartItem[]; observations: string } | null;
};

export type StaffOpenBill = {
  id: string;
  requested: boolean;
  rounds: { id: string; status: TableRoundStatus; items: string[]; observations: string | null }[];
};

export type StaffDiningTable = {
  id: string;
  name: string;
  billId: string | null;
  requested: boolean;
  hasDraft: boolean;
  attended: boolean;
};
