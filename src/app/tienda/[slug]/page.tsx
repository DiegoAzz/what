import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import Storefront from "@/components/Storefront";
import { storefrontBusiness } from "@/lib/storefront-server";
import { query } from "@/lib/db";

type Props = { params: Promise<{ slug: string }> };

export const viewport: Viewport = { themeColor: "#172c3a", viewportFit: "cover", interactiveWidget: "resizes-content" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business) notFound();
  return {
    title: business.name,
    description: `Pide y conversa directamente con ${business.name}.`,
    manifest: `/tienda/${encodeURIComponent(slug)}/manifest`,
    appleWebApp: { capable: true, title: business.name },
    icons: { apple: "/tienda-icon-192.png" },
    robots: { index: false },
  };
}

export default async function StorefrontPage({ params }: Props) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business) notFound();
  const activeTables = business.enable_physical && !business.demo_profile &&
    await query("SELECT 1 FROM restaurant_tables WHERE business_id = $1 AND active LIMIT 1", [business.id]);
  return <Storefront key={slug} slug={slug} name={business.name} currency={business.currency ?? "COP"} demo={Boolean(business.demo_profile)}
    reservationsEnabled={Boolean(activeTables && activeTables.rowCount)} />;
}
