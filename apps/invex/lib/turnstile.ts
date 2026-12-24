import "server-only";
import { validInvexTurnstileResult } from "@/lib/turnstile-policy";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyInvexTurnstileToken(token: string, ip: string): Promise<boolean> {
  const secret = process.env.INVEX_TURNSTILE_SECRET_KEY;
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!token || token.length > 2048) return false;
  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5_000),
    });
    const result = await response.json() as { success?: unknown; hostname?: unknown; action?: unknown };
    return response.ok && validInvexTurnstileResult(result, process.env.NODE_ENV === "production");
  } catch {
    return false;
  }
}
