# Product API

Independent backend service for WhatsApp Status Automation.

## Stack

- Python 3.14
- FastAPI for HTTP routing, request handling and generated OpenAPI
- Psycopg 3 connection pool for PostgreSQL
- Uvicorn ASGI server
- Pytest and Ruff for tests and static checks

FastAPI is used as the API framework, while PostgreSQL remains the source of truth. The backend uses the existing SQL migration; the application must not create or mutate schema at startup.

## Local setup

From the repository root, create a restricted local login and a private backend/.env file:

    bash database/scripts/setup-local-api-login.sh

The script generates a random password, provisions whatsapp_api as a member of the non-login whatsapp_app role, and writes backend/.env with permissions 600. It refuses to overwrite an existing .env file.

Then from this directory:

    uv sync --all-groups

Run checks:

    PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 uv run pytest
    uv run ruff check .
    uv run ruff format --check .

The environment variable prevents unrelated globally installed pytest plugins from loading into this isolated project.

Run the API:

    uv run uvicorn --env-file .env whatsapp_status_api.main:app --reload --host 127.0.0.1 --port 8000

Health endpoints:

- GET /health/live: process liveness; does not depend on PostgreSQL.
- GET /health/ready: checks that the configured PostgreSQL pool can execute SELECT 1; returns HTTP 503 if the database is not available.

## Security boundary

This first slice deliberately exposes no business CRUD endpoints and no fake authentication. Product routes must not be added until bearer-token verification and trusted tenant membership resolution are wired. Every request that touches tenant-owned data must set app.user_id and app.tenant_id transaction-locally after server-side authorization.

The normal API database identity must be a login member of the non-login whatsapp_app role; it must not own tables, be a superuser, or have BYPASSRLS. Use a separate migration administrator for schema changes.

Provider publishing is not implemented. The mock provider and WhatsApp policy/legal gate remain separate concerns.
