-- Preserve all existing companies, users, registration requests and history.
-- Passwordless historical rows cannot authenticate and must not reserve a
-- credentialed Invex email. Build the replacement indexes before dropping
-- the original ones so uniqueness is continuously enforced.
BEGIN;
CREATE UNIQUE INDEX "User_credentialed_email_key"
  ON public."User" ("email") WHERE "passwordHash" IS NOT NULL;
CREATE UNIQUE INDEX "RegistrationRequest_unassigned_pending_email_key"
  ON public."RegistrationRequest" ("email")
  WHERE "status" = 'PENDING' AND "companyId" IS NULL;
DROP INDEX public."User_email_key";
DROP INDEX public."RegistrationRequest_email_key";
-- The old claim policy is no longer used. New registrations always create
-- a new tenant and a new owner. Existing rows remain untouched.
DROP POLICY IF EXISTS invex_signup_user_claim_update ON public."User";
REVOKE UPDATE ("passwordHash", "firstName", "lastName", "phone")
  ON TABLE public."User" FROM invex_signup;
COMMIT;
