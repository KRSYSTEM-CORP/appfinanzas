import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProductName, productSearchTerms, rankInvoiceProducts } from "../lib/invoice-product-match.ts";

const product = (id, name, sku = null) => ({ id, name, sku, unit: "unidad" });

test("normaliza acentos, puntuación y SKU para ordenar las sugerencias", () => {
  assert.equal(normalizeProductName("  Café molido 500-g "), "cafe molido 500 g");
  const result = rankInvoiceProducts("CAFÉ MOLIDO 500 G", [
    product("other", "Café molido 250 g"), product("match", "Café molido 500 g"),
  ]);
  assert.equal(result.products[0].id, "match");
  assert.equal(result.automaticId, "match");
  assert.equal(rankInvoiceProducts("ABC-123", [product("sku", "Tornillo", "ABC-123")]).automaticId, "sku");
});

test("no selecciona automáticamente coincidencias ambiguas ni tamaños distintos", () => {
  assert.equal(rankInvoiceProducts("Tornillo acero", [product("a", "Tornillo acero"), product("b", "Tornillo acero")]).automaticId, null);
  assert.equal(rankInvoiceProducts("Tornillo acero 10 mm", [product("a", "Tornillo acero 12 mm")]).automaticId, null);
  assert.equal(rankInvoiceProducts("Tornillo inoxidable cabeza hexagonal 10 cm", [product("a", "Tornillo inoxidable cabeza hexagonal 10 mm")]).automaticId, null);
  assert.equal(rankInvoiceProducts("Cable 12 AWG", [product("a", "Cable 12 SWG")]).automaticId, null);
  assert.equal(rankInvoiceProducts("", [product("a", "Tornillo")]).products.length, 0);
});

test("busca prefijos para sugerir nombres con errores de lectura", () => {
  assert.ok(productSearchTerms("Tornilo galvanizado").includes("Torn"));
  const result = rankInvoiceProducts("Tornilo galvanizado", [product("a", "Tornillo galvanizado")]);
  assert.equal(result.products[0].id, "a");
});
