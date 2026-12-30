import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { invexSessionCookieOptions } from "@/lib/session-cookie";

const production = process.env.NODE_ENV === "production";
const name = production ? "__Host-invex_profiles" : "invex_profiles";
type Ticket = { cid: string; anchor: string; version: number; exp: number };
function mac(data: string) {
  const key = process.env.INVEX_AUTH_SECRET;
  if (!key || key.length < 32) throw new Error("Configuración de acceso incompleta.");
  return createHmac("sha256", key).update("invex-profile-ticket:" + data).digest("base64url");
}
export async function setProfileTicket(cid: string, anchor: string, version: number) {
  const data = Buffer.from(JSON.stringify({cid, anchor, version, exp: Date.now() + 300_000})).toString("base64url");
  (await cookies()).set(name, data + "." + mac(data), invexSessionCookieOptions("platform", production, 300));
}
export async function clearProfileTicket() {
  (await cookies()).set(name, "", invexSessionCookieOptions("platform", production, 0));
}
export async function readProfileTicket(): Promise<Ticket | null> {
  const raw = (await cookies()).get(name)?.value;
  if (!raw) return null;
  try {
    const [data, sig, extra] = raw.split(".");
    if (!data || !sig || extra) return null;
    const expected = Buffer.from(mac(data)), received = Buffer.from(sig);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    const t = JSON.parse(Buffer.from(data,"base64url").toString()) as Ticket;
    return typeof t.cid === "string" && typeof t.anchor === "string" && Number.isInteger(t.version) && t.exp > Date.now() ? t : null;
  } catch { return null; }
}
