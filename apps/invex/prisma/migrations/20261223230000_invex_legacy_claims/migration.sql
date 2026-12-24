-- Allow each existing company user to claim an Invex account independently.
DROP INDEX "RegistrationRequest_companyId_key";
CREATE INDEX "RegistrationRequest_companyId_idx" ON "RegistrationRequest"("companyId");

-- The import marker is written atomically with the copied legacy snapshot.
CREATE TABLE "InvexDataMigration" (
    "key" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvexDataMigration_pkey" PRIMARY KEY ("key")
);

-- An email-verified migrated user may set an Invex password once. KR POS
-- credentials and PINs are never copied into this database.
CREATE POLICY invex_signup_user_claim_update ON public."User"
    FOR UPDATE TO invex_signup
    USING (
        "companyId" = current_setting('app.company_id', true)
        AND "email" = current_setting('app.registration_email', true)
        AND "status" = 'PENDING'
        AND "passwordHash" IS NULL
    )
    WITH CHECK (
        "companyId" = current_setting('app.company_id', true)
        AND "email" = current_setting('app.registration_email', true)
        AND "status" = 'PENDING'
    );

GRANT UPDATE ("passwordHash", "firstName", "lastName", "phone")
    ON TABLE public."User" TO invex_signup;
GRANT SELECT ("approvalStatus") ON TABLE public."Company" TO invex_signup;
GRANT SELECT ("isSuperAdmin") ON TABLE public."User" TO invex_auth;
GRANT SELECT ("companyId", "email", "status")
    ON TABLE public."User" TO invex_platform_admin;
