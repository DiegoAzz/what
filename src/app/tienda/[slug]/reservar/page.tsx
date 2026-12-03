import { notFound } from "next/navigation";
import TableReservationForm from "@/components/TableReservationForm";
import { storefrontBusiness } from "@/lib/storefront-server";

export default async function ReserveTablePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business?.enable_physical || business.demo_profile) notFound();
  return <TableReservationForm slug={business.slug} name={business.name} />;
}
