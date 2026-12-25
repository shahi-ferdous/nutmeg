#!/bin/sh
# Interactive first-time setup for a Docker install.
#
#   ./scripts/setup.sh
#
# Creates `.env` from `.env.example` with freshly generated secrets, then
# builds and starts Nutmeg. Safe to re-run: it refuses to overwrite an
# existing `.env`.
set -eu

cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required. Install it from https://docs.docker.com/engine/install/" >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 is required (the 'docker compose' command)." >&2
  exit 1
fi
if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate secrets." >&2
  exit 1
fi
if [ -f .env ]; then
  echo ".env already exists — leaving it untouched." >&2
  echo "Delete it first if you really want to start over." >&2
  exit 1
fi

printf "Domain name for Nutmeg (e.g. tasks.example.com), or press Enter to use plain HTTP on this machine: "
read -r DOMAIN_INPUT

if [ -n "$DOMAIN_INPUT" ]; then
  DOMAIN_VALUE="$DOMAIN_INPUT"
  APP_URL="https://$DOMAIN_INPUT"
else
  DOMAIN_VALUE=""
  APP_URL="http://localhost"
  printf "Public URL people will use (default %s): " "$APP_URL"
  read -r URL_INPUT
  [ -n "$URL_INPUT" ] && APP_URL="$URL_INPUT"
fi

rand() { openssl rand -hex 24; }

# Replace KEY="..." in .env (values here never contain "|" or newlines).
set_var() {
  sed -i.bak "s|^$1=.*|$1=\"$2\"|" .env && rm -f .env.bak
}

cp .env.example .env
chmod 600 .env
set_var DOMAIN "$DOMAIN_VALUE"
set_var POSTGRES_PASSWORD "$(rand)"
set_var APP_DB_PASSWORD "$(rand)"
set_var BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
set_var BETTER_AUTH_URL "$APP_URL"
set_var NEXT_PUBLIC_APP_URL "$APP_URL"

echo
echo "Created .env with generated secrets. Starting Nutmeg..."
if docker compose pull; then
  docker compose up -d
else
  echo "Could not pull prebuilt images; building from source instead (slower)."
  docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
fi

echo
echo "Nutmeg is starting at: $APP_URL"
echo "Next steps:"
echo "  1. Open $APP_URL and create your account."
echo "  2. Optional: edit .env to add file storage, email and OAuth, then run"
echo "       docker compose up -d"
echo "  3. Optional operator panel: docker compose run --rm --entrypoint \"\" migrate \\"
echo "       pnpm exec tsx scripts/admin.ts grant you@example.com"
