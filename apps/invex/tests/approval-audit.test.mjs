import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { recordInvexApprovalAudit } from "../lib/approval-audit.ts";

test("la auditoría usa solo columnas autorizadas y parámetros", async () => {
  let query;
  const adapter = {
    provider: "postgres",
    adapterName: "audit-test",
    connect: async () => ({
      provider: "postgres",
      adapterName: "audit-test",
      executeRaw: async (statement) => { query = statement; return 1; },
      dispose: async () => {},
    }),
  };
  const client = new PrismaClient({ adapter });
  try {
    const reason = "Motivo ' de prueba";
    await recordInvexApprovalAudit(client, {
      companyId: "company", platformAdminId: "admin", registrationRequestId: "request",
      action: "REJECTED", reason,
    });
    assert.ok(query);
    assert.match(query.sql, /INSERT INTO public\."InvexApprovalAudit"/);
    assert.doesNotMatch(query.sql, /"createdAt"/);
    assert.ok(!query.sql.includes(reason));
    assert.ok(query.args.includes(reason));
  } finally {
    await client.$disconnect();
  }
});
