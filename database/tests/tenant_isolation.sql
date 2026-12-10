\set ON_ERROR_STOP on
-- Rollback-only integration test. Execute as a PostgreSQL superuser.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper) THEN
    RAISE EXCEPTION 'Run this test as a PostgreSQL superuser (locally: sudo -u postgres).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'whatsapp_app') THEN
    RAISE EXCEPTION 'Missing whatsapp_app role. Run database/dev/provision_app_role.sql first.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'whatsapp_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'whatsapp_app must be neither SUPERUSER nor BYPASSRLS';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = 'whatsapp_app' AND c.relnamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'whatsapp_app must not own public tables';
  END IF;
END
$$;

BEGIN;
INSERT INTO users (id, auth_subject, email, display_name) VALUES
  ('11111111-1111-4111-8111-111111111111', 'rls-test-user-a', 'rls-a@example.test', 'RLS User A'),
  ('22222222-2222-4222-8222-222222222222', 'rls-test-user-b', 'rls-b@example.test', 'RLS User B');

INSERT INTO tenants (id, slug, name, created_by_user_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'rls-test-tenant-a', 'RLS Tenant A', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'rls-test-tenant-b', 'RLS Tenant B', '22222222-2222-4222-8222-222222222222');

INSERT INTO tenant_memberships (id, tenant_id, user_id, role, status, joined_at) VALUES
  ('a1111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'owner', 'active', now()),
  ('b2222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'owner', 'active', now());

INSERT INTO whatsapp_connections (id, tenant_id, provider, display_label) VALUES
  ('c1111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'mock', 'Tenant A mock'),
  ('c2222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'mock', 'Tenant B mock');

INSERT INTO content_items (id, tenant_id, created_by_user_id, title, text_body, status) VALUES
  ('d1111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'A content', 'Tenant A content', 'active'),
  ('d2222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'B content', 'Tenant B content', 'active');

INSERT INTO publications (
  id, tenant_id, connection_id, content_id, idempotency_key, payload_hash,
  content_snapshot, scheduled_for, created_by_user_id
) VALUES
  ('e1111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'c1111111-1111-4111-8111-111111111111', 'd1111111-1111-4111-8111-111111111111',
   'rls-test-publication-a', repeat('a', 64), '{"text":"Tenant A snapshot"}'::jsonb,
   now() + interval '1 hour', '11111111-1111-4111-8111-111111111111'),
  ('e2222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'c2222222-2222-4222-8222-222222222222', 'd2222222-2222-4222-8222-222222222222',
   'rls-test-publication-b', repeat('b', 64), '{"text":"Tenant B snapshot"}'::jsonb,
   now() + interval '1 hour', '22222222-2222-4222-8222-222222222222');

SET LOCAL ROLE whatsapp_app;
SELECT set_config('app.tenant_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
SELECT set_config('app.user_id', '11111111-1111-4111-8111-111111111111', true);
SELECT set_config('app.auth_subject', 'rls-test-user-a', true);

DO $$
DECLARE n integer;
BEGIN
  IF current_user <> 'whatsapp_app' THEN
    RAISE EXCEPTION 'RLS test is not running as whatsapp_app (current_user=%)', current_user;
  END IF;

  SELECT count(*) INTO n FROM users;
  IF n <> 1 THEN RAISE EXCEPTION 'users isolation failed: expected 1, got %', n; END IF;
  SELECT count(*) INTO n FROM tenants;
  IF n <> 1 THEN RAISE EXCEPTION 'tenants isolation failed: expected 1, got %', n; END IF;
  SELECT count(*) INTO n FROM tenant_memberships;
  IF n <> 1 THEN RAISE EXCEPTION 'memberships isolation failed: expected 1, got %', n; END IF;
  SELECT count(*) INTO n FROM whatsapp_connections;
  IF n <> 1 THEN RAISE EXCEPTION 'connections isolation failed: expected 1, got %', n; END IF;
  SELECT count(*) INTO n FROM content_items;
  IF n <> 1 THEN RAISE EXCEPTION 'content isolation failed: expected 1, got %', n; END IF;
  SELECT count(*) INTO n FROM publications;
  IF n <> 1 THEN RAISE EXCEPTION 'publications isolation failed: expected 1, got %', n; END IF;

  BEGIN
    INSERT INTO whatsapp_connections (tenant_id, provider, display_label)
    VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'mock', 'unauthorized B connection');
    RAISE EXCEPTION 'RLS failed: cross-tenant INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: cross-tenant INSERT rejected by RLS';
  END;

  BEGIN
    INSERT INTO schedules (
      tenant_id, content_id, connection_id, kind, status, scheduled_at,
      timezone, created_by_user_id
    ) VALUES (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'd1111111-1111-4111-8111-111111111111',
      'c2222222-2222-4222-8222-222222222222',
      'once', 'paused', now() + interval '2 hours',
      'Africa/Porto-Novo', '11111111-1111-4111-8111-111111111111'
    );
    RAISE EXCEPTION 'Composite tenant FK failed: cross-tenant schedule unexpectedly inserted';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS: cross-tenant relation rejected by composite foreign key';
  END;

  BEGIN
    INSERT INTO publications (
      tenant_id, connection_id, content_id, idempotency_key, payload_hash,
      content_snapshot, scheduled_for, created_by_user_id
    ) VALUES (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'c1111111-1111-4111-8111-111111111111',
      'd1111111-1111-4111-8111-111111111111',
      'rls-test-publication-a', repeat('c', 64), '{"text":"duplicate"}'::jsonb,
      now() + interval '2 hours', '11111111-1111-4111-8111-111111111111'
    );
    RAISE EXCEPTION 'Idempotency constraint failed: duplicate key unexpectedly inserted';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS: duplicate tenant idempotency key rejected';
  END;

  RAISE NOTICE 'PASS: all tenant visibility assertions passed for tenant A';
END
$$;

-- Verify the profile grants are column-scoped after role provisioning.
DO $$
BEGIN
  IF has_column_privilege(current_user, 'public.users', 'auth_subject', 'UPDATE')
     OR has_column_privilege(current_user, 'public.users', 'status', 'UPDATE')
     OR has_column_privilege(current_user, 'public.users', 'id', 'UPDATE') THEN
    RAISE EXCEPTION 'whatsapp_app can modify protected user identity/security columns';
  END IF;
  IF has_column_privilege(current_user, 'public.users', 'email', 'UPDATE') IS NOT TRUE
     OR has_column_privilege(current_user, 'public.users', 'display_name', 'UPDATE') IS NOT TRUE THEN
    RAISE EXCEPTION 'whatsapp_app cannot update the permitted profile columns';
  END IF;
  RAISE NOTICE 'PASS: user profile grants are column-scoped';
END
$$;

-- Authentication migration: self-profile writes are limited to the current OIDC subject.
UPDATE public.users
   SET display_name = 'RLS User A Updated'
 WHERE id = '11111111-1111-4111-8111-111111111111';

DO $$
DECLARE
  created_tenant_id UUID;
  membership_count INTEGER;
BEGIN
  BEGIN
    UPDATE public.users
       SET auth_subject = 'rls-test-user-b'
     WHERE id = '11111111-1111-4111-8111-111111111111';
    RAISE EXCEPTION 'RLS failed: a user changed their authentication subject';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: authenticated user cannot rewrite their OIDC subject';
  END;

  SELECT new_tenant_id
    INTO created_tenant_id
    FROM public.create_tenant_for_current_user(
      'rls-created-tenant', 'RLS Created Tenant', 'Africa/Porto-Novo'
    );

  SELECT count(*)
    INTO membership_count
    FROM public.tenant_memberships
   WHERE tenant_id = created_tenant_id
     AND user_id = '11111111-1111-4111-8111-111111111111'
     AND role = 'owner'
     AND status = 'active';

  IF membership_count <> 1 THEN
    RAISE EXCEPTION 'Tenant provisioning failed to create exactly one active owner membership';
  END IF;
  RAISE NOTICE 'PASS: tenant creation and initial owner membership are atomic';

  PERFORM set_config('app.user_id', '22222222-2222-4222-8222-222222222222', true);
  BEGIN
    PERFORM * FROM public.create_tenant_for_current_user(
      'rls-forged-tenant', 'Forged Tenant', 'Africa/Porto-Novo'
    );
    RAISE EXCEPTION 'Tenant provisioning accepted a mismatched user/subject context';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: tenant provisioning rejects a forged mismatched identity context';
  END;
END
$$;

ROLLBACK;
\echo 'TENANT ISOLATION TESTS PASSED; fixture transaction rolled back.'
