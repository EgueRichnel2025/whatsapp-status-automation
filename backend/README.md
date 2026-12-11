# Product API

Independent backend service for WhatsApp Status Automation.

## Stack

- Python 3.14
- FastAPI for HTTP routing, request handling and generated OpenAPI
- Psycopg 3 connection pool for PostgreSQL
- PyJWT with cryptography for OIDC/JWKS bearer-token verification
- Uvicorn ASGI server
- Pytest and Ruff for tests and static checks

PostgreSQL remains the source of truth. The backend uses numbered SQL migrations; it does not create or mutate schema at startup.

## Local setup

From the repository root, provision the restricted database role, apply migration 0002 and run the database integration tests:

    bash database/scripts/provision-local-app-role.sh
    bash database/scripts/apply-local-migration-0002.sh
    bash database/scripts/test-local-db.sh

The first setup step creates the non-login whatsapp_app role. Migration 0002 adds subject-bound user policies and atomic tenant provisioning. The test runner re-provisions the role safely and runs rollback-only integration tests.

Create the API database login and private environment file only if they do not already exist:

    bash database/scripts/setup-local-api-login.sh

The script stores the database URL outside the project volume at `${XDG_CONFIG_HOME:-$HOME/.config}/whatsapp-status-automation/backend.env`, with a private directory (700) and file mode (600). It refuses to overwrite an existing file.

Configure the Supabase Auth values in that private environment file before using protected endpoints:

- AUTH_ISSUER: `https://<project-ref>.supabase.co/auth/v1` (exact value of the JWT `iss` claim).
- AUTH_AUDIENCE: `authenticated` (the expected JWT audience).
- AUTH_JWKS_URL: `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`.
- AUTH_CLOCK_SKEW_SECONDS: optional clock tolerance (default 30; maximum 300).

This product uses the dedicated Supabase project `qauwpofihzkvsyjlbbdy`. Its current JWT signing key is ECC (P-256), which signs tokens with ES256. The legacy HS256 key remains under Previously used so Supabase can verify older tokens that have not expired; do not revoke it prematurely. The API intentionally accepts only asymmetric RS256 or ES256 tokens and the JWKS endpoint publishes trusted asymmetric public keys. Protected /v1 routes remain closed until the private environment file is configured and the API process is restarted. Do not insert a mock or hard-coded token into the application.

The API validates the JWT signature, exact issuer, audience, expiry and issued-at claims. It uses the issuer+subject pair as the stable identity; email is profile data, not an authentication key. Supabase may omit the optional `email_verified` claim, so the verifier rejects it only when explicitly set to false.

From this directory, install the locked dependencies:

    uv sync --all-groups

Run checks:

    PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 uv run pytest
    uv run ruff check .
    uv run ruff format --check .

Run the API:

    uv run uvicorn --env-file "${XDG_CONFIG_HOME:-$HOME/.config}/whatsapp-status-automation/backend.env" whatsapp_status_api.main:app --reload --host 127.0.0.1 --port 8000

## Implemented endpoints

- GET /health/live: process liveness; no database dependency.
- GET /health/ready: checks that the configured PostgreSQL pool can execute SELECT 1.
- GET /v1/me: verifies the bearer token, synchronizes the OIDC identity and returns the current user.
- GET /v1/tenants: lists active business memberships for the authenticated user.
- POST /v1/tenants: atomically creates a business and makes the creator its owner.
- GET /v1/tenants/{tenant_id}/contents: lists text content for an active workspace member, with status filters, search and pagination.
- POST /v1/tenants/{tenant_id}/contents: creates a text draft for owners, admins and editors.
- PATCH /v1/tenants/{tenant_id}/contents/{content_id}: updates a tenant-owned text item for owners, admins and editors.

All API errors use a stable error envelope with code, safe message, retryability and correlation ID.

## Security boundaries

- No passwords, refresh tokens or provider credentials are stored in this API.
- Tenant identity is derived from the signed token and a database membership check, never a browser-supplied tenant ID.
- User synchronization is restricted by RLS to the verified issuer+subject context.
- The application role can update only email and display_name; it cannot change auth_subject, status or user identifiers.
- Tenant creation is exposed through a narrow SECURITY DEFINER database function that verifies the current authenticated user, creates the tenant and its owner membership atomically, and is executable only by the application role.
- The normal API database identity must not own tables, be a superuser or have BYPASSRLS.
- The API sets custom transaction-local PostgreSQL context only after JWT verification. These settings are trusted application context, not a cryptographic boundary against a fully compromised API database credential.
- Tenant-scoped content routes use a shared transaction dependency. It verifies the signed-token user has an active membership in the requested active tenant, then sets transaction-local user and tenant context on the same connection used by the route.
- A browser-supplied tenant ID is only a workspace locator: it is never accepted as proof of membership. Missing or inactive membership returns the same not-found response.
- PostgreSQL forced RLS remains enabled for content and media rows. Queries also bind to the verified tenant context, and writes are restricted to owner, admin and editor roles; viewers are read-only.
- The current library stores text drafts only. Media rows already have a tenant-scoped schema, but upload, scanning and private object access must be implemented before image/video creation or previews are enabled.

Live WhatsApp publishing remains out of scope while the policy/legal gate is unresolved.
