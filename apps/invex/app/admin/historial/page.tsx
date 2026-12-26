import Link from "next/link";
import { Building2, CalendarDays, Mail, Phone, Search, UserRound } from "lucide-react";
import { PlatformShell } from "@/components/app-shell";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { listInvexApprovalHistory } from "@/lib/approval-history";

export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("es-VE", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Caracas",
});

export default async function ApprovalHistoryPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; cursor?: string | string[] }>;
}) {
  const admin = await requireInvexPlatformAdmin();
  const params = await searchParams;
  const history = await listInvexApprovalHistory({
    query: typeof params.q === "string" ? params.q : undefined,
    cursor: typeof params.cursor === "string" ? params.cursor : undefined,
  });
  const nextParams = new URLSearchParams();
  if (history.query) nextParams.set("q", history.query);
  if (history.nextCursor) nextParams.set("cursor", history.nextCursor);

  return <PlatformShell admin={admin}>
    <header className="mb-5">
      <h1 className="invex-page-title">Historial de aprobaciones</h1>
      <p className="mt-1 text-sm text-ink-muted">Empresas aprobadas y contactos registrados en su solicitud.</p>
    </header>
    <form method="get" className="mb-5 flex flex-wrap items-center gap-2">
      <label className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
        <span className="sr-only">Buscar empresa, contacto o correo</span>
        <input name="q" type="search" maxLength={120} defaultValue={history.query} placeholder="Empresa, contacto o correo"
          className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" />
      </label>
      <button className="h-11 rounded-xl bg-brand px-4 text-sm font-semibold text-white">Buscar</button>
      {history.query && <Link href="/admin/historial" className="px-2 text-sm font-semibold text-brand">Limpiar</Link>}
    </form>
    {history.entries.length ? <div className="grid gap-3 lg:grid-cols-2">
      {history.entries.map((entry) => <article key={entry.id} className="min-w-0 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Building2 size={20} /></span>
          <div className="min-w-0">
            <h2 className="break-words text-lg font-semibold">{entry.companyName ?? "Solicitud no disponible"}</h2>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted"><CalendarDays size={14} />{entry.hasApprovalDate ? "Aprobada el " : "Última actualización: "}{dateFormat.format(entry.approvedAt)}</p>
          </div>
        </div>
        <div className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
          <p className="flex items-start gap-2"><UserRound size={16} className="mt-0.5 shrink-0 text-ink-muted" />{entry.contactName || "Contacto no disponible"}</p>
          <p className="flex items-start gap-2"><Mail size={16} className="mt-0.5 shrink-0 text-ink-muted" />
            {entry.email ? <a className="break-all text-brand hover:underline" href={`mailto:${encodeURIComponent(entry.email)}`}>{entry.email}</a> : "Correo no disponible"}</p>
          <p className="flex items-start gap-2"><Phone size={16} className="mt-0.5 shrink-0 text-ink-muted" />
            {entry.phone ? <a className="text-brand hover:underline" href={`tel:${entry.phone.replace(/[^+\d]/g, "")}`}>{entry.phone}</a> : "Teléfono no indicado"}</p>
        </div>
      </article>)}
    </div> : <p className="rounded-2xl border border-line bg-surface p-6 text-sm text-ink-muted">No hay aprobaciones que coincidan con la búsqueda.</p>}
    {history.nextCursor && <div className="mt-5">
      <Link href={`/admin/historial?${nextParams}`} className="inline-flex h-10 items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-brand">Ver aprobaciones anteriores</Link>
    </div>}
    {params.cursor && <Link href={history.query ? `/admin/historial?${new URLSearchParams({ q: history.query })}` : "/admin/historial"} className="mt-4 inline-block text-sm font-semibold text-brand">Volver al inicio del historial</Link>}
  </PlatformShell>;
}
