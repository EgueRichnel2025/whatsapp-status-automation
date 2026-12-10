#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${1:-whatsapp_status_dev}"

if [[ "$DB" != "whatsapp_status_dev" ]]; then
  echo "Refusing to run against unexpected database: $DB" >&2
  exit 2
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not installed." >&2
  exit 1
fi

echo "=== Ensure local application role is provisioned ==="
bash "$ROOT/database/scripts/provision-local-app-role.sh"

echo
echo "=== Verify authentication migration ==="
LEDGER_EXISTS="$(sudo -u postgres psql -X -d "$DB" -Atqc "SELECT to_regclass('public.schema_migrations') IS NOT NULL;")"
if [[ "$LEDGER_EXISTS" != "t" ]]; then
  echo "Authentication migration 0002 has not been applied." >&2
  echo "Run: bash database/scripts/apply-local-migration-0002.sh" >&2
  exit 1
fi

AUTH_MIGRATION_APPLIED="$(sudo -u postgres psql -X -d "$DB" -Atqc \
  "SELECT EXISTS (SELECT 1 FROM public.schema_migrations WHERE version = '0002_authentication_and_tenant_provisioning.sql');")"
if [[ "$AUTH_MIGRATION_APPLIED" != "t" ]]; then
  echo "Authentication migration 0002 has not been applied." >&2
  echo "Run: bash database/scripts/apply-local-migration-0002.sh" >&2
  exit 1
fi

echo
echo "=== Run rollback-only tenant and authentication tests ==="
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB" \
  -f "$ROOT/database/tests/tenant_isolation.sql"

echo
echo "Local database checks completed."
