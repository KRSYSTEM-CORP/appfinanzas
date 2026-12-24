import Link from "next/link";
import { ArrowUpRight, Barcode, Clock3, PackageSearch, Search, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { BarcodeGenerator } from "@/components/barcode-generator";
import { ProductCreateDialog } from "@/components/product-create-dialog";
import { requireInvexBarcodeAccess } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type ProductInfo = { id: string; name: string; sku: string | null; unit: string; isActive: boolean; trackStock: boolean };

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function safeReturnTo(value: string): string | null {
  const allowed = (path: string) => ["/recepciones/", "/salidas/", "/entradas-sin-orden/"].some((prefix) => path.startsWith(prefix));
  if (!value || !allowed(value) || value.startsWith("//") || value.includes("\\")) return null;
  try {
    const url = new URL(value, "https://invex.local");
    if (url.origin !== "https://invex.local" || !allowed(url.pathname)) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

function barcodeHref(productId: string, code?: string, returnTo?: string | null): string {
  const params = new URLSearchParams({ producto: productId });
  if (code) params.set("codigo", code);
  if (returnTo) params.set("returnTo", returnTo);
  return `/codigos?${params.toString()}`;
}

const number = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeStyle: "short" }).format(value);

export default async function BarcodesPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireInvexBarcodeAccess();
  const search = await searchParams;
  const query = one(search.q).trim().slice(0, 100);
  const productId = one(search.producto).trim().slice(0, 128);
  const requestedCode = one(search.codigo).trim().slice(0, 128);
  const returnTo = safeReturnTo(one(search.returnTo));
  const canManage = session.canManageBarcodes || session.canManagePurchases;

  if (!session.branchId) {
    return <AppShell session={session} active="/codigos"><p className="text-sm text-ink-muted">Tu perfil necesita una sucursal activa.</p></AppShell>;
  }

  const branchId = session.branchId;
  const data = await withActiveTenant(session, async (tx) => {
    const activeProducts = await tx.product.findMany({
      where: {
        companyId: session.companyId,
        branchId,
        isActive: true,
        trackStock: true,
        ...(query ? { OR: [{ name: { contains: query, mode: "insensitive" as const } }, { sku: { contains: query, mode: "insensitive" as const } }] } : {}),
      },
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, name: true, sku: true, unit: true, isActive: true, trackStock: true },
    });
    const codeMatches = await tx.invexProductBarcode.findMany({
      where: { companyId: session.companyId, branchId, ...(query ? { barcode: { contains: query, mode: "insensitive" as const } } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query ? 250 : 300,
      select: { id: true, productId: true },
    });
    const selectedProduct = productId ? await tx.product.findFirst({
      where: { id: productId, companyId: session.companyId, branchId, isActive: true, trackStock: true },
      select: { id: true, name: true, sku: true, unit: true, isActive: true, trackStock: true },
    }) : null;

    const productIds = [...new Set([...activeProducts.map((product) => product.id), ...codeMatches.map((barcode) => barcode.productId), ...(selectedProduct ? [selectedProduct.id] : [])])];
    const [products, barcodes, activeBarcodeRows] = await Promise.all([
      productIds.length ? tx.product.findMany({
        where: { companyId: session.companyId, branchId, id: { in: productIds } },
        select: { id: true, name: true, sku: true, unit: true, isActive: true, trackStock: true },
      }) : Promise.resolve([] as ProductInfo[]),
      productIds.length ? tx.invexProductBarcode.findMany({
        where: { companyId: session.companyId, branchId, productId: { in: productIds } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 600,
        select: { id: true, productId: true, barcode: true, packageLabel: true, unitFactor: true, isPrimary: true, isActive: true, createdAt: true },
      }) : Promise.resolve([]),
      activeProducts.length ? tx.invexProductBarcode.findMany({
        where: { companyId: session.companyId, branchId, productId: { in: activeProducts.map((product) => product.id) }, isActive: true },
        select: { productId: true },
      }) : Promise.resolve([]),
    ]);
    const productMap = new Map(products.map((product) => [product.id, product]));
    const activeBarcodeProductIds = new Set(activeBarcodeRows.map((barcode) => barcode.productId));
    const barcodeRows = barcodes
      .filter((barcode) => !query || codeMatches.some((match) => match.id === barcode.id) || activeProducts.some((product) => product.id === barcode.productId))
      .map((barcode) => ({ ...barcode, unitFactor: Number(barcode.unitFactor), product: productMap.get(barcode.productId) }))
      .filter((barcode) => barcode.product)
      .slice(0, 250);
    const withoutBarcode = activeProducts.filter((product) => !activeBarcodeProductIds.has(product.id)).slice(0, 100);
    const selectedBarcode = selectedProduct && requestedCode
      ? barcodes.find((barcode) => barcode.productId === selectedProduct.id && barcode.barcode === requestedCode) ?? null
      : null;

    const barcodeIdsForSearch = barcodeRows.map((barcode) => barcode.id);
    const history = await tx.invexBarcodeScanEvent.findMany({
      where: {
        companyId: session.companyId,
        branchId,
        ...(query ? {
          OR: [
            { scannedCode: { contains: query, mode: "insensitive" as const } },
            ...(barcodeIdsForSearch.length ? [{ barcodeId: { in: barcodeIdsForSearch } }] : []),
          ],
        } : {}),
      },
      orderBy: [{ scannedAt: "desc" }, { id: "desc" }],
      take: 50,
      select: { id: true, barcodeId: true, scannedCode: true, context: true, source: true, result: true, scannedById: true, scannedAt: true },
    });
    const historyBarcodeIds = [...new Set(history.map((event) => event.barcodeId).filter((id): id is string => Boolean(id)))];
    const historyActorIds = [...new Set(history.map((event) => event.scannedById).filter((id): id is string => Boolean(id)))];
    const [historyBarcodes, actors] = await Promise.all([
      historyBarcodeIds.length ? tx.invexProductBarcode.findMany({ where: { companyId: session.companyId, branchId, id: { in: historyBarcodeIds } }, select: { id: true, productId: true } }) : Promise.resolve([]),
      historyActorIds.length ? tx.user.findMany({ where: { companyId: session.companyId, id: { in: historyActorIds } }, select: { id: true, firstName: true, lastName: true, email: true } }) : Promise.resolve([]),
    ]);
    const historyProductIds = [...new Set(historyBarcodes.map((barcode) => barcode.productId))];
    const historyProducts = historyProductIds.length ? await tx.product.findMany({ where: { companyId: session.companyId, branchId, id: { in: historyProductIds } }, select: { id: true, name: true } }) : [];
    const historyProductById = new Map(historyProducts.map((product) => [product.id, product.name]));
    const historyProductByBarcodeId = new Map(historyBarcodes.map((barcode) => [barcode.id, historyProductById.get(barcode.productId) ?? null]));
    const actorById = new Map(actors.map((actor) => [actor.id, [actor.firstName, actor.lastName].filter(Boolean).join(" ") || actor.email]));
    const historyRows = history.map((event) => ({
      ...event,
      productName: event.barcodeId ? historyProductByBarcodeId.get(event.barcodeId) ?? null : null,
      actorName: event.scannedById ? actorById.get(event.scannedById) ?? "Usuario" : "Usuario eliminado",
    }));

    return {
      activeProducts,
      withoutBarcode,
      barcodeRows,
      historyRows,
      selectedProduct,
      selectedBarcode: selectedBarcode ? { code: selectedBarcode.barcode, packageLabel: selectedBarcode.packageLabel, unitFactor: Number(selectedBarcode.unitFactor), isActive: selectedBarcode.isActive } : null,
    };
  });

  const selectedProduct = data.selectedProduct;
  const initialCode = selectedProduct && !data.selectedBarcode ? requestedCode : "";

  return (
    <AppShell session={session} active="/codigos">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><h1 className="invex-page-title">Códigos de barras</h1></div>
        <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[10px] text-ink-muted"><ShieldCheck className="size-3.5 text-green" />{canManage ? "Generación habilitada para gerencia" : "Perfil de consulta"}</div>
      </section>

      {canManage && <div className="mt-4 flex flex-wrap gap-2">
        <ProductCreateDialog canReceive={session.canManagePurchases} />
        <Link href="/codigos/productos" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep"><PackageSearch className="size-4" />Gestionar productos</Link>
      </div>}

      {returnTo && <div className="mt-5 flex flex-col gap-2 rounded-2xl border border-brand/15 bg-brand/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs leading-5 text-ink"><span className="font-semibold">Vuelve al documento:</span> registra el código y luego continúa con el escaneo.</p><Link href={returnTo} className="shrink-0 text-[11px] font-semibold text-brand hover:text-brand-deep">Regresar ahora</Link></div>}
      {requestedCode && !productId && <section className="mt-5 overflow-hidden rounded-[22px] border border-amber/20 bg-amber/5">
        <div className="border-b border-amber/15 px-4 py-4 sm:px-5"><p className="text-xs font-semibold text-amber">Código sin producto asignado</p><p className="mt-1 break-all font-mono text-[11px] text-ink">{requestedCode}</p><p className="mt-1 text-[10px] leading-5 text-ink-muted">Busca el producto y asígnale este código. También puedes agregar códigos de caja aunque el producto ya tenga otro código activo.</p>
          <form action="/codigos" className="mt-3 flex gap-2"><input type="hidden" name="codigo" value={requestedCode} />{returnTo && <input type="hidden" name="returnTo" value={returnTo} />}<input name="q" defaultValue={query} placeholder="Filtrar por producto o SKU" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand" /><button className="h-10 shrink-0 rounded-xl bg-brand px-4 text-[10px] font-semibold text-white hover:bg-brand-deep">Buscar</button></form>
        </div>
        {data.activeProducts.length === 0 ? <p className="px-5 py-6 text-center text-xs text-ink-muted">No hay productos que coincidan. Prueba con otro nombre o SKU.</p> : <div className="divide-y divide-line">{data.activeProducts.slice(0, 50).map((product) => <article key={product.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"><div className="min-w-0"><p className="truncate text-xs font-semibold">{product.name}</p><p className="mt-1 truncate text-[10px] text-ink-muted">{product.sku ? `SKU ${product.sku} · ` : ""}{product.unit}</p></div>{canManage ? <Link href={barcodeHref(product.id, requestedCode, returnTo)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 text-[10px] font-semibold text-white hover:bg-brand-deep"><Barcode className="size-3.5" />Asignar</Link> : <span className="text-[10px] text-ink-muted">Solo consulta</span>}</article>)}</div>}
      </section>}

      <section className="invex-stagger mt-5 grid gap-3 sm:grid-cols-3">
        <Metric label="Códigos en esta vista" value={number(data.barcodeRows.length)} icon={<Barcode className="size-4" />} />
        <Metric label="Productos sin código en esta vista" value={number(data.withoutBarcode.length)} icon={<PackageSearch className="size-4" />} />
        <Metric label="Lecturas recientes" value={number(data.historyRows.length)} icon={<Clock3 className="size-4" />} />
      </section>

      {productId && (selectedProduct ? <div className="mt-5"><BarcodeGenerator key={`${selectedProduct.id}:${requestedCode}`} product={selectedProduct} canManage={canManage} canReceive={session.canManagePurchases} initialCode={initialCode} existingBarcode={data.selectedBarcode} returnTo={returnTo} /></div> : <p role="status" className="mt-5 rounded-2xl border border-amber/20 bg-amber/5 px-4 py-3 text-xs text-amber">El producto solicitado no existe, no está activo o no participa en el control de existencias de esta sucursal.</p>)}

      <section className="mt-6 rounded-[22px] border border-line bg-surface p-4 sm:p-5">
        <form action="/codigos" className="flex flex-col gap-2.5 sm:flex-row">
          <label className="relative min-w-0 flex-1"><span className="sr-only">Buscar por código o producto</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" /><input name="q" defaultValue={query} placeholder="Buscar por código, nombre o SKU" className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-xs outline-none focus:border-brand" /></label>
          {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
          {productId && <input type="hidden" name="producto" value={productId} />}
          {requestedCode && <input type="hidden" name="codigo" value={requestedCode} />}
          <button className="h-11 rounded-xl bg-brand px-5 text-xs font-semibold text-white transition hover:bg-brand-deep">Buscar</button>
          {query && <Link href={returnTo ? `/codigos?returnTo=${encodeURIComponent(returnTo)}` : "/codigos"} className="inline-flex h-11 items-center justify-center rounded-xl border border-line px-4 text-xs font-semibold text-ink-muted hover:bg-surface-soft">Limpiar</Link>}
        </form>
      </section>

      <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">Catálogo de códigos</h2><p className="mt-1 text-[10px] text-ink-muted">Busca rápidamente el código asociado a cada producto.</p></div><Barcode className="size-4 text-brand" /></div>
        {data.barcodeRows.length === 0 ? <div className="px-5 py-9 text-center"><p className="text-xs font-semibold">No encontramos códigos registrados</p><p className="mt-1 text-[10px] text-ink-muted">Prueba otro término o genera un código para un producto activo.</p></div> : <>
          <div className="divide-y divide-line sm:hidden">{data.barcodeRows.map((row) => <article key={row.id} className="flex items-center justify-between gap-3 px-4 py-3.5"><div className="min-w-0"><p className="truncate text-xs font-semibold">{row.product?.name}</p><p className="mt-1 truncate font-mono text-[11px] text-ink-muted">{row.barcode}</p><p className="mt-1 text-[10px] text-ink-muted">{row.packageLabel} · {number(row.unitFactor)} {row.product?.unit}{row.isPrimary ? " · Principal" : ""}</p></div><Link href={barcodeHref(row.productId, row.barcode, returnTo)} aria-label={`Ver etiqueta ${row.barcode}`} className="grid size-9 shrink-0 place-items-center rounded-xl border border-line text-ink-muted hover:bg-surface-soft hover:text-brand"><ArrowUpRight className="size-4" /></Link></article>)}</div>
          <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[680px] text-left text-xs"><thead className="bg-surface-soft/60 text-[10px] font-semibold uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Producto</th><th className="px-3 py-3">Código</th><th className="px-3 py-3">Presentación</th><th className="px-3 py-3">Estado</th><th className="px-5 py-3 text-right">Etiqueta</th></tr></thead><tbody className="divide-y divide-line">{data.barcodeRows.map((row) => <tr key={row.id} className="hover:bg-surface-soft/40"><td className="px-5 py-3.5"><span className="block font-semibold">{row.product?.name}</span><span className="mt-0.5 block text-[10px] text-ink-muted">{row.product?.sku ? `SKU ${row.product.sku}` : "Sin SKU"}</span></td><td className="px-3 py-3.5 font-mono text-ink-muted">{row.barcode}</td><td className="px-3 py-3.5 text-[10px] text-ink-muted">{row.packageLabel} · {number(row.unitFactor)} {row.product?.unit}</td><td className="px-3 py-3.5"><span className={`rounded-full px-2.5 py-1 text-[9px] font-medium ${row.isActive ? "bg-green/10 text-green" : "bg-surface-soft text-ink-muted"}`}>{row.isActive ? row.isPrimary ? "Principal" : "Activo" : "Inactivo"}</span></td><td className="px-5 py-3.5 text-right"><Link href={barcodeHref(row.productId, row.barcode, returnTo)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[10px] font-semibold text-brand hover:bg-brand/5"><ArrowUpRight className="size-3.5" />Imprimir</Link></td></tr>)}</tbody></table></div>
        </>}
      </section>

      {!requestedCode && <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">Productos sin código activo</h2><p className="mt-1 text-[10px] text-ink-muted">Productos con control de existencias que todavía no tienen una etiqueta activa.</p></div><PackageSearch className="size-4 text-amber" /></div>
        {data.withoutBarcode.length === 0 ? <p className="px-5 py-8 text-center text-xs text-ink-muted">No hay productos activos sin código en esta búsqueda.</p> : <div className="divide-y divide-line">{data.withoutBarcode.map((product) => <article key={product.id} className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"><div className="min-w-0"><p className="truncate text-xs font-semibold">{product.name}</p><p className="mt-1 truncate text-[10px] text-ink-muted">{product.sku ? `SKU ${product.sku} · ` : ""}{product.unit}</p></div>{canManage ? <Link href={barcodeHref(product.id, requestedCode || undefined, returnTo)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 text-[10px] font-semibold text-white hover:bg-brand-deep"><Barcode className="size-3.5" />{requestedCode ? "Asignar código" : "Generar"}</Link> : <span className="shrink-0 text-[10px] text-ink-muted">Solo consulta</span>}</article>)}</div>}
      </section>}

      <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">Historial de escaneos</h2><p className="mt-1 text-[10px] text-ink-muted">Últimas lecturas de esta sucursal.</p></div><Clock3 className="size-4 text-ink-muted" /></div>
        {data.historyRows.length === 0 ? <p className="px-5 py-8 text-center text-xs text-ink-muted">Todavía no hay escaneos para mostrar.</p> : <div className="divide-y divide-line">{data.historyRows.map((event) => <article key={event.id} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div className="min-w-0"><p className="truncate text-xs font-semibold">{event.productName ?? (event.result === "UNMATCHED" ? "Código sin coincidencia" : "Producto no activo")}</p><p className="mt-1 truncate font-mono text-[10px] text-ink-muted">{event.scannedCode}</p><p className="mt-1 text-[9px] text-ink-muted">{event.actorName} · {date(event.scannedAt)}</p></div><div className="flex shrink-0 items-center gap-1.5"><span className="rounded-full bg-surface-soft px-2.5 py-1 text-[9px] font-medium text-ink-muted">{event.context === "RECEIVING" ? "Entrada" : event.context === "DISPATCH" ? "Salida" : "Consulta"}</span><span className={`rounded-full px-2.5 py-1 text-[9px] font-medium ${event.result === "MATCHED" ? "bg-green/10 text-green" : "bg-amber/10 text-amber"}`}>{event.result === "MATCHED" ? "Coincidió" : event.result === "INACTIVE" ? "Inactivo" : "Sin coincidencia"}</span><span className="rounded-full border border-line px-2.5 py-1 text-[9px] text-ink-muted">{event.source === "CAMERA" ? "Cámara" : "Pistola"}</span></div></article>)}</div>}
      </section>
    </AppShell>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return <article className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-4"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand">{icon}</span><div><p className="text-[10px] text-ink-muted">{label}</p><p className="tabular mt-1 text-xl font-semibold tracking-tight">{value}</p></div></article>;
}
