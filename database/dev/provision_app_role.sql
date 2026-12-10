\set ON_ERROR_STOP on
-- Local development only: provision a non-login role used to exercise RLS.
-- Run as a PostgreSQL administrator in whatsapp_status_dev.
SELECT 'CREATE ROLE whatsapp_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'whatsapp_app')
\gexec

ALTER ROLE whatsapp_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT CONNECT ON DATABASE whatsapp_status_dev TO whatsapp_app;
GRANT USAGE ON SCHEMA public TO whatsapp_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO whatsapp_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO whatsapp_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO whatsapp_app;

-- Reapply the narrower identity grants after broad local-development grants.
-- This makes the provisioning script safe to rerun after migration 0002.
DO $$
DECLARE
  auth_migration_applied BOOLEAN := FALSE;
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    EXECUTE
      'SELECT EXISTS (
         SELECT 1 FROM public.schema_migrations
         WHERE version = ''0002_authentication_and_tenant_provisioning.sql''
       )'
      INTO auth_migration_applied;
  END IF;

  IF auth_migration_applied THEN
    EXECUTE 'REVOKE INSERT, UPDATE ON TABLE public.users FROM whatsapp_app';
    EXECUTE 'GRANT INSERT (auth_subject, email, display_name) ON public.users TO whatsapp_app';
    EXECUTE 'GRANT UPDATE (email, display_name) ON public.users TO whatsapp_app';
    EXECUTE 'REVOKE ALL ON TABLE public.schema_migrations FROM whatsapp_app';
  END IF;
END
$$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO whatsapp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO whatsapp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO whatsapp_app;
