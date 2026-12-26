# Invex

Invex is a standalone multi-company warehouse system served at `invex.krsystem-corp.com`. Companies register directly in Invex, verify their email and wait for a KR System platform administrator to approve access. Invex has its own PostgreSQL database, users, passwords, sessions, roles, branches, products and stock. It does not authenticate with KR POS or synchronize catalogs or stock.

The responsive interface supports desktop and phones. A USB/Bluetooth barcode gun works as a keyboard; phones use the rear camera over HTTPS.

## Modules

- **Almacén:** quantities by product, warehouse and location, with stock thresholds.
- **Órdenes de compra:** purchase history by supplier, date, invoice and products. It does not record payments, accounts payable or accounting.
- **Entradas:** scan and confirm received products and quantities against purchase orders. Stock changes only after confirmation.
- **Salidas:** permitted users scan items and quantities; confirmation updates Invex stock and records the user.
- **Códigos:** product catalog, editing and removal from the active catalog, barcode lookup/history, internal Code128 generation and 50 × 30 mm printable labels.
- **Reportes:** purchase orders grouped by day, week, month, quarter or year, with date filters.

## Identity and tenant access

`/registro` asks for company and owner details, password, consent and a Turnstile check. Invex sends a six-digit code that expires after ten minutes and allows five attempts. After email confirmation, the company and owner are created as pending. No warehouse or report route grants access before a platform administrator approves the request. The approval decision and reason are recorded in Invex.

The initial platform admin is provisioned through the one-time bootstrap script with an email chosen for Invex and an Invex-only password. No account is linked to another application. An email already used elsewhere can be used independently. See `docs/INVEX-DATABASE-BOOTSTRAP.md` for database roles and the safe bootstrap sequence.

Each company owns its users, roles, branches and products. The approved owner manages its users and permissions. Every operational query runs in `withTenant(companyId, ...)` and PostgreSQL RLS enforces the same tenant boundary.

## Environment variables

See `.env.example`. The application uses four purpose-specific URLs into a dedicated `kr_invex` PostgreSQL database:

- `DATABASE_URL`: tenant operational role (`invex_runtime`).
- `AUTH_DATABASE_URL`: exact-email account lookup and rate-limit counters (`invex_auth`).
- `SIGNUP_DATABASE_URL`: email verification and creation of the initial pending tenant (`invex_signup`).
- `PLATFORM_ADMIN_DATABASE_URL`: review, approval and audit (`invex_platform_admin`).
- `INVEX_AUTH_SECRET` and `INVEX_PLATFORM_ADMIN_AUTH_SECRET`: unrelated session signing keys for customers and platform admin.
- `NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY` and `INVEX_TURNSTILE_SECRET_KEY`: Invex-specific Turnstile keys. The public site key is embedded into the image at build time.
- `RESEND_API_KEY` and `INVEX_RESEND_FROM_EMAIL`: code and decision notices.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`: server-only credentials for private invoice objects.
- `MIGRATION_DATABASE_URL`: used only for Prisma migrations; never put it in the runtime container environment.

Production validates that all four runtime connections use distinct logins on the same dedicated kr_invex database. The current private Docker connection to postgres:5432 has TLS disabled; other hosts require an explicit SSL mode. Configure PostgreSQL TLS and verify encryption before claiming encrypted database transport. Never point any Invex URL at another application database. Never reuse KR POS session or password secrets. Runtime secrets belong in `/opt/kr/invex/invex.env` on the server with mode `600`; they do not belong in source control.

## Private invoices in R2

Invoices are stored in Cloudflare R2. PostgreSQL stores only metadata and object keys. The bucket stays private; uploads and reads use short-lived signed URLs after server-side checks for session, permission, tenant and order. Images are compressed before upload. PDFs remain unmodified. Old R2 object keys remain readable during data migration and rollback.

In bucket CORS, allow `PUT` and `GET` from the Invex hostname and `http://localhost:3011` in development, including the `Content-Type` header. Do not expose invoices on a public bucket domain.

## Development and container

```sh
npm install
npm run db:generate
npm run dev
```

`npm run build` generates the Prisma client and compiles the standalone server. This app has its own Docker image and runs as a non-root user. `npm run dev` uses port 3011; the container listens on 3000. `GET /api/health` returns `200` when Invex can query PostgreSQL and `503` when it cannot, without exposing connection details.

## Documentación y marca

El [índice de Invex](../../docs/INVEX/README.md) reúne el manual de usuario, la guía de administración, la arquitectura, la operación técnica y los archivos de identidad visual. La aplicación publica su manifiesto en `/manifest.webmanifest` y proporciona iconos para navegador, Apple y pantallas de inicio, además de la imagen de vista previa para enlaces.
