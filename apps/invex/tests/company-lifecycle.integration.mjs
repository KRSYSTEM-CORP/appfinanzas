import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

const url = new URL(process.env.INVEX_TEST_DATABASE_URL ?? "postgresql://invalid/invalid");
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !/^\/invex_admin_lifecycle_test(?:_[a-z0-9_]+)?$/.test(url.pathname)) {
  throw new Error("Use a disposable local invex_admin_lifecycle_test database.");
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/lib/")) {
      return { url: new URL(`../lib/${specifier.slice(6)}.ts`, import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { changeCompanyLifecycle, updateCompanyContact, CompanyLifecycleError } = await import("../lib/company-lifecycle-store.ts");
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }) });

test("platform lifecycle preserves history, revokes sessions and prevents restoring deleted companies", async () => {
  const [companyId, adminId, otherAdmin, userId, disabledId, requestId] = Array.from({ length: 6 }, randomUUID);
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  async function platform(fn) {
    return client.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE invex_platform_admin");
      await tx.$executeRaw`SELECT set_config('app.platform_admin_id', ${adminId}, true)`;
      return fn(tx);
    });
  }
  try {
    await db.query('INSERT INTO "PlatformAdmin" ("id","email","passwordHash","updatedAt") VALUES ($1,$2,$3,now()),($4,$5,$3,now())',
      [adminId, `${adminId}@example.test`, "test-only", otherAdmin, `${otherAdmin}@example.test`]);
    await db.query('INSERT INTO "Company" ("id","name","approvalStatus","approvedAt","updatedAt") VALUES ($1,$2,\'APPROVED\',now(),now())',
      [companyId, "Empresa de prueba"]);
    await db.query('INSERT INTO "User" ("id","email","companyId","status") VALUES ($1,$2,$3,\'ACTIVE\'),($4,$5,$3,\'SUSPENDED\')',
      [userId, `${userId}@example.test`, companyId, disabledId, `${disabledId}@example.test`]);
    await db.query('INSERT INTO "RegistrationRequest" ("id","companyName","ownerFirstName","email","passwordHash","expiresAt","status","verifiedAt","companyId","updatedAt") VALUES ($1,$2,$3,$4,$5,now(),\'APPROVED\',now(),$6,now())',
      [requestId, "Empresa de prueba", "Contacto", `${userId}@example.test`, "test-only", companyId]);
    await db.query('INSERT INTO "InvexApprovalAudit" ("id","companyId","platformAdminId","registrationRequestId","action") VALUES ($1,$2,$3,$4,\'APPROVED\')',
      [randomUUID(), companyId, otherAdmin, requestId]);

    const visible = await platform(async (tx) => ({
      admins: await tx.platformAdmin.findMany({ select: { id: true } }),
      audits: await tx.invexApprovalAudit.findMany({ where: { companyId }, select: { platformAdminId: true } }),
      requests: await tx.registrationRequest.findMany({ where: { companyId }, select: {
        companyName: true, ownerFirstName: true, ownerLastName: true, email: true, phone: true, status: true,
        fiscalLegalName: true, fiscalRif: true, fiscalAddress: true, fiscalPhone: true, businessCountry: true,
        businessWhatsapp: true, businessInstagram: true, ownerPhone: true,
      } }),
      company: await tx.company.findUnique({ where: { id: companyId }, select: {
        id: true, name: true, phone: true, approvalStatus: true, createdAt: true, updatedAt: true,
        approvedAt: true, rejectedAt: true, rejectionReason: true, suspendedAt: true, suspensionReason: true,
        archivedAt: true, archiveReason: true, fiscalLegalName: true, fiscalRif: true, fiscalAddress: true,
        fiscalPhone: true, businessCountry: true, businessWhatsapp: true, businessInstagram: true,
        contactName: true, contactEmail: true, ownerPhone: true,
        registrationRequests: { where: { verifiedAt: { not: null } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
          select: { ownerFirstName: true, ownerLastName: true, email: true, phone: true, createdAt: true, verifiedAt: true } },
        users: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
          select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, status: true, createdAt: true } },
        approvalAudits: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
          select: { id: true, action: true, reason: true, createdAt: true, platformAdminId: true } },
      } }),
    }));
    assert.deepEqual(visible.admins, [{ id: adminId }]);
    assert.deepEqual(visible.audits, [{ platformAdminId: otherAdmin }]);
    assert.equal(visible.company.name, "Empresa de prueba");
    // A new signup can insert the optional contact fields with its restricted role.
    await assert.rejects(client.$transaction(async (tx) => {
      const id = randomUUID();
      await tx.$executeRawUnsafe("SET LOCAL ROLE invex_signup");
      await tx.$executeRaw`SELECT set_config('app.company_id', ${id}, true)`;
      const created = await tx.company.create({ data: {
        id, name: "Nueva empresa", approvalStatus: "PENDING", fiscalLegalName: "Razón social",
        fiscalRif: "RIF-123", fiscalAddress: "Dirección", fiscalPhone: "123", businessCountry: "Venezuela",
        businessWhatsapp: "123", businessInstagram: "@empresa", contactName: "Contacto",
        contactEmail: "contacto@example.test", ownerPhone: "123",
      }, select: { id: true, name: true } });
      assert.equal(created.id, id);
      throw new Error("rollback signup");
    }), /rollback signup/);

    const change = (decision, confirmation = "") => platform((tx) => changeCompanyLifecycle(tx, {
      companyId, adminId, decision, confirmation, reason: "Motivo de prueba",
    }));
    // An in-flight tenant write holding the shared company lock completes
    // before the suspension can take effect.
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('invex-company:' || $1::text, 0))", [companyId]);
    const suspension = change("SUSPEND");
    try {
      const finishedEarly = await Promise.race([
        suspension.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 100)),
      ]);
      assert.equal(finishedEarly, false);
    } finally {
      await db.query("COMMIT");
    }
    await suspension;
    let users = await db.query('SELECT "status","tokenVersion" FROM "User" WHERE "companyId"=$1 ORDER BY "status"', [companyId]);
    assert.deepEqual(users.rows, [{ status: "ACTIVE", tokenVersion: 1 }, { status: "SUSPENDED", tokenVersion: 1 }]);
    await change("REACTIVATE");
    users = await db.query('SELECT "status","tokenVersion" FROM "User" WHERE "companyId"=$1 ORDER BY "status"', [companyId]);
    assert.deepEqual(users.rows, [{ status: "ACTIVE", tokenVersion: 2 }, { status: "SUSPENDED", tokenVersion: 2 }]);
    await assert.rejects(change("DELETE", "Nombre incorrecto"), CompanyLifecycleError);

    const contact = {
      contactName: "Contacto actualizado", contactEmail: "contacto@example.test", phone: null,
      fiscalLegalName: null, fiscalRif: "RIF-123", fiscalAddress: null, fiscalPhone: null,
      businessCountry: null, businessWhatsapp: null, businessInstagram: null, ownerPhone: null,
    };
    await platform((tx) => updateCompanyContact(tx, { companyId, adminId, contact }));
    await assert.rejects(platform(async (tx) => {
      await changeCompanyLifecycle(tx, { companyId, adminId, decision: "SUSPEND", reason: "Prueba rollback", confirmation: "" });
      throw new Error("rollback");
    }), /rollback/);
    await change("DELETE", "Empresa de prueba");
    await assert.rejects(change("REACTIVATE"), CompanyLifecycleError);
    await assert.rejects(platform((tx) => updateCompanyContact(tx, { companyId, adminId, contact })), CompanyLifecycleError);
    await assert.rejects(db.query('UPDATE "Company" SET "approvalStatus"=\'APPROVED\' WHERE "id"=$1', [companyId]), (error) => error.code === "23514");
    const events = await db.query('SELECT "action" FROM "InvexApprovalAudit" WHERE "companyId"=$1', [companyId]);
    assert.deepEqual(events.rows.map((row) => row.action).sort(), ["APPROVED", "CONTACT_UPDATED", "DELETED", "REACTIVATED", "SUSPENDED"].sort());
    await db.query("BEGIN");
    try {
      await db.query("SET LOCAL ROLE invex_runtime");
      await db.query("SELECT set_config('app.company_id',$1,true)", [companyId]);
      await assert.rejects(db.query('DELETE FROM "Company" WHERE "id"=$1', [companyId]), (error) => error.code === "42501");
    } finally {
      await db.query("ROLLBACK");
    }
  } finally {
    await db.query('DELETE FROM "Company" WHERE "id"=$1', [companyId]);
    await db.query('DELETE FROM "PlatformAdmin" WHERE "id" IN ($1,$2)', [adminId, otherAdmin]);
    await db.end();
    await client.$disconnect();
  }
});
