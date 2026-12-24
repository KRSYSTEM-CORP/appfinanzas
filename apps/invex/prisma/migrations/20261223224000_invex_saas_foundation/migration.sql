-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "InvexApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "PlatformAdminStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "InvexApprovalAction" AS ENUM ('APPROVED', 'REJECTED', 'SUSPENDED', 'REACTIVATED');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('GERENTE', 'VENDEDOR');

-- CreateEnum
CREATE TYPE "InvexDocumentStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InvexBarcodeSymbology" AS ENUM ('CODE128', 'EAN13', 'EAN8', 'UPC_A', 'UPC_E');

-- CreateEnum
CREATE TYPE "InvexBarcodeSource" AS ENUM ('MANUFACTURER', 'INTERNAL');

-- CreateEnum
CREATE TYPE "InvexScanContext" AS ENUM ('RECEIVING', 'DISPATCH', 'LOOKUP');

-- CreateEnum
CREATE TYPE "InvexScanSource" AS ENUM ('CAMERA', 'SCANNER');

-- CreateEnum
CREATE TYPE "InvexScanResult" AS ENUM ('MATCHED', 'UNMATCHED', 'INACTIVE');

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "approvalStatus" "InvexApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "approvedByAdminId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedByAdminId" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "suspendedByAdminId" TEXT,
    "suspendedAt" TIMESTAMP(3),
    "suspensionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Branch" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyRole" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "CompanyRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "pinHash" TEXT,
    "pinKey" TEXT,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false,
    "firstName" TEXT,
    "lastName" TEXT,
    "phone" TEXT,
    "photoDataUrl" TEXT,
    "role" "Role" NOT NULL DEFAULT 'GERENTE',
    "roleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAdmin" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Administrador de KR System',
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "status" "PlatformAdminStatus" NOT NULL DEFAULT 'ACTIVE',
    "firstName" TEXT,
    "lastName" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformAdmin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationRequest" (
    "id" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "ownerFirstName" TEXT NOT NULL,
    "ownerLastName" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "passwordHash" TEXT NOT NULL,
    "codeHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "termsAcceptedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "resendAt" TIMESTAMP(3),
    "status" "InvexApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMP(3),
    "companyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistrationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvexApprovalAudit" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "platformAdminId" TEXT NOT NULL,
    "registrationRequestId" TEXT,
    "action" "InvexApprovalAction" NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvexApprovalAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "category" TEXT,
    "stock" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "lowStockThreshold" DECIMAL(14,3) NOT NULL DEFAULT 5,
    "trackStock" BOOLEAN NOT NULL DEFAULT true,
    "unit" TEXT NOT NULL DEFAULT 'unidad',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "productId" TEXT,
    "productName" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "quantityChange" DECIMAL(14,3) NOT NULL,
    "stockBefore" DECIMAL(14,3) NOT NULL,
    "stockAfter" DECIMAL(14,3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvexWarehouse" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvexWarehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexProductBarcode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexInventoryLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexPurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexPurchaseOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexPurchaseOrderAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexReceiptItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexDispatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexDispatchItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "InvexBarcodeScanEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Company_approvalStatus_createdAt_idx" ON "Company"("approvalStatus", "createdAt");

-- CreateIndex
CREATE INDEX "Branch_companyId_idx" ON "Branch"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_companyId_id_key" ON "Branch"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_companyId_name_key" ON "Branch"("companyId", "name");

-- CreateIndex
CREATE INDEX "CompanyRole_companyId_idx" ON "CompanyRole"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyRole_companyId_id_key" ON "CompanyRole"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyRole_companyId_name_key" ON "CompanyRole"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_companyId_idx" ON "User"("companyId");

-- CreateIndex
CREATE INDEX "User_branchId_idx" ON "User"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "User_companyId_pinKey_key" ON "User"("companyId", "pinKey");

-- CreateIndex
CREATE INDEX "LoginAttempt_key_createdAt_idx" ON "LoginAttempt"("key", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformAdmin_email_key" ON "PlatformAdmin"("email");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationRequest_companyId_key" ON "RegistrationRequest"("companyId");

-- CreateIndex
CREATE INDEX "RegistrationRequest_email_createdAt_idx" ON "RegistrationRequest"("email", "createdAt");

-- CreateIndex
CREATE INDEX "RegistrationRequest_status_createdAt_idx" ON "RegistrationRequest"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationRequest_email_key" ON "RegistrationRequest"("email") WHERE ("status" = 'PENDING');

-- CreateIndex
CREATE INDEX "InvexApprovalAudit_companyId_createdAt_idx" ON "InvexApprovalAudit"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "InvexApprovalAudit_platformAdminId_createdAt_idx" ON "InvexApprovalAudit"("platformAdminId", "createdAt");

-- CreateIndex
CREATE INDEX "InvexApprovalAudit_registrationRequestId_createdAt_idx" ON "InvexApprovalAudit"("registrationRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "Product_companyId_isActive_idx" ON "Product"("companyId", "isActive");

-- CreateIndex
CREATE INDEX "Product_branchId_isActive_idx" ON "Product"("branchId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Product_branchId_sku_key" ON "Product"("branchId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "Product_companyId_branchId_id_key" ON "Product"("companyId", "branchId", "id");

-- CreateIndex
CREATE INDEX "StockMovement_companyId_branchId_createdAt_idx" ON "StockMovement"("companyId", "branchId", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_productId_createdAt_idx" ON "StockMovement"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "InvexWarehouse_companyId_branchId_isActive_idx" ON "InvexWarehouse"("companyId", "branchId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InvexWarehouse_companyId_branchId_id_key" ON "InvexWarehouse"("companyId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InvexWarehouse_companyId_branchId_code_key" ON "InvexWarehouse"("companyId", "branchId", "code");

-- CreateIndex
CREATE INDEX "InvexLocation_companyId_branchId_warehouseId_isActive_idx" ON "InvexLocation"("companyId", "branchId", "warehouseId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InvexLocation_companyId_branchId_warehouseId_id_key" ON "InvexLocation"("companyId", "branchId", "warehouseId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InvexLocation_warehouseId_code_key" ON "InvexLocation"("warehouseId", "code");

-- CreateIndex
CREATE INDEX "InvexProductBarcode_companyId_branchId_productId_isActive_idx" ON "InvexProductBarcode"("companyId", "branchId", "productId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InvexProductBarcode_companyId_branchId_id_key" ON "InvexProductBarcode"("companyId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InvexProductBarcode_companyId_branchId_barcode_key" ON "InvexProductBarcode"("companyId", "branchId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "InvexProductBarcode_companyId_branchId_productId_id_key" ON "InvexProductBarcode"("companyId", "branchId", "productId", "id");

-- CreateIndex
CREATE INDEX "InvexInventoryLevel_companyId_branchId_productId_warehouseI_idx" ON "InvexInventoryLevel"("companyId", "branchId", "productId", "warehouseId", "expirationDate");

-- CreateIndex
CREATE UNIQUE INDEX "InvexInventoryLevel_companyId_branchId_id_key" ON "InvexInventoryLevel"("companyId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InvexInventoryLevel_companyId_branchId_productId_warehouseI_key" ON "InvexInventoryLevel"("companyId", "branchId", "productId", "warehouseId", "locationId", "lotKey");

-- CreateIndex
CREATE INDEX "InvexPurchaseOrder_companyId_branchId_orderDate_idx" ON "InvexPurchaseOrder"("companyId", "branchId", "orderDate");

-- CreateIndex
CREATE UNIQUE INDEX "InvexPurchaseOrder_companyId_branchId_id_key" ON "InvexPurchaseOrder"("companyId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InvexPurchaseOrder_companyId_branchId_orderNumber_key" ON "InvexPurchaseOrder"("companyId", "branchId", "orderNumber");

-- CreateIndex
CREATE INDEX "InvexPurchaseOrderItem_companyId_branchId_productId_idx" ON "InvexPurchaseOrderItem"("companyId", "branchId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "InvexPurchaseOrderItem_companyId_branchId_purchaseOrderId_i_key" ON "InvexPurchaseOrderItem"("companyId", "branchId", "purchaseOrderId", "id", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "InvexPurchaseOrderAttachment_objectKey_key" ON "InvexPurchaseOrderAttachment"("objectKey");

-- CreateIndex
CREATE INDEX "InvexPurchaseOrderAttachment_companyId_branchId_purchaseOrd_idx" ON "InvexPurchaseOrderAttachment"("companyId", "branchId", "purchaseOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "InvexReceipt_companyId_branchId_status_createdAt_idx" ON "InvexReceipt"("companyId", "branchId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvexReceipt_companyId_branchId_id_purchaseOrderId_warehous_key" ON "InvexReceipt"("companyId", "branchId", "id", "purchaseOrderId", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "InvexReceipt_companyId_branchId_reference_key" ON "InvexReceipt"("companyId", "branchId", "reference");

-- CreateIndex
CREATE INDEX "InvexReceiptItem_companyId_branchId_receiptId_idx" ON "InvexReceiptItem"("companyId", "branchId", "receiptId");

-- CreateIndex
CREATE INDEX "InvexReceiptItem_companyId_branchId_productId_idx" ON "InvexReceiptItem"("companyId", "branchId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "InvexReceiptItem_companyId_branchId_id_key" ON "InvexReceiptItem"("companyId", "branchId", "id");

-- CreateIndex
CREATE INDEX "InvexDispatch_companyId_branchId_status_createdAt_idx" ON "InvexDispatch"("companyId", "branchId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvexDispatch_companyId_branchId_id_warehouseId_key" ON "InvexDispatch"("companyId", "branchId", "id", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "InvexDispatch_companyId_branchId_reference_key" ON "InvexDispatch"("companyId", "branchId", "reference");

-- CreateIndex
CREATE INDEX "InvexDispatchItem_companyId_branchId_dispatchId_idx" ON "InvexDispatchItem"("companyId", "branchId", "dispatchId");

-- CreateIndex
CREATE INDEX "InvexDispatchItem_companyId_branchId_productId_idx" ON "InvexDispatchItem"("companyId", "branchId", "productId");

-- CreateIndex
CREATE INDEX "InvexBarcodeScanEvent_companyId_branchId_scannedAt_idx" ON "InvexBarcodeScanEvent"("companyId", "branchId", "scannedAt");

-- CreateIndex
CREATE INDEX "InvexBarcodeScanEvent_companyId_branchId_scannedCode_idx" ON "InvexBarcodeScanEvent"("companyId", "branchId", "scannedCode");

-- CreateIndex
CREATE INDEX "InvexBarcodeScanEvent_companyId_branchId_barcodeId_idx" ON "InvexBarcodeScanEvent"("companyId", "branchId", "barcodeId");

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_approvedByAdminId_fkey" FOREIGN KEY ("approvedByAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_rejectedByAdminId_fkey" FOREIGN KEY ("rejectedByAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_suspendedByAdminId_fkey" FOREIGN KEY ("suspendedByAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyRole" ADD CONSTRAINT "CompanyRole_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_companyId_branchId_fkey" FOREIGN KEY ("companyId", "branchId") REFERENCES "Branch"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_companyId_roleId_fkey" FOREIGN KEY ("companyId", "roleId") REFERENCES "CompanyRole"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationRequest" ADD CONSTRAINT "RegistrationRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvexApprovalAudit" ADD CONSTRAINT "InvexApprovalAudit_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvexApprovalAudit" ADD CONSTRAINT "InvexApprovalAudit_platformAdminId_fkey" FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvexApprovalAudit" ADD CONSTRAINT "InvexApprovalAudit_registrationRequestId_fkey" FOREIGN KEY ("registrationRequestId") REFERENCES "RegistrationRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_companyId_branchId_fkey" FOREIGN KEY ("companyId", "branchId") REFERENCES "Branch"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Roles are provisioned separately as NOLOGIN roles. Runtime connections must
-- inherit only the role for their purpose and must not own these tables.
DO $$
DECLARE
    tenant_table text;
BEGIN
    FOREACH tenant_table IN ARRAY ARRAY[
        'Branch',
        'CompanyRole',
        'User',
        'Product',
        'StockMovement',
        'InvexWarehouse',
        'InvexLocation',
        'InvexProductBarcode',
        'InvexInventoryLevel',
        'InvexPurchaseOrder',
        'InvexPurchaseOrderItem',
        'InvexPurchaseOrderAttachment',
        'InvexReceipt',
        'InvexReceiptItem',
        'InvexDispatch',
        'InvexDispatchItem',
        'InvexBarcodeScanEvent'
    ] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format(
            'CREATE POLICY invex_runtime_tenant_scope ON public.%I FOR ALL TO invex_runtime USING ("companyId" = current_setting(''app.company_id'', true)) WITH CHECK ("companyId" = current_setting(''app.company_id'', true))',
            tenant_table
        );
    END LOOP;
END $$;

-- Company is the tenant root; scope it by its primary key instead of companyId.
ALTER TABLE public."Company" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Company" FORCE ROW LEVEL SECURITY;
CREATE POLICY invex_runtime_company_scope ON public."Company"
    FOR ALL TO invex_runtime
    USING ("id" = current_setting('app.company_id', true))
    WITH CHECK ("id" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_company_insert ON public."Company"
    FOR INSERT TO invex_signup
    WITH CHECK (
        "id" = current_setting('app.company_id', true)
        AND "approvalStatus" = 'PENDING'
    );
CREATE POLICY invex_signup_company_select ON public."Company"
    FOR SELECT TO invex_signup
    USING ("id" = current_setting('app.company_id', true));
CREATE POLICY invex_platform_admin_company_scope ON public."Company"
    FOR ALL TO invex_platform_admin
    USING (true)
    WITH CHECK (true);

-- Auth can only look up the account whose normalized email was bound in the
-- same transaction. Signup may add the initial pending owner; platform admins
-- can activate/suspend tenant users during reviewed approval actions.
CREATE POLICY invex_auth_user_lookup ON public."User"
    FOR SELECT TO invex_auth
    USING ("email" = current_setting('app.user_email', true));
CREATE POLICY invex_signup_user_insert ON public."User"
    FOR INSERT TO invex_signup
    WITH CHECK (
        "companyId" = current_setting('app.company_id', true)
        AND "email" = current_setting('app.registration_email', true)
        AND "status" = 'PENDING'
    );
CREATE POLICY invex_signup_user_select ON public."User"
    FOR SELECT TO invex_signup
    USING (
        "companyId" = current_setting('app.company_id', true)
        AND "email" = current_setting('app.registration_email', true)
    );
CREATE POLICY invex_platform_admin_user_scope ON public."User"
    FOR ALL TO invex_platform_admin
    USING (true)
    WITH CHECK (true);

-- Signup is allowed to create the initial local tenant structure, but cannot
-- update or delete it. Runtime takes over after platform approval.
CREATE POLICY invex_signup_branch_insert ON public."Branch"
    FOR INSERT TO invex_signup
    WITH CHECK ("companyId" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_branch_select ON public."Branch"
    FOR SELECT TO invex_signup
    USING ("companyId" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_role_insert ON public."CompanyRole"
    FOR INSERT TO invex_signup
    WITH CHECK ("companyId" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_role_select ON public."CompanyRole"
    FOR SELECT TO invex_signup
    USING ("companyId" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_warehouse_insert ON public."InvexWarehouse"
    FOR INSERT TO invex_signup
    WITH CHECK ("companyId" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_warehouse_select ON public."InvexWarehouse"
    FOR SELECT TO invex_signup
    USING ("companyId" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_location_insert ON public."InvexLocation"
    FOR INSERT TO invex_signup
    WITH CHECK ("companyId" = current_setting('app.company_id', true));
CREATE POLICY invex_signup_location_select ON public."InvexLocation"
    FOR SELECT TO invex_signup
    USING ("companyId" = current_setting('app.company_id', true));

-- Signup verification is email-scoped for create/lookup and verification-id
-- scoped for confirmation/resend updates. Platform admins review any request.
ALTER TABLE public."RegistrationRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RegistrationRequest" FORCE ROW LEVEL SECURITY;
CREATE POLICY invex_signup_registration_insert ON public."RegistrationRequest"
    FOR INSERT TO invex_signup
    WITH CHECK ("email" = current_setting('app.registration_email', true));
CREATE POLICY invex_signup_registration_select ON public."RegistrationRequest"
    FOR SELECT TO invex_signup
    USING (
        "id" = current_setting('app.registration_id', true)
        OR "email" = current_setting('app.registration_email', true)
    );
CREATE POLICY invex_signup_registration_update ON public."RegistrationRequest"
    FOR UPDATE TO invex_signup
    USING (
        "id" = current_setting('app.registration_id', true)
        AND "status" = 'PENDING'
    )
    WITH CHECK (
        "id" = current_setting('app.registration_id', true)
        AND "status" = 'PENDING'
    );
CREATE POLICY invex_platform_admin_registration_scope ON public."RegistrationRequest"
    FOR ALL TO invex_platform_admin
    USING (true)
    WITH CHECK (true);

-- Login-attempt counters are isolated by the exact attempt key established in
-- the auth transaction. A missing key makes the equality fail closed.
ALTER TABLE public."LoginAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."LoginAttempt" FORCE ROW LEVEL SECURITY;
CREATE POLICY invex_auth_login_attempt_scope ON public."LoginAttempt"
    FOR ALL TO invex_auth
    USING ("key" = current_setting('app.login_key', true))
    WITH CHECK ("key" = current_setting('app.login_key', true));

-- Platform credentials can be selected only by matching email during login or
-- matching signed admin id after login. The owner seeds the first admin.
ALTER TABLE public."PlatformAdmin" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."PlatformAdmin" FORCE ROW LEVEL SECURITY;
CREATE POLICY invex_auth_platform_admin_lookup ON public."PlatformAdmin"
    FOR SELECT TO invex_auth
    USING ("email" = current_setting('app.platform_admin_email', true));
CREATE POLICY invex_platform_admin_self_lookup ON public."PlatformAdmin"
    FOR SELECT TO invex_platform_admin
    USING ("id" = current_setting('app.platform_admin_id', true));

-- Approval audit is append-only for the platform-admin DB role. Runtime and
-- signup roles receive no policy for this table.
ALTER TABLE public."InvexApprovalAudit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."InvexApprovalAudit" FORCE ROW LEVEL SECURITY;
CREATE POLICY invex_platform_admin_audit_select ON public."InvexApprovalAudit"
    FOR SELECT TO invex_platform_admin
    USING (true);
CREATE POLICY invex_platform_admin_audit_insert ON public."InvexApprovalAudit"
    FOR INSERT TO invex_platform_admin
    WITH CHECK ("platformAdminId" = current_setting('app.platform_admin_id', true));

-- Table grants complement RLS. Roles not listed for a table cannot reach it.
GRANT USAGE ON SCHEMA public TO invex_runtime, invex_auth, invex_signup, invex_platform_admin;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public."Company",
    public."Branch",
    public."CompanyRole",
    public."User",
    public."Product",
    public."StockMovement",
    public."InvexWarehouse",
    public."InvexLocation",
    public."InvexProductBarcode",
    public."InvexInventoryLevel",
    public."InvexPurchaseOrder",
    public."InvexPurchaseOrderItem",
    public."InvexPurchaseOrderAttachment",
    public."InvexReceipt",
    public."InvexReceiptItem",
    public."InvexDispatch",
    public."InvexDispatchItem",
    public."InvexBarcodeScanEvent"
TO invex_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."LoginAttempt" TO invex_auth;
GRANT SELECT ("id", "email", "passwordHash", "status", "companyId", "branchId")
    ON TABLE public."User" TO invex_auth;
GRANT SELECT ("id", "email", "passwordHash", "status")
    ON TABLE public."PlatformAdmin" TO invex_auth;

GRANT SELECT, INSERT, UPDATE ON TABLE public."RegistrationRequest" TO invex_signup;
GRANT SELECT ("id", "name"), INSERT ("id", "name", "phone", "approvalStatus", "createdAt", "updatedAt")
    ON TABLE public."Company" TO invex_signup;
GRANT SELECT ON TABLE public."User" TO invex_signup;
GRANT INSERT ("id", "email", "passwordHash", "companyId", "branchId", "status", "role", "roleId", "firstName", "lastName", "phone")
    ON TABLE public."User" TO invex_signup;
GRANT SELECT ("id"), INSERT ("id", "companyId", "name", "isActive", "createdAt")
    ON TABLE public."Branch" TO invex_signup;
GRANT SELECT ("id"), INSERT ("id", "companyId", "name", "permissions")
    ON TABLE public."CompanyRole" TO invex_signup;
GRANT SELECT ("id"), INSERT ("id", "companyId", "branchId", "name", "code", "isDefault", "isActive", "createdAt")
    ON TABLE public."InvexWarehouse" TO invex_signup;
GRANT SELECT ("id"), INSERT ("id", "companyId", "branchId", "warehouseId", "code", "description", "isDefault", "isActive", "createdAt")
    ON TABLE public."InvexLocation" TO invex_signup;

GRANT SELECT ("id", "companyId", "approvalStatus")
    ON TABLE public."Company" TO invex_platform_admin;
GRANT UPDATE ("approvalStatus", "approvedByAdminId", "approvedAt", "rejectedByAdminId", "rejectedAt", "rejectionReason", "suspendedByAdminId", "suspendedAt", "suspensionReason", "updatedAt")
    ON TABLE public."Company" TO invex_platform_admin;
GRANT SELECT ("companyId", "email")
    ON TABLE public."User" TO invex_platform_admin;
GRANT UPDATE ("status", "updatedAt")
    ON TABLE public."User" TO invex_platform_admin;
GRANT SELECT ("id", "companyName", "ownerFirstName", "ownerLastName", "email", "phone", "status", "verifiedAt", "companyId", "createdAt", "updatedAt")
    ON TABLE public."RegistrationRequest" TO invex_platform_admin;
GRANT UPDATE ("status", "updatedAt")
    ON TABLE public."RegistrationRequest" TO invex_platform_admin;
GRANT SELECT ("id", "email", "name", "status")
    ON TABLE public."PlatformAdmin" TO invex_platform_admin;
GRANT SELECT ON TABLE public."InvexApprovalAudit" TO invex_platform_admin;
GRANT INSERT ("id", "companyId", "platformAdminId", "registrationRequestId", "action", "reason")
    ON TABLE public."InvexApprovalAudit" TO invex_platform_admin;
