"use server";

import { randomUUID } from "node:crypto";
import { requireInvexWarehouse } from "@/lib/guards";
import { withTenant } from "@/lib/tenant";
import { lockWarehouseOperation, operationReference } from "@/lib/warehouse-idempotency";

/** Open the user's draft for the mobile scanner, creating one when needed. */
export async function openMobileDispatch(preferredId?: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const session = await requireInvexWarehouse();
  const branchId = session.branchId;
  if (!branchId) return { ok: false, error: "Tu perfil necesita una sucursal activa." };
  try {
    const id = await withTenant(session.companyId, async (tx) => {
      await lockWarehouseOperation(tx, `mobile-dispatch:${session.companyId}:${branchId}:${session.userId}`);
      const actor = await tx.user.findFirst({
        where: { id: session.userId, companyId: session.companyId, status: "ACTIVE" }, select: { id: true },
      });
      if (!actor) return null;
      const scope = { companyId: session.companyId, branchId, createdById: actor.id, status: "DRAFT" as const };
      const preferred = preferredId && /^[a-zA-Z0-9_-]{1,128}$/.test(preferredId)
        ? await tx.invexDispatch.findFirst({ where: { ...scope, id: preferredId }, select: { id: true } }) : null;
      const draft = preferred ?? await tx.invexDispatch.findFirst({
        where: scope, orderBy: { createdAt: "desc" }, select: { id: true },
      });
      if (draft) return draft.id;
      const warehouse = await tx.invexWarehouse.findFirst({
        where: { companyId: session.companyId, branchId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { id: true },
      });
      if (!warehouse) return null;
      const dispatch = await tx.invexDispatch.create({
        data: { companyId: session.companyId, branchId, warehouseId: warehouse.id, createdById: actor.id, reference: operationReference("SA", randomUUID()) },
        select: { id: true },
      });
      return dispatch.id;
    });
    return id ? { ok: true, id } : { ok: false, error: "No hay un almacén activo para preparar la salida." };
  } catch {
    return { ok: false, error: "No se pudo abrir la salida. Intenta nuevamente." };
  }
}
