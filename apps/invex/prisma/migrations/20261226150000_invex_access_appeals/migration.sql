-- Appeals do not grant operational access. Existing records are preserved.
ALTER TYPE public."InvexApprovalAction" ADD VALUE IF NOT EXISTS 'USER_REACTIVATED';
CREATE TYPE public."InvexAppealKind" AS ENUM ('COMPANY', 'USER');
CREATE TYPE public."InvexAppealStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE public."InvexAccessAppeal" (
  "id" TEXT PRIMARY KEY,
  "companyId" TEXT NOT NULL REFERENCES public."Company"("id") ON DELETE RESTRICT,
  "userId" TEXT NOT NULL REFERENCES public."User"("id") ON DELETE RESTRICT,
  "kind" public."InvexAppealKind" NOT NULL,
  "status" public."InvexAppealStatus" NOT NULL DEFAULT 'PENDING',
  "reason" TEXT NOT NULL CHECK (length(trim("reason")) BETWEEN 10 AND 1000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewedByAdminId" TEXT REFERENCES public."PlatformAdmin"("id") ON DELETE RESTRICT,
  "decisionReason" TEXT,
  CONSTRAINT "InvexAccessAppeal_review_consistency" CHECK (
    ("status" = 'PENDING' AND "reviewedAt" IS NULL AND "reviewedByAdminId" IS NULL AND "decisionReason" IS NULL)
    OR ("status" <> 'PENDING' AND "reviewedAt" IS NOT NULL AND "reviewedByAdminId" IS NOT NULL
      AND "decisionReason" IS NOT NULL AND length(trim("decisionReason")) BETWEEN 5 AND 500)
  )
);
CREATE INDEX "InvexAccessAppeal_status_createdAt_id_idx" ON public."InvexAccessAppeal"("status", "createdAt", "id");
CREATE INDEX "InvexAccessAppeal_companyId_createdAt_idx" ON public."InvexAccessAppeal"("companyId", "createdAt");
CREATE INDEX "InvexAccessAppeal_userId_createdAt_idx" ON public."InvexAccessAppeal"("userId", "createdAt");
CREATE UNIQUE INDEX "InvexAccessAppeal_pending_company_key" ON public."InvexAccessAppeal"("companyId")
  WHERE "kind" = 'COMPANY' AND "status" = 'PENDING';
CREATE UNIQUE INDEX "InvexAccessAppeal_pending_user_key" ON public."InvexAccessAppeal"("userId")
  WHERE "kind" = 'USER' AND "status" = 'PENDING';

ALTER TABLE public."InvexAccessAppeal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."InvexAccessAppeal" FORCE ROW LEVEL SECURITY;
GRANT SELECT ("role") ON public."User" TO invex_auth;
GRANT SELECT ("id", "approvalStatus", "archivedAt") ON public."Company" TO invex_auth;
CREATE POLICY invex_auth_appeal_company_lookup ON public."Company" FOR SELECT TO invex_auth
  USING (EXISTS (SELECT 1 FROM public."User" u WHERE u."companyId" = "Company"."id"
    AND u."email" = current_setting('app.user_email', true) AND u."passwordHash" IS NOT NULL));
CREATE POLICY invex_auth_appeal_read ON public."InvexAccessAppeal" FOR SELECT TO invex_auth
  USING (EXISTS (SELECT 1 FROM public."User" u WHERE u."id" = "InvexAccessAppeal"."userId"
    AND u."companyId" = "InvexAccessAppeal"."companyId" AND u."email" = current_setting('app.user_email', true)));
CREATE POLICY invex_auth_appeal_insert ON public."InvexAccessAppeal" FOR INSERT TO invex_auth
  WITH CHECK ("status" = 'PENDING' AND EXISTS (
    SELECT 1 FROM public."User" u JOIN public."Company" c ON c."id" = u."companyId"
    WHERE u."id" = "InvexAccessAppeal"."userId" AND u."companyId" = "InvexAccessAppeal"."companyId"
      AND u."email" = current_setting('app.user_email', true) AND u."passwordHash" IS NOT NULL
      AND (( "InvexAccessAppeal"."kind" = 'COMPANY' AND u."role" = 'GERENTE' AND u."status" <> 'PENDING'
          AND c."approvalStatus" = 'SUSPENDED')
        OR ("InvexAccessAppeal"."kind" = 'USER' AND u."status" = 'SUSPENDED'
          AND c."approvalStatus" = 'APPROVED' AND c."archivedAt" IS NULL))
  ));
GRANT SELECT, INSERT ON public."InvexAccessAppeal" TO invex_auth;
CREATE POLICY invex_platform_appeal_read ON public."InvexAccessAppeal" FOR SELECT TO invex_platform_admin USING (true);
CREATE POLICY invex_platform_appeal_update ON public."InvexAccessAppeal" FOR UPDATE TO invex_platform_admin
  USING ("status" = 'PENDING')
  WITH CHECK ("status" IN ('APPROVED', 'REJECTED') AND "reviewedByAdminId" = current_setting('app.platform_admin_id', true));
GRANT SELECT ON public."InvexAccessAppeal" TO invex_platform_admin;
GRANT UPDATE ("status", "reviewedAt", "reviewedByAdminId", "decisionReason") ON public."InvexAccessAppeal" TO invex_platform_admin;

-- Archived companies may only be restored through a platform-admin review.
-- Preserve all other fields and keep the original archive event in the audit.
CREATE OR REPLACE FUNCTION public.invex_reject_archived_company_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."archivedAt" IS NOT NULL THEN
    IF NOT (
      pg_has_role(current_user, 'invex_platform_admin', 'USAGE')
      AND coalesce(current_setting('app.platform_admin_id', true), '') <> ''
      AND NEW."approvalStatus" = 'APPROVED'
      AND NEW."archivedAt" IS NULL AND NEW."archivedByAdminId" IS NULL AND NEW."archiveReason" IS NULL
      AND NEW."suspendedAt" IS NULL AND NEW."suspendedByAdminId" IS NULL AND NEW."suspensionReason" IS NULL
      AND (to_jsonb(NEW) - ARRAY['approvalStatus','archivedAt','archivedByAdminId','archiveReason',
        'suspendedAt','suspendedByAdminId','suspensionReason','approvedAt','approvedByAdminId','updatedAt'])
        = (to_jsonb(OLD) - ARRAY['approvalStatus','archivedAt','archivedByAdminId','archiveReason',
        'suspendedAt','suspendedByAdminId','suspensionReason','approvedAt','approvedByAdminId','updatedAt'])
    ) THEN
      RAISE EXCEPTION 'Archived Invex companies are immutable outside platform restoration' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
