import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

const url = new URL(process.env.INVEX_TEST_DATABASE_URL ?? "postgresql://invalid/invalid");
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/invex_admin_lifecycle_test_appeals") {
  throw new Error("Use a disposable local Invex appeals test database.");
}
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/lib/")) return { url: new URL(`../lib/${specifier.slice(6)}.ts`, import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
} });
const { createAccessAppeal, reviewAccessAppeal, AppealError } = await import("../lib/access-appeal-store.ts");
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }) });

test("baja, apelación, revisión y acceso individual conservan el aislamiento", async () => {
  const [companyId, adminId, ownerId, workerId, otherId] = Array.from({ length: 5 }, randomUUID);
  const ownerEmail = `${ownerId}@example.test`, workerEmail = `${workerId}@example.test`;
  const db = new pg.Client({ connectionString: url.toString() }); await db.connect();
  async function asRole(role, key, value, fn) {
    return client.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE " + role);
      await tx.$executeRaw`SELECT set_config(${key}, ${value}, true)`;
      return fn(tx);
    });
  }
  const auth = (email, fn) => asRole("invex_auth", "app.user_email", email, fn);
  const platform = (fn) => asRole("invex_platform_admin", "app.platform_admin_id", adminId, fn);
  try {
    await db.query('INSERT INTO "PlatformAdmin" ("id","email","passwordHash","updatedAt") VALUES ($1,$2,$3,now())', [adminId, `${adminId}@example.test`, "test"]);
    await db.query('INSERT INTO "Company" ("id","name","approvalStatus","updatedAt") VALUES ($1,$2,\'APPROVED\',now())', [companyId, "Empresa de prueba"]);
    await db.query('INSERT INTO "User" ("id","email","passwordHash","companyId","role","status") VALUES ($1,$2,\'hash\',$3,\'GERENTE\',\'ACTIVE\'),($4,$5,\'hash\',$3,\'VENDEDOR\',\'SUSPENDED\')',
      [ownerId, ownerEmail, companyId, workerId, workerEmail]);
    await db.query('INSERT INTO "InvexApprovalAudit" ("id","companyId","platformAdminId","action") VALUES ($1,$2,$3,\'APPROVED\')', [randomUUID(), companyId, adminId]);
    await platform(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('invex-company:' || ${companyId}::text, 0))`;
      await tx.company.updateMany({ where: { id: companyId }, data: { approvalStatus: "SUSPENDED",
        archivedAt: new Date(), archivedByAdminId: adminId, archiveReason: "Baja de prueba",
        suspendedAt: new Date(), suspendedByAdminId: adminId, suspensionReason: "Baja de prueba" } });
    });
    await assert.rejects(db.query('UPDATE "Company" SET "approvalStatus"=\'APPROVED\', "archivedAt"=NULL, "archivedByAdminId"=NULL, "archiveReason"=NULL WHERE "id"=$1', [companyId]));
    const submit = () => auth(ownerEmail, (tx) => createAccessAppeal(tx, {
      email: ownerEmail, userId: ownerId, passwordHash: "hash", reason: "Solicito recuperar el acceso.",
    }));
    await submit();
    await assert.rejects(auth(`${otherId}@example.test`, (tx) => tx.invexAccessAppeal.create({ data: {
      companyId, userId: ownerId, kind: "COMPANY", reason: "Intento no autorizado.",
    } })));
    await assert.rejects(submit(), AppealError);
    await assert.rejects(auth(workerEmail, (tx) => createAccessAppeal(tx, {
      email: workerEmail, userId: workerId, passwordHash: "hash", reason: "Solicito recuperar el acceso.",
    })), AppealError);
    const appeal = await platform((tx) => tx.invexAccessAppeal.findFirstOrThrow({ where: { companyId } }));
    assert.equal(appeal.kind, "COMPANY");
    assert.deepEqual(await auth(`${otherId}@example.test`, (tx) => tx.invexAccessAppeal.findMany({ select: { id: true } })), []);
    const review = (id, decision) => platform((tx) => reviewAccessAppeal(tx, { id, adminId, decision, reason: "Revisión realizada" }));
    await review(appeal.id, "APPROVED");
    await assert.rejects(review(appeal.id, "APPROVED"), AppealError);
    const company = await platform((tx) => tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { approvalStatus: true, archivedAt: true } }));
    assert.equal(company.approvalStatus, "APPROVED"); assert.equal(company.archivedAt, null);
    const worker = await platform((tx) => tx.user.findFirstOrThrow({ where: { id: workerId }, select: { status: true } }));
    assert.equal(worker.status, "SUSPENDED");
    await auth(workerEmail, (tx) => createAccessAppeal(tx, { email: workerEmail, userId: workerId, passwordHash: "hash", reason: "Solicito revisión de mi cuenta." }));
    const userAppeal = await platform((tx) => tx.invexAccessAppeal.findFirstOrThrow({ where: { userId: workerId } }));
    await review(userAppeal.id, "REJECTED");
    assert.equal((await platform((tx) => tx.user.findFirstOrThrow({ where: { id: workerId }, select: { status: true } }))).status, "SUSPENDED");
    await auth(workerEmail, (tx) => createAccessAppeal(tx, { email: workerEmail, userId: workerId, passwordHash: "hash", reason: "Solicito una nueva revisión." }));
    const pending = await platform((tx) => tx.invexAccessAppeal.findFirstOrThrow({ where: { userId: workerId, status: "PENDING" } }));
    await review(pending.id, "APPROVED");
    assert.equal((await platform((tx) => tx.user.findFirstOrThrow({ where: { id: workerId }, select: { status: true } }))).status, "ACTIVE");
  } finally { await db.end(); await client.$disconnect(); }
});
