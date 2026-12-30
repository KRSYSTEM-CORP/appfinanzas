"use client";

import { MAX_INVOICE_IMAGE_BYTES, MAX_INVOICE_PDF_BYTES, type InvoiceContentType } from "@/lib/invoice-policy";

const MAX_SOURCE_IMAGE_BYTES = 32 * 1024 * 1024;
const TARGET_IMAGE_BYTES = 4 * 1024 * 1024;
const ARCHIVE_EDGE = 2200;
const READ_EDGE = 3600;
const MAX_READ_BYTES = 8 * 1024 * 1024;

export type InvoiceUploadContentType = InvoiceContentType;
export type PreparedInvoiceFile = {
  /** Compressed copy for permanent storage. */
  file: File;
  /** Higher resolution copy used only for the local server's OCR. */
  readFile: File;
  originalSizeBytes: number;
  wasCompressed: boolean;
};

const typesByExtension: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  avif: "image/avif", heic: "image/heic", heif: "image/heif", pdf: "application/pdf",
};
const acceptedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/heif"]);

function fileError(message: string): Error { return new Error(message); }

function encodeCanvas(canvas: HTMLCanvasElement, type: "image/webp" | "image/jpeg", quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(fileError("No se pudo preparar la imagen.")), type, quality);
  });
}

async function encodeArchive(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const webp = await encodeCanvas(canvas, "image/webp", quality);
  if (webp.type === "image/webp") return webp;
  const jpeg = await encodeCanvas(canvas, "image/jpeg", quality);
  if (jpeg.type !== "image/jpeg") throw fileError("El navegador no pudo convertir la imagen.");
  return jpeg;
}

function namedFile(blob: Blob, originalName: string): File {
  const basename = originalName.replace(/\.[^.]+$/, "") || "factura";
  return new File([blob], basename + (blob.type === "image/webp" ? ".webp" : ".jpg"), {
    type: blob.type, lastModified: Date.now(),
  });
}

type DecodedImage = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch { /* Some mobile browsers only decode through an image element. */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(fileError("No se pudo abrir la foto."));
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function drawAtEdge(image: DecodedImage, edge: number): HTMLCanvasElement {
  const scale = Math.min(1, edge / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw fileError("El navegador no pudo preparar la imagen.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function prepareInvoiceFile(source: File): Promise<PreparedInvoiceFile> {
  const extension = source.name.split(".").pop()?.toLowerCase() ?? "";
  const reportedType = source.type.toLowerCase();
  const type = (!reportedType || reportedType === "application/octet-stream" ? typesByExtension[extension] : reportedType) || "";
  const file = type === source.type ? source : new File([source], source.name, { type });
  if (type === "application/pdf") {
    if (file.size < 1) throw fileError("El PDF está vacío.");
    if (file.size > MAX_INVOICE_PDF_BYTES) throw fileError("El PDF puede pesar hasta 16 MB.");
    return { file, readFile: file, originalSizeBytes: source.size, wasCompressed: false };
  }
  if (!acceptedImageTypes.has(type)) throw fileError("Adjunta una factura en formato PDF, JPEG, PNG, WebP o HEIC.");
  if (file.size < 1) throw fileError("La imagen está vacía.");
  if (file.size > MAX_SOURCE_IMAGE_BYTES) throw fileError("La foto original no puede superar 32 MB.");

  let readableSource: File = file;
  if (type === "image/heic" || type === "image/heif") {
    const response = await fetch("/api/invoices/convert-heic", {
      method: "POST", headers: { "Content-Type": type }, body: file,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { error?: string } | null;
      throw fileError(error?.error || "No se pudo convertir la foto HEIC.");
    }
    readableSource = new File([await response.blob()], "factura.jpg", { type: "image/jpeg" });
  }
  let image: DecodedImage;
  try { image = await decodeImage(readableSource); }
  catch { throw fileError("No se pudo leer esta imagen. Prueba con otra foto."); }
  try {
    if (image.width < 1 || image.height < 1 || image.width * image.height > 60_000_000)
      throw fileError("La foto tiene dimensiones no admitidas.");
    // Keep fine print for recognition. Storage compression must not reduce OCR quality.
    let readFile = readableSource;
    if (type !== "image/heic" && type !== "image/heif") {
      let readCanvas = drawAtEdge(image, READ_EDGE);
      let readBlob = await encodeCanvas(readCanvas, "image/jpeg", 0.96);
      for (const quality of [0.92, 0.88, 0.84]) {
        if (readBlob.size <= MAX_READ_BYTES) break;
        readBlob = await encodeCanvas(readCanvas, "image/jpeg", quality);
      }
      for (let edge = 3000; readBlob.size > MAX_READ_BYTES && edge >= 2200; edge -= 400) {
        readCanvas.width = 0;
        readCanvas.height = 0;
        readCanvas = drawAtEdge(image, edge);
        readBlob = await encodeCanvas(readCanvas, "image/jpeg", 0.9);
      }
      if (readBlob.size > MAX_READ_BYTES) throw fileError("La foto es demasiado grande para leerla.");
      readFile = namedFile(readBlob, file.name);
      readCanvas.width = 0;
      readCanvas.height = 0;
    }

    const archiveCanvas = drawAtEdge(image, ARCHIVE_EDGE);
    let archive = await encodeArchive(archiveCanvas, 0.84);
    for (const quality of [0.76, 0.68, 0.6, 0.52]) {
      if (archive.size <= TARGET_IMAGE_BYTES) break;
      archive = await encodeArchive(archiveCanvas, quality);
    }
    archiveCanvas.width = 0;
    archiveCanvas.height = 0;
    if (archive.size > MAX_INVOICE_IMAGE_BYTES) throw fileError("La imagen comprimida supera el límite de 8 MB.");
    return { file: namedFile(archive, file.name), readFile, originalSizeBytes: source.size, wasCompressed: true };
  } finally {
    image.close();
  }
}
