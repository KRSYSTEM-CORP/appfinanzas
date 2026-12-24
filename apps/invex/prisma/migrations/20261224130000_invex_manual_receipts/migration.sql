-- Additive tables for receipts without a purchase order. Existing receipts and
-- inventory remain unchanged. Apply as the isolated migration owner.
CREATE TYPE "InvexManualReceiptKind" AS ENUM ('INITIAL', 'OTHER');

CREATE TABLE "InvexManualReceipt" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" "InvexManualReceiptKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "InvexDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "confirmedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    CONSTRAINT "InvexManualReceipt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "manual_receipt_reason_check" CHECK (char_length(btrim("reason")) BETWEEN 5 AND 500)
);
CREATE UNIQUE INDEX "manual_receipt_scope_key" ON "InvexManualReceipt"("companyId", "branchId", "id", "warehouseId");
CREATE UNIQUE INDEX "manual_receipt_reference_key" ON "InvexManualReceipt"("companyId", "branchId", "reference");
CREATE INDEX "manual_receipt_status_idx" ON "InvexManualReceipt"("companyId", "branchId", "status", "createdAt");
ALTER TABLE "InvexManualReceipt" ADD CONSTRAINT "manual_receipt_warehouse_fk" FOREIGN KEY ("companyId", "branchId", "warehouseId") REFERENCES "InvexWarehouse"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "InvexManualReceiptItem" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "barcodeId" TEXT NOT NULL,
    "scannedCode" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "batchNumber" TEXT,
    "expirationDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvexManualReceiptItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "manual_item_quantity_check" CHECK ("quantity" > 0)
);
CREATE INDEX "manual_item_receipt_idx" ON "InvexManualReceiptItem"("companyId", "branchId", "receiptId");
ALTER TABLE "InvexManualReceiptItem" ADD CONSTRAINT "manual_item_receipt_fk" FOREIGN KEY ("companyId", "branchId", "receiptId", "warehouseId") REFERENCES "InvexManualReceipt"("companyId", "branchId", "id", "warehouseId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "InvexManualReceiptItem" ADD CONSTRAINT "manual_item_product_fk" FOREIGN KEY ("companyId", "branchId", "productId") REFERENCES "Product"("companyId", "branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "InvexManualReceiptItem" ADD CONSTRAINT "manual_item_location_fk" FOREIGN KEY ("companyId", "branchId", "warehouseId", "locationId") REFERENCES "InvexLocation"("companyId", "branchId", "warehouseId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "InvexManualReceiptItem" ADD CONSTRAINT "manual_item_barcode_fk" FOREIGN KEY ("companyId", "branchId", "productId", "barcodeId") REFERENCES "InvexProductBarcode"("companyId", "branchId", "productId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "InvexManualReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvexManualReceipt" FORCE ROW LEVEL SECURITY;
CREATE POLICY invex_manual_receipt_tenant ON "InvexManualReceipt" FOR ALL TO invex_runtime
    USING ("companyId" = current_setting('app.company_id', true))
    WITH CHECK ("companyId" = current_setting('app.company_id', true));
ALTER TABLE "InvexManualReceiptItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvexManualReceiptItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY invex_manual_item_tenant ON "InvexManualReceiptItem" FOR ALL TO invex_runtime
    USING ("companyId" = current_setting('app.company_id', true))
    WITH CHECK ("companyId" = current_setting('app.company_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "InvexManualReceipt", "InvexManualReceiptItem" TO invex_runtime;
