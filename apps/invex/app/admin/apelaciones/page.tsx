import Link from "next/link";
import { PlatformShell } from "@/components/app-shell";
import { AppealReview } from "@/components/admin/appeal-review";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { withPlatformAdmin } from "@/lib/db-context";
import { decodeApprovalCursor, encodeApprovalCursor } from "@/lib/approval-history-cursor";
import { APPEAL_DIRECTORY_FILTERS, appealDirectoryFilter, appealDirectoryStatus } from "@/lib/appeal-directory";

export const dynamic = "force-dynamic";
const date = new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Caracas" });

export default async function AppealsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireInvexPlatformAdmin();
  const params = await searchParams;
  const state = appealDirectoryFilter(params.estado);
  const cursor = decodeApprovalCursor(typeof params.cursor === "string" ? params.cursor : undefined);
  const result = await withPlatformAdmin(admin.id, async (tx) => {
    const [rows, ...counts] = await Promise.all([tx.invexAccessAppeal.findMany({ where: {
      status: appealDirectoryStatus(state),
      ...(cursor ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] } : {}),
    }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 26,
      select: { id: true, companyId: true, userId: true, kind: true, status: true, reason: true,
        createdAt: true, reviewedAt: true, decisionReason: true } }),
      ...APPEAL_DIRECTORY_FILTERS.map((filter) => tx.invexAccessAppeal.count({ where: { status: filter.status } })),
    ]);
    const page = rows.slice(0, 25);
    const companies = await tx.company.findMany({ where: { id: { in: page.map((row) => row.companyId) } }, select: { id: true, name: true } });
    const users = await tx.user.findMany({ where: { id: { in: page.map((row) => row.userId) } }, select: { id: true, email: true } });
    const last = page.at(-1);
    return { counts, rows: page.map((row) => ({ ...row, companyName: companies.find((c) => c.id === row.companyId)?.name ?? "Empresa",
      email: users.find((u) => u.id === row.userId)?.email ?? "No disponible", date: date.format(row.createdAt) })),
      next: rows.length > 25 && last ? encodeApprovalCursor(last.createdAt, last.id) : null };
  });
  return <PlatformShell admin={admin}>
    <header className="mb-5"><h1 className="invex-page-title">Apelaciones de acceso</h1>
      <p className="mt-1 text-sm text-ink-muted">Revisa las solicitudes de recuperación de empresas y cuentas.</p></header>
    <nav aria-label="Filtrar apelaciones" className="mb-4 flex flex-wrap gap-2">
      {APPEAL_DIRECTORY_FILTERS.map((filter, index) => <Link key={filter.key}
        href={`/admin/apelaciones?estado=${filter.key}`} aria-current={state === filter.key ? "page" : undefined}
        className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-semibold ${state === filter.key
          ? "border-brand bg-brand text-white" : "border-line bg-surface text-ink-muted hover:border-brand"}`}>
        {filter.label} <span className="tabular">{result.counts[index]}</span>
      </Link>)}
      {state === "resueltas" && <Link href="/admin/apelaciones?estado=resueltas" aria-current="page"
        className="inline-flex min-h-10 items-center rounded-xl border border-brand bg-brand px-3 text-xs font-semibold text-white">Resueltas</Link>}
    </nav>
    {result.rows.length ? <div className="space-y-4">{result.rows.map((row) => <article key={row.id} className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="text-lg font-semibold">{row.companyName}</h2>
          <p className="break-all text-sm text-ink-muted">{row.email} · {row.kind === "COMPANY" ? "Empresa" : "Cuenta individual"}</p></div>
        <span className="rounded-full bg-brand/10 px-3 py-1 text-xs text-brand">{row.status === "PENDING" ? "Pendiente" : row.status === "APPROVED" ? "Aprobada" : "Rechazada"}</span>
      </div>
      <p className="mt-2 text-xs text-ink-muted">{row.date}{row.reviewedAt ? ` · Revisada ${date.format(row.reviewedAt)}` : ""}</p>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm">{row.reason}</p>
      {row.status === "PENDING" ? <AppealReview id={row.id} /> :
        <p className="mt-3 text-sm text-ink-muted">Respuesta de KR System · {row.decisionReason}</p>}
    </article>)}</div> : <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">No hay apelaciones en esta vista.</p>}
    {params.cursor && <Link href={`/admin/apelaciones?estado=${state}`} className="mt-4 mr-4 inline-block text-sm font-semibold text-brand">Volver al inicio</Link>}
    {result.next && <Link className="mt-4 inline-block text-sm font-semibold text-brand"
      href={`/admin/apelaciones?${new URLSearchParams({ estado: state, cursor: result.next })}`}>Ver más</Link>}
  </PlatformShell>;
}
