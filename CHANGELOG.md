# Changelog

## 0.1.4

- `setup.sh` and `update.sh` no longer flood non-interactive output with image-pull progress.
- Install guide: troubleshooting entries for harmless migrate notices, scanner noise in the app log, and busy ports 80/443.

## 0.1.3

- Install behind an existing web server (nginx, Apache, Traefik...): `setup.sh` detects busy ports 80/443, offers proxy mode and prints a ready-made nginx config, including an IP-restricted `/admin`. See `docker-compose.proxy.yml`.
- Install guide: exact download and checksum commands.

## 0.1.2

- Prebuilt multi-arch (amd64/arm64) Docker images are published to GHCR with every release. Installs and upgrades now pull images instead of building on your server: faster, and no 2 GB build RAM needed.
- New `scripts/update.sh`: backs up the database, verifies the release checksum, updates the files and restarts. `./scripts/update.sh --check` only reports whether an update exists.
- `docker-compose.build.yml` builds from source for contributors.

**Upgrading from 0.1.1 or earlier (one time):** extract this release over your install folder, then run `docker compose up -d`. From here on, use `./scripts/update.sh`.

## 0.1.1

- New Nutmeg logo and favicon throughout the app.
- Poppins headings with Geist body text.
- "Support" link in the dashboard sidebar.
- Sign-in page no longer mentions a fixed 2 GB quota.
- Fixed `pnpm typecheck` on a clean checkout.

## 0.1.0

First public, self-hostable release.

- Boards and lists, rich-text tasks, task types, dependency links, invites.
- Multi-workspace with row-level-security tenant isolation.
- Optional S3-compatible attachment storage (R2, S3, MinIO, ...).
- Operator panel with TOTP, IP allowlist and audit log.
- Configurable `WORKSPACE_STORAGE_LIMIT_BYTES` and `MAX_MEMBERS_PER_WORKSPACE`.
- Docker Compose install with `scripts/setup.sh`.
