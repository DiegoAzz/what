import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { ALLOWED_EXTENSIONS, resolveSafeUploadPath } from "@/lib/uploads";

export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await context.params;
  if (!segments || segments.length !== 2) {
    return new NextResponse("Not found", { status: 404 });
  }

  const [businessId, filename] = segments;
  const fullPath = resolveSafeUploadPath(businessId, filename);
  if (!fullPath) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const ext = path.extname(filename).toLowerCase();
  const rule = ALLOWED_EXTENSIONS[ext];
  if (!rule) {
    return new NextResponse("Unsupported", { status: 400 });
  }

  try {
    const data = await fs.readFile(fullPath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": rule.mime,
        "Cache-Control": "public, max-age=86400",
        "Content-Disposition": `inline; filename="${filename}"`,
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
