#!/usr/bin/env bash
# The portal from its source checkout, on SQLite, against the local Keycloak. See README.md.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
portal="${PYOBS_PORTAL_DIR:-$here/../../../pyobs-portal}"
cd "$portal"

export SQL_DATABASE="$here/portal.sqlite3"
export KEYCLOAK_SERVER_URL=http://localhost:8180
export KEYCLOAK_REALM=pyobs
export KEYCLOAK_CLIENT_ID=portal
export KEYCLOAK_CLIENT_SECRET=local-dev-secret
export KEYCLOAK_REQUIRED_GROUP=/pyobs-portal
export CORS_ALLOWED_ORIGINS=http://localhost:5173
export DEBUG=1

uv run manage.py migrate --noinput
# Users, projects and tasks (idempotent), see seed.py
uv run manage.py shell < "$here/seed.py"
exec uv run manage.py runserver 127.0.0.1:8097
