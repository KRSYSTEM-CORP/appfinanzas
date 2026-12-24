import pg from "pg";

const { Client } = pg;
const migrationKey = "legacy-invex-snapshot-v1";
const invexPermissions = ["invex", "invex-purchases", "invex-codes"];
const batchSize = 400;

function requiredUrl(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for the one-time Invex import.`);
  return value;
}

function databaseIdentity(value) {
  const url = new URL(value);
  return `${url.hostname}:${url.port || "5432"}${url.pathname}`;
}

function unique(values) {
  return [...new Set(values.filter((value) => typeof value === "string" && value.length > 0))];
}

function identifiersFrom(rows, fields) {
  return rows.flatMap((row) => fields.map((field) => row[field]));
}

function quoteIdentifier(value) {
  return `"${value.replaceAll('"', '""')}"`;
}

async function insertRows(client, table, columns, rows) {
  for (let start = 0; start < rows.length; start += batchSize) {
    const chunk = rows.slice(start, start + batchSize);
    const values = [];
    const tuples = chunk.map((row) => {
      const placeholders = columns.map((column) => {
        values.push(row[column] ?? null);
        return `$${values.length}`;
      });
      return `(${placeholders.join(", ")})`;
    });
    const columnSql = columns.map(quoteIdentifier).join(", ");
    await client.query(
      `INSERT INTO public.${quoteIdentifier(table)} (${columnSql}) VALUES ${tuples.join(", ")}`,
      values,
    );
  }
}

async function readLegacySnapshot(source) {
  const roles = (await source.query(
    `SELECT "id", "companyId", "name", "permissions"
       FROM public."CompanyRole"
      WHERE "permissions" && $1::text[]`,
    [invexPermissions],
  )).rows;

  const [warehouses, locations, barcodes, levels, purchaseOrders, purchaseItems, attachments, receipts, receiptItems, dispatches, dispatchItems, scanEvents, stockMovements] = await Promise.all([
    source.query('SELECT "id", "companyId", "branchId", "name", "code", "isDefault", "isActive", "createdAt" FROM public."InvexWarehouse"'),
    source.query('SELECT "id", "companyId", "branchId", "warehouseId", "code", "description", "isDefault", "isActive", "createdAt" FROM public."InvexLocation"'),
    source.query('SELECT "id", "companyId", "branchId", "productId", "barcode", "symbology", "source", "packageLabel", "unitFactor", "isPrimary", "isActive", "createdById", "createdAt" FROM public."InvexProductBarcode"'),
    source.query('SELECT "id", "companyId", "branchId", "productId", "warehouseId", "locationId", "lotKey", "batchNumber", "expirationDate", "quantity", "createdAt", "updatedAt" FROM public."InvexInventoryLevel"'),
    source.query('SELECT "id", "companyId", "branchId", "orderNumber", "supplierName", "orderDate", "invoiceReference", "notes", "createdById", "createdAt" FROM public."InvexPurchaseOrder"'),
    source.query('SELECT "id", "companyId", "branchId", "purchaseOrderId", "productId", "productName", "sku", "quantityOrdered", "createdAt" FROM public."InvexPurchaseOrderItem"'),
    source.query('SELECT "id", "companyId", "branchId", "purchaseOrderId", "objectKey", "contentType", "sizeBytes", "uploadedById", "createdAt" FROM public."InvexPurchaseOrderAttachment"'),
    source.query('SELECT "id", "companyId", "branchId", "purchaseOrderId", "warehouseId", "reference", "status", "notes", "createdById", "confirmedById", "createdAt", "confirmedAt" FROM public."InvexReceipt"'),
    source.query('SELECT "id", "companyId", "branchId", "receiptId", "purchaseOrderId", "purchaseOrderItemId", "productId", "warehouseId", "locationId", "barcodeId", "scannedCode", "quantity", "batchNumber", "expirationDate", "createdAt" FROM public."InvexReceiptItem"'),
    source.query('SELECT "id", "companyId", "branchId", "warehouseId", "reference", "reason", "status", "createdById", "confirmedById", "createdAt", "confirmedAt" FROM public."InvexDispatch"'),
    source.query('SELECT "id", "companyId", "branchId", "dispatchId", "productId", "warehouseId", "locationId", "barcodeId", "scannedCode", "quantity", "createdAt" FROM public."InvexDispatchItem"'),
    source.query('SELECT "id", "companyId", "branchId", "barcodeId", "scannedCode", "context", "source", "result", "scannedById", "scannedAt" FROM public."InvexBarcodeScanEvent"'),
    source.query('SELECT "id", "companyId", "branchId", "productId", "productName", "actorId", "actorName", "reason", "sourceType", "sourceId", "quantityChange", "stockBefore", "stockAfter", "createdAt" FROM public."StockMovement" WHERE "sourceType" IN (\'invex_receipt\', \'invex_dispatch\')'),
  ]);

  const data = {
    roles,
    warehouses: warehouses.rows,
    locations: locations.rows,
    barcodes: barcodes.rows,
    levels: levels.rows,
    purchaseOrders: purchaseOrders.rows,
    purchaseItems: purchaseItems.rows,
    attachments: attachments.rows,
    receipts: receipts.rows,
    receiptItems: receiptItems.rows,
    dispatches: dispatches.rows,
    dispatchItems: dispatchItems.rows,
    scanEvents: scanEvents.rows,
    stockMovements: stockMovements.rows,
  };

  const companyIds = unique([
    ...roles.map((row) => row.companyId),
    ...Object.values(data).flatMap((rows) => rows.map((row) => row.companyId)),
  ]);

  if (companyIds.length === 0) return { ...data, companies: [], branches: [], users: [], products: [] };

  const [companiesResult, branchesResult] = await Promise.all([
    source.query(
      'SELECT "id", "name", "ownerPhone", "createdAt", "updatedAt" FROM public."Company" WHERE "id" = ANY($1::text[])',
      [companyIds],
    ),
    source.query(
      'SELECT "id", "companyId", "name", "isActive", "createdAt" FROM public."Branch" WHERE "companyId" = ANY($1::text[])',
      [companyIds],
    ),
  ]);
  const roleIds = roles.map((row) => row.id);
  const actorIds = unique([
    ...identifiersFrom(data.barcodes, ["createdById"]),
    ...identifiersFrom(data.purchaseOrders, ["createdById"]),
    ...identifiersFrom(data.attachments, ["uploadedById"]),
    ...identifiersFrom(data.receipts, ["createdById", "confirmedById"]),
    ...identifiersFrom(data.dispatches, ["createdById", "confirmedById"]),
    ...identifiersFrom(data.scanEvents, ["scannedById"]),
  ]);
  const usersResult = await source.query(
    `SELECT "id", "email", "companyId", "branchId", "firstName", "lastName", "phone", "role", "roleId", "createdAt", "isSuperAdmin"
       FROM public."User"
      WHERE "companyId" = ANY($1::text[])
        AND NOT "isSuperAdmin"
        AND ("role" = 'GERENTE' OR "roleId" = ANY($2::text[]) OR "id" = ANY($3::text[]))`,
    [companyIds, roleIds, actorIds],
  );
  const users = usersResult.rows.map((row) => ({ ...row, email: row.email.trim().toLowerCase() }));
  if (new Set(users.map((row) => row.email)).size !== users.length) {
    throw new Error("Legacy Invex users contain duplicate case-insensitive emails; import stopped before any target writes.");
  }
  const productIds = unique([
    ...identifiersFrom(data.barcodes, ["productId"]),
    ...identifiersFrom(data.levels, ["productId"]),
    ...identifiersFrom(data.purchaseItems, ["productId"]),
    ...identifiersFrom(data.receiptItems, ["productId"]),
    ...identifiersFrom(data.dispatchItems, ["productId"]),
    ...identifiersFrom(data.stockMovements, ["productId"]),
  ]);
  const productsResult = productIds.length
    ? await source.query(
      `SELECT "id", "name", "sku", "category", "stock", "lowStockThreshold", "trackStock", "unit", "isActive", "createdAt", "companyId", "branchId"
         FROM public."Product"
        WHERE "id" = ANY($1::text[]) AND "companyId" = ANY($2::text[])`,
      [productIds, companyIds],
    )
    : { rows: [] };

  const productKey = (companyId, branchId, id) => `${companyId}\u0000${branchId}\u0000${id}`;
  const productKeys = new Set(productsResult.rows.map((row) => productKey(row.companyId, row.branchId, row.id)));
  const missingProducts = [
    ...data.barcodes,
    ...data.levels,
    ...data.purchaseItems,
    ...data.receiptItems,
    ...data.dispatchItems,
  ].filter((row) => !productKeys.has(productKey(row.companyId, row.branchId, row.productId)));
  if (missingProducts.length > 0) {
    throw new Error("Legacy Invex rows reference a missing product snapshot; import stopped before any target writes.");
  }

  const branchKey = (companyId, branchId) => `${companyId}\u0000${branchId}`;
  const copiedBranches = new Set(branchesResult.rows.map((row) => branchKey(row.companyId, row.id)));
  const referencedBranches = [
    ...Object.values(data).flatMap((rows) => rows.map((row) => ({ companyId: row.companyId, branchId: row.branchId }))),
    ...users.map((row) => ({ companyId: row.companyId, branchId: row.branchId })),
  ].filter((row) => row.branchId && !copiedBranches.has(branchKey(row.companyId, row.branchId)));
  if (referencedBranches.length > 0) {
    throw new Error("Legacy Invex rows reference a missing branch; import stopped before any target writes.");
  }

  return {
    ...data,
    companies: companiesResult.rows,
    branches: branchesResult.rows,
    users,
    products: productsResult.rows,
  };
}

function normalizeRows(snapshot) {
  const allowedRoleIds = new Set(snapshot.roles.map((row) => row.id));
  const userIds = new Set(snapshot.users.map((row) => row.id));
  const onlyKnownActors = (rows, field) => rows.map((row) => ({
    ...row,
    [field]: userIds.has(row[field]) ? row[field] : null,
  }));

  return {
    Company: snapshot.companies.map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.ownerPhone,
      approvalStatus: "PENDING",
      approvedByAdminId: null,
      approvedAt: null,
      rejectedByAdminId: null,
      rejectedAt: null,
      rejectionReason: null,
      suspendedByAdminId: null,
      suspendedAt: null,
      suspensionReason: null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    Branch: snapshot.branches,
    CompanyRole: snapshot.roles.map((row) => ({
      ...row,
      permissions: row.permissions.filter((permission) => invexPermissions.includes(permission)),
    })),
    User: snapshot.users.map((row) => ({
      id: row.id,
      email: row.email,
      passwordHash: null,
      pinHash: null,
      pinKey: null,
      tokenVersion: 0,
      companyId: row.companyId,
      branchId: row.branchId,
      status: "PENDING",
      isSuperAdmin: false,
      firstName: row.firstName,
      lastName: row.lastName,
      phone: row.phone,
      photoDataUrl: null,
      role: row.role === "GERENTE" ? "GERENTE" : "VENDEDOR",
      roleId: allowedRoleIds.has(row.roleId) ? row.roleId : null,
      createdAt: row.createdAt,
    })),
    Product: snapshot.products,
    InvexWarehouse: snapshot.warehouses,
    InvexLocation: snapshot.locations,
    InvexProductBarcode: onlyKnownActors(snapshot.barcodes, "createdById"),
    InvexInventoryLevel: snapshot.levels,
    InvexPurchaseOrder: onlyKnownActors(snapshot.purchaseOrders, "createdById"),
    InvexPurchaseOrderItem: snapshot.purchaseItems,
    InvexPurchaseOrderAttachment: onlyKnownActors(snapshot.attachments, "uploadedById"),
    InvexReceipt: snapshot.receipts.map((row) => ({
      ...row,
      createdById: userIds.has(row.createdById) ? row.createdById : null,
      confirmedById: userIds.has(row.confirmedById) ? row.confirmedById : null,
    })),
    InvexReceiptItem: snapshot.receiptItems,
    InvexDispatch: snapshot.dispatches.map((row) => ({
      ...row,
      createdById: userIds.has(row.createdById) ? row.createdById : null,
      confirmedById: userIds.has(row.confirmedById) ? row.confirmedById : null,
    })),
    InvexDispatchItem: snapshot.dispatchItems,
    InvexBarcodeScanEvent: onlyKnownActors(snapshot.scanEvents, "scannedById"),
    StockMovement: snapshot.stockMovements,
  };
}

const columnsByTable = {
  Company: ["id", "name", "phone", "approvalStatus", "approvedByAdminId", "approvedAt", "rejectedByAdminId", "rejectedAt", "rejectionReason", "suspendedByAdminId", "suspendedAt", "suspensionReason", "createdAt", "updatedAt"],
  Branch: ["id", "companyId", "name", "isActive", "createdAt"],
  CompanyRole: ["id", "companyId", "name", "permissions"],
  User: ["id", "email", "passwordHash", "pinHash", "pinKey", "tokenVersion", "companyId", "branchId", "status", "isSuperAdmin", "firstName", "lastName", "phone", "photoDataUrl", "role", "roleId", "createdAt"],
  Product: ["id", "name", "sku", "category", "stock", "lowStockThreshold", "trackStock", "unit", "isActive", "createdAt", "companyId", "branchId"],
  InvexWarehouse: ["id", "companyId", "branchId", "name", "code", "isDefault", "isActive", "createdAt"],
  InvexLocation: ["id", "companyId", "branchId", "warehouseId", "code", "description", "isDefault", "isActive", "createdAt"],
  InvexProductBarcode: ["id", "companyId", "branchId", "productId", "barcode", "symbology", "source", "packageLabel", "unitFactor", "isPrimary", "isActive", "createdById", "createdAt"],
  InvexInventoryLevel: ["id", "companyId", "branchId", "productId", "warehouseId", "locationId", "lotKey", "batchNumber", "expirationDate", "quantity", "createdAt", "updatedAt"],
  InvexPurchaseOrder: ["id", "companyId", "branchId", "orderNumber", "supplierName", "orderDate", "invoiceReference", "notes", "createdById", "createdAt"],
  InvexPurchaseOrderItem: ["id", "companyId", "branchId", "purchaseOrderId", "productId", "productName", "sku", "quantityOrdered", "createdAt"],
  InvexPurchaseOrderAttachment: ["id", "companyId", "branchId", "purchaseOrderId", "objectKey", "contentType", "sizeBytes", "uploadedById", "createdAt"],
  InvexReceipt: ["id", "companyId", "branchId", "purchaseOrderId", "warehouseId", "reference", "status", "notes", "createdById", "confirmedById", "createdAt", "confirmedAt"],
  InvexReceiptItem: ["id", "companyId", "branchId", "receiptId", "purchaseOrderId", "purchaseOrderItemId", "productId", "warehouseId", "locationId", "barcodeId", "scannedCode", "quantity", "batchNumber", "expirationDate", "createdAt"],
  InvexDispatch: ["id", "companyId", "branchId", "warehouseId", "reference", "reason", "status", "createdById", "confirmedById", "createdAt", "confirmedAt"],
  InvexDispatchItem: ["id", "companyId", "branchId", "dispatchId", "productId", "warehouseId", "locationId", "barcodeId", "scannedCode", "quantity", "createdAt"],
  InvexBarcodeScanEvent: ["id", "companyId", "branchId", "barcodeId", "scannedCode", "context", "source", "result", "scannedById", "scannedAt"],
  StockMovement: ["id", "companyId", "branchId", "productId", "productName", "actorId", "actorName", "reason", "sourceType", "sourceId", "quantityChange", "stockBefore", "stockAfter", "createdAt"],
};

async function main() {
  const sourceUrl = requiredUrl("SOURCE_DATABASE_URL");
  const targetUrl = requiredUrl("MIGRATION_DATABASE_URL");
  if (databaseIdentity(sourceUrl) === databaseIdentity(targetUrl)) {
    throw new Error("SOURCE_DATABASE_URL and MIGRATION_DATABASE_URL must point to separate databases.");
  }

  const source = new Client({ connectionString: sourceUrl, application_name: "invex-legacy-import-source" });
  const target = new Client({ connectionString: targetUrl, application_name: "invex-legacy-import-target" });
  let targetTransactionOpen = false;
  let sourceTransactionOpen = false;

  try {
    await Promise.all([source.connect(), target.connect()]);
    await target.query("BEGIN");
    targetTransactionOpen = true;
    await target.query("SELECT pg_advisory_xact_lock(hashtext($1))", [migrationKey]);
    const marker = await target.query('SELECT "key" FROM public."InvexDataMigration" WHERE "key" = $1', [migrationKey]);
    if (marker.rowCount > 0) {
      await target.query("ROLLBACK");
      targetTransactionOpen = false;
      console.log("Legacy Invex import already completed; no rows were changed.");
      return;
    }

    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    sourceTransactionOpen = true;
    const snapshot = normalizeRows(await readLegacySnapshot(source));

    for (const [table, columns] of Object.entries(columnsByTable)) {
      await insertRows(target, table, columns, snapshot[table]);
    }

    await target.query('INSERT INTO public."InvexDataMigration" ("key") VALUES ($1)', [migrationKey]);
    await target.query("COMMIT");
    targetTransactionOpen = false;
    await source.query("COMMIT");
    sourceTransactionOpen = false;

    const counts = Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, rows.length]));
    console.log(`Legacy Invex import completed atomically (${Object.values(counts).reduce((sum, count) => sum + count, 0)} rows across ${Object.keys(counts).length} tables).`);
    console.log(JSON.stringify(counts));
  } catch (error) {
    if (targetTransactionOpen) await target.query("ROLLBACK").catch(() => undefined);
    if (sourceTransactionOpen) await source.query("ROLLBACK").catch(() => undefined);
    console.error("Legacy Invex import failed and the target transaction was rolled back.");
    console.error(error instanceof Error ? error.message : "Unknown database error.");
    process.exitCode = 1;
  } finally {
    await Promise.all([source.end().catch(() => undefined), target.end().catch(() => undefined)]);
  }
}

await main();
