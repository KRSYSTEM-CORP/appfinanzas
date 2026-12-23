import { getSession } from "@/lib/auth";
import { withTenant } from "@/lib/tenant";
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
  if (session.isLocked || !session.hasInvex || (session.role !== "GERENTE" && !session.isSuperAdmin)) {
    return Response.json({ error: "No tienes permiso para adjuntar facturas." }, { status: 403, headers: noStore });
  }

  const requestOrigin = request.headers.get("origin");
  if (requestOrigin) {
    try {
      const requestHost = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",")[0].trim();
      if (!requestHost || new URL(requestOrigin).host !== requestHost) {
        return Response.json({ error: "Origen no permitido." }, { status: 403, headers: noStore });
      }
    } catch {
      return Response.json({ error: "Origen no permitido." }, { status: 403, headers: noStore });
    }
  }

  const bodyLength = Number(request.headers.get("content-length") ?? 0);
  if (bodyLength > 4096) return Response.json({ error: "La solicitud es demasiado grande." }, { status: 413, headers: noStore });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "La solicitud no tiene un formato válido." }, { status: 400, headers: noStore });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "La solicitud no tiene un formato válido." }, { status: 400, headers: noStore });
  }
  const input = body as Record<string, unknown>;
  if (typeof input.purchaseOrderId !== "string" || typeof input.contentType !== "string" || typeof input.sizeBytes !== "number") {
    return Response.json({ error: "Selecciona una factura válida y una orden de compra." }, { status: 400, headers: noStore });
  }

  try {
    const contentType = validateInvoiceFile(input.contentType, input.sizeBytes);
    const purchaseOrder = await withTenant(session.companyId, (tx) =>
      tx.invexPurchaseOrder.findFirst({
        where: {
          id: input.purchaseOrderId as string,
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
    console.error("No se pudo crear la URL privada de carga de factura.", error);
    return Response.json({ error: "No se pudo preparar la carga de la factura. Intenta más tarde." }, { status: 503, headers: noStore });
  }
}
