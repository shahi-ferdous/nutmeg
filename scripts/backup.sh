#!/bin/sh
# Nightly PostgreSQL backup with retention.
#
# Runs inside the `backup` service. Dumps land in the `backups` volume, which
# you should sync off-box (e.g. `rclone sync /backups r2:nutmeg-backups`).
set -eu

RETENTION="${BACKUP_RETENTION_DAYS:-14}"
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"

mkdir -p /backups

while true; do
  ts="$(date +%Y%m%d-%H%M%S)"
  file="/backups/nutmeg-${ts}.sql.gz"

  echo "[backup] dumping database to ${file}"
  if pg_dump --no-owner --no-privileges --format=plain | gzip -9 > "${file}"; then
    echo "[backup] wrote ${file}"
  else
    echo "[backup] dump failed, discarding partial file" >&2
    rm -f "${file}"
  fi

  find /backups -maxdepth 1 -name 'nutmeg-*.sql.gz' -type f -mtime +"${RETENTION}" -print -delete

  sleep "${INTERVAL}"
done
