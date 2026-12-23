import { getSession } from "@/lib/auth";
import { withTenant } from "@/lib/tenant";
import { createInvoiceDownloadUrl, InvoiceFileValidationError } from "@/lib/r2";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store" };

export async function GET(_request: Request, context: { params: Promise<{ attachmentId: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Inicia sesión para abrir la factura." }, { status: 401, headers: noStore });
  if (session.isLocked || !session.hasInvex || (session.role !== "GERENTE" && !session.isSuperAdmin)) {
    return Response.json({ error: "No tienes permiso para abrir facturas." }, { status: 403, headers: noStore });
  }

  const { attachmentId } = await context.params;
  if (!attachmentId || attachmentId.length > 128) {
    return Response.json({ error: "No encontramos esa factura." }, { status: 404, headers: noStore });
  }

  const attachment = await withTenant(session.companyId, async (tx) => {
    const row = await tx.invexPurchaseOrderAttachment.findFirst({
      where: {
        id: attachmentId,
        companyId: session.companyId,
        ...(session.branchId ? { branchId: session.branchId } : {}),
      },
      select: { id: true, companyId: true, branchId: true, purchaseOrderId: true, objectKey: true, contentType: true },
    });
    if (!row) return null;

    const order = await tx.invexPurchaseOrder.findFirst({
      where: { id: row.purchaseOrderId, companyId: row.companyId, branchId: row.branchId },
      select: { id: true },
    });
    return order ? row : null;
  });
  if (!attachment) return Response.json({ error: "No encontramos esa factura." }, { status: 404, headers: noStore });

  try {
    const signed = await createInvoiceDownloadUrl({
      companyId: session.companyId,
      branchId: attachment.branchId,
      purchaseOrderId: attachment.purchaseOrderId,
      objectKey: attachment.objectKey,
      contentType: attachment.contentType,
    });
    return Response.json(signed, { headers: noStore });
  } catch (error) {
    if (error instanceof InvoiceFileValidationError) {
      return Response.json({ error: "No encontramos esa factura." }, { status: 404, headers: noStore });
    }
    console.error("No se pudo crear la URL temporal de factura.", error);
    return Response.json({ error: "No se pudo abrir la factura. Intenta más tarde." }, { status: 503, headers: noStore });
  }
}
