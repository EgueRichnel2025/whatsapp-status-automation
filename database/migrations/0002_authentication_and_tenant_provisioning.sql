-- Authentication identity sync and first-tenant provisioning.
-- Apply after 0001_initial_schema.sql, as the PostgreSQL migration administrator.
BEGIN;

-- Introduce a migration ledger for this and subsequent numbered migrations.
CREATE TABLE public.schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE public.schema_migrations FROM PUBLIC, whatsapp_app;
INSERT INTO public.schema_migrations (version)
VALUES ('0001_initial_schema.sql');

CREATE OR REPLACE FUNCTION public.app_current_auth_subject()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.auth_subject', true), '')
$$;

-- The authenticated issuer+subject tuple is the stable identity key.
-- Email is profile data; it is never used as the authentication subject.
DROP POLICY IF EXISTS users_visible_to_self_or_tenant ON public.users;
CREATE POLICY users_visible_to_self_or_tenant ON public.users
  FOR SELECT
  USING (
    id = public.app_current_user_id()
    OR auth_subject = public.app_current_auth_subject()
    OR EXISTS (
      SELECT 1
      FROM public.tenant_memberships tm
      WHERE tm.tenant_id = public.app_current_tenant_id()
        AND tm.user_id = users.id
        AND tm.status = 'active'
    )
  );

CREATE POLICY users_insert_authenticated_subject ON public.users
  FOR INSERT
  WITH CHECK (auth_subject = public.app_current_auth_subject());

CREATE POLICY users_update_authenticated_subject ON public.users
  FOR UPDATE
  USING (auth_subject = public.app_current_auth_subject())
  WITH CHECK (auth_subject = public.app_current_auth_subject());

-- The API may refresh profile fields, but may not alter role/status or identity keys.
REVOKE INSERT, UPDATE ON public.users FROM whatsapp_app;
GRANT INSERT (auth_subject, email, display_name) ON public.users TO whatsapp_app;
GRANT UPDATE (email, display_name) ON public.users TO whatsapp_app;

-- Tenant and owner membership are created atomically through this narrow function.
-- It runs with the migration administrator's privileges because ordinary tenant RLS
-- intentionally does not allow users to promote themselves to owner.
CREATE OR REPLACE FUNCTION public.create_tenant_for_current_user(
  p_slug TEXT,
  p_name TEXT,
  p_timezone TEXT DEFAULT 'Africa/Porto-Novo'
)
RETURNS TABLE (
  new_tenant_id UUID,
  tenant_slug TEXT,
  tenant_name TEXT,
  tenant_timezone TEXT,
  membership_role TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id UUID := public.app_current_user_id();
  v_auth_subject TEXT := public.app_current_auth_subject();
  v_user_status public.user_status;
  v_tenant_id UUID := gen_random_uuid();
BEGIN
  IF v_user_id IS NULL OR v_auth_subject IS NULL THEN
    RAISE EXCEPTION 'Authenticated user context is missing'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.status
    INTO v_user_status
    FROM public.users AS u
   WHERE u.id = v_user_id
     AND u.auth_subject = v_auth_subject;

  IF NOT FOUND OR v_user_status <> 'active' THEN
    RAISE EXCEPTION 'Authenticated user is not active'
      USING ERRCODE = '42501';
  END IF;

  IF p_slug IS NULL OR p_slug !~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$' THEN
    RAISE EXCEPTION 'Tenant slug must contain 3 to 63 lowercase letters, digits or hyphens'
      USING ERRCODE = '22023';
  END IF;

  IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Tenant name must contain between 2 and 120 characters'
      USING ERRCODE = '22023';
  END IF;

  IF p_timezone IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names AS tz WHERE tz.name = p_timezone
  ) THEN
    RAISE EXCEPTION 'Timezone must be a valid IANA timezone'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tenants (
    id, slug, name, default_timezone, status, created_by_user_id
  ) VALUES (
    v_tenant_id, p_slug, btrim(p_name), p_timezone, 'active', v_user_id
  );

  INSERT INTO public.tenant_memberships (
    tenant_id, user_id, role, status, joined_at
  ) VALUES (
    v_tenant_id, v_user_id, 'owner', 'active', now()
  );

  RETURN QUERY
    SELECT t.id, t.slug, t.name, t.default_timezone, 'owner'::TEXT
      FROM public.tenants AS t
     WHERE t.id = v_tenant_id;
END
$function$;

ALTER FUNCTION public.create_tenant_for_current_user(TEXT, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_tenant_for_current_user(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_tenant_for_current_user(TEXT, TEXT, TEXT) TO whatsapp_app;

INSERT INTO public.schema_migrations (version)
VALUES ('0002_authentication_and_tenant_provisioning.sql');

COMMIT;
