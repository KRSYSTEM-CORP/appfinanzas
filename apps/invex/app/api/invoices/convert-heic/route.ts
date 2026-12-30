import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { getSession } from "@/lib/auth";
import { isTrustedInvexOrigin } from "@/lib/request-security";
import { consumeRateLimit } from "@/lib/rate-limit";
import { InvoiceReadError, readInvoiceBody } from "@/lib/invoice-read-limits";
import { isHeicFile } from "@/lib/heic-file-signature";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
let active = false;
function reply(error: string, status: number) { return Response.json({ error }, { status, headers }); }

function convert(bytes: Buffer, signal: AbortSignal): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const workerPath = process.cwd() + "/lib/heic-conversion-worker.cjs";
    const child = spawn(process.execPath, ["--max-old-space-size=256", workerPath], {
      serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: { NODE_ENV: "production", UV_THREADPOOL_SIZE: "2", MALLOC_ARENA_MAX: "2" },
    });
    let result: Uint8Array | undefined;
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(stop, 40_000);
    // Bound native/WASM memory as well as the V8 heap on the Linux server.
    const monitor = process.platform === "linux" ? setInterval(() => {
      if (!child.pid) return;
      void readFile("/proc/" + child.pid + "/status", "utf8").then(status => {
        const rss = Number(status.match(/^VmRSS:\s+(\d+)\s+kB/m)?.[1] ?? 0);
        if (rss > 640 * 1024) stop();
      }).catch(() => {});
    }, 250) : undefined;
    const abort = () => { result = undefined; stop(); };
    signal.addEventListener("abort", abort, { once: true });
    child.once("message", (message: { jpeg?: Uint8Array }) => { result = message.jpeg; stop(); });
    child.once("error", stop);
    child.once("close", () => {
      clearTimeout(timer);
      if (monitor) clearInterval(monitor);
      signal.removeEventListener("abort", abort);
      if (result) resolve(result); else reject(new Error("conversion"));
    });
    if (signal.aborted) { abort(); return; }
    child.send(bytes, error => { if (error) stop(); });
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !session.canManagePurchases) return reply("Acceso denegado.", 403);
  if (!isTrustedInvexOrigin(request.headers.get("origin"))) return reply("Origen no permitido.", 403);
  const type = request.headers.get("content-type")?.split(";")[0].toLowerCase();
  if (type !== "image/heic" && type !== "image/heif") return reply("Formato no admitido.", 400);
  if (!await consumeRateLimit("invoice-heic", session.companyId + ":" + session.userId, 20, 900_000))
    return reply("Espera antes de volver a leer otra factura.", 429);
  if (active) return reply("La conversión está ocupada. Intenta de nuevo.", 503);
  active = true;
  try {
    const bytes = await readInvoiceBody(request, 32 * 1024 * 1024, 60_000);
    if (!isHeicFile(bytes)) return reply("El archivo no coincide con el formato HEIC.", 400);
    const jpeg = await convert(bytes, request.signal);
    if (jpeg.length < 3 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg.length > 8 * 1024 * 1024)
      return reply("No se pudo preparar la foto HEIC.", 422);
    return new Response(new Uint8Array(jpeg), { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch (error) {
    if (error instanceof InvoiceReadError) return reply(error.message, error.status);
    return reply("No se pudo convertir la foto HEIC. Intenta exportarla como JPEG.", 422);
  } finally { active = false; }
}
