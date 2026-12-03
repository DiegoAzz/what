"use client";

import { digitalDeliveryKinds, isDigitalDeliveryKind, maxDigitalFileMB, maxLicenseLength, type DigitalDeliveryKind } from "@/lib/digital-delivery";

export type DigitalProductDraft = {
  kind: DigitalDeliveryKind;
  source: "link" | "file";
  url: string;
  license: string;
  filename: string;
  file: File | null;
};

export const emptyDigitalProduct: DigitalProductDraft = {
  kind: "link", source: "link", url: "", license: "", filename: "", file: null,
};

const inputClass = "mt-1 block min-h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100";

export default function DigitalProductFields({ value, onChange }: {
  value: DigitalProductDraft;
  onChange: (value: DigitalProductDraft) => void;
}) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-slate-700 px-3 pb-3 sm:px-4">
      <legend className="px-1 font-semibold text-slate-200">Entrega digital</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-slate-400">
          Tipo de entrega
          <select value={value.kind} onChange={(event) => {
            const kind = event.target.value;
            if (!isDigitalDeliveryKind(kind)) return;
            onChange({ ...emptyDigitalProduct, kind, source: kind === "pdf" || kind === "file" ? "file" : "link" });
          }} className={inputClass}>
            {Object.entries(digitalDeliveryKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
        {value.kind !== "license" && value.kind !== "link" && (
          <label className="min-w-0 text-slate-400">
            Origen de la entrega
            <select value={value.source} onChange={(event) => onChange({ ...value, source: event.target.value === "file" ? "file" : "link", file: null })}
              className={inputClass}>
              <option value="file">Subir archivo</option>
              <option value="link">Usar enlace</option>
            </select>
          </label>
        )}
      </div>
      {value.kind === "license" ? (
        <label className="block text-slate-400">
          Código de licencia
          <textarea required rows={2} maxLength={maxLicenseLength} autoComplete="off" spellCheck={false} value={value.license}
            onChange={(event) => onChange({ ...value, license: event.target.value })} className={inputClass} />
          <span className="mt-1 block">El código se entrega a cada comprador después del pago.</span>
        </label>
      ) : value.source === "file" ? (
        <label className="block text-slate-400">
          Archivo para entregar
          <input key={value.kind} type="file" required={!value.filename} accept={value.kind === "pdf" ? ".pdf" : value.kind === "video" ? ".mp4,.webm" : undefined}
            onChange={(event) => onChange({ ...value, file: event.target.files?.[0] ?? null })} className={inputClass} />
          <span className="mt-1 block break-words">
            {value.filename && !value.file ? `Archivo guardado: ${value.filename}. Puedes reemplazarlo aquí.` :
              `${value.kind === "video" ? "MP4 o WebM. " : ""}Hasta ${maxDigitalFileMB} MB. El archivo se sube al guardar el producto.`}
          </span>
        </label>
      ) : (
        <label className="block text-slate-400">
          Enlace de entrega
          <input type="url" required maxLength={2048} value={value.url} onChange={(event) => onChange({ ...value, url: event.target.value })}
            placeholder="https://…" className={inputClass} />
          <span className="mt-1 block">Si usas Drive u otro servicio externo, habilita el acceso para tus compradores allí.</span>
        </label>
      )}
    </fieldset>
  );
}
