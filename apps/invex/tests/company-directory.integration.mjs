import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

const url = new URL(process.env.INVEX_TEST_DATABASE_URL ?? "postgresql://invalid/invalid");
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/invex_admin_lifecycle_test_directory") {
  throw new Error("Use a disposable local Invex directory test database.");
}
const mock = (source) => "data:text/javascript," + encodeURIComponent(source);
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return { url: mock(""), shortCircuit: true };
  if (specifier === "@/lib/admin-auth") return { url: mock("export async function requireInvexPlatformAdmin(){return {id:globalThis.__directoryAdmin}}"), shortCircuit: true };
  if (specifier === "@/lib/db-context") return { url: mock("export async function withPlatformAdmin(id, fn){return globalThis.__directoryPlatform(id, fn)}"), shortCircuit: true };
  if (specifier.startsWith("@/lib/")) return { url: new URL(`../lib/${specifier.slice(6)}.ts`, import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
} });
const { listInvexCompanies } = await import("../lib/company-admin-data.ts");
const { listInvexApprovalHistory } = await import("../lib/approval-history.ts");
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }) });

test("estados, búsqueda, páginas e historial coinciden con las empresas verificadas", async () => {
  const admin = randomUUID(), prefix = randomUUID(), ids = {};
  globalThis.__directoryAdmin = admin;
  globalThis.__directoryPlatform = (id, fn) => client.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE invex_platform_admin");
    await tx.$executeRaw`SELECT set_config('app.platform_admin_id', ${id}, true)`;
    return fn(tx);
  });
  const db = new pg.Client({ connectionString: url.toString() }); await db.connect();
  try {
    await db.query('INSERT INTO "PlatformAdmin" ("id","email","passwordHash","updatedAt") VALUES ($1,$2,$3,now())', [admin, `${admin}@example.test`, "test"]);
    for (const [key, status, verified, deleted] of [
      ["active", "APPROVED", true, false], ["suspended", "SUSPENDED", true, false],
      ["deleted", "SUSPENDED", true, true], ["pending", "PENDING", true, false],
      ["rejected", "REJECTED", true, false], ["legacy", "PENDING", false, false],
    ]) {
      const id = ids[key] = randomUUID();
      if (deleted) {
        await db.query('INSERT INTO "Company" ("id","name","approvalStatus","archivedAt","archivedByAdminId","archiveReason","updatedAt") VALUES ($1,$2,$3,now(),$4,$5,now())',
          [id, `${prefix} ${key}`, status, admin, "Baja de prueba"]);
      } else {
        await db.query('INSERT INTO "Company" ("id","name","approvalStatus","updatedAt") VALUES ($1,$2,$3,now())', [id, `${prefix} ${key}`, status]);
      }
      if (verified) await db.query('INSERT INTO "RegistrationRequest" ("id","companyId","companyName","ownerFirstName","email","passwordHash","expiresAt","verifiedAt","status","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,now(),now(),$7,now())',
        [randomUUID(), id, `${prefix} ${key}`, "Contacto", `${id}@example.test`, "test", status]);
    }
    await db.query('INSERT INTO "InvexApprovalAudit" ("id","companyId","platformAdminId","action") VALUES ($1,$2,$3,\'REACTIVATED\')', [randomUUID(), ids.suspended, admin]);
    for (const [status, key] of [["APPROVED","active"],["SUSPENDED","suspended"],["DELETED","deleted"],["PENDING","pending"],["REJECTED","rejected"],["UNVERIFIED","legacy"]]) {
      const result = await listInvexCompanies({ query: prefix, status });
      assert.equal(result.entries.length, 1, status);
      assert.equal(result.entries[0].id, ids[key], status);
      assert.equal(result.entries[0].status, status);
      assert.equal(result.counts[status], 1);
      assert.equal(result.counts.ALL, 5);
    }
    const all = await listInvexCompanies({ query: prefix });
    assert.equal(all.entries.length, 5);
    const history = await listInvexApprovalHistory({ query: prefix });
    assert.ok(history.entries.some((entry) => entry.companyName === `${prefix} suspended` && entry.hasApprovalDate));
    for (let i=0; i<30; i++) {
      const id = randomUUID();
      await db.query('INSERT INTO "Company" ("id","name","approvalStatus","updatedAt") VALUES ($1,$2,\'APPROVED\',now())', [id, `${prefix} page ${i}`]);
      await db.query('INSERT INTO "RegistrationRequest" ("id","companyId","companyName","ownerFirstName","email","passwordHash","expiresAt","verifiedAt","status","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,now(),now(),\'APPROVED\',now())',
        [randomUUID(), id, `${prefix} page ${i}`, "Contacto", `${id}@example.test`, "test"]);
    }
    const first = await listInvexCompanies({ query: `${prefix} page`, status: "APPROVED" });
    const second = await listInvexCompanies({ query: `${prefix} page`, status: "APPROVED", cursor: first.nextCursor });
    assert.equal(first.entries.length, 25); assert.equal(second.entries.length, 5);
    assert.equal(new Set([...first.entries, ...second.entries].map((entry) => entry.id)).size, 30);
    assert.equal(second.counts.APPROVED, 30);
  } finally {
    await db.end(); await client.$disconnect();
    delete globalThis.__directoryAdmin; delete globalThis.__directoryPlatform;
  }
});
