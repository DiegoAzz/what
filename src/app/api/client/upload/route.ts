import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { requireClientBusiness } from "@/lib/tenant";
import { ALLOWED_EXTENSIONS, getUploadRoot } from "@/lib/uploads";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const businessIdParam = formData.get("businessId")?.toString() || null;
    const ctx = await requireClientBusiness(businessIdParam);
    if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Archivo requerido" }, { status: 400 });
    }

    const ext = path.extname(file.name || "").toLowerCase();
    const rule = ALLOWED_EXTENSIONS[ext];
    if (!rule) {
      return NextResponse.json(
        { error: "Formato no permitido. Usa JPG, PNG, WEBP o PDF." },
        { status: 400 }
      );
    }

    if (file.size > rule.maxBytes) {
      const mb = Math.round(rule.maxBytes / (1024 * 1024));
      return NextResponse.json(
        { error: `El archivo excede el máximo de ${mb} MB.` },
        { status: 400 }
      );
    }

    const businessDir = path.join(getUploadRoot(), ctx.business.id);
    await fs.mkdir(businessDir, { recursive: true });

    const filename = `${crypto.randomUUID()}${ext}`;
    const destPath = path.join(businessDir, filename);
    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(destPath, buffer);

    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
    ).replace(/\/$/, "");
    const url = `${baseUrl}/api/files/${ctx.business.id}/${filename}`;

    return NextResponse.json({ url, kind: rule.kind, filename }, { status: 201 });
  } catch (err) {
    console.error("[Upload Error]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error subiendo archivo" },
      { status: 500 }
    );
  }
}
