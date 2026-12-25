import Link from "next/link";
import { ArrowUpRight, Plus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PurchaseOrderForm } from "@/components/purchase-order-form";
import { ProductCreateDialog } from "@/components/product-create-dialog";
import { PageNavigation } from "@/components/page-navigation";
import { requireInvexAdmin } from "@/lib/guards";
import { pageWindow } from "@/lib/pagination";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "UTC" }).format(value);
const quantity = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<{ vista?: string; pagina?: string }> }) {
  const session = await requireInvexAdmin();
  const params = await searchParams;
  const cancelled = params.vista === "canceladas";
  if (!session.branchId) return <AppShell session={session} active="/ordenes"><p className="text-sm text-ink-muted">Tu perfil necesita una sucursal activa.</p></AppShell>;
  const branchId = session.branchId;
  const data = await withActiveTenant(session, async (tx) => {
    const where = { companyId: session.companyId, branchId, cancelledAt: cancelled ? { not: null } : null };
    const count = await tx.invexPurchaseOrder.count({ where });
    const pagination = pageWindow(params.pagina, count, 30);
    const [products, orders] = await Promise.all([
      tx.product.findMany({
        where: { companyId: session.companyId, branchId, isActive: true, trackStock: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: 50,
        select: { id: true, name: true, sku: true, unit: true },
      }),
      tx.invexPurchaseOrder.findMany({
        where,
        orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: pagination.skip, take: pagination.take,
        select: { id: true, orderNumber: true, supplierName: true, orderDate: true, invoiceReference: true, createdAt: true, createdById: true },
      }),
    ]);
    const items = orders.length ? await tx.invexPurchaseOrderItem.findMany({
      where: { companyId: session.companyId, branchId, purchaseOrderId: { in: orders.map((order) => order.id) } },
      select: { purchaseOrderId: true, quantityOrdered: true },
    }) : [];
    const userIds = [...new Set(orders.flatMap((order) => order.createdById ? [order.createdById] : []))];
    const users = userIds.length ? await tx.user.findMany({ where: { id: { in: userIds }, companyId: session.companyId }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const userMap = new Map(users.map((user) => [user.id, [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email]));
    return { products, count, pagination, orders: orders.map((order) => ({ ...order, creator: order.createdById ? userMap.get(order.createdById) ?? "Perfil archivado" : "Perfil archivado", itemCount: items.filter((item) => item.purchaseOrderId === order.id).length, totalUnits: items.filter((item) => item.purchaseOrderId === order.id).reduce((sum, item) => sum + Number(item.quantityOrdered), 0) })) };
  });

  return (
    <AppShell session={session} active="/ordenes">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><h1 className="invex-page-title">Órdenes de compra</h1></div><a href="#nueva-orden" className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-xs font-semibold hover:bg-surface-soft"><Plus className="size-4" />Nueva orden</a></div>

      <section id="nueva-orden" className="mt-6 scroll-mt-32 rounded-[22px] border border-line bg-surface p-4 sm:p-5"><div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div className="flex items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Plus className="size-4" /></span><div><h2 className="text-sm font-semibold">Registrar compra</h2><p className="mt-0.5 text-[10px] text-ink-muted">Solo para historial y preparación de recepción.</p></div></div><ProductCreateDialog /></div><PurchaseOrderForm products={data.products} /></section>

        <section className="mt-7 overflow-hidden rounded-[22px] border border-line bg-surface"><div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">{cancelled ? "Órdenes eliminadas" : "Órdenes recientes"}</h2><p className="mt-1 text-[11px] text-ink-muted">{data.orders.length} órdenes en esta vista</p></div><Link href={cancelled ? "/ordenes" : "/ordenes?vista=canceladas"} className="rounded-xl border border-line px-3 py-2 text-[11px] font-semibold text-brand hover:bg-surface-soft">{cancelled ? "Ver activas" : "Ver eliminadas"}</Link></div>
        {data.orders.length === 0 ? <div className="px-5 py-12 text-center"><p className="text-sm font-semibold">{cancelled ? "No hay órdenes eliminadas" : "Aún no hay órdenes de compra"}</p><p className="mt-1 text-xs text-ink-muted">{cancelled ? "Las órdenes eliminadas se conservarán aquí." : "Registra una compra para crear su historial y preparar la entrada al almacén."}</p></div> : <div className="divide-y divide-line">{data.orders.map((order) => <article key={order.id} className="flex items-center justify-between gap-3 px-4 py-4 sm:px-5"><div className="min-w-0"><p className="text-xs font-semibold">{order.orderNumber}<span className="mx-2 font-normal text-ink-muted">·</span>{date(order.orderDate)}</p><p className="mt-1 truncate text-[11px] text-ink-muted">{order.supplierName}{order.invoiceReference ? ` · Factura ${order.invoiceReference}` : ""}</p><p className="mt-1 text-[10px] text-ink-muted">{order.itemCount} líneas · {quantity(order.totalUnits)} unidades · Registró {order.creator}</p></div><Link href={`/ordenes/${order.id}`} aria-label={`Ver orden ${order.orderNumber}`} className="grid size-9 shrink-0 place-items-center rounded-xl border border-line text-ink-muted hover:bg-surface-soft hover:text-brand"><ArrowUpRight className="size-4" /></Link></article>)}</div>}
        <PageNavigation base="/ordenes" params={{ vista: cancelled ? "canceladas" : undefined }} page={data.pagination.page} pages={data.pagination.pages} label="Páginas de órdenes" />
      </section>
    </AppShell>
  );
}
