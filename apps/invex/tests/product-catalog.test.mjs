import assert from "node:assert/strict";
import test from "node:test";
import { archiveCatalogProductInTransaction, productCatalogVersion, updateCatalogProductInTransaction } from "../lib/product-catalog-store.ts";

const context = { companyId: "company", branchId: "branch", userId: "user" };
function fixture({ active = true, stock = false, locationStock = 0, pending = false, exists = true } = {}) {
  const calls = [];
  const product = {
    id: "product", name: "Arroz", sku: null, category: null, unit: "unidad",
    lowStockThreshold: { toFixed: () => "2.000" }, isActive: active, stock: { isZero: () => !stock },
  };
  const tx = {
    user: { findFirst: async () => ({ id: "user" }) },
    branch: { findFirst: async () => ({ id: "branch" }) },
    $queryRaw: async (parts, ...values) => {
      const sql = parts.join("?");
      calls.push({ sql, values });
      return sql.includes("AS pending") ? [{ pending }] : [{ id: "product" }];
    },
    product: {
      findFirst: async ({ where }) => exists && where.companyId === "company" && where.branchId === "branch" && where.id === "product" ? product : null,
      update: async (args) => { calls.push({ update: args }); },
    },
    invexInventoryLevel: { count: async () => locationStock },
    invexProductBarcode: { updateMany: async (args) => { calls.push({ barcodes: args }); } },
  };
  return { tx, product, calls };
}
test("la versión cambia con cualquier edición y conserva la precisión decimal", () => {
  const { product } = fixture();
  const version = productCatalogVersion(product);
  assert.match(version, /^[0-9a-f]{64}$/);
  assert.notEqual(productCatalogVersion({ ...product, name: "Azúcar" }), version);
  assert.notEqual(productCatalogVersion({ ...product, isActive: false }), version);
});
test("el archivado bloquea la fila y conserva los registros históricos", async () => {
  const { tx, product, calls } = fixture();
  await archiveCatalogProductInTransaction(tx, context, { id: product.id, version: productCatalogVersion(product) });
  assert.match(calls[0].sql, /FOR UPDATE/);
  assert.deepEqual(calls[0].values, ["company", "branch", "product"]);
  assert.deepEqual(calls.find((c) => c.update).update.data, { isActive: false });
  assert.deepEqual(calls.find((c) => c.barcodes).barcodes.data, { isActive: false });
  assert.ok(calls.some((c) => c.sql?.includes("InvexPurchaseOrderItem")));
});
test("el archivado rechaza existencias, ubicaciones, pendientes y otra sucursal", async () => {
  for (const options of [{ stock: true }, { locationStock: 1 }, { pending: true }, { exists: false }]) {
    const { tx, product, calls } = fixture(options);
    await assert.rejects(archiveCatalogProductInTransaction(tx, context, { id: product.id, version: productCatalogVersion(product) }));
    assert.equal(calls.some((c) => c.update || c.barcodes), false);
  }
});
test("la edición y el archivado rechazan versiones obsoletas", async () => {
  const { tx, product, calls } = fixture();
  await assert.rejects(updateCatalogProductInTransaction(tx, context, {
    id: product.id, version: "stale", name: "Azúcar", sku: null, category: null, lowStockThreshold: "2",
  }), /Otro usuario/);
  await assert.rejects(archiveCatalogProductInTransaction(tx, context, { id: product.id, version: "stale" }), /Otro usuario/);
  assert.equal(calls.some((c) => c.update), false);
});
test("un producto archivado no se puede editar y archivar de nuevo es seguro", async () => {
  const { tx, product, calls } = fixture({ active: false });
  await assert.rejects(updateCatalogProductInTransaction(tx, context, {
    id: product.id, version: productCatalogVersion(product), name: "Azúcar", sku: null, category: null, lowStockThreshold: "2",
  }), /archivado/);
  await archiveCatalogProductInTransaction(tx, context, { id: product.id, version: productCatalogVersion(product) });
  assert.equal(calls.some((c) => c.update || c.barcodes), false);
});
