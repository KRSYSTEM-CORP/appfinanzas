import "server-only";

import { randomUUID } from "node:crypto";
import { CopyObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { matchesInvoiceSignature } from "@/lib/invoice-file-signature";
import { INVOICE_CONTENT_TYPES, MAX_INVOICE_IMAGE_BYTES, MAX_INVOICE_PDF_BYTES, type InvoiceContentType } from "@/lib/invoice-policy";

export const R2_UPLOAD_URL_TTL_SECONDS = 180;
export const R2_DOWNLOAD_URL_TTL_SECONDS = 180;

export class InvoiceFileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceFileValidationError";
  }
}

export class R2ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "R2ConfigurationError";
  }
}

let client: S3Client | null = null;

function getR2Config() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET?.trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new R2ConfigurationError(
      "R2 no está configurado. Define R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y R2_BUCKET en el servidor."
    );
  }

  if (!/^[a-zA-Z0-9-]+$/.test(accountId) || bucket.includes("/")) {
    throw new R2ConfigurationError("La cuenta o el bucket de R2 no tiene un formato válido.");
  }

  return { accountId, accessKeyId, secretAccessKey, bucket };
}

function getR2Client(): { client: S3Client; bucket: string } {
  const config = getR2Config();
  if (!client) {
    client = new S3Client({
      region: "auto",
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      // Presigned browser PUTs have no body at signing time. Avoid an empty-body
      // checksum being added by newer SDK defaults.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }
  return { client, bucket: config.bucket };
}

function safePathSegment(label: string, value: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
    throw new InvoiceFileValidationError(`El identificador de ${label} no es válido para el almacenamiento.`);
  }
  return value;
}

export function validateInvoiceFile(contentType: string, sizeBytes: number): InvoiceContentType {
  if (!(INVOICE_CONTENT_TYPES as readonly string[]).includes(contentType)) {
    throw new InvoiceFileValidationError("Adjunta una factura en formato PDF, JPEG o WebP.");
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
    throw new InvoiceFileValidationError("El archivo está vacío o su tamaño no es válido.");
  }

  const maxBytes = contentType === "application/pdf" ? MAX_INVOICE_PDF_BYTES : MAX_INVOICE_IMAGE_BYTES;
  if (sizeBytes > maxBytes) {
    const limitMb = Math.floor(maxBytes / (1024 * 1024));
    throw new InvoiceFileValidationError(`El archivo supera el límite de ${limitMb} MB.`);
  }
  return contentType as InvoiceContentType;
}

function invoiceKeyForPurchaseOrder(input: {
  companyId: string;
  branchId: string;
  purchaseOrderId: string;
  objectKey: string;
}): string {
  const companyId = safePathSegment("empresa", input.companyId);
  const branchId = safePathSegment("sucursal", input.branchId);
  const purchaseOrderId = safePathSegment("orden de compra", input.purchaseOrderId);
  const prefix = `companies/${companyId}/branches/${branchId}/purchase-orders/${purchaseOrderId}/`;
  const filename = input.objectKey.startsWith(prefix) ? input.objectKey.slice(prefix.length) : "";
  if (
    !input.objectKey.startsWith(prefix) ||
    input.objectKey.length > 512 ||
    input.objectKey.includes("..") ||
    input.objectKey.includes("\\") ||
    input.objectKey.includes("//") ||
    !/^[a-f0-9-]{36}\.(?:jpg|webp|pdf)$/i.test(filename)
  ) {
    throw new InvoiceFileValidationError("El archivo no pertenece a esta orden de compra.");
  }
  return input.objectKey;
}

export async function createInvoiceUploadUrl(input: {
  companyId: string;
  branchId: string;
  purchaseOrderId: string;
  contentType: string;
  sizeBytes: number;
}): Promise<{ uploadUrl: string; objectKey: string; contentType: InvoiceContentType; expiresIn: number }> {
  const companyId = safePathSegment("empresa", input.companyId);
  const branchId = safePathSegment("sucursal", input.branchId);
  const purchaseOrderId = safePathSegment("orden de compra", input.purchaseOrderId);
  const contentType = validateInvoiceFile(input.contentType, input.sizeBytes);
  const { client: r2, bucket } = getR2Client();
  const extension = contentType === "application/pdf" ? "pdf" : contentType === "image/webp" ? "webp" : "jpg";
  const objectKey = `incoming/companies/${companyId}/branches/${branchId}/purchase-orders/${purchaseOrderId}/${randomUUID()}.${extension}`;
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: input.sizeBytes,
  });
  const uploadUrl = await getSignedUrl(r2, command, { expiresIn: R2_UPLOAD_URL_TTL_SECONDS, signableHeaders: new Set(["content-type", "content-length"]) });
  return { uploadUrl, objectKey, contentType, expiresIn: R2_UPLOAD_URL_TTL_SECONDS };
}

export async function createInvoiceDownloadUrl(input: {
  companyId: string;
  branchId: string;
  purchaseOrderId: string;
  objectKey: string;
  contentType: string;
}): Promise<{ downloadUrl: string; contentType: InvoiceContentType; expiresIn: number }> {
  const objectKey = invoiceKeyForPurchaseOrder(input);
  const contentType = validateInvoiceFile(input.contentType, 1);
  const expectedExtension = contentType === "application/pdf" ? ".pdf" : contentType === "image/webp" ? ".webp" : ".jpg";
  if (!objectKey.endsWith(expectedExtension)) {
    throw new InvoiceFileValidationError("El tipo de factura no coincide con el archivo almacenado.");
  }
  const { client: r2, bucket } = getR2Client();
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ResponseContentType: contentType,
    ResponseContentDisposition: "inline",
  });
  const downloadUrl = await getSignedUrl(r2, command, { expiresIn: R2_DOWNLOAD_URL_TTL_SECONDS });
  return { downloadUrl, contentType, expiresIn: R2_DOWNLOAD_URL_TTL_SECONDS };
}

export async function verifyInvoiceObject(input: {
  companyId: string;
  branchId: string;
  purchaseOrderId: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
}): Promise<void> {
  const objectKey = invoiceKeyForPurchaseOrder(input);
  const contentType = validateInvoiceFile(input.contentType, input.sizeBytes);
  const { client: r2, bucket } = getR2Client();
  const head = await r2.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
  const storedType = head.ContentType?.split(";")[0].trim().toLowerCase();
  if (head.ContentLength !== input.sizeBytes || storedType !== contentType) {
    throw new InvoiceFileValidationError("El archivo guardado no coincide con el tipo y tamaño declarados.");
  }
}

type InvoiceObjectInput = {
  companyId: string;
  branchId: string;
  purchaseOrderId: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
};

/** Derive the stable server-only destination from a scoped staging key. */
export function finalInvoiceObjectKey(input: InvoiceObjectInput): string {
  const companyId = safePathSegment("empresa", input.companyId);
  const branchId = safePathSegment("sucursal", input.branchId);
  const purchaseOrderId = safePathSegment("orden de compra", input.purchaseOrderId);
  const contentType = validateInvoiceFile(input.contentType, input.sizeBytes);
  const prefix = `companies/${companyId}/branches/${branchId}/purchase-orders/${purchaseOrderId}/`;
  const stagingPrefix = `incoming/${prefix}`;
  const filename = input.objectKey.startsWith(stagingPrefix) ? input.objectKey.slice(stagingPrefix.length) : "";
  const extension = contentType === "application/pdf" ? "pdf" : contentType === "image/webp" ? "webp" : "jpg";
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(?:jpg|webp|pdf)$/i.test(filename) ||
      !filename.endsWith(`.${extension}`)) {
    throw new InvoiceFileValidationError("El archivo no pertenece a esta orden de compra.");
  }
  return invoiceKeyForPurchaseOrder({ ...input, objectKey: `${prefix}${filename}` });
}

/**
 * Copy the uploaded staging object to a key that is never issued as a PUT URL.
 * Call while holding the attachment's database lock, after checking for an
 * already-linked final key. The source ETag prevents a concurrent replacement.
 */
export async function finalizeInvoiceObject(input: InvoiceObjectInput): Promise<{ objectKey: string }> {
  const objectKey = finalInvoiceObjectKey(input);
  const contentType = validateInvoiceFile(input.contentType, input.sizeBytes);
  const { client: r2, bucket } = getR2Client();
  const abortSignal = AbortSignal.timeout(12_000);
  const head = await r2.send(new HeadObjectCommand({ Bucket: bucket, Key: input.objectKey }), { abortSignal });
  if (!head.ETag || head.ContentLength !== input.sizeBytes || head.ContentType?.split(";")[0].trim().toLowerCase() !== contentType) {
    throw new InvoiceFileValidationError("El archivo guardado no coincide con el tipo y tamaño declarados.");
  }
  const prefix = await r2.send(new GetObjectCommand({
    Bucket: bucket, Key: input.objectKey, Range: "bytes=0-15", IfMatch: head.ETag,
  }), { abortSignal });
  const bytes = await prefix.Body?.transformToByteArray();
  if (!bytes || !matchesInvoiceSignature(bytes, contentType)) {
    throw new InvoiceFileValidationError("El contenido del archivo no coincide con su formato.");
  }
  const source = [bucket, ...input.objectKey.split("/")].map(encodeURIComponent).join("/");
  await r2.send(new CopyObjectCommand({
    Bucket: bucket, Key: objectKey, CopySource: source, CopySourceIfMatch: head.ETag,
    MetadataDirective: "REPLACE", ContentType: contentType, ContentDisposition: "inline",
  }), { abortSignal });
  const finalHead = await r2.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }), { abortSignal });
  if (finalHead.ContentLength !== input.sizeBytes || finalHead.ContentType?.split(";")[0].trim().toLowerCase() !== contentType) {
    throw new InvoiceFileValidationError("No se pudo validar la factura guardada.");
  }
  return { objectKey };
}
