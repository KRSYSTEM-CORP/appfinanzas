type TurnstileValidation = { success?: unknown; hostname?: unknown; action?: unknown };

export const INVEX_SIGNUP_ACTION = "invex_signup";

export function validInvexTurnstileResult(result: TurnstileValidation, production: boolean): boolean {
  if (result.success !== true || result.action !== INVEX_SIGNUP_ACTION || typeof result.hostname !== "string") return false;
  if (result.hostname === "invex.krsystem-corp.com") return true;
  return !production && ["localhost", "127.0.0.1", "[::1]"].includes(result.hostname);
}
