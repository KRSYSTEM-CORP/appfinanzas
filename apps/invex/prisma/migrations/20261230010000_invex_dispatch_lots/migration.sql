BEGIN;
SET LOCAL lock_timeout = '5s';

-- Existing signed records retain their original data. Older drafts need a reservation.
-- UTC, like createdAt and confirmedAt. Never rely on the connection time zone.
ALTER TABLE "InvexDispatch" ADD COLUMN "reservedUntil" TIMESTAMP(3);
CREATE TABLE "InvexDispatchLot" (
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "dispatchId" TEXT NOT NULL,
  "dispatchItemId" TEXT NOT NULL REFERENCES "InvexDispatchItem"(id) ON DELETE CASCADE,
  "warehouseId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "locationCode" TEXT NOT NULL,
  "levelId" TEXT NOT NULL,
  "batchNumber" TEXT,
  "expirationDate" DATE,
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY ("dispatchItemId","levelId"),
  FOREIGN KEY ("companyId","branchId","dispatchId","warehouseId")
    REFERENCES "InvexDispatch"("companyId","branchId",id,"warehouseId"),
  FOREIGN KEY ("companyId","branchId","levelId")
    REFERENCES "InvexInventoryLevel"("companyId","branchId",id)
);
CREATE INDEX dispatch_lot_document_idx ON "InvexDispatchLot"("companyId","branchId","dispatchId");
CREATE INDEX dispatch_lot_available_idx ON "InvexDispatchLot"("companyId","branchId","productId","levelId");
ALTER TABLE "InvexDispatchLot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvexDispatchLot" FORCE ROW LEVEL SECURITY;
CREATE POLICY dispatch_lot_scope ON "InvexDispatchLot" FOR ALL TO invex_runtime
 USING ("companyId" = current_setting('app.company_id',true))
 WITH CHECK ("companyId" = current_setting('app.company_id',true));
GRANT SELECT, INSERT, DELETE ON "InvexDispatchLot" TO invex_runtime;

CREATE FUNCTION invex_guard_dispatch_lot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lot "InvexDispatchLot"%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Replace allocations only in draft'; END IF;
  IF TG_OP = 'INSERT' THEN lot := NEW; ELSE lot := OLD; END IF;
  PERFORM 1 FROM "InvexDispatch" WHERE id = lot."dispatchId" AND "companyId" = lot."companyId"
    AND "branchId" = lot."branchId" AND status = 'DRAFT' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Signed lots are immutable'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  PERFORM 1 FROM "InvexDispatchItem" i
    JOIN "InvexInventoryLevel" l ON l.id = lot."levelId" AND l."companyId" = i."companyId"
      AND l."branchId" = i."branchId" AND l."warehouseId" = i."warehouseId"
      AND l."locationId" = i."locationId" AND l."productId" = i."productId"
    WHERE i.id = lot."dispatchItemId" AND i."dispatchId" = lot."dispatchId"
      AND i."companyId" = lot."companyId" AND i."branchId" = lot."branchId"
      AND i."warehouseId" = lot."warehouseId" AND i."locationId" = lot."locationId"
      AND i."productId" = lot."productId" AND lot.quantity <= i.quantity
      AND l."batchNumber" IS NOT DISTINCT FROM lot."batchNumber"
      AND l."expirationDate" IS NOT DISTINCT FROM lot."expirationDate";
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid dispatch lot'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_dispatch_lot BEFORE INSERT OR UPDATE OR DELETE ON "InvexDispatchLot"
FOR EACH ROW EXECUTE FUNCTION invex_guard_dispatch_lot();

-- Check again at the actual transition to signed, after any waits for locks.
CREATE FUNCTION invex_check_dispatch_lots() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'CONFIRMED' AND OLD.status = 'DRAFT' THEN
    IF OLD."reservedUntil" IS NULL OR OLD."reservedUntil" <= (clock_timestamp() AT TIME ZONE 'UTC') OR EXISTS (
      SELECT 1 FROM "InvexDispatchItem" i
      LEFT JOIN "InvexDispatchLot" a ON a."dispatchItemId" = i.id AND a."dispatchId" = i."dispatchId"
        AND a."companyId" = i."companyId" AND a."branchId" = i."branchId"
        AND a."productId" = i."productId" AND a."locationId" = i."locationId"
        AND a."warehouseId" = i."warehouseId"
      WHERE i."companyId" = OLD."companyId" AND i."branchId" = OLD."branchId" AND i."dispatchId" = OLD.id
      GROUP BY i.id, i.quantity
      HAVING COALESCE(sum(a.quantity),0) <> i.quantity
        OR min(a."expirationDate") < (clock_timestamp() AT TIME ZONE 'America/Caracas')::date
    ) THEN RAISE EXCEPTION 'Missing or expired lot reservation'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_dispatch_lots BEFORE UPDATE OF status ON "InvexDispatch"
FOR EACH ROW EXECUTE FUNCTION invex_check_dispatch_lots();
COMMIT;
