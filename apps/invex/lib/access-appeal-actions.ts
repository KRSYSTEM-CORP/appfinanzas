"use server";

import { revalidatePath } from "next/cache";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { withPlatformAdmin } from "@/lib/db-context";
import { AppealError, reviewAccessAppeal } from "@/lib/access-appeal-store";
import { sendInvexAppealNotice } from "@/lib/email";

export async function decideInvexAccessAppeal(id: string, decision: "APPROVED" | "REJECTED", reason: string) {
  const admin = await requireInvexPlatformAdmin();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !["APPROVED", "REJECTED"].includes(decision)) {
    return { success: false, error: "La decisión no es válida." };
  }
  let notice: { email: string; companyName: string } | null = null;
  try {
    notice = await withPlatformAdmin(admin.id, async (tx) => {
      await reviewAccessAppeal(tx, { id, adminId: admin.id, decision, reason });
      const appeal = await tx.invexAccessAppeal.findUnique({ where: { id }, select: { userId: true, companyId: true } });
      if (!appeal) return null;
      const user = await tx.user.findFirst({ where: { id: appeal.userId, companyId: appeal.companyId }, select: { email: true } });
      const company = await tx.company.findUnique({ where: { id: appeal.companyId }, select: { name: true } });
      return user && company ? { email: user.email, companyName: company.name } : null;
    });
  } catch (error) {
    if (error instanceof AppealError) return { success: false, error: error.message };
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
    console.error("Invex appeal review failed", { code });
    return { success: false, error: "No pudimos guardar la decisión. Intenta de nuevo." };
  }
  revalidatePath("/admin/apelaciones");
  revalidatePath("/admin/empresas");
  revalidatePath("/admin/historial");
  if (notice) await sendInvexAppealNotice(notice.email, notice.companyName, decision === "APPROVED", reason.trim());
  return { success: true };
}
