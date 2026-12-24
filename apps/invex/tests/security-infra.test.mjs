import assert from "node:assert/strict";
import test from "node:test";
import { matchesInvoiceSignature } from "../lib/invoice-file-signature.ts";
import { createCachedHealthCheck } from "../lib/health-check.ts";

test("valida firmas de archivos independientemente del MIME declarado", () => {
  assert.equal(matchesInvoiceSignature(Uint8Array.of(255, 216, 255), "image/jpeg"), true);
  assert.equal(matchesInvoiceSignature(Buffer.from("RIFFxxxxWEBP"), "image/webp"), true);
  assert.equal(matchesInvoiceSignature(Buffer.from("%PDF-1.7"), "application/pdf"), true);
  assert.equal(matchesInvoiceSignature(Buffer.from("<html>"), "application/pdf"), false);
  assert.equal(matchesInvoiceSignature(Buffer.from("RIFFxxxxHTML"), "image/webp"), false);
  assert.equal(matchesInvoiceSignature(Uint8Array.of(255), "image/jpeg"), false);
});

test("salud agrupa consultas concurrentes y reutiliza el resultado", async () => {
  let calls = 0;
  const check = createCachedHealthCheck(async () => { calls++; return true; });
  assert.deepEqual(await Promise.all(Array.from({ length: 20 }, check)), Array(20).fill(true));
  assert.equal(await check(), true);
  assert.equal(calls, 1);
});

test("salud falla cerrado sin repetir consultas lentas", async () => {
  let calls = 0;
  let finish;
  const check = createCachedHealthCheck(() => {
    calls++;
    return new Promise((resolve) => { finish = resolve; });
  }, 5_000, 10);
  assert.equal(await check(), false);
  assert.equal(await check(), false);
  assert.equal(calls, 1);
  finish(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await check(), true);
});
