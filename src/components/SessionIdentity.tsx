import { UserRound } from "lucide-react";

export type SessionIdentityDetails = { name: string; role: string };

export default function SessionIdentity({ name, role }: SessionIdentityDetails) {
  return (
    <div role="group" aria-label="Sesión activa" className="inline-flex max-w-full items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5">
      <UserRound className="size-4 shrink-0 text-emerald-300" aria-hidden="true" />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="text-sm font-semibold text-white">{name}</p>
        <p className="text-xs text-slate-300">{role}</p>
      </div>
    </div>
  );
}
