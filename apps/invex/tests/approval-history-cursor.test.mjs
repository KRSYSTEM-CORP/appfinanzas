import assert from "node:assert/strict";
import test from "node:test";
import { decodeApprovalCursor, encodeApprovalCursor } from "../lib/approval-history-cursor.ts";

test("el cursor conserva fecha e identificador", () => {
  const date = new Date("2026-12-24T15:00:00.123Z");
  assert.deepEqual(decodeApprovalCursor(encodeApprovalCursor(date, "audit-123")), { at: date, id: "audit-123" });
});

test("descarta cursores inválidos o excesivos", () => {
  for (const value of [undefined, "", "!", "a".repeat(351), Buffer.from("null").toString("base64url"),
    Buffer.from(JSON.stringify({ at: "fecha", id: "audit" })).toString("base64url"),
    Buffer.from(JSON.stringify({ at: "2026-12-24T15:00:00.123Z", id: "../audit" })).toString("base64url")]) {
    assert.equal(decodeApprovalCursor(value), null);
  }
});
