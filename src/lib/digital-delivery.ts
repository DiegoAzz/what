export const digitalDeliveryKinds = {
  pdf: "PDF",
  link: "Enlace (Drive u otro)",
  video: "Video",
  file: "Archivo descargable",
  license: "Código de licencia",
};

export type DigitalDeliveryKind = keyof typeof digitalDeliveryKinds;
export type DigitalAccess = { token: string; kind: DigitalDeliveryKind };

export const maxDigitalFileMB = 25;
export const maxDigitalFileBytes = maxDigitalFileMB * 1024 * 1024;
export const maxLicenseLength = 2000;

export function isDigitalDeliveryKind(value: unknown): value is DigitalDeliveryKind {
  return typeof value === "string" && Object.hasOwn(digitalDeliveryKinds, value);
}

export function legacyDigitalDeliveryKind(url: string | null): DigitalDeliveryKind {
  return /\.pdf(?:[?#]|$)/i.test(url ?? "") ? "pdf" : "link";
}

export function digitalAccessPath({ token }: DigitalAccess) {
  return `/api/public/entregas/${token}`;
}

export function digitalAccessLabel(kind: DigitalDeliveryKind) {
  switch (kind) {
    case "pdf": return "Descargar PDF";
    case "file": return "Descargar archivo";
    case "video": return "Ver video";
    case "license": return "Ver licencia";
    case "link": return "Abrir enlace";
  }
}
