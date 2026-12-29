#!/bin/sh
# Database backups: one every BACKUP_INTERVAL_SECONDS (default daily) with
# retention, plus on-demand backups requested from the admin panel.
#
# Runs inside the `backup` service, which is the only place with database-owner
# credentials; the web app never gets them. The app and this script share the
# `backups` volume:
#   nutmeg-<time>.sql.gz         scheduled backup (pruned after BACKUP_RETENTION_DAYS)
#   nutmeg-manual-<time>.sql.gz  taken from the admin panel (kept until deleted)
#   .request                     marker the app writes to ask for a backup now
#   .agent                       heartbeat so the app knows this service is running
#   .last-result                 outcome of the most recent run
# Sync the volume off-box regularly (e.g. `rclone sync /backups r2:nutmeg-backups`).
set -eu

DIR="${BACKUP_DIR:-/backups}"
RETENTION="${BACKUP_RETENTION_DAYS:-14}"
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"
POLL="${BACKUP_POLL_SECONDS:-3}"

mkdir -p "$DIR"
# The app runs as uid 1001. It needs to list, download and delete backups and to
# drop the request marker, but never to run pg_dump.
chown 1001:1001 "$DIR" 2>/dev/null || true

record() { printf '%s\t%s\t%s\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$2" > "$DIR/.last-result"; }

dump() {
  prefix="$1"
  name="nutmeg-${prefix}$(date +%Y%m%d-%H%M%S).sql.gz"
  part="$DIR/.${name}.part"
  echo "[backup] dumping database to ${name}"
  # Privileges are kept (no --no-privileges) so a restore leaves the app role's
  # grants and the row-level security policies exactly as they were.
  if pg_dump --no-owner --format=plain > "${part}.sql" && gzip -9 < "${part}.sql" > "$part"; then
    rm -f "${part}.sql"
    chmod 0644 "$part"
    mv "$part" "$DIR/$name"
    echo "[backup] wrote ${name}"
    record ok "$name"
  else
    echo "[backup] dump failed, discarding partial file" >&2
    rm -f "${part}.sql" "$part"
    record error "pg_dump failed; see the backup service log"
  fi
}

last=0
while true; do
  touch "$DIR/.agent"

  if [ -f "$DIR/.request" ]; then
    rm -f "$DIR/.request"
    dump manual-
  fi

  now="$(date +%s)"
  if [ $((now - last)) -ge "$INTERVAL" ]; then
    dump ""
    last="$now"
    find "$DIR" -maxdepth 1 -name 'nutmeg-[0-9]*.sql.gz' -type f -mtime +"$RETENTION" -print -delete
  fi

  sleep "$POLL"
done
