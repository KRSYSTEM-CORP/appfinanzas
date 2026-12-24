"use server";

import { revalidatePath } from "next/cache";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { withPlatformAdmin } from "@/lib/db-context";
import { parseCompanyContact, validContactEmail } from "@/lib/company-contact";
import { changeCompanyLifecycle, CompanyLifecycleError, updateCompanyContact } from "@/lib/company-lifecycle-store";

type Result = { success: true } | { success: false; error: string };

function validId(id: string) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

function refreshCompany(id: string) {
  revalidatePath("/admin/empresas");
  revalidatePath(`/admin/empresas/${id}`);
  revalidatePath("/admin/historial");
  revalidatePath("/admin/aprobaciones");
}

function failure(error: unknown): Result {
  if (error instanceof CompanyLifecycleError) return { success: false, error: error.message };
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
  console.error("Invex company administration failed", { code });
  return { success: false, error: "No pudimos guardar los cambios. Actualiza la página e intenta de nuevo." };
}

export async function manageInvexCompany(id: string, form: FormData): Promise<Result> {
  const admin = await requireInvexPlatformAdmin();
  const decision = form.get("decision");
  const reason = String(form.get("reason") ?? "").trim();
  const confirmation = String(form.get("confirmation") ?? "").trim();
  if (!validId(id) || (decision !== "SUSPEND" && decision !== "REACTIVATE" && decision !== "DELETE")) {
    return { success: false, error: "La operación no es válida." };
  }
  try {
    await withPlatformAdmin(admin.id, (tx) => changeCompanyLifecycle(tx, {
      companyId: id, adminId: admin.id, decision, reason, confirmation,
    }));
  } catch (error) {
    return failure(error);
  }
  refreshCompany(id);
  return { success: true };
}

export async function saveInvexCompanyContact(id: string, form: FormData): Promise<Result> {
  const admin = await requireInvexPlatformAdmin();
  const fields = parseCompanyContact(form);
  const contactName = String(form.get("contactName") ?? "").trim() || null;
  const contactEmail = String(form.get("contactEmail") ?? "").trim().toLowerCase() || null;
  const phone = String(form.get("phone") ?? "").trim() || null;
  if (!validId(id) || !fields || (contactName && contactName.length > 120) ||
      (contactEmail && !validContactEmail(contactEmail)) || (phone && phone.length > 40)) {
    return { success: false, error: "Revisa los datos de contacto." };
  }
  try {
    await withPlatformAdmin(admin.id, (tx) => updateCompanyContact(tx, {
      companyId: id, adminId: admin.id, contact: { ...fields, contactName, contactEmail, phone },
    }));
  } catch (error) {
    return failure(error);
  }
  refreshCompany(id);
  return { success: true };
}
