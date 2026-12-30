import Link from "next/link";
import { Building2, ChevronRight, Search } from "lucide-react";
import { PlatformShell } from "@/components/app-shell";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { listInvexCompanies } from "@/lib/company-admin-data";
import { COMPANY_STATUS_LABELS, companyStatus } from "@/lib/company-status";

export const dynamic = "force-dynamic";

export default async function CompaniesPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[]; cursor?: string | string[] }>;
}) {
  const admin = await requireInvexPlatformAdmin();
  const params = await searchParams;
  const result = await listInvexCompanies({
    query: typeof params.q === "string" ? params.q : undefined,
    status: typeof params.status === "string" ? params.status : undefined,
    cursor: typeof params.cursor === "string" ? params.cursor : undefined,
  });
  const next = new URLSearchParams();
  if (result.query) next.set("q", result.query);
  if (result.status) next.set("status", result.status);
  if (result.nextCursor) next.set("cursor", result.nextCursor);
  return <PlatformShell admin={admin}>
    <header className="mb-5"><h1 className="invex-page-title">Empresas</h1>
      <p className="mt-1 text-sm text-ink-muted">Consulta contactos, accesos e historial de cada empresa.</p></header>
    <form method="get" className="mb-5 flex flex-wrap items-center gap-2">
      <label className="relative min-w-0 flex-[1_1_14rem]"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
        <span className="sr-only">Buscar empresa o contacto</span>
        <input name="q" type="search" maxLength={120} defaultValue={result.query} placeholder="Empresa, contacto o correo" className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm" /></label>
      <label className="min-w-0 max-w-full"><span className="sr-only">Estado</span><select name="status" defaultValue={result.status} className="h-11 w-full max-w-full rounded-xl border border-line bg-surface px-3 text-sm">
        <option value="">Todos los estados</option>
        {Object.entries(COMPANY_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <button className="h-11 rounded-xl bg-brand px-4 text-sm font-semibold text-white">Buscar</button>
      {(result.query || result.status) && <Link href="/admin/empresas" className="px-2 text-sm font-semibold text-brand">Limpiar</Link>}
    </form>
    <div className="grid gap-3 lg:grid-cols-2">
      {result.entries.map((company) => <Link key={company.id} href={`/admin/empresas/${company.id}`}
        className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-sm transition hover:border-brand">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Building2 size={20} /></span>
        <span className="min-w-0 flex-1"><strong className="block break-words font-semibold">{company.name}</strong>
          <span className="mt-1 block break-words text-xs text-ink-muted">{company.contactName || company.contactEmail || "Contacto no indicado"}</span>
          <span className="mt-2 inline-block rounded-full bg-brand/10 px-2.5 py-1 text-xs font-semibold text-brand">{companyStatus(company.status)}</span></span>
        <ChevronRight size={18} className="shrink-0 text-ink-muted" />
      </Link>)}
    </div>
    {!result.entries.length && <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">No encontramos empresas con estos filtros.</p>}
    {result.nextCursor && <Link href={`/admin/empresas?${next}`} className="mt-5 inline-flex rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-brand">Ver más empresas</Link>}
    {params.cursor && <Link href={`/admin/empresas?${new URLSearchParams({ q: result.query, status: result.status })}`} className="mt-5 ml-3 inline-block text-sm font-semibold text-brand">Volver al inicio</Link>}
  </PlatformShell>;
}
