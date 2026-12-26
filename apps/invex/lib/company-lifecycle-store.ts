import type { Prisma } from "@prisma/client";
import { recordInvexApprovalAudit } from "@/lib/approval-audit";
import type { CompanyContactFields } from "@/lib/company-contact";

type Tx = Prisma.TransactionClient;
type LifecycleDecision = "SUSPEND" | "REACTIVATE" | "DELETE";
type LockedCompany = { id: string; name: string; approvalStatus: string; archivedAt: Date | null };

export class CompanyLifecycleError extends Error {}

async function lockCompany(tx: Tx, companyId: string): Promise<LockedCompany> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('invex-company:' || ${companyId}::text, 0))`;
  const rows = await tx.$queryRaw<LockedCompany[]>`
    SELECT "id", "name", "approvalStatus", "archivedAt"
    FROM public."Company" WHERE "id" = ${companyId} FOR UPDATE
  `;
  if (!rows[0]) throw new CompanyLifecycleError("La empresa no está disponible.");
  return rows[0];
}

async function assertActiveAdmin(tx: Tx, adminId: string) {
  const admin = await tx.platformAdmin.findFirst({ where: { id: adminId, status: "ACTIVE" }, select: { id: true } });
  if (!admin) throw new CompanyLifecycleError("La cuenta administradora no está disponible.");
}

export async function changeCompanyLifecycle(tx: Tx, input: {
  companyId: string;
  adminId: string;
  decision: LifecycleDecision;
  reason: string;
  confirmation: string;
}) {
  const { companyId, adminId, decision, reason, confirmation } = input;
  await assertActiveAdmin(tx, adminId);
  const company = await lockCompany(tx, companyId);
  if (company.archivedAt) throw new CompanyLifecycleError("La empresa fue dada de baja. Su restauración requiere una apelación aprobada.");
  if (reason.length < 5 || reason.length > 500) throw new CompanyLifecycleError("Escribe un motivo de 5 a 500 caracteres.");
  if (decision === "SUSPEND" && company.approvalStatus !== "APPROVED") {
    throw new CompanyLifecycleError("Solo se puede suspender una empresa aprobada.");
  }
  if (decision === "REACTIVATE") {
    if (company.approvalStatus !== "SUSPENDED") throw new CompanyLifecycleError("La empresa no está suspendida.");
    const approved = await tx.invexApprovalAudit.findFirst({
      where: { companyId, action: "APPROVED" }, select: { id: true },
    });
    if (!approved) throw new CompanyLifecycleError("Esta empresa no tiene una aprobación previa registrada.");
  }
  if (decision === "DELETE" && confirmation !== company.name) {
    throw new CompanyLifecycleError("Escribe el nombre exacto de la empresa para confirmar la baja.");
  }

  const now = new Date();
  const status = decision === "REACTIVATE" ? "APPROVED" : "SUSPENDED";
  await tx.company.updateMany({
    where: { id: companyId, archivedAt: null },
    data: decision === "DELETE"
      ? { approvalStatus: "SUSPENDED", archivedAt: now, archivedByAdminId: adminId, archiveReason: reason,
          suspendedByAdminId: adminId, suspendedAt: now, suspensionReason: reason }
      : decision === "SUSPEND"
        ? { approvalStatus: "SUSPENDED", suspendedByAdminId: adminId, suspendedAt: now, suspensionReason: reason }
        : { approvalStatus: "APPROVED", suspendedByAdminId: null, suspendedAt: null, suspensionReason: null },
  });

  // Old cookies remain invalid even after a later reactivation. Individual
  // user statuses are preserved, so reactivation cannot revive disabled users.
  await tx.user.updateMany({ where: { companyId }, data: { tokenVersion: { increment: 1 } } });
  const request = await tx.registrationRequest.findFirst({
    where: { companyId, verifiedAt: { not: null },
      ...(decision === "SUSPEND" ? { status: "APPROVED" } : decision === "REACTIVATE" ? { status: "SUSPENDED" } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true },
  });
  if (decision === "DELETE") {
    await tx.registrationRequest.updateMany({
      where: { companyId, verifiedAt: { not: null }, status: { in: ["PENDING", "APPROVED", "SUSPENDED"] } },
      data: { status: "SUSPENDED" },
    });
  } else if (request) {
    await tx.registrationRequest.updateMany({ where: { id: request.id, companyId }, data: { status } });
  }
  await recordInvexApprovalAudit(tx, {
    companyId, platformAdminId: adminId, registrationRequestId: request?.id ?? null,
    action: decision === "DELETE" ? "DELETED" : decision === "SUSPEND" ? "SUSPENDED" : "REACTIVATED",
    reason,
  });
}

export async function updateCompanyContact(tx: Tx, input: {
  companyId: string;
  adminId: string;
  contact: CompanyContactFields & { contactName: string | null; contactEmail: string | null; phone: string | null };
}) {
  await assertActiveAdmin(tx, input.adminId);
  const company = await lockCompany(tx, input.companyId);
  if (company.archivedAt) throw new CompanyLifecycleError("Una empresa dada de baja no puede editarse.");
  await tx.company.updateMany({ where: { id: company.id, archivedAt: null }, data: input.contact });
  const request = await tx.registrationRequest.findFirst({
    where: { companyId: company.id, verifiedAt: { not: null } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true },
  });
  await recordInvexApprovalAudit(tx, {
    companyId: company.id, platformAdminId: input.adminId, registrationRequestId: request?.id ?? null,
    action: "CONTACT_UPDATED", reason: "Datos de contacto actualizados por el administrador.",
  });
}
