import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fork } from "node:child_process";
import { isHeicFile } from "../lib/heic-file-signature.ts";
import { invoiceImageWithinLimits } from "../lib/invoice-read-limits.ts";

test("HEIC valida la firma y rechaza formatos disfrazados", async () => {
  const fixture = await readFile(new URL("./fixtures/synthetic-invoice.heic", import.meta.url));
  assert.equal(isHeicFile(fixture), true);
  assert.equal(isHeicFile(Buffer.from("%PDF-1.7 documento")), false);
  const invalid = Buffer.from(fixture);
  invalid.write("avif", 8);
  assert.equal(isHeicFile(invalid), false);
  assert.equal(isHeicFile(fixture.subarray(0, 10)), false);
});

test("el worker convierte una imagen HEIC a JPEG dentro de los límites OCR", async () => {
  const fixture = await readFile(new URL("./fixtures/synthetic-invoice.heic", import.meta.url));
  const child = fork(new URL("../lib/heic-conversion-worker.cjs", import.meta.url), [], {
    serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  try {
    const message = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Conversión agotó el tiempo")), 30_000);
      child.once("message", value => { clearTimeout(timer); resolve(value); });
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("exit", code => { clearTimeout(timer); reject(new Error("Proceso terminó: " + code)); });
      child.send(fixture);
    });
    assert.ok(message.jpeg);
    assert.equal(invoiceImageWithinLimits(Buffer.from(message.jpeg), "image/jpeg"), true);
  } finally { child.kill("SIGKILL"); }
});
