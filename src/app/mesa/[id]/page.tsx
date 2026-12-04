import { redirect } from "next/navigation";
import TableMenu from "@/components/TableMenu";
import { getSessionUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { tableIdPattern } from "@/lib/restaurant-table";
import { staffModules } from "@/lib/staff-modules";
import { activeDiningStaff } from "@/lib/tenant";

export default async function TablePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ comanda?: string; nueva?: string }>;
}) {
  const { id } = await params;
  const user = await getSessionUser();
  if (user?.role === "staff" && tableIdPattern.test(id)) {
    const staff = await activeDiningStaff(user.userId);
    if (staff) {
      const table = await query("SELECT 1 FROM restaurant_tables WHERE id = $1 AND business_id = $2", [id, staff.id]);
      if (table.rowCount) redirect(staffModules[staff.staffModule].href);
    }
  }
  const { comanda, nueva } = await searchParams;
  const bill = typeof comanda === "string" && tableIdPattern.test(comanda) ? comanda : "";
  return <TableMenu key={`${id}:${bill}:${nueva}`} tableId={id} initialBillId={bill} startFresh={nueva === "1"} />;
}
