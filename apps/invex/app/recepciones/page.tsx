import Link from "next/link";
import { ArrowDownToLine, ClipboardCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { CreateReceiptButton } from "@/components/create-receipt-button";
import { PageNavigation } from "@/components/page-navigation";
import { requireInvexAdmin } from "@/lib/guards";
import { pageWindow } from "@/lib/pagination";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "UTC" }).format(value);

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ pagina?: string; ordenesPagina?: string }> }) {
  const session = await requireInvexAdmin();
  const params = await searchParams;
  if (!session.branchId) return <AppShell session={session} active="/recepciones"><p className="text-sm text-ink-muted">Tu perfil necesita una sucursal activa.</p></AppShell>;
  const branchId = session.branchId;
  const data = await withActiveTenant(session, async (tx) => {
    const scope = { companyId: session.companyId, branchId };
    const [orderCount, receiptCount] = await Promise.all([
      tx.invexPurchaseOrder.count({ where: { ...scope, cancelledAt: null } }),
      tx.invexReceipt.count({ where: scope }),
    ]);
    const orderPage = pageWindow(params.ordenesPagina, orderCount, 25);
    const receiptPage = pageWindow(params.pagina, receiptCount, 25);
    const [orders, receipts] = await Promise.all([
      tx.invexPurchaseOrder.findMany({ where: { ...scope, cancelledAt: null }, orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }, { id: "desc" }], skip: orderPage.skip, take: orderPage.take, select: { id: true, orderNumber: true, supplierName: true, orderDate: true } }),
      tx.invexReceipt.findMany({ where: scope, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: receiptPage.skip, take: receiptPage.take, select: { id: true, reference: true, purchaseOrderId: true, status: true, createdAt: true, confirmedAt: true, createdById: true, confirmedById: true } }),
    ]);
    const ordersById = new Map(orders.map((order) => [order.id, order]));
    const allOrderIds = [...new Set(receipts.map((receipt) => receipt.purchaseOrderId))];
    const linkedOrders = allOrderIds.length ? await tx.invexPurchaseOrder.findMany({ where: { companyId: session.companyId, branchId, id: { in: allOrderIds } }, select: { id: true, orderNumber: true, supplierName: true, orderDate: true } }) : [];
    const linkedMap = new Map(linkedOrders.map((order) => [order.id, order]));
    const userIds = [...new Set(receipts.flatMap((receipt) => [receipt.createdById, receipt.confirmedById].filter((id): id is string => Boolean(id))))];
    const users = userIds.length ? await tx.user.findMany({ where: { id: { in: userIds }, companyId: session.companyId }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const userMap = new Map(users.map((user) => [user.id, [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email]));
    return { orders, orderPage, receiptPage, receipts: receipts.map((receipt) => ({ ...receipt, actorName: (receipt.confirmedById ? userMap.get(receipt.confirmedById) : null) ?? (receipt.createdById ? userMap.get(receipt.createdById) : null) ?? "Perfil archivado", order: linkedMap.get(receipt.purchaseOrderId) ?? ordersById.get(receipt.purchaseOrderId) })) };
  });

  return (
    <AppShell session={session} active="/recepciones">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="invex-page-title">Entradas al almacén</h1><Link href="/entradas-sin-orden" className="inline-flex h-10 items-center gap-2 rounded-xl border border-brand/25 px-4 text-xs font-semibold text-brand hover:bg-brand/5"><ArrowDownToLine className="size-4" />Entrada sin orden</Link></div>
      <section className="mt-6 rounded-[22px] border border-line bg-surface"><div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><ArrowDownToLine className="size-4" /></span><div><h2 className="text-sm font-semibold">Crear confirmación de almacén</h2><p className="mt-0.5 text-[10px] text-ink-muted">Selecciona una orden reciente. La entrada no cambia existencias hasta confirmarla.</p></div></div>{data.orders.length === 0 ? <p className="px-5 py-8 text-xs text-ink-muted">Primero registra una orden de compra.</p> : <div className="divide-y divide-line">{data.orders.map((order) => <article key={order.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div className="min-w-0"><p className="text-xs font-semibold">{order.orderNumber}<span className="mx-2 font-normal text-ink-muted">·</span>{date(order.orderDate)}</p><p className="mt-1 truncate text-[11px] text-ink-muted">{order.supplierName}</p></div><CreateReceiptButton purchaseOrderId={order.id} /></article>)}</div>}<PageNavigation base="/recepciones" params={{ pagina: String(data.receiptPage.page) }} queryKey="ordenesPagina" page={data.orderPage.page} pages={data.orderPage.pages} label="Páginas de órdenes para recepción" /></section>
      <section className="mt-6 overflow-hidden rounded-[22px] border border-line bg-surface"><div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">Historial de entradas</h2><p className="mt-1 text-[10px] text-ink-muted">La persona que confirma queda registrada en movimientos de stock.</p></div><ClipboardCheck className="size-4 text-ink-muted" /></div>{data.receipts.length === 0 ? <p className="px-5 py-8 text-xs text-ink-muted">Aún no hay confirmaciones de almacén.</p> : <div className="divide-y divide-line">{data.receipts.map((receipt) => <Link key={receipt.id} href={`/recepciones/${receipt.id}`} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface-soft/50 sm:px-5"><div className="min-w-0"><p className="text-xs font-semibold">{receipt.reference}<span className="mx-2 font-normal text-ink-muted">·</span>{receipt.order?.orderNumber ?? "Orden archivada"}</p><p className="mt-1 truncate text-[10px] text-ink-muted">{receipt.order?.supplierName ?? "Proveedor"} · {date(receipt.confirmedAt ?? receipt.createdAt)} · {receipt.status === "CONFIRMED" ? "Confirmó" : "Creó"} {receipt.actorName}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-medium ${receipt.status === "CONFIRMED" ? "bg-green/10 text-green" : receipt.status === "CANCELLED" ? "bg-red/10 text-red" : "bg-amber/10 text-amber"}`}>{receipt.status === "CONFIRMED" ? "Confirmada" : receipt.status === "CANCELLED" ? "Cancelada" : "Pendiente"}</span></Link>)}</div>}<PageNavigation base="/recepciones" params={{ ordenesPagina: String(data.orderPage.page) }} page={data.receiptPage.page} pages={data.receiptPage.pages} label="Páginas de entradas" /></section>
    </AppShell>
  );
}
