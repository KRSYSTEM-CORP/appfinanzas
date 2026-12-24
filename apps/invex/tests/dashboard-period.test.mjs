import test from "node:test";
import assert from "node:assert/strict";
import { dashboardWindow, dayKey } from "../lib/dashboard-period.ts";

test("el día comercial se calcula en Caracas", () => {
  const window = dashboardWindow({ periodo: "dia" }, new Date("2026-12-24T02:00:00Z"));
  assert.equal(dayKey(window.start), "2026-12-23");
  assert.equal(window.timestampStart.toISOString(), "2026-12-23T04:00:00.000Z");
  assert.equal(window.timestampEnd.toISOString(), "2026-12-24T04:00:00.000Z");
});

test("seis meses incluyen el mes actual y cruzan el año", () => {
  const window = dashboardWindow({ periodo: "meses" }, new Date("2026-02-15T12:00:00Z"));
  assert.equal(dayKey(window.start), "2025-09-01");
  assert.equal(window.buckets.length, 6);
  assert.equal(dayKey(window.end), "2026-02-16");
});

test("rechaza fechas inválidas y rangos invertidos", () => {
  assert.equal(dashboardWindow({ periodo: "rango", desde: "2026-02-30", hasta: "2026-03-01" }).invalid, true);
  assert.equal(dashboardWindow({ periodo: "rango", desde: "2026-04-02", hasta: "2026-04-01" }).invalid, true);
});

test("el rango incluye ambos días y sus grupos cubren todo el intervalo", () => {
  const window = dashboardWindow({ periodo: "rango", desde: "2024-02-29", hasta: "2025-03-01" });
  assert.equal(window.invalid, false);
  assert.equal(dayKey(window.start), "2024-02-29");
  assert.equal(dayKey(window.end), "2025-03-02");
  assert.equal(+window.buckets[0].start, +window.start);
  assert.equal(+window.buckets.at(-1).end, +window.end);
  assert.ok(window.buckets.length <= 8);
});
