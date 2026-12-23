# Invex isolated database bootstrap

Invex now owns its Prisma schema and migrations. Deploy it against a dedicated PostgreSQL database. Its tenant, user, branch, role, product, registration, approval, warehouse and order records have no foreign keys to KR POS. Product and branch data are local to Invex.

## Database roles and URLs

Provision the no-login group roles in `apps/invex/prisma/bootstrap/roles.sql` as a PostgreSQL administrator. Create one separate login for each URL and grant it only the matching group role. The migration login must be able to `SET ROLE invex_owner`; it is never used by the application.

| URL | Group role | Access |
| --- | --- | --- |
| `DATABASE_URL` | `invex_runtime` | Tenant-scoped reads and writes for Company, Branch, CompanyRole, User, Product and warehouse/order tables. |
| `AUTH_DATABASE_URL` | `invex_auth` | LoginAttempt rows for one exact `app.login_key`; account lookup by one `app.user_email`; platform-admin login lookup by one `app.platform_admin_email`. |
| `SIGNUP_DATABASE_URL` | `invex_signup` | RegistrationRequest insert/read/update under the registration GUCs; insert/read for the pending company, owner, branch, role, warehouse and location created during signup. |
| `PLATFORM_ADMIN_DATABASE_URL` | `invex_platform_admin` | Review registration requests, approve/suspend companies and owners, read the platform admin account, and append/read approval audit rows. No warehouse/order access. |
| `MIGRATION_DATABASE_URL` | `invex_owner` | Prisma migrations only. Configure the login so the session runs as `invex_owner`; do not add this URL to runtime service configuration. |

The role policies assume the application login inherits exactly its corresponding group role. Do not make an application login a member of `invex_owner`, and do not make `invex_runtime` a table owner or grant it `BYPASSRLS`. The owner/migration role has `BYPASSRLS` so schema operations do not depend on tenant context; it must stay isolated from the service.

## Tenant context and RLS

`withTenant(companyId, ...)` opens one transaction and sets `app.company_id` transaction-locally before any tenant query. It rejects an empty tenant id. Missing context makes the PostgreSQL equality policy evaluate to NULL, so reads and writes fail closed. `Company` is the root record and is scoped by `id`; all other tenant tables are scoped by their `companyId` column.

The auth, signup and platform-admin helpers must set these exact transaction-local GUCs:

| GUC | Purpose |
| --- | --- |
| `app.user_email` | Limit `invex_auth` User lookup to one normalized email. |
| `app.platform_admin_email` | Limit platform-admin login lookup to one normalized email. |
| `app.login_key` | Limit login-attempt reads/writes to one exact counter key. |
| `app.registration_email` | Limit new registration lookup and insert to one normalized email. |
| `app.registration_id` | Limit confirmation/resend update to one verification request id. |
| `app.company_id` | Limit tenant creation or operational access to one tenant id. |
| `app.platform_admin_id` | Limit platform-admin self lookup and bind audit inserts to the signed-in admin. |

Signup can only insert a pending Company and pending owner plus the initial local branch/role/warehouse/location. Runtime tenant policies are broader but still company-scoped. Platform admin policies allow approval updates to Company/User and RegistrationRequest; audit rows are append-only through the platform-admin role. Global tables have no runtime policy. This separates the registration, auth and approval flows from operational database access.

These policies protect against missing tenant filters and cross-tenant mistakes in application queries. The GUC values are application context, so database credentials remain trusted server-only secrets; SQL injection or access to a role credential would defeat the application boundary.

## Migration and rollback notes

The initial migration creates the isolated Invex schema and its RLS policies. It has not been applied to production. Provision roles and the new database first, then run the schema migration with `MIGRATION_DATABASE_URL`. Never point it at the KR POS database or the currently deployed shared Invex database.

To carry the existing Invex history into this database:

1. Keep the currently deployed database and R2 bucket intact while preparing the copy. Take a PostgreSQL backup and record counts for each Invex warehouse/order table.
2. Pause Invex writes for the final export. Copy existing Invex purchase orders, items, attachments, receipts, dispatches, barcode history, inventory levels, warehouses, locations and stock movements. Preserve operational row IDs and each `objectKey` value. Do not copy invoice bytes into PostgreSQL; keep the private R2 objects where they are.
3. Import the product and branch catalog into the new local Invex tables. Keep existing tenant/branch/product IDs where possible so historic references and R2 prefixes remain stable. Those values are local identifiers after import, not KR POS foreign keys or live synchronization links.
4. Do not reuse KR POS password hashes or session credentials. Create a separate Invex owner account with a fresh Invex password. Historical actor ids/names remain scalar audit snapshots and do not require a KR POS User record.
5. Compare table counts, order totals, attachment `objectKey` values and R2 object availability before switching the app to the new database URLs. Do not delete the source DB or R2 objects during the rollback window.
6. If rollback is needed before Invex writes reopen, restore the prior service/database configuration. If new writes have already occurred, stop writes and export/reconcile that delta before switching back; do not silently discard post-cutover warehouse activity.

The existing shared database and R2 objects are not altered by this schema work. Data transfer, production credentials and cutover need a separate reviewed deployment step.
