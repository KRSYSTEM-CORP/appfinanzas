BEGIN;
ALTER TABLE "InvexPurchaseOrder" ADD COLUMN "supplierTaxId" TEXT, ADD COLUMN "supplierTaxAddress" TEXT;
ALTER TABLE "InvexPurchaseOrderAttachment" ADD COLUMN "invoiceFields" JSONB;
COMMIT;
