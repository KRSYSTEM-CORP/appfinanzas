import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { createSignupOwner } from "../lib/signup-owner.ts";

test("el registro inserta solo columnas autorizadas y parametriza los datos", async () => {
  let query;
  const adapter = {
    provider: "postgres",
    adapterName: "signup-test",
    connect: async () => ({
      provider: "postgres",
      adapterName: "signup-test",
      executeRaw: async (statement) => { query = statement; return 1; },
      dispose: async () => {},
    }),
  };
  const client = new PrismaClient({ adapter });
  try {
    const email = "test' OR true --";
    await createSignupOwner(client, {
      email, passwordHash: "hash", companyId: "company", branchId: "branch",
      roleId: "role", firstName: "Nombre", lastName: null, phone: null,
    });
    assert.ok(query);
    assert.match(query.sql, /INSERT INTO public\."User"/);
    assert.doesNotMatch(query.sql, /"isSuperAdmin"|"tokenVersion"|"createdAt"/);
    assert.ok(!query.sql.includes(email));
    assert.ok(query.args.includes(email));
  } finally {
    await client.$disconnect();
  }
});
