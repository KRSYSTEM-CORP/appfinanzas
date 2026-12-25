import assert from "node:assert/strict";
import test from "node:test";
import { pageHref, pageWindow, singleQuery } from "../lib/pagination.ts";

test("las páginas mantienen un desplazamiento válido aun si se reducen los resultados", () => {
  assert.deepEqual(pageWindow("3", 52, 25), { page: 3, pages: 3, skip: 50, take: 25 });
  assert.deepEqual(pageWindow("9999999", 26, 25), { page: 2, pages: 2, skip: 25, take: 25 });
  for (const value of [undefined, "", "-1", "1e4", ["2"], "0"]) {
    assert.deepEqual(pageWindow(value, 0, 25), { page: 1, pages: 1, skip: 0, take: 25 });
  }
});

test("los enlaces conservan filtros y otras páginas sin duplicar parámetros", () => {
  const href = pageHref("/recepciones", { q: "caja & unidad", pagina: "3", ordenesPagina: "2" }, "pagina", 2);
  const params = new URL(href, "https://invex.test").searchParams;
  assert.equal(params.get("q"), "caja & unidad");
  assert.equal(params.get("pagina"), "2");
  assert.equal(params.get("ordenesPagina"), "2");
  assert.equal(pageHref("/ordenes", { vista: "canceladas" }, "pagina", 1), "/ordenes?vista=canceladas");
});

test("las consultas repetidas no se usan como identificadores ni filtros", () => {
  assert.equal(singleQuery(["a", "b"]), undefined);
  assert.equal(singleQuery("abcdef", 3), "abc");
  assert.equal(singleQuery(undefined), undefined);
});
