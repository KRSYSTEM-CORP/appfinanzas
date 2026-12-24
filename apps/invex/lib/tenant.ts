import "server-only";
import type { Prisma } from "@prisma/client";
import { getPrisma, getSignupPrisma } from "@/lib/db";

async function withTenantClient<T>(
  client: ReturnType<typeof getPrisma>,
  companyId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (typeof companyId !== "string" || companyId.trim() === "") {
    throw new Error("El contexto de empresa de Invex es obligatorio.");
  }

  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
    return fn(tx);
  }, { maxWait: 10_000, timeout: 20_000 });
}

export function withTenant<T>(companyId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return withTenantClient(getPrisma(), companyId, fn);
}

export function withSignupTenant<T>(companyId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return withTenantClient(getSignupPrisma(), companyId, fn);
}
