import "server-only";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertInvexDatabaseIsolation } from "@/lib/database-isolation";

const globalForInvex = globalThis as typeof globalThis & {
  invexPrisma?: PrismaClient;
  invexAuthPrisma?: PrismaClient;
  invexSignupPrisma?: PrismaClient;
  invexPlatformAdminPrisma?: PrismaClient;
};

function createClient(connectionString: string, max: number): PrismaClient {
  if (process.env.NODE_ENV === "production") assertInvexDatabaseIsolation(process.env);
  const adapter = new PrismaPg({
    connectionString,
    max,
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS ?? 10_000),
    idleTimeoutMillis: 30_000,
    statement_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS ?? 60_000),
  });
  return new PrismaClient({ adapter });
}

function requiredUrl(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} no está configurada para Invex.`);
  return value;
}

export function getPrisma(): PrismaClient {
  if (globalForInvex.invexPrisma) return globalForInvex.invexPrisma;
  const client = createClient(requiredUrl("DATABASE_URL"), Number(process.env.PG_POOL_MAX ?? 8));
  globalForInvex.invexPrisma = client;
  return client;
}

export function getAuthPrisma(): PrismaClient {
  if (globalForInvex.invexAuthPrisma) return globalForInvex.invexAuthPrisma;
  const client = createClient(requiredUrl("AUTH_DATABASE_URL"), Number(process.env.AUTH_PG_POOL_MAX ?? 2));
  globalForInvex.invexAuthPrisma = client;
  return client;
}

export function getSignupPrisma(): PrismaClient {
  if (globalForInvex.invexSignupPrisma) return globalForInvex.invexSignupPrisma;
  const client = createClient(requiredUrl("SIGNUP_DATABASE_URL"), Number(process.env.SIGNUP_PG_POOL_MAX ?? 2));
  globalForInvex.invexSignupPrisma = client;
  return client;
}

export function getPlatformAdminPrisma(): PrismaClient {
  if (globalForInvex.invexPlatformAdminPrisma) return globalForInvex.invexPlatformAdminPrisma;
  const client = createClient(requiredUrl("PLATFORM_ADMIN_DATABASE_URL"), Number(process.env.PLATFORM_ADMIN_PG_POOL_MAX ?? 2));
  globalForInvex.invexPlatformAdminPrisma = client;
  return client;
}
