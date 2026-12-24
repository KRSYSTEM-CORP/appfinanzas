import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, scryptSync } from "node:crypto";
import { hashPassword, PasswordCapacityError, verifyPassword } from "../lib/password.ts";
import { validInvexTurnstileResult } from "../lib/turnstile-policy.ts";
import { isTrustedInvexOrigin, readBoundedJson, RequestBodyError } from "../lib/request-security.ts";

test("las contraseñas existentes siguen siendo válidas y las nuevas usan el mismo formato", async () => {
  const salt = randomBytes(16).toString("hex");
  const legacy = `${salt}:${scryptSync("una contraseña", salt, 64).toString("hex")}`;
  assert.equal(await verifyPassword("una contraseña", legacy), true);
  assert.equal(await verifyPassword("incorrecta", legacy), false);
  const current = await hashPassword("una contraseña");
  assert.equal(await verifyPassword("una contraseña", current), true);
  assert.equal(await verifyPassword("a".repeat(129), current), false);
  assert.equal(await verifyPassword("una contraseña", "hash inválido"), false);
});

test("el cálculo de contraseñas limita el trabajo simultáneo", async () => {
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => hashPassword("contraseña válida")));
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 4);
  assert.ok(results.some((item) => item.status === "rejected" && item.reason instanceof PasswordCapacityError));
});

test("el origen se valida contra el sitio, sin confiar en encabezados reenviados", () => {
  assert.equal(isTrustedInvexOrigin("https://invex.krsystem-corp.com", true), true);
  assert.equal(isTrustedInvexOrigin("https://invex.krsystem-corp.com.ejemplo.test", true), false);
  assert.equal(isTrustedInvexOrigin("https://invex.krsystem-corp.com@ejemplo.test", true), false);
  assert.equal(isTrustedInvexOrigin(null, true), false);
  assert.equal(isTrustedInvexOrigin("http://localhost:3011", true), false);
  assert.equal(isTrustedInvexOrigin("http://localhost:3011", false), true);
});

test("el cuerpo JSON tiene un límite real aunque falte o mienta Content-Length", async () => {
  const makeRequest = (body, extra = {}) => new Request("https://invex.krsystem-corp.com/api/invoices/upload-url", {
    method: "POST", headers: { "content-type": "application/json", ...extra }, body,
  });
  assert.deepEqual(await readBoundedJson(makeRequest('{"ok":true}')), { ok: true });
  for (const request of [makeRequest("x".repeat(5000)), makeRequest("x".repeat(5000), { "content-length": "1" })]) {
    await assert.rejects(readBoundedJson(request), (error) => error instanceof RequestBodyError && error.status === 413);
  }
  await assert.rejects(readBoundedJson(makeRequest("{")), (error) => error instanceof RequestBodyError && error.status === 400);
});

test("Turnstile exige el sitio y la acción de registro esperados", () => {
  const result = { success: true, hostname: "invex.krsystem-corp.com", action: "invex_signup" };
  assert.equal(validInvexTurnstileResult(result, true), true);
  assert.equal(validInvexTurnstileResult({ ...result, hostname: "otro.test" }, true), false);
  assert.equal(validInvexTurnstileResult({ ...result, action: "otra" }, true), false);
  assert.equal(validInvexTurnstileResult({ ...result, hostname: "localhost" }, true), false);
  assert.equal(validInvexTurnstileResult({ ...result, hostname: "localhost" }, false), true);
});

test("un reintento de producto debe corresponder al mismo contenido y autor", async () => {
  const { matchesProductIntent } = await import("../lib/product-intent.ts");
  const intent = { name: "Arroz", sku: null, category: null, unit: "kg", threshold: "2.000", barcode: null, actorId: "actor" };
  const saved = { name: "Arroz", sku: null, category: null, unit: "kg", threshold: "2.000", barcode: { value: "INVX123", source: "INTERNAL", createdById: "actor" } };
  assert.equal(matchesProductIntent(saved, intent), true);
  assert.equal(matchesProductIntent(saved, { ...intent, name: "Azúcar" }), false);
  assert.equal(matchesProductIntent(saved, { ...intent, actorId: "otro" }), false);
  assert.equal(matchesProductIntent(saved, { ...intent, barcode: "INVX123" }), false);
  assert.equal(matchesProductIntent({ ...saved, barcode: { value: "12345", source: "MANUFACTURER", createdById: "actor" } }, { ...intent, barcode: "12345" }), true);
  assert.equal(matchesProductIntent({ ...saved, barcode: null }, intent), false);
});
