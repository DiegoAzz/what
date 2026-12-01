import path from "path";

export function getUploadRoot(): string {
  return process.env.UPLOAD_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads");
}

export const ALLOWED_EXTENSIONS: Record<string, { mime: string; kind: "image" | "pdf"; maxBytes: number }> = {
  ".jpg": { mime: "image/jpeg", kind: "image", maxBytes: 5 * 1024 * 1024 },
  ".jpeg": { mime: "image/jpeg", kind: "image", maxBytes: 5 * 1024 * 1024 },
  ".png": { mime: "image/png", kind: "image", maxBytes: 5 * 1024 * 1024 },
  ".webp": { mime: "image/webp", kind: "image", maxBytes: 5 * 1024 * 1024 },
  ".pdf": { mime: "application/pdf", kind: "pdf", maxBytes: 25 * 1024 * 1024 },
};

export function resolveSafeUploadPath(businessId: string, filename: string): string | null {
  if (!/^[a-zA-Z0-9-]+$/.test(businessId)) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;

  const root = path.resolve(/*turbopackIgnore: true*/ getUploadRoot());
  const target = path.resolve(/*turbopackIgnore: true*/ root, businessId, filename);
  if (!target.startsWith(root + path.sep)) return null;
  return target;
}
