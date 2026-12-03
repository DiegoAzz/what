import { orderTrackingIdPattern } from "@/lib/order-ready";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!orderTrackingIdPattern.test(id)) return new Response(null, { status: 404 });
  const orderPath = `/pedido/${id.toLowerCase()}`;
  return new Response(JSON.stringify({
    id: orderPath,
    start_url: orderPath,
    scope: "/pedido/",
    name: "Seguimiento de tu pedido",
    short_name: "Mi pedido",
    lang: "es",
    display: "standalone",
    theme_color: "#020617",
    background_color: "#020617",
    icons: [192, 512].map((size) => ({
      src: `/tienda-icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  }), { headers: { "Content-Type": "application/manifest+json" } });
}
