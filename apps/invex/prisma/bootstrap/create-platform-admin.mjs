import { randomBytes, scryptSync } from "node:crypto";
import prismaClient from "@prisma/client";
const { PrismaClient } = prismaClient;
import { PrismaPg } from "@prisma/adapter-pg";

const databaseUrl = process.env.MIGRATION_DATABASE_URL;
const email = process.env.INVEX_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.INVEX_BOOTSTRAP_ADMIN_PASSWORD;
const name = process.env.INVEX_BOOTSTRAP_ADMIN_NAME?.trim() || "Administrador de KR System";

if (!databaseUrl) throw new Error("MIGRATION_DATABASE_URL is required for the one-time bootstrap.");
if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("INVEX_BOOTSTRAP_ADMIN_EMAIL must be a valid email.");
if (!password || password.length < 16 || password.length > 128) throw new Error("INVEX_BOOTSTRAP_ADMIN_PASSWORD must be between 16 and 128 characters.");

const salt = randomBytes(16).toString("hex");
const passwordHash = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 1 }) });

try {
  const existing = await prisma.platformAdmin.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw new Error("A platform admin already exists for that email; the bootstrap never overwrites credentials.");
  await prisma.platformAdmin.create({ data: { email, name, passwordHash, status: "ACTIVE" }, select: { id: true } });
  process.stdout.write("Invex platform admin created. Remove bootstrap password variables from the shell now.\n");
} finally {
  await prisma.$disconnect();
}
