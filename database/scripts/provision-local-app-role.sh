#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="whatsapp_status_dev"

if [[ "${1:-$DB}" != "$DB" ]]; then
  echo "Refusing to provision roles in unexpected database: ${1}" >&2
  exit 2
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not installed." >&2
  exit 1
fi

echo "Provisioning local non-login application role in $DB..."
sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB" \
  -f "$ROOT/database/dev/provision_app_role.sql"

echo "Role whatsapp_app is ready."
