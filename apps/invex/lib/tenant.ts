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

// Serialize authenticated operations with platform suspension and removal.
// Unapproved accounts still use withTenant for the separate sign-in flow.
type ActiveTenantSession = { companyId: string; userId: string; tokenVersion: number; sharedProfiles?: boolean };

function withAuthorizedTenant<T>(
  session: ActiveTenantSession,
  exclusive: boolean,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return withTenant(session.companyId, async (tx) => {
    if (exclusive) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(
        hashtextextended('invex-company:' || ${session.companyId}::text, 0)
      )`;
    } else {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(
        hashtextextended('invex-company:' || ${session.companyId}::text, 0)
      )::text`;
    }
    const company = await tx.company.findUnique({ where: { id: session.companyId }, select: { approvalStatus: true, sharedLoginUserId: true } });
    const user = await tx.user.findFirst({
      where: { id: session.userId, companyId: session.companyId, status: "ACTIVE" },
      select: { tokenVersion: true },
    });
    if (company?.approvalStatus !== "APPROVED" || (session.sharedProfiles !== undefined && Boolean(company.sharedLoginUserId) !== session.sharedProfiles) || !user || user.tokenVersion !== session.tokenVersion) {
      throw new Error("El acceso fue suspendido o la sesión ya no está disponible. Inicia sesión de nuevo.");
    }
    return fn(tx);
  });
}

export function withActiveTenant<T>(session: ActiveTenantSession, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return withAuthorizedTenant(session, false, fn);
}

// Permission changes must finish before another operation can use the new session state.
export function withExclusiveTenant<T>(session: ActiveTenantSession, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return withAuthorizedTenant(session, true, fn);
}
