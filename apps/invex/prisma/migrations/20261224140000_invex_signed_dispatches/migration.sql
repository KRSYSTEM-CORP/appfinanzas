-- Preserve existing references and assign numeric identifiers in chronological
-- order. Historical signatures and recipients are deliberately left unknown.
BEGIN;
LOCK TABLE "InvexDispatch" IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE "InvexDispatch" ADD COLUMN "sequenceNumber" INTEGER,
    ADD COLUMN "recipientName" TEXT, ADD COLUMN "confirmedByName" TEXT, ADD COLUMN "signatureData" JSONB;
ALTER TABLE "InvexDispatchItem" ADD COLUMN "productName" TEXT, ADD COLUMN "productUnit" TEXT;
CREATE INDEX "StockMovement_invex_dispatch_source_idx" ON "StockMovement"
  ("companyId", "branchId", "sourceId", "productId") WHERE "sourceType" = 'invex_dispatch';

WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY "companyId" ORDER BY "createdAt", id)::integer AS number
  FROM "InvexDispatch"
)
UPDATE "InvexDispatch" d SET "sequenceNumber" = n.number FROM numbered n WHERE d.id = n.id;
-- Preserve historical labels from the original stock movements where available.
-- Legacy catalog/user values are captured once only when the original label is absent.
UPDATE "InvexDispatchItem" i SET
  "productName" = COALESCE(
    (SELECT NULLIF(btrim(m."productName"), '') FROM "StockMovement" m
      WHERE m."companyId" = i."companyId" AND m."branchId" = i."branchId"
        AND m."sourceType" = 'invex_dispatch' AND m."sourceId" = i."dispatchId" AND m."productId" = i."productId"
      ORDER BY m."createdAt", m.id LIMIT 1),
    (SELECT p.name FROM "Product" p WHERE p."companyId" = i."companyId" AND p."branchId" = i."branchId" AND p.id = i."productId")
  ),
  "productUnit" = (SELECT p.unit FROM "Product" p WHERE p."companyId" = i."companyId" AND p."branchId" = i."branchId" AND p.id = i."productId")
FROM "InvexDispatch" d
WHERE d.id = i."dispatchId" AND d."companyId" = i."companyId" AND d."branchId" = i."branchId" AND d.status = 'CONFIRMED';

UPDATE "InvexDispatch" d SET "confirmedByName" = COALESCE(
  (SELECT NULLIF(btrim(m."actorName"), '') FROM "StockMovement" m
    WHERE m."companyId" = d."companyId" AND m."branchId" = d."branchId"
      AND m."sourceType" = 'invex_dispatch' AND m."sourceId" = d.id
      AND NULLIF(btrim(m."actorName"), '') IS NOT NULL
    ORDER BY m."createdAt", m.id LIMIT 1),
  (SELECT COALESCE(NULLIF(btrim(concat_ws(' ', u."firstName", u."lastName")), ''), u.email)
    FROM "User" u WHERE u.id = d."confirmedById" AND u."companyId" = d."companyId")
) WHERE d.status = 'CONFIRMED';
ALTER TABLE "InvexDispatch" ALTER COLUMN "sequenceNumber" SET NOT NULL;
CREATE UNIQUE INDEX "InvexDispatch_companyId_sequenceNumber_key" ON "InvexDispatch"("companyId", "sequenceNumber");
ALTER TABLE "InvexDispatch" ADD CONSTRAINT "dispatch_number_positive" CHECK ("sequenceNumber" > 0);
ALTER TABLE "InvexDispatch" ADD CONSTRAINT "dispatch_signature_size" CHECK (
  "signatureData" IS NULL OR octet_length("signatureData"::text) <= 65536
);

CREATE TABLE "InvexDispatchCounter" (
  "companyId" TEXT PRIMARY KEY,
  "lastNumber" INTEGER NOT NULL CHECK ("lastNumber" > 0)
);
INSERT INTO "InvexDispatchCounter" ("companyId", "lastNumber")
SELECT "companyId", max("sequenceNumber") FROM "InvexDispatch" GROUP BY "companyId";
ALTER TABLE "InvexDispatchCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvexDispatchCounter" FORCE ROW LEVEL SECURITY;
CREATE POLICY dispatch_counter_tenant ON "InvexDispatchCounter" FOR ALL TO invex_runtime
  USING ("companyId" = current_setting('app.company_id', true))
  WITH CHECK ("companyId" = current_setting('app.company_id', true));
GRANT SELECT, INSERT, UPDATE ON "InvexDispatchCounter" TO invex_runtime;

CREATE FUNCTION invex_assign_dispatch_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "InvexDispatchCounter" ("companyId", "lastNumber") VALUES (NEW."companyId", 1)
  ON CONFLICT ("companyId") DO UPDATE SET "lastNumber" = "InvexDispatchCounter"."lastNumber" + 1
  RETURNING "lastNumber" INTO NEW."sequenceNumber";
  RETURN NEW;
END $$;
CREATE TRIGGER assign_dispatch_number BEFORE INSERT ON "InvexDispatch"
FOR EACH ROW EXECUTE FUNCTION invex_assign_dispatch_number();

-- Validate bounded vector strokes in the database as well as in the action.
CREATE FUNCTION invex_valid_dispatch_signature(data jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE stroke jsonb; point jsonb; n integer := 0; x numeric; y numeric; moved boolean := false;
  px numeric; py numeric;
BEGIN
  IF data IS NULL OR jsonb_typeof(data) <> 'array' OR jsonb_array_length(data) NOT BETWEEN 1 AND 32
    OR octet_length(data::text) > 65536 THEN RETURN false; END IF;
  FOR stroke IN SELECT value FROM jsonb_array_elements(data) LOOP
    IF jsonb_typeof(stroke) <> 'array' OR jsonb_array_length(stroke) NOT BETWEEN 2 AND 1600 THEN RETURN false; END IF;
    px := NULL; py := NULL;
    FOR point IN SELECT value FROM jsonb_array_elements(stroke) LOOP
      n := n + 1;
      IF n > 1600 OR jsonb_typeof(point) <> 'array' OR jsonb_array_length(point) <> 2
        OR jsonb_typeof(point->0) <> 'number' OR jsonb_typeof(point->1) <> 'number' THEN RETURN false; END IF;
      x := (point->>0)::numeric; y := (point->>1)::numeric;
      IF x < 0 OR x > 1000 OR y < 0 OR y > 1000 OR x <> trunc(x) OR y <> trunc(y) THEN RETURN false; END IF;
      IF px IS NOT NULL AND (abs(x-px) + abs(y-py)) >= 3 THEN moved := true; END IF;
      px := x; py := y;
    END LOOP;
  END LOOP;
  RETURN moved;
EXCEPTION WHEN others THEN RETURN false;
END $$;

CREATE FUNCTION invex_protect_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN RAISE EXCEPTION 'Dispatch must start as draft'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Dispatch cannot be deleted';
  END IF;
  IF OLD.status = 'CONFIRMED' THEN RAISE EXCEPTION 'Confirmed dispatch is immutable'; END IF;
  IF NEW."companyId" <> OLD."companyId" OR NEW."branchId" <> OLD."branchId"
     OR NEW."sequenceNumber" <> OLD."sequenceNumber" OR NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'Dispatch identity is immutable';
  END IF;
  IF NEW.status = 'CONFIRMED' AND (
    OLD.status <> 'DRAFT' OR NEW."confirmedAt" IS NULL OR NEW."confirmedById" IS NULL
    OR NEW."confirmedByName" IS NULL OR char_length(btrim(NEW."confirmedByName")) NOT BETWEEN 1 AND 320
    OR NEW."recipientName" IS NULL OR char_length(btrim(NEW."recipientName")) NOT BETWEEN 2 AND 160
    OR NOT invex_valid_dispatch_signature(NEW."signatureData")
    OR NOT EXISTS (SELECT 1 FROM "InvexDispatchItem" i WHERE i."companyId" = NEW."companyId"
      AND i."branchId" = NEW."branchId" AND i."dispatchId" = NEW.id)
    OR EXISTS (
      SELECT 1 FROM (
        SELECT "productId", sum(quantity) AS quantity FROM "InvexDispatchItem"
        WHERE "companyId" = NEW."companyId" AND "branchId" = NEW."branchId" AND "dispatchId" = NEW.id
        GROUP BY "productId"
      ) i LEFT JOIN (
        SELECT "productId", sum("quantityChange") AS quantity FROM "StockMovement"
        WHERE "companyId" = NEW."companyId" AND "branchId" = NEW."branchId"
          AND "sourceType" = 'invex_dispatch' AND "sourceId" = NEW.id
        GROUP BY "productId"
      ) m ON m."productId" = i."productId" WHERE m.quantity IS NULL OR m.quantity <> -i.quantity
    )
    OR EXISTS (
      SELECT 1 FROM "StockMovement" m WHERE m."companyId" = NEW."companyId" AND m."branchId" = NEW."branchId"
        AND m."sourceType" = 'invex_dispatch' AND m."sourceId" = NEW.id
        AND NOT EXISTS (SELECT 1 FROM "InvexDispatchItem" i WHERE i."companyId" = NEW."companyId"
          AND i."branchId" = NEW."branchId" AND i."dispatchId" = NEW.id AND i."productId" = m."productId")
    )
  ) THEN RAISE EXCEPTION 'A signed dispatch with items is required'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_dispatch BEFORE INSERT OR UPDATE OR DELETE ON "InvexDispatch"
FOR EACH ROW EXECUTE FUNCTION invex_protect_dispatch();

-- Serialize line changes against confirmation by locking the parent row.
CREATE FUNCTION invex_protect_dispatch_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status "InvexDocumentStatus"; c text; b text; d text;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."companyId" <> OLD."companyId" OR NEW."branchId" <> OLD."branchId"
      OR NEW."dispatchId" <> OLD."dispatchId" OR NEW.id <> OLD.id) THEN
    RAISE EXCEPTION 'Dispatch line identity is immutable';
  END IF;
  IF TG_OP = 'INSERT' THEN c := NEW."companyId"; b := NEW."branchId"; d := NEW."dispatchId";
  ELSE c := OLD."companyId"; b := OLD."branchId"; d := OLD."dispatchId"; END IF;
  SELECT status INTO parent_status FROM "InvexDispatch"
    WHERE "companyId" = c AND "branchId" = b AND id = d FOR UPDATE;
  IF parent_status IS NULL OR parent_status <> 'DRAFT' THEN RAISE EXCEPTION 'Dispatch lines are immutable'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_dispatch_item BEFORE INSERT OR UPDATE OR DELETE ON "InvexDispatchItem"
FOR EACH ROW EXECUTE FUNCTION invex_protect_dispatch_item();

CREATE FUNCTION invex_protect_dispatch_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status "InvexDocumentStatus";
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."sourceType" = 'invex_dispatch' THEN
      SELECT status INTO parent_status FROM "InvexDispatch" WHERE "companyId" = NEW."companyId"
        AND "branchId" = NEW."branchId" AND id = NEW."sourceId" FOR UPDATE;
      IF parent_status IS NULL OR parent_status <> 'DRAFT' THEN RAISE EXCEPTION 'Dispatch movement is immutable'; END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."sourceType" = 'invex_dispatch' THEN RAISE EXCEPTION 'Dispatch movement is immutable'; END IF;
  IF TG_OP = 'UPDATE' AND NEW."sourceType" = 'invex_dispatch' THEN RAISE EXCEPTION 'Dispatch movement is immutable'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_dispatch_movement BEFORE INSERT OR UPDATE OR DELETE ON "StockMovement"
FOR EACH ROW EXECUTE FUNCTION invex_protect_dispatch_movement();
COMMIT;
