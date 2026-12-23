# Capability map: Invex SaaS

## Objective

Make Invex a standalone warehouse system with its own tenant registration, identities, sessions, database and platform approval process, while keeping it on the KR System VPS.

| Module | Responsibility | Depends on |
| --- | --- | --- |
| invex-identity | Registration, email verification, passwords, sessions and tenant membership | — |
| invex-approval | KR System platform admin, approval queue, decisions and audit trail | invex-identity |
| invex-workspace | Tenant-owned branches, products, roles, warehouse, purchasing and reports | invex-identity, invex-approval |
| krpos-link | Optional, explicit mapping/import of a KR POS company catalog | invex-workspace |
| invex-storage | Tenant-scoped invoice objects and signed URLs in private R2 | invex-workspace |

Build order: invex-identity → invex-approval → invex-workspace → invex-storage; invex-workspace → krpos-link.

## Boundaries

- Invex owns customer accounts, companies, roles, approvals and sessions. KR POS credentials, cookies and authorization flags are not accepted by Invex.
- Invex gets a separate PostgreSQL database and database role on the existing VPS. The app stays an independent container on invex.krsystem-corp.com.
- No tenant gets operational access while registration is pending.
- Linking to KR POS is opt-in per company and never shares passwords, sessions or live stock writes.
- Existing KR POS and Invex tables are retained until a verified data copy and rollback window are complete.
- Production database changes and app deployment require the owner's explicit approval for this new architecture.

