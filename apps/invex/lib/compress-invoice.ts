"use client";

import { MAX_INVOICE_IMAGE_BYTES, MAX_INVOICE_PDF_BYTES, type InvoiceContentType } from "@/lib/invoice-policy";

const MAX_SOURCE_IMAGE_BYTES = 32 * 1024 * 1024;
const TARGET_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_EDGE = 2200;

export type InvoiceUploadContentType = InvoiceContentType;

export type PreparedInvoiceFile = {
  file: File;
  originalSizeBytes: number;
  wasCompressed: boolean;
};

const acceptedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/heif"]);

function fileError(message: string): Error {
  return new Error(message);
}

function encodeCanvas(canvas: HTMLCanvasElement, type: "image/webp" | "image/jpeg", quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(fileError("No se pudo comprimir la imagen. Prueba con otra foto."));
        return;
      }
      resolve(blob);
    }, type, quality);
  });
}

async function encodeImage(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const webp = await encodeCanvas(canvas, "image/webp", quality);
  if (webp.type === "image/webp") return webp;
  const jpeg = await encodeCanvas(canvas, "image/jpeg", quality);
  if (jpeg.type !== "image/jpeg") throw fileError("El navegador no pudo convertir la imagen a JPEG o WebP.");
  return jpeg;
}

function outputName(originalName: string, contentType: "image/jpeg" | "image/webp"): string {
  const basename = originalName.replace(/\.[^.]+$/, "") || "factura";
  return `${basename}.${contentType === "image/webp" ? "webp" : "jpg"}`;
}

export async function prepareInvoiceFile(file: File): Promise<PreparedInvoiceFile> {
  if (file.type === "application/pdf") {
    if (file.size < 1) throw fileError("El PDF está vacío.");
    if (file.size > MAX_INVOICE_PDF_BYTES) throw fileError("El PDF puede pesar hasta 16 MB.");
    return { file, originalSizeBytes: file.size, wasCompressed: false };
  }

  if (!acceptedImageTypes.has(file.type)) {
    throw fileError("Adjunta una factura en formato PDF, JPEG, PNG o WebP.");
  }
  if (file.size < 1) throw fileError("La imagen está vacía.");
  if (file.size > MAX_SOURCE_IMAGE_BYTES) throw fileError("La foto original no puede superar 32 MB.");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw fileError("No se pudo leer esta imagen. Guarda la foto como JPEG o WebP e intenta otra vez.");
  }

  try {
    const longestEdge = Math.max(bitmap.width, bitmap.height);
    if (longestEdge < 1) throw fileError("La imagen no tiene dimensiones válidas.");

    let scale = Math.min(1, MAX_IMAGE_EDGE / longestEdge);
    let output: Blob | null = null;
    let canvas: HTMLCanvasElement | null = null;

    for (let resizeAttempt = 0; resizeAttempt < 5; resizeAttempt += 1) {
      canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw fileError("El navegador no pudo preparar la imagen.");

      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.84, 0.76, 0.68, 0.6, 0.52]) {
        output = await encodeImage(canvas, quality);
        if (output.size <= TARGET_IMAGE_BYTES) break;
      }
      if (output && output.size <= TARGET_IMAGE_BYTES) break;
      scale *= 0.8;
    }

    if (!output || !canvas) throw fileError("No se pudo comprimir la imagen.");
    if (output.size > MAX_INVOICE_IMAGE_BYTES) throw fileError("La imagen comprimida supera el límite de 8 MB.");

    if (longestEdge <= MAX_IMAGE_EDGE && file.type === output.type && output.size >= file.size) {
      if (file.size > MAX_INVOICE_IMAGE_BYTES) throw fileError("La imagen supera el límite de 8 MB.");
      return { file, originalSizeBytes: file.size, wasCompressed: false };
    }

    const contentType = output.type as "image/jpeg" | "image/webp";
    const compressedFile = new File([output], outputName(file.name, contentType), {
      type: contentType,
      lastModified: Date.now(),
    });
    return { file: compressedFile, originalSizeBytes: file.size, wasCompressed: true };
  } finally {
    bitmap.close();
  }
}
