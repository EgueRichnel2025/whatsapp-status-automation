#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="whatsapp_status_dev"
MIGRATION="$ROOT/database/migrations/0002_authentication_and_tenant_provisioning.sql"
VERSION="0002_authentication_and_tenant_provisioning.sql"

if [[ ! -f "$MIGRATION" ]]; then
  echo "Migration file not found: $MIGRATION" >&2
  exit 1
fi

ROLE_EXISTS="$(sudo -u postgres psql -X -d "$DB" -Atqc "SELECT 1 FROM pg_roles WHERE rolname = 'whatsapp_app';")"
if [[ "$ROLE_EXISTS" != "1" ]]; then
  echo "The whatsapp_app role is missing." >&2
  echo "Run: bash database/scripts/provision-local-app-role.sh" >&2
  exit 1
fi

echo "=== Checking migration ledger ==="
LEDGER_EXISTS="$(sudo -u postgres psql -X -d "$DB" -Atqc "SELECT to_regclass('public.schema_migrations') IS NOT NULL;")"

if [[ "$LEDGER_EXISTS" == "t" ]]; then
  APPLIED="$(sudo -u postgres psql -X -d "$DB" -Atqc "SELECT EXISTS (SELECT 1 FROM public.schema_migrations WHERE version = '$VERSION');")"
  if [[ "$APPLIED" == "t" ]]; then
    echo "$VERSION is already applied. Nothing to do."
    exit 0
  fi
fi

echo "=== Applying $VERSION ==="
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB" -f "$MIGRATION"

echo "=== Confirming migration record ==="
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB" -c \
  "SELECT version, applied_at FROM public.schema_migrations ORDER BY applied_at;"
