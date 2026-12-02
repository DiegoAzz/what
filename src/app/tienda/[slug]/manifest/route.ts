import { storefrontBusiness } from "@/lib/storefront-server";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business) return new Response(null, { status: 404 });
  const url = `/tienda/${encodeURIComponent(slug)}`;
  return new Response(JSON.stringify({
    id: url,
    name: business.name,
    short_name: business.name.slice(0, 24),
    lang: "es",
    start_url: url,
    scope: url,
    display: "standalone",
    background_color: "#f4f2ee",
    theme_color: "#172c3a",
    icons: [192, 512].map((size) => ({
      src: `/tienda-icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  }), { headers: { "Content-Type": "application/manifest+json" } });
}
