import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { availableAppeal, validAppealDecisionReason, validAppealReason } from "@/lib/access-appeal-policy";
import { recordInvexApprovalAudit } from "@/lib/approval-audit";

type Tx = Prisma.TransactionClient;
export class AppealError extends Error {}

async function lockCompany(tx: Tx, companyId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('invex-company:' || ${companyId}::text, 0))`;
}

/** Called with the auth role after the password has been verified. */
export async function createAccessAppeal(tx: Tx, input: {
  email: string; userId: string; passwordHash: string; reason: string;
}) {
  const reason = input.reason.trim();
  if (!validAppealReason(reason)) throw new AppealError("Explica tu solicitud con 10 a 1000 caracteres.");
  const user = await tx.user.findFirst({ where: { id: input.userId, email: input.email },
    select: { id: true, companyId: true, passwordHash: true, status: true, role: true } });
  if (!user || user.passwordHash !== input.passwordHash) throw new AppealError("Vuelve a iniciar sesión.");
  await lockCompany(tx, user.companyId);
  // Re-read after locking, so a concurrent review or suspension wins safely.
  const current = await tx.user.findFirst({ where: { id: user.id, email: input.email },
    select: { companyId: true, passwordHash: true, status: true, role: true } });
  const company = await tx.company.findUnique({ where: { id: user.companyId }, select: { approvalStatus: true, archivedAt: true } });
  if (!current || current.passwordHash !== input.passwordHash || !company) throw new AppealError("Vuelve a iniciar sesión.");
  const kind = availableAppeal({ userStatus: current.status, role: current.role, companyStatus: company.approvalStatus, archivedAt: company.archivedAt });
  if (!kind) throw new AppealError("Esta cuenta ya no admite una apelación. Intenta iniciar sesión.");
  const existing = await tx.invexAccessAppeal.findFirst({ where: {
    companyId: user.companyId, kind, status: "PENDING", ...(kind === "USER" ? { userId: user.id } : {}),
  }, select: { id: true } });
  if (existing) throw new AppealError("Ya hay una apelación pendiente de revisión.");
  await tx.invexAccessAppeal.create({ data: { id: randomUUID(), companyId: user.companyId, userId: user.id, kind, reason }, select: { id: true } });
}

/** Called with the platform role. Company locks match normal lifecycle operations. */
export async function reviewAccessAppeal(tx: Tx, input: {
  id: string; adminId: string; decision: "APPROVED" | "REJECTED"; reason: string;
}) {
  const reason = input.reason.trim();
  if (!validAppealDecisionReason(reason)) throw new AppealError("Escribe un motivo de 5 a 500 caracteres.");
  if (!["APPROVED", "REJECTED"].includes(input.decision)) throw new AppealError("La decisión no es válida.");
  const admin = await tx.platformAdmin.findFirst({ where: { id: input.adminId, status: "ACTIVE" }, select: { id: true } });
  if (!admin) throw new AppealError("El administrador no está disponible.");
  const initial = await tx.invexAccessAppeal.findUnique({ where: { id: input.id }, select: { companyId: true } });
  if (!initial) throw new AppealError("La apelación no está disponible.");
  await lockCompany(tx, initial.companyId);
  const appeal = await tx.invexAccessAppeal.findUnique({ where: { id: input.id }, select: {
    id: true, companyId: true, userId: true, kind: true, status: true,
  } });
  if (!appeal || appeal.status !== "PENDING") throw new AppealError("Esta apelación ya fue revisada.");
  if (input.decision === "APPROVED") {
    const company = await tx.company.findUnique({ where: { id: appeal.companyId }, select: { approvalStatus: true, archivedAt: true } });
    const user = await tx.user.findFirst({ where: { id: appeal.userId, companyId: appeal.companyId }, select: { id: true, email: true, role: true, status: true } });
    if (!company || !user || availableAppeal({ userStatus: user.status, role: user.role, companyStatus: company.approvalStatus, archivedAt: company.archivedAt }) !== appeal.kind) {
      throw new AppealError("El estado cambió. Rechaza esta apelación y solicita una nueva si corresponde.");
    }
    if (appeal.kind === "COMPANY") {
      await tx.company.updateMany({ where: { id: appeal.companyId }, data: {
        approvalStatus: "APPROVED", approvedByAdminId: input.adminId, approvedAt: new Date(),
        archivedAt: null, archivedByAdminId: null, archiveReason: null,
        suspendedAt: null, suspendedByAdminId: null, suspensionReason: null,
      } });
      await tx.user.updateMany({ where: { companyId: appeal.companyId }, data: { tokenVersion: { increment: 1 } } });
      // A registration suspended before its first approval also disabled its owner.
      const priorApproval = await tx.invexApprovalAudit.findFirst({ where: { companyId: appeal.companyId, action: "APPROVED" }, select: { id: true } });
      if (!priorApproval && user.status === "SUSPENDED") {
        const registration = await tx.registrationRequest.findFirst({ where: {
          companyId: appeal.companyId, email: user.email, verifiedAt: { not: null }, status: "SUSPENDED",
        }, select: { id: true } });
        if (registration) await tx.user.updateMany({ where: { id: user.id, companyId: appeal.companyId, status: "SUSPENDED" }, data: { status: "ACTIVE" } });
      }
      await tx.registrationRequest.updateMany({ where: { companyId: appeal.companyId, verifiedAt: { not: null }, status: "SUSPENDED" }, data: { status: "APPROVED" } });
    } else {
      await tx.user.updateMany({ where: { id: appeal.userId, companyId: appeal.companyId, status: "SUSPENDED" },
        data: { status: "ACTIVE", tokenVersion: { increment: 1 } } });
    }
    await recordInvexApprovalAudit(tx, { companyId: appeal.companyId, platformAdminId: input.adminId,
      registrationRequestId: null, action: appeal.kind === "COMPANY" ? "REACTIVATED" : "USER_REACTIVATED",
      reason: `Apelación ${appeal.id}: ${reason}` });
  }
  const result = await tx.invexAccessAppeal.updateMany({ where: { id: appeal.id, status: "PENDING" }, data: {
    status: input.decision, reviewedAt: new Date(), reviewedByAdminId: input.adminId, decisionReason: reason,
  } });
  if (result.count !== 1) throw new AppealError("Esta apelación ya fue revisada.");
  return appeal.companyId;
}
