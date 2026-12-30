import { getSession } from "@/lib/auth";
import { isTrustedInvexOrigin } from "@/lib/request-security";
import { consumeRateLimit } from "@/lib/rate-limit";
import { matchesInvoiceSignature } from "@/lib/invoice-file-signature";
import { InvoiceReadError, readInvoiceBody, invoiceImageWithinLimits, withinInvoiceDeadline } from "@/lib/invoice-read-limits";
import { parseInvoiceText } from "@/lib/invoice-extraction";
import { estimateInvoiceSkew, invoiceLayoutText, type InvoiceTextCell } from "@/lib/invoice-text-layout";
import { invoiceHeaderImage, invoiceControlImage, invoiceReferenceImage, type OcrBox } from "@/lib/invoice-ocr-image";
import type { InvoiceFields } from "@/lib/invoice-extraction";
import type Tesseract from "tesseract.js";
import { hasLargeInvoiceImage } from "@/lib/pdf-invoice-image";
import { join } from "node:path";

export const runtime = "nodejs";
let active = 0;
const headers = { "Cache-Control": "no-store" };
function reply(error: string, status: number) { return Response.json({ error }, { status, headers }); }

type InvoicePage = { text: string; layout: string; image?: Buffer };

async function recognizePage(worker: Tesseract.Worker, image: Buffer, deadline: number) {
  const result = await withinInvoiceDeadline(worker.recognize(image, {}, { text: true, blocks: true }), deadline,
    () => { void worker.terminate().catch(() => {}); });
  const cells: InvoiceTextCell[] = [];
  const baselines: OcrBox[] = [];
  let controlLabel: OcrBox | undefined, referenceLabel: OcrBox | undefined;
  for (const block of result.data.blocks ?? []) for (const paragraph of block.paragraphs)
    for (const line of paragraph.lines) {
      baselines.push(line.baseline);
      for (const word of line.words) {
        const b = word.bbox;
        cells.push({ text: word.text, x: b.x0, y: b.y1, width: b.x1 - b.x0, height: b.y1 - b.y0 });
        if (/^control[^a-z0-9]*$/i.test(word.text)) controlLabel ??= b;
        if (/^factura[^a-z0-9]*$/i.test(word.text) && (!referenceLabel || b.x0 > referenceLabel.x0)) referenceLabel = b;
      }
    }
  return { text: result.data.text, layout: invoiceLayoutText(cells, estimateInvoiceSkew(baselines)), controlLabel, referenceLabel };
}

function mergeHeader(fields: InvoiceFields, header: InvoiceFields): InvoiceFields {
  return { ...fields,
    supplierName: fields.supplierName || header.supplierName,
    supplierTaxId: fields.supplierTaxId || header.supplierTaxId,
    supplierTaxAddress: header.supplierTaxAddress.length > fields.supplierTaxAddress.length ? header.supplierTaxAddress : fields.supplierTaxAddress,
    invoiceDate: fields.invoiceDate || header.invoiceDate,
    invoiceReference: header.invoiceReference || fields.invoiceReference,
    controlNumber: header.controlNumber || fields.controlNumber,
  };
}

async function readPdf(bytes: Buffer, deadline: number): Promise<InvoicePage[]> {
  const pdfjs = await withinInvoiceDeadline(import("pdfjs-dist/legacy/build/pdf.mjs"), deadline);
  const loading = pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, maxImageSize: 20_000_000 });
  let destroyed = false;
  const destroy = () => { if (!destroyed) { destroyed = true; void loading.destroy().catch(() => {}); } };
  const pages: InvoicePage[] = [];
  let images = 0, textSize = 0;
  try {
    const doc = await withinInvoiceDeadline(loading.promise, deadline, destroy);
    if (doc.numPages > 8) throw new InvoiceReadError(400, "La factura admite hasta 8 páginas.");
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await withinInvoiceDeadline(doc.getPage(n), deadline, destroy);
      const content = await withinInvoiceDeadline(page.getTextContent(), deadline, destroy);
      const text = content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("");
      textSize += text.length;
      if (textSize > 200_000) throw new InvoiceReadError(400, "La factura contiene demasiado texto.");
      const base = page.getViewport({ scale: 1 });
      const cells: InvoiceTextCell[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const t = pdfjs.Util.transform(base.transform, item.transform);
        cells.push({ text: item.str, x: t[4], y: t[5], width: item.width, height: Math.hypot(t[2], t[3]) || item.height });
      }
      const layout = invoiceLayoutText(cells) || text;
      const entry: InvoicePage = { text, layout };
      // A searchable PDF can contain a text header and a scanned product table.
      // Inspect embedded images when the text layer does not contain product rows.
      const parsed = parseInvoiceText(text, layout);
      if (!parsed.descriptions.length || !parsed.invoiceReference || !parsed.supplierTaxId || !parsed.invoiceDate) {
        const operators = await withinInvoiceDeadline(page.getOperatorList(), deadline, destroy);
        if (text.trim().length < 30 || hasLargeInvoiceImage(operators.fnArray, operators.argsArray, pdfjs.OPS, base.width * base.height)) {
          if (++images > 4) throw new InvoiceReadError(400, "Las facturas escaneadas admiten hasta 4 páginas.");
          const edge = Math.max(base.width, base.height);
          if (!Number.isFinite(edge) || edge <= 0) throw new InvoiceReadError(400, "El PDF tiene dimensiones no válidas.");
          const viewport = page.getViewport({ scale: Math.min(3, 3000 / edge) });
          const { createCanvas } = await withinInvoiceDeadline(import("@napi-rs/canvas"), deadline, destroy);
          const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
          const render = page.render({ canvas: canvas as never, canvasContext: canvas.getContext("2d") as never, viewport });
          await withinInvoiceDeadline(render.promise, deadline, () => { render.cancel(); destroy(); });
          entry.image = canvas.toBuffer("image/png");
        }
      }
      pages.push(entry);
    }
    return pages;
  } finally { destroy(); }
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !session.canManagePurchases) return reply("Acceso denegado.", 403);
  if (!isTrustedInvexOrigin(request.headers.get("origin"))) return reply("Origen no permitido.", 403);
  const type = request.headers.get("content-type")?.split(";")[0].toLowerCase() || "";
  if (!["application/pdf", "image/jpeg", "image/webp"].includes(type)) return reply("Formato no admitido.", 400);
  if (!await consumeRateLimit("invoice-extract", session.companyId + ":" + session.userId, 20, 900_000))
    return reply("Espera antes de volver a leer otra factura.", 429);
  if (active >= 1) return reply("La lectura está ocupada. Intenta de nuevo.", 503);
  active++;
  const deadline = Date.now() + 75_000;
  try {
    const bytes = await readInvoiceBody(request, type === "application/pdf" ? 16 * 1024 * 1024 : 8 * 1024 * 1024);
    if (!matchesInvoiceSignature(bytes, type)) return reply("El archivo no coincide con su formato.", 400);
    if (type !== "application/pdf" && !invoiceImageWithinLimits(bytes, type))
      return reply("La imagen supera los límites o tiene un formato no admitido.", 400);
    const pages: InvoicePage[] = type === "application/pdf"
      ? await readPdf(bytes, deadline) : [{ text: "", layout: "", image: bytes }];
    let headerFields: InvoiceFields | undefined;
    if (pages.some(page => page.image)) {
      const { createWorker, PSM } = await withinInvoiceDeadline(import("tesseract.js"), deadline);
      const initializing = createWorker("spa", 1, {
        workerPath: join(process.cwd(), "node_modules/tesseract.js/src/worker-script/node/index.js"),
        langPath: join(process.cwd(), "node_modules/@tesseract.js-data/spa/4.0.0"),
        cacheMethod: "none", errorHandler: () => {},
      });
      const worker = await withinInvoiceDeadline(initializing, deadline, () => {
        void initializing.then(w => w.terminate()).catch(() => {});
      });
      try {
        await withinInvoiceDeadline(worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO }), deadline);
        for (const page of pages) {
          if (!page.image) continue;
          const recognized = await recognizePage(worker, page.image, deadline);
          const hasDigitalTable = Boolean(page.layout && parseInvoiceText(page.text, page.layout).descriptions.length);
          page.text += "\n" + recognized.text;
          // Retain a valid digital table in a hybrid PDF.
          if (!hasDigitalTable)
            page.layout = recognized.layout || page.layout || recognized.text;
        }
        // Small text in photographed headers often disappears in whole-page OCR.
        // Re-read the first scanned header to recover small fiscal labels.
        const firstImage = pages.find(page => page.image)?.image;
        const current = parseInvoiceText(pages.map(page => page.text).join("\n"), pages.map(page => page.layout).join("\n"));
        if (firstImage && Date.now() < deadline - 15_000) try {
          const header = await withinInvoiceDeadline(invoiceHeaderImage(firstImage), deadline);
          if (header) {
            await withinInvoiceDeadline(worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK }), deadline);
            const recognized = await recognizePage(worker, header, deadline);
            headerFields = parseInvoiceText(recognized.text, recognized.layout);
            if (recognized.referenceLabel && !headerFields.invoiceReference && !current.invoiceReference && Date.now() < deadline - 10_000) {
              const crop = await withinInvoiceDeadline(invoiceReferenceImage(firstImage, header, recognized.referenceLabel), deadline);
              if (crop) {
                const line = await recognizePage(worker, crop, deadline);
                const parsed = parseInvoiceText(line.text, line.layout);
                const numbers = [...new Set(line.text.match(/#\s*\d{4,20}\b/g) ?? [])];
                headerFields.invoiceReference = parsed.invoiceReference || (numbers.length === 1 ? numbers[0].replace(/[^0-9]/g, "") : "");
              }
            }
            if (recognized.controlLabel && Date.now() < deadline - 5_000) {
              const crop = await withinInvoiceDeadline(invoiceControlImage(firstImage, header, recognized.controlLabel), deadline);
              if (crop) {
                await withinInvoiceDeadline(worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE }), deadline);
                const line = await recognizePage(worker, crop, deadline);
                const candidates = [...new Set(line.text.match(/\b\d{2}\s*[-–]\s*\d{7}\b/g) ?? [])];
                if (candidates.length === 1) headerFields.controlNumber = candidates[0].replace(/\s/g, "").replace("–", "-");
              }
            }
          }
        } catch {
          // Keep the whole-page result if the optional header pass fails.
        }
      } finally { void worker.terminate().catch(() => {}); }
    }
    const text = pages.map(page => page.text).join("\n");
    if (text.length > 200_000) return reply("La factura contiene demasiado texto.", 400);
    const fields = parseInvoiceText(text, pages.map(page => page.layout).join("\n"));
    return Response.json({ fields: headerFields ? mergeHeader(fields, headerFields) : fields, readable: text.trim().length > 0 }, { headers });
  } catch (error) {
    if (error instanceof InvoiceReadError) return reply(error.message, error.status);
    return reply("No se pudo leer la factura. Puedes completar los datos manualmente.", 422);
  } finally { active--; }
}
