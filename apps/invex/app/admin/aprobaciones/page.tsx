import { ClipboardCheck, LogOut, ShieldCheck } from "lucide-react";
import { InvexApprovalQueue } from "@/components/admin/invex-approval-queue";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { listInvexRegistrationRequests, logoutInvexPlatformAdmin } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function InvexApprovalsPage() {
  await requireInvexPlatformAdmin();
  const requests = await listInvexRegistrationRequests();

  return (
    <main className="mx-auto min-h-screen w-full max-w-[1320px] px-4 pb-12 pt-6 sm:px-6 sm:pt-10 lg:px-10">
      <header className="mb-7 flex flex-col gap-5 sm:mb-9 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-brand"><ShieldCheck className="size-4" /> PANEL DE KR SYSTEM</div>
          <h1 className="text-[30px] font-semibold tracking-tight sm:text-[38px]">Solicitudes de acceso</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">Revisa las empresas registradas en Invex y decide cuándo pueden acceder a su espacio independiente.</p>
        </div>
        <div className="flex w-fit items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm shadow-sm">
            <span className="grid size-8 place-items-center rounded-xl bg-brand/10 text-brand"><ClipboardCheck className="size-4" /></span>
            <span><strong className="block text-base leading-5 tabular">{requests.length}</strong><span className="text-[11px] text-ink-muted">pendientes</span></span>
          </div>
          <form action={logoutInvexPlatformAdmin}>
            <button className="inline-flex h-12 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-xs font-medium text-ink-muted transition hover:bg-surface-soft hover:text-ink"><LogOut className="size-4" />Salir</button>
          </form>
        </div>
      </header>
      <InvexApprovalQueue requests={requests} />
    </main>
  );
}
