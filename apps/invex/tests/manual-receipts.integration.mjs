import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";

// Run only against a disposable, already migrated local database as its owner.
const url = new URL(process.env.INVEX_TEST_DATABASE_URL ?? "postgresql://invalid/invalid");
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !/^\/invex_manual_test(?:_[a-z0-9_]+)?$/.test(url.pathname)) {
  throw new Error("INVEX_TEST_DATABASE_URL must identify a local invex_manual_test database.");
}

test("manual receipts enforce tenant scope, positive quantities and linked references", async () => {
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query(`
      INSERT INTO "Company" ("id","name","updatedAt") VALUES ('manual-a','A',now()),('manual-b','B',now());
      INSERT INTO "Branch" ("id","companyId","name") VALUES ('branch-a','manual-a','A'),('branch-b','manual-b','B');
      INSERT INTO "Product" ("id","companyId","branchId","name") VALUES ('product-a','manual-a','branch-a','A'),('product-b','manual-b','branch-b','B');
      INSERT INTO "InvexWarehouse" ("id","companyId","branchId","name","code") VALUES ('warehouse-a','manual-a','branch-a','A','A'),('warehouse-b','manual-b','branch-b','B','B');
      INSERT INTO "InvexLocation" ("id","companyId","branchId","warehouseId","code") VALUES ('location-a','manual-a','branch-a','warehouse-a','A'),('location-b','manual-b','branch-b','warehouse-b','B');
      INSERT INTO "InvexProductBarcode" ("id","companyId","branchId","productId","barcode") VALUES ('barcode-a','manual-a','branch-a','product-a','111'),('barcode-b','manual-b','branch-b','product-b','222');
      INSERT INTO "InvexManualReceipt" ("id","companyId","branchId","warehouseId","reference","kind","reason","createdById")
        VALUES ('receipt-a','manual-a','branch-a','warehouse-a','MAN-A','INITIAL','Inventario inicial','actor-a'),
               ('receipt-b','manual-b','branch-b','warehouse-b','MAN-B','OTHER','Otra entrada','actor-b');
      SET LOCAL ROLE invex_runtime;
      SELECT set_config('app.company_id','manual-a',true);
    `);
    const visible = await db.query('SELECT "id" FROM "InvexManualReceipt" ORDER BY "id"');
    assert.deepEqual(visible.rows, [{ id: "receipt-a" }]);

    async function rejected(sql, code) {
      await db.query("SAVEPOINT expected_failure");
      try {
        await assert.rejects(db.query(sql), (error) => error.code === code);
      } finally {
        await db.query("ROLLBACK TO SAVEPOINT expected_failure");
        await db.query("RELEASE SAVEPOINT expected_failure");
      }
    }
    await rejected(`INSERT INTO "InvexManualReceipt" ("id","companyId","branchId","warehouseId","reference","kind","reason","createdById")
      VALUES ('bad','manual-b','branch-b','warehouse-b','MAN-X','OTHER','Otra entrada','actor-b')`, "42501");
    await rejected(`INSERT INTO "InvexManualReceipt" ("id","companyId","branchId","warehouseId","reference","kind","reason","createdById")
      VALUES ('bad','manual-a','branch-a','warehouse-a','MAN-X','OTHER','x','actor-a')`, "23514");
    const item = (quantity, barcode = "barcode-a") => `INSERT INTO "InvexManualReceiptItem"
      ("id","companyId","branchId","receiptId","warehouseId","locationId","productId","barcodeId","scannedCode","quantity")
      VALUES ('item-a','manual-a','branch-a','receipt-a','warehouse-a','location-a','product-a','${barcode}','111',${quantity})`;
    await rejected(item(0), "23514");
    await rejected(item(1, "barcode-b"), "23503");
    await db.query(item(1));
    const items = await db.query('SELECT "id" FROM "InvexManualReceiptItem"');
    assert.deepEqual(items.rows, [{ id: "item-a" }]);
  } finally {
    await db.query("ROLLBACK");
    await db.end();
  }
});
