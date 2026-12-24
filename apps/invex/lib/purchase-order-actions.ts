"use server";

import { revalidatePath } from "next/cache";
import { requireInvexAdmin } from "@/lib/guards";
import { lockPurchaseOrder } from "@/lib/purchase-order-lock";
import { withActiveTenant } from "@/lib/tenant";

class OrderCancellationError extends Error {}

export async function deletePurchaseOrder(orderId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireInvexAdmin();
  const branchId = session.branchId;
  if (!branchId || typeof orderId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
    return { ok: false, error: "La orden o la sucursal no son válidas." };
  }

  try {
    await withActiveTenant(session, async (tx) => {
      await lockPurchaseOrder(tx, session.companyId, branchId, orderId);
      const order = await tx.invexPurchaseOrder.findFirst({
        where: { id: orderId, companyId: session.companyId, branchId },
        select: { id: true, cancelledAt: true },
      });
      if (!order) throw new OrderCancellationError("La orden no está disponible en esta sucursal.");
      if (order.cancelledAt) return;
      const actor = await tx.user.findFirst({
        where: { id: session.userId, companyId: session.companyId, status: "ACTIVE" },
        select: { id: true },
      });
      if (!actor) throw new OrderCancellationError("Tu perfil ya no está activo.");

      // Lock drafts and confirmed receipts before checking their state. A
      // concurrent confirmation either commits first or sees a cancelled draft.
      await tx.$queryRaw`
        SELECT "id" FROM "InvexReceipt"
        WHERE "companyId" = ${session.companyId} AND "branchId" = ${branchId}
          AND "purchaseOrderId" = ${orderId}
        ORDER BY "id" FOR UPDATE
      `;
      const confirmed = await tx.invexReceipt.count({
        where: { companyId: session.companyId, branchId, purchaseOrderId: orderId, status: "CONFIRMED" },
      });
      if (confirmed) {
        throw new OrderCancellationError("Esta orden tiene entradas confirmadas. Se conserva para proteger el historial de almacén.");
      }
      await tx.invexReceipt.updateMany({
        where: { companyId: session.companyId, branchId, purchaseOrderId: orderId, status: "DRAFT" },
        data: { status: "CANCELLED" },
      });
      await tx.invexPurchaseOrder.update({
        where: { id: orderId },
        data: { cancelledAt: new Date(), cancelledById: actor.id },
      });
    });
    for (const path of ["/", "/ordenes", `/ordenes/${orderId}`, "/recepciones", "/reportes"]) revalidatePath(path);
    return { ok: true };
  } catch (error) {
    if (error instanceof OrderCancellationError) return { ok: false, error: error.message };
    console.error("Invex purchase order cancellation failed", { errorType: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "No se pudo eliminar la orden. Actualiza la página e intenta de nuevo." };
  }
}
