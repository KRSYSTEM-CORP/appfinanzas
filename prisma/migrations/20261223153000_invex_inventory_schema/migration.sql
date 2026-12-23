-- Invex first data-schema increment. Additive only: it leaves Purchase and
-- Product.stock behavior untouched. Product.stock remains the KR POS aggregate.

CREATE TYPE "InvexDocumentStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');
CREATE TYPE "InvexBarcodeSymbology" AS ENUM ('CODE128', 'EAN13', 'EAN8', 'UPC_A', 'UPC_E');
CREATE TYPE "InvexBarcodeSource" AS ENUM ('MANUFACTURER', 'INTERNAL');
CREATE TYPE "InvexScanContext" AS ENUM ('RECEIVING', 'DISPATCH', 'LOOKUP');
CREATE TYPE "InvexScanSource" AS ENUM ('CAMERA', 'SCANNER');
CREATE TYPE "InvexScanResult" AS ENUM ('MATCHED', 'UNMATCHED', 'INACTIVE');

-- Composite target keys allow Invex foreign keys to prove company/branch
-- consistency instead of relying only on application filters.
CREATE UNIQUE INDEX "Branch_companyId_id_key" ON "Branch"("companyId", "id");
CREATE UNIQUE INDEX "Product_companyId_branchId_id_key" ON "Product"("companyId", "branchId", "id");

CREATE TABLE "InvexWarehouse" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexWarehouse_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexWarehouse_companyId_branchId_fkey" FOREIGN KEY ("companyId", "branchId")
    REFERENCES "Branch"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexWarehouse_companyId_branchId_id_key" ON "InvexWarehouse"("companyId", "branchId", "id");
CREATE UNIQUE INDEX "InvexWarehouse_companyId_branchId_code_key" ON "InvexWarehouse"("companyId", "branchId", "code");
CREATE UNIQUE INDEX "InvexWarehouse_one_default_per_branch_key" ON "InvexWarehouse"("companyId", "branchId") WHERE "isDefault" = true;
CREATE INDEX "InvexWarehouse_companyId_branchId_isActive_idx" ON "InvexWarehouse"("companyId", "branchId", "isActive");

CREATE TABLE "InvexLocation" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexLocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexLocation_companyId_branchId_warehouseId_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId")
    REFERENCES "InvexWarehouse"("companyId", "branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexLocation_companyId_branchId_warehouseId_id_key" ON "InvexLocation"("companyId", "branchId", "warehouseId", "id");
CREATE UNIQUE INDEX "InvexLocation_warehouseId_code_key" ON "InvexLocation"("warehouseId", "code");
CREATE UNIQUE INDEX "InvexLocation_one_default_per_warehouse_key" ON "InvexLocation"("companyId", "branchId", "warehouseId") WHERE "isDefault" = true;
CREATE INDEX "InvexLocation_companyId_branchId_warehouseId_isActive_idx" ON "InvexLocation"("companyId", "branchId", "warehouseId", "isActive");

CREATE TABLE "InvexProductBarcode" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "barcode" TEXT NOT NULL,
  "symbology" "InvexBarcodeSymbology" NOT NULL DEFAULT 'CODE128',
  "source" "InvexBarcodeSource" NOT NULL DEFAULT 'INTERNAL',
  "packageLabel" TEXT NOT NULL DEFAULT 'unidad',
  "unitFactor" DECIMAL(14,3) NOT NULL DEFAULT 1,
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexProductBarcode_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexProductBarcode_barcode_check" CHECK (length(btrim("barcode")) BETWEEN 3 AND 128),
  CONSTRAINT "InvexProductBarcode_unitFactor_check" CHECK ("unitFactor" > 0),
  CONSTRAINT "InvexProductBarcode_companyId_branchId_productId_fkey" FOREIGN KEY ("companyId", "branchId", "productId")
    REFERENCES "Product"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexProductBarcode_createdById_fkey" FOREIGN KEY ("createdById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexProductBarcode_companyId_branchId_id_key" ON "InvexProductBarcode"("companyId", "branchId", "id");
CREATE UNIQUE INDEX "InvexProductBarcode_companyId_branchId_productId_id_key" ON "InvexProductBarcode"("companyId", "branchId", "productId", "id");
CREATE UNIQUE INDEX "InvexProductBarcode_companyId_branchId_barcode_key" ON "InvexProductBarcode"("companyId", "branchId", "barcode");
CREATE UNIQUE INDEX "InvexProductBarcode_one_primary_per_product_key" ON "InvexProductBarcode"("companyId", "branchId", "productId") WHERE "isPrimary" = true;
CREATE INDEX "InvexProductBarcode_companyId_branchId_productId_isActive_idx" ON "InvexProductBarcode"("companyId", "branchId", "productId", "isActive");

CREATE TABLE "InvexInventoryLevel" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "lotKey" TEXT NOT NULL DEFAULT 'DEFAULT',
  "batchNumber" TEXT,
  "expirationDate" DATE,
  "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InvexInventoryLevel_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexInventoryLevel_quantity_check" CHECK ("quantity" >= 0),
  CONSTRAINT "InvexInventoryLevel_product_fkey" FOREIGN KEY ("companyId", "branchId", "productId")
    REFERENCES "Product"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexInventoryLevel_warehouse_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId")
    REFERENCES "InvexWarehouse"("companyId", "branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexInventoryLevel_location_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId", "locationId")
    REFERENCES "InvexLocation"("companyId", "branchId", "warehouseId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexInventoryLevel_companyId_branchId_id_key" ON "InvexInventoryLevel"("companyId", "branchId", "id");
CREATE UNIQUE INDEX "InvexInventoryLevel_lot_key" ON "InvexInventoryLevel"("companyId", "branchId", "productId", "warehouseId", "locationId", "lotKey");
CREATE INDEX "InvexInventoryLevel_fefo_idx" ON "InvexInventoryLevel"("companyId", "branchId", "productId", "warehouseId", "expirationDate");

CREATE TABLE "InvexPurchaseOrder" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "orderNumber" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "orderDate" DATE NOT NULL,
  "invoiceReference" TEXT,
  "notes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexPurchaseOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexPurchaseOrder_companyId_branchId_fkey" FOREIGN KEY ("companyId", "branchId")
    REFERENCES "Branch"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexPurchaseOrder_createdById_fkey" FOREIGN KEY ("createdById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexPurchaseOrder_companyId_branchId_id_key" ON "InvexPurchaseOrder"("companyId", "branchId", "id");
CREATE UNIQUE INDEX "InvexPurchaseOrder_companyId_branchId_orderNumber_key" ON "InvexPurchaseOrder"("companyId", "branchId", "orderNumber");
CREATE INDEX "InvexPurchaseOrder_companyId_branchId_orderDate_idx" ON "InvexPurchaseOrder"("companyId", "branchId", "orderDate");

CREATE TABLE "InvexPurchaseOrderItem" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "sku" TEXT,
  "quantityOrdered" DECIMAL(14,3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexPurchaseOrderItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexPurchaseOrderItem_quantityOrdered_check" CHECK ("quantityOrdered" > 0),
  CONSTRAINT "InvexPurchaseOrderItem_purchaseOrder_fkey" FOREIGN KEY ("companyId", "branchId", "purchaseOrderId")
    REFERENCES "InvexPurchaseOrder"("companyId", "branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexPurchaseOrderItem_product_fkey" FOREIGN KEY ("companyId", "branchId", "productId")
    REFERENCES "Product"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexPurchaseOrderItem_line_product_key" ON "InvexPurchaseOrderItem"("companyId", "branchId", "purchaseOrderId", "id", "productId");
CREATE INDEX "InvexPurchaseOrderItem_companyId_branchId_productId_idx" ON "InvexPurchaseOrderItem"("companyId", "branchId", "productId");

CREATE TABLE "InvexPurchaseOrderAttachment" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "sizeBytes" BIGINT NOT NULL,
  "uploadedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexPurchaseOrderAttachment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexPurchaseOrderAttachment_contentType_check" CHECK ("contentType" IN ('image/jpeg', 'image/webp', 'application/pdf')),
  CONSTRAINT "InvexPurchaseOrderAttachment_sizeBytes_check" CHECK (
    ("contentType" = 'application/pdf' AND "sizeBytes" BETWEEN 1 AND 16777216) OR
    ("contentType" IN ('image/jpeg', 'image/webp') AND "sizeBytes" BETWEEN 1 AND 8388608)
  ),
  CONSTRAINT "InvexPurchaseOrderAttachment_objectKey_check" CHECK (
    "objectKey" LIKE 'companies/' || "companyId" || '/branches/' || "branchId" || '/purchase-orders/' || "purchaseOrderId" || '/%'
  ),
  CONSTRAINT "InvexPurchaseOrderAttachment_purchaseOrder_fkey" FOREIGN KEY ("companyId", "branchId", "purchaseOrderId")
    REFERENCES "InvexPurchaseOrder"("companyId", "branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexPurchaseOrderAttachment_uploadedById_fkey" FOREIGN KEY ("uploadedById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexPurchaseOrderAttachment_objectKey_key" ON "InvexPurchaseOrderAttachment"("objectKey");
CREATE INDEX "InvexPurchaseOrderAttachment_order_created_idx" ON "InvexPurchaseOrderAttachment"("companyId", "branchId", "purchaseOrderId", "createdAt");

CREATE TABLE "InvexReceipt" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "status" "InvexDocumentStatus" NOT NULL DEFAULT 'DRAFT',
  "notes" TEXT,
  "createdById" TEXT,
  "confirmedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "confirmedAt" TIMESTAMP(3),
  CONSTRAINT "InvexReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexReceipt_branch_fkey" FOREIGN KEY ("companyId", "branchId")
    REFERENCES "Branch"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexReceipt_purchaseOrder_fkey" FOREIGN KEY ("companyId", "branchId", "purchaseOrderId")
    REFERENCES "InvexPurchaseOrder"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexReceipt_warehouse_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId")
    REFERENCES "InvexWarehouse"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexReceipt_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "InvexReceipt_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexReceipt_company_branch_id_po_warehouse_key" ON "InvexReceipt"("companyId", "branchId", "id", "purchaseOrderId", "warehouseId");
CREATE UNIQUE INDEX "InvexReceipt_companyId_branchId_reference_key" ON "InvexReceipt"("companyId", "branchId", "reference");
CREATE INDEX "InvexReceipt_companyId_branchId_status_createdAt_idx" ON "InvexReceipt"("companyId", "branchId", "status", "createdAt");

CREATE TABLE "InvexReceiptItem" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "purchaseOrderItemId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "barcodeId" TEXT NOT NULL,
  "scannedCode" TEXT NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "batchNumber" TEXT,
  "expirationDate" DATE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexReceiptItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexReceiptItem_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "InvexReceiptItem_receipt_fkey" FOREIGN KEY ("companyId", "branchId", "receiptId", "purchaseOrderId", "warehouseId")
    REFERENCES "InvexReceipt"("companyId", "branchId", "id", "purchaseOrderId", "warehouseId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexReceiptItem_purchaseOrderItem_fkey" FOREIGN KEY ("companyId", "branchId", "purchaseOrderId", "purchaseOrderItemId", "productId")
    REFERENCES "InvexPurchaseOrderItem"("companyId", "branchId", "purchaseOrderId", "id", "productId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexReceiptItem_product_fkey" FOREIGN KEY ("companyId", "branchId", "productId")
    REFERENCES "Product"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexReceiptItem_warehouse_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId")
    REFERENCES "InvexWarehouse"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexReceiptItem_location_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId", "locationId")
    REFERENCES "InvexLocation"("companyId", "branchId", "warehouseId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexReceiptItem_barcode_fkey" FOREIGN KEY ("companyId", "branchId", "productId", "barcodeId")
    REFERENCES "InvexProductBarcode"("companyId", "branchId", "productId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexReceiptItem_companyId_branchId_id_key" ON "InvexReceiptItem"("companyId", "branchId", "id");
CREATE INDEX "InvexReceiptItem_companyId_branchId_receiptId_idx" ON "InvexReceiptItem"("companyId", "branchId", "receiptId");
CREATE INDEX "InvexReceiptItem_companyId_branchId_productId_idx" ON "InvexReceiptItem"("companyId", "branchId", "productId");

CREATE TABLE "InvexDispatch" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "reason" TEXT,
  "status" "InvexDocumentStatus" NOT NULL DEFAULT 'DRAFT',
  "createdById" TEXT,
  "confirmedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "confirmedAt" TIMESTAMP(3),
  CONSTRAINT "InvexDispatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexDispatch_branch_fkey" FOREIGN KEY ("companyId", "branchId")
    REFERENCES "Branch"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexDispatch_warehouse_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId")
    REFERENCES "InvexWarehouse"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexDispatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "InvexDispatch_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InvexDispatch_companyId_branchId_id_warehouseId_key" ON "InvexDispatch"("companyId", "branchId", "id", "warehouseId");
CREATE UNIQUE INDEX "InvexDispatch_companyId_branchId_reference_key" ON "InvexDispatch"("companyId", "branchId", "reference");
CREATE INDEX "InvexDispatch_companyId_branchId_status_createdAt_idx" ON "InvexDispatch"("companyId", "branchId", "status", "createdAt");

CREATE TABLE "InvexDispatchItem" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "dispatchId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "barcodeId" TEXT NOT NULL,
  "scannedCode" TEXT NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexDispatchItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexDispatchItem_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "InvexDispatchItem_dispatch_fkey" FOREIGN KEY ("companyId", "branchId", "dispatchId", "warehouseId")
    REFERENCES "InvexDispatch"("companyId", "branchId", "id", "warehouseId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexDispatchItem_product_fkey" FOREIGN KEY ("companyId", "branchId", "productId")
    REFERENCES "Product"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexDispatchItem_warehouse_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId")
    REFERENCES "InvexWarehouse"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexDispatchItem_location_fkey" FOREIGN KEY ("companyId", "branchId", "warehouseId", "locationId")
    REFERENCES "InvexLocation"("companyId", "branchId", "warehouseId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexDispatchItem_barcode_fkey" FOREIGN KEY ("companyId", "branchId", "productId", "barcodeId")
    REFERENCES "InvexProductBarcode"("companyId", "branchId", "productId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "InvexDispatchItem_companyId_branchId_dispatchId_idx" ON "InvexDispatchItem"("companyId", "branchId", "dispatchId");
CREATE INDEX "InvexDispatchItem_companyId_branchId_productId_idx" ON "InvexDispatchItem"("companyId", "branchId", "productId");

CREATE TABLE "InvexBarcodeScanEvent" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "barcodeId" TEXT,
  "scannedCode" TEXT NOT NULL,
  "context" "InvexScanContext" NOT NULL,
  "source" "InvexScanSource" NOT NULL,
  "result" "InvexScanResult" NOT NULL,
  "scannedById" TEXT,
  "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvexBarcodeScanEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvexBarcodeScanEvent_branch_fkey" FOREIGN KEY ("companyId", "branchId")
    REFERENCES "Branch"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InvexBarcodeScanEvent_barcode_fkey" FOREIGN KEY ("companyId", "branchId", "barcodeId")
    REFERENCES "InvexProductBarcode"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InvexBarcodeScanEvent_scannedById_fkey" FOREIGN KEY ("scannedById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "InvexBarcodeScanEvent_companyId_branchId_scannedAt_idx" ON "InvexBarcodeScanEvent"("companyId", "branchId", "scannedAt");
CREATE INDEX "InvexBarcodeScanEvent_companyId_branchId_scannedCode_idx" ON "InvexBarcodeScanEvent"("companyId", "branchId", "scannedCode");
CREATE INDEX "InvexBarcodeScanEvent_companyId_branchId_barcodeId_idx" ON "InvexBarcodeScanEvent"("companyId", "branchId", "barcodeId");

-- Bootstrap one default warehouse/location per current branch. IDs are TEXT,
-- matching Prisma's CUID-based string identifiers; the seed rows use UUID text
-- because the migration itself is the creator.
INSERT INTO "InvexWarehouse" ("id", "companyId", "branchId", "name", "code", "isDefault", "isActive", "createdAt")
SELECT gen_random_uuid()::text, b."companyId", b."id", 'Almacén principal', 'MAIN', true, true, CURRENT_TIMESTAMP
FROM "Branch" b;

INSERT INTO "InvexLocation" ("id", "companyId", "branchId", "warehouseId", "code", "description", "isDefault", "isActive", "createdAt")
SELECT gen_random_uuid()::text, w."companyId", w."branchId", w."id", 'GENERAL', 'Ubicación general', true, true, CURRENT_TIMESTAMP
FROM "InvexWarehouse" w
WHERE w."isDefault" = true;

-- Products with trackStock=false are deliberately not copied, even when their
-- legacy Product.stock has a value; KR POS ignores that stored value for them.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Product" p JOIN "Branch" b ON b."id" = p."branchId"
    WHERE p."trackStock" = true AND b."companyId" <> p."companyId"
  ) THEN
    RAISE EXCEPTION 'Invex bootstrap stopped: a tracked Product branch belongs to another company; repair tenant mapping before migration.';
  END IF;
  IF EXISTS (SELECT 1 FROM "Product" p WHERE p."trackStock" = true AND p."stock" < 0) THEN
    RAISE EXCEPTION 'Invex bootstrap stopped: a tracked Product has negative stock; reconcile it before migration.';
  END IF;
END
$$;

INSERT INTO "InvexInventoryLevel" (
  "id", "companyId", "branchId", "productId", "warehouseId", "locationId", "lotKey",
  "batchNumber", "expirationDate", "quantity", "createdAt", "updatedAt"
)
SELECT gen_random_uuid()::text, p."companyId", p."branchId", p."id", w."id", l."id", 'DEFAULT',
       NULL, NULL, p."stock", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Product" p
JOIN "InvexWarehouse" w ON w."companyId" = p."companyId" AND w."branchId" = p."branchId" AND w."isDefault" = true
JOIN "InvexLocation" l ON l."companyId" = w."companyId" AND l."branchId" = w."branchId" AND l."warehouseId" = w."id" AND l."isDefault" = true
WHERE p."trackStock" = true;

-- Audit actors use KR User IDs. Simple User FKs retain the existing
-- ON DELETE SET NULL behavior; this trigger rejects a foreign-company actor
-- (or an actor pinned to another branch) without nulling companyId on delete.
CREATE FUNCTION "InvexValidateActorTenant"() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_row JSONB := to_jsonb(NEW);
  v_company_id TEXT;
  v_branch_id TEXT;
  v_actor_column TEXT;
  v_actor_id TEXT;
  v_user_company_id TEXT;
  v_user_branch_id TEXT;
BEGIN
  v_company_id := v_row ->> 'companyId';
  v_branch_id := v_row ->> 'branchId';
  FOREACH v_actor_column IN ARRAY ARRAY['createdById', 'uploadedById', 'confirmedById', 'scannedById'] LOOP
    v_actor_id := NULLIF(v_row ->> v_actor_column, '');
    IF v_actor_id IS NOT NULL THEN
      SELECT u."companyId", u."branchId" INTO v_user_company_id, v_user_branch_id
      FROM "User" u WHERE u."id" = v_actor_id;
      IF NOT FOUND OR v_user_company_id <> v_company_id
         OR (v_user_branch_id IS NOT NULL AND v_user_branch_id <> v_branch_id) THEN
        RAISE EXCEPTION 'Invex actor % does not belong to this company/branch.', v_actor_id USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END
$$;

CREATE TRIGGER "InvexProductBarcode_actor_tenant"
  BEFORE INSERT OR UPDATE ON "InvexProductBarcode"
  FOR EACH ROW EXECUTE FUNCTION "InvexValidateActorTenant"();
CREATE TRIGGER "InvexPurchaseOrder_actor_tenant"
  BEFORE INSERT OR UPDATE ON "InvexPurchaseOrder"
  FOR EACH ROW EXECUTE FUNCTION "InvexValidateActorTenant"();
CREATE TRIGGER "InvexPurchaseOrderAttachment_actor_tenant"
  BEFORE INSERT OR UPDATE ON "InvexPurchaseOrderAttachment"
  FOR EACH ROW EXECUTE FUNCTION "InvexValidateActorTenant"();
CREATE TRIGGER "InvexReceipt_actor_tenant"
  BEFORE INSERT OR UPDATE ON "InvexReceipt"
  FOR EACH ROW EXECUTE FUNCTION "InvexValidateActorTenant"();
CREATE TRIGGER "InvexDispatch_actor_tenant"
  BEFORE INSERT OR UPDATE ON "InvexDispatch"
  FOR EACH ROW EXECUTE FUNCTION "InvexValidateActorTenant"();
CREATE TRIGGER "InvexBarcodeScanEvent_actor_tenant"
  BEFORE INSERT OR UPDATE ON "InvexBarcodeScanEvent"
  FOR EACH ROW EXECUTE FUNCTION "InvexValidateActorTenant"();

-- These policies match KR's current GUC-based tenant RLS convention. Queries
-- still need withTenant(companyId); RLS remains a safety net, not role auth.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'InvexWarehouse', 'InvexLocation', 'InvexProductBarcode', 'InvexInventoryLevel',
    'InvexPurchaseOrder', 'InvexPurchaseOrderItem', 'InvexPurchaseOrderAttachment',
    'InvexReceipt', 'InvexReceiptItem', 'InvexDispatch', 'InvexDispatchItem',
    'InvexBarcodeScanEvent'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL USING (current_setting(''app.is_super_admin'', true) = ''true'' OR "companyId" = current_setting(''app.company_id'', true)) WITH CHECK (current_setting(''app.is_super_admin'', true) = ''true'' OR "companyId" = current_setting(''app.company_id'', true))',
      table_name
    );
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "InvexWarehouse", "InvexLocation", "InvexProductBarcode", "InvexInventoryLevel",
      "InvexPurchaseOrder", "InvexPurchaseOrderItem", "InvexPurchaseOrderAttachment",
      "InvexReceipt", "InvexReceiptItem", "InvexDispatch", "InvexDispatchItem",
      "InvexBarcodeScanEvent" TO app_runtime;
  END IF;
END
$$;
