# Invex registration and approval specification

## Goal

Let a business create an Invex account from Invex itself. Keep the account pending until a KR System platform administrator approves it. Keep the Invex service and customer identities separate from KR POS.

## User journeys

1. A business owner opens /registro, enters company name, their name, email, phone and password, accepts terms and completes the anti-bot check.
2. Invex emails a six-digit verification code. The code is hashed, expires after 10 minutes, permits at most five attempts and can be resent with a cooldown.
3. After email confirmation, Invex creates its own tenant and owner account as PENDING. It does not create an operational session or allow access to inventory, invoices or reports.
4. An Invex platform administrator signs in through the separate admin area, reviews the request and approves, rejects or suspends it with a recorded decision and reason.
5. Approval activates the tenant owner and sends an email notice. The owner signs in to Invex, selects a branch and manages Invex roles and permissions.
6. Users in a tenant can access only that tenant's data. New tenants create and manage their own products and branches directly in Invex; there is no KR POS catalog linkage or ongoing synchronization.

## Data and security

- Deploy Invex to a separate PostgreSQL database and least-privilege role on the current VPS.
- Store Invex tenants, users, roles, branches, products, warehouse movements, registration requests, platform admins and approval audit rows in that database.
- Use separate password hashes, login-attempt limits, session signing secret and cookie name. Never authenticate a customer by querying the KR POS User table.
- Keep each new catalog, branch list and stock fully independent from KR POS. Do not import or synchronize them. A one-time local snapshot of only rows referenced by legacy Invex history may be used to preserve that history during migration; it creates no continuing link.
- Store only hashed verification/one-time codes. Use generic responses that do not disclose whether an email is registered.
- Enforce tenant scope in every query and in PostgreSQL RLS. Pending or rejected tenants cannot receive an operational session.
- Store invoices in private R2 under tenant-scoped object keys. Keep old object keys readable during migration; do not copy invoice bytes into PostgreSQL.
- Do not alter or drop KR POS tables. Preserve the current Invex database/tables and R2 objects through the rollback window.

## Acceptance criteria

- A user can register and verify an email from Invex without a KR POS account.
- New registrations remain pending and cannot reach any warehouse, purchase, barcode or report route.
- A platform admin can approve/reject/suspend registrations; each action records reviewer, timestamp and reason.
- Only the approved tenant owner can create tenant users and roles; permissions are checked on the server.
- Separate tenants cannot read or mutate one another's data, even with a forged tenant ID.
- Invex continues to run on the same VPS and subdomain with its own database role and auth secret.
- R2 invoices remain private and accessible only through authorization-checked short-lived signed URLs.
- Migration and rollback preserve the currently deployed Invex records and KR POS operation.

## Owner decisions

- Keep every tenant's catalog fully independent in Invex.
- Use the current KR System platform superadmin email for the initial Invex platform admin. Its Invex password and session are independent.
