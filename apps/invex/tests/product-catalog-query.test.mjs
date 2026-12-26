import assert from "node:assert/strict";
import test from "node:test";
import { catalogProductFilter, normalizeCatalogState } from "../lib/product-catalog-query.ts";

test("el catálogo abre en Todos y conserva los filtros explícitos", () => {
  for (const value of ["", "otro", "todos"]) assert.equal(normalizeCatalogState(value), "todos");
  assert.equal(normalizeCatalogState("activos"), "activos");
  assert.equal(normalizeCatalogState("eliminados"), "eliminados");
  assert.equal(normalizeCatalogState("archivados"), "eliminados");
});

test("la búsqueda vincula empresa, sucursal y texto sin interpolar SQL", () => {
  const query = catalogProductFilter({
    companyId: "empresa", branchId: "sucursal", state: "todos", q: "%' OR true --",
  });
  assert.ok(query.values.includes("empresa"));
  assert.ok(query.values.includes("sucursal"));
  assert.ok(query.values.includes("%' OR true --"));
  assert.ok(!query.sql.includes("%' OR true --"));
  assert.match(query.sql, /b\."companyId" = p\."companyId"/);
  assert.match(query.sql, /b\."branchId" = p\."branchId"/);
});
