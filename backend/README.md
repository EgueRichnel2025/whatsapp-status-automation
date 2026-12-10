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

Configure the OIDC values in that private environment file before using protected endpoints:

- AUTH_ISSUER: exact issuer value from the identity provider's discovery document.
- AUTH_AUDIENCE: API audience expected in the access token.
- AUTH_JWKS_URL: HTTPS JWKS endpoint containing the public signing keys.
- AUTH_CLOCK_SKEW_SECONDS: optional clock tolerance (default 30; maximum 300).

**No identity provider has been selected yet.** Until these values are configured, protected /v1 routes fail closed with 503. Do not insert a mock or hard-coded token into the application.

The API accepts asymmetric RS256 or ES256 JWTs only. It validates the signature, exact issuer, audience, expiry and issued-at claims. It uses the issuer+subject pair as the stable identity; email is profile data, not an authentication key. An explicitly unverified email claim is rejected.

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

All API errors use a stable error envelope with code, safe message, retryability and correlation ID.

## Security boundaries

- No passwords, refresh tokens or provider credentials are stored in this API.
- Tenant identity is derived from the signed token and a database membership check, never a browser-supplied tenant ID.
- User synchronization is restricted by RLS to the verified issuer+subject context.
- The application role can update only email and display_name; it cannot change auth_subject, status or user identifiers.
- Tenant creation is exposed through a narrow SECURITY DEFINER database function that verifies the current authenticated user, creates the tenant and its owner membership atomically, and is executable only by the application role.
- The normal API database identity must not own tables, be a superuser or have BYPASSRLS.
- The API sets custom transaction-local PostgreSQL context only after JWT verification. These settings are trusted application context, not a cryptographic boundary against a fully compromised API database credential.
- Business data endpoints requiring a selected tenant remain disabled until the shared tenant-transaction dependency is added and tested.

Live WhatsApp publishing remains out of scope while the policy/legal gate is unresolved.
