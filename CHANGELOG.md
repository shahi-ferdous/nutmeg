# Changelog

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
