export class InvoiceReadError extends Error {
  readonly status: 400 | 408 | 413;
  constructor(status: 400 | 408 | 413, message: string) { super(message); this.status = status; }
}

/** Enforce a total body deadline even when Content-Length is absent. */
export async function readInvoiceBody(request: Request, maxBytes: number, timeoutMs = 15_000): Promise<Buffer> {
  const reader = request.body?.getReader();
  if (!reader) throw new InvoiceReadError(400, "Archivo vacío.");
  let expired = false;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  const timer = setTimeout(() => { expired = true; cancel(); }, timeoutMs);
  request.signal.addEventListener("abort", cancel, { once: true });
  try {
    if (request.signal.aborted) { cancel(); throw new InvoiceReadError(408, "La carga se interrumpió."); }
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (expired || request.signal.aborted) throw new InvoiceReadError(408, "La carga se interrumpió o tardó demasiado.");
      if (part.done) break;
      size += part.value.length;
      if (size > maxBytes) { cancel(); throw new InvoiceReadError(413, "Archivo demasiado grande."); }
      chunks.push(part.value);
    }
    if (!size) throw new InvoiceReadError(400, "Archivo vacío.");
    return Buffer.concat(chunks, size);
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", cancel);
  }
}

const MAX_IMAGE_PIXELS = 20_000_000;
const MAX_IMAGE_EDGE = 10_000;
function validSize(width: number, height: number): boolean {
  return width > 0 && height > 0 && width <= MAX_IMAGE_EDGE && height <= MAX_IMAGE_EDGE && width * height <= MAX_IMAGE_PIXELS;
}

/** Inspect JPEG/WebP frame dimensions before handing bytes to the OCR decoder.
 * Reject animated WebP and unknown/truncated frame headers. */
export function invoiceImageWithinLimits(bytes: Buffer, type: string): boolean {
  if (type === "image/jpeg") {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
    let offset = 2;
    while (offset < bytes.length) {
      if (bytes[offset++] !== 0xff) return false;
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) return false;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9) return false;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) return false;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) return false;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        return length >= 8 && validSize(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3));
      }
      offset += length;
    }
    return false;
  }
  if (type === "image/webp") {
    if (bytes.length < 20 || bytes.toString("ascii",0,4) !== "RIFF" || bytes.toString("ascii",8,12) !== "WEBP") return false;
    const end = bytes.readUInt32LE(4) + 8;
    if (end > bytes.length || end < 20) return false;
    let offset = 12, frame = false, canvas = false;
    while (offset + 8 <= end) {
      const tag = bytes.toString("ascii",offset,offset+4), length = bytes.readUInt32LE(offset+4), start = offset+8;
      if (start + length > end) return false;
      if (tag === "ANIM" || tag === "ANMF") return false;
      if (tag === "VP8X") {
        if (length < 10 || (bytes[start] & 0x02) || !validSize(bytes.readUIntLE(start+4,3)+1,bytes.readUIntLE(start+7,3)+1)) return false;
        canvas = true;
      }
      if (tag === "VP8 ") {
        if (frame || length < 10 || bytes[start+3] !== 0x9d || bytes[start+4] !== 0x01 || bytes[start+5] !== 0x2a ||
          !validSize(bytes.readUInt16LE(start+6)&0x3fff,bytes.readUInt16LE(start+8)&0x3fff)) return false;
        frame = true;
      }
      if (tag === "VP8L") {
        if (frame || length < 5 || bytes[start] !== 0x2f) return false;
        const bits=bytes.readUInt32LE(start+1);
        if (!validSize((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1)) return false;
        frame = true;
      }
      offset = start + length + (length & 1);
    }
    // Extended canvas dimensions were checked separately from the frame.
    void canvas;
    return frame && offset === end;
  }
  return false;
}

/** A shared deadline for asynchronous PDF and OCR steps. A caller may cancel
 * the underlying operation when it expires. Synchronous work cannot be preempted. */
export async function withinInvoiceDeadline<T>(work: Promise<T>, deadline: number, cancel?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        try { cancel?.(); } finally { reject(new InvoiceReadError(408, "La lectura tardó demasiado. Completa los datos manualmente.")); }
      }, Math.max(0, deadline - Date.now()));
    })]);
  } finally { if (timer) clearTimeout(timer); }
}
