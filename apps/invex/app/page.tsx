import { Activity, Boxes, Building2, LogOut, PackageCheck, ShieldCheck } from "lucide-react";
import { InvexLogo } from "@/components/invex-logo";
import { logout } from "@/lib/actions";
import { requireInvexSession } from "@/lib/guards";
import { withTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

function quantity(value: number): string {
  return new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);
}

export default async function HomePage() {
  const session = await requireInvexSession();

  const data = await withTenant(session.companyId, async (tx) => {
    const branchWhere = session.branchId ? { branchId: session.branchId } : {};
    const [user, company, branches, products, summary] = await Promise.all([
      tx.user.findFirst({
        where: { id: session.userId, companyId: session.companyId },
        select: { email: true, firstName: true, lastName: true, role: true },
      }),
      tx.company.findUnique({ where: { id: session.companyId }, select: { id: true, name: true } }),
      tx.branch.findMany({ where: { companyId: session.companyId, isActive: true }, orderBy: [{ createdAt: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
      tx.product.findMany({
        where: { companyId: session.companyId, isActive: true, trackStock: true, ...branchWhere },
        orderBy: { name: "asc" },
        take: 50,
        select: { id: true, name: true, sku: true, category: true, stock: true, lowStockThreshold: true, unit: true, branchId: true },
      }),
      tx.$queryRaw<{ total: bigint; low: bigint }[]>`
        SELECT
          COUNT(*)::bigint AS total,
          COUNT(*) FILTER (WHERE "stock" <= "lowStockThreshold")::bigint AS low
        FROM "Product"
        WHERE "companyId" = ${session.companyId}
          AND "isActive" = true
          AND "trackStock" = true
          AND (${session.branchId}::text IS NULL OR "branchId" = ${session.branchId})
      `,
    ]);
    return {
      user,
      company,
      branches,
      products: products.map((product) => ({ ...product, stock: Number(product.stock), lowStockThreshold: Number(product.lowStockThreshold) })),
      productCount: Number(summary[0]?.total ?? 0n),
      lowStockCount: Number(summary[0]?.low ?? 0n),
    };
  });

  const profileName = data.user?.firstName && data.user.lastName
    ? `${data.user.firstName} ${data.user.lastName}`
    : data.user?.email ?? "Perfil activo";
  const branchLabel = session.branchName ?? "Todas las sucursales";

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur-md sm:px-6 lg:px-10">
        <div className="flex min-w-0 items-center gap-5"><InvexLogo compact /><span className="hidden h-8 w-px bg-line sm:block" /><span className="hidden truncate text-xs text-ink-muted sm:block">{data.company?.name ?? session.companyName}</span></div>
        <div className="flex items-center gap-3">
          <span className="hidden text-right sm:block"><span className="block max-w-[190px] truncate text-xs font-semibold">{profileName}</span><span className="mt-0.5 block text-[10px] text-ink-muted">{session.roleName ?? (data.user?.role === "GERENTE" ? "Gerente" : "Vendedor")}</span></span>
          <form action={logout}><button aria-label="Cerrar sesión" title="Cerrar sesión" className="grid size-9 place-items-center rounded-xl border border-line text-ink-muted transition hover:bg-surface-soft hover:text-ink"><LogOut className="size-4" /></button></form>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] px-4 pb-12 pt-6 sm:px-6 sm:pt-9 lg:px-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><p className="text-xs font-medium text-ink-muted">{data.company?.name ?? session.companyName}</p><h1 className="mt-1 text-[28px] font-semibold tracking-tight sm:text-[34px]">Resumen de inventario</h1><p className="mt-1.5 text-sm text-ink-muted">Consulta actualizada desde KR POS. Las existencias se muestran en modo lectura.</p></div>
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-green/20 bg-green/5 px-3 py-1.5 text-[11px] font-medium text-green"><ShieldCheck className="size-3.5" />Solo consulta</span>
        </div>

        <div className="mt-6 flex items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-3 text-xs sm:px-4">
          <Building2 className="size-4 shrink-0 text-brand" />
          <span className="text-ink-muted">Sucursal:</span><strong className="truncate font-semibold">{branchLabel}</strong>
          <span className="ml-auto hidden text-ink-muted sm:block">{data.branches.length} {data.branches.length === 1 ? "sucursal activa" : "sucursales activas"}</span>
        </div>

        <section className="mt-5 grid gap-3 sm:grid-cols-3">
          <Metric icon={<Boxes className="size-4" />} label="Productos activos" value={quantity(data.productCount)} tone="brand" />
          <Metric icon={<Activity className="size-4" />} label="Por debajo del mínimo" value={quantity(data.lowStockCount)} tone="amber" />
          <Metric icon={<Building2 className="size-4" />} label="Sucursales activas" value={quantity(data.branches.length)} tone="green" />
        </section>

        <section className="mt-7 overflow-hidden rounded-[24px] border border-line bg-surface shadow-sm">
          <div className="flex flex-col gap-2 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div><h2 className="text-sm font-semibold">Productos</h2><p className="mt-1 text-xs text-ink-muted">{session.branchId ? `Existencias de ${session.branchName}` : "Existencias consolidadas por sucursal"}</p></div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted"><PackageCheck className="size-3.5" />{Math.min(data.productCount, 50)} de {data.productCount} productos</span>
          </div>
          {data.products.length === 0 ? (
            <div className="px-5 py-12 text-center"><span className="mx-auto grid size-11 place-items-center rounded-2xl bg-surface-soft text-ink-muted"><Boxes className="size-5" /></span><p className="mt-3 text-sm font-medium">No hay productos activos en esta vista</p><p className="mt-1 text-xs text-ink-muted">Cuando KR POS tenga productos asociados, aparecerán aquí.</p></div>
          ) : (
            <>
              <div className="divide-y divide-line sm:hidden">{data.products.map((product) => <ProductCard key={product.id} product={product} />)}</div>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="bg-surface-soft/60 text-[10px] font-semibold uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Producto</th><th className="px-3 py-3">Código</th><th className="px-3 py-3">Categoría</th><th className="px-3 py-3 text-right">Existencia</th><th className="px-5 py-3 text-right">Estado</th></tr></thead>
                  <tbody className="divide-y divide-line">{data.products.map((product) => { const low = product.stock <= product.lowStockThreshold; return <tr key={product.id} className="hover:bg-surface-soft/40"><td className="px-5 py-3.5"><span className="block font-semibold">{product.name}</span><span className="mt-0.5 block text-[10px] text-ink-muted">{product.unit}</span></td><td className="px-3 py-3.5 font-mono text-ink-muted">{product.sku ?? "—"}</td><td className="px-3 py-3.5 text-ink-muted">{product.category ?? "Sin categoría"}</td><td className="tabular px-3 py-3.5 text-right font-medium">{quantity(product.stock)} <span className="text-ink-muted">{product.unit}</span></td><td className="px-5 py-3.5 text-right"><Status low={low} /></td></tr>; })}</tbody>
                </table>
              </div>
            </>
          )}
        </section>
        <p className="mt-5 text-center text-[10px] leading-5 text-ink-muted">Invex muestra datos de KR POS sin modificar existencias ni productos.</p>
      </main>
    </div>
  );
}

function Metric({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone: "brand" | "amber" | "green" }) {
  const toneClass = { brand: "bg-brand/10 text-brand", amber: "bg-amber/10 text-amber", green: "bg-green/10 text-green" }[tone];
  return <article className="rounded-[20px] border border-line bg-surface p-4 sm:p-5"><div className="flex items-center justify-between"><span className="text-xs font-medium text-ink-muted">{label}</span><span className={`grid size-8 place-items-center rounded-xl ${toneClass}`}>{icon}</span></div><p className="tabular mt-3 text-2xl font-semibold tracking-tight">{value}</p></article>;
}

type ProductRow = { id: string; name: string; sku: string | null; category: string | null; stock: number; lowStockThreshold: number; unit: string; branchId: string };

function Status({ low }: { low: boolean }) {
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${low ? "bg-amber/10 text-amber" : "bg-green/10 text-green"}`}>{low ? "Revisar mínimo" : "Disponible"}</span>;
}

function ProductCard({ product }: { product: ProductRow }) {
  const low = product.stock <= product.lowStockThreshold;
  return <article className="px-4 py-3.5"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="truncate text-sm font-semibold">{product.name}</h3><p className="mt-1 truncate text-[11px] text-ink-muted">{product.sku ?? "Sin código"}{product.category ? ` · ${product.category}` : ""}</p></div><Status low={low} /></div><p className="tabular mt-3 text-xs text-ink-muted">Existencia <strong className="font-semibold text-ink">{quantity(product.stock)} {product.unit}</strong><span className="mx-2">·</span>Mínimo {quantity(product.lowStockThreshold)}</p></article>;
}
