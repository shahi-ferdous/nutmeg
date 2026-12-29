#!/bin/sh
# Update a Docker install of Nutmeg to the latest release.
#
#   ./scripts/update.sh            # update to the latest release
#   ./scripts/update.sh 1.0.0      # update to a specific version
#   ./scripts/update.sh --check    # only report whether an update exists
#
# What it does: backs up the database, downloads the release archive and
# verifies its checksum, replaces the install files (never `.env`), pulls the
# matching images and restarts. Migrations run automatically on start.
#
# Contacts github.com only while you run it; Nutmeg itself never phones home.
set -eu

REPO="shahi-ferdous/nutmeg"

# Everything lives in a function so the shell has read the whole script before
# the archive replaces this file.
main() {
  cd "$(dirname "$0")/.."

  CHECK_ONLY=0
  TARGET=""
  for arg in "$@"; do
    case "$arg" in
      --check) CHECK_ONLY=1 ;;
      -h|--help) sed -n '2,10p' "$0"; return 0 ;;
      *) TARGET="${arg#v}" ;;
    esac
  done

  need() { command -v "$1" >/dev/null 2>&1 || { echo "$1 is required." >&2; exit 1; }; }
  need curl
  need tar
  if command -v sha256sum >/dev/null 2>&1; then
    SHA="sha256sum"
  elif command -v shasum >/dev/null 2>&1; then
    SHA="shasum -a 256"
  else
    echo "sha256sum or shasum is required to verify the download." >&2
    exit 1
  fi

  [ -f .env ] || { echo "No .env here. Run this from your Nutmeg install folder." >&2; exit 1; }

  CURRENT="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' package.json | head -n 1)"

  if [ -z "$TARGET" ]; then
    TARGET="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
      | sed -n 's/.*"tag_name": *"v\{0,1\}\([^"]*\)".*/\1/p' | head -n 1)"
    [ -n "$TARGET" ] || { echo "Could not determine the latest release." >&2; exit 1; }
  fi

  echo "Installed: ${CURRENT:-unknown}"
  echo "Available: $TARGET"

  if [ "$CURRENT" = "$TARGET" ]; then
    echo "Already up to date."
    return 0
  fi
  if [ "$CHECK_ONLY" = 1 ]; then
    echo "Update available. Run ./scripts/update.sh to install it."
    echo "Changelog: https://github.com/$REPO/releases/tag/v$TARGET"
    return 0
  fi

  need docker
  docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is required." >&2; exit 1; }

  echo
  echo "Read what changed first: https://github.com/$REPO/releases/tag/v$TARGET"
  printf "Update from %s to %s? [y/N] " "${CURRENT:-unknown}" "$TARGET"
  read -r ANSWER
  case "$ANSWER" in y|Y|yes|YES) ;; *) echo "Cancelled."; return 0 ;; esac

  # 1. Back up the database (kept in ./backups next to .env).
  mkdir -p backups
  BACKUP="backups/pre-update-$(date +%Y%m%d-%H%M%S).sql.gz"
  echo "Backing up the database to $BACKUP ..."
  if docker compose ps --status running db 2>/dev/null | grep -q db; then
    docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "$BACKUP"
    [ -s "$BACKUP" ] || { echo "Backup is empty; aborting." >&2; rm -f "$BACKUP"; exit 1; }
  else
    echo "The database is not running; skipping the backup." >&2
    printf "Continue without a backup? [y/N] "
    read -r ANSWER
    case "$ANSWER" in y|Y|yes|YES) ;; *) echo "Cancelled."; return 0 ;; esac
  fi

  # 2. Download and verify the release archive.
  NAME="nutmeg-$TARGET"
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  BASE="https://github.com/$REPO/releases/download/v$TARGET"
  echo "Downloading $NAME ..."
  curl -fsSL -o "$WORK/$NAME.tar.gz" "$BASE/$NAME.tar.gz"
  curl -fsSL -o "$WORK/$NAME.tar.gz.sha256" "$BASE/$NAME.tar.gz.sha256"
  EXPECTED="$(cut -d ' ' -f 1 "$WORK/$NAME.tar.gz.sha256")"
  ACTUAL="$($SHA "$WORK/$NAME.tar.gz" | cut -d ' ' -f 1)"
  if [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "Checksum mismatch; the download was not installed." >&2
    exit 1
  fi
  echo "Checksum OK."

  # 3. Replace the install files. `.env` is not in the archive, so it is kept.
  #    Local edits to Caddyfile or docker-compose.yml are overwritten: save
  #    yours first if you have changed them (or use docker-compose.override.yml).
  tar -xzf "$WORK/$NAME.tar.gz" --strip-components=1 -C .

  # Remember where the uploads folder lives (shown in /admin/storage).
  grep -q '^UPLOADS_HOST_PATH=' .env || printf 'UPLOADS_HOST_PATH="%s/uploads"\n' "$(pwd)" >> .env

  # 4. Pull the matching images and restart. Migrations run before the app.
  NUTMEG_VERSION="$TARGET"
  export NUTMEG_VERSION
  echo "Pulling images ..."
  if [ -t 1 ]; then docker compose pull; else docker compose pull --quiet; fi
  echo "Restarting ..."
  docker compose up -d --remove-orphans
  docker image prune -f >/dev/null 2>&1 || true

  echo
  echo "Updated to $TARGET. Database backup: $BACKUP"
  echo "If something looks wrong, check: docker compose logs --tail 100 app migrate"
}

main "$@"
exit $?
