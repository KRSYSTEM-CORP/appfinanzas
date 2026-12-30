import assert from "node:assert/strict";
import test from "node:test";
import { cameraGate, newReading, completeReading, restoreReadings, queueLimit } from "../lib/scan-queue.ts";

test("cien lecturas deliberadas conservan orden, cantidad y un intento distinto por unidad", () => {
  const rows = Array.from({ length: 100 }, (_, index) => newReading(index % 3 ? "56789" : "123456", "SCANNER", "A01"));
  const recovered = restoreReadings(JSON.stringify(rows));
  assert.deepEqual(recovered, rows);
  assert.equal(new Set(rows.map(row => row.operationId)).size, 100);
  assert.ok(rows.every(row => row.packageCount === "1"));
  assert.equal(completeReading(rows, rows[2].operationId), rows);
  const next = completeReading(rows, rows[0].operationId);
  assert.deepEqual(next, rows.slice(1));
  assert.equal(completeReading(next, rows[0].operationId), next);
});

test("reintentar después de recargar conserva el identificador, destino, cantidad y lote", () => {
  const scan = { ...newReading("001234", "CAMERA", "A01"), packageCount:"1.25", batchNumber:"X", expirationDate:"2030-12-30", uncertain:true };
  assert.deepEqual(restoreReadings(JSON.stringify([scan])), [scan]);
  assert.deepEqual(restoreReadings(null), []);
  for (const invalid of ["{", "null", "[{}]", JSON.stringify([scan, scan]),
    JSON.stringify(Array.from({length: queueLimit + 1}, () => newReading("12","SCANNER","A01")))]) {
    assert.throws(() => restoreReadings(invalid));
  }
});

test("la cámara exige dos decodificaciones estables e impide duplicar etiquetas al alternar", () => {
  const frame = cameraGate();
  assert.deepEqual(["A","B","A","A","A","B","B","A","A","A"].map(frame),
    ["wait","wait","wait","accept","wait","wait","accept","wait","repeat","wait"]);
  const secondSession = cameraGate();
  assert.equal(secondSession("A"), "wait");
  assert.equal(secondSession("A"), "accept");
});
