import TableMenu from "@/components/TableMenu";

export default async function TablePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TableMenu tableId={id} />;
}
