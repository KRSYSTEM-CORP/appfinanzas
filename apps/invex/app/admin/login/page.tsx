import { ArrowRight, ShieldCheck } from "lucide-react";
import { InvexLogo } from "@/components/invex-logo";
import { AdminLoginForm } from "@/components/admin/admin-login-form";
import { getInvexPlatformAdmin } from "@/lib/admin-auth";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function InvexPlatformAdminLoginPage() {
  if (await getInvexPlatformAdmin()) redirect("/admin/aprobaciones");
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas px-4 py-8 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -left-40 -top-44 size-[520px] rounded-full border border-line/70" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-72 -right-32 size-[560px] rounded-full border border-line/70" />
      <div className="relative z-10 grid w-full max-w-[960px] overflow-hidden rounded-[30px] border border-line bg-surface shadow-card lg:grid-cols-[.9fr_1fr]">
        <section className="hidden flex-col justify-between bg-brand-deep p-10 text-white lg:flex">
          <div><InvexLogo /><p className="mt-2 pl-[54px] text-[10px] font-medium tracking-[.16em] text-white/60">ADMINISTRACIÓN DE INVEX</p></div>
          <div className="max-w-[340px] pb-5">
            <span className="mb-5 grid size-12 place-items-center rounded-2xl border border-white/20 bg-white/10"><ShieldCheck className="size-5" /></span>
            <h1 className="text-[32px] font-semibold leading-[1.12] tracking-tight">Acceso con revisión<br />de cada empresa.</h1>
            <p className="mt-4 text-sm leading-6 text-white/70">Aprueba y administra las solicitudes que se registran directamente en Invex.</p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-white/65"><ShieldCheck className="size-4" />Panel privado de KR System</div>
        </section>

        <section className="px-6 py-8 sm:px-10 sm:py-12">
          <div className="mb-8 lg:hidden"><InvexLogo compact /><p className="mt-1.5 pl-[47px] text-[9px] font-medium tracking-[.14em] text-ink-muted">ADMINISTRACIÓN DE INVEX</p></div>
          <AdminLoginForm />
          <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs leading-5 text-ink-muted"><ShieldCheck className="size-3.5 shrink-0" />Acceso reservado al administrador de KR System</p>
          <p className="mt-8 text-center text-[10px] text-ink-muted/80">INVEX <ArrowRight className="mx-1 inline size-3" /> Administración de plataforma</p>
        </section>
      </div>
    </main>
  );
}
