export const MAX_INVOICE_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_INVOICE_PDF_BYTES = 16 * 1024 * 1024;

export const INVOICE_CONTENT_TYPES = ["image/jpeg", "image/webp", "application/pdf"] as const;
export type InvoiceContentType = (typeof INVOICE_CONTENT_TYPES)[number];
