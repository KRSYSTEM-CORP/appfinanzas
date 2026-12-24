import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Boxes, ShieldCheck } from "lucide-react";
import { InvexLogo } from "@/components/invex-logo";
import { LoginForm } from "@/components/login-form";
import { getSession } from "@/lib/auth";
import { getInvexPlatformAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getInvexPlatformAdmin()) redirect("/admin/aprobaciones");
  const session = await getSession();
  if (session) redirect("/");

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas px-4 py-8 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -left-40 -top-44 size-[520px] rounded-full border border-line/70" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-72 -right-32 size-[560px] rounded-full border border-line/70" />
      <div className="relative z-10 grid w-full max-w-[960px] overflow-hidden rounded-[30px] border border-line bg-surface shadow-card lg:grid-cols-[.9fr_1fr]">
        <section className="hidden flex-col justify-between bg-brand-deep p-10 text-white lg:flex">
          <div><InvexLogo inverse /><p className="mt-2 text-[10px] font-medium tracking-[.16em] text-white/60">INVENTARIO Y MOVIMIENTOS</p></div>
          <div className="max-w-[340px] pb-5">
            <span className="mb-5 grid size-12 place-items-center rounded-2xl border border-white/20 bg-white/10"><Boxes className="size-5" /></span>
            <h1 className="text-[32px] font-semibold leading-[1.12] tracking-tight">Una vista clara<br />de cada existencia.</h1>
            <p className="mt-4 text-sm leading-6 text-white/70">Tu almacén, tus órdenes y tus datos viven en un espacio propio.</p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-white/65"><ShieldCheck className="size-4" />Acceso por empresa y perfil</div>
        </section>

        <section className="px-6 py-8 sm:px-10 sm:py-12">
          <div className="mb-8 lg:hidden"><InvexLogo compact /><p className="mt-1.5 text-[9px] font-medium tracking-[.14em] text-ink-muted">INVENTARIO Y MOVIMIENTOS</p></div>
          <LoginForm />
          <p className="mt-6 text-center text-xs leading-5 text-ink-muted">
            ¿Tu empresa aún no tiene cuenta de Invex?{" "}
            <Link href="/registro" className="font-medium text-brand underline underline-offset-4">Regístrala aquí</Link>.
            {" "}El acceso requiere aprobación de KR System.
          </p>
          <div className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-ink-muted"><ShieldCheck className="size-3.5" />Cuenta y datos independientes de KR POS</div>
          <p className="mt-8 text-center text-[10px] text-ink-muted/80">Invex mantiene sus cuentas y operaciones por separado <ArrowRight className="mx-1 inline size-3" /> cada solicitud requiere aprobación</p>
        </section>
      </div>
    </main>
  );
}
