import { ClipboardCheck } from "lucide-react";
import { PlatformShell } from "@/components/app-shell";
import { InvexApprovalQueue } from "@/components/admin/invex-approval-queue";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { listInvexRegistrationRequests } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function InvexApprovalsPage() {
  const admin = await requireInvexPlatformAdmin();
  const requests = await listInvexRegistrationRequests();

  return (
    <PlatformShell admin={admin}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="invex-page-title">Solicitudes de acceso</h1>
        <div className="inline-flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
          <ClipboardCheck className="size-4 text-brand" /><strong className="tabular">{requests.length}</strong><span className="text-xs text-ink-muted">pendientes</span>
        </div>
      </header>
      <InvexApprovalQueue requests={requests} />
    </PlatformShell>
  );
}
