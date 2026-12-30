import type { InvoiceFields } from "./invoice-extraction";

export function normalizeSupplierTaxId(value: string): string {
  const match = value.trim().match(/^([JVGEPC])[ .-]*(\d{7,9})[ .-]*(\d)$/i);
  return match ? `${match[1].toUpperCase()}-${match[2]}-${match[3]}` : value.trim().toUpperCase();
}

export function emptyInvoiceFields(): InvoiceFields {
  return { supplierName: "", supplierTaxId: "", supplierTaxAddress: "", invoiceDate: "",
    invoiceReference: "", controlNumber: "", descriptions: [""], quantities: [""] };
}

/** Validate untrusted invoice data before storing it with an attachment. */
export function validateInvoiceFields(input: unknown): InvoiceFields | null {
  if (!input || typeof input !== "object") return null;
  const f = input as Record<string, unknown>;
  const string = (key: string, max: number) => typeof f[key] === "string" && f[key].trim().length <= max ? f[key].trim() : "";
  const supplierName = string("supplierName", 160), supplierTaxId = normalizeSupplierTaxId(string("supplierTaxId", 32));
  const supplierTaxAddress = string("supplierTaxAddress", 300), invoiceDate = string("invoiceDate", 10);
  const invoiceReference = string("invoiceReference", 100), controlNumber = string("controlNumber", 100);
  const date = new Date(invoiceDate + "T00:00:00Z");
  if (!supplierName || !/^[JVGEPC]-\d{7,9}-\d$/.test(supplierTaxId) || !supplierTaxAddress ||
    !invoiceReference || !controlNumber || !/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) ||
    Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== invoiceDate ||
    !Array.isArray(f.descriptions) || !Array.isArray(f.quantities) || !f.descriptions.length ||
    f.descriptions.length > 100 || f.descriptions.length !== f.quantities.length) return null;
  const descriptions: string[] = [], quantities: string[] = [];
  for (let i = 0; i < f.descriptions.length; i++) {
    const d: unknown = f.descriptions[i], q: unknown = f.quantities[i];
    if (typeof d !== "string" || !d.trim() || d.trim().length > 500 || typeof q !== "string") return null;
    const quantity = q.trim().replace(",", ".");
    if (!/^\d+(?:\.\d{1,3})?$/.test(quantity) || Number(quantity) <= 0 || Number(quantity) > 99_999_999_999) return null;
    descriptions.push(d.trim()); quantities.push(quantity);
  }
  return { supplierName, supplierTaxId, supplierTaxAddress, invoiceDate, invoiceReference, controlNumber, descriptions, quantities };
}
