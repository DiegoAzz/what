import TableMenu from "@/components/TableMenu";
import { tableIdPattern } from "@/lib/restaurant-table";

export default async function TablePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ comanda?: string; nueva?: string }>;
}) {
  const { id } = await params;
  const { comanda, nueva } = await searchParams;
  const bill = typeof comanda === "string" && tableIdPattern.test(comanda) ? comanda : "";
  return <TableMenu key={`${id}:${bill}:${nueva}`} tableId={id} initialBillId={bill} startFresh={nueva === "1"} />;
}
