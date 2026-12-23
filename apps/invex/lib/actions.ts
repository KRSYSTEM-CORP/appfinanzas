"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getPrisma } from "@/lib/db";
import { clearSessionCookie, computePinKey, getSession, hashPassword, pinProblem, setSessionCookie, signBranchTicket, verifyBranchTicket, verifyPassword } from "@/lib/auth";
import { withTenant } from "@/lib/tenant";

const LOGIN_LIMIT = 8;
const PIN_PERSON_LIMIT = 5;
const PIN_COMPANY_LIMIT = 30;
const AUTH_WINDOW_MS = 15 * 60_000;
const INVALID_LOGIN = "Correo o contraseña incorrectos.";

type AttemptResult = { allowed: boolean; retryAfterMinutes: number };

async function consumeAttempt(scope: string, identifier: string, maxAttempts: number): Promise<AttemptResult> {
  const key = `${scope}:${identifier.trim().toLowerCase()}`;
  const prisma = getPrisma();
  const row = await prisma.loginAttempt.create({ data: { key }, select: { id: true } });
  const since = new Date(Date.now() - AUTH_WINDOW_MS);
  const count = await prisma.loginAttempt.count({ where: { key, createdAt: { gte: since } } });
  if (count > maxAttempts) {
    await prisma.loginAttempt.delete({ where: { id: row.id } }).catch(() => undefined);
    return { allowed: false, retryAfterMinutes: 15 };
  }
  return { allowed: true, retryAfterMinutes: 0 };
}

async function clearAttempts(scope: string, identifier: string): Promise<void> {
  await getPrisma().loginAttempt.deleteMany({ where: { key: `${scope}:${identifier.trim().toLowerCase()}` } });
}

export type LoginResult =
  | { success: true; needsBranch: false }
  | { success: true; needsBranch: true; ticket: string; branches: { id: string; name: string }[] }
  | { success: false; error: string };

export async function login(formData: FormData): Promise<LoginResult> {
  const emailValue = formData.get("email");
  const passwordValue = formData.get("password");
  const email = typeof emailValue === "string" ? emailValue.trim().toLowerCase() : "";
  const password = typeof passwordValue === "string" ? passwordValue : "";
  if (!email || !email.includes("@") || !password) return { success: false, error: INVALID_LOGIN };

  const requestHeaders = await headers();
  const clientAddress = requestHeaders.get("x-real-ip")?.trim()
    || requestHeaders.get("x-forwarded-for")?.split(",").at(-1)?.trim()
    || "unknown";
  const clientLimit = await consumeAttempt("invex-login-ip", clientAddress.slice(0, 128), 120);
  if (!clientLimit.allowed) {
    return { success: false, error: `Demasiados intentos. Espera ${clientLimit.retryAfterMinutes} minutos e intenta de nuevo.` };
  }

  const limit = await consumeAttempt("invex-login", email, LOGIN_LIMIT);
  if (!limit.allowed) {
    return { success: false, error: `Demasiados intentos. Espera ${limit.retryAfterMinutes} minutos e intenta de nuevo.` };
  }

  const user = await getPrisma().user.findUnique({
    where: { email },
    select: { id: true, companyId: true, passwordHash: true, status: true, branchId: true },
  });
  if (!user?.passwordHash || !verifyPassword(password, user.passwordHash)) {
    return { success: false, error: INVALID_LOGIN };
  }
  if (user.status === "PENDING") return { success: false, error: "Tu cuenta todavía está pendiente de aprobación en KR POS." };
  if (user.status === "SUSPENDED") return { success: false, error: "Esta cuenta está suspendida. Contacta al administrador de la empresa." };

  await clearAttempts("invex-login", email);
  const context = await withTenant(user.companyId, async (tx) => {
    const company = await tx.company.findUnique({ where: { id: user.companyId }, select: { id: true, name: true, enabledFeatures: true } });
    const enabled = company?.enabledFeatures.includes("invex") ?? false;
    const branches = enabled ? await tx.branch.findMany({
      where: { companyId: user.companyId, isActive: true },
      orderBy: [{ createdAt: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }) : [];
    const pinnedBranch = user.branchId
      ? branches.find((branch) => branch.id === user.branchId) ?? null
      : null;
    return { company, enabled, branches, pinnedBranch };
  });

  if (!context.company) return { success: false, error: INVALID_LOGIN };
  if (!context.enabled) return { success: false, error: "Invex todavía no está habilitado para esta empresa." };
  if (user.branchId && !context.pinnedBranch) return { success: false, error: "La sucursal asignada a tu perfil no está disponible." };
  if (user.branchId || context.branches.length <= 1) {
    await setSessionCookie({
      uid: user.id,
      cid: user.companyId,
      companyName: context.company.name,
      bid: context.pinnedBranch?.id ?? context.branches[0]?.id ?? null,
      lk: true,
    });
    return { success: true, needsBranch: false };
  }

  return {
    success: true,
    needsBranch: true,
    ticket: signBranchTicket(user.id, user.companyId),
    branches: context.branches,
  };
}

export async function completeLogin(ticket: string, branchId: string): Promise<{ success: boolean; error?: string }> {
  const proof = verifyBranchTicket(ticket);
  if (!proof) return { success: false, error: "La verificación venció. Inicia sesión otra vez." };

  const context = await withTenant(proof.cid, async (tx) => {
    const user = await tx.user.findFirst({
      where: { id: proof.uid, companyId: proof.cid, status: "ACTIVE" },
      select: { id: true, companyId: true, branchId: true },
    });
    const company = user ? await tx.company.findUnique({ where: { id: proof.cid }, select: { name: true, enabledFeatures: true } }) : null;
    const branch = user && company
      ? await tx.branch.findFirst({ where: { id: branchId, companyId: proof.cid, isActive: true }, select: { id: true } })
      : null;
    return { user, company, branch, enabled: company?.enabledFeatures.includes("invex") ?? false };
  });
  if (!context.enabled) return { success: false, error: "Invex ya no está habilitado para esta empresa." };
  if (!context.user || !context.company || !context.branch) return { success: false, error: "No se pudo validar la sucursal. Inicia sesión otra vez." };
  if (context.user.branchId && context.user.branchId !== context.branch.id) return { success: false, error: "Esa sucursal no corresponde a tu perfil." };

  await setSessionCookie({ uid: context.user.id, cid: context.user.companyId, companyName: context.company.name, bid: context.branch.id, lk: true });
  return { success: true };
}

export type InvexProfile = {
  id: string;
  name: string;
  role: "GERENTE" | "VENDEDOR";
  roleName: string | null;
  photoDataUrl: string | null;
  access: "pin" | "create" | "ask-manager";
  managerPinReady: boolean;
};

async function canUseInvex(companyId: string, target: { role: "GERENTE" | "VENDEDOR"; roleId: string | null; isSuperAdmin: boolean }): Promise<boolean> {
  if (target.isSuperAdmin) return true;
  if (!target.roleId) return target.role === "GERENTE";
  return withTenant(companyId, async (tx) => {
    const role = await tx.companyRole.findFirst({ where: { id: target.roleId!, companyId }, select: { permissions: true } });
    return role?.permissions.includes("invex") ?? false;
  });
}

async function activateProfile(target: { id: string; role: "GERENTE" | "VENDEDOR"; roleId: string | null; isSuperAdmin: boolean; branchId: string | null }) {
  const session = await getSession();
  if (!session || !session.isLocked) return { success: false as const, error: "La sesión de selección de perfil terminó. Inicia sesión otra vez." };
  const enabled = await withTenant(session.companyId, async (tx) => {
    const company = await tx.company.findUnique({ where: { id: session.companyId }, select: { enabledFeatures: true } });
    return company?.enabledFeatures.includes("invex") ?? false;
  });
  if (!enabled) return { success: false as const, error: "Invex todavía no está habilitado para esta empresa. Contacta al administrador de KR POS." };
  const allowed = await canUseInvex(session.companyId, target);
  if (!allowed) return { success: false as const, error: "Tu perfil no tiene autorización para Invex. Solicita el permiso al administrador de KR POS." };

  const branchId = target.branchId ?? session.branchId;
  if (branchId) {
    const available = await withTenant(session.companyId, (tx) =>
      tx.branch.findFirst({ where: { id: branchId, companyId: session.companyId, isActive: true }, select: { id: true } })
    );
    if (!available) return { success: false as const, error: "La sucursal asignada ya no está disponible." };
  }

  await setSessionCookie({
    uid: target.id,
    cid: session.companyId,
    companyName: session.companyName,
    bid: branchId,
    lk: false,
  });
  return { success: true as const };
}

export async function unlockProfile(profileId: string, pin: string): Promise<{ success: boolean; error?: string }> {
  const session = await getSession();
  if (!session || !session.isLocked) return { success: false, error: "La sesión de selección de perfil terminó." };
  if (!session.featureEnabled) return { success: false, error: "Invex ya no está habilitado para esta empresa." };

  const [personLimit, companyLimit] = await Promise.all([
    consumeAttempt("invex-pin", profileId, PIN_PERSON_LIMIT),
    consumeAttempt("invex-pin-company", session.companyId, PIN_COMPANY_LIMIT),
  ]);
  if (!personLimit.allowed || !companyLimit.allowed) {
    return { success: false, error: "Demasiados intentos de PIN. Espera 15 minutos e intenta de nuevo." };
  }

  const target = await withTenant(session.companyId, (tx) =>
    tx.user.findFirst({
      where: { id: profileId, companyId: session.companyId, status: "ACTIVE" },
      select: { id: true, role: true, roleId: true, isSuperAdmin: true, pinHash: true, branchId: true },
    })
  );
  if (!target || !target.pinHash || !/^\d{4}$/.test(pin) || !verifyPassword(pin, target.pinHash)) {
    return { success: false, error: "PIN incorrecto." };
  }

  await Promise.all([
    clearAttempts("invex-pin", profileId),
    clearAttempts("invex-pin-company", session.companyId),
  ]);
  return activateProfile(target);
}

export async function createFirstManagerPin(profileId: string, pin: string, confirmation: string): Promise<{ success: boolean; error?: string }> {
  const session = await getSession();
  if (!session || !session.isLocked) return { success: false, error: "La sesión de selección de perfil terminó." };
  if (!session.featureEnabled) return { success: false, error: "Invex ya no está habilitado para esta empresa." };
  if (session.userId !== profileId) return { success: false, error: "Solo puedes crear el PIN del perfil asociado a la cuenta que inició sesión." };
  if (pin !== confirmation) return { success: false, error: "Los dos PIN no coinciden." };
  const issue = pinProblem(pin);
  if (issue) return { success: false, error: issue };

  const limit = await consumeAttempt("invex-pin-create", session.companyId, PIN_COMPANY_LIMIT);
  if (!limit.allowed) return { success: false, error: "Demasiados intentos. Espera 15 minutos e intenta de nuevo." };

  try {
    const result = await withTenant(session.companyId, async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: profileId, companyId: session.companyId, status: "ACTIVE" },
        select: { id: true, role: true, roleId: true, isSuperAdmin: true, branchId: true, pinHash: true },
      });
      if (!target || target.role !== "GERENTE" || target.pinHash) return { error: "Este perfil no puede crear su PIN aquí." };
      const role = target.roleId
        ? await tx.companyRole.findFirst({ where: { id: target.roleId, companyId: session.companyId }, select: { permissions: true } })
        : null;
      const allowed = target.isSuperAdmin || (!target.roleId && target.role === "GERENTE") || (role?.permissions.includes("invex") ?? false);
      if (!allowed) return { error: "Tu perfil no tiene autorización para Invex. Solicita el permiso al administrador de KR POS." };
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`invex-first-manager-pin:${session.companyId}`}))`;
      const managerPins = await tx.user.count({ where: { companyId: session.companyId, role: "GERENTE", pinHash: { not: null } } });
      if (managerPins > 0) return { error: "Ya existe un PIN de gerente. Pídele a un gerente que asigne el tuyo desde KR POS." };
      await tx.user.update({
        where: { id: target.id },
        data: { pinHash: hashPassword(pin), pinKey: computePinKey(session.companyId, pin) },
      });
      return { target };
    });
    if ("error" in result) return { success: false, error: result.error };
    const activated = await activateProfile(result.target);
    if (!activated.success) return activated;
    await clearAttempts("invex-pin-create", session.companyId);
    return { success: true };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      return { success: false, error: "Ese PIN ya pertenece a otro perfil. Elige otro." };
    }
    throw error;
  }
}

export async function logout(): Promise<never> {
  await clearSessionCookie();
  redirect("/login");
}
