-- Run as a PostgreSQL administrator before applying Invex migrations.
-- These group roles have no login. Create separate LOGIN users for each URL and
-- GRANT the matching group role; never use invex_owner for application traffic.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invex_owner') THEN
        CREATE ROLE invex_owner NOLOGIN BYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invex_runtime') THEN
        CREATE ROLE invex_runtime NOLOGIN NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invex_auth') THEN
        CREATE ROLE invex_auth NOLOGIN NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invex_signup') THEN
        CREATE ROLE invex_signup NOLOGIN NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invex_platform_admin') THEN
        CREATE ROLE invex_platform_admin NOLOGIN NOBYPASSRLS;
    END IF;
END $$;

-- Provision distinct login accounts and grant exactly one group role to each:
--   invex_runtime_app        -> invex_runtime
--   invex_auth_app           -> invex_auth
--   invex_signup_app         -> invex_signup
--   invex_platform_admin_app -> invex_platform_admin
--   invex_migrator           -> invex_owner (migration-only URL; never deploy)
