export const MAX_JSON_BODY_BYTES = 4096;

export class RequestBodyError extends Error {
  readonly status: 400 | 413;
  constructor(status: 400 | 413, message: string) {
    super(message);
    this.status = status;
    this.name = "RequestBodyError";
  }
}

/** Compare the browser's Origin to the configured public site, never to a
 * client-supplied forwarded host. Local development permits loopback origins. */
export function isTrustedInvexOrigin(origin: string | null, production = process.env.NODE_ENV === "production"): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin) return false;
    if (!production && parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) return true;
    return origin === "https://invex.krsystem-corp.com";
  } catch {
    return false;
  }
}

/** Read at most maxBytes, including when Content-Length is missing or false. */
export async function readBoundedJson(request: Request, maxBytes = MAX_JSON_BODY_BYTES): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new RequestBodyError(400, "La solicitud no tiene un formato válido.");
  }
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    throw new RequestBodyError(413, "La solicitud es demasiado grande.");
  }
  if (!request.body) throw new RequestBodyError(400, "La solicitud no tiene un formato válido.");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RequestBodyError(413, "La solicitud es demasiado grande.");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError(400, "La solicitud no tiene un formato válido.");
  } finally {
    reader.releaseLock();
  }
}
