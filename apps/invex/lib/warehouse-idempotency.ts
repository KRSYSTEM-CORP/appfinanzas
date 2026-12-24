import type { Prisma } from "@prisma/client";

/** A client-generated UUID identifies one user intent across network retries. */
export function operationId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)
    ? normalized : null;
}

export function operationReference(prefix: "OC" | "EN" | "SA" | "MAN", id: string): string {
  return `${prefix}-${id.toUpperCase()}`;
}

/** Serialize retries for the same intent until the enclosing transaction commits. */
export async function lockWarehouseOperation(tx: Pick<Prisma.TransactionClient, "$executeRaw">, scope: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope}, 0))`;
}
