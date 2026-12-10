# Engineering log

This log records dated implementation evidence, observed failures, fixes, and unresolved limitations. It distinguishes local checks from production readiness.

## 2026-12-10 — PostgreSQL foundation and tenant isolation

### PostgreSQL installation and migration

- Installed PostgreSQL 18.7 (Ubuntu 18.7-0ubuntu0.26.04.1) on the local Ubuntu 26.04.1 workstation.
- Started and enabled the PostgreSQL service.
- Created the disposable development database `whatsapp_status_dev`.
- Applied `database/migrations/0001_initial_schema.sql` successfully.
- Verified 13 public tables, 13 tables with RLS enabled, 13 tables with FORCE ROW LEVEL SECURITY, and 16 policies.

### Non-login application role and isolation tests

- Provisioned `whatsapp_app` as a non-login, non-superuser role with `NOBYPASSRLS`.
- Added rollback-only fixtures for two users, two tenants, separate WhatsApp mock connections, content, and publications.
- `bash database/scripts/test-local-db.sh` completed successfully.
- Observed PASS: tenant A cannot see tenant B rows in the tested tables.
- Observed PASS: cross-tenant insert rejected by RLS.
- Observed PASS: mixed-tenant relation rejected by composite foreign key.
- Observed PASS: duplicate tenant-scoped publication idempotency key rejected.
- Fixture transaction ended with ROLLBACK; fixtures were not retained.

### Restricted API login and local secret handling

- Created `whatsapp_api` as a login role inheriting `whatsapp_app`.
- Verified through a password-authenticated TCP connection: current user is `whatsapp_api`, `rolsuper=false`, `rolbypassrls=false`, and membership in `whatsapp_app` is true.
- Initial secret-file setup wrote `backend/.env` onto the external project volume. The volume reports as `fuseblk` and did not honor chmod; despite a requested mode 600, `stat` reported 755.
- Corrective action: copied the environment file to the local ext4 home configuration directory `~/.config/whatsapp-status-automation/backend.env`, confirmed directory mode 700 and file mode 600, and removed the copy from the external project volume.
- Updated `database/scripts/setup-local-api-login.sh` to store future secrets under `${XDG_CONFIG_HOME:-$HOME/.config}`, verify directory/file permissions, refuse overwrites, generate a random password, and not print it.
- The credential file is outside the Git repository. No password was printed in terminal output or committed.

### Backend foundation

- Added the independent `backend/` service using Python 3.14, FastAPI 0.162.7, Uvicorn 0.56.0, Psycopg 3.3.10, Psycopg Pool 3.3.4, Pytest 9.2.0, Ruff 0.17.7, and a committed `uv.lock`.
- Implemented `GET /health/live` and `GET /health/ready`; both include a response correlation ID.
- Automated tests: 7 passed. Ruff lint and formatting checks passed.
- Initial Pytest run tried to auto-load a global ROS pytest plugin and failed because the workstation did not have `osrf_pycommon`. Project tests pass with `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`, avoiding unrelated system plugins.
- Test suite emits two third-party deprecation warnings: FastAPI telemetry's OpenTelemetry logging import and Starlette's legacy httpx TestClient integration. They did not fail tests.
- Live Uvicorn smoke test on `127.0.0.1:8000`: `/health/live` returned HTTP 200; `/health/ready` returned HTTP 200 with database reachable; `/openapi.json` listed only the two health endpoints.

### Current limitations and next work

- No bearer-token authentication or tenant membership resolution is implemented yet.
- No business CRUD endpoints are exposed. This is intentional until tenant authorization is in place.
- No scheduler, media storage adapter, worker, or WhatsApp provider publishing implementation is active.
- The RLS tests validate isolation under trusted transaction-local tenant context; they do not protect against a fully compromised application database credential that can issue arbitrary SQL and forge its own custom session settings. The API must set tenant context only after verifying identity and membership server-side, and SQL must remain parameterized.
- Live WhatsApp integration remains blocked pending the documented policy/legal gate.


## 2026-12-10 — OIDC authentication and tenant onboarding slice

- Added PyJWT 2.15.1 with cryptography support to the backend lock. JWT verification obtains public keys from the configured JWKS URL and validates an explicit RS256/ES256 allowlist, exact issuer, audience, expiration, issued-at, subject, and optional not-before claims. Tokens over 16 KiB are rejected. Explicit `email_verified: false` is rejected.
- Stable local identity is `issuer|subject`; email is mutable profile data and is not used as an identity key.
- Added `GET /v1/me` with server-side identity synchronization, plus `GET /v1/tenants` and `POST /v1/tenants` for listing and creating businesses. No route accepts a client-supplied tenant ID as authorization.
- Added migration `0002_authentication_and_tenant_provisioning.sql`: user RLS can see the currently authenticated subject; profile insertion/update is subject-bound; column-level grants prevent the application role from changing auth_subject, user status or identifiers; a SECURITY DEFINER function atomically creates a tenant and its initial active owner membership after checking the same user ID + auth subject.
- Added `schema_migrations` ledger and local application script; the migration itself is written but has not yet been applied to the local database.
- Added JWT tests for valid RSA token, bad issuer, bad audience, expiry, invalid/missing claims, unverified email, wrong signing key, disallowed HS256 and JWKS outage classification. Tenant-input tests cover slug, name, timezone and unexpected fields.
- Current backend test suite: 28 passed. Ruff lint and format checks pass. Two dependency deprecation warnings remain from FastAPI telemetry / Starlette TestClient.
- Identity provider selection remains open. The private environment file has no AUTH_ISSUER/AUTH_AUDIENCE/AUTH_JWKS_URL values yet. Protected routes therefore fail closed with 503 until a provider is selected and configured.
- The API has not yet been tested end-to-end with a real OIDC access token. Migration 0002 and the extended tenant-provisioning SQL tests are still pending local administrator execution.
- Important boundary: PostgreSQL custom transaction-local context is trusted application context, not cryptographic proof against a fully compromised API database credential. JWT validation and membership checks must happen before setting it; SQL must remain parameterized.
