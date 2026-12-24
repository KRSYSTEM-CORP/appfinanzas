import { getSession } from "@/lib/auth";
import { withActiveTenant } from "@/lib/tenant";
import { consumeRateLimit } from "@/lib/rate-limit";
import { isTrustedInvexOrigin, readBoundedJson, RequestBodyError } from "@/lib/request-security";
import {
  createInvoiceUploadUrl,
  InvoiceFileValidationError,
  validateInvoiceFile,
} from "@/lib/r2";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Inicia sesión para adjuntar una factura." }, { status: 401, headers: noStore });
  if (session.isLocked || !session.hasInvex || !session.canManagePurchases) {
    return Response.json({ error: "No tienes permiso para adjuntar facturas." }, { status: 403, headers: noStore });
  }

  if (!isTrustedInvexOrigin(request.headers.get("origin"))) {
    return Response.json({ error: "Origen no permitido." }, { status: 403, headers: noStore });
  }

  let body: unknown;
  try {
    body = await readBoundedJson(request);
  } catch (error) {
    if (error instanceof RequestBodyError) return Response.json({ error: error.message }, { status: error.status, headers: noStore });
    return Response.json({ error: "La solicitud no tiene un formato válido." }, { status: 400, headers: noStore });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "La solicitud no tiene un formato válido." }, { status: 400, headers: noStore });
  }
  const input = body as Record<string, unknown>;
  if (typeof input.purchaseOrderId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.purchaseOrderId) || typeof input.contentType !== "string" || typeof input.sizeBytes !== "number") {
    return Response.json({ error: "Selecciona una factura válida y una orden de compra." }, { status: 400, headers: noStore });
  }

  try {
    if (!await consumeRateLimit("invoice-upload", `${session.companyId}:${session.userId}`, 60, 15 * 60_000)) {
      return Response.json({ error: "Demasiadas solicitudes. Intenta de nuevo más tarde." }, { status: 429, headers: { ...noStore, "Retry-After": "900" } });
    }
    const contentType = validateInvoiceFile(input.contentType, input.sizeBytes);
    const purchaseOrder = await withActiveTenant(session, (tx) =>
      tx.invexPurchaseOrder.findFirst({
        where: {
          id: input.purchaseOrderId as string,
          cancelledAt: null,
          companyId: session.companyId,
          ...(session.branchId ? { branchId: session.branchId } : {}),
        },
        select: { id: true, branchId: true },
      })
    );
    if (!purchaseOrder) {
      return Response.json({ error: "No encontramos esa orden de compra en tu empresa o sucursal." }, { status: 404, headers: noStore });
    }

    const signed = await createInvoiceUploadUrl({
      companyId: session.companyId,
      branchId: purchaseOrder.branchId,
      purchaseOrderId: purchaseOrder.id,
      contentType,
      sizeBytes: input.sizeBytes,
    });
    return Response.json(signed, { headers: noStore });
  } catch (error) {
    if (error instanceof InvoiceFileValidationError) {
      return Response.json({ error: error.message }, { status: 400, headers: noStore });
    }
    console.error("Invex invoice upload URL failed", { errorType: error instanceof Error ? error.name : "unknown" });
    return Response.json({ error: "No se pudo preparar la carga de la factura. Intenta más tarde." }, { status: 503, headers: noStore });
  }
}
