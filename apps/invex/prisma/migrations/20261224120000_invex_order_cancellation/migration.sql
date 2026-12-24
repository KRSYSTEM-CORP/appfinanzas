-- Preserve purchase history and references while removing an unreceived order
-- from active workflows. Existing orders remain active.
ALTER TABLE public."InvexPurchaseOrder"
    ADD COLUMN "cancelledAt" TIMESTAMP(3),
    ADD COLUMN "cancelledById" TEXT;
