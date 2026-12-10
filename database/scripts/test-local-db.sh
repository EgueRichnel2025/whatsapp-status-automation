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
echo "=== Provision non-login application role ==="
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/database/dev/provision_app_role.sql"
echo
echo "=== Run rollback-only tenant isolation tests ==="
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/database/tests/tenant_isolation.sql"
echo
echo "Local database checks completed."
