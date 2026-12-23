import type { ReactNode } from "react";
import { BadgeCheck, Boxes, ClipboardList, ShieldCheck } from "lucide-react";
import { InvexLogo, InvexMark } from "@/components/invex-logo";

export function RegistrationShell({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-6 sm:px-6 sm:py-10">
      <div className="grid w-full max-w-[1080px] overflow-hidden rounded-[28px] border border-line bg-surface shadow-card lg:min-h-[680px] lg:grid-cols-[.82fr_1.18fr]">
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-brand-deep p-10 text-white lg:flex">
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-48 size-[430px] rounded-full border border-white/10" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-32 size-[280px] rounded-full border border-white/10" />
          <div className="relative">
            <span className="inline-flex items-center gap-2.5">
              <InvexMark className="size-11 shrink-0 text-white" />
              <span className="text-base font-semibold tracking-[0.1em] text-white">INVEX</span>
            </span>
            <p className="mt-2 pl-[54px] text-[10px] font-medium tracking-[.16em] text-white/60">INVENTARIO Y MOVIMIENTOS</p>
          </div>

          <div className="relative max-w-[340px] py-12">
            <span className="mb-5 grid size-12 place-items-center rounded-2xl border border-white/20 bg-white/10">
              <Boxes className="size-5" />
            </span>
            <p className="text-[32px] font-semibold leading-[1.12] tracking-tight">Tu inventario,<br />en orden.</p>
            <p className="mt-4 text-sm leading-6 text-white/70">Registra las entradas y salidas de mercancía y consulta el historial de tu empresa.</p>
          </div>

          <div className="relative space-y-3 text-[11px] text-white/70">
            <p className="flex items-center gap-2"><ShieldCheck className="size-4 shrink-0" />Cada empresa tiene acceso aislado</p>
            <p className="flex items-center gap-2"><BadgeCheck className="size-4 shrink-0" />KR System revisa cada solicitud</p>
          </div>
        </aside>

        <section className="min-w-0 px-5 py-7 sm:px-10 sm:py-10 lg:px-12 lg:py-12">
          <div className="mb-7 lg:hidden">
            <InvexLogo compact />
            <p className="mt-1.5 pl-[47px] text-[9px] font-medium tracking-[.14em] text-ink-muted">INVENTARIO Y MOVIMIENTOS</p>
          </div>
          <div className="mb-7 flex items-start gap-3">
            <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-brand/8 text-brand">
              <ClipboardList className="size-[18px]" />
            </span>
            <div>
              <p className="text-xs font-medium text-ink-muted">{eyebrow}</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[27px]">{title}</h1>
              <p className="mt-1.5 max-w-[520px] text-sm leading-6 text-ink-muted">{description}</p>
            </div>
          </div>
          {children}
        </section>
      </div>
    </main>
  );
}
