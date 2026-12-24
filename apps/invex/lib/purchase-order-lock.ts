import type { Prisma } from "@prisma/client";

/** Serialize cancellation, new receipts and invoice attachment for one order. */
export async function lockPurchaseOrder(
  tx: Prisma.TransactionClient,
  companyId: string,
  branchId: string,
  orderId: string,
): Promise<void> {
  await tx.$queryRaw`
    SELECT "id" FROM "InvexPurchaseOrder"
    WHERE "id" = ${orderId} AND "companyId" = ${companyId} AND "branchId" = ${branchId}
    FOR UPDATE
  `;
}
