import assert from "node:assert/strict";
import test from "node:test";
import { availableAppeal, validAppealReason, validAppealDecisionReason } from "../lib/access-appeal-policy.ts";

test("solo ofrece apelación para estados bloqueados y con el alcance adecuado", () => {
  const base = { userStatus: "ACTIVE", role: "GERENTE", companyStatus: "SUSPENDED", archivedAt: null };
  assert.equal(availableAppeal(base), "COMPANY");
  assert.equal(availableAppeal({ ...base, archivedAt: new Date() }), "COMPANY");
  assert.equal(availableAppeal({ ...base, role: "VENDEDOR" }), null);
  assert.equal(availableAppeal({ ...base, userStatus: "PENDING" }), null);
  assert.equal(availableAppeal({ ...base, companyStatus: "APPROVED", userStatus: "SUSPENDED" }), "USER");
  assert.equal(availableAppeal({ ...base, companyStatus: "APPROVED" }), null);
  assert.equal(availableAppeal({ ...base, companyStatus: "REJECTED" }), null);
});

test("los motivos tienen límites tanto al enviar como al resolver", () => {
  assert.equal(validAppealReason("  corto  "), false);
  assert.equal(validAppealReason("a".repeat(1000)), true);
  assert.equal(validAppealReason("a".repeat(1001)), false);
  assert.equal(validAppealDecisionReason("bien"), false);
  assert.equal(validAppealDecisionReason("a".repeat(500)), true);
  assert.equal(validAppealDecisionReason("a".repeat(501)), false);
});
