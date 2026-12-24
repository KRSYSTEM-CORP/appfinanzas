import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

type SignupOwner = {
  email: string; passwordHash: string; companyId: string; branchId: string;
  roleId: string; firstName: string; lastName: string | null; phone: string | null;
};

/** Insert only the columns granted to invex_signup. PostgreSQL supplies the remaining defaults. */
export async function createSignupOwner(tx: Pick<Prisma.TransactionClient, "$executeRaw">, owner: SignupOwner): Promise<void> {
  const id = randomUUID();
  await tx.$executeRaw`
    INSERT INTO public."User" (
      "id", "email", "passwordHash", "companyId", "branchId", "status", "role", "roleId", "firstName", "lastName", "phone"
    ) VALUES (
      ${id}, ${owner.email}, ${owner.passwordHash}, ${owner.companyId}, ${owner.branchId},
      'PENDING'::public."UserStatus", 'GERENTE'::public."Role", ${owner.roleId},
      ${owner.firstName}, ${owner.lastName}, ${owner.phone}
    )
  `;
}
