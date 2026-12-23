import "server-only";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/db";

export async function withTenant<T>(
  companyId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return getPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
    return fn(tx);
  }, { maxWait: 10_000, timeout: 20_000 });
}
