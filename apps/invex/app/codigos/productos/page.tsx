import Link from "next/link";
import { ArrowLeft, Package } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ProductCreateDialog } from "@/components/product-create-dialog";
import { ProductCatalogRow } from "@/components/product-catalog-row";
import { requireInvexCodeAdmin } from "@/lib/guards";
import { productCatalogVersion } from "@/lib/product-catalog-store";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
type Search = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => Array.isArray(v) ? v[0] ?? "" : v ?? "";

export default async function ProductCatalogPage({ searchParams }: { searchParams: Search }) {
  const session = await requireInvexCodeAdmin();
  const search = await searchParams;
  const q = first(search.q).trim().slice(0, 100);
  const archived = first(search.estado) === "archivados";
  const requestedPage = Number(first(search.pagina));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10000) : 1;
  const size = 40;
  const branchId = session.branchId;
  if (!branchId) return <AppShell session={session} active="/codigos"><p className="text-sm text-ink-muted">Tu perfil necesita una sucursal activa.</p></AppShell>;

  const data = await withActiveTenant(session, async (tx) => {
    const where = {
      companyId: session.companyId, branchId, isActive: !archived, trackStock: true,
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { sku: { contains: q, mode: "insensitive" as const } }] } : {}),
    };
    const [count, products] = await Promise.all([
      tx.product.count({ where }),
      tx.product.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], take: size, skip: (page - 1) * size }),
    ]);
    const codes = products.length ? await tx.invexProductBarcode.findMany({
      where: { companyId: session.companyId, branchId, productId: { in: products.map((p) => p.id) }, isActive: !archived },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { productId: true, barcode: true },
    }) : [];
    const primaryCodes = new Map<string, string>();
    for (const code of codes) if (!primaryCodes.has(code.productId)) primaryCodes.set(code.productId, code.barcode);
    return { count, products: products.map((p) => ({
      id: p.id, name: p.name, sku: p.sku, category: p.category, unit: p.unit,
      stock: p.stock.toFixed(3), lowStockThreshold: p.lowStockThreshold.toFixed(3),
      isActive: p.isActive, version: productCatalogVersion(p), barcode: primaryCodes.get(p.id) ?? null,
    })) };
  });
  const href = (next: number, isArchived = archived) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (isArchived) params.set("estado", "archivados");
    if (next > 1) params.set("pagina", String(next));
    return `/codigos/productos${params.size ? `?${params.toString()}` : ""}`;
  };
  return <AppShell session={session} active="/codigos">
    <Link href="/codigos" className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-brand"><ArrowLeft className="size-4" />Códigos de barras</Link>
    <section className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="invex-page-title">Productos de almacén</h1><p className="mt-1 text-xs text-ink-muted">Catálogo de esta sucursal.</p></div>
      <ProductCreateDialog canReceive={session.canManagePurchases} />
    </section>
    <section className="mt-5 rounded-[22px] border border-line bg-surface p-4">
      <form action="/codigos/productos" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Buscar por nombre o SKU" className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand" />
        {archived && <input type="hidden" name="estado" value="archivados" />}
        <button className="h-11 rounded-xl bg-brand px-4 text-xs font-semibold text-white">Buscar</button>
      </form>
      <div className="mt-3 flex gap-2 text-xs font-semibold">
        <Link href={href(1, false)} className={`rounded-lg px-3 py-2 ${!archived ? "bg-brand/10 text-brand" : "text-ink-muted"}`}>Activos</Link>
        <Link href={href(1, true)} className={`rounded-lg px-3 py-2 ${archived ? "bg-brand/10 text-brand" : "text-ink-muted"}`}>Archivados</Link>
      </div>
    </section>
    <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-4 py-4"><Package className="size-4 text-brand" /><h2 className="text-sm font-semibold">{archived ? "Productos archivados" : "Productos activos"}</h2><span className="ml-auto text-xs text-ink-muted">{data.count}</span></div>
      {data.products.length ? <div className="divide-y divide-line">{data.products.map((product) => <ProductCatalogRow key={product.id} product={product} canReceive={session.canManagePurchases} />)}</div>
        : <p className="px-5 py-8 text-center text-xs text-ink-muted">No hay productos en esta vista.</p>}
      {(page > 1 || page * size < data.count) && <nav aria-label="Páginas del catálogo" className="flex items-center justify-between border-t border-line px-4 py-3 text-xs font-semibold text-brand">
        {page > 1 ? <Link href={href(page - 1)}>Anterior</Link> : <span />}
        <span className="text-ink-muted">Página {page}</span>
        {page * size < data.count ? <Link href={href(page + 1)}>Siguiente</Link> : <span />}
      </nav>}
    </section>
  </AppShell>;
}
