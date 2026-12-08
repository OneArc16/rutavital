-- T5 (S1, S2): the API runs as a non-owner role with least privilege, and
-- per-sede Row Level Security has a single entry point.
--
-- `rutavital_app` is a NOLOGIN group role. The login role the API uses (APP_DB_USER)
-- is created outside migrations because it carries a password: `pnpm db:app-role`.
-- Roles are cluster-wide; grants below are per database.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rutavital_app') THEN
    CREATE ROLE rutavital_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO rutavital_app;

-- Default for every table: read, insert, update. No DELETE: records are
-- deactivated, revoked or annulled, never removed (plan: "Sin DELETE físico").
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO rutavital_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rutavital_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO rutavital_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO rutavital_app;

-- Exceptions.
-- Assignments are link rows that an administrator removes.
GRANT DELETE ON "usuario_rol_sede", "rol_permiso" TO rutavital_app;
-- The audit trail is append-only for the API too (the trigger also blocks it).
REVOKE UPDATE ON "auditoria" FROM rutavital_app;
-- Migration bookkeeping is not the API's business. Conditional: Prisma's shadow
-- database replays migrations without this table.
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON "_prisma_migrations" FROM rutavital_app;
  END IF;
END
$$;

-- Per-sede RLS entry point. The API sets `app.sede_id` with SET LOCAL inside a
-- transaction (PrismaService.withSede). Policies on operational tables use:
--   USING (sede_id = app_sede_actual()) WITH CHECK (sede_id = app_sede_actual())
-- With no sede set it returns NULL, so those policies match no rows (fail closed).
CREATE FUNCTION app_sede_actual() RETURNS uuid
LANGUAGE sql STABLE
AS $fn$ SELECT nullif(current_setting('app.sede_id', true), '')::uuid $fn$;

GRANT EXECUTE ON FUNCTION app_sede_actual() TO rutavital_app;
