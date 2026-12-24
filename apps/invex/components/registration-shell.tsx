import type { ReactNode } from "react";
import { ClipboardList } from "lucide-react";
import { AuthVisual } from "@/components/auth-visual";
import { InvexLogo } from "@/components/invex-logo";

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
        <AuthVisual />

        <section className="min-w-0 px-5 py-7 sm:px-10 sm:py-10 lg:px-12 lg:py-12">
          <div className="mb-7 lg:hidden">
            <InvexLogo compact />
            <p className="mt-1.5 text-[9px] font-medium tracking-[.14em] text-ink-muted">INVENTARIO Y MOVIMIENTOS</p>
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
