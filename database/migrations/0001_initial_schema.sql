-- WhatsApp Status Automation — initial PostgreSQL schema
-- Phase 2 draft v1. Apply to a fresh database only.
-- Tenant context must be set transaction-locally by trusted server code:
--   SET LOCAL app.user_id = '<verified user UUID>';
--   SET LOCAL app.tenant_id = '<verified tenant UUID>';
-- Never set either value from an untrusted browser parameter.

BEGIN;

CREATE TYPE tenant_status AS ENUM ('active', 'suspended', 'closed');
CREATE TYPE user_status AS ENUM ('active', 'disabled');
CREATE TYPE membership_role AS ENUM ('owner', 'admin', 'editor', 'viewer');
CREATE TYPE membership_status AS ENUM ('invited', 'active', 'suspended');
CREATE TYPE connection_status AS ENUM (
  'pending', 'connecting', 'connected', 'disconnected',
  'auth_required', 'error', 'disabled'
);
CREATE TYPE media_status AS ENUM ('uploading', 'scanning', 'ready', 'rejected', 'deleted');
CREATE TYPE content_status AS ENUM ('draft', 'active', 'archived');
CREATE TYPE schedule_kind AS ENUM ('once', 'recurring');
CREATE TYPE schedule_status AS ENUM ('active', 'paused', 'completed', 'cancelled');
CREATE TYPE publication_status AS ENUM (
  'scheduled', 'queued', 'leased', 'processing', 'accepted',
  'published', 'failed', 'unknown', 'needs_attention', 'cancelled'
);
CREATE TYPE confirmation_level AS ENUM ('none', 'provider_ack', 'confirmed');
CREATE TYPE publication_job_status AS ENUM (
  'pending', 'leased', 'processing', 'retry_wait',
  'completed', 'dead_letter', 'unknown', 'cancelled'
);
CREATE TYPE publication_attempt_status AS ENUM ('started', 'accepted', 'published', 'failed', 'unknown');

-- Authentication identity only. Passwords and credentials belong to the auth provider.
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_subject TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT,
  status user_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_uq ON users (lower(email));

CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  default_timezone TEXT NOT NULL DEFAULT 'Africa/Porto-Novo',
  status tenant_status NOT NULL DEFAULT 'active',
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tenants_slug_format_ck CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$')
);

CREATE TABLE tenant_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role membership_role NOT NULL DEFAULT 'viewer',
  status membership_status NOT NULL DEFAULT 'invited',
  invited_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tenant_memberships_tenant_user_uq UNIQUE (tenant_id, user_id),
  CONSTRAINT tenant_memberships_tenant_id_uq UNIQUE (tenant_id, id)
);
CREATE INDEX tenant_memberships_user_idx ON tenant_memberships (user_id, status);

-- One WhatsApp account/session per connection. Secret material stays outside PostgreSQL.
CREATE TABLE whatsapp_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'mock',
  provider_environment_ref TEXT NOT NULL DEFAULT 'default',
  provider_instance_ref TEXT,
  provider_account_ref TEXT,
  secret_reference TEXT,
  display_label TEXT NOT NULL,
  masked_phone_number TEXT,
  status connection_status NOT NULL DEFAULT 'pending',
  capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_connected_at TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_connections_provider_ck
    CHECK (provider IN ('mock', 'waha', 'evolution', 'other')),
  CONSTRAINT whatsapp_connections_capabilities_object_ck
    CHECK (jsonb_typeof(capabilities) = 'object'),
  CONSTRAINT whatsapp_connections_tenant_id_uq UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX whatsapp_connections_provider_instance_uq
  ON whatsapp_connections (provider, provider_environment_ref, provider_instance_ref)
  WHERE provider_instance_ref IS NOT NULL;
CREATE INDEX whatsapp_connections_tenant_status_idx
  ON whatsapp_connections (tenant_id, status);

-- Object bytes live in private object storage. storage_key must be opaque and tenant-scoped.
CREATE TABLE media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_by_user_id UUID NOT NULL,
  storage_provider TEXT NOT NULL,
  storage_bucket TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  sha256_hex CHAR(64),
  status media_status NOT NULL DEFAULT 'uploading',
  duration_ms BIGINT,
  width_px INTEGER,
  height_px INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_assets_size_ck CHECK (size_bytes > 0),
  CONSTRAINT media_assets_checksum_ck CHECK (sha256_hex IS NULL OR sha256_hex ~ '^[a-f0-9]{64}$'),
  CONSTRAINT media_assets_duration_ck CHECK (duration_ms IS NULL OR duration_ms >= 0),
  CONSTRAINT media_assets_dimensions_ck CHECK (
    (width_px IS NULL OR width_px > 0) AND (height_px IS NULL OR height_px > 0)
  ),
  CONSTRAINT media_assets_metadata_object_ck CHECK (jsonb_typeof(metadata) = 'object'),
  CONSTRAINT media_assets_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT media_assets_object_key_uq UNIQUE (storage_provider, storage_bucket, storage_key),
  CONSTRAINT media_assets_creator_membership_fk
    FOREIGN KEY (tenant_id, created_by_user_id)
    REFERENCES tenant_memberships (tenant_id, user_id)
);
CREATE INDEX media_assets_tenant_created_idx ON media_assets (tenant_id, created_at DESC);

CREATE TABLE content_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_by_user_id UUID NOT NULL,
  updated_by_user_id UUID,
  title TEXT,
  text_body TEXT NOT NULL DEFAULT '',
  media_asset_id UUID,
  status content_status NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT content_items_has_payload_ck
    CHECK (length(btrim(text_body)) > 0 OR media_asset_id IS NOT NULL),
  CONSTRAINT content_items_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT content_items_media_same_tenant_fk
    FOREIGN KEY (tenant_id, media_asset_id)
    REFERENCES media_assets (tenant_id, id),
  CONSTRAINT content_items_creator_membership_fk
    FOREIGN KEY (tenant_id, created_by_user_id)
    REFERENCES tenant_memberships (tenant_id, user_id),
  CONSTRAINT content_items_updater_membership_fk
    FOREIGN KEY (tenant_id, updated_by_user_id)
    REFERENCES tenant_memberships (tenant_id, user_id)
);
CREATE INDEX content_items_tenant_status_idx
  ON content_items (tenant_id, status, updated_at DESC);

CREATE TABLE schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  content_id UUID NOT NULL,
  connection_id UUID NOT NULL,
  kind schedule_kind NOT NULL,
  status schedule_status NOT NULL DEFAULT 'active',
  scheduled_at TIMESTAMPTZ,
  recurrence_rule JSONB,
  timezone TEXT NOT NULL,
  next_run_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_by_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT schedules_time_shape_ck CHECK (
    (kind = 'once' AND scheduled_at IS NOT NULL AND recurrence_rule IS NULL)
    OR
    (kind = 'recurring' AND scheduled_at IS NULL AND recurrence_rule IS NOT NULL
      AND jsonb_typeof(recurrence_rule) = 'object')
  ),
  CONSTRAINT schedules_active_next_run_ck
    CHECK (status <> 'active' OR next_run_at IS NOT NULL),
  CONSTRAINT schedules_end_after_start_ck
    CHECK (ends_at IS NULL OR scheduled_at IS NULL OR ends_at >= scheduled_at),
  CONSTRAINT schedules_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT schedules_content_same_tenant_fk
    FOREIGN KEY (tenant_id, content_id)
    REFERENCES content_items (tenant_id, id),
  CONSTRAINT schedules_connection_same_tenant_fk
    FOREIGN KEY (tenant_id, connection_id)
    REFERENCES whatsapp_connections (tenant_id, id),
  CONSTRAINT schedules_creator_membership_fk
    FOREIGN KEY (tenant_id, created_by_user_id)
    REFERENCES tenant_memberships (tenant_id, user_id)
);
CREATE INDEX schedules_due_idx
  ON schedules (next_run_at) WHERE status = 'active' AND next_run_at IS NOT NULL;

-- One row per intended Status publication. content_snapshot preserves the queued payload.
CREATE TABLE publications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  schedule_id UUID,
  connection_id UUID NOT NULL,
  content_id UUID NOT NULL,
  media_asset_id UUID,
  idempotency_key TEXT NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  content_snapshot JSONB NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status publication_status NOT NULL DEFAULT 'scheduled',
  confirmation confirmation_level NOT NULL DEFAULT 'none',
  provider TEXT,
  provider_operation_id TEXT,
  error_code TEXT,
  safe_error_message TEXT,
  created_by_user_id UUID,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT publications_idempotency_uq UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT publications_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT publications_idempotency_key_ck
    CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  CONSTRAINT publications_payload_hash_ck CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT publications_snapshot_object_ck CHECK (jsonb_typeof(content_snapshot) = 'object'),
  CONSTRAINT publications_finished_after_start_ck
    CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at),
  CONSTRAINT publications_schedule_same_tenant_fk
    FOREIGN KEY (tenant_id, schedule_id)
    REFERENCES schedules (tenant_id, id),
  CONSTRAINT publications_connection_same_tenant_fk
    FOREIGN KEY (tenant_id, connection_id)
    REFERENCES whatsapp_connections (tenant_id, id),
  CONSTRAINT publications_content_same_tenant_fk
    FOREIGN KEY (tenant_id, content_id)
    REFERENCES content_items (tenant_id, id),
  CONSTRAINT publications_media_same_tenant_fk
    FOREIGN KEY (tenant_id, media_asset_id)
    REFERENCES media_assets (tenant_id, id),
  CONSTRAINT publications_creator_membership_fk
    FOREIGN KEY (tenant_id, created_by_user_id)
    REFERENCES tenant_memberships (tenant_id, user_id)
);
CREATE UNIQUE INDEX publications_provider_operation_uq
  ON publications (tenant_id, connection_id, provider, provider_operation_id)
  WHERE provider_operation_id IS NOT NULL;
CREATE INDEX publications_tenant_history_idx
  ON publications (tenant_id, created_at DESC);
CREATE INDEX publications_tenant_status_idx
  ON publications (tenant_id, status, scheduled_for);

-- Durable dispatch queue: exactly one dispatch row per publication.
CREATE TABLE publication_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  publication_id UUID NOT NULL,
  status publication_job_status NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_token UUID,
  lease_expires_at TIMESTAMPTZ,
  worker_id TEXT,
  last_error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT publication_jobs_one_per_publication_uq UNIQUE (tenant_id, publication_id),
  CONSTRAINT publication_jobs_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT publication_jobs_attempts_ck
    CHECK (attempt_count >= 0 AND max_attempts > 0 AND attempt_count <= max_attempts),
  CONSTRAINT publication_jobs_lease_ck CHECK (
    (status IN ('leased', 'processing')
      AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status NOT IN ('leased', 'processing')
      AND lease_token IS NULL AND lease_expires_at IS NULL)
  ),
  CONSTRAINT publication_jobs_publication_same_tenant_fk
    FOREIGN KEY (tenant_id, publication_id)
    REFERENCES publications (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX publication_jobs_due_idx
  ON publication_jobs (available_at, created_at)
  WHERE status IN ('pending', 'retry_wait');
CREATE INDEX publication_jobs_expired_lease_idx
  ON publication_jobs (lease_expires_at)
  WHERE status IN ('leased', 'processing');

CREATE TABLE publication_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  publication_id UUID NOT NULL,
  job_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL,
  provider TEXT NOT NULL,
  status publication_attempt_status NOT NULL DEFAULT 'started',
  confirmation confirmation_level NOT NULL DEFAULT 'none',
  provider_operation_id TEXT,
  error_code TEXT,
  safe_error_message TEXT,
  safe_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT publication_attempts_number_ck CHECK (attempt_number > 0),
  CONSTRAINT publication_attempts_number_uq
    UNIQUE (tenant_id, publication_id, attempt_number),
  CONSTRAINT publication_attempts_details_object_ck
    CHECK (jsonb_typeof(safe_details) = 'object'),
  CONSTRAINT publication_attempts_completion_ck
    CHECK (completed_at IS NULL OR completed_at >= started_at),
  CONSTRAINT publication_attempts_publication_same_tenant_fk
    FOREIGN KEY (tenant_id, publication_id)
    REFERENCES publications (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT publication_attempts_job_same_tenant_fk
    FOREIGN KEY (tenant_id, job_id)
    REFERENCES publication_jobs (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX publication_attempts_history_idx
  ON publication_attempts (tenant_id, publication_id, attempt_number DESC);

-- Transactional outbox: publish these events asynchronously after the DB commit.
CREATE TABLE outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  event_version INTEGER NOT NULL DEFAULT 1,
  aggregate_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  payload JSONB NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivery_attempts INTEGER NOT NULL DEFAULT 0,
  delivered_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outbox_events_version_ck CHECK (event_version > 0),
  CONSTRAINT outbox_events_attempts_ck CHECK (delivery_attempts >= 0),
  CONSTRAINT outbox_events_payload_object_ck CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT outbox_events_tenant_id_uq UNIQUE (tenant_id, id)
);
CREATE INDEX outbox_events_pending_idx
  ON outbox_events (available_at, occurred_at)
  WHERE delivered_at IS NULL;

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL,
  notification_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  CONSTRAINT notifications_payload_object_ck CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT notifications_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT notifications_recipient_membership_fk
    FOREIGN KEY (tenant_id, recipient_user_id)
    REFERENCES tenant_memberships (tenant_id, user_id) ON DELETE CASCADE
);
CREATE INDEX notifications_unread_idx
  ON notifications (tenant_id, recipient_user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE TABLE audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id UUID,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT audit_events_metadata_object_ck CHECK (jsonb_typeof(metadata) = 'object'),
  CONSTRAINT audit_events_actor_membership_fk
    FOREIGN KEY (tenant_id, actor_user_id)
    REFERENCES tenant_memberships (tenant_id, user_id)
);
CREATE INDEX audit_events_resource_idx
  ON audit_events (tenant_id, resource_type, resource_id, created_at DESC);
CREATE INDEX audit_events_tenant_time_idx
  ON audit_events (tenant_id, created_at DESC);

-- Common updated_at trigger.
CREATE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER tenants_set_updated_at
  BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER tenant_memberships_set_updated_at
  BEFORE UPDATE ON tenant_memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER whatsapp_connections_set_updated_at
  BEFORE UPDATE ON whatsapp_connections FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER media_assets_set_updated_at
  BEFORE UPDATE ON media_assets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER content_items_set_updated_at
  BEFORE UPDATE ON content_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER schedules_set_updated_at
  BEFORE UPDATE ON schedules FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER publications_set_updated_at
  BEFORE UPDATE ON publications FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER publication_jobs_set_updated_at
  BEFORE UPDATE ON publication_jobs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Transaction-local identity helpers used only by RLS policies.
CREATE FUNCTION public.app_current_tenant_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

CREATE FUNCTION public.app_current_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

-- Tenant root and every tenant-owned table are protected by forced RLS.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_visible_to_self_or_tenant ON users
  FOR SELECT
  USING (
    id = public.app_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM tenant_memberships tm
      WHERE tm.tenant_id = public.app_current_tenant_id()
        AND tm.user_id = users.id
        AND tm.status = 'active'
    )
  );
-- No ordinary API write policy is defined for users; identity synchronization is privileged.

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenants_visible_to_member ON tenants
  FOR SELECT
  USING (
    id = public.app_current_tenant_id()
    OR EXISTS (
      SELECT 1
      FROM tenant_memberships tm
      WHERE tm.tenant_id = tenants.id
        AND tm.user_id = public.app_current_user_id()
        AND tm.status = 'active'
    )
  );
CREATE POLICY tenants_write_selected_tenant ON tenants
  FOR ALL
  USING (id = public.app_current_tenant_id())
  WITH CHECK (id = public.app_current_tenant_id());

ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_memberships_visible_to_member ON tenant_memberships
  FOR SELECT
  USING (
    tenant_id = public.app_current_tenant_id()
    OR user_id = public.app_current_user_id()
  );
-- Membership creation, invitation and role changes use a privileged membership-management path.
-- This prevents a user from promoting their own membership through a generic row update.

ALTER TABLE whatsapp_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_connections_isolation ON whatsapp_connections
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets FORCE ROW LEVEL SECURITY;
CREATE POLICY media_assets_isolation ON media_assets
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE content_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_items FORCE ROW LEVEL SECURITY;
CREATE POLICY content_items_isolation ON content_items
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE schedules FORCE ROW LEVEL SECURITY;
CREATE POLICY schedules_isolation ON schedules
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE publications FORCE ROW LEVEL SECURITY;
CREATE POLICY publications_isolation ON publications
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE publication_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE publication_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY publication_jobs_isolation ON publication_jobs
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE publication_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE publication_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY publication_attempts_isolation ON publication_attempts
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_events_isolation ON outbox_events
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY notifications_read_self ON notifications
  FOR SELECT
  USING (
    tenant_id = public.app_current_tenant_id()
    AND recipient_user_id = public.app_current_user_id()
  );
CREATE POLICY notifications_insert_tenant ON notifications
  FOR INSERT
  WITH CHECK (tenant_id = public.app_current_tenant_id());
CREATE POLICY notifications_update_self ON notifications
  FOR UPDATE
  USING (
    tenant_id = public.app_current_tenant_id()
    AND recipient_user_id = public.app_current_user_id()
  )
  WITH CHECK (
    tenant_id = public.app_current_tenant_id()
    AND recipient_user_id = public.app_current_user_id()
  );

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_events_isolation ON audit_events
  USING (tenant_id = public.app_current_tenant_id())
  WITH CHECK (tenant_id = public.app_current_tenant_id());

COMMIT;
