import "server-only";
import { cache } from "react";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withPlatformAdmin } from "@/lib/db-context";
import { invexLegacySessionCookieName, invexSessionCookieName, invexSessionCookieOptions } from "@/lib/session-cookie";

const production = process.env.NODE_ENV === "production";
const ADMIN_COOKIE_NAME = invexSessionCookieName("platform", production);
const ADMIN_SESSION_SECONDS = 60 * 60 * 12;

type AdminPayload = { adminId: string; exp: number };
export type InvexPlatformAdmin = { id: string; email: string; name: string };

function adminSecret(): string {
  const secret = process.env.INVEX_PLATFORM_ADMIN_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("INVEX_PLATFORM_ADMIN_AUTH_SECRET debe tener al menos 32 caracteres.");
  return secret;
}

function sign(data: string): string {
  return createHmac("sha256", adminSecret()).update(data).digest("base64url");
}

function signPayload(adminId: string): string {
  const data = Buffer.from(JSON.stringify({ adminId, exp: Date.now() + ADMIN_SESSION_SECONDS * 1000 } satisfies AdminPayload)).toString("base64url");
  return `${data}.${sign(data)}`;
}

function verifyPayload(token: string): AdminPayload | null {
  const [data, signature] = token.split(".");
  if (!data || !signature) return null;
  try {
    const expected = Buffer.from(sign(data));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<AdminPayload>;
    if (typeof payload.adminId !== "string" || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload as AdminPayload;
  } catch {
    return null;
  }
}

export async function setInvexPlatformAdminCookie(adminId: string): Promise<void> {
  const admin = await withPlatformAdmin(adminId, (tx) => tx.platformAdmin.findFirst({
    where: { id: adminId, status: "ACTIVE" },
    select: { id: true },
  }));
  if (!admin) throw new Error("La cuenta administradora no está disponible.");
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE_NAME, signPayload(admin.id), invexSessionCookieOptions("platform", production, ADMIN_SESSION_SECONDS));
  if (production) cookieStore.set(invexLegacySessionCookieName("platform"), "", invexSessionCookieOptions("platform", production, 0));
}

export async function clearInvexPlatformAdminCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE_NAME, "", invexSessionCookieOptions("platform", production, 0));
  if (production) cookieStore.set(invexLegacySessionCookieName("platform"), "", invexSessionCookieOptions("platform", production, 0));
}

export const getInvexPlatformAdmin = cache(async (): Promise<InvexPlatformAdmin | null> => {
  const cookieStore = await cookies();
  const raw = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!raw) return null;
  const payload = verifyPayload(raw);
  if (!payload) return null;
  return withPlatformAdmin(payload.adminId, async (tx) => {
    const admin = await tx.platformAdmin.findFirst({
      where: { id: payload.adminId, status: "ACTIVE" },
      select: { id: true, email: true, name: true },
    });
    return admin;
  });
});

export async function requireInvexPlatformAdmin(): Promise<InvexPlatformAdmin> {
  const admin = await getInvexPlatformAdmin();
  if (!admin) redirect("/login");
  return admin;
}
