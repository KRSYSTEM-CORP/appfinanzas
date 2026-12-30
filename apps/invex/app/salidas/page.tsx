import Link from "next/link";
import { ArrowUpFromLine, Boxes } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { MobileDispatchPicker } from "@/components/mobile-dispatch-picker";
import { CreateDispatchButton } from "@/components/create-dispatch-button";
import { PageNavigation } from "@/components/page-navigation";
import { dispatchNumberLabel } from "@/lib/dispatch-signature";
import { requireInvexWarehouse } from "@/lib/guards";
import { pageWindow, singleQuery } from "@/lib/pagination";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Caracas" }).format(value);
const PAGE_SIZE = 25;

export default async function DispatchesPage({ searchParams }: { searchParams: Promise<{ escanear?: string | string[]; borrador?: string | string[]; pagina?: string | string[]; borradoresPagina?: string | string[] }> }) {
  const session = await requireInvexWarehouse();
  const raw = await searchParams;
  const params = {
    escanear: singleQuery(raw.escanear),
    borrador: typeof raw.borrador === "string" && raw.borrador.length <= 128 ? singleQuery(raw.borrador) : undefined,
    pagina: raw.pagina,
    borradoresPagina: raw.borradoresPagina,
  };
  if (!session.branchId) return <AppShell session={session} active="/salidas"><p className="text-sm text-ink-muted">Tu perfil necesita una sucursal activa.</p></AppShell>;
  const branchId = session.branchId;
  const data = await withActiveTenant(session, async (tx) => {
    const scope = { companyId: session.companyId, branchId };
    const [confirmedCount, draftCount] = await Promise.all([
      tx.invexDispatch.count({ where: { ...scope, status: "CONFIRMED" } }),
      tx.invexDispatch.count({ where: { ...scope, status: "DRAFT" } }),
    ]);
    const historyPage = pageWindow(params.pagina, confirmedCount, PAGE_SIZE);
    const draftPage = pageWindow(params.borradoresPagina, draftCount, PAGE_SIZE);
    const [allWarehouses, drafts, history] = await Promise.all([
      tx.invexWarehouse.findMany({ where: scope, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true, isActive: true } }),
      tx.invexDispatch.findMany({ where: { ...scope, status: "DRAFT" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: draftPage.skip, take: draftPage.take, select: { id: true, warehouseId: true, sequenceNumber: true, reservedUntil: true } }),
      tx.invexDispatch.findMany({ where: { ...scope, status: "CONFIRMED" }, orderBy: [{ confirmedAt: "desc" }, { sequenceNumber: "desc" }], skip: historyPage.skip, take: historyPage.take,
        select: { id: true, sequenceNumber: true, warehouseId: true, reason: true, confirmedAt: true, createdAt: true, recipientName: true } }),
    ]);
    if (params.escanear === "1" && params.borrador && params.borrador.length <= 128 && !drafts.some((draft) => draft.id === params.borrador)) {
      const preferred = await tx.invexDispatch.findFirst({ where: { ...scope, id: params.borrador, status: "DRAFT" }, select: { id: true, warehouseId: true, sequenceNumber: true, reservedUntil: true } });
      if (preferred) drafts.unshift(preferred);
    }
    return { warehouses: allWarehouses.filter((w) => w.isActive), warehouseNames: new Map(allWarehouses.map((w) => [w.id, w.name])), drafts, history, confirmedCount, draftCount, historyPage, draftPage };
  });
  const now = new Date();
  const pageParams = { escanear: params.escanear === "1" ? "1" : undefined,
    borrador: typeof params.borrador === "string" ? params.borrador.slice(0, 128) : undefined,
    pagina: String(data.historyPage.page), borradoresPagina: String(data.draftPage.page) };
  return <AppShell session={session} active="/salidas">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><h1 className="invex-page-title">Salidas del almacén</h1><CreateDispatchButton warehouseId={data.warehouses[0]?.id} /></div>
    {params.escanear === "1" && <MobileDispatchPicker key={params.borrador ?? "selector"} warehouses={data.warehouses} drafts={data.drafts} preferredId={params.borrador} />}
    <section className="invex-stagger mt-6 grid gap-3 sm:grid-cols-2">
      <Metric label="Salidas preparadas" value={data.draftCount} tone="amber" /><Metric label="Salidas confirmadas" value={data.confirmedCount} tone="green" />
    </section>
    {data.drafts.length > 0 && <section className="mt-6 overflow-hidden rounded-[22px] border border-line bg-surface">
      <h2 className="border-b border-line px-5 py-4 text-sm font-semibold">Salidas pendientes</h2>
      <div className="divide-y divide-line">{data.drafts.map((draft) => <Link key={draft.id} href={`/salidas/${draft.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-surface-soft/50">
        <span className="text-xs font-semibold">{dispatchNumberLabel(draft.sequenceNumber)} · {data.warehouseNames.get(draft.warehouseId) ?? "Almacén"}</span><span className="text-right text-xs text-ink-muted">{draft.reservedUntil
          ? draft.reservedUntil > now ? `Reservado hasta ${date(draft.reservedUntil)}` : "Reserva vencida" : "Sin reserva"}</span>
      </Link>)}</div>
      <PageNavigation base="/salidas" params={pageParams} queryKey="borradoresPagina" page={data.draftPage.page} pages={data.draftPage.pages} label="Páginas de salidas pendientes" />
    </section>}
    <section className="mt-6 overflow-hidden rounded-[22px] border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">Historial de salidas</h2><p className="mt-1 text-xs text-ink-muted">Salidas confirmadas y datos de quien retiró.</p></div><ArrowUpFromLine className="size-4 text-ink-muted" /></div>
      {data.history.length === 0 ? <div className="px-5 py-12 text-center"><Boxes className="mx-auto size-5 text-ink-muted" /><p className="mt-3 text-sm font-semibold">No hay salidas en esta página</p></div> :
        <div className="divide-y divide-line">{data.history.map((dispatch) => <Link key={dispatch.id} href={`/salidas/${dispatch.id}`} className="flex items-center justify-between gap-3 px-4 py-4 hover:bg-surface-soft/50 sm:px-5">
          <div className="min-w-0"><p className="text-sm font-semibold">{dispatchNumberLabel(dispatch.sequenceNumber)} · {data.warehouseNames.get(dispatch.warehouseId) ?? "Almacén"}</p>
            <p className="mt-1 text-xs text-ink-muted">Retiró {dispatch.recipientName ?? "Sin nombre registrado"} · {date(dispatch.confirmedAt ?? dispatch.createdAt)}</p>
            {dispatch.reason && <p className="mt-1 truncate text-xs text-ink-muted">{dispatch.reason}</p>}
          </div><span className="shrink-0 rounded-full bg-green/10 px-2.5 py-1 text-[10px] font-medium text-green">Confirmada</span>
        </Link>)}</div>}
      <PageNavigation base="/salidas" params={pageParams} page={data.historyPage.page} pages={data.historyPage.pages} label="Páginas del historial" />
    </section>
  </AppShell>;
}

function Metric({ label, value, tone }: { label: string; value: number; tone: "amber" | "green" }) {
  return <article className="rounded-[18px] border border-line bg-surface p-4"><p className="text-xs text-ink-muted">{label}</p><p className={`tabular mt-3 text-2xl font-semibold ${tone === "amber" ? "text-amber" : "text-green"}`}>{value}</p></article>;
}
