BEGIN;
ALTER TABLE "Company" ADD COLUMN "sharedLoginUserId" TEXT;
ALTER TABLE "InvexPurchaseOrder" ADD COLUMN "controlNumber" TEXT, ADD COLUMN "invoiceDate" DATE;
ALTER TABLE "InvexPurchaseOrderItem" ADD COLUMN "invoiceDescription" TEXT;
-- Runtime may configure shared access only through the authenticated application.
GRANT SELECT ("sharedLoginUserId") ON "Company" TO invex_auth, invex_runtime, invex_signup, invex_platform_admin;
GRANT UPDATE ("sharedLoginUserId", "updatedAt") ON "Company" TO invex_runtime;
COMMIT;
