import { tableMenuGet, tableMenuPost } from "@/lib/table-menu-response";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  return tableMenuGet((await params).id);
}

export async function POST(request: Request, { params }: Context) {
  return tableMenuPost((await params).id, request);
}
