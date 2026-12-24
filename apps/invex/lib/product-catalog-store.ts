import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";

export type ProductCatalogFields = {
  name: string;
  sku: string | null;
  category: string | null;
  unit: string;
  lowStockThreshold: { toFixed: (digits: number) => string };
  isActive: boolean;
};

// Checked after locking the row to prevent overwriting concurrent edits.
export function productCatalogVersion(product: ProductCatalogFields): string {
  return createHash("sha256").update(JSON.stringify([
    product.name, product.sku, product.category, product.unit,
    product.lowStockThreshold.toFixed(3), product.isActive,
  ])).digest("hex");
}

export class CatalogError extends Error {}
type CatalogContext = { companyId: string; branchId: string; userId: string };
type ProductKey = { id: string; version: string };

async function lockProduct(tx: Prisma.TransactionClient, context: CatalogContext, id: string) {
  if (typeof id !== "string" || id.length < 1 || id.length > 128) throw new CatalogError("El producto no es válido.");
  await tx.$queryRaw`
    SELECT "id" FROM "Product"
    WHERE "companyId" = ${context.companyId} AND "branchId" = ${context.branchId} AND "id" = ${id}
    FOR UPDATE
  `;
  const product = await tx.product.findFirst({ where: { id, companyId: context.companyId, branchId: context.branchId } });
  if (!product) throw new CatalogError("El producto no existe en tu sucursal.");
  return product;
}

async function verifyAccess(tx: Prisma.TransactionClient, context: CatalogContext) {
  const [user, branch] = await Promise.all([
    tx.user.findFirst({ where: { id: context.userId, companyId: context.companyId, status: "ACTIVE" }, select: { id: true } }),
    tx.branch.findFirst({ where: { id: context.branchId, companyId: context.companyId, isActive: true }, select: { id: true } }),
  ]);
  if (!user || !branch) throw new CatalogError("La cuenta o sucursal ya no está disponible.");
}

export async function updateCatalogProductInTransaction(
  tx: Prisma.TransactionClient, context: CatalogContext,
  input: ProductKey & { name: string; sku: string | null; category: string | null; lowStockThreshold: string },
) {
  await verifyAccess(tx, context);
  const product = await lockProduct(tx, context, input.id);
  if (!product.isActive) throw new CatalogError("El producto está archivado.");
  if (productCatalogVersion(product) !== input.version) throw new CatalogError("Otro usuario modificó el producto. Actualiza la página antes de editarlo.");
  await tx.product.update({
    where: { id: product.id },
    data: { name: input.name, sku: input.sku, category: input.category, lowStockThreshold: input.lowStockThreshold },
  });
}

export async function archiveCatalogProductInTransaction(tx: Prisma.TransactionClient, context: CatalogContext, input: ProductKey) {
  await verifyAccess(tx, context);
  const product = await lockProduct(tx, context, input.id);
  if (!product.isActive) return;
  if (productCatalogVersion(product) !== input.version) throw new CatalogError("Otro usuario modificó el producto. Actualiza la página antes de archivarlo.");
  if (!product.stock.isZero()) throw new CatalogError("El producto tiene existencias. Registra su salida antes de archivarlo.");
  const { companyId, branchId } = context;
  const nonzeroLevels = await tx.invexInventoryLevel.count({
    where: { companyId, branchId, productId: product.id, quantity: { not: 0 } },
  });
  if (nonzeroLevels) throw new CatalogError("El producto tiene existencias en alguna ubicación. Revisa el almacén.");
  const pending = await tx.$queryRaw<Array<{ pending: boolean }>>`
    SELECT (
      EXISTS (
        SELECT 1 FROM "InvexDispatchItem" i JOIN "InvexDispatch" d
          ON d."id" = i."dispatchId" AND d."companyId" = i."companyId" AND d."branchId" = i."branchId"
        WHERE i."companyId" = ${companyId} AND i."branchId" = ${branchId}
          AND i."productId" = ${product.id} AND d."status" = 'DRAFT'
      ) OR EXISTS (
        SELECT 1 FROM "InvexReceiptItem" i JOIN "InvexReceipt" r
          ON r."id" = i."receiptId" AND r."companyId" = i."companyId" AND r."branchId" = i."branchId"
        WHERE i."companyId" = ${companyId} AND i."branchId" = ${branchId}
          AND i."productId" = ${product.id} AND r."status" = 'DRAFT'
      ) OR EXISTS (
        SELECT 1 FROM "InvexManualReceiptItem" i JOIN "InvexManualReceipt" r
          ON r."id" = i."receiptId" AND r."companyId" = i."companyId" AND r."branchId" = i."branchId"
        WHERE i."companyId" = ${companyId} AND i."branchId" = ${branchId}
          AND i."productId" = ${product.id} AND r."status" = 'DRAFT'
      ) OR EXISTS (
        SELECT 1 FROM "InvexPurchaseOrderItem" p JOIN "InvexPurchaseOrder" o
          ON o."id" = p."purchaseOrderId" AND o."companyId" = p."companyId" AND o."branchId" = p."branchId"
        WHERE p."companyId" = ${companyId} AND p."branchId" = ${branchId} AND p."productId" = ${product.id}
          AND o."cancelledAt" IS NULL
          AND p."quantityOrdered" > COALESCE((
            SELECT SUM(i."quantity") FROM "InvexReceiptItem" i JOIN "InvexReceipt" r
              ON r."id" = i."receiptId" AND r."companyId" = i."companyId" AND r."branchId" = i."branchId"
            WHERE i."companyId" = p."companyId" AND i."branchId" = p."branchId"
              AND i."purchaseOrderItemId" = p."id" AND r."status" = 'CONFIRMED'
          ), 0)
      )
    ) AS pending
  `;
  if (pending[0]?.pending) throw new CatalogError("El producto tiene una orden o un movimiento pendiente. Resuélvelo antes de archivarlo.");
  await tx.product.update({ where: { id: product.id }, data: { isActive: false } });
  await tx.invexProductBarcode.updateMany({ where: { companyId, branchId, productId: product.id }, data: { isActive: false } });
}
