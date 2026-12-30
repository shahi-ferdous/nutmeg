# Nutmeg

Open-source, self-hosted project and task management. Boards and lists, rich
task descriptions and comments with pasted images, express entry and spreadsheet
import for bulk task entry, an MCP server for AI tools, multiple workspaces with roles and invite
links, and database-level tenant isolation. MIT licensed, no telemetry.

Website and install guide: <https://nutmeg.remotely.life>

## Quick start (Docker)

You need a Linux server with Docker (Compose v2) and ~1 GB RAM. Download the
latest `nutmeg-x.y.z.tar.gz` from the Releases page, then:

```bash
tar -xzf nutmeg-*.tar.gz && cd nutmeg-*
./scripts/setup.sh
```

The script asks for your domain (or uses plain HTTP), generates every secret,
writes `.env`, then pulls and starts Postgres, the app and Caddy (automatic
HTTPS). Open the URL it prints and create your account.

- **Domain + HTTPS:** point an `A` record at the server and open ports 80/443.
- **Upgrade:** run `./scripts/update.sh`. It backs up the database, verifies
  the release checksum, updates the files and pulls the matching prebuilt
  image. `./scripts/update.sh --check` only reports whether an update exists.
  Migrations run automatically. (Upgrading from 0.1.1 or earlier: extract the
  new release over the folder once and run `docker compose up -d`.)
- **Build from source** instead of pulling images:
  `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.
- **Back up:** a nightly `pg_dump` lands in the `backups` volume; copy it
  off-box. Attachments live in your object storage, not in Postgres.

## Configuration

Everything is in `.env` (see [`.env.example`](.env.example) for every option).

| Variable | Purpose |
| --- | --- |
| `DOMAIN` | Public domain for automatic HTTPS; blank = HTTP on port 80 |
| `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL` | The public URL of your install |
| `WORKSPACE_STORAGE_LIMIT_BYTES` | Attachment quota per **new** workspace (default 10 GiB) |
| `MAX_MEMBERS_PER_WORKSPACE` | Members per workspace, `0` = unlimited (default) |
| `R2_*`, `S3_REGION`, `S3_FORCE_PATH_STYLE` | Optional attachment storage on any S3-compatible service |
| `SMTP_*`, `EMAIL_FROM` | Optional email (password reset); logged to console if blank |
| `GOOGLE_*`, `GITHUB_*` | Optional OAuth sign-in |
| `ADMIN_ALLOWED_IPS` | IPs allowed to reach the operator panel |

To change the quota of an existing workspace:
`UPDATE workspace SET storage_limit_bytes = 21474836480 WHERE slug = 'acme';`

## Stack

| Concern | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router) + TypeScript, RSC + Server Actions |
| UI | Tailwind CSS v4 + shadcn/ui (Radix) |
| Auth | Better Auth — email/password + optional Google/GitHub OAuth |
| Database | PostgreSQL + Drizzle ORM |
| Rich text | Tiptap (stored as ProseMirror JSON, never HTML) |
| Board DnD | `@dnd-kit` |
| Storage | Any S3-compatible bucket (R2, S3, MinIO, ...), private, presigned URLs |
| Deploy | Docker Compose (app + Postgres + Caddy + backups) |

## Upload limits

| Limit | Value | Enforced |
| --- | --- | --- |
| Storage per workspace | `WORKSPACE_STORAGE_LIMIT_BYTES` | Atomic reservation before a presigned URL is issued |
| Members per workspace | `MAX_MEMBERS_PER_WORKSPACE` (0 = unlimited) | Row-locked seat count on invite redemption |
| Max image size | 5 MB (`MAX_UPLOAD_BYTES`) | Before signing, and the real size again on confirm |
| Max document size | 25 MB (`MAX_FILE_BYTES`) | Before signing, and the real size again on confirm |
| Allowed images | JPEG, PNG, WebP, GIF | MIME allowlist + extension match + magic-number check |
| Allowed documents | PDF, Word, Excel, PowerPoint (old and new), OpenDocument, RTF, CSV, TXT, Markdown, ZIP | Typed by extension; container signature check (PDF, ZIP, OLE, RTF; text must have no NUL bytes); always served as a download |
| Upload URL lifetime | 5 minutes | Presigned `PUT` |
| Download URL lifetime | 1 hour (env-overridable) | Presigned `GET`, refreshed on every view |

All limits live in `src/server/storage/limits.ts`. Sizes are bytes internally and
shown as binary units (GiB). SVG and HTML are excluded: they are XSS vectors
when served inline.

## How tenancy works

Isolation is enforced in three layers, and the third is the one that makes it
hard to get wrong:

1. **Session-derived resolution.** The workspace comes from the URL slug plus
   the signed-in user's membership — never from the client. Non-members get a
   `404`, so a workspace's existence is not revealed.
2. **Role checks.** `requireMembership(slug, "admin")` gates every admin-only
   route and action; members get a `403`.
3. **Postgres row-level security.** Every tenant table carries `workspace_id`
   and a policy keyed on transaction-local settings set by
   `src/server/db/tenant.ts`:

   ```ts
   withTenant({ workspaceId, userId }, (tx) => tx.select().from(task));
   ```

   With no settings present, policies match **zero rows** — a query that forgets
   to scope itself returns nothing rather than another tenant's data. Writes
   that target a foreign `workspace_id` are rejected by the policy's
   `WITH CHECK`.

> **Important:** Postgres skips row-level security entirely for superusers and
> roles with `BYPASSRLS`, even with `FORCE ROW LEVEL SECURITY`. The app must
> connect as the restricted `nutmeg_app` role created by migration `0005`.
> `DATABASE_URL` is the app role; `DATABASE_ADMIN_URL` is only used by
> `drizzle-kit` and test setup. The test suite aborts if `DATABASE_URL` resolves
> to a role that would bypass RLS.

### Other security measures

- Zod validation on every server action and route handler input.
- Object keys are namespaced `workspaces/{workspaceId}/files/{uuid}.{ext}`; the
  bucket stays private and the key contains no user input.
- Uploads use short-lived presigned `PUT` URLs (5 minutes) with the content type
  and length pinned in the signature; the quota is checked — and atomically
  reserved — before signing.
- Confirmation verifies the real object size and its **magic number**, so a
  non-image payload that claims to be an image is rejected and deleted.
- Reads never expose a signed URL from storage: `GET /api/files/[slug]/[id]`
  re-checks membership and then redirects to a fresh one-hour presigned `GET`.
- Descriptions are stored as JSON and rendered by Tiptap — no
  `dangerouslySetInnerHTML`, so pasted content cannot become XSS.
- Invite tokens are stored hashed, with expiry, usage caps and revocation.
- CSP, HSTS and related headers are set in `next.config.ts` and `Caddyfile`.
  (`img-src`/`connect-src` name the R2 origin, because the browser fetches
  attachments directly from it.)

## Local development

Requires Node 24, pnpm, and a local PostgreSQL.

```bash
pnpm install
cp .env.example .env.local       # then fill in the values
```

The runtime connection must be the non-superuser app role. Create it with the
migration (run as the database owner), then point `DATABASE_URL` at it:

```dotenv
DATABASE_URL="postgres://nutmeg_app@localhost:5432/nutmeg_dev"
DATABASE_ADMIN_URL="postgres://<your-superuser>@localhost:5432/nutmeg_dev"
```

```bash
createdb nutmeg_dev
pnpm db:migrate                  # schema, RLS policies and the nutmeg_app role
pnpm dev
```

Sign up in the UI, then optionally seed demo content for that account:

```bash
pnpm db:seed you@example.com
```

### Scripts

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Next dev server |
| `pnpm build` / `pnpm start` | Production build / serve |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` / `pnpm format` | ESLint / Prettier |
| `pnpm test` | Integration suite against `nutmeg_test` |
| `pnpm db:generate` | Create a migration from schema changes |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm db:seed <email>` | Demo workspace for an existing account |
| `pnpm admin:grant <email> [note]` | Make an account a platform admin (owner connection) |
| `pnpm admin:revoke <email>` | Remove platform admin |
| `pnpm admin:list` | List platform admins |

### Tests

`pnpm test` recreates the `nutmeg_test` database, applies all migrations, and
runs the suite **as the restricted app role** so row-level security is
genuinely exercised. It covers:

- fail-closed behaviour with no tenant settings
- cross-tenant reads and writes being rejected
- unfiltered queries staying confined to the active workspace
- task ordering, midpoints and rebalancing
- invite redemption, expiry, revocation, usage caps and the 15-member limit
- storage: image validation (including a non-image disguised as a PNG), the size
  cap, SVG rejection, quota enforcement, concurrent presigns, idempotent
  confirmation, real-vs-declared size, deletion and repeat deletion, reservation
  reclamation, and database/bucket reconciliation
- the read routes: 307 to a presigned URL, 404 for non-members and foreign
  attachments, 409 for a file still pending
- the operator panel: a workspace admin is not a platform admin; the app role
  cannot insert a platform admin; the cross-tenant bypass reaches `workspace`
  and `workspace_member` but returns **zero rows** for `project`, `task`,
  `status` and `attachment`; the audit log rejects `UPDATE`/`DELETE`; the health
  card exposes no credential; and suspension blocks reads, writes and invites
  before being restored by resume

R2 is stubbed with an in-memory fake (`src/test/s3-mock.ts`), so the storage
suite runs with no network and no credentials.

## Attachment storage (S3-compatible)

Attachments are optional. Any S3-compatible service works — Cloudflare R2, AWS
S3, MinIO, Backblaze B2. For a non-R2 provider set `R2_ENDPOINT` (and
`S3_REGION`; `S3_FORCE_PATH_STYLE=true` for MinIO) instead of `R2_ACCOUNT_ID`.
The `R2_*` names are historical. The rest of this section uses Cloudflare R2 as
the example.

Task attachments live in a **single private bucket**, isolated per tenant by
object-key prefix. Image bytes never pass through the application server: uploads
use a presigned `PUT`, and reads use a presigned `GET`. The bucket is never made
public.

### 1. Create the bucket

1. Cloudflare dashboard → **R2** → **Create bucket**.
2. Name it (e.g. `nutmeg`) and leave it **private**. Do not enable public access
   or a custom domain: task attachments are private user data.
3. A single bucket serves every workspace. Do **not** create one bucket per
   workspace — tenants are separated by key prefix, not by bucket.

### 2. Create the API token

1. R2 → **Manage API tokens** → **Create API token**.
2. Permission: **Object Read & Write** — nothing more.
3. **Scope the token to this one bucket.** An account-wide token would let a bug
   in this app touch every bucket in the account.
4. Note the **Access Key ID** and **Secret Access Key**. The secret is shown once
   and **must never reach the browser** — it exists only in the server-side
   environment.

### 3. Environment variables

```dotenv
R2_ACCOUNT_ID="<cloudflare account id>"
R2_ACCESS_KEY_ID="<access key id>"
R2_SECRET_ACCESS_KEY="<secret access key>"   # server-side only, never public
R2_BUCKET="nutmeg"

# Optional. Defaults to https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com
R2_ENDPOINT=""

# Optional, and deliberately NOT used for task attachments (they are private).
# Reserved for genuinely public assets.
R2_PUBLIC_URL=""

# Optional tuning
MAX_UPLOAD_BYTES="5242880"        # 5 MB per image
MAX_FILE_BYTES="26214400"         # 25 MB per document
STORAGE_PRESIGN_GET_TTL="3600"    # 1 hour; max 604800 (7 days)
```

`R2_ENDPOINT` format:
`https://{ACCOUNT_ID}.r2.cloudflarestorage.com`. Leave it blank unless you are
using a non-standard endpoint (a different S3-compatible host).

You can instead enter these in the operator panel (see [Storage settings](#storage-settings)).
When neither is set, uploads are disabled with a clear error and
the app runs normally — so local development needs no credentials. The rest of
the app (tasks, boards, members) is unaffected.

### 4. CORS

Presigned URLs are used from the browser, so the bucket needs a CORS policy
covering **every origin** the app is served from. No wildcard in production.

```json
[
  {
    "AllowedOrigins": [
      "http://localhost:3000",
      "http://localhost:3123",
      "https://tasks.example.com"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

- `PUT` is needed for direct uploads; `GET`/`HEAD` for reads and verification.
- `DELETE` is deliberately absent: deletion happens server-side only, so the
  browser is never handed a presigned `DELETE`.
- Without this, uploads fail in the browser with an opaque CORS error.

### 5. How the quota works

- Every new workspace gets `WORKSPACE_STORAGE_LIMIT_BYTES` (default 10 GiB),
  stored per row in `workspace.storage_limit_bytes`. Changing the variable does
  not alter existing workspaces — update the column for those.
- Internal accounting is in **bytes**, and "GB" in the UI means binary GiB
  (1024³ = 1,073,741,824 bytes).
- `workspace.storage_used_bytes` counts confirmed files; uploads in flight hold a
  temporary `storage_reserved_bytes` reservation.
- **Reservations make the limit concurrency-safe.** The check lives in the
  `WHERE` clause of a single `UPDATE`, so two simultaneous uploads can never both
  consume the same headroom.
- The **client-declared size is never trusted**. It only reserves space; the real
  size is read from R2 (`HEAD`) on confirmation and that is what gets counted.
- Abandoned reservations expire after 15 minutes and are reclaimed by the
  sweep — see below.

### 6. How uploads work

1. The editor intercepts a pasted or dropped image and validates type and size
   locally.
2. `POST` presign (server action) → authorise → validate → **atomically reserve
   quota** → insert a `pending` row → return a presigned `PUT` valid for 5
   minutes, with `Content-Type` and `Content-Length` pinned in the signature.
3. The browser `PUT`s the file **directly to R2**. No bytes touch the server.
4. The client calls confirm with its measured dimensions.
5. The server `HEAD`s the object, verifies the real size, and **range-reads the
   first bytes to check the image's magic number** against the declared type. A
   mismatch deletes the object and fails.
6. One conditional `UPDATE` promotes the row to `ready`; a second moves the
   reservation into `used`. Both are atomic, so a double confirm cannot
   double-count.
7. The description stores the stable path `/api/files/{slug}/{id}` — never a
   presigned URL, and never base64 or binary in the database.
8. On view, that path re-checks membership and **307-redirects** to a fresh
   one-hour presigned `GET`.

Object keys are `workspaces/{workspaceId}/files/{uuid}.{extension}`. The
extension comes from the validated MIME type and the original filename is
metadata only, so no user input reaches the key — that closes off path traversal
and key injection.

### 7. Managing files

Workspace → **Settings → Storage** shows usage against the quota, warns at 80%,
blocks uploads at 100%, and provides:

- the file list (image preview, project, task, size, uploader, date, delete);
- **Find unused files** — unreferenced files and abandoned uploads;
- **Reclaim abandoned** — releases expired reservations;
- **Recalculate** — recomputes counters from the rows;
- **Compare with storage** — lists the workspace prefix in R2 and reports records
  missing from the bucket, and objects with no record.

File listings always come from the database. `ListObjects` is used only by the
explicit "Compare with storage" action, never on a normal screen.

### 8. Troubleshooting

| Symptom | Cause |
| --- | --- |
| "File storage is not configured" | `R2_*` variables missing for this environment |
| Upload fails immediately, no detail | Bucket CORS missing or missing this origin. Check the browser console for a CORS error |
| "The upload did not finish" | The `PUT` never landed — often CORS again, or the 5-minute presign expired |
| "That file does not look like a valid image" | Magic-number check failed; the object is deleted automatically |
| "Your workspace has reached its storage limit" | Quota is genuinely full. Use *Find unused files*, or raise `storage_limit_bytes` for that workspace |
| Images stop loading after a while | An admin deleted the object in the R2 dashboard, or credentials were rotated. Run *Compare with storage* |
| "Storage is temporarily unavailable" | R2 rejected the request — check the token is still valid and still scoped to the bucket |
| Presigned `PUT` returns 403 | Token lacks Object Write, or `Content-Type`/`Content-Length` differ from what was signed |

Server-side failures are logged through `src/server/storage/log.ts` with the
workspace, attachment and object key. Never logged: credentials, or full
presigned URLs.

> **The R2 secret access key must never be exposed to the frontend.** It is read
> only in `src/server/storage/r2.ts`, which is the single module that imports the
> AWS SDK. Only presigned URLs ever reach the browser.

## MCP and API tokens

Workspace admins create tokens under **Settings → Integrations**. The MCP
endpoint is `POST /api/mcp` (Streamable HTTP, stateless) with
`Authorization: Bearer nmg_…`. A token acts as its creator inside one
workspace, may be read-only, can expire and can be revoked; only its SHA-256
hash is stored. Tools: `list_projects`, `get_project_context`, `create_task`,
`create_tasks`, `search_tasks`, `add_comment`, `update_task`. Projects,
statuses, types and people are referred to by name. Writes are recorded in the
workspace audit log with the token's name. See <https://nutmeg.remotely.life/docs/mcp/>.

## Operator panel

A cross-tenant panel at `/admin` for monitoring workspaces, storage and members,
and for suspending a workspace. It is **read-only over tenant data** apart from
suspension — it cannot read files, tasks, projects or comments, cannot act as
another user, and cannot see the R2 credentials.

### Granting the first platform admin

There is deliberately **no HTTP endpoint** that can create a platform admin, so
there is no privilege-escalation path to attack. The database enforces this
independently: migration `0010` revoked `INSERT`, `UPDATE` and `DELETE` on
`platform_admin` from the application role.

```bash
# Docker install:
docker compose run --rm --entrypoint "" migrate \
  pnpm exec tsx scripts/admin.ts grant you@example.com "primary operator"
# Source install:
pnpm admin:grant you@example.com "primary operator"
pnpm admin:list
pnpm admin:revoke you@example.com
```

These run on the owner connection (`DATABASE_ADMIN_URL`), outside the web
process. The account must already exist — sign up in the app first.

A platform admin is **not** a workspace admin: the two are unrelated concepts,
and being a platform admin grants membership of nothing. That is also why the
panel structurally cannot serve a tenant's files — the file routes are
membership-gated, so they return 404 for an operator by construction.

### Four layers to reach `/admin`

1. **Session** — signed in.
2. **Platform admin** — a row in `platform_admin`. Anyone else gets **404, never
   403**, so the panel's existence is not confirmed.
3. **TOTP** — operators must enrol an authenticator app. The panel redirects to
   `/admin/security` until they do.
4. **Elevation** — a fresh password confirmation at `/admin/unlock`, which mints
   a 30-minute signed cookie. A stolen session cookie on its own is not enough.

Plus an **IP allowlist at the edge** for `/admin*`, which answers `404` to
everything else:

```dotenv
ADMIN_ALLOWED_IPS="203.0.113.4 198.51.100.0/24"
```

Loopback (`127.0.0.1`, `::1`) is always allowed, so the break-glass route if you
lock yourself out is an SSH port-forward:

```bash
ssh -L 8080:localhost:3000 you@your-vps   # then open http://localhost:8080/admin
```

Leaving `ADMIN_ALLOWED_IPS` unset therefore restricts the panel to loopback
only. That is deliberate, not silent.

### How cross-tenant access works

The panel needs to read across tenants, which is exactly what the row-level
security in this app exists to prevent. Rather than widening the policies, there
is **one narrow, named bypass**:

- `app_is_platform_admin()` requires **two** independent conditions: the
  transaction flag is set (only `withPlatformAdmin()` does that, after verifying
  the user) **and** the acting user has a real `platform_admin` row.
- The admin clause is added to **two tables only** — `workspace` and
  `workspace_member`. `attachment`, `task`, `project`, `status`, `task_type`,
  `task_link`, `invitation` and `audit_log` have no admin clause at all, so the
  panel cannot reach them even via a careless future query. A test asserts this.
- `workspace_member` gets the clause in `USING` only, not `WITH CHECK`, so an
  operator can list members but never add or change one.

Storage figures come from the counters already maintained on the workspace row
(`storage_used_bytes`, `storage_reserved_bytes`, `storage_limit_bytes`), so the
panel needs no access to `attachment` to report usage.

### Suspending a workspace

Suspension is a **full lockout** for its members:

- every workspace page and server action redirects to `/suspended`, because the
  check lives in `requireMembership` — the single guard they all use;
- both file routes (`/api/files/…` and `…/url`) return 404;
- uploads, confirmation, deletion and file re-organisation are refused by the
  storage service as well, so the lockout does not depend on a caller going
  through the page guard;
- nobody can redeem an invitation into a suspended workspace, and the invite
  landing page says so.

Nothing is deleted, no storage is released, and the owner's account is untouched
— they simply cannot open that workspace. Resuming restores everything exactly
as it was. A reason can be recorded and is shown to the members.

### Backups

**Backups** (`/admin/backups`) lists the database dumps in the shared `backups`
volume, takes one on demand, downloads and deletes them. The app asks by
dropping a marker file; the `backup` service (the only holder of owner
credentials) does the `pg_dump`. Daily dumps are pruned after
`BACKUP_RETENTION_DAYS` (14); manual ones are kept until deleted. Downloads need
the same elevation as the rest of the panel and are audit-logged. Files are
deliberately not part of this: the page shows how to back up the uploads folder
or bucket and the `.env`, and the exact restore commands. Docker installs only;
on a manual install run `pg_dump --no-owner` yourself.

### Storage settings

Files can live on **this server's disk** or in an S3-compatible bucket. Pick
*This server's disk* in **Storage** to keep them in the `uploads` folder next
to `docker-compose.yml` (override with `UPLOADS_DIR`); the page shows the exact
path and free space. The folder is fixed by the deployment, never typed into
the web UI. Browse it over SSH, remove a workspace's files with
`workspaces/<id>`, or delete the whole folder (`sudo rm -rf uploads`, as the app
owns it) and use *Compare with storage* in workspace settings to clear stale
entries. Database backups do not include the folder, so back it up too. Behind
your own proxy, allow bodies of at least 8 MB. Not for multi-server setups: the
disk is not shared between machines.


**Storage** in the panel (`/admin/storage`) configures the S3-compatible bucket
for the whole instance: provider preset, endpoint, bucket, region, keys and
path-style addressing. **Test connection** writes, stats, reads and deletes a
throwaway object and reports which step failed; **Test and save** saves only
after that passes. A saved configuration takes precedence over the `R2_*`
environment variables, and **Remove saved configuration** falls back to them.

The secret key is write-only. It is encrypted (AES-256-GCM, key derived from
`BETTER_AUTH_SECRET`) before it reaches the database and no function returns it
to the browser; leaving the field blank keeps the saved one. The trade-off to
know about: anyone holding both a database dump and `BETTER_AUTH_SECRET` can
decrypt it, and rotating `BETTER_AUTH_SECRET` makes the saved secret unreadable
(the panel says so and asks for it again). If you would rather keep bucket keys
out of the database entirely, leave the panel empty and use the environment.
Saving and removing are recorded in the audit log, without the secret.

### Audit log

Every operator action (unlock, suspend, resume, self-test) is appended to
`platform_audit_log` with actor, target, reason, IP and user agent. It is
**append-only at the database level**: migration `0010` revoked `UPDATE` and
`DELETE` on it from the application role, so history cannot be rewritten.

## Manual deployment (without Docker)

Run Node 24 + PostgreSQL yourself: set the variables from `.env.example` in the
environment, run `pnpm db:migrate:prod`, then `pnpm build && pnpm start` behind
a TLS-terminating reverse proxy. Keep `/admin` restricted at the proxy.

## Project structure

```
src/
├─ app/
│  ├─ (auth)/                 sign-in, sign-up
│  ├─ (app)/w/[slug]/         workspace shell, projects, my-tasks, settings
│  ├─ admin/                  operator panel (gated + setup route groups)
│  ├─ suspended/              shown to members of a suspended workspace
│  ├─ invite/[token]/         invite landing + redeem
│  └─ api/
│     ├─ auth/[...all]/       Better Auth handler
│     └─ files/[slug]/[id]/   307 to a presigned GET; /url returns it as JSON
├─ components/                board, tasks, editor, settings, ui
├─ lib/                       validators, formatting, rank, upload helper
├─ server/
│  ├─ db/                     schema, client, tenant helpers, seed
│  ├─ storage/                limits, errors, validation, logging, R2 service
│  ├─ admin/                  platform-admin guard, elevation, audit, service
│  ├─ services/               projects, tasks, members, invites, storage
│  ├─ actions/                "use server" mutations
│  └─ auth.ts, auth-guard.ts  Better Auth + requireMembership
└─ test/                      factories, image fixtures, in-memory S3 stub

drizzle/                      SQL migrations, including RLS policies
```

`src/server/storage/r2.ts` is the only module that imports the AWS SDK.


## Not built yet

- comment notifications and @mentions (comments refresh by polling)
- live realtime sync (v1 is optimistic UI only)
- subtasks (tasks are flat; relationships are links)
- email delivery of invites (invite links only; SMTP is used for auth emails)
- digests and a task activity feed
- nonce-based CSP and image thumbnails
- a scheduled storage reconciliation job (`Compare with storage` is on demand)

## License

[MIT](LICENSE)
