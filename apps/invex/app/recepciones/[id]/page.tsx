import Link from "next/link";
import { ArrowLeft, PackageCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ConfirmReceiptButton } from "@/components/confirm-receipt-button";
import { RemoveDraftLineButton } from "@/components/remove-draft-line-button";
import { ReceiptScanPanel } from "@/components/receipt-scan-panel";
import { requireInvexAdmin } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const quantity = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "UTC" }).format(value);

export default async function ReceiptDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireInvexAdmin();
  const { id } = await params;
  const data = await withActiveTenant(session, async (tx) => {
    const receipt = await tx.invexReceipt.findFirst({
      where: { id, companyId: session.companyId, ...(session.branchId ? { branchId: session.branchId } : {}) },
      select: { id: true, branchId: true, purchaseOrderId: true, warehouseId: true, reference: true, status: true, createdAt: true, confirmedAt: true, createdById: true, confirmedById: true },
    });
    if (!receipt) return null;
    const [order, warehouse, items, orderItems, creator, confirmer] = await Promise.all([
      tx.invexPurchaseOrder.findFirst({ where: { id: receipt.purchaseOrderId, companyId: session.companyId, branchId: receipt.branchId }, select: { id: true, orderNumber: true, supplierName: true } }),
      tx.invexWarehouse.findFirst({ where: { id: receipt.warehouseId, companyId: session.companyId, branchId: receipt.branchId }, select: { id: true, name: true } }),
      tx.invexReceiptItem.findMany({ where: { companyId: session.companyId, branchId: receipt.branchId, receiptId: receipt.id }, orderBy: { createdAt: "asc" }, select: { id: true, productId: true, quantity: true, scannedCode: true, batchNumber: true, expirationDate: true } }),
      tx.invexPurchaseOrderItem.findMany({ where: { companyId: session.companyId, branchId: receipt.branchId, purchaseOrderId: receipt.purchaseOrderId }, select: { productId: true, productName: true, sku: true, quantityOrdered: true } }),
      receipt.createdById ? tx.user.findFirst({ where: { id: receipt.createdById, companyId: session.companyId }, select: { firstName: true, lastName: true, email: true } }) : Promise.resolve(null),
      receipt.confirmedById ? tx.user.findFirst({ where: { id: receipt.confirmedById, companyId: session.companyId }, select: { firstName: true, lastName: true, email: true } }) : Promise.resolve(null),
    ]);
    const productRows = orderItems.length ? await tx.product.findMany({
      where: { companyId: session.companyId, branchId: receipt.branchId, id: { in: orderItems.map((item) => item.productId) } },
      select: { id: true, unit: true },
    }) : [];
    const orderItemMap = new Map(orderItems.map((item) => [item.productId, item]));
    const productMap = new Map(productRows.map((product) => [product.id, product]));
    return {
      ...receipt,
      order,
      warehouse,
      creatorName: creator ? [creator.firstName, creator.lastName].filter(Boolean).join(" ") || creator.email : "Perfil archivado",
      confirmerName: confirmer ? [confirmer.firstName, confirmer.lastName].filter(Boolean).join(" ") || confirmer.email : null,
      items: items.map((item) => ({ ...item, product: { ...orderItemMap.get(item.productId), unit: productMap.get(item.productId)?.unit ?? "unidad" } })),
      choices: orderItems.map((item) => ({ id: item.productId, name: item.productName, sku: item.sku, unit: productMap.get(item.productId)?.unit ?? "unidad" })),
    };
  });
  if (!data) return <AppShell session={session} active="/recepciones"><Link href="/recepciones" className="text-xs text-brand">Volver a entradas</Link><h1 className="mt-4 text-xl font-semibold">No encontramos esta recepción</h1></AppShell>;

  return (
    <AppShell session={session} active="/recepciones">
      <Link href="/recepciones" className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-brand"><ArrowLeft className="size-3.5" />Entradas</Link>
      <section className="mt-4 flex flex-col justify-between gap-4 rounded-[22px] border border-line bg-surface p-4 sm:flex-row sm:items-start sm:p-5"><div><p className="text-xs font-medium text-ink-muted">{data.order?.orderNumber ?? "Orden"} · {data.order?.supplierName ?? "Proveedor"}</p><h1 className="mt-1 text-[26px] font-semibold tracking-tight">{data.reference}</h1><p className="mt-2 text-xs text-ink-muted">{data.warehouse?.name ?? "Almacén"} · Creada {date(data.createdAt)} por {data.creatorName}</p><span className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-[10px] font-medium ${data.status === "CONFIRMED" ? "bg-green/10 text-green" : "bg-amber/10 text-amber"}`}>{data.status === "CONFIRMED" ? `Confirmada ${data.confirmedAt ? date(data.confirmedAt) : ""} · por ${data.confirmerName ?? "Perfil archivado"}` : data.status === "CANCELLED" ? "Cancelada" : "Borrador"}</span></div>{data.status === "DRAFT" && <ConfirmReceiptButton receiptId={data.id} />}</section>
      {data.status === "DRAFT" && <section data-invex-camera-context className="mt-5"><ReceiptScanPanel savedIds={data.items.map(item => item.id)} actor={session.userId} receiptId={data.id} products={data.choices} /></section>}
      <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface"><div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><PackageCheck className="size-4" /></span><div><h2 className="text-sm font-semibold">Productos escaneados</h2><p className="mt-0.5 text-[10px] text-ink-muted">{data.items.length} lecturas registradas · se suman al almacén al confirmar</p></div></div>{data.items.length === 0 ? <p className="px-5 py-8 text-xs text-ink-muted">Escanea el código de barras de cada producto.</p> : <div className="divide-y divide-line">{data.items.map((item) => <article key={item.id} className="flex items-center gap-3 px-4 py-3.5 sm:px-5"><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{item.product?.productName ?? "Producto"}</p><p className="mt-1 font-mono text-[10px] text-ink-muted">{item.scannedCode}</p>{(item.batchNumber || item.expirationDate) && <p className="mt-1 text-[10px] text-ink-muted">{item.batchNumber ? `Lote ${item.batchNumber}` : ""}{item.expirationDate ? ` · Vence ${date(item.expirationDate)}` : ""}</p>}</div><p className="tabular shrink-0 text-sm font-semibold">{quantity(Number(item.quantity))} <span className="text-[10px] font-normal text-ink-muted">{item.product?.unit ?? "unid."}</span></p>{data.status === "DRAFT" && <RemoveDraftLineButton documentType="receipt" documentId={data.id} itemId={item.id} />}</article>)}</div>}</section>
    </AppShell>
  );
}
