import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Bound concurrent KDF work so login traffic cannot exhaust the process's
// memory or queue an unbounded number of libuv jobs.
const MAX_PASSWORD_OPERATIONS = 4;
// Used to keep unknown-account login attempts on the same KDF path.
export const DUMMY_PASSWORD_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;
let activePasswordOperations = 0;

export class PasswordCapacityError extends Error {
  constructor() {
    super("Servicio de acceso ocupado. Intenta de nuevo en unos minutos.");
    this.name = "PasswordCapacityError";
  }
}

async function derivePassword(password: string, salt: string): Promise<Buffer> {
  if (activePasswordOperations >= MAX_PASSWORD_OPERATIONS) throw new PasswordCapacityError();
  activePasswordOperations += 1;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, (error, derived) => error ? reject(error) : resolve(derived));
    });
  } finally {
    activePasswordOperations -= 1;
  }
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 8 || password.length > 128) throw new Error("La contraseña debe tener entre 8 y 128 caracteres.");
  const salt = randomBytes(16).toString("hex");
  const derived = await derivePassword(password, salt);
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (password.length < 1 || password.length > 128 || !/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(stored)) return false;
  const [salt, hash] = stored.split(":");
  const derived = await derivePassword(password, salt);
  const expected = Buffer.from(hash, "hex");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}
