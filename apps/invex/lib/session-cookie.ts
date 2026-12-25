export type InvexSessionKind = "tenant" | "platform";

const legacyNames = {
  tenant: "invex_session",
  platform: "invex_platform_admin_session",
} as const;

/** Production cookies must be host-only, including when expired on logout. */
export function invexSessionCookieName(kind: InvexSessionKind, production: boolean): string {
  return production ? `__Host-${legacyNames[kind]}` : legacyNames[kind];
}

export function invexSessionCookieOptions(kind: InvexSessionKind, production: boolean, maxAge: number) {
  return {
    httpOnly: true,
    secure: production,
    sameSite: kind === "platform" ? "strict" as const : "lax" as const,
    path: "/",
    maxAge,
  };
}

export function invexLegacySessionCookieName(kind: InvexSessionKind): string {
  return legacyNames[kind];
}
