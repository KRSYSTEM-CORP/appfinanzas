export type InvoiceDraft = {
  supplier: string; invoiceDate: string; reference: string; control: string;
  taxId?: string; taxAddress?: string;
  lines: { productId: string; quantity: string; description?: string }[];
  hasFile: boolean;
};

export function emptyInvoiceDraft(): InvoiceDraft {
  return { supplier: "", invoiceDate: "", reference: "", control: "",
    lines: [{ productId: "", quantity: "1" }], hasFile: false };
}

export function invoiceDraftHasData(draft: InvoiceDraft): boolean {
  return Boolean(draft.hasFile || draft.supplier || draft.taxId || draft.taxAddress || draft.invoiceDate || draft.reference || draft.control ||
    draft.lines.length !== 1 || draft.lines.some(line =>
      line.productId || line.description || line.quantity !== "1"));
}

/** A replacement or removal only clears the invoice fields after explicit consent. */
export function discardInvoiceDraft(draft: InvoiceDraft, approved: boolean): InvoiceDraft {
  return !invoiceDraftHasData(draft) || approved ? emptyInvoiceDraft() : draft;
}
