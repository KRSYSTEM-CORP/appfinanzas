import { createHash } from "node:crypto";

export function purchaseOrderVersion(
  order: { id: string; supplierName: string; supplierTaxId: string | null; supplierTaxAddress: string | null;
    orderDate: Date; invoiceDate: Date | null; invoiceReference: string | null; controlNumber: string | null; notes: string | null },
  items: { id: string; productId: string; quantityOrdered: { toString(): string }; invoiceDescription: string | null }[],
) {
  const lines = items.map(item => [item.id, item.productId, item.quantityOrdered.toString(), item.invoiceDescription])
    .sort((a,b) => String(a[0]).localeCompare(String(b[0])));
  return createHash("sha256").update(JSON.stringify([
    order.id, order.supplierName, order.supplierTaxId, order.supplierTaxAddress, order.orderDate.toISOString(),
    order.invoiceDate?.toISOString() ?? null, order.invoiceReference, order.controlNumber, order.notes, lines,
  ])).digest("hex");
}
