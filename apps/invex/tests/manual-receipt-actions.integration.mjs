// Exercises the real server actions with simulated authenticated sessions and
// real PostgreSQL transactions/RLS. Use a disposable, fully migrated local DB.
import assert from "node:assert/strict";
import test from "node:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createRequire, Module } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const url = process.env.INVEX_TEST_DATABASE_URL;
if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
    !/^\/invex_manual_actions_test(?:_[a-z0-9_]+)?$/.test(new URL(url).pathname)) {
  throw new Error("Use exclusively a local invex_manual_actions_test database.");
}
const require = createRequire(import.meta.url);
const ts = require("typescript");
const base = dirname(dirname(fileURLToPath(import.meta.url)));
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 12 }) });
const sessions = new AsyncLocalStorage();
const session = () => {
  const value = sessions.getStore();
  if (!value) throw new Error("Missing test session");
  return value;
};
let failMovementSourceId = null;
let movementCalls = 0;
const runtime = { $transaction: (fn, options) => db.$transaction(async (tx) => {
  await tx.$executeRaw`SET LOCAL ROLE invex_runtime`;
  if (!failMovementSourceId) return fn(tx);
  // Inject a failure after the first movement has been written, so the test
  // can verify PostgreSQL rolls back the entire stock transaction.
  const movement = new Proxy(tx.stockMovement, {
    get(target, prop) {
      if (prop === "create") return async (args) => {
        if (args.data.sourceId === failMovementSourceId && ++movementCalls === 2) {
          throw new Error("Injected movement failure");
        }
        return target.create(args);
      };
      return Reflect.get(target, prop);
    },
  });
  const faultClient = new Proxy(tx, {
    get(target, prop) {
      if (prop === "stockMovement") return movement;
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return fn(faultClient);
}, options) };

function compile(path) {
  const source = readFileSync(path, "utf8");
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const mod = new Module(path);
  mod.filename = path;
  mod.paths = Module._nodeModulePaths(dirname(path));
  mod._compile(js, path);
  return mod.exports;
}
// Stub framework boundaries only. The warehouse action and idempotency code
// execute unchanged, with Prisma and the runtime DB role.
const originalLoad = Module._load;
let actions, suggestionsAction;
try {
  Module._load = function (request, ...rest) {
    if (request === "next/cache") return { revalidatePath() {} };
    if (request === "@/lib/guards") return {
      requireInvexAdmin: async () => session(), requireInvexWarehouse: async () => session(),
      requireInvexCodeAdmin: async () => session(), requireInvexBarcodeAccess: async () => session(),
    };
    if (request === "server-only") return {};
    if (request === "@/lib/db") return { getPrisma: () => runtime, getSignupPrisma: () => runtime };
    if (request === "@/lib/tenant") return compile(join(base, "lib/tenant.ts"));
    if (request === "@/lib/dispatch-signature") return compile(join(base, "lib/dispatch-signature.ts"));
    if (request === "@/lib/dispatch-lots") return compile(join(base, "lib/dispatch-lots.ts"));
    if (request === "@/lib/warehouse-idempotency") return compile(join(base, "lib/warehouse-idempotency.ts"));
    if (request === "@/lib/purchase-order-version") return compile(join(base, "lib/purchase-order-version.ts"));
    if (request === "@/lib/invoice-review") return compile(join(base, "lib/invoice-review.ts"));
    if (request === "@/lib/invoice-product-match") return compile(join(base, "lib/invoice-product-match.ts"));
    if (request === "@/lib/r2") return { InvoiceFileValidationError: class extends Error {},
      finalInvoiceObjectKey: input => input.objectKey,
      finalizeInvoiceObject: async input => ({ objectKey: input.objectKey }) };
    if (request === "@/lib/purchase-order-lock") return compile(join(base, "lib/purchase-order-lock.ts"));
    if (request === "@/lib/rate-limit") return { consumeRateLimit: async () => true };
    return originalLoad.call(this, request, ...rest);
  };
  actions = compile(join(base, "lib/warehouse-actions.ts"));
  suggestionsAction = compile(join(base, "lib/invoice-product-suggestions.ts")).suggestInvoiceProducts;
} finally { Module._load = originalLoad; }

const as = (ctx, fn) => sessions.run(ctx, fn);
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; };
const bad = (r) => { assert.equal(r.ok, false); return r; };
const id = () => randomUUID();

test("real manual receipt actions serialize retries and initial stock, enforce tenant scope and roll back", async () => {
  const companies = [];
  try {
    async function fixture(name) {
      const company = await db.company.create({ data: { name: name + id(), approvalStatus: "APPROVED" } });
      companies.push(company.id);
      const branch = await db.branch.create({ data: { companyId: company.id, name: "Principal" } });
      const user = await db.user.create({ data: { companyId: company.id, branchId: branch.id, email: id() + "@example.test" } });
      const warehouse = await db.invexWarehouse.create({ data: { companyId: company.id, branchId: branch.id, name: "Principal", code: "MAIN", isDefault: true } });
      await db.invexLocation.create({ data: { companyId: company.id, branchId: branch.id, warehouseId: warehouse.id, code: "GENERAL", isDefault: true } });
      const ctx = { companyId: company.id, branchId: branch.id, userId: user.id, tokenVersion: 0 };
      async function product(name, factor = 1) {
        const p = await db.product.create({ data: { companyId: company.id, branchId: branch.id, name } });
        const barcode = id();
        await db.invexProductBarcode.create({ data: { companyId: company.id, branchId: branch.id, productId: p.id, barcode, unitFactor: factor } });
        return { id: p.id, barcode };
      }
      return { ctx, warehouse, product };
    }
    const a = await fixture("A"), b = await fixture("B");
    const p1 = await a.product("Caja", 6), p2 = await a.product("Segundo"), p3 = await a.product("Histórico"), p4 = await a.product("Descuadrado");
    const foreign = await b.product("Ajeno");
    const suggestions = await as(a.ctx, () => suggestionsAction(["Caja", "Ajeno"]));
    assert.equal(suggestions.ok, true);
    assert.equal(suggestions.suggestions[0].automaticId, p1.id);
    assert.equal(suggestions.suggestions[1].products.some(p => p.id === foreign.id), false);
    // Invoice fields and lines are saved together, and stale or received orders cannot be rewritten.
    const { purchaseOrderVersion } = await import("../lib/purchase-order-version.ts");
    const orderForm = (extra = {}) => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ operationId: id(), supplierName: "Proveedor C.A.",
        supplierTaxId: "J-12345678-9", supplierTaxAddress: "Avenida Bolívar 12", orderDate: "2026-12-12",
        invoiceDate: "2026-12-11", invoiceReference: "000123", controlNumber: "00-123", invoiceProvided: "1",
        productId: p1.id, quantity: "2", invoiceDescription: "Caja de tornillos", ...extra })) form.set(key, value);
      return form;
    };
    const order = ok(await as(a.ctx, () => actions.createPurchaseOrder(orderForm()))).id;
    const orderSnapshot = async () => {
      const row = await db.invexPurchaseOrder.findUniqueOrThrow({ where: { id: order } });
      const items = await db.invexPurchaseOrderItem.findMany({ where: { purchaseOrderId: order } });
      return { row, items, version: purchaseOrderVersion(row, items) };
    };
    const initial = await orderSnapshot();
    assert.equal(initial.row.supplierTaxId, "J-12345678-9");
    assert.equal(initial.row.supplierTaxAddress, "Avenida Bolívar 12");
    assert.equal(initial.items[0].invoiceDescription, "Caja de tornillos");
    const edit = () => orderForm({ existingOrderId: order, orderVersion: initial.version, quantity: "3" });
    bad(await as(b.ctx, () => actions.createPurchaseOrder(edit())));
    ok(await as(a.ctx, () => actions.createPurchaseOrder(edit())));
    bad(await as(a.ctx, () => actions.createPurchaseOrder(edit())));
    const updated = await orderSnapshot();
    assert.equal(Number(updated.items[0].quantityOrdered), 3);
    const draftReceipt = ok(await as(a.ctx, () => actions.createReceipt({
      purchaseOrderId: order, operationId: id(), warehouseId: a.warehouse.id,
    }))).id;
    bad(await as(a.ctx, () => actions.createPurchaseOrder(orderForm({ existingOrderId: order, orderVersion: updated.version }))));
    const invoiceFields = { supplierName: "Proveedor C.A.", supplierTaxId: "J123456789", supplierTaxAddress: "Avenida Bolívar 12",
      invoiceDate: "2026-12-11", invoiceReference: "000123", controlNumber: "00-123",
      descriptions: ["Caja de tornillos"], quantities: ["3"] };
    const attachment = { objectKey: id(), contentType: "image/jpeg", sizeBytes: 100, invoiceFields };
    const invalid = await as(a.ctx, () => actions.attachInvoiceToPurchaseOrder(order, { ...attachment, invoiceFields: { ...invoiceFields, quantities: ["0"] } }));
    assert.equal(invalid.success, false);
    const attached = await as(a.ctx, () => actions.attachInvoiceToPurchaseOrder(order, attachment));
    assert.equal(attached.success, true);
    const stored = await db.invexPurchaseOrderAttachment.findUniqueOrThrow({ where: { objectKey: attachment.objectKey } });
    assert.equal(stored.invoiceFields.supplierTaxId, "J-12345678-9");
    assert.deepEqual(stored.invoiceFields.quantities, ["3"]);
    await db.invexReceipt.delete({ where: { id: draftReceipt } });
    const create = (kind = "INITIAL", operationId = id()) => as(a.ctx, () =>
      actions.createManualReceipt({ operationId, kind, reason: "Registro de prueba", warehouseId: a.warehouse.id }));
    const scan = (receiptId, code, packageCount = "1", operationId = id(), ctx = a.ctx) => as(ctx, () =>
      actions.addManualReceiptScan({ operationId, receiptId, code, packageCount }));
    const confirm = (receiptId, ctx = a.ctx) => as(ctx, () => actions.confirmManualReceipt(receiptId));

    const createIntent = id();
    const drafts = await Promise.all([create("INITIAL", createIntent), create("INITIAL", createIntent)]);
    assert.equal(ok(drafts[0]).id, ok(drafts[1]).id);
    const receipt = drafts[0].id;
    const scanIntent = id();
    const lines = await Promise.all([scan(receipt, p1.barcode, "2", scanIntent), scan(receipt, p1.barcode, "2", scanIntent)]);
    lines.forEach(ok);
    assert.equal(await db.invexManualReceiptItem.count({ where: { receiptId: receipt } }), 1);
    bad(await scan(receipt, p1.barcode, "3", scanIntent));
    bad(await scan(receipt, foreign.barcode));
    bad(await scan(receipt, foreign.barcode, "1", id(), b.ctx));
    bad(await confirm(receipt, b.ctx));
    const branch2 = await db.branch.create({ data: { companyId: a.ctx.companyId, name: "Otra" } });
    bad(await confirm(receipt, { ...a.ctx, branchId: branch2.id }));
    assert.equal(Number((await db.product.findUniqueOrThrow({ where: { id: p1.id } })).stock), 0);
    (await Promise.all([confirm(receipt), confirm(receipt)])).forEach(ok);
    assert.equal(Number((await db.product.findUniqueOrThrow({ where: { id: p1.id } })).stock), 12);
    assert.equal(await db.stockMovement.count({ where: { sourceId: receipt } }), 1);
    assert.equal(Number((await db.invexInventoryLevel.aggregate({ where: { productId: p1.id }, _sum: { quantity: true } }))._sum.quantity), 12);

    const other = ok(await create("OTHER")).id;
    ok(await scan(other, p1.barcode));
    ok(await confirm(other));
    assert.equal(Number((await db.product.findUniqueOrThrow({ where: { id: p1.id } })).stock), 18);
    assert.equal((await db.stockMovement.findFirstOrThrow({ where: { sourceId: other } })).reason, "MANUAL_RECEIPT");

    const competing = [ok(await create()).id, ok(await create()).id];
    for (const r of competing) ok(await scan(r, p2.barcode));
    const results = await Promise.all(competing.map((r) => confirm(r)));
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(Number((await db.product.findUniqueOrThrow({ where: { id: p2.id } })).stock), 1);
    assert.equal(await db.stockMovement.count({ where: { productId: p2.id } }), 1);

    await db.stockMovement.create({ data: { companyId: a.ctx.companyId, branchId: a.ctx.branchId, productId: p3.id,
      productName: "Histórico", actorId: a.ctx.userId, actorName: "Prueba", reason: "TEST", quantityChange: 0, stockBefore: 0, stockAfter: 0 } });
    const historic = ok(await create()).id;
    ok(await scan(historic, p3.barcode));
    assert.match(bad(await confirm(historic)).error, /movimientos/);
    assert.equal((await db.invexManualReceipt.findUniqueOrThrow({ where: { id: historic } })).status, "DRAFT");

    await db.product.update({ where: { id: p4.id }, data: { stock: 1 } });
    const mismatch = ok(await create("OTHER")).id;
    ok(await scan(mismatch, p4.barcode));
    assert.match(bad(await confirm(mismatch)).error, /conciliación/);
    assert.equal((await db.invexManualReceipt.findUniqueOrThrow({ where: { id: mismatch } })).status, "DRAFT");
    assert.equal(await db.stockMovement.count({ where: { sourceId: mismatch } }), 0);
    assert.equal(await db.invexInventoryLevel.count({ where: { productId: p4.id } }), 0);

    const p5 = await a.product("Rollback A"), p6 = await a.product("Rollback B");
    const interrupted = ok(await create("OTHER")).id;
    ok(await scan(interrupted, p5.barcode));
    ok(await scan(interrupted, p6.barcode));
    failMovementSourceId = interrupted;
    movementCalls = 0;
    try { bad(await confirm(interrupted)); } finally { failMovementSourceId = null; }
    assert.equal(movementCalls, 2);
    assert.equal((await db.invexManualReceipt.findUniqueOrThrow({ where: { id: interrupted } })).status, "DRAFT");
    assert.equal(await db.stockMovement.count({ where: { sourceId: interrupted } }), 0);
    assert.equal(await db.invexInventoryLevel.count({ where: { productId: { in: [p5.id, p6.id] } } }), 0);
    const rolledBack = await db.product.findMany({ where: { id: { in: [p5.id, p6.id] } } });
    assert.ok(rolledBack.every((p) => Number(p.stock) === 0));
  } finally {
    for (const companyId of companies) {
      await db.invexPurchaseOrderAttachment.deleteMany({ where: { companyId } });
      await db.invexPurchaseOrderItem.deleteMany({ where: { companyId } });
      await db.invexPurchaseOrder.deleteMany({ where: { companyId } });
      await db.stockMovement.deleteMany({ where: { companyId } });
      await db.invexInventoryLevel.deleteMany({ where: { companyId } });
      await db.invexManualReceiptItem.deleteMany({ where: { companyId } });
      await db.invexManualReceipt.deleteMany({ where: { companyId } });
      await db.invexProductBarcode.deleteMany({ where: { companyId } });
      await db.invexLocation.deleteMany({ where: { companyId } });
      await db.invexWarehouse.deleteMany({ where: { companyId } });
      await db.product.deleteMany({ where: { companyId } });
      await db.user.deleteMany({ where: { companyId } });
      await db.branch.deleteMany({ where: { companyId } });
      await db.company.deleteMany({ where: { id: companyId } });
    }
  }
});
test.after(async () => { await db.$disconnect(); });
