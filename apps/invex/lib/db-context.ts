import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { getAuthPrisma, getPlatformAdminPrisma, getSignupPrisma } from "@/lib/db";

type Tx = Prisma.TransactionClient;

async function withSettings<T>(
  client: PrismaClient,
  settings: Array<[string, string]>,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return client.$transaction(async (tx) => {
    for (const [name, value] of settings) {
      await tx.$executeRaw`SELECT set_config(${name}, ${value}, true)`;
    }
    return fn(tx);
  }, { maxWait: 10_000, timeout: 20_000 });
}

export function withAuthUser<T>(email: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withSettings(getAuthPrisma(), [["app.user_email", email]], fn);
}

export function withAuthPlatformAdmin<T>(email: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withSettings(getAuthPrisma(), [["app.platform_admin_email", email]], fn);
}

export function withAuthLoginKey<T>(key: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withSettings(getAuthPrisma(), [["app.login_key", key]], fn);
}

export function withSignupContext<T>(
  context: { email?: string; registrationId?: string; companyId?: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const settings: Array<[string, string]> = [];
  if (context.email) settings.push(["app.registration_email", context.email]);
  if (context.registrationId) settings.push(["app.registration_id", context.registrationId]);
  if (context.companyId) settings.push(["app.company_id", context.companyId]);
  return withSettings(getSignupPrisma(), settings, fn);
}

export function withPlatformAdmin<T>(adminId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withSettings(getPlatformAdminPrisma(), [["app.platform_admin_id", adminId]], fn);
}
