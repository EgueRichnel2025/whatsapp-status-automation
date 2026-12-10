# Data model — PostgreSQL

**Status:** Draft v1 — Phase 2<br>
**Database role:** PostgreSQL is the durable source of truth for product and publication state.<br>
**Scope:** Multi-tenant MVP: businesses, memberships, WhatsApp connections, content, media, schedules, publications, attempts, jobs, outbox and notifications.

## 1. Design principles

1. **Tenant isolation is a database invariant.** Every tenant-owned row carries `tenant_id`. Foreign keys include `tenant_id` where one tenant-owned object references another.
2. **Authentication is externalized.** The `users` table stores an identity-provider subject, not passwords or authentication secrets.
3. **Provider credentials are never stored in ordinary product rows.** A connection stores a secret-manager reference only; session files and tokens stay in the provider runtime/secret store.
4. **Media bytes live in object storage.** PostgreSQL stores metadata and an opaque object key.
5. **Schedules are definitions; publications are executions.** A recurring schedule can create many publication records over time.
6. **Publication intent is snapshotted.** Each publication stores the content snapshot used for that execution so later edits do not rewrite history or change an already-enqueued job.
7. **Attempts are append-only history.** Retries create a new attempt rather than overwriting the previous result.
8. **The outbox is transactional.** Product state and the event that announces it are committed in the same database transaction.

## 2. Entity map

```mermaid
erDiagram
  USERS ||--o{ TENANT_MEMBERSHIPS : joins
  TENANTS ||--o{ TENANT_MEMBERSHIPS : has
  TENANTS ||--o{ WHATSAPP_CONNECTIONS : owns
  TENANTS ||--o{ MEDIA_ASSETS : owns
  TENANTS ||--o{ CONTENT_ITEMS : owns
  MEDIA_ASSETS o|--o{ CONTENT_ITEMS : attached_to
  TENANTS ||--o{ SCHEDULES : owns
  CONTENT_ITEMS ||--o{ SCHEDULES : scheduled_as
  WHATSAPP_CONNECTIONS ||--o{ SCHEDULES : publishes_through
  SCHEDULES o|--o{ PUBLICATIONS : produces
  CONTENT_ITEMS ||--o{ PUBLICATIONS : snapshotted_from
  WHATSAPP_CONNECTIONS ||--o{ PUBLICATIONS : targets
  PUBLICATIONS ||--o| PUBLICATION_JOBS : dispatched_by
  PUBLICATIONS ||--o{ PUBLICATION_ATTEMPTS : records
  PUBLICATION_JOBS ||--o{ PUBLICATION_ATTEMPTS : executes
  TENANTS ||--o{ OUTBOX_EVENTS : emits
  TENANTS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ NOTIFICATIONS : addressed_to
```

The diagram is conceptual. Exact optionality and constraints are defined in the migration.

## 3. Tables and ownership

| Table | Purpose | Important rules |
|---|---|---|
| `users` | Global application identity | Unique external auth subject; no password |
| `tenants` | Business workspace | Unique slug; default IANA timezone |
| `tenant_memberships` | User-to-business access | One membership per user and tenant; role and status |
| `whatsapp_connections` | Tenant WhatsApp connection metadata | Provider-neutral; secret reference only |
| `media_assets` | Media metadata | Object storage key, MIME type, size, checksum and validation state |
| `content_items` | Reusable text/media content | At least text or one media asset |
| `schedules` | One-time or recurring publication rule | IANA timezone and next UTC occurrence |
| `publications` | One intended execution | Unique tenant idempotency key and immutable content snapshot |
| `publication_jobs` | Durable queue/lease state | One job per publication; expiring worker lease |
| `publication_attempts` | Per-attempt execution history | Unique attempt number within a publication |
| `outbox_events` | Reliable event delivery | Inserted in same transaction as state transition |
| `notifications` | User-facing alerts | Recipient must be a member of the tenant |
| `audit_events` | Security/business audit trail | Tenant scoped; metadata must not contain secrets |

## 4. Important relationship and lifecycle rules

### Business membership

A user may belong to multiple businesses. A business may have multiple users. Access is granted through `tenant_memberships`, with roles `owner`, `admin`, `editor`, and `viewer`. The API resolves the active tenant only after verifying membership.

### WhatsApp connection

A connection belongs to exactly one tenant. `provider`, `provider_environment_ref` and `provider_instance_ref` identify the external integration (the environment reference allows identical session names on separate provider servers); `secret_reference` points to a secret manager and is not itself a token. Store only a masked phone display value where needed. The provider may remain `mock` until the policy gate is resolved.

### Content and media

A content item supports text plus at most one media asset in MVP, matching the current API contract. The media row stores storage metadata, not bytes. Content is reusable; publication execution takes a snapshot of its text and media reference.

A media asset should not be physically deleted while referenced by a live schedule or a historical publication. Use a lifecycle state and a later retention/deletion workflow.

### Schedules and timezones

- `scheduled_at` is an absolute UTC instant for one-time schedules.
- Recurring rules retain their IANA timezone and local recurrence details in `recurrence_rule` JSONB.
- `next_run_at` is the next calculated UTC instant used by the scheduler index.
- The scheduler computes DST behavior from the IANA timezone database, not from a fixed UTC offset.
- A schedule is a rule; each actual occurrence becomes a distinct publication.

### Publications, jobs and attempts

- A publication is the durable record of one intended Status.
- Its `idempotency_key` is unique within its tenant.
- `content_snapshot` freezes the text, media asset ID and relevant metadata at enqueue time.
- One job row is created per publication; lease fields prevent two workers from owning the same job concurrently.
- Each provider interaction creates a new attempt row.
- A timeout with an ambiguous provider outcome is `unknown`; do not automatically send the same Status again.
- `accepted` means provider acknowledgement only. It is not automatically `published`.

## 5. Tenant isolation with PostgreSQL RLS

The migration enables and forces Row-Level Security (RLS) on tenant-owned tables.

At the start of each authenticated application transaction, the API must set transaction-local context after verifying the user's membership:

```sql
SET LOCAL app.user_id = 'authenticated-user-uuid';
SET LOCAL app.tenant_id = 'verified-tenant-uuid';
```

RLS policies compare row ownership against `app.tenant_id`. Membership reads also allow the authenticated user to discover their own memberships before a tenant has been selected. Never accept these values directly from an untrusted browser request.

The runtime database role must not own the tables and must not have `BYPASSRLS`. Use a separate, tightly controlled internal worker role or narrowly scoped worker functions for cross-tenant queue claiming. The application role must not have unrestricted access to those worker privileges.

The initial tenant and owner-membership creation is a privileged onboarding flow because no tenant context exists yet. Implement it through a narrowly scoped provisioning service/function; do not weaken normal tenant RLS policies.

RLS is defense in depth, not a replacement for API authorization. Test both the API and direct SQL behavior with two tenants.

## 6. Indexing strategy

The migration includes indexes for:

- tenant membership lookup by user and tenant;
- tenant-scoped content and connection lookup;
- due schedules ordered by `next_run_at`;
- due/retryable jobs ordered by `available_at`;
- publication history by tenant and creation time;
- attempts by publication and attempt number;
- undelivered outbox events;
- unread notifications by recipient.

Add further indexes only after observing actual query plans and data volume.

## 7. Deliberate MVP limits

- One media asset per content item.
- One active WhatsApp connection is not enforced at database level; product plan/limits can define that later.
- No billing tables, subscription plans, payment records, analytics, AI-generated content or campaign audience tables.
- Recurrence rules are stored as JSONB but validated in the API against a versioned schema.
- No raw provider request/response bodies are stored by default.

## 8. Open decisions before implementation

1. Select the authentication provider and define its subject format.
2. Select object storage and define upload scanning/retention policy.
3. Define whether content edits affect only future occurrences; this draft uses enqueue-time snapshots.
4. Define deletion and export rules for tenant closure.
5. Define the exact recurrence JSON schema and daylight-saving policy for ambiguous/nonexistent local times.
6. Resolve the WhatsApp policy/legal gate before enabling a real provider.

## 9. Migration location

The initial schema is in `database/migrations/0001_initial_schema.sql`. Migrations are forward-only in shared environments; use a new migration for subsequent changes rather than editing an already-applied migration.
