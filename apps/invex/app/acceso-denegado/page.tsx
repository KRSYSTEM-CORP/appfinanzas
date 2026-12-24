import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldX } from "lucide-react";
import { InvexLogo } from "@/components/invex-logo";
import { logout } from "@/lib/actions";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AccessDeniedPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-8">
      <section className="w-full max-w-md rounded-[28px] border border-line bg-surface p-7 shadow-card sm:p-9">
        <InvexLogo compact />
        <span className="mt-10 grid size-12 place-items-center rounded-2xl bg-amber/10 text-amber"><ShieldX className="size-5" /></span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">Tu cuenta no tiene este permiso</h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">Solicita al administrador de tu empresa que autorice este módulo en Invex.</p>
        <div className="mt-7 flex flex-col gap-2 sm:flex-row">
          <Link href="/" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm font-medium hover:bg-surface-soft"><ArrowLeft className="size-4" />Volver a Invex</Link>
          <form action={logout} className="flex-1"><button className="h-11 w-full rounded-xl bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-deep">Cerrar sesión</button></form>
        </div>
      </section>
    </main>
  );
}
