import { BarChart3, CalendarDays, ClipboardList, PackageCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requireInvexAdmin } from "@/lib/guards";
import { withTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const groupings = ["dia", "semana", "mes", "trimestre", "ano"] as const;
type Grouping = (typeof groupings)[number];
type SearchParams = Promise<{ desde?: string | string[]; hasta?: string | string[]; agrupacion?: string | string[] }>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseDate(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : parsed;
}

function asDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function utcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function isoWeek(value: Date): { year: number; week: number; start: Date } {
  const start = utcDay(value);
  const weekday = start.getUTCDay() || 7;
  start.setUTCDate(start.getUTCDate() - weekday + 1);
  const thursday = new Date(start);
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const year = thursday.getUTCFullYear();
  const januaryFourth = new Date(Date.UTC(year, 0, 4));
  const firstMonday = utcDay(januaryFourth);
  firstMonday.setUTCDate(firstMonday.getUTCDate() - ((firstMonday.getUTCDay() || 7) - 1));
  const week = Math.floor((start.getTime() - firstMonday.getTime()) / 604_800_000) + 1;
  return { year, week, start };
}

function periodFor(date: Date, grouping: Grouping): { key: string; label: string; start: Date } {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (grouping === "dia") {
    const start = utcDay(date);
    return { key: asDateInput(start), label: new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "UTC" }).format(start), start };
  }
  if (grouping === "semana") {
    const { year: weekYear, week, start } = isoWeek(date);
    return { key: `${weekYear}-W${String(week).padStart(2, "0")}`, label: `Semana ${String(week).padStart(2, "0")} · ${weekYear}`, start };
  }
  if (grouping === "mes") {
    const start = new Date(Date.UTC(year, month, 1));
    const label = new Intl.DateTimeFormat("es-VE", { month: "long", year: "numeric", timeZone: "UTC" }).format(start);
    return { key: `${year}-${String(month + 1).padStart(2, "0")}`, label: label.charAt(0).toUpperCase() + label.slice(1), start };
  }
  if (grouping === "trimestre") {
    const quarter = Math.floor(month / 3) + 1;
    return { key: `${year}-T${quarter}`, label: `Trimestre ${quarter} · ${year}`, start: new Date(Date.UTC(year, (quarter - 1) * 3, 1)) };
  }
  return { key: String(year), label: String(year), start: new Date(Date.UTC(year, 0, 1)) };
}

function labelForGrouping(grouping: Grouping): string {
  return { dia: "Día", semana: "Semana", mes: "Mes", trimestre: "Trimestre", ano: "Año" }[grouping];
}

const integer = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 0 }).format(value);
const quantity = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);

export default async function PurchaseReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireInvexAdmin();
  const params = await searchParams;
  const fromText = one(params.desde) ?? "";
  const toText = one(params.hasta) ?? "";
  const requestedGrouping = one(params.agrupacion);
  const grouping: Grouping = groupings.includes(requestedGrouping as Grouping) ? requestedGrouping as Grouping : "mes";
  const from = fromText ? parseDate(fromText) : null;
  const to = toText ? parseDate(toText) : null;
  const invalidDate = Boolean((fromText && !from) || (toText && !to));
  const invertedRange = Boolean(from && to && from > to);
  const branchId = session.branchId;

  const orders = !branchId || invalidDate || invertedRange ? [] : await withTenant(session.companyId, async (tx) => {
    const rows = await tx.invexPurchaseOrder.findMany({
      where: {
        companyId: session.companyId,
        branchId,
        ...(from || to ? { orderDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: new Date(`${asDateInput(to)}T23:59:59.999Z`) } : {}) } } : {}),
      },
      orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
      select: { id: true, orderNumber: true, orderDate: true },
    });
    if (rows.length === 0) return [];
    const items = await tx.invexPurchaseOrderItem.findMany({
      where: { companyId: session.companyId, branchId, purchaseOrderId: { in: rows.map((order) => order.id) } },
      select: { purchaseOrderId: true, quantityOrdered: true },
    });
    const unitsByOrder = new Map<string, number>();
    for (const item of items) unitsByOrder.set(item.purchaseOrderId, (unitsByOrder.get(item.purchaseOrderId) ?? 0) + Number(item.quantityOrdered));
    return rows.map((order) => ({ ...order, units: unitsByOrder.get(order.id) ?? 0 }));
  });

  const segmentsMap = new Map<string, { key: string; label: string; start: Date; orderCount: number; units: number }>();
  for (const order of orders) {
    const period = periodFor(order.orderDate, grouping);
    const segment = segmentsMap.get(period.key) ?? { ...period, orderCount: 0, units: 0 };
    segment.orderCount += 1;
    segment.units += order.units;
    segmentsMap.set(period.key, segment);
  }
  const segments = [...segmentsMap.values()].sort((a, b) => b.start.getTime() - a.start.getTime());
  const totalUnits = orders.reduce((sum, order) => sum + order.units, 0);
  const errorMessage = invalidDate
    ? "Ingresa fechas válidas con formato día, mes y año."
    : invertedRange
      ? "La fecha inicial debe ser anterior o igual a la fecha final."
      : null;

  return (
    <AppShell session={session} active="/reportes">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-ink-muted">Historial de compras</p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight sm:text-[34px]">Reportes de órdenes</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-muted">Consulta las órdenes registradas y las cantidades compradas por periodo.</p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[11px] font-medium text-ink-muted">
          <BarChart3 className="size-4 text-brand" /> Solo historial de órdenes de compra
        </span>
      </section>

      <section className="mt-6 rounded-[22px] border border-line bg-surface p-4 sm:p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><CalendarDays className="size-4" /></span>
          <div><h2 className="text-sm font-semibold">Filtrar periodos</h2><p className="mt-0.5 text-[10px] text-ink-muted">El rango incluye ambas fechas.</p></div>
        </div>
        <form action="/reportes" method="get" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto] xl:items-end">
          <label className="block"><span className="mb-1.5 block text-[10px] font-semibold text-ink-muted">Desde</span><input type="date" name="desde" defaultValue={fromText} className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand" /></label>
          <label className="block"><span className="mb-1.5 block text-[10px] font-semibold text-ink-muted">Hasta</span><input type="date" name="hasta" defaultValue={toText} className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand" /></label>
          <label className="block"><span className="mb-1.5 block text-[10px] font-semibold text-ink-muted">Agrupar por</span><select name="agrupacion" defaultValue={grouping} className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand"><option value="dia">Día</option><option value="semana">Semana</option><option value="mes">Mes</option><option value="trimestre">Trimestre</option><option value="ano">Año</option></select></label>
          <button className="h-10 rounded-xl bg-brand px-5 text-xs font-semibold text-white transition hover:bg-brand-deep">Aplicar filtros</button>
        </form>
        {errorMessage && <p role="alert" className="mt-3 flex items-center gap-2 rounded-xl bg-red/10 px-3 py-2.5 text-xs text-red"><TriangleAlert className="size-4 shrink-0" />{errorMessage}</p>}
      </section>

      {!branchId ? <section className="mt-6 rounded-[22px] border border-line bg-surface px-5 py-12 text-center"><p className="text-sm font-semibold">Selecciona una sucursal</p><p className="mt-1 text-xs text-ink-muted">Tu perfil necesita una sucursal activa para consultar estas órdenes.</p></section> : errorMessage ? null : <>
        <section className="mt-5 grid gap-3 sm:grid-cols-3">
          <Metric icon={<ClipboardList className="size-4" />} label="Órdenes encontradas" value={integer(orders.length)} />
          <Metric icon={<PackageCheck className="size-4" />} label="Unidades compradas" value={quantity(totalUnits)} />
          <Metric icon={<CalendarDays className="size-4" />} label={`${labelForGrouping(grouping)}s con compras`} value={integer(segments.length)} />
        </section>

        <section className="mt-6 overflow-hidden rounded-[22px] border border-line bg-surface">
          <div className="flex flex-col gap-1 border-b border-line px-4 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-5">
            <div><h2 className="text-sm font-semibold">Resumen por {labelForGrouping(grouping).toLowerCase()}</h2><p className="mt-1 text-[11px] text-ink-muted">{segments.length ? "Las cantidades suman las líneas de cada orden." : "No hay órdenes en el periodo seleccionado."}</p></div>
            <p className="text-[10px] text-ink-muted">{fromText || toText ? `${fromText || "Inicio"} — ${toText || "Hoy"}` : "Todo el historial"}</p>
          </div>
          {segments.length === 0 ? <div className="px-5 py-14 text-center"><span className="mx-auto grid size-11 place-items-center rounded-2xl bg-surface-soft text-ink-muted"><ClipboardList className="size-5" /></span><h3 className="mt-3 text-sm font-semibold">Aún no hay compras en este rango</h3><p className="mt-1 text-xs text-ink-muted">Prueba otro rango de fechas o consulta las órdenes de compra recientes.</p></div> : <>
            <div className="divide-y divide-line sm:hidden">{segments.map((segment) => <article key={segment.key} className="flex items-center justify-between gap-4 px-4 py-4"><div className="min-w-0"><p className="truncate text-xs font-semibold">{segment.label}</p><p className="mt-1 text-[10px] text-ink-muted">{integer(segment.orderCount)} {segment.orderCount === 1 ? "orden" : "órdenes"}</p></div><p className="tabular shrink-0 text-right text-sm font-semibold">{quantity(segment.units)}<span className="ml-1 text-[10px] font-normal text-ink-muted">unid.</span></p></article>)}</div>
            <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[480px] text-left text-xs"><thead className="bg-surface-soft/60 text-[10px] font-semibold uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Periodo</th><th className="px-3 py-3 text-right">Órdenes</th><th className="px-5 py-3 text-right">Unidades compradas</th></tr></thead><tbody className="divide-y divide-line">{segments.map((segment) => <tr key={segment.key} className="hover:bg-surface-soft/40"><td className="px-5 py-3.5 font-semibold">{segment.label}</td><td className="tabular px-3 py-3.5 text-right">{integer(segment.orderCount)}</td><td className="tabular px-5 py-3.5 text-right font-semibold">{quantity(segment.units)}</td></tr>)}</tbody><tfoot className="bg-surface-soft/40"><tr><td className="px-5 py-3.5 font-semibold">Total del periodo</td><td className="tabular px-3 py-3.5 text-right font-semibold">{integer(orders.length)}</td><td className="tabular px-5 py-3.5 text-right font-semibold">{quantity(totalUnits)}</td></tr></tfoot></table></div>
          </>}
        </section>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[10px] text-ink-muted"><TriangleAlert className="size-3.5" />Este módulo presenta cantidades de órdenes de compra y no incluye montos financieros ni movimientos de inventario.</p>
      </>}
    </AppShell>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <article className="rounded-[18px] border border-line bg-surface p-4 sm:p-5"><span className="grid size-8 place-items-center rounded-xl bg-brand/10 text-brand">{icon}</span><p className="mt-3 text-xs text-ink-muted">{label}</p><p className="tabular mt-1 text-2xl font-semibold tracking-tight">{value}</p></article>;
}
