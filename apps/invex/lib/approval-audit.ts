import { randomUUID } from "node:crypto";
import type { InvexApprovalAction, Prisma } from "@prisma/client";

type ApprovalAudit = {
  companyId: string;
  platformAdminId: string;
  registrationRequestId: string | null;
  action: InvexApprovalAction;
  reason: string | null;
};

/** Keep the insert within the platform admin's column grants. */
export async function recordInvexApprovalAudit(tx: Pick<Prisma.TransactionClient, "$executeRaw">, audit: ApprovalAudit): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO public."InvexApprovalAudit" (
      "id", "companyId", "platformAdminId", "registrationRequestId", "action", "reason"
    ) VALUES (
      ${randomUUID()}, ${audit.companyId}, ${audit.platformAdminId}, ${audit.registrationRequestId},
      ${audit.action}::public."InvexApprovalAction", ${audit.reason}
    )
  `;
}
