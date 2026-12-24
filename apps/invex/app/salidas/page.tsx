import Link from "next/link";
import { ArrowUpFromLine, Boxes } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { MobileDispatchPicker } from "@/components/mobile-dispatch-picker";
import { CreateDispatchButton } from "@/components/create-dispatch-button";
import { requireInvexWarehouse } from "@/lib/guards";
import { withTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(value);

export default async function DispatchesPage({ searchParams }: { searchParams: Promise<{ escanear?: string; borrador?: string }> }) {
  const session = await requireInvexWarehouse();
  const params = await searchParams;
  if (!session.branchId) return <AppShell session={session} active="/salidas"><p className="text-sm text-ink-muted">Tu perfil necesita una sucursal activa.</p></AppShell>;
  const branchId = session.branchId;
  const data = await withTenant(session.companyId, async (tx) => {
    const [warehouses, dispatches] = await Promise.all([
      tx.invexWarehouse.findMany({ where: { companyId: session.companyId, branchId, isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
      tx.invexDispatch.findMany({ where: { companyId: session.companyId, branchId }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, reference: true, warehouseId: true, reason: true, status: true, createdAt: true, confirmedAt: true, createdById: true, confirmedById: true } }),
    ]);
    const warehouseMap = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.name]));
    const userIds = [...new Set(dispatches.flatMap((dispatch) => [dispatch.createdById, dispatch.confirmedById].filter((id): id is string => Boolean(id))))];
    const users = userIds.length ? await tx.user.findMany({ where: { id: { in: userIds }, companyId: session.companyId }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const userMap = new Map(users.map((user) => [user.id, [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email]));
    const drafts = params.escanear === "1" ? await tx.invexDispatch.findMany({
      where: { companyId: session.companyId, branchId, status: "DRAFT" }, orderBy: { createdAt: "desc" }, take: 100,
      select: { id: true, warehouseId: true, reference: true },
    }) : [];
    if (params.escanear === "1" && params.borrador && params.borrador.length <= 128 && !drafts.some((draft) => draft.id === params.borrador)) {
      const preferred = await tx.invexDispatch.findFirst({
        where: { id: params.borrador, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, warehouseId: true, reference: true },
      });
      if (preferred) drafts.unshift(preferred);
    }
    return { warehouses, drafts, dispatches: dispatches.map((dispatch) => ({ ...dispatch, actorName: (dispatch.confirmedById ? userMap.get(dispatch.confirmedById) : null) ?? (dispatch.createdById ? userMap.get(dispatch.createdById) : null) ?? "Perfil archivado", warehouseName: warehouseMap.get(dispatch.warehouseId) ?? "Almacén" })) };
  });

  return (
    <AppShell session={session} active="/salidas">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><h1 className="invex-page-title">Salidas del almacén</h1></div><CreateDispatchButton warehouseId={data.warehouses[0]?.id} /></div>
      {params.escanear === "1" && <MobileDispatchPicker key={params.borrador ?? "selector"} warehouses={data.warehouses} drafts={data.drafts} preferredId={params.borrador} />}
      <section className="invex-stagger mt-6 grid gap-3 sm:grid-cols-2"><Metric label="Salidas preparadas" value={String(data.dispatches.filter((dispatch) => dispatch.status === "DRAFT").length)} tone="amber" /><Metric label="Salidas confirmadas" value={String(data.dispatches.filter((dispatch) => dispatch.status === "CONFIRMED").length)} tone="green" /></section>
      <section className="mt-6 overflow-hidden rounded-[22px] border border-line bg-surface"><div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">Historial de salidas</h2><p className="mt-1 text-[10px] text-ink-muted">Cada confirmación identifica quién retiró la mercancía.</p></div><ArrowUpFromLine className="size-4 text-ink-muted" /></div>{data.dispatches.length === 0 ? <div className="px-5 py-12 text-center"><span className="mx-auto grid size-11 place-items-center rounded-2xl bg-surface-soft text-ink-muted"><Boxes className="size-5" /></span><p className="mt-3 text-sm font-semibold">Aún no hay salidas</p><p className="mt-1 text-xs text-ink-muted">Crea una salida para empezar a escanear productos.</p></div> : <div className="divide-y divide-line">{data.dispatches.map((dispatch) => <Link key={dispatch.id} href={`/salidas/${dispatch.id}`} className="flex items-center justify-between gap-3 px-4 py-4 hover:bg-surface-soft/50 sm:px-5"><div className="min-w-0"><p className="text-xs font-semibold">{dispatch.reference}<span className="mx-2 font-normal text-ink-muted">·</span>{dispatch.warehouseName}</p><p className="mt-1 truncate text-[10px] text-ink-muted">{dispatch.reason || "Salida de mercancía"} · {date(dispatch.confirmedAt ?? dispatch.createdAt)} · {dispatch.status === "CONFIRMED" ? "Retiró" : "Preparó"} {dispatch.actorName}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-medium ${dispatch.status === "CONFIRMED" ? "bg-green/10 text-green" : dispatch.status === "CANCELLED" ? "bg-red/10 text-red" : "bg-amber/10 text-amber"}`}>{dispatch.status === "CONFIRMED" ? "Confirmada" : dispatch.status === "CANCELLED" ? "Cancelada" : "Pendiente"}</span></Link>)}</div>}</section>
    </AppShell>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone: "amber" | "green" }) {
  const toneClass = tone === "amber" ? "text-amber" : "text-green";
  return <article className="rounded-[18px] border border-line bg-surface p-4"><p className="text-xs text-ink-muted">{label}</p><p className={`tabular mt-3 text-2xl font-semibold ${toneClass}`}>{value}</p></article>;
}
