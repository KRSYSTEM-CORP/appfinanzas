import "server-only";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForInvex = globalThis as typeof globalThis & { invexPrisma?: PrismaClient };

export function getPrisma(): PrismaClient {
  if (globalForInvex.invexPrisma) return globalForInvex.invexPrisma;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL no está configurada para Invex.");

  const adapter = new PrismaPg({
    connectionString,
    max: Number(process.env.PG_POOL_MAX ?? 8),
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS ?? 10_000),
    idleTimeoutMillis: 30_000,
    statement_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS ?? 60_000),
  });
  const client = new PrismaClient({ adapter });

  if (process.env.NODE_ENV !== "production") globalForInvex.invexPrisma = client;
  return client;
}
