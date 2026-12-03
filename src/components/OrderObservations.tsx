export default function OrderObservations({ note }: { note?: string | null }) {
  if (!note) return null;

  return (
    <div className="mt-2 max-w-sm rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-2 text-xs text-amber-100">
      <p className="font-semibold text-amber-300">Observaciones del pedido</p>
      <p className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{note}</p>
    </div>
  );
}
