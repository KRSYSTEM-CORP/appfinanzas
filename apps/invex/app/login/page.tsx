import { redirect } from "next/navigation";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { AuthVisual } from "@/components/auth-visual";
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
      <div className="relative z-10 grid w-full max-w-[1080px] overflow-hidden rounded-[30px] border border-line bg-surface shadow-card lg:min-h-[650px] lg:grid-cols-[.9fr_1fr]">
        <AuthVisual />

        <section className="flex flex-col justify-center px-6 py-8 sm:px-10 sm:py-12">
          <div className="mb-8 lg:hidden"><InvexLogo compact /><p className="mt-1.5 text-[9px] font-medium tracking-[.14em] text-ink-muted">INVENTARIO Y MOVIMIENTOS</p></div>
          <LoginForm />
          <p className="mt-6 text-center text-xs leading-5 text-ink-muted">
            ¿Tu empresa aún no tiene cuenta de Invex?{" "}
            <Link href="/registro" className="font-medium text-brand underline underline-offset-4">Regístrala aquí</Link>.
            {" "}El acceso requiere aprobación de KR System.
          </p>
          <div className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-ink-muted"><ShieldCheck className="size-3.5" />Cuenta y datos independientes de KR POS</div>
        </section>
      </div>
    </main>
  );
}
