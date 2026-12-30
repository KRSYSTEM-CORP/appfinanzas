import assert from "node:assert/strict";
import test from "node:test";
import { createRequire, Module } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const path = join(dirname(dirname(fileURLToPath(import.meta.url))), "lib", "invex-navigation.ts");
const source = ts.transpileModule(readFileSync(path, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = new Module(path);
mod.filename = path;
mod.paths = Module._nodeModulePaths(dirname(path));
mod._compile(source, path);
const { invexNavigation } = mod.exports;
const base = { canManageWarehouse: false, canManagePurchases: false, canManageBarcodes: false, canManageTeam: false, branchId: "branch" };
const hrefs = (items) => items.map((item) => item.href);

test("almacén permite preparar salidas y consultar códigos, sin entradas ni compras", () => {
  const { items, scanItems } = invexNavigation({ ...base, canManageWarehouse: true });
  assert.deepEqual(hrefs(items), ["/", "/inventario", "/salidas", "/codigos"]);
  assert.deepEqual(hrefs(scanItems), ["/salidas?escanear=1", "/codigos"]);
});

test("compras permite ambas entradas sin habilitar salidas", () => {
  const { items, scanItems } = invexNavigation({ ...base, canManagePurchases: true });
  assert.ok(hrefs(items).includes("/recepciones"));
  assert.ok(hrefs(items).includes("/entradas-sin-orden"));
  assert.ok(!hrefs(items).includes("/salidas"));
  assert.deepEqual(hrefs(scanItems), ["/recepciones", "/entradas-sin-orden", "/codigos"]);
});

test("códigos no habilita operaciones de almacén ni compras", () => {
  const { items, scanItems } = invexNavigation({ ...base, canManageBarcodes: true });
  assert.deepEqual(hrefs(items), ["/", "/codigos"]);
  assert.deepEqual(hrefs(scanItems), ["/codigos"]);
});

test("sin sucursal no se ofrece escaneo y sin permisos no se ofrecen operaciones", () => {
  assert.deepEqual(invexNavigation({ ...base, canManageWarehouse: true, branchId: null }).scanItems, []);
  const { items, scanItems } = invexNavigation(base);
  assert.deepEqual(hrefs(items), ["/"]);
  assert.deepEqual(scanItems, []);
});
