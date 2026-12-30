import "server-only";
import { cache } from "react";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { withTenant, withExclusiveTenant } from "@/lib/tenant";
import { invexLegacySessionCookieName, invexSessionCookieName, invexSessionCookieOptions } from "@/lib/session-cookie";

const production = process.env.NODE_ENV === "production";
export const SESSION_COOKIE_NAME = invexSessionCookieName("tenant", production);
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const PROFILE_SESSION_SECONDS = 60 * 60 * 8;

export type SessionPayload = {
  uid: string;
  cid: string;
  companyName: string;
  bid: string | null;
  tv?: number;
  lk?: boolean;
  pk?: boolean;
  exp: number;
};

export type InvexSession = {
  userId: string;
  tokenVersion: number;
  displayName: string;
  companyId: string;
  companyName: string;
  branchId: string | null;
  branchName: string | null;
  role: "GERENTE" | "VENDEDOR";
  roleName: string | null;
  isSuperAdmin: boolean;
  featureEnabled: boolean;
  isLocked: boolean;
  hasInvex: boolean;
  canManageWarehouse: boolean;
  canManagePurchases: boolean;
  canManageBarcodes: boolean;
  canManageTeam: boolean;
  sharedProfiles: boolean;
};

function authSecret(): string {
  const secret = process.env.INVEX_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("INVEX_AUTH_SECRET debe tener al menos 32 caracteres.");
  return secret;
}

function sign(data: string): string {
  return createHmac("sha256", authSecret()).update(data).digest("base64url");
}

export function signSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const full: SessionPayload = { ...payload, exp: Date.now() + (payload.pk ? PROFILE_SESSION_SECONDS : SESSION_MAX_AGE_SECONDS) * 1000 };
  const data = Buffer.from(JSON.stringify(full)).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const [data, signature] = token.split(".");
  if (!data || !signature) return null;
  try {
    const expected = Buffer.from(sign(data));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (
      typeof parsed.uid !== "string" ||
      typeof parsed.cid !== "string" ||
      typeof parsed.companyName !== "string" ||
      !(typeof parsed.bid === "string" || parsed.bid === null) ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Date.now()
    ) return null;
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

type BranchTicketPayload = { uid: string; cid: string; exp: number };

export function signBranchTicket(uid: string, cid: string): string {
  const data = Buffer.from(JSON.stringify({ uid, cid, exp: Date.now() + 5 * 60_000 })).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function verifyBranchTicket(ticket: string): BranchTicketPayload | null {
  const [data, signature] = ticket.split(".");
  if (!data || !signature) return null;
  try {
    const expected = Buffer.from(sign(data));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<BranchTicketPayload>;
    if (typeof payload.uid !== "string" || typeof payload.cid !== "string" || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload as BranchTicketPayload;
  } catch {
    return null;
  }
}

export async function setSessionCookie(payload: Omit<SessionPayload, "exp" | "tv"> & { tv?: number }) {
  const context = await withTenant(payload.cid, async (tx) => {
    const user = await tx.user.findFirst({
      where: { id: payload.uid, companyId: payload.cid, status: "ACTIVE" },
      select: { tokenVersion: true },
    });
    const company = await tx.company.findUnique({ where: { id: payload.cid }, select: { approvalStatus: true } });
    return { user, company };
  });
  if (!context.user || context.company?.approvalStatus !== "APPROVED") {
    throw new Error("El acceso todavía no está aprobado o fue suspendido.");
  }

  const token = signSessionToken({ ...payload, tv: payload.tv ?? context.user.tokenVersion });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, invexSessionCookieOptions("tenant", production, payload.pk ? PROFILE_SESSION_SECONDS : SESSION_MAX_AGE_SECONDS));
  if (production) cookieStore.set(invexLegacySessionCookieName("tenant"), "", invexSessionCookieOptions("tenant", production, 0));
}

// A shared terminal must invalidate the previous profile's signed cookies
// when switching or signing out. This also ends that user's other sessions.
export async function revokeProfileSession(session: InvexSession): Promise<number> {
  if (!session.sharedProfiles) return session.tokenVersion;
  return withExclusiveTenant(session, async (tx) => {
    const updated = await tx.user.update({
      where: { id: session.userId },
      data: { tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });
    return updated.tokenVersion;
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", invexSessionCookieOptions("tenant", production, 0));
  if (production) cookieStore.set(invexLegacySessionCookieName("tenant"), "", invexSessionCookieOptions("tenant", production, 0));
}

export const getSession = cache(async (): Promise<InvexSession | null> => {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  const payload = verifySessionToken(raw);
  if (!payload) return null;

  return withTenant(payload.cid, async (tx) => {
    const user = await tx.user.findFirst({
      where: { id: payload.uid, companyId: payload.cid, status: "ACTIVE" },
      select: {
        id: true,
        companyId: true,
        branchId: true,
        role: true,
        roleId: true,
        tokenVersion: true,
        firstName: true,
        lastName: true,
        email: true,
      },
    });
    if (!user || (payload.tv ?? 0) !== user.tokenVersion) return null;

    const company = await tx.company.findUnique({ where: { id: user.companyId }, select: { id: true, name: true, approvalStatus: true, sharedLoginUserId: true } });
    if (!company || company.approvalStatus !== "APPROVED" || Boolean(company.sharedLoginUserId) !== Boolean(payload.pk)) return null;

    const branchId = user.branchId ?? payload.bid;
    const branch = branchId
      ? await tx.branch.findFirst({ where: { id: branchId, companyId: user.companyId, isActive: true }, select: { id: true, name: true } })
      : null;
    if (branchId && !branch) return null;

    const companyRole = user.roleId
      ? await tx.companyRole.findFirst({ where: { id: user.roleId, companyId: user.companyId }, select: { name: true, permissions: true } })
      : null;
    const permissions = companyRole?.permissions ?? [];
    const manager = user.role === "GERENTE";
    const canManageWarehouse = manager || permissions.includes("invex");
    const canManagePurchases = manager || permissions.includes("invex-purchases");
    const canManageBarcodes = manager || permissions.includes("invex-codes");

    return {
      userId: user.id,
      tokenVersion: user.tokenVersion,
      displayName: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
      companyId: company.id,
      companyName: company.name,
      branchId: branch?.id ?? null,
      branchName: branch?.name ?? null,
      role: user.role,
      roleName: companyRole?.name ?? null,
      isSuperAdmin: false,
      featureEnabled: true,
      isLocked: false,
      hasInvex: canManageWarehouse || canManagePurchases || canManageBarcodes,
      canManageWarehouse,
      canManagePurchases,
      canManageBarcodes,
      canManageTeam: manager,
      sharedProfiles: Boolean(company.sharedLoginUserId),
    };
  });
});

export function computePinKey(companyId: string, pin: string): string {
  return createHmac("sha256", authSecret()).update(`${companyId}:${pin}`).digest("hex");
}

export function pinProblem(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return "El PIN debe tener 4 números.";
  if (/^(\d)\1+$/.test(pin)) return "El PIN no puede repetir el mismo número.";
  if ("01234567890123456789".includes(pin) || "98765432109876543210".includes(pin)) return "El PIN no puede ser una secuencia.";
  return null;
}
