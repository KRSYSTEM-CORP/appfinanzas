// Run against a disposable local database migrated with all Invex migrations.
// Confirmed records cannot be deleted, so fixtures are discarded with the database.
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
import pg from "pg";

const url = process.env.INVEX_TEST_DATABASE_URL;
if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
    !/^\/invex_dispatch_test(?:_[a-z0-9_]+)?$/.test(new URL(url).pathname)) {
  throw new Error("Use exclusively a local invex_dispatch_test database.");
}
const require = createRequire(import.meta.url);
const ts = require("typescript");
const base = dirname(dirname(fileURLToPath(import.meta.url)));
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 12 }) });
const sessions = new AsyncLocalStorage();
const runtime = { $transaction: (fn, options) => db.$transaction(async (tx) => {
  await tx.$executeRaw`SET LOCAL ROLE invex_runtime`;
  return fn(tx);
}, options) };
// Direct tenant-scoped queries below verify database isolation independently.
const tenant = (companyId, fn) => runtime.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
  return fn(tx);
}, { timeout: 20_000, maxWait: 10_000 });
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
const originalLoad = Module._load;
let actions, signatureTools, lotsTools;
try {
  Module._load = function (request, ...rest) {
    if (request === "next/cache") return { revalidatePath() {} };
    if (request === "@/lib/guards") return {
      requireInvexAdmin: async () => sessions.getStore(), requireInvexWarehouse: async () => sessions.getStore(),
      requireInvexCodeAdmin: async () => sessions.getStore(), requireInvexBarcodeAccess: async () => sessions.getStore(),
    };
    if (request === "server-only") return {};
    if (request === "@/lib/db") return { getPrisma: () => runtime, getSignupPrisma: () => runtime };
    if (request === "@/lib/tenant") return compile(join(base, "lib/tenant.ts"));
    if (request === "@/lib/dispatch-lots") return compile(join(base, "lib/dispatch-lots.ts"));
    if (request === "@/lib/warehouse-idempotency") return compile(join(base, "lib/warehouse-idempotency.ts"));
    if (request === "@/lib/purchase-order-version") return compile(join(base, "lib/purchase-order-version.ts"));
    if (request === "@/lib/invoice-review") return compile(join(base, "lib/invoice-review.ts"));
    if (request === "@/lib/dispatch-signature") return compile(join(base, "lib/dispatch-signature.ts"));
    if (request === "@/lib/r2") return { InvoiceFileValidationError: class extends Error {} };
    if (request === "@/lib/purchase-order-lock" || request === "@/lib/rate-limit") return {};
    return originalLoad.call(this, request, ...rest);
  };
  actions = compile(join(base, "lib/warehouse-actions.ts"));
  lotsTools = compile(join(base, "lib/dispatch-lots.ts"));
  signatureTools = compile(join(base, "lib/dispatch-signature.ts"));
} finally { Module._load = originalLoad; }
const as = (ctx, fn) => sessions.run(ctx, fn);
const ok = (result) => { assert.equal(result.ok, true, result.error); return result; };
const bad = (result) => { assert.equal(result.ok, false); return result; };
const signature = [[[100, 100], [200, 400], [300, 200]]];

test("signature input has bounded integer points and requires movement", () => {
  assert.deepEqual(signatureTools.validateDispatchSignature(signature), signature);
  for (const value of [null, [], [[[]]], [[[1, 1], [1, 1]]], [[[0, 0], [1001, 5]]], [[[0, 0], [1.5, 5]]],
    Array.from({ length: 33 }, () => [[0, 0], [5, 5]]), [Array.from({ length: 1601 }, (_, i) => [i % 1000, 0])]]) {
    assert.equal(signatureTools.validateDispatchSignature(value), null);
  }
});

test("migration numbers legacy records without inventing recipients or signatures", async () => {
  const client = new pg.Client({ connectionString: url });
  const schema = "dispatch_legacy_" + randomUUID().replaceAll("-", "");
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}", public;
      CREATE TYPE "InvexDocumentStatus" AS ENUM ('DRAFT','CONFIRMED','CANCELLED');
      CREATE TABLE "InvexDispatch" (id text PRIMARY KEY, "companyId" text NOT NULL, "branchId" text NOT NULL,
        status "InvexDocumentStatus" NOT NULL DEFAULT 'DRAFT', "createdAt" timestamp NOT NULL, "confirmedAt" timestamp, "confirmedById" text);
      CREATE TABLE "InvexDispatchItem" (id text PRIMARY KEY, "companyId" text, "branchId" text, "dispatchId" text, "productId" text, quantity numeric);
      CREATE TABLE "StockMovement" (id text PRIMARY KEY, "companyId" text, "branchId" text, "sourceType" text, "sourceId" text, "productId" text, "quantityChange" numeric, "productName" text, "actorName" text, "createdAt" timestamp);
      CREATE TABLE "Product" (id text PRIMARY KEY, "companyId" text, "branchId" text, name text, unit text);
      CREATE TABLE "User" (id text PRIMARY KEY, "companyId" text, "firstName" text, "lastName" text, email text);
      INSERT INTO "InvexDispatch" (id,"companyId","branchId",status,"createdAt") VALUES
        ('later','a','one','CONFIRMED','2026-02-01'), ('first','a','two','CONFIRMED','2026-01-01'), ('other','b','three','DRAFT','2026-01-01');
      INSERT INTO "Product" VALUES ('p','a','two','Catálogo actual','caja'), ('fallback','a','two','Catálogo respaldo','unidad');
      INSERT INTO "User" VALUES ('u','a','Usuario','Actual','user@example.test');
      UPDATE "InvexDispatch" SET "confirmedById" = 'u' WHERE id IN ('first', 'later');
      INSERT INTO "InvexDispatchItem" VALUES ('i','a','two','first','p',2), ('j','a','two','first','fallback',1);
      INSERT INTO "StockMovement" VALUES
        ('m','a','two','invex_dispatch','first','p',-2,'Nombre histórico','Operador histórico','2026-01-01'),
        ('foreign','b','two','invex_dispatch','first','fallback',-1,'No usar','No usar','2025-01-01');`);
    const migration = readFileSync(join(base, "prisma/migrations/20261224140000_invex_signed_dispatches/migration.sql"), "utf8");
    await client.query(migration);
    const result = await client.query('SELECT id,"sequenceNumber","recipientName","confirmedByName","signatureData" FROM "InvexDispatch" ORDER BY id');
    assert.deepEqual(result.rows, [
      { id: "first", sequenceNumber: 1, recipientName: null, confirmedByName: "Operador histórico", signatureData: null },
      { id: "later", sequenceNumber: 2, recipientName: null, confirmedByName: "Usuario Actual", signatureData: null },
      { id: "other", sequenceNumber: 1, recipientName: null, confirmedByName: null, signatureData: null },
    ]);
    const items = await client.query('SELECT id,"productName","productUnit" FROM "InvexDispatchItem" ORDER BY id');
    assert.deepEqual(items.rows, [
      { id: "i", productName: "Nombre histórico", productUnit: "caja" },
      { id: "j", productName: "Catálogo respaldo", productUnit: "unidad" },
    ]);
  } finally {
    await client.query("ROLLBACK");
    await client.query("SET search_path TO public");
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});

  async function fixture(name) {
    const company = await db.company.create({ data: { name: name + randomUUID(), approvalStatus: "APPROVED" } });
    const branch = await db.branch.create({ data: { companyId: company.id, name: "Principal" } });
    const user = await db.user.create({ data: { companyId: company.id, branchId: branch.id, email: randomUUID() + "@example.test", firstName: "Operador", lastName: "Original" } });
    const scope = { companyId: company.id, branchId: branch.id };
    const warehouse = await db.invexWarehouse.create({ data: { ...scope, name: "Principal", code: "MAIN", isDefault: true } });
    const location = await db.invexLocation.create({ data: { ...scope, warehouseId: warehouse.id, code: "GENERAL", isDefault: true } });
    const product = await db.product.create({ data: { ...scope, name: "Producto original", unit: "unid.", stock: 12 } });
    const barcode = randomUUID();
    await db.invexProductBarcode.create({ data: { ...scope, productId: product.id, barcode } });
    await db.invexInventoryLevel.create({ data: { ...scope, productId: product.id, warehouseId: warehouse.id, locationId: location.id, quantity: 12 } });
    return { scope, location, ctx: { ...scope, userId: user.id, tokenVersion: 0 }, warehouse, product, barcode };
  }

test("signed dispatch actions serialize confirmation, preserve snapshots and reject tampering", async () => {
  const a = await fixture("A"), b = await fixture("B");
  const create = (ctx, warehouseId, operationId = randomUUID()) => as(ctx, () => actions.createDispatch({ operationId, warehouseId }));
  const intent = randomUUID();
  const simultaneous = await Promise.all([create(a.ctx, a.warehouse.id, intent), create(a.ctx, a.warehouse.id, intent)]);
  assert.equal(ok(simultaneous[0]).id, ok(simultaneous[1]).id);
  const dispatchId = simultaneous[0].id;
  const other = ok(await create(a.ctx, a.warehouse.id)).id;
  const foreign = ok(await create(b.ctx, b.warehouse.id)).id;
  const numbers = await db.invexDispatch.findMany({ where: { id: { in: [dispatchId, other, foreign] } }, select: { id: true, sequenceNumber: true } });
  const byId = new Map(numbers.map((n) => [n.id, n.sequenceNumber]));
  assert.equal(byId.get(dispatchId), 1); assert.equal(byId.get(other), 2); assert.equal(byId.get(foreign), 1);
  const scanId = randomUUID();
  const scan = () => as(a.ctx, () => actions.addDispatchScan({ operationId: scanId, dispatchId, code: a.barcode, packageCount: "3" }));
  (await Promise.all([scan(), scan()])).forEach(ok);
  assert.equal(await db.invexDispatchItem.count({ where: { dispatchId } }), 1);
  const version = await draftVersion(dispatchId);
  const confirm = (ctx = a.ctx, input = { recipientName: "María Pérez", signature }) => as(ctx, () => actions.confirmDispatch(dispatchId, { ...input, version }));
  bad(await confirm(b.ctx));
  bad(await confirm(a.ctx, { recipientName: "María Pérez", signature: [] }));
  (await Promise.all([confirm(), confirm()])).forEach(ok);
  bad(await confirm(a.ctx, { recipientName: "Otra persona", signature }));
  const stored = await db.invexDispatch.findUniqueOrThrow({ where: { id: dispatchId } });
  assert.equal(stored.status, "CONFIRMED"); assert.equal(stored.recipientName, "María Pérez");
  assert.equal(stored.confirmedByName, "Operador Original"); assert.deepEqual(stored.signatureData, signature);
  assert.equal(Number((await db.product.findUniqueOrThrow({ where: { id: a.product.id } })).stock), 9);
  assert.equal(await db.stockMovement.count({ where: { sourceType: "invex_dispatch", sourceId: dispatchId } }), 1);
  const item = await db.invexDispatchItem.findFirstOrThrow({ where: { dispatchId } });
  const movement = await db.stockMovement.findFirstOrThrow({ where: { sourceType: "invex_dispatch", sourceId: dispatchId } });
  await db.product.update({ where: { id: a.product.id }, data: { name: "Producto editado", unit: "caja" } });
  await db.user.update({ where: { id: a.ctx.userId }, data: { firstName: "Operador editado" } });
  assert.equal((await db.invexDispatchItem.findUniqueOrThrow({ where: { id: item.id } })).productName, "Producto original");
  assert.equal((await db.invexDispatchItem.findUniqueOrThrow({ where: { id: item.id } })).productUnit, "unid.");
  assert.equal((await db.invexDispatch.findUniqueOrThrow({ where: { id: dispatchId } })).confirmedByName, "Operador Original");
  for (const operation of [
    () => db.invexDispatch.update({ where: { id: dispatchId }, data: { recipientName: "Alterado" } }),
    () => db.invexDispatch.delete({ where: { id: dispatchId } }),
    () => db.invexDispatchItem.update({ where: { id: item.id }, data: { quantity: 8 } }),
    () => db.invexDispatchItem.delete({ where: { id: item.id } }),
    () => db.invexDispatchItem.create({ data: { companyId: a.ctx.companyId, branchId: a.ctx.branchId, dispatchId, productId: a.product.id,
      warehouseId: a.warehouse.id, locationId: item.locationId, barcodeId: item.barcodeId, scannedCode: a.barcode, quantity: 1 } }),
    () => db.stockMovement.update({ where: { id: movement.id }, data: { actorName: "Alterado" } }),
    () => db.stockMovement.delete({ where: { id: movement.id } }),
    () => db.stockMovement.create({ data: { companyId: a.ctx.companyId, branchId: a.ctx.branchId, productId: a.product.id,
      productName: "Producto", actorName: "Operador", reason: "INTERNAL_USE", sourceType: "invex_dispatch", sourceId: dispatchId,
      quantityChange: -1, stockBefore: 9, stockAfter: 8 } }),
  ]) await assert.rejects(operation());
  await tenant(a.ctx.companyId, async (tx) => {
    assert.equal(await tx.invexDispatch.count({ where: { id: foreign } }), 0);
    assert.equal(await tx.invexDispatchCounter.count({ where: { companyId: b.ctx.companyId } }), 0);
  });
  await assert.rejects(tenant(a.ctx.companyId, (tx) => tx.invexDispatch.create({ data: {
    companyId: b.ctx.companyId, branchId: b.ctx.branchId, warehouseId: b.warehouse.id, reference: randomUUID(),
  } })));
});
async function draftVersion(dispatchId) {
  const draft = await db.invexDispatch.findUniqueOrThrow({where:{id:dispatchId}});
  const items = await db.invexDispatchItem.findMany({where:{dispatchId}});
  const lots = await db.invexDispatchLot.findMany({where:{dispatchId}});
  return lotsTools.dispatchVersion(draft, items, lots);
}
async function prep() {
  const f = await fixture("Lotes");
  function call(name,...args) { return as(f.ctx, () => actions[name](...args)); }
  async function draft() {
    return ok(await call("createDispatch", {operationId:randomUUID(),warehouseId:f.warehouse.id})).id;
  }
  async function scan(dispatchId,n,operationId=randomUUID()) {
    return call("addDispatchScan",{operationId,dispatchId,code:f.barcode,packageCount:String(n)});
  }
  async function reservation(id,action) {
    return call("changeDispatchReservation",id,await draftVersion(id),action);
  }
  async function confirm(id,old) {
    return call("confirmDispatch",id,{recipientName:"Prueba de lotes",signature,version:old??await draftVersion(id)});
  }
  async function levels(id) {
    return ok(await call("getDispatchBalances",id,f.product.id)).levels;
  }
  return {...f,call,draft,scan,reservation,confirm,levels};
}

test("60 minutos, último día válido de Caracas, FEFO, reparto por línea y firma inmutable", async () => {
  const f=await prep();
  const productId=f.product.id;
  const id=await f.draft();
  const [{today}]=await db.$queryRaw`SELECT (clock_timestamp() AT TIME ZONE 'America/Caracas')::date AS today`;
  const locationId=f.location.id, warehouseId=f.warehouse.id;
  await db.invexInventoryLevel.updateMany({where:{productId},data:{quantity:6}});
  for(const [day,qty,batch] of [[-1,2,"ANTERIOR"],[0,1.5,"HOY"],[1,2.5,"MAÑANA"]]) {
    await db.invexInventoryLevel.create({data:{...f.scope,productId,warehouseId,locationId,quantity:qty,
      expirationDate:new Date(today.getTime()+day*86400000),batchNumber:batch,lotKey:batch}});
  }
  const before=await f.levels(id);
  assert.deepEqual(before.map(l=>[l.batchNumber,l.blocked,l.available]),[
    ["ANTERIOR",2,0],["HOY",0,1.5],["MAÑANA",0,2.5],[null,0,6]]);
  bad(await f.scan(id,10.001));
  assert.equal(await db.invexDispatchItem.count({where:{dispatchId:id}}),0);
  const first=randomUUID();
  ok(await f.scan(id,3,first));
  const stamp=await draftVersion(id);
  const ttl=(await db.invexDispatch.findUniqueOrThrow({where: {id}})).reservedUntil.getTime()-Date.now();
  assert.ok(ttl>3550000 && ttl<=3601000);
  ok(await f.scan(id,2));
  bad(await f.confirm(id,stamp));
  const reserved=await f.levels(id);
  assert.deepEqual(reserved.map(l=>[l.reserved,l.available]),[[0,0],[1.5,0],[2.5,0],[1,5]]);
  assert.equal(Number((await db.product.findUniqueOrThrow({where:{id:productId}})).stock),12);
  const foreign=await fixture("Ajena");
  assert.equal(await tenant(foreign.ctx.companyId,tx=>tx.invexDispatchLot.count({where:{dispatchId:id}})),0);
  const lot=await db.invexDispatchLot.findFirstOrThrow({where:{dispatchItemId:first,batchNumber:"HOY"}});
  assert.equal(Number(lot.quantity),1.5);
  ok(await f.confirm(id));
  assert.equal(await db.invexDispatchLot.count({where:{dispatchId:id}}),4);
  await assert.rejects(db.invexDispatchLot.deleteMany({where:{dispatchId:id}}));
  bad(await f.reservation(id,"release"));
  assert.equal(Number((await db.product.findUniqueOrThrow({where:{id:productId}})).stock),7);
  assert.deepEqual((await f.levels(await f.draft())).map(l=>[l.batchNumber,l.physical,l.reserved]),[["ANTERIOR",2,0],[null,5,0]]);
});

test("dos borradores simultáneos, liberación, renovación, caducidad y retirada de línea", async () => {
  const f=await prep(), docs=await Promise.all([f.draft(),f.draft()]);
  const results=await Promise.all(docs.map(id=>f.scan(id,8)));
  assert.equal(results.filter(r=>r.ok).length,1);
  const winner=docs[results.findIndex(r=>r.ok)], other=docs.find(id=>id!==winner);
  assert.equal((await f.levels(other))[0].available,4);
  ok(await f.reservation(winner,"release"));
  assert.equal((await f.levels(other))[0].available,12);
  bad(await f.confirm(winner));
  ok(await f.scan(other,8));
  bad(await f.reservation(winner,"reserve"));
  await db.invexDispatch.update({where:{id:other},data:{reservedUntil:new Date(Date.now()-5000)}});
  bad(await f.confirm(other));
  ok(await f.reservation(winner,"reserve"));
  bad(await f.reservation(other,"reserve"));
  const item=await db.invexDispatchItem.findFirstOrThrow({where:{dispatchId:winner}});
  ok(await f.call("removeDispatchItem",winner,item.id));
  assert.equal(await db.invexDispatchLot.count({where:{dispatchId:winner}}),0);
  ok(await f.reservation(other,"reserve"));
  ok(await f.confirm(other));
  const next=await f.draft();
  assert.equal((await f.levels(next))[0].available,4);
  assert.equal(await db.stockMovement.count({where:{productId:f.product.id}}),1);
});

test("cambio del lote antes de firmar revierte el movimiento, sin sustituciones ocultas", async () => {
  const f=await prep(), id=await f.draft();
  ok(await f.scan(id,3));
  const where={productId:f.product.id};
  await db.invexInventoryLevel.updateMany({where,data:{expirationDate:new Date("2001-01-01")}});
  bad(await f.confirm(id));
  bad(await f.reservation(id,"reserve"));
  assert.equal(await db.invexDispatchLot.count({where:{dispatchId:id}}),1);
  assert.equal(await db.stockMovement.count({where}),0);
  assert.equal(Number((await db.invexInventoryLevel.findFirstOrThrow({where})).quantity),12);
  assert.equal((await f.levels(id))[0].blocked,12);
  assert.equal((await f.levels(id))[0].reserved,0);
});

test("la firma rechaza otra distribución con los mismos identificadores y plazo", async () => {
  const f = await prep(), id = await f.draft();
  ok(await f.scan(id, 3));
  const previous = await draftVersion(id);
  const where = {productId: f.product.id};
  const original = await db.invexInventoryLevel.findFirstOrThrow({where});
  await db.invexInventoryLevel.update({where: {id: original.id}, data: {quantity: 9}});
  const replacement = await db.invexInventoryLevel.create({data: {
    ...f.scope, ...where, locationId: f.location.id, warehouseId: f.warehouse.id, batchNumber: "Otro", lotKey: "Otro", quantity: 3,
  }});
  const lot = await db.invexDispatchLot.findFirstOrThrow({where: {dispatchId: id}});
  await db.invexDispatchLot.deleteMany({where: {dispatchId: id}});
  await db.invexDispatchLot.create({data: {...lot, levelId: replacement.id, batchNumber: replacement.batchNumber}});
  bad(await f.confirm(id, previous));
  assert.equal(await db.stockMovement.count({where}), 0);
  ok(await f.confirm(id));
});

test("200 líneas de un producto con varios lotes y rechazo de la línea 201", async () => {
  const f = await prep(), dispatchId = await f.draft();
  const productId = f.product.id;
  const barcode = await db.invexProductBarcode.findFirstOrThrow({where: {productId}});
  const source = {...f.scope, productId, locationId: f.location.id, warehouseId: f.warehouse.id};
  await db.invexInventoryLevel.updateMany({where: {productId}, data: {quantity: 6.025}});
  await db.invexInventoryLevel.create({data: {...source, batchNumber: "Primero", lotKey: "Primero", quantity: 5.975, expirationDate: new Date("2099-01-01")}});
  await db.invexDispatchItem.createMany({data: Array.from({length: 200}, () => ({
    ...source, dispatchId, barcodeId: barcode.id, scannedCode: f.barcode, quantity: 0.05,
  }))});
  ok(await f.reservation(dispatchId, "reserve"));
  assert.equal(await db.invexDispatchLot.count({where: {dispatchId}}), 201);
  bad(await f.scan(dispatchId, 1));
  ok(await f.confirm(dispatchId));
  assert.equal(Number((await db.product.findUniqueOrThrow({where: {id: productId}})).stock), 2);
});

test.after(async () => { await db.$disconnect(); });
