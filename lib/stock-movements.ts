import type { Prisma } from "@prisma/client";

export type StockMovementReason = "SALE" | "SALE_VOID" | "PURCHASE" | "PURCHASE_VOID" | "ADJUSTMENT" | "IMPORT" | "INTERNAL_USE" | "TRANSFER_OUT" | "TRANSFER_IN";

const INVENTORY_EPSILON = 0.0005;

function qty(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

async function ensureDefaultLocation(
  tx: Prisma.TransactionClient,
  companyId: string,
  branchId: string,
): Promise<{ warehouseId: string; locationId: string }> {
  // Existing branches are bootstrapped by the additive Invex migration. The
  // upserts also cover branches created after that migration and avoid a race
  // when two first stock movements arrive at once.
  let warehouse = await tx.invexWarehouse.findFirst({
    where: { companyId, branchId, isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!warehouse) {
    const inactiveDefault = await tx.invexWarehouse.findFirst({
      where: { companyId, branchId, isDefault: true },
      select: { id: true },
    });
    if (inactiveDefault) {
      warehouse = await tx.invexWarehouse.update({ where: { id: inactiveDefault.id }, data: { isActive: true }, select: { id: true } });
    } else {
      warehouse = await tx.invexWarehouse.upsert({
        where: { companyId_branchId_code: { companyId, branchId, code: "MAIN" } },
        create: {
          companyId,
          branchId,
          name: "Almacén principal",
          code: "MAIN",
          isDefault: true,
          isActive: true,
        },
        update: { isActive: true, isDefault: true },
        select: { id: true },
      });
    }
  }

  let location = await tx.invexLocation.findFirst({
    where: { warehouseId: warehouse.id, isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!location) {
    const inactiveDefault = await tx.invexLocation.findFirst({
      where: { warehouseId: warehouse.id, isDefault: true },
      select: { id: true },
    });
    if (inactiveDefault) {
      location = await tx.invexLocation.update({ where: { id: inactiveDefault.id }, data: { isActive: true }, select: { id: true } });
    } else {
      location = await tx.invexLocation.upsert({
        where: { warehouseId_code: { warehouseId: warehouse.id, code: "GENERAL" } },
        create: {
          companyId,
          branchId,
          warehouseId: warehouse.id,
          code: "GENERAL",
          description: "Ubicación general",
          isDefault: true,
          isActive: true,
        },
        update: { isActive: true, isDefault: true },
        select: { id: true },
      });
    }
  }
  return { warehouseId: warehouse.id, locationId: location.id };
}

async function syncInvexLevels(
  tx: Prisma.TransactionClient,
  input: {
    companyId: string;
    branchId: string;
    productId: string;
    quantityChange: number;
    stockBefore: number;
    stockAfter: number;
  },
): Promise<void> {
  const delta = qty(input.quantityChange);
  const before = qty(input.stockBefore);
  const after = qty(input.stockAfter);
  if (delta === 0) return;
  if (before < 0 || after < 0) throw new Error("No se puede sincronizar un saldo de almacén negativo");
  if (Math.abs(after - qty(before + delta)) > INVENTORY_EPSILON) {
    throw new Error("El movimiento recibido no coincide con el cambio de existencias en KR POS.");
  }

  const { warehouseId, locationId } = await ensureDefaultLocation(tx, input.companyId, input.branchId);
  const where = {
    companyId: input.companyId,
    branchId: input.branchId,
    productId: input.productId,
  };
  const rows = await tx.invexInventoryLevel.findMany({
    where,
    orderBy: [
      { expirationDate: { sort: "asc", nulls: "last" } },
      { createdAt: "asc" },
      { id: "asc" },
    ],
    select: { id: true, quantity: true },
  });

  if (rows.length === 0) {
    // New KR products (or a product that has just started tracking stock)
    // were not present during migration. Seed their current post-movement
    // aggregate once only when the pre-movement balance was zero. Existing
    // products with a positive balance need an explicit tracking bootstrap;
    // silently rebuilding here would hide deleted or drifted location rows.
    if (before > INVENTORY_EPSILON) {
      throw new Error(
        `El producto ${input.productId} tiene existencias en KR POS pero todavía no tiene niveles Invex; inicializa el almacén antes del movimiento.`,
      );
    }
    await tx.invexInventoryLevel.create({
      data: {
        ...where,
        warehouseId,
        locationId,
        lotKey: "DEFAULT",
        quantity: after,
      },
    });
    return;
  }

  const totalBefore = qty(rows.reduce((sum, row) => sum + Number(row.quantity), 0));
  if (Math.abs(totalBefore - before) > INVENTORY_EPSILON) {
    throw new Error(
      `El almacén de Invex no coincide con KR POS para el producto ${input.productId}; se requiere reconciliación antes de continuar.`,
    );
  }

  if (delta > 0) {
    await tx.invexInventoryLevel.upsert({
      where: {
        companyId_branchId_productId_warehouseId_locationId_lotKey: {
          ...where,
          warehouseId,
          locationId,
          lotKey: "DEFAULT",
        },
      },
      create: {
        ...where,
        warehouseId,
        locationId,
        lotKey: "DEFAULT",
        quantity: delta,
      },
      update: { quantity: { increment: delta } },
    });
  } else {
    let remaining = -delta;
    for (const row of rows) {
      if (remaining <= INVENTORY_EPSILON) break;
      const available = qty(Number(row.quantity));
      if (available <= 0) continue;
      const take = Math.min(available, remaining);
      const changed = await tx.invexInventoryLevel.updateMany({
        where: { id: row.id, quantity: { gte: take } },
        data: { quantity: { decrement: take } },
      });
      if (changed.count !== 1) {
        throw new Error("El saldo de almacén cambió durante la operación; vuelve a intentar.");
      }
      remaining = qty(remaining - take);
    }
    if (remaining > INVENTORY_EPSILON) {
      throw new Error("El almacén de Invex no tiene saldo suficiente para registrar el movimiento de KR POS.");
    }
  }

  const aggregate = await tx.invexInventoryLevel.aggregate({ where, _sum: { quantity: true } });
  const totalAfter = qty(Number(aggregate._sum.quantity ?? 0));
  if (Math.abs(totalAfter - after) > INVENTORY_EPSILON) {
    throw new Error("El saldo por ubicación no coincide con las existencias de KR POS.");
  }
}

// Explicit reconciliation used only when an existing product changes from
// untracked to tracked. The caller passes the pre-change Product.stock while
// holding the same transaction, so legacy changes made while untracked do not
// get mistaken for a missing migration row.
export async function rebaseInvexLevels(
  tx: Prisma.TransactionClient,
  input: { companyId: string; branchId: string; productId: string; stock: number },
): Promise<void> {
  const where = {
    companyId: input.companyId,
    branchId: input.branchId,
    productId: input.productId,
  };
  const aggregate = await tx.invexInventoryLevel.aggregate({ where, _sum: { quantity: true } });
  const total = qty(Number(aggregate._sum.quantity ?? 0));
  const target = qty(input.stock);
  const delta = qty(target - total);
  if (delta === 0) return;
  await syncInvexLevels(tx, {
    ...where,
    quantityChange: delta,
    stockBefore: total,
    stockAfter: target,
  });
}

export async function recordStockMovement(
  tx: Prisma.TransactionClient,
  input: {
    companyId: string;
    branchId: string;
    productId: string;
    productName: string;
    actorId: string | null;
    actorName: string;
    reason: StockMovementReason;
    sourceType?: string;
    sourceId?: string;
    quantityChange: number;
    stockBefore: number;
    stockAfter?: number;
  }
) {
  const quantityChange = qty(input.quantityChange);
  if (quantityChange === 0) return;
  const stockAfter = qty(input.stockAfter ?? input.stockBefore + quantityChange);
  const product = await tx.product.findFirst({
    where: { id: input.productId, companyId: input.companyId, branchId: input.branchId },
    select: { trackStock: true },
  });
  // KR POS can record a purchase/transfer against a product that does not
  // participate in stock control. Those legacy movements stay in its audit
  // ledger, while Invex begins tracking only when an admin enables it.
  if (product?.trackStock) {
    await syncInvexLevels(tx, {
      companyId: input.companyId,
      branchId: input.branchId,
      productId: input.productId,
      quantityChange,
      stockBefore: input.stockBefore,
      stockAfter,
    });
  }
  await tx.stockMovement.create({
    data: {
      ...input,
      quantityChange,
      stockBefore: qty(input.stockBefore),
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      stockAfter,
    },
  });
}
