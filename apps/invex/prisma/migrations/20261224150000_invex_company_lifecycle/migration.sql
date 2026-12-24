-- Preserve tenant records and signed movements when access is removed.
ALTER TYPE public."InvexApprovalAction" ADD VALUE IF NOT EXISTS 'DELETED';
ALTER TYPE public."InvexApprovalAction" ADD VALUE IF NOT EXISTS 'CONTACT_UPDATED';

ALTER TABLE public."Company"
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "archivedByAdminId" TEXT,
  ADD COLUMN "archiveReason" TEXT,
  ADD COLUMN "fiscalLegalName" TEXT,
  ADD COLUMN "fiscalRif" TEXT,
  ADD COLUMN "fiscalAddress" TEXT,
  ADD COLUMN "fiscalPhone" TEXT,
  ADD COLUMN "businessCountry" TEXT,
  ADD COLUMN "businessWhatsapp" TEXT,
  ADD COLUMN "businessInstagram" TEXT,
  ADD COLUMN "contactName" TEXT,
  ADD COLUMN "contactEmail" TEXT,
  ADD COLUMN "ownerPhone" TEXT,
  ADD CONSTRAINT "Company_archivedByAdminId_fkey" FOREIGN KEY ("archivedByAdminId")
    REFERENCES public."PlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Company_archive_consistency" CHECK (
    ("archivedAt" IS NULL AND "archivedByAdminId" IS NULL AND "archiveReason" IS NULL)
    OR ("archivedAt" IS NOT NULL AND "archivedByAdminId" IS NOT NULL
      AND "archiveReason" IS NOT NULL AND length(trim("archiveReason")) >= 5
      AND "approvalStatus" = 'SUSPENDED')
  );

ALTER TABLE public."RegistrationRequest"
  ADD COLUMN "fiscalLegalName" TEXT,
  ADD COLUMN "fiscalRif" TEXT,
  ADD COLUMN "fiscalAddress" TEXT,
  ADD COLUMN "fiscalPhone" TEXT,
  ADD COLUMN "businessCountry" TEXT,
  ADD COLUMN "businessWhatsapp" TEXT,
  ADD COLUMN "businessInstagram" TEXT,
  ADD COLUMN "ownerPhone" TEXT;

-- An archived company cannot accidentally be reactivated or overwritten.
CREATE FUNCTION public.invex_reject_archived_company_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."archivedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Archived Invex companies are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invex_immutable_archived_company BEFORE UPDATE ON public."Company"
  FOR EACH ROW EXECUTE FUNCTION public.invex_reject_archived_company_update();

-- Tenant runtime needs to read its company, never change platform access or
-- delete a tenant root (which would cascade into inventory history).
REVOKE INSERT, UPDATE, DELETE ON public."Company" FROM invex_runtime;

GRANT SELECT ("name", "phone", "approvedAt", "rejectedAt", "rejectionReason",
  "suspendedAt", "suspensionReason", "createdAt", "updatedAt",
  "archivedAt", "archivedByAdminId", "archiveReason", "fiscalLegalName",
  "fiscalRif", "fiscalAddress", "fiscalPhone", "businessCountry",
  "businessWhatsapp", "businessInstagram", "contactName", "contactEmail", "ownerPhone")
  ON public."Company" TO invex_platform_admin;
GRANT UPDATE ("phone", "archivedAt", "archivedByAdminId", "archiveReason",
  "fiscalLegalName", "fiscalRif", "fiscalAddress", "fiscalPhone", "businessCountry",
  "businessWhatsapp", "businessInstagram", "contactName", "contactEmail", "ownerPhone")
  ON public."Company" TO invex_platform_admin;
GRANT INSERT ("fiscalLegalName", "fiscalRif", "fiscalAddress", "fiscalPhone", "businessCountry",
  "businessWhatsapp", "businessInstagram", "contactName", "contactEmail", "ownerPhone")
  ON public."Company" TO invex_signup;
GRANT SELECT ("id", "firstName", "lastName", "phone", "role", "status", "createdAt", "tokenVersion")
  ON public."User" TO invex_platform_admin;
GRANT UPDATE ("tokenVersion") ON public."User" TO invex_platform_admin;
GRANT SELECT ("fiscalLegalName", "fiscalRif", "fiscalAddress", "fiscalPhone", "businessCountry",
  "businessWhatsapp", "businessInstagram", "ownerPhone")
  ON public."RegistrationRequest" TO invex_platform_admin;
