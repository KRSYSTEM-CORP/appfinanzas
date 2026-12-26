// Run against a disposable local database migrated with the Invex migrations.
// CATALOG_TEST_DATABASE_URL must name an invex_catalog_test database on localhost.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { archiveCatalogProductInTransaction, productCatalogVersion, updateCatalogProductInTransaction } from "../lib/product-catalog-store.ts";
import { catalogProductFilter } from "../lib/product-catalog-query.ts";

const url = process.env.CATALOG_TEST_DATABASE_URL;
if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname) || !/^\/invex_catalog_test(?:_[a-z0-9_]+)?$/.test(new URL(url).pathname)) {
  throw new Error("Use exclusivamente la base local invex_catalog_test.");
}
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
test("PostgreSQL: aislamiento, edición concurrente, stock y archivado histórico", async () => {
  const suffix = randomUUID();
  const company = await db.company.create({ data: { name: "Catálogo " + suffix } });
  const branch = await db.branch.create({ data: { companyId: company.id, name: "Principal" } });
  const user = await db.user.create({ data: { companyId: company.id, branchId: branch.id, email: suffix + "@example.test" } });
  const product = await db.product.create({ data: { companyId: company.id, branchId: branch.id, name: "Arroz" } });
  const barcode = await db.invexProductBarcode.create({ data: { companyId: company.id, branchId: branch.id, productId: product.id, barcode: suffix, source: "INTERNAL" } });
  const context = { companyId: company.id, branchId: branch.id, userId: user.id };
  const transaction = (fn, companyId = company.id) => db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE invex_runtime`;
    await tx.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
    return fn(tx);
  }, { timeout: 20000 });
  const version = productCatalogVersion(product);
  const edit = (name) => transaction((tx) => updateCatalogProductInTransaction(tx, context, {
    id: product.id, version, name, sku: null, category: null, lowStockThreshold: "2",
  }));
  const results = await Promise.allSettled([edit("Arroz blanco"), edit("Arroz integral")]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  const current = await db.product.findUniqueOrThrow({ where: { id: product.id } });
  assert.ok(["Arroz blanco", "Arroz integral"].includes(current.name));
  assert.equal((await db.invexProductBarcode.findUniqueOrThrow({ where: { id: barcode.id } })).barcode, suffix);
  const otherCompany = await db.company.create({ data: { name: "Otra empresa " + suffix } });
  const otherBranch = await db.branch.create({ data: { companyId: otherCompany.id, name: "Principal" } });
  const otherProduct = await db.product.create({ data: { companyId: otherCompany.id, branchId: otherBranch.id, name: "Producto ajeno" } });
  await assert.rejects(transaction((tx) => updateCatalogProductInTransaction(tx, context, {
    id: otherProduct.id, version: productCatalogVersion(otherProduct), name: "Cambio indebido",
    sku: null, category: null, lowStockThreshold: "0",
  })));
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: otherProduct.id } })).name, "Producto ajeno");
  assert.deepEqual(await transaction(
    (tx) => tx.product.findMany({ where: { id: otherProduct.id }, select: { id: true } }),
  ), []);
  const search = (q, state = "todos") => transaction((tx) => tx.$queryRaw(Prisma.sql`
    SELECT p."id" FROM "Product" p WHERE ${catalogProductFilter({
      companyId: company.id, branchId: branch.id, state, q,
    })}
  `));
  assert.deepEqual(await search(suffix), [{ id: product.id }]); // barcode
  assert.deepEqual(await search(current.name.toUpperCase()), [{ id: product.id }]);
  assert.deepEqual(await search("Producto ajeno"), []);
  assert.deepEqual(await search("%' OR true --"), []);
  const archive = (ctx = context, companyId = company.id) => transaction(
    (tx) => archiveCatalogProductInTransaction(tx, ctx, { id: product.id, version: productCatalogVersion(current) }), companyId,
  );
  await assert.rejects(archive({ ...context, branchId: "otra" }));
  await assert.rejects(archive(context, "otra-empresa"));
  await db.product.update({ where: { id: product.id }, data: { stock: 1 } });
  await assert.rejects(archive(), /existencias/);
  await db.product.update({ where: { id: product.id }, data: { stock: 0 } });
  const order = await db.invexPurchaseOrder.create({ data: { companyId: company.id, branchId: branch.id, orderNumber: suffix, supplierName: "Proveedor", orderDate: new Date() } });
  await db.invexPurchaseOrderItem.create({ data: { companyId: company.id, branchId: branch.id, purchaseOrderId: order.id, productId: product.id, productName: current.name, quantityOrdered: 3 } });
  await assert.rejects(archive(), /pendiente/);
  const warehouse = await db.invexWarehouse.create({ data: { companyId: company.id, branchId: branch.id, name: "Almacén", code: "A" } });
  const location = await db.invexLocation.create({ data: { companyId: company.id, branchId: branch.id, warehouseId: warehouse.id, code: "L" } });
  await db.invexPurchaseOrder.update({ where: { id: order.id }, data: { cancelledAt: new Date(), cancelledById: user.id } });
  const manual = await db.invexManualReceipt.create({ data: {
    companyId: company.id, branchId: branch.id, warehouseId: warehouse.id, reference: suffix,
    kind: "OTHER", reason: "Ingreso de prueba", createdById: user.id,
  } });
  await db.invexManualReceiptItem.create({ data: {
    companyId: company.id, branchId: branch.id, receiptId: manual.id, warehouseId: warehouse.id,
    locationId: location.id, productId: product.id, barcodeId: barcode.id, scannedCode: suffix, quantity: 1,
  } });
  await assert.rejects(archive(), /pendiente/);
  await db.invexManualReceipt.update({ where: { id: manual.id }, data: { status: "CANCELLED" } });
  await db.invexInventoryLevel.create({ data: { companyId: company.id, branchId: branch.id, productId: product.id, warehouseId: warehouse.id, locationId: location.id, quantity: 1 } });
  await assert.rejects(archive(), /ubicación/);
  await db.invexInventoryLevel.updateMany({ where: { productId: product.id }, data: { quantity: 0 } });
  await archive();
  await archive();
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: product.id } })).isActive, false);
  assert.deepEqual(await search(suffix, "eliminados"), [{ id: product.id }]);
  assert.deepEqual(await search(suffix, "activos"), []);
  assert.deepEqual(await search(suffix, "todos"), [{ id: product.id }]);
  const codes = await db.invexProductBarcode.findMany({ where: { productId: product.id } });
  assert.equal(codes.length, 1);
  assert.equal(codes[0].isActive, false);
});
test.after(async () => { await db.$disconnect(); });
