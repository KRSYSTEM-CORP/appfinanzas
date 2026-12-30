import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowDownToLine, ArrowUpFromLine, Barcode, Boxes, ClipboardList, Package, TriangleAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { InvexWelcome } from "@/components/invex-welcome";
import { getSession } from "@/lib/auth";
import { getInvexPlatformAdmin } from "@/lib/admin-auth";
import { requireInvexSession } from "@/lib/guards";
import { dashboardPeriods, dashboardWindow, dayKey } from "@/lib/dashboard-period";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const number = (n: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(n);
const date = (d: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "America/Caracas" }).format(d);
const tones = ["#003bc1", "#0f9d9a", "#7298ed", "#ff9f0a"];

type Params = { periodo?: string; desde?: string; hasta?: string };

export default async function HomePage({ searchParams }: { searchParams: Promise<Params> }) {
  if (await getInvexPlatformAdmin()) redirect("/admin/aprobaciones");
  const existing = await getSession();
  if (!existing) return <InvexWelcome />;
  const session = await requireInvexSession();
  const params = await searchParams;
  const window = dashboardWindow(params);
  const branchId = session.branchId;
  const data = !branchId ? null : await withActiveTenant(session, async (tx) => {
    const scope = { companyId: session.companyId, branchId };
    const [products, stock, low, locations, levels, warehouses, units, receipts, dispatches, orders] = await Promise.all([
      session.canManageWarehouse ? tx.product.count({ where: { ...scope, isActive: true, trackStock: true } }) : Promise.resolve(0),
      session.canManageWarehouse ? tx.product.aggregate({ where: { ...scope, isActive: true, trackStock: true }, _sum: { stock: true } }) : Promise.resolve(null),
      session.canManageWarehouse ? tx.product.count({ where: { ...scope, isActive: true, trackStock: true, stock: { lte: tx.product.fields.lowStockThreshold } } }) : Promise.resolve(0),
      session.canManageWarehouse ? tx.invexLocation.count({ where: { ...scope, isActive: true } }) : Promise.resolve(0),
      session.canManageWarehouse ? tx.invexInventoryLevel.groupBy({ by: ["warehouseId"], where: { ...scope, quantity: { gt: 0 } }, _sum: { quantity: true } }) : Promise.resolve([]),
      session.canManageWarehouse ? tx.invexWarehouse.findMany({ where: { ...scope }, select: { id: true, name: true, isActive: true } }) : Promise.resolve([]),
      session.canManageWarehouse ? tx.product.groupBy({ by: ["unit"], where: { ...scope, isActive: true, trackStock: true }, _count: { _all: true } }) : Promise.resolve([]),
      session.canManagePurchases && !window.invalid ? tx.invexReceipt.findMany({
        where: { ...scope, status: "CONFIRMED", confirmedAt: { gte: window.timestampStart, lt: window.timestampEnd } },
        orderBy: { confirmedAt: "desc" }, take: 5, select: { id: true, reference: true, confirmedAt: true },
      }) : Promise.resolve([]),
      session.canManageWarehouse && !window.invalid ? tx.invexDispatch.findMany({
        where: { ...scope, status: "CONFIRMED", confirmedAt: { gte: window.timestampStart, lt: window.timestampEnd } },
        orderBy: { confirmedAt: "desc" }, take: 5, select: { id: true, sequenceNumber: true, confirmedAt: true },
      }) : Promise.resolve([]),
      session.canManagePurchases && !window.invalid ? tx.invexPurchaseOrder.groupBy({
        by: ["orderDate"], where: { ...scope, cancelledAt: null, orderDate: { gte: window.start, lt: window.end } }, _count: { _all: true },
      }) : Promise.resolve([]),
    ]);
    return { products, stock: Number(stock?._sum.stock ?? 0), low, locations, levels, warehouses, units, receipts, dispatches, orders };
  });

  const actions = [
    ...(session.canManagePurchases ? [
      { href: "/recepciones", label: "Entrada", Icon: ArrowDownToLine, tone: "#0f9d9a" },
      { href: "/ordenes", label: "Órdenes", Icon: ClipboardList, tone: "#3868ce" },
    ] : []),
    ...(session.canManageWarehouse ? [{ href: "/salidas", label: "Salida", Icon: ArrowUpFromLine, tone: "#bd3347" }] : []),
    ...(session.canManageWarehouse || session.canManagePurchases || session.canManageBarcodes
      ? [{ href: "/codigos", label: "Códigos", Icon: Barcode, tone: "#003bc1" }] : []),
  ];
  const distribution = data?.levels.map((level) => ({
    name: data.warehouses.find((w) => w.id === level.warehouseId)?.name ?? "Almacén",
    quantity: Number(level._sum.quantity ?? 0),
  })).sort((a, b) => b.quantity - a.quantity) ?? [];
  const shown = distribution.length > 3
    ? [...distribution.slice(0, 3), { name: "Otros", quantity: distribution.slice(3).reduce((sum, row) => sum + row.quantity, 0) }]
    : distribution;
  const total = shown.reduce((sum, row) => sum + row.quantity, 0);
  const gradient = shown.map((row, index) => {
    const start = shown.slice(0, index).reduce((sum, item) => sum + item.quantity, 0) / total * 100;
    const end = start + row.quantity / total * 100;
    return `${tones[index]} ${start}% ${end}%`;
  }).join(", ");
  const singleUnit = data?.units.length === 1 ? data.units[0].unit : null;
  const activity = [
    ...(data?.receipts ?? []).map((row) => ({ ...row, type: "Entrada" as const, href: `/recepciones/${row.id}` })),
    ...(data?.dispatches ?? []).map((row) => ({ ...row, reference: `Salida #${row.sequenceNumber}`, type: "Salida" as const, href: `/salidas/${row.id}` })),
  ].filter((row) => row.confirmedAt).sort((a, b) => b.confirmedAt!.getTime() - a.confirmedAt!.getTime()).slice(0, 5);
  const bars = window.buckets.map((bucket) => ({
    ...bucket,
    count: (data?.orders ?? []).filter((order) => order.orderDate >= bucket.start && order.orderDate < bucket.end)
      .reduce((sum, order) => sum + order._count._all, 0),
  }));
  const maxBar = Math.max(1, ...bars.map((bar) => bar.count));

  return <AppShell session={session} active="/">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="invex-page-title">Dashboard</h1>
      <nav aria-label="Periodo de actividad" className="invex-period">
        {dashboardPeriods.map(([key, label]) => <Link key={key} href={`/?periodo=${key}`} aria-current={window.period === key ? "true" : undefined}>{label}</Link>)}
      </nav>
    </div>
    {window.period === "rango" && <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-surface p-3">
      <input type="hidden" name="periodo" value="rango" />
      <label className="text-xs font-semibold">Desde<input required type="date" name="desde" defaultValue={params.desde ?? dayKey(window.start)} className="mt-1 block h-10 rounded-xl border border-line bg-surface px-3" /></label>
      <label className="text-xs font-semibold">Hasta<input required type="date" name="hasta" defaultValue={params.hasta ?? dayKey(new Date(window.end.getTime() - 86_400_000))} className="mt-1 block h-10 rounded-xl border border-line bg-surface px-3" /></label>
      <button className="h-10 rounded-xl bg-brand px-4 text-xs font-semibold text-white">Aplicar</button>
      {window.invalid && <p role="alert" className="text-xs text-red">Revisa el rango de fechas.</p>}
    </form>}
    {!branchId && <p className="mb-4 rounded-xl border border-line bg-surface p-4 text-sm text-ink-muted">Tu perfil necesita una sucursal activa para consultar existencias y movimientos.</p>}
    {session.canManageWarehouse && data && <section className="invex-hero">
      <div>
        <div className="invex-hero-label">{singleUnit ? "Existencias actuales" : "Productos en almacén"}</div>
        <div className="invex-hero-number">{number(singleUnit ? data.stock : data.products)} <small>{singleUnit ?? "productos"}</small></div>
        <div className="invex-hero-chips">
          <span className="invex-hero-chip"><b>{number(data.warehouses.filter((w) => w.isActive).length)}</b> Almacenes</span>
          <span className="invex-hero-chip"><b>{number(data.locations)}</b> Ubicaciones</span>
          <span className="invex-hero-chip"><b>{number(data.low)}</b> Bajo mínimo</span>
        </div>
      </div>
      {singleUnit && total > 0 && Math.abs(total - data.stock) < 0.001 && <div className="invex-donut-wrap" aria-label="Existencias por almacén">
        <div className="invex-donut" style={{ background: `conic-gradient(${gradient})` }}><Package size={34} /></div>
        <div className="invex-legend">{shown.map((row, index) => <span key={row.name}><i style={{ background: tones[index] }} />{row.name}</span>)}</div>
      </div>}
    </section>}
    <div className="invex-quick-grid invex-stagger">
      {actions.map(({ href, label, Icon, tone }) => <Link key={href} href={href} className="invex-quick" style={{ "--tone": tone } as React.CSSProperties}>
        <span className="invex-quick-icon"><Icon size={20} /></span>{label}
      </Link>)}
    </div>
    {(session.canManageWarehouse || session.canManagePurchases) && <section className="invex-panel mt-4">
      <div className="invex-panel-head"><h2>Actividad reciente</h2></div>
      {activity.length ? <div className="divide-y divide-line">
        {activity.map((row) => <Link key={row.href} href={row.href} className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-ink hover:bg-surface-soft sm:px-5">
          <span className="flex min-w-0 items-center gap-2"><span className={`grid size-8 shrink-0 place-items-center rounded-xl ${row.type === "Entrada" ? "bg-green/10 text-green" : "bg-brand/10 text-brand"}`}>
            {row.type === "Entrada" ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}</span><strong>{row.type}</strong><span className="truncate text-ink-muted">{row.reference}</span></span>
          <span className="shrink-0 text-ink-muted">{date(row.confirmedAt!)}</span>
        </Link>)}
      </div> : <p className="border-t border-line px-5 py-7 text-xs text-ink-muted">No hay movimientos confirmados en este periodo.</p>}
    </section>}
    <div className="mt-4 grid gap-3 xl:grid-cols-[1.35fr_1fr]">
      {session.canManagePurchases && <section className="invex-panel">
        <div className="invex-panel-head"><h2>Órdenes por periodo</h2><Link className="invex-pill-link" href="/reportes">Reportes</Link></div>
        <div className="invex-chart" aria-label="Cantidad de órdenes por periodo">
          {bars.map((bar, i) => <div key={dayKey(bar.start)} className="invex-bar-column" title={`${bar.description}: ${bar.count} órdenes`} aria-label={`${bar.description}: ${bar.count} órdenes`}>
            <span className="invex-bar-track"><i style={{ height: `${bar.count / maxBar * 100}%`, animationDelay: `${i * 20}ms` }} /></span><small>{bar.label}</small>
          </div>)}
        </div>
      </section>}
      {session.canManageWarehouse && data && <section className="invex-panel">
        <div className="invex-panel-head"><h2>Stock bajo</h2><Link className="invex-pill-link" href="/inventario?filtro=bajo">Ver almacén</Link></div>
        <div className="flex items-center gap-3 border-t border-line px-5 py-4 text-sm"><span className="grid size-9 place-items-center rounded-xl bg-amber/10 text-amber"><TriangleAlert size={18} /></span>
          <strong>{number(data.low)} {data.low === 1 ? "producto" : "productos"} bajo mínimo</strong></div>
      </section>}
    </div>
    {!actions.length && <div className="invex-panel mt-4 p-5"><Boxes size={20} className="mb-2 text-brand" /><p className="text-sm text-ink-muted">Tu perfil aún no tiene módulos asignados.</p></div>}
  </AppShell>;
}
