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

port_in_use() { command -v ss >/dev/null 2>&1 && ss -ltn 2>/dev/null | grep -q ":$1 "; }

# If something else already serves 80/443 (nginx, Apache, another stack), the
# bundled Caddy cannot start. Offer to run behind that server instead.
BEHIND_PROXY=0
APP_PORT=3000
if port_in_use 80 || port_in_use 443; then
  echo
  echo "Ports 80/443 are already in use on this machine (another web server?)."
  echo "Nutmeg can run behind it: the app listens on 127.0.0.1 only and your"
  echo "existing server handles HTTPS and forwards to it."
  printf "Run behind your existing web server? [Y/n] "
  read -r PROXY_ANSWER
  case "$PROXY_ANSWER" in n|N|no|NO) ;; *) BEHIND_PROXY=1 ;; esac
  if [ "$BEHIND_PROXY" = 1 ]; then
    while port_in_use "$APP_PORT"; do APP_PORT=$((APP_PORT + 1)); done
  fi
fi

cp .env.example .env
chmod 600 .env
# Where "store files on this server's disk" keeps them, as shown in /admin/storage.
printf 'UPLOADS_HOST_PATH="%s/uploads"\n' "$(pwd)" >> .env
if [ "$BEHIND_PROXY" = 1 ]; then
  {
    echo
    echo "# Run behind an existing reverse proxy (see docker-compose.proxy.yml)"
    echo "COMPOSE_FILE=docker-compose.yml:docker-compose.proxy.yml"
    echo "APP_PORT=$APP_PORT"
  } >> .env
fi
set_var DOMAIN "$DOMAIN_VALUE"
set_var POSTGRES_PASSWORD "$(rand)"
set_var APP_DB_PASSWORD "$(rand)"
set_var BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
set_var BETTER_AUTH_URL "$APP_URL"
set_var NEXT_PUBLIC_APP_URL "$APP_URL"

echo
echo "Created .env with generated secrets. Starting Nutmeg..."
if { [ -t 1 ] && docker compose pull; } || { [ ! -t 1 ] && docker compose pull --quiet; }; then
  docker compose up -d
else
  echo "Could not pull prebuilt images; building from source instead (slower)."
  docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
fi

echo
echo "Nutmeg is starting at: $APP_URL"
if [ "$BEHIND_PROXY" = 1 ]; then
  echo
  echo "It is listening on http://127.0.0.1:$APP_PORT. Point your web server at it,"
  echo "(CloudPanel: add a Reverse Proxy site pointing at that URL.) For plain"
  echo "nginx, add this server block and get a certificate with certbot:"
  echo
  cat <<NGINX
  server {
    server_name ${DOMAIN_VALUE:-your.domain};
    client_max_body_size 25m;

    location / {
      proxy_pass http://127.0.0.1:$APP_PORT;
      proxy_set_header Host \$host;
      proxy_set_header X-Forwarded-Proto \$scheme;
      proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    }

    # Operator panel: only your own IP (the bundled Caddy does this for you).
    # Behind Cloudflare, restrict /admin with a Cloudflare WAF rule instead.
    location /admin {
      allow 127.0.0.1;
      allow YOUR.IP.ADDRESS;
      deny all;
      error_page 403 =404 @hidden;
      proxy_pass http://127.0.0.1:$APP_PORT;
      proxy_set_header Host \$host;
      proxy_set_header X-Forwarded-Proto \$scheme;
      proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    }
    location @hidden { return 404; }
  }
NGINX
  echo
fi
echo "Next steps:"
echo "  1. Open $APP_URL and create your account."
echo "  2. Optional: edit .env to add file storage, email and OAuth, then run"
echo "       docker compose up -d"
echo "  3. Optional operator panel: docker compose run --rm --entrypoint \"\" migrate \\"
echo "       pnpm exec tsx scripts/admin.ts grant you@example.com"
