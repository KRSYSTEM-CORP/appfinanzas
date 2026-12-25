import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// The database stores only keyed digests. The independent random value lives
// in an HttpOnly cookie, so replacing a pending registration in another
// browser cannot make the original browser confirm a different password.
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NONCE = /^[0-9a-f]{64}$/;
const HASH = /^v2\.([0-9a-f]{64})\.([0-9a-f]{64})$/;

function mac(secret: string, value: string): string {
  if (secret.length < 32) throw new Error("El secreto de registro no es válido.");
  return createHmac("sha256", secret).update(value).digest("hex");
}

function equalHex(a: string, b: string): boolean {
  if (!NONCE.test(a) || !NONCE.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function signupCodeHash(id: string, nonce: string, code: string, secret: string): string {
  if (!ID.test(id) || !NONCE.test(nonce) || !/^\d{6}$/.test(code)) throw new Error("El desafío de registro no es válido.");
  const binding = mac(secret, `invex-signup-binding:${id}:${nonce}`);
  const digest = mac(secret, `invex-signup-code:${id}:${nonce}:${code}`);
  return `v2.${binding}.${digest}`;
}

export function createSignupChallenge(id: string, code: string, secret: string): { cookie: string; codeHash: string } {
  const nonce = randomBytes(32).toString("hex");
  return { cookie: `${id}.${nonce}`, codeHash: signupCodeHash(id, nonce, code, secret) };
}

/** Check the browser binding before spending a verification attempt or resending. */
export function signupChallengeNonce(id: string, cookie: string | undefined, storedHash: string | null, secret: string): string | null {
  if (!ID.test(id) || !cookie || !storedHash) return null;
  const parts = cookie.split(".");
  const hash = HASH.exec(storedHash);
  if (parts.length !== 2 || parts[0] !== id || !NONCE.test(parts[1]) || !hash) return null;
  const binding = mac(secret, `invex-signup-binding:${id}:${parts[1]}`);
  return equalHex(binding, hash[1]) ? parts[1] : null;
}

export function matchesSignupCode(id: string, nonce: string, code: string, storedHash: string, secret: string): boolean {
  if (!ID.test(id) || !NONCE.test(nonce) || !/^\d{6}$/.test(code) || !HASH.test(storedHash)) return false;
  return equalHex(signupCodeHash(id, nonce, code, secret).slice(-64), storedHash.slice(-64));
}
