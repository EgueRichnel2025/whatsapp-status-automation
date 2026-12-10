# Database

PostgreSQL is the durable source of truth for the product API, schedules and publication outcomes.

## Initial migration

The migration targets PostgreSQL 13+ and is designed for a fresh development database:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/migrations/0001_initial_schema.sql
```

Do not apply it to a database containing application data. Back up any non-disposable database before migrations. Shared environments must use forward-only numbered migrations.

## Tenant context

After authenticating a user and verifying their membership in the selected business, the API must set the identity context inside every database transaction:

```sql
BEGIN;
SET LOCAL app.user_id = 'verified-user-uuid';
SET LOCAL app.tenant_id = 'verified-tenant-uuid';
-- tenant-scoped queries and writes
COMMIT;
```

Use transaction-local settings, not connection-wide `SET`, because pooled connections are reused. Never take the values from an untrusted request without server-side verification.

The `users` table is global identity data. All business-owned tables are protected by forced Row-Level Security. The application runtime role must not own tables and must not have `BYPASSRLS`.

## Provisioning and background workers

Creating the first tenant and its owner membership is a privileged onboarding operation: the tenant does not yet exist to be selected as the current RLS tenant. Implement this through a narrowly scoped provisioning service/function with authorization checks; do not weaken ordinary tenant RLS policies to make onboarding convenient.

Queue and outbox workers need to claim work across tenants. Give them a separate, tightly controlled database role or narrowly scoped database functions. Do not grant the general API runtime role cross-tenant access or unrestricted `BYPASSRLS`.

## What this migration deliberately does not do

- It does not create database roles or passwords. Provision those through environment-specific infrastructure.
- It does not create buckets or object-storage credentials.
- It does not store WhatsApp session files, access tokens, QR codes, or provider passwords.
- It does not enable a live WhatsApp provider. The mock provider remains the safe default until the policy/legal gate is resolved.

## Development checks

After PostgreSQL access is available, verify:

1. Migration applies cleanly to an empty database.
2. A user in tenant A cannot select tenant B rows after setting tenant A context.
3. Cross-tenant foreign-key combinations are rejected even when IDs are known.
4. Reusing a tenant idempotency key cannot create another publication.
5. Two workers cannot hold the same unexpired job lease.
6. A publication snapshot remains unchanged after its source content is edited.
7. The normal API role cannot bypass RLS.


## Local application-role and tenant-isolation test

The migration intentionally does not create login credentials. For local policy tests, provision a non-login role named `whatsapp_app`. It is a database privilege role only; do not use it directly as a production login:

```bash
bash database/scripts/test-local-db.sh
```

The helper script is intentionally restricted to the disposable local database `whatsapp_status_dev`. It provisions grants and then runs `database/tests/tenant_isolation.sql` as the PostgreSQL administrator.

The integration test runs queries as `whatsapp_app` after setting transaction-local tenant and user context. It checks visibility across users, tenants, memberships, WhatsApp connections, content, and publications. It also checks that cross-tenant inserts are blocked, composite tenant foreign keys reject mixed-tenant references, and a tenant-scoped idempotency key cannot be reused. All test fixtures are rolled back; only the local role/grants remain.

The test helper requires an interactive local terminal because Desktop Commander blocks administrator commands such as `sudo`. The normal product API role must remain non-superuser and must not have `BYPASSRLS`.


## Migration 0002 — OIDC identity and tenant onboarding

Apply migrations in order. Migration 0002 adds the OIDC subject context, scoped user profile write policies, a migration ledger, and a SECURITY DEFINER function that creates a tenant with its first owner membership atomically:

```bash
bash database/scripts/apply-local-migration-0002.sh
```

The helper is restricted to the disposable local database `whatsapp_status_dev` and runs PostgreSQL as the local administrator. It records applied versions in `schema_migrations` and does not reapply 0002 if its ledger entry is present.

After applying 0002, run the rollback-only integration tests:

```bash
bash database/scripts/test-local-db.sh
```

The tests cover tenant row visibility, cross-tenant writes and foreign keys, idempotency, subject-bound user profile updates, prevention of OIDC subject changes, atomic initial-owner creation, and rejection of a mismatched user/subject context.
