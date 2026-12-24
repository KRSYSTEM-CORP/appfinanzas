import type { Prisma } from "@prisma/client";

export type StockMovementReason = "SALE" | "SALE_VOID" | "PURCHASE" | "PURCHASE_VOID" | "ADJUSTMENT" | "IMPORT" | "INTERNAL_USE" | "TRANSFER_OUT" | "TRANSFER_IN";

function qty(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/**
 * Keep the KR POS stock ledger inside KR POS. Invex owns a separate inventory
 * database and receives catalog data only through an explicit company import.
 */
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
