#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="whatsapp_status_dev"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
SECRET_DIR="$CONFIG_HOME/whatsapp-status-automation"
ENV_FILE="$SECRET_DIR/backend.env"

if [[ -e "$ENV_FILE" ]]; then
  echo "Refusing to overwrite existing $ENV_FILE. Back it up or remove it intentionally first." >&2
  exit 2
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate a local database password." >&2
  exit 1
fi

echo "Checking PostgreSQL role whatsapp_app..."
ROLE_EXISTS="$(sudo -u postgres psql -X -d "$DB" -Atqc "SELECT 1 FROM pg_roles WHERE rolname = 'whatsapp_app';")"
if [[ "$ROLE_EXISTS" != "1" ]]; then
  echo "The whatsapp_app role is missing. Run database/scripts/provision-local-app-role.sh first." >&2
  exit 1
fi

install -d -m 700 "$SECRET_DIR"
chmod 700 "$SECRET_DIR"
if [[ "$(stat -c '%a' "$SECRET_DIR")" != "700" ]]; then
  echo "Could not enforce private permissions on $SECRET_DIR." >&2
  exit 1
fi

DB_PASSWORD="$(openssl rand -hex 32)"
trap 'unset DB_PASSWORD' EXIT
echo "Provisioning restricted local login whatsapp_api..."
{
  cat "$ROOT/database/dev/provision_local_api_login.sql"
  printf "\nALTER ROLE whatsapp_api PASSWORD '%s';\n" "$DB_PASSWORD"
} | sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d "$DB"

umask 077
cat > "$ENV_FILE" <<EOF
DATABASE_URL=postgresql://whatsapp_api:${DB_PASSWORD}@127.0.0.1:5432/${DB}
DB_POOL_MIN_SIZE=1
DB_POOL_MAX_SIZE=5
APP_ENV=development
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
AUTH_CLOCK_SKEW_SECONDS=30
EOF
chmod 600 "$ENV_FILE"
unset DB_PASSWORD

if [[ "$(stat -c '%a' "$ENV_FILE")" != "600" ]]; then
  echo "Could not enforce mode 600 on $ENV_FILE; refusing to leave credentials there." >&2
  rm -f "$ENV_FILE"
  exit 1
fi

echo "Created $ENV_FILE with mode 600."
echo "The generated database password was not printed."
echo "Configure AUTH_ISSUER, AUTH_AUDIENCE and AUTH_JWKS_URL for your OIDC identity provider."
echo "Start the API from backend/ with:"
echo "  uv run uvicorn --env-file \"$ENV_FILE\" whatsapp_status_api.main:app --reload --host 127.0.0.1 --port 8000"
