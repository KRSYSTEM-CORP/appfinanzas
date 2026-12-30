import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { PurchaseOrderForm } from "@/components/purchase-order-form";
import { requireInvexAdmin } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";
import { purchaseOrderVersion } from "@/lib/purchase-order-version";

export const dynamic = "force-dynamic";

export default async function OrderInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireInvexAdmin();
  const { id } = await params;
  const branchId = session.branchId;
  const data = branchId ? await withActiveTenant(session, async tx => {
    const scope = { companyId: session.companyId, branchId };
    const order = await tx.invexPurchaseOrder.findFirst({ where: { ...scope, id, cancelledAt: null },
      select: { id: true, supplierName: true, supplierTaxId: true, supplierTaxAddress: true, orderDate: true,
        invoiceDate: true, invoiceReference: true, controlNumber: true, notes: true } });
    if (!order || await tx.invexReceipt.count({ where: { ...scope, purchaseOrderId: id } })) return null;
    const [items, products] = await Promise.all([
      tx.invexPurchaseOrderItem.findMany({ where: { ...scope, purchaseOrderId: id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, productId: true, quantityOrdered: true, invoiceDescription: true } }),
      tx.product.findMany({ where: { ...scope, isActive: true, trackStock: true }, orderBy: [{ name: "asc" }, { id: "asc" }],
        take: 50, select: { id: true, name: true, sku: true, unit: true } }),
    ]);
    const selected = items.length ? await tx.product.findMany({ where: { ...scope, id: { in: items.map(i => i.productId) }, isActive: true, trackStock: true },
      select: { id: true, name: true, sku: true, unit: true } }) : [];
    return { order, items, products: [...new Map([...products, ...selected].map(p => [p.id, p])).values()] };
  }) : null;
  return <AppShell session={session} active="/ordenes">
    <Link href={`/ordenes/${encodeURIComponent(id)}`} className="text-sm font-semibold text-brand">Volver a la orden</Link>
    <h1 className="invex-page-title mt-4">Datos de factura</h1>
    {data ? <section className="mt-5 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <p className="mb-4 text-sm text-ink-muted">Carga la factura, revisa los datos y confirma los cambios de esta orden.</p>
      <PurchaseOrderForm products={data.products} existing={{
        id: data.order.id, version: purchaseOrderVersion(data.order, data.items),
        supplier: data.order.supplierName, taxId: data.order.supplierTaxId ?? "", taxAddress: data.order.supplierTaxAddress ?? "",
        invoiceDate: data.order.invoiceDate?.toISOString().slice(0,10) ?? "", reference: data.order.invoiceReference ?? "",
        control: data.order.controlNumber ?? "", orderDate: data.order.orderDate.toISOString().slice(0,10),
        notes: data.order.notes ?? "", lines: data.items.map(i => ({ productId: i.productId,
          quantity: i.quantityOrdered.toString(), description: i.invoiceDescription ?? undefined })),
      }} />
    </section> : <p className="mt-4 text-sm text-ink-muted">La orden no está disponible o ya tiene recepciones. Su historial se conserva.</p>}
  </AppShell>;
}
