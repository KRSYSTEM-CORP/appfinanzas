import Link from "next/link";
import { Boxes, Search, Truck, TriangleAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PageNavigation } from "@/components/page-navigation";
import { requireInvexWarehouse } from "@/lib/guards";
import { pageWindow, singleQuery } from "@/lib/pagination";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const number = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; filtro?: string | string[]; pagina?: string | string[] }> }) {
  const session = await requireInvexWarehouse();
  const { q, filtro, pagina } = await searchParams;
  const lowOnly = filtro === "bajo";
  const query = singleQuery(q, 100)?.trim() ?? "";
  const branchId = session.branchId;
  const data = await withActiveTenant(session, async (tx) => {
    if (!branchId) return { products: [], warehouses: [], locationCount: 0, total: 0, lowCount: 0, pagination: pageWindow(undefined, 0, 50) };
    const scope = { companyId: session.companyId, branchId, isActive: true, trackStock: true };
    const barcode = query ? await tx.invexProductBarcode.findFirst({
      where: { companyId: session.companyId, branchId, barcode: query, isActive: true }, select: { productId: true },
    }) : null;
    const where = {
      ...scope,
      ...(lowOnly ? { stock: { lte: tx.product.fields.lowStockThreshold } } : {}),
      ...(query ? { OR: [
        { name: { contains: query, mode: "insensitive" as const } },
        { sku: { contains: query, mode: "insensitive" as const } },
        ...(barcode ? [{ id: barcode.productId }] : []),
      ] } : {}),
    };
    const [count, total, lowCount] = await Promise.all([
      tx.product.count({ where }),
      tx.product.count({ where: scope }),
      tx.product.count({ where: { ...scope, stock: { lte: tx.product.fields.lowStockThreshold } } }),
    ]);
    const pagination = pageWindow(pagina, count, 50);
    const products = await tx.product.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: pagination.skip, take: pagination.take,
      select: { id: true, name: true, sku: true, category: true, stock: true, lowStockThreshold: true, unit: true },
    });
    const ids = products.map((product) => product.id);
    const [levels, warehouses] = await Promise.all([
      ids.length ? tx.invexInventoryLevel.findMany({
        where: { companyId: session.companyId, branchId, productId: { in: ids } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { productId: true, warehouseId: true, locationId: true, quantity: true },
      }) : Promise.resolve([]),
      tx.invexWarehouse.findMany({
        where: { companyId: session.companyId, branchId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { name: "asc" }],
        select: { id: true, name: true },
      }),
    ]);
    const locations = await tx.invexLocation.findMany({
      where: { companyId: session.companyId, branchId, isActive: true },
      select: { id: true, warehouseId: true, code: true },
    });
    const productRows = products.map((product) => {
      const productLevels = levels.filter((level) => level.productId === product.id);
      return {
        ...product,
        stock: Number(product.stock),
        lowStockThreshold: Number(product.lowStockThreshold),
        levels: productLevels.map((level) => ({
          warehouseId: level.warehouseId,
          warehouseName: warehouses.find((warehouse) => warehouse.id === level.warehouseId)?.name ?? "Almacén",
          locationCode: locations.find((location) => location.id === level.locationId)?.code ?? "—",
          quantity: Number(level.quantity),
        })),
      };
    });
    return { products: productRows, warehouses, locationCount: locations.length, total, lowCount, pagination };
  });

  return (
    <AppShell session={session} active="/inventario">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><h1 className="invex-page-title">Almacén</h1></div>
        <Link href="/salidas" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep"><Truck className="size-4" />Preparar salida</Link>
      </section>

      <section className="invex-stagger mt-6 grid gap-3 sm:grid-cols-3">
        <Metric label="Productos en almacén" value={number(data.total)} tone="brand" />
        <Metric label="Por debajo del mínimo" value={number(data.lowCount)} tone="amber" />
        <Metric label="Ubicaciones activas" value={number(data.locationCount)} tone="green" />
      </section>

      <section className="mt-6 overflow-hidden rounded-[22px] border border-line bg-surface">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div><h2 className="text-sm font-semibold">Existencias</h2><p className="mt-1 text-[11px] text-ink-muted">{data.warehouses.length} {data.warehouses.length === 1 ? "almacén activo" : "almacenes activos"}</p></div>
          <form action="/inventario" className="flex gap-2">{lowOnly && <input type="hidden" name="filtro" value="bajo" />}<label className="relative min-w-0 flex-1"><span className="sr-only">Buscar producto</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" /><input name="q" defaultValue={query} placeholder="Buscar producto o código" className="h-10 w-full min-w-[190px] rounded-xl border border-line bg-surface pl-9 pr-3 text-xs outline-none focus:border-brand" /></label><button className="h-10 rounded-xl border border-line px-3 text-xs font-semibold hover:bg-surface-soft">Buscar</button></form>
        </div>
        <div className="flex gap-2 border-b border-line px-4 py-3 sm:px-5">
          {[[false, "Todos"], [true, "Bajo mínimo"]].map(([low, label]) => {
            const params = new URLSearchParams();
            if (query) params.set("q", query);
            if (low) params.set("filtro", "bajo");
            const href = "/inventario" + (params.size ? "?" + params.toString() : "");
            return <Link key={String(low)} href={href} aria-current={low === lowOnly ? "true" : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${low === lowOnly ? "bg-brand text-white" : "bg-surface-soft text-ink-muted"}`}>{label}</Link>;
          })}
        </div>
        {data.products.length === 0 ? <div className="px-5 py-14 text-center"><span className="mx-auto grid size-11 place-items-center rounded-2xl bg-surface-soft text-ink-muted"><Boxes className="size-5" /></span><h3 className="mt-3 text-sm font-semibold">No encontramos productos</h3><p className="mt-1 text-xs text-ink-muted">Ajusta la búsqueda o registra productos propios de Invex.</p></div> : <>
          <div className="divide-y divide-line sm:hidden">{data.products.map((product) => <article key={product.id} className="px-4 py-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="truncate text-sm font-semibold">{product.name}</h3><p className="mt-1 truncate text-[11px] text-ink-muted">{product.sku ?? "Sin código"}{product.category ? ` · ${product.category}` : ""}</p></div><Badge low={product.stock <= product.lowStockThreshold} /></div><p className="tabular mt-3 text-lg font-semibold">{number(product.stock)} <span className="text-xs font-normal text-ink-muted">{product.unit}</span></p><p className="mt-1 text-[10px] text-ink-muted">Mínimo: {number(product.lowStockThreshold)} {product.unit}</p>{product.levels.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{product.levels.map((level, index) => <span key={`${level.warehouseId}-${index}`} className="rounded-lg bg-surface-soft px-2 py-1 text-[10px] text-ink-muted">{level.warehouseName} / {level.locationCode}: <strong className="text-ink">{number(level.quantity)}</strong></span>)}</div>}</article>)}</div>
          <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[720px] text-left text-xs"><thead className="bg-surface-soft/60 text-[10px] font-semibold uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Producto</th><th className="px-3 py-3">Código</th><th className="px-3 py-3">Almacenes y ubicaciones</th><th className="px-3 py-3 text-right">Existencia</th><th className="px-5 py-3 text-right">Estado</th></tr></thead><tbody className="divide-y divide-line">{data.products.map((product) => <tr key={product.id} className="hover:bg-surface-soft/40"><td className="px-5 py-3.5"><span className="block font-semibold">{product.name}</span><span className="mt-0.5 block text-[10px] text-ink-muted">{product.category ?? product.unit}</span></td><td className="px-3 py-3.5 font-mono text-ink-muted">{product.sku ?? "—"}</td><td className="px-3 py-3.5 text-[10px] text-ink-muted">{product.levels.length ? product.levels.map((level) => `${level.warehouseName} / ${level.locationCode}: ${number(level.quantity)}`).join(" · ") : "Sin desglose por ubicación"}</td><td className="tabular px-3 py-3.5 text-right font-semibold">{number(product.stock)} <span className="font-normal text-ink-muted">{product.unit}</span></td><td className="px-5 py-3.5 text-right"><Badge low={product.stock <= product.lowStockThreshold} /></td></tr>)}</tbody></table></div>
        </>}
        <PageNavigation base="/inventario" params={{ q: query, filtro: lowOnly ? "bajo" : undefined }} page={data.pagination.page} pages={data.pagination.pages} label="Páginas de existencias" />
      </section>
      <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[10px] text-ink-muted"><TriangleAlert className="size-3.5" />Los saldos por ubicación se actualizan al confirmar entradas y salidas.</p>
    </AppShell>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone: "brand" | "amber" | "green" }) {
  const color = { brand: "text-brand bg-brand/10", amber: "text-amber bg-amber/10", green: "text-green bg-green/10" }[tone];
  return <article className="rounded-[18px] border border-line bg-surface p-4 sm:p-5"><p className="text-xs text-ink-muted">{label}</p><p className={`tabular mt-3 text-2xl font-semibold tracking-tight ${color.split(" ")[0]}`}>{value}</p></article>;
}

function Badge({ low }: { low: boolean }) {
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${low ? "bg-amber/10 text-amber" : "bg-green/10 text-green"}`}>{low ? "Revisar mínimo" : "Disponible"}</span>;
}
