"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { clearProfileTicket, setProfileTicket } from "@/lib/profile-ticket";
import { clearSessionCookie, setSessionCookie, getSession, revokeProfileSession } from "@/lib/auth";
import { DUMMY_PASSWORD_HASH, hashPassword, PasswordCapacityError, verifyPassword } from "@/lib/password";
import { clearRateLimit, consumeRateLimit } from "@/lib/rate-limit";
import { lockWarehouseOperation, operationId } from "@/lib/warehouse-idempotency";
import { matchesProductIntent } from "@/lib/product-intent";
import { clearInvexPlatformAdminCookie, requireInvexPlatformAdmin, setInvexPlatformAdminCookie } from "@/lib/admin-auth";
import { withAuthPlatformAdmin, withAuthUser, withPlatformAdmin, withSignupContext } from "@/lib/db-context";
import { withActiveTenant, withExclusiveTenant, withTenant } from "@/lib/tenant";
import { createSignupOwner } from "@/lib/signup-owner";
import { createSignupChallenge, matchesSignupCode, signupChallengeNonce, signupCodeHash } from "@/lib/signup-challenge";
import { recordInvexApprovalAudit } from "@/lib/approval-audit";
import { parseCompanyContact } from "@/lib/company-contact";
import { sendInvexApprovalNotice, sendInvexVerificationCode } from "@/lib/email";
import { verifyInvexTurnstileToken } from "@/lib/turnstile";
import { requireInvexCodeAdmin, requireInvexTeamAdmin } from "@/lib/guards";
import { availableAppeal, validAppealReason } from "@/lib/access-appeal-policy";
import { AppealError, createAccessAppeal } from "@/lib/access-appeal-store";

const AUTH_WINDOW_MS = 15 * 60_000;
const LOGIN_LIMIT = 8;
const SIGNUP_IP_LIMIT = 8;
const SIGNUP_CODE_TTL_MS = 10 * 60_000;
const SIGNUP_CODE_MAX_ATTEMPTS = 5;
const SIGNUP_RESEND_COOLDOWN_MS = 30_000;
const GENERIC_SIGNUP_ERROR = "No pudimos iniciar el registro. Revisa los datos o intenta iniciar sesión si ya tienes una cuenta.";
const INVALID_LOGIN = "Correo o contraseña incorrectos.";

type ActionResult = { success: boolean; error?: string };
type SignupCodeResult = { success: true; verificationId: string; email: string } | { success: false; error: string };
export type LoginResult = { success: true; destination: "/" | "/admin/aprobaciones" | "/perfiles" } | { success: false; error: string; appealAvailable?: boolean };
const COMPANY_ROLE_PERMISSIONS = new Set(["invex", "invex-purchases", "invex-codes"]);

export type CreateInvexProductResult = { success: true; productId: string; barcode: string; generatedBarcode: boolean } | { success: false; error: string };

function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function productBarcodeSymbology(code: string): "CODE128" | "EAN13" | "EAN8" | "UPC_A" {
  const validCheckDigit = (digits: string, weightFromLeft: number) => {
    const body = digits.slice(0, -1);
    const sum = [...body].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? weightFromLeft : weightFromLeft === 3 ? 1 : 3), 0);
    return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
  };
  if (/^\d{13}$/.test(code) && validCheckDigit(code, 1)) return "EAN13";
  if (/^\d{8}$/.test(code) && validCheckDigit(code, 3)) return "EAN8";
  if (/^\d{12}$/.test(code) && validCheckDigit(code, 3)) return "UPC_A";
  return "CODE128";
}

export async function createInvexProduct(formData: FormData): Promise<CreateInvexProductResult> {
  const session = await requireInvexCodeAdmin();
  const branchId = session.branchId;
  if (!branchId) return { success: false, error: "Tu perfil necesita una sucursal activa para registrar productos." };

  const name = String(formData.get("name") ?? "").trim();
  const skuInput = String(formData.get("sku") ?? "").trim();
  const categoryInput = String(formData.get("category") ?? "").trim();
  const unitInput = String(formData.get("unit") ?? "unidad").trim();
  const thresholdInput = String(formData.get("lowStockThreshold") ?? "0").trim().replace(",", ".");
  const barcodeInput = String(formData.get("barcode") ?? "").trim();
  const generateInternalBarcode = formData.get("generateInternalBarcode") === "on";
  const suppliedOperationId = formData.get("operationId");
  const productId = suppliedOperationId === null ? randomUUID() : operationId(suppliedOperationId);
  if (!productId) return { success: false, error: "La solicitud no es válida. Cierra y abre el formulario otra vez." };

  if (name.length < 2 || name.length > 160) return { success: false, error: "El nombre debe tener entre 2 y 160 caracteres." };
  if (skuInput.length > 100) return { success: false, error: "El SKU no puede superar 100 caracteres." };
  if (categoryInput.length > 100) return { success: false, error: "La categoría no puede superar 100 caracteres." };
  if (unitInput.length < 1 || unitInput.length > 30) return { success: false, error: "La unidad debe tener entre 1 y 30 caracteres." };
  if (!/^\d{1,11}(?:\.\d{1,3})?$/.test(thresholdInput) || Number(thresholdInput) > 99_999_999_999.999) {
    return { success: false, error: "El mínimo debe ser un número válido con hasta 3 decimales." };
  }
  if (barcodeInput.length > 128) return { success: false, error: "El código de barras no puede superar 128 caracteres." };
  if (barcodeInput.length > 0 && barcodeInput.length < 3) return { success: false, error: "El código de barras debe tener al menos 3 caracteres." };
  if (!barcodeInput && !generateInternalBarcode) return { success: false, error: "Escanea un código o selecciona crear un código interno para este producto." };

  const sku = skuInput || null;
  const barcode = barcodeInput || `INVX${randomBytes(6).toString("hex").toUpperCase()}`;
  const source = barcodeInput ? "MANUFACTURER" : "INTERNAL";
  const symbology = productBarcodeSymbology(barcode);

  try {
    const product = await withActiveTenant(session, async (tx) => {
      const actor = await tx.user.findFirst({
        where: { id: session.userId, companyId: session.companyId, status: "ACTIVE" },
        select: { id: true },
      });
      const branch = await tx.branch.findFirst({
        where: { id: branchId, companyId: session.companyId, isActive: true },
        select: { id: true },
      });
      if (!actor || !branch) throw new Error("La cuenta o sucursal ya no está disponible. Actualiza la página e intenta otra vez.");

      await lockWarehouseOperation(tx, `invex-product:${session.companyId}:${branchId}:${productId}`);
      const existing = await tx.product.findFirst({
        where: { id: productId, companyId: session.companyId, branchId },
        select: { id: true, name: true, sku: true, category: true, unit: true, lowStockThreshold: true },
      });
      if (existing) {
        const previousBarcode = await tx.invexProductBarcode.findFirst({
          where: { companyId: session.companyId, branchId, productId, isPrimary: true },
          select: { barcode: true, source: true, createdById: true },
        });
        const matches = matchesProductIntent({
          name: existing.name, sku: existing.sku, category: existing.category, unit: existing.unit,
          threshold: existing.lowStockThreshold.toFixed(3),
          barcode: previousBarcode ? { value: previousBarcode.barcode, source: previousBarcode.source, createdById: previousBarcode.createdById } : null,
        }, {
          name, sku, category: categoryInput || null, unit: unitInput,
          threshold: new Prisma.Decimal(thresholdInput).toFixed(3), barcode: barcodeInput || null, actorId: actor.id,
        });
        if (!matches || !previousBarcode) return { kind: "conflict" as const };
        return { kind: "saved" as const, id: existing.id, barcode: previousBarcode.barcode, generatedBarcode: previousBarcode.source === "INTERNAL" };
      }

      if (await tx.invexProductBarcode.findFirst({ where: { companyId: session.companyId, branchId, barcode }, select: { id: true } })) {
        throw new Error("Ese código de barras ya está asignado a otro producto de esta sucursal.");
      }

      const created = await tx.product.create({
        data: {
          id: productId,
          companyId: session.companyId,
          branchId,
          name,
          sku,
          category: categoryInput || null,
          unit: unitInput,
          lowStockThreshold: new Prisma.Decimal(thresholdInput),
          trackStock: true,
          stock: new Prisma.Decimal(0),
        },
        select: { id: true },
      });
      await tx.invexProductBarcode.create({
        data: {
          companyId: session.companyId,
          branchId,
          productId: created.id,
          barcode,
          symbology,
          source,
          packageLabel: unitInput,
          unitFactor: new Prisma.Decimal(1),
          isPrimary: true,
          isActive: true,
          createdById: actor.id,
        },
        select: { id: true },
      });
      return { kind: "saved" as const, id: created.id, barcode, generatedBarcode: !barcodeInput };
    });
    if (product.kind === "conflict") {
      return { success: false, error: "Esta solicitud ya se usó con otros datos. Revisa el catálogo antes de crear otro producto." };
    }
    revalidatePath("/");
    revalidatePath("/inventario");
    revalidatePath("/ordenes");
    revalidatePath("/codigos");
    return { success: true, productId: product.id, barcode: product.barcode, generatedBarcode: product.generatedBarcode };
  } catch (error) {
    if (error instanceof Error && error.message.includes("código de barras ya está asignado")) return { success: false, error: error.message };
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const target = "meta" in error && typeof error.meta === "object" && error.meta !== null && "target" in error.meta ? error.meta.target : null;
      return { success: false, error: Array.isArray(target) && target.includes("sku") ? "Ese SKU ya existe en esta sucursal." : "El código o el SKU ya está registrado en esta sucursal." };
    }
    return { success: false, error: "No pudimos registrar el producto. Intenta de nuevo." };
  }
}

const SIGNUP_CHALLENGE_COOKIE = process.env.NODE_ENV === "production"
  ? "__Host-invex_signup_challenge" : "invex_signup_challenge";

function signupSecret(): string {
  const secret = process.env.INVEX_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("INVEX_AUTH_SECRET debe tener al menos 32 caracteres.");
  return secret;
}

async function setSignupChallengeCookie(value: string) {
  const store = await cookies();
  store.set(SIGNUP_CHALLENGE_COOKIE, value, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
    path: "/", maxAge: 60 * 60,
  });
}

async function getSignupChallengeCookie(): Promise<string | undefined> {
  return (await cookies()).get(SIGNUP_CHALLENGE_COOKIE)?.value;
}

async function requestIp(): Promise<string> {
  const requestHeaders = await headers();
  return (requestHeaders.get("x-real-ip")?.trim()
    || requestHeaders.get("x-forwarded-for")?.split(",").at(-1)?.trim()
    || "unknown").slice(0, 128);
}

async function consumeAttempt(scope: string, identifier: string, maxAttempts: number): Promise<boolean> {
  return consumeRateLimit(scope, identifier, maxAttempts, AUTH_WINDOW_MS);
}

async function clearAttempts(scope: string, identifier: string): Promise<void> {
  await clearRateLimit(scope, identifier).catch(() => undefined);
}

export async function login(formData: FormData): Promise<LoginResult> {
  const email = normalizeEmail(formData.get("email"));
  const passwordValue = formData.get("password");
  const password = typeof passwordValue === "string" ? passwordValue : "";
  if (!validEmail(email) || !password || password.length > 128) return { success: false, error: INVALID_LOGIN };

  const ip = await requestIp();
  const ipAllowed = await consumeAttempt("login-ip", ip, 120);
  if (!ipAllowed || !await consumeAttempt("login-email", email, LOGIN_LIMIT)) return { success: false, error: "Demasiados intentos. Espera 15 minutos e intenta de nuevo." };

  // The same entry point accepts company and platform accounts. Each account
  // is verified against its own credentials and receives only its own session.
  const admin = await withAuthPlatformAdmin(email, (tx) => tx.platformAdmin.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, status: true },
  }));
  if (admin?.status === "ACTIVE") {
    const adminIpAllowed = await consumeAttempt("admin-login-ip", ip, 40);
    if (!adminIpAllowed || !await consumeAttempt("admin-login-email", email, LOGIN_LIMIT)) {
      return { success: false, error: "Demasiados intentos. Espera 15 minutos e intenta de nuevo." };
    }
  }
  let adminPasswordValid = false;
  try {
    adminPasswordValid = admin?.status === "ACTIVE" && await verifyPassword(password, admin.passwordHash);
  } catch (error) {
    if (error instanceof PasswordCapacityError) return { success: false, error: error.message };
    throw error;
  }
  if (admin?.status === "ACTIVE" && adminPasswordValid) {
    await setInvexPlatformAdminCookie(admin.id);
    await clearSessionCookie();
    await clearAttempts("admin-login-email", email);
    await clearAttempts("login-email", email);
    return { success: true, destination: "/admin/aprobaciones" };
  }

  const user = await withAuthUser(email, (tx) => tx.user.findFirst({
    where: { email, passwordHash: { not: null } },
    select: { id: true, companyId: true, passwordHash: true, status: true, role: true },
  }));
  try {
    if (!user?.passwordHash) {
      if (admin?.status !== "ACTIVE") await verifyPassword(password, DUMMY_PASSWORD_HASH);
      return { success: false, error: INVALID_LOGIN };
    }
    if (!await verifyPassword(password, user.passwordHash)) return { success: false, error: INVALID_LOGIN };
  } catch (error) {
    if (error instanceof PasswordCapacityError) return { success: false, error: error.message };
    throw error;
  }
  if (!user?.passwordHash) return { success: false, error: INVALID_LOGIN };
  const appealCompany = await withAuthUser(email, (tx) => tx.company.findUnique({
    where: { id: user.companyId }, select: { approvalStatus: true, archivedAt: true },
  }));
  const appeal = appealCompany && availableAppeal({ userStatus: user.status, role: user.role,
    companyStatus: appealCompany.approvalStatus, archivedAt: appealCompany.archivedAt });
  if (appeal) return { success: false, appealAvailable: true, error: appeal === "COMPANY"
    ? "El acceso de tu empresa está suspendido o dado de baja. Puedes solicitar una revisión a KR System."
    : "Tu cuenta está suspendida. Puedes solicitar una revisión a KR System." };
  if (user.status === "PENDING") return { success: false, error: "La solicitud de tu empresa está pendiente de aprobación por KR System." };
  if (user.status !== "ACTIVE") return { success: false, error: "Esta cuenta está suspendida. Contacta al administrador de tu empresa." };

  const context = await withTenant(user.companyId, async (tx) => {
    const company = await tx.company.findUnique({ where: { id: user.companyId }, select: { id: true, name: true, approvalStatus: true, sharedLoginUserId: true } });
    const tenantUser = await tx.user.findFirst({
      where: { id: user.id, companyId: user.companyId, status: "ACTIVE" },
      select: { role: true, roleId: true, branchId: true },
    });
    const branches = company?.approvalStatus === "APPROVED"
      ? await tx.branch.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: [{ createdAt: "asc" }, { name: "asc" }], select: { id: true } })
      : [];
    const companyRole = tenantUser?.roleId
      ? await tx.companyRole.findFirst({ where: { id: tenantUser.roleId, companyId: user.companyId }, select: { permissions: true } })
      : null;
    const branchId = tenantUser?.branchId ?? branches[0]?.id ?? null;
    const permissions = companyRole?.permissions ?? [];
    const hasAccess = tenantUser?.role === "GERENTE" || permissions.some((permission) => COMPANY_ROLE_PERMISSIONS.has(permission));
    return { company, tenantUser, branchId, availableBranch: !branchId || branches.some((branch) => branch.id === branchId), hasAccess };
  });
  if (!context.company || context.company.approvalStatus !== "APPROVED") {
    return { success: false, error: context.company?.approvalStatus === "SUSPENDED"
      ? "El acceso de tu empresa está bloqueado. Su gerente puede solicitar una revisión a KR System."
      : "La solicitud de tu empresa todavía espera aprobación por KR System." };
  }
  if (!context.tenantUser) return { success: false, error: "Esta cuenta está suspendida. Contacta al administrador de tu empresa." };
  if (!context.hasAccess) return { success: false, error: "Tu cuenta todavía no tiene un módulo autorizado. Contacta al administrador de tu empresa." };
  if (!context.availableBranch) return { success: false, error: "La sucursal asignada a tu perfil no está disponible." };

  if (context.company.sharedLoginUserId) {
    if (context.company.sharedLoginUserId !== user.id) return { success: false, error: INVALID_LOGIN };
    const anchor = await withTenant(user.companyId, tx => tx.user.findFirst({where:{id:user.id,companyId:user.companyId,status:"ACTIVE"},select:{tokenVersion:true}}));
    if (!anchor) return { success: false, error: INVALID_LOGIN };
    await clearSessionCookie();
    await setProfileTicket(user.companyId, user.id, anchor.tokenVersion);
    await clearInvexPlatformAdminCookie();
    await clearAttempts("login-email", email);
    return { success: true, destination: "/perfiles" };
  }
  await setSessionCookie({ uid: user.id, cid: user.companyId, companyName: context.company.name, bid: context.branchId });
  await clearInvexPlatformAdminCookie();
  await clearAttempts("login-email", email);
  return { success: true, destination: "/" };
}

export async function requestInvexAccessAppeal(formData: FormData): Promise<ActionResult> {
  const email = normalizeEmail(formData.get("email"));
  const password = String(formData.get("password") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!validEmail(email) || !password || password.length > 128 || !validAppealReason(reason)) {
    return { success: false, error: "Revisa tus credenciales y escribe un motivo de 10 a 1000 caracteres." };
  }
  const ip = await requestIp();
  if (!await consumeAttempt("appeal-ip", ip, 30) || !await consumeAttempt("appeal-email", email, 8)) {
    return { success: false, error: "Demasiados intentos. Espera 15 minutos e intenta de nuevo." };
  }
  const user = await withAuthUser(email, (tx) => tx.user.findFirst({
    where: { email, passwordHash: { not: null } }, select: { id: true, passwordHash: true },
  }));
  try {
    const verified = await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user?.passwordHash || !verified) return { success: false, error: INVALID_LOGIN };
    const passwordHash = user.passwordHash;
    await withAuthUser(email, (tx) => createAccessAppeal(tx, { email, userId: user.id, passwordHash, reason }));
    return { success: true };
  } catch (error) {
    if (error instanceof AppealError || error instanceof PasswordCapacityError) return { success: false, error: error.message };
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code === "P2002") return { success: false, error: "Ya hay una apelación pendiente de revisión." };
    console.error("Invex appeal submission failed", { code });
    return { success: false, error: "No pudimos enviar la apelación. Intenta de nuevo." };
  }
}

function rolePermissions(formData: FormData): string[] | null {
  const permissions = formData.getAll("permissions");
  if (permissions.some((value) => typeof value !== "string" || !COMPANY_ROLE_PERMISSIONS.has(value))) return null;
  return [...new Set(permissions as string[])];
}

export async function createInvexTeamUser(formData: FormData): Promise<ActionResult> {
  const session = await requireInvexTeamAdmin();
  const firstName = String(formData.get("firstName") ?? "").trim();
  const lastName = String(formData.get("lastName") ?? "").trim();
  const email = normalizeEmail(formData.get("email"));
  const phone = String(formData.get("phone") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const roleId = String(formData.get("roleId") ?? "").trim();
  const branchId = String(formData.get("branchId") ?? "").trim();
  if (firstName.length < 1 || firstName.length > 80 || lastName.length < 1 || lastName.length > 80) return { success: false, error: "Escribe el nombre y apellido del usuario." };
  if (!validEmail(email)) return { success: false, error: "Escribe un correo válido." };
  if (phone.length > 40) return { success: false, error: "El teléfono no puede superar 40 caracteres." };
  if (password.length < 8 || password.length > 128) return { success: false, error: "La contraseña debe tener entre 8 y 128 caracteres." };
  if (!roleId || !branchId) return { success: false, error: "Selecciona un rol y una sucursal activa." };

  try {
    const passwordHash = await hashPassword(password);
    const created = await withActiveTenant(session, async (tx) => {
      const [role, branch] = await Promise.all([
        tx.companyRole.findFirst({ where: { id: roleId, companyId: session.companyId }, select: { id: true } }),
        tx.branch.findFirst({ where: { id: branchId, companyId: session.companyId, isActive: true }, select: { id: true } }),
      ]);
      if (!role || !branch) return false;
      await tx.user.create({
        data: {
          email,
          passwordHash,
          companyId: session.companyId,
          branchId: branch.id,
          status: "ACTIVE",
          role: "VENDEDOR",
          roleId: role.id,
          firstName,
          lastName,
          phone: phone || null,
        },
        select: { id: true },
      });
      return true;
    });
    if (!created) return { success: false, error: "El rol o la sucursal ya no están disponibles." };
    return { success: true };
  } catch (error) {
    if (error instanceof PasswordCapacityError) return { success: false, error: error.message };
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return { success: false, error: "Ese correo ya tiene una cuenta en Invex." };
    throw error;
  }
}

export async function updateInvexTeamUserStatus(userId: string, status: "ACTIVE" | "SUSPENDED"): Promise<ActionResult> {
  const session = await requireInvexTeamAdmin();
  const id = userId.trim();
  if (!id || !["ACTIVE", "SUSPENDED"].includes(status)) return { success: false, error: "La cuenta o el estado no son válidos." };
  if (id === session.userId) return { success: false, error: "No puedes suspender tu propia cuenta." };

  const result = await withExclusiveTenant(session, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invex-team-status:${session.companyId}`}))`;
    const company = await tx.company.findUnique({where:{id:session.companyId},select:{sharedLoginUserId:true}});
    if (status === "SUSPENDED" && company?.sharedLoginUserId === id) return "shared-anchor" as const;
    const target = await tx.user.findFirst({ where: { id, companyId: session.companyId }, select: { id: true, status: true, role: true } });
    if (!target || target.status === "PENDING") return "missing" as const;
    if (status === "SUSPENDED" && target.status === "ACTIVE" && target.role === "GERENTE") {
      const activeManagers = await tx.user.count({ where: { companyId: session.companyId, role: "GERENTE", status: "ACTIVE" } });
      if (activeManagers <= 1) return "last-manager" as const;
    }
    const updated = await tx.user.updateMany({ where: { id, companyId: session.companyId, status: target.status }, data: { status, tokenVersion: { increment: 1 } } });
    return updated.count === 1 ? "ok" as const : "changed" as const;
  });
  if (result === "missing") return { success: false, error: "No encontramos esa cuenta activa." };
  if (result === "shared-anchor") return {success:false,error:"Desactiva el acceso compartido antes de suspender la cuenta de entrada."};
  if (result === "last-manager") return { success: false, error: "Debe quedar al menos un administrador activo en la empresa." };
  if (result === "changed") return { success: false, error: "La cuenta cambió mientras guardábamos. Actualiza la página e intenta otra vez." };
  return { success: true };
}

export async function updateInvexTeamUserAssignment(userId: string, roleId: string, branchId: string): Promise<ActionResult> {
  const session = await requireInvexTeamAdmin();
  const id = userId.trim();
  const cleanRoleId = roleId.trim();
  const cleanBranchId = branchId.trim();
  if (!id || !cleanRoleId || !cleanBranchId) return { success: false, error: "Selecciona un rol y una sucursal válidos." };
  if (id === session.userId) return { success: false, error: "No puedes cambiar la asignación de tu propia cuenta administradora." };

  const result = await withExclusiveTenant(session, async (tx) => {
    const [target, role, branch] = await Promise.all([
      tx.user.findFirst({ where: { id, companyId: session.companyId }, select: { id: true, status: true, role: true } }),
      tx.companyRole.findFirst({ where: { id: cleanRoleId, companyId: session.companyId }, select: { id: true } }),
      tx.branch.findFirst({ where: { id: cleanBranchId, companyId: session.companyId, isActive: true }, select: { id: true } }),
    ]);
    if (!target || target.status === "PENDING") return "missing" as const;
    // GERENTE always has full access regardless of the custom role.
    if (target.role === "GERENTE") return "manager" as const;
    if (!role || !branch) return "invalid-assignment" as const;
    const updated = await tx.user.updateMany({
      where: { id, companyId: session.companyId, status: target.status },
      data: { roleId: role.id, branchId: branch.id, tokenVersion: { increment: 1 } },
    });
    return updated.count === 1 ? "ok" as const : "changed" as const;
  });
  if (result === "missing") return { success: false, error: "No encontramos esa cuenta activa." };
  if (result === "manager") return { success: false, error: "La cuenta administradora conserva acceso completo. No se le puede asignar un rol limitado." };
  if (result === "invalid-assignment") return { success: false, error: "El rol o la sucursal ya no están disponibles." };
  if (result === "changed") return { success: false, error: "La cuenta cambió mientras guardábamos. Actualiza la página e intenta otra vez." };
  return { success: true };
}

export async function createInvexCompanyRole(formData: FormData): Promise<ActionResult> {
  const session = await requireInvexTeamAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const permissions = rolePermissions(formData);
  if (name.length < 2 || name.length > 60) return { success: false, error: "El nombre del rol debe tener entre 2 y 60 caracteres." };
  if (!permissions) return { success: false, error: "El rol incluye un permiso que no existe." };
  try {
    await withActiveTenant(session, (tx) => tx.companyRole.create({
      data: { companyId: session.companyId, name, permissions },
      select: { id: true },
    }));
    return { success: true };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return { success: false, error: "Ya existe un rol con ese nombre." };
    throw error;
  }
}

export async function updateInvexCompanyRole(roleId: string, formData: FormData): Promise<ActionResult> {
  const session = await requireInvexTeamAdmin();
  const id = roleId.trim();
  const name = String(formData.get("name") ?? "").trim();
  const permissions = rolePermissions(formData);
  if (!id) return { success: false, error: "El rol no es válido." };
  if (name.length < 2 || name.length > 60) return { success: false, error: "El nombre del rol debe tener entre 2 y 60 caracteres." };
  if (!permissions) return { success: false, error: "El rol incluye un permiso que no existe." };
  try {
    const updated = await withExclusiveTenant(session, async (tx) => {
      const result = await tx.companyRole.updateMany({ where: { id, companyId: session.companyId }, data: { name, permissions } });
      if (result.count === 1) {
        await tx.user.updateMany({ where: { companyId: session.companyId, roleId: id }, data: { tokenVersion: { increment: 1 } } });
      }
      return result;
    });
    if (updated.count !== 1) return { success: false, error: "No encontramos ese rol en tu empresa." };
    return { success: true };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return { success: false, error: "Ya existe un rol con ese nombre." };
    throw error;
  }
}

export async function deleteInvexCompanyRole(roleId: string): Promise<ActionResult> {
  const session = await requireInvexTeamAdmin();
  const id = roleId.trim();
  if (!id) return { success: false, error: "El rol no es válido." };
  try {
    const result = await withExclusiveTenant(session, async (tx) => {
      const role = await tx.companyRole.findFirst({ where: { id, companyId: session.companyId }, select: { id: true } });
      if (!role) return "missing" as const;
      const members = await tx.user.count({ where: { companyId: session.companyId, roleId: role.id } });
      if (members > 0) return "assigned" as const;
      const deleted = await tx.companyRole.deleteMany({ where: { id: role.id, companyId: session.companyId } });
      return deleted.count === 1 ? "ok" as const : "changed" as const;
    });
    if (result === "missing") return { success: false, error: "No encontramos ese rol en tu empresa." };
    if (result === "assigned") return { success: false, error: "Asigna primero sus usuarios a otro rol." };
    if (result === "changed") return { success: false, error: "El rol cambió mientras lo eliminábamos. Actualiza la página." };
    return { success: true };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2003") return { success: false, error: "Asigna primero sus usuarios a otro rol." };
    throw error;
  }
}

export async function requestInvexSignupCode(formData: FormData): Promise<SignupCodeResult> {
  const companyName = String(formData.get("companyName") ?? "").trim();
  const fullName = String(formData.get("fullName") ?? "").trim().replace(/\s+/g, " ");
  const email = normalizeEmail(formData.get("email"));
  const phone = String(formData.get("phone") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const turnstileToken = String(formData.get("turnstileToken") ?? "");
  const contact = parseCompanyContact(formData);

  if (!contact) return { success: false, error: "Revisa los datos de contacto de la empresa." };
  if (companyName.length < 2 || companyName.length > 120) return { success: false, error: "Escribe el nombre de tu empresa (2 a 120 caracteres)." };
  if (fullName.length < 2 || fullName.length > 120) return { success: false, error: "Escribe tu nombre completo." };
  if (!validEmail(email)) return { success: false, error: "Escribe un correo válido." };
  if (phone.length < 5 || phone.length > 40) return { success: false, error: "Escribe un teléfono válido." };
  if (password.length < 8 || password.length > 128) return { success: false, error: "La contraseña debe tener entre 8 y 128 caracteres." };
  if (formData.get("acceptedTerms") !== "on") return { success: false, error: "Acepta las condiciones para continuar con la solicitud." };

  const ip = await requestIp();
  const ipAllowed = await consumeAttempt("signup-ip", ip, SIGNUP_IP_LIMIT);
  if (!ipAllowed || !await consumeAttempt("signup-email", email, SIGNUP_IP_LIMIT)) return { success: false, error: "Demasiadas solicitudes. Espera e intenta de nuevo." };
  if (!await verifyInvexTurnstileToken(turnstileToken, ip)) {
    return { success: false, error: "No pudimos verificar que eres humano. Intenta de nuevo." };
  }

  // Only an existing Invex credential reserves the address. Historical
  // passwordless rows never grant access to, or determine, a new company.
  const existingUser = await withAuthUser(email, (tx) => tx.user.findFirst({
    where: { email, passwordHash: { not: null } },
    select: { id: true },
  }));
  if (existingUser) return { success: false, error: GENERIC_SIGNUP_ERROR };

  const previous = await withSignupContext({ email }, (tx) => tx.registrationRequest.findFirst({
    where: { email, status: "PENDING", companyId: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, verifiedAt: true, codeHash: true },
  }));
  if (previous?.verifiedAt) return { success: false, error: "Ya recibimos una solicitud de esta empresa. Espera la revisión de KR System." };

  const id = previous?.id ?? randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const challenge = createSignupChallenge(id, code, signupSecret());
  const expiresAt = new Date(Date.now() + SIGNUP_CODE_TTL_MS);
  const resendAt = new Date(Date.now() + SIGNUP_RESEND_COOLDOWN_MS);
  let passwordHash: string;
  try {
    passwordHash = await hashPassword(password);
  } catch (error) {
    if (error instanceof PasswordCapacityError) return { success: false, error: error.message };
    throw error;
  }

  try {
    if (previous) {
      const updated = await withSignupContext({ email, registrationId: id }, (tx) => tx.registrationRequest.updateMany({
        where: { id, email, companyId: null, status: "PENDING", verifiedAt: null, codeHash: previous.codeHash },
        data: { companyName: companyName, ownerFirstName: fullName.split(" ")[0], ownerLastName: fullName.split(" ").slice(1).join(" ") || null, email, phone, ...contact, passwordHash, codeHash: challenge.codeHash, expiresAt, attempts: 0, resendAt, termsAcceptedAt: new Date(), companyId: null },
      }));
      if (updated.count !== 1) return { success: false, error: GENERIC_SIGNUP_ERROR };
    } else {
      await withSignupContext({ email, registrationId: id }, (tx) => tx.registrationRequest.create({
        data: { id, companyName: companyName, ownerFirstName: fullName.split(" ")[0], ownerLastName: fullName.split(" ").slice(1).join(" ") || null, email, phone, ...contact, passwordHash, codeHash: challenge.codeHash, expiresAt, attempts: 0, resendAt, status: "PENDING", termsAcceptedAt: new Date(), companyId: null },
      }));
    }
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      return { success: false, error: GENERIC_SIGNUP_ERROR };
    }
    throw error;
  }

  const sent = await sendInvexVerificationCode(email, code);
  if (!sent) return { success: false, error: "No pudimos enviar el código. Intenta de nuevo en unos minutos." };
  await setSignupChallengeCookie(challenge.cookie);
  return { success: true, verificationId: id, email };
}

export async function confirmInvexSignupCode(verificationId: string, code: string): Promise<ActionResult> {
  if (typeof verificationId !== "string" || typeof code !== "string") return { success: false, error: "El código venció o no es válido. Solicita uno nuevo." };
  const id = verificationId.trim();
  const normalizedCode = code.trim();
  if (!/^[\da-f-]{36}$/i.test(id) || !/^\d{6}$/.test(normalizedCode)) return { success: false, error: "El código venció o no es válido. Solicita uno nuevo." };

  if (!await consumeAttempt("signup-verify-ip", await requestIp(), 60)) {
    return { success: false, error: "Demasiados intentos. Espera 15 minutos e intenta de nuevo." };
  }
  const challengeCookie = await getSignupChallengeCookie();
  try {
    const result = await withSignupContext({ registrationId: id }, async (tx) => {
      const initial = await tx.registrationRequest.findUnique({ where: { id }, select: { companyId: true, codeHash: true } });
      const nonce = signupChallengeNonce(id, challengeCookie, initial?.codeHash ?? null, signupSecret());
      if (!initial?.codeHash || initial.companyId || !nonce) return { error: "La solicitud cambió o pertenece a otro navegador. Reinicia el registro." };
      const claimed = await tx.registrationRequest.updateMany({ where: { id, companyId: null, codeHash: initial.codeHash, status: "PENDING", verifiedAt: null, attempts: { lt: SIGNUP_CODE_MAX_ATTEMPTS }, expiresAt: { gt: new Date() } }, data: { attempts: { increment: 1 } } });
      if (claimed.count !== 1) return { error: "El código venció o no es válido. Solicita uno nuevo." };

      const request = await tx.registrationRequest.findUnique({ where: { id } });
      if (!request || request.verifiedAt || request.status !== "PENDING" || !request.codeHash || !matchesSignupCode(id, nonce, normalizedCode, request.codeHash, signupSecret())) {
        return { error: "El código venció o no es válido. Solicita uno nuevo." };
      }
      // Never attach a new registration to an existing company.
      if (request.companyId) return { error: "Reinicia el registro para crear una cuenta independiente." };

      const companyId = randomUUID();
      await tx.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
      const company = await tx.company.create({ data: {
        id: companyId, name: request.companyName, phone: request.phone, approvalStatus: "PENDING",
        fiscalLegalName: request.fiscalLegalName, fiscalRif: request.fiscalRif,
        fiscalAddress: request.fiscalAddress, fiscalPhone: request.fiscalPhone,
        businessCountry: request.businessCountry, businessWhatsapp: request.businessWhatsapp,
        businessInstagram: request.businessInstagram, ownerPhone: request.ownerPhone,
        contactName: [request.ownerFirstName, request.ownerLastName].filter(Boolean).join(" "),
        contactEmail: request.email,
      }, select: { id: true, name: true } });
      const branch = await tx.branch.create({ data: { companyId, name: "Principal", isActive: true }, select: { id: true } });
      const companyRole = await tx.companyRole.create({
        data: { companyId, name: "Administrador", permissions: ["invex", "invex-purchases", "invex-codes"] },
        select: { id: true },
      });
      await tx.$executeRaw`SELECT set_config('app.registration_email', ${request.email}, true)`;
      await createSignupOwner(tx, {
        email: request.email,
        passwordHash: request.passwordHash,
        companyId,
        branchId: branch.id,
        roleId: companyRole.id,
        firstName: request.ownerFirstName,
        lastName: request.ownerLastName,
        phone: request.phone,
      });
      const warehouse = await tx.invexWarehouse.create({
        data: { companyId, branchId: branch.id, name: "Almacén principal", code: "MAIN", isDefault: true, isActive: true },
        select: { id: true },
      });
      await tx.invexLocation.create({
        data: { companyId, branchId: branch.id, warehouseId: warehouse.id, code: "GENERAL", description: "Ubicación general", isDefault: true, isActive: true },
        select: { id: true },
      });
      await tx.registrationRequest.update({ where: { id }, data: { verifiedAt: new Date(), companyId }, select: { id: true } });
      return { companyId: company.id };
    });
    if ("error" in result) return { success: false, error: result.error };
    (await cookies()).set(SIGNUP_CHALLENGE_COOKIE, "", {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0,
    });
    return { success: true };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      return { success: false, error: "No pudimos finalizar el registro. Inicia sesión si ya tienes una cuenta o contacta a KR System." };
    }
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
    console.error("Invex signup confirmation failed", { code });
    return { success: false, error: "No pudimos completar el registro. Intenta de nuevo en unos minutos." };
  }
}

export async function resendInvexSignupCode(verificationId: string): Promise<ActionResult> {
  if (typeof verificationId !== "string") return { success: false, error: "Esta verificación venció. Vuelve a empezar el registro." };
  const id = verificationId.trim();
  if (!/^[\da-f-]{36}$/i.test(id)) return { success: false, error: "Esta verificación venció. Vuelve a empezar el registro." };
  if (!await consumeAttempt("signup-resend-ip", await requestIp(), 30) || !await consumeAttempt("signup-resend", id, 10)) return { success: false, error: "Solicitaste demasiados códigos. Espera 15 minutos e intenta de nuevo." };
  const request = await withSignupContext({ registrationId: id }, (tx) => tx.registrationRequest.findUnique({ where: { id } }));
  if (!request || request.companyId || request.verifiedAt || request.status !== "PENDING") {
    return { success: false, error: "Esta verificación ya no está disponible. Vuelve a empezar el registro." };
  }
  const cookie = await getSignupChallengeCookie();
  const nonce = signupChallengeNonce(id, cookie, request.codeHash, signupSecret());
  if (!nonce || !request.codeHash) {
    return { success: false, error: "La solicitud cambió o pertenece a otro navegador. Reinicia el registro." };
  }
  if (request.resendAt && request.resendAt > new Date()) return { success: false, error: "Espera unos segundos antes de pedir otro código." };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const updated = await withSignupContext({ registrationId: id }, (tx) => tx.registrationRequest.updateMany({
    where: { id, companyId: null, codeHash: request.codeHash, verifiedAt: null, status: "PENDING", OR: [{ resendAt: null }, { resendAt: { lte: new Date() } }] },
    data: { codeHash: signupCodeHash(id, nonce, code, signupSecret()), expiresAt: new Date(Date.now() + SIGNUP_CODE_TTL_MS), attempts: 0, resendAt: new Date(Date.now() + SIGNUP_RESEND_COOLDOWN_MS) },
  }));
  if (updated.count !== 1) return { success: false, error: "Esta verificación ya no está disponible. Vuelve a empezar el registro." };
  const sent = await sendInvexVerificationCode(request.email, code);
  if (!sent) return { success: false, error: "No pudimos enviar el código. Intenta de nuevo en unos minutos." };
  if (cookie) await setSignupChallengeCookie(cookie);
  return { success: true };
}

export async function listInvexRegistrationRequests(): Promise<Array<{
  id: string;
  companyName: string;
  ownerName: string;
  email: string;
  phone: string | null;
  submittedAt: Date;
  status: string;
}>> {
  const admin = await requireInvexPlatformAdmin();
  const rows = await withPlatformAdmin(admin.id, (tx) => tx.registrationRequest.findMany({
    where: { verifiedAt: { not: null }, companyId: { not: null }, status: "PENDING" },
    orderBy: { createdAt: "asc" },
    select: { id: true, companyName: true, ownerFirstName: true, ownerLastName: true, email: true, phone: true, createdAt: true, status: true },
  }));
  return rows.map((row) => ({
    id: row.id,
    companyName: row.companyName,
    ownerName: [row.ownerFirstName, row.ownerLastName].filter(Boolean).join(" "),
    email: row.email,
    phone: row.phone,
    submittedAt: row.createdAt,
    status: row.status,
  }));
}

export async function reviewInvexRegistration(
  requestId: string,
  decision: "APPROVE" | "REJECT" | "SUSPEND",
  reason: string,
): Promise<ActionResult> {
  const admin = await requireInvexPlatformAdmin();
  const id = requestId.trim();
  const cleanReason = reason.trim();
  if (!id) return { success: false, error: "La solicitud no es válida." };
  if (!["APPROVE", "REJECT", "SUSPEND"].includes(decision)) return { success: false, error: "La decisión no es válida." };
  if (decision !== "APPROVE" && (cleanReason.length < 5 || cleanReason.length > 500)) return { success: false, error: "Escribe un motivo de 5 a 500 caracteres." };

  const status: "APPROVED" | "REJECTED" | "SUSPENDED" = decision === "APPROVE" ? "APPROVED" : decision === "REJECT" ? "REJECTED" : "SUSPENDED";
  let notice: { email: string; companyName: string } | null = null;
  try {
    notice = await withPlatformAdmin(admin.id, async (tx) => {
      const request = await tx.registrationRequest.findFirst({
        where: { id, verifiedAt: { not: null }, companyId: { not: null }, status: "PENDING" },
        select: { id: true, companyId: true, email: true, companyName: true },
      });
      if (!request?.companyId) return null;
      // All platform changes lock the company before changing its requests.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('invex-company:' || ${request.companyId}::text, 0))`;
      await tx.$queryRaw`SELECT "id" FROM public."Company" WHERE "id" = ${request.companyId} FOR UPDATE`;
      const claimedRequest = await tx.registrationRequest.updateMany({
        where: { id: request.id, verifiedAt: { not: null }, companyId: request.companyId, status: "PENDING" },
        data: { status },
      });
      if (claimedRequest.count !== 1) return null;

      const company = await tx.company.findUnique({ where: { id: request.companyId }, select: { approvalStatus: true } });
      if (!company || !["PENDING", "APPROVED"].includes(company.approvalStatus)) {
        throw new Error("La empresa ya no está disponible para revisión.");
      }
      if (company.approvalStatus === "PENDING") {
        const changed = await tx.company.updateMany({
          where: { id: request.companyId, approvalStatus: "PENDING" },
          data: {
            approvalStatus: status,
            ...(decision === "APPROVE" ? { approvedByAdminId: admin.id, approvedAt: new Date(), rejectedByAdminId: null, rejectedAt: null, rejectionReason: null } : {}),
            ...(decision === "REJECT" ? { rejectedByAdminId: admin.id, rejectedAt: new Date(), rejectionReason: cleanReason } : {}),
            ...(decision === "SUSPEND" ? { suspendedByAdminId: admin.id, suspendedAt: new Date(), suspensionReason: cleanReason } : {}),
          },
        });
        if (changed.count !== 1) throw new Error("La empresa cambió durante la revisión.");
      }
      const changedUser = await tx.user.updateMany({
        where: { companyId: request.companyId, email: request.email, status: "PENDING" },
        data: { status: decision === "APPROVE" ? "ACTIVE" : "SUSPENDED" },
      });
      if (changedUser.count !== 1) throw new Error("La cuenta cambió durante la revisión.");
      await recordInvexApprovalAudit(tx, {
        companyId: request.companyId,
        platformAdminId: admin.id,
        registrationRequestId: request.id,
        action: status,
        reason: decision === "APPROVE" ? null : cleanReason,
      });
      return { email: request.email, companyName: request.companyName };
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
    console.error("Invex registration review failed", { code });
    return { success: false, error: "No pudimos guardar la decisión. Actualiza la página e intenta de nuevo." };
  }
  if (!notice) return { success: false, error: "La solicitud ya fue revisada o no está disponible." };

  await sendInvexApprovalNotice(notice.email, notice.companyName, decision === "APPROVE", cleanReason);
  return { success: true };
}

export async function logout(): Promise<never> {
  const session = await getSession();
  if (session?.sharedProfiles) await revokeProfileSession(session);
  await clearProfileTicket();
  await clearSessionCookie();
  redirect("/login");
}

export async function logoutInvexPlatformAdmin(): Promise<never> {
  await clearInvexPlatformAdminCookie();
  redirect("/login");
}
