"use client";

import { Printer } from "lucide-react";

export default function PrintOrderReceipt() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
    >
      <Printer className="size-4" />
      Imprimir
    </button>
  );
}
