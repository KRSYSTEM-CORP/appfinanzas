import Link from "next/link";
import { ArrowLeft, FileText, PackageCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { DeletePurchaseOrderButton } from "@/components/delete-purchase-order-button";
import { CreateReceiptButton } from "@/components/create-receipt-button";
import { InvoiceAttachmentLink } from "@/components/invoice-attachment-link";
import { InvoiceUpload } from "@/components/invoice-upload";
import { requireInvexAdmin } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";
import { attachInvoiceToPurchaseOrder } from "@/lib/warehouse-actions";
import { validateInvoiceFields } from "@/lib/invoice-review";

export const dynamic = "force-dynamic";
const quantity = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "long", timeZone: "UTC" }).format(value);

function InvoiceFieldsSummary({ value }: { value: unknown }) {
  const fields = validateInvoiceFields(value);
  if (!fields) return null;
  return <details className="mt-2 text-xs text-ink-muted">
    <summary className="cursor-pointer font-semibold text-brand">Ver datos de la factura</summary>
    <p className="mt-2">{fields.supplierName} · {fields.supplierTaxId}</p>
    <p>{fields.supplierTaxAddress}</p>
    <p>{fields.invoiceDate} · Factura {fields.invoiceReference} · Control {fields.controlNumber}</p>
    <ul className="mt-2 list-disc pl-4">{fields.descriptions.map((description, i) =>
      <li key={i}>{description} · {fields.quantities[i]}</li>)}</ul>
  </details>;
}

export default async function PurchaseOrderDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ attachment?: string }> }) {
  const session = await requireInvexAdmin();
  const { id } = await params;
  const attachmentPending = (await searchParams).attachment === "pending";
  const data = await withActiveTenant(session, async (tx) => {
    const order = await tx.invexPurchaseOrder.findFirst({
      where: { id, companyId: session.companyId, ...(session.branchId ? { branchId: session.branchId } : {}) },
      select: { id: true, branchId: true, orderNumber: true, supplierName: true, supplierTaxId: true, supplierTaxAddress: true, orderDate: true, invoiceReference: true, controlNumber: true, invoiceDate: true, notes: true, createdAt: true, createdById: true, cancelledAt: true },
    });
    if (!order) return null;
    const [items, attachments, receipts, creator] = await Promise.all([
      tx.invexPurchaseOrderItem.findMany({ where: { companyId: session.companyId, branchId: order.branchId, purchaseOrderId: order.id }, orderBy: { createdAt: "asc" }, select: { id: true, productId: true, productName: true, invoiceDescription: true, sku: true, quantityOrdered: true } }),
      tx.invexPurchaseOrderAttachment.findMany({ where: { companyId: session.companyId, branchId: order.branchId, purchaseOrderId: order.id }, orderBy: { createdAt: "desc" }, select: { id: true, objectKey: true, contentType: true, sizeBytes: true, createdAt: true, invoiceFields: true } }),
      tx.invexReceipt.findMany({ where: { companyId: session.companyId, branchId: order.branchId, purchaseOrderId: order.id }, orderBy: { createdAt: "desc" }, select: { id: true, reference: true, status: true, createdAt: true, confirmedAt: true } }),
      order.createdById ? tx.user.findFirst({ where: { id: order.createdById, companyId: session.companyId }, select: { firstName: true, lastName: true, email: true } }) : Promise.resolve(null),
    ]);
    return { ...order, creator: creator ? [creator.firstName, creator.lastName].filter(Boolean).join(" ") || creator.email : "Perfil archivado", items, attachments, receipts };
  });
  if (!data) return <AppShell session={session} active="/ordenes"><Link href="/ordenes" className="text-xs text-brand">Volver a órdenes</Link><h1 className="mt-4 text-xl font-semibold">No encontramos esta orden</h1></AppShell>;

  return (
    <AppShell session={session} active="/ordenes">
      <Link href="/ordenes" className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-brand"><ArrowLeft className="size-3.5" />Órdenes de compra</Link>
      <section className="mt-4 flex flex-col justify-between gap-4 rounded-[22px] border border-line bg-surface p-4 sm:flex-row sm:items-start sm:p-5"><div><p className="text-xs font-medium text-ink-muted">{data.supplierName}</p><h1 className="mt-1 text-[26px] font-semibold tracking-tight">{data.orderNumber}</h1><p className="mt-2 text-xs text-ink-muted">Compra registrada el {date(data.orderDate)} por {data.creator}{data.invoiceReference ? ` · Factura ${data.invoiceReference}` : ""}</p>{data.supplierTaxId && <p className="mt-1 text-xs text-ink-muted">RIF {data.supplierTaxId}</p>}{data.supplierTaxAddress && <p className="mt-1 text-xs text-ink-muted">{data.supplierTaxAddress}</p>}{data.controlNumber && <p className="mt-1 text-xs text-ink-muted">Control {data.controlNumber}</p>}{data.invoiceDate && <p className="mt-1 text-xs text-ink-muted">Fecha de factura {date(data.invoiceDate)}</p>}{data.notes && <p className="mt-3 max-w-2xl text-xs leading-5 text-ink-muted">{data.notes}</p>}</div>{data.cancelledAt ? <span className="rounded-xl bg-red/10 px-3 py-2 text-xs font-semibold text-red">Eliminada {date(data.cancelledAt)}</span> : <div className="flex flex-wrap items-start gap-2">{data.receipts.length === 0 && <Link href={`/ordenes/${data.id}/factura`} className="inline-flex min-h-10 items-center rounded-xl border border-brand/25 px-3 text-xs font-semibold text-brand">Leer factura y revisar datos</Link>}<CreateReceiptButton purchaseOrderId={data.id} />{data.receipts.some((receipt) => receipt.status === "CONFIRMED") ? <p className="max-w-48 text-[11px] text-ink-muted">Tiene entradas confirmadas y se conserva en el historial.</p> : <DeletePurchaseOrderButton orderId={data.id} />}</div>}</section>

      <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface"><div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><PackageCheck className="size-4" /></span><div><h2 className="text-sm font-semibold">Productos de la orden</h2><p className="mt-0.5 text-[10px] text-ink-muted">Cantidades expresadas en unidades de producto</p></div></div>{data.items.length === 0 ? <p className="px-5 py-8 text-xs text-ink-muted">Esta orden no tiene productos.</p> : <div className="divide-y divide-line">{data.items.map((item) => <article key={item.id} className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5"><div className="min-w-0"><p className="truncate text-xs font-semibold">{item.productName}</p><p className="mt-1 text-[10px] text-ink-muted">{item.sku ?? "Sin SKU"}{item.invoiceDescription ? ` · Factura: ${item.invoiceDescription}` : ""}</p></div><p className="tabular shrink-0 text-sm font-semibold">{quantity(Number(item.quantityOrdered))}</p></article>)}</div>}</section>

      {attachmentPending && <p role="alert" className="mt-4 rounded-xl bg-amber/10 p-4 text-sm text-amber">La orden se guardó. No se pudo adjuntar la factura. Vuelve a cargarla en la sección Factura de compra.</p>}
      <section className="mt-5 rounded-[22px] border border-line bg-surface p-4 sm:p-5"><div className="mb-4 flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-surface-soft text-ink-muted"><FileText className="size-4" /></span><div><h2 className="text-sm font-semibold">Factura de compra</h2><p className="mt-0.5 text-[10px] text-ink-muted">Las imágenes se comprimen y se guardan en almacenamiento privado R2.</p></div></div>{!data.cancelledAt && (data.receipts.length === 0
        ? <Link href={`/ordenes/${data.id}/factura`} className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 text-sm font-semibold text-white">Leer factura y revisar datos</Link>
        : <><p className="mb-3 text-sm text-ink-muted">La orden ya tiene recepciones. Los datos de la factura se guardan en su historial sin cambiar las entradas.</p><InvoiceUpload purchaseOrderId={data.id} onUploaded={attachInvoiceToPurchaseOrder.bind(null, data.id)} /></>)}{data.attachments.length > 0 && <div className="mt-3 divide-y divide-line rounded-xl border border-line">{data.attachments.map((file) => <div key={file.id} className="flex items-center justify-between gap-3 px-3 py-3"><div><p className="text-xs font-medium">Factura de compra</p><p className="mt-1 text-[10px] text-ink-muted">{new Intl.NumberFormat("es-VE").format(Number(file.sizeBytes) / 1024)} KB · {date(file.createdAt)}</p><InvoiceFieldsSummary value={file.invoiceFields} /></div><InvoiceAttachmentLink attachmentId={file.id} contentType={file.contentType} /></div>)}</div>}</section>

      <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface"><div className="border-b border-line px-4 py-4 sm:px-5"><h2 className="text-sm font-semibold">Confirmaciones de almacén</h2><p className="mt-1 text-[10px] text-ink-muted">Una orden puede tener más de una entrada parcial.</p></div>{data.receipts.length === 0 ? <p className="px-5 py-7 text-xs text-ink-muted">No hay recepciones relacionadas.</p> : <div className="divide-y divide-line">{data.receipts.map((receipt) => <Link key={receipt.id} href={`/recepciones/${receipt.id}`} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface-soft/50 sm:px-5"><div><p className="text-xs font-semibold">{receipt.reference}</p><p className="mt-1 text-[10px] text-ink-muted">{receipt.confirmedAt ? `Confirmada ${date(receipt.confirmedAt)}` : `Creada ${date(receipt.createdAt)}`}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${receipt.status === "CONFIRMED" ? "bg-green/10 text-green" : "bg-amber/10 text-amber"}`}>{receipt.status === "CONFIRMED" ? "Ingresó al almacén" : receipt.status === "CANCELLED" ? "Cancelada" : "Pendiente"}</span></Link>)}</div>}</section>
    </AppShell>
  );
}
