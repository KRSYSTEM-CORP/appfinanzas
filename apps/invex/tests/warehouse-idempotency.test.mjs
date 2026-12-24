import assert from "node:assert/strict";
import test from "node:test";
import { lockWarehouseOperation, operationId, operationReference } from "../lib/warehouse-idempotency.ts";

test("acepta solo UUID v4 completos para identificar un intento", () => {
  const id = "8b869f57-1136-4f98-8d6c-adefd57e4773";
  assert.equal(operationId(id.toUpperCase()), id);
  for (const value of [null, "", id + "x", "../" + id, "00000000-0000-0000-0000-000000000000"]) {
    assert.equal(operationId(value), null);
  }
  assert.equal(operationReference("OC", id), "OC-8B869F57-1136-4F98-8D6C-ADEFD57E4773");
});

test("el bloqueo usa parámetros en la transacción", async () => {
  let query;
  const tx = { $executeRaw: async (strings, ...values) => { query = { strings, values }; return 1; } };
  await lockWarehouseOperation(tx, "empresa:operación");
  assert.match(query.strings.join("?"), /pg_advisory_xact_lock\(hashtextextended\(\?, 0\)\)/);
  assert.deepEqual(query.values, ["empresa:operación"]);
});
