# Changelog

## Unreleased

- **Boards live in the sidebar.** The row of board tabs above the board is gone, so the task area is just the board. Each project in the sidebar lists its boards, then *All boards* (when there are several) and *New board*. The ⋯ next to a board renames or deletes it. The page header shows the open board, e.g. *Android App / Login module*. On phones, tapping a link in the sidebar now closes it.
- **Delete a board with its tasks.** Deleting a board asks what happens to its tasks: move them to another board of the project, or delete them too. A project's last board can't be deleted (rename it instead).
- **Select tasks to move or delete them in bulk.** *Select* (on the board and in the list) lets you tick tasks, or *Select all*; a bar at the bottom then moves them to another board or deletes them, after a confirmation. Esc or ✕ leaves selection.

## 1.4.0

- **Filter the board and list by type and assignee.** Pick one or more types (Bug, Feature, Task, Chore, or *No type*) and one or more people (or *Unassigned*); the board shows only matching tasks with an "N of M" count. Filters are kept in the address, so a reload or a shared link shows the same view. Dragging still works while filtered.
- **Coloured avatars**: initials now sit on one of 16 colours instead of the same grey for everyone. New accounts get the colour fewest people have, so a team gets distinct colours; existing accounts are given distinct colours by the update. A person's colour is the same everywhere and doesn't change if they're renamed.
- **See who created a task**: the task panel shows *Created by* with the person and the date, and the list view has a *Created by* column. Everyone in the workspace can see it.
- **Several boards per project.** Split a project into boards, for example one per module of an Android app (Login, Payments, Settings…). Boards share the project's columns and sit as tabs above the board, with a live task count and an *All boards* view. Any member can add a board (creating projects stays admin-only); a board can be renamed or deleted by an admin or by the person who created it. Deleting one moves its tasks to another board, never deletes them. *New task* adds to the board you're looking at, and the task panel can move a task to another board. Existing projects get a *General* board holding all their tasks. AI tools using MCP can name a board too.
- **Boards in the sidebar**: a project with more than one board lists them under its name in the sidebar, with the open board highlighted. The arrow next to a project folds its boards away, and that choice is remembered.
- **Express entry asks where the tasks go first.** Step 1 picks the project and board (and shows the column the tasks land in); only then does the entry screen open, with the destination shown at the top and a *Change* button. Import tasks gets a *Board* picker too. Before, both always used the project's first board.
- **New tasks go to the top** of their column instead of the bottom, and so does a task moved to another status from the panel or the list.
- **Sort by date added**: *Manual order* (drag and drop), *Newest first* or *Oldest first*, on the board and in the list. Dragging a card while sorted by date puts it at the top of its column.
- **Attach documents to a task**: *Attach file* in the task panel (or drop files on it) takes PDF, Word, Excel, PowerPoint, OpenDocument, RTF, CSV, text, Markdown and ZIP files, up to 25 MB each (`MAX_FILE_BYTES`). Click a file to download it; the uploader or an admin can remove it. Documents are always downloaded, never opened as a web page, and their contents are checked against their type.
- **Wider task panel**: it fills the screen on phones and grows with the window on larger screens (up to about 1000 px).
- Fixed a mismatch in the board's screen-reader labels between the server and the browser.

## 1.3.2

- **New task dialog**: a long description now scrolls inside the dialog, with the title and the *Create task* button always in view, on phones too. A click outside no longer closes it. Esc or the X asks before discarding what you've typed, and *Create task* waits for pasted images to finish uploading.
- **All dialogs** stay within the screen and scroll when their content is long, and none close on a stray click outside.
- **Pasted images appeared twice** in Express entry; fixed. Pastes that carry one screenshot in several formats now insert it once everywhere.
- **Task panel**: a title or description edit is saved even when the panel is closed straight away (Esc, click outside), Enter saves the title, and leaving the page while a save is pending warns first.
- **Comment drafts** are kept per task, so closing the panel or reloading doesn't lose a half-written comment.
- **Confirmation before anything destructive**: removing a member, revoking an invite link or API token, deleting a task type, status, comment, stored file or backup.
- **Board on phones**: swiping scrolls the board; press and hold a card to drag it.

## 1.3.1

- **Fixed: people who used an invite link ended up in a workspace of their own.** Opening an invite while signed out now takes you to *Create account* (or *Sign in*) and then straight back to the invitation, where you join the workspace. Nothing is created for you first.
- **Only admins can create workspaces.** Someone invited as a *Member* joins that workspace and doesn't get the create-workspace option (the page and the action both refuse). Someone invited as an *Admin* can create their own afterwards. A brand-new sign-up with no invitation can still create their first workspace.
- **Add someone with a password** (Settings → Members): enter a name and email and Nutmeg creates the account with a generated password for you to share. It's shown once, with a copy button. An email that already has an account is refused, and the password of an existing account is never touched. They can change it under Profile.
- Sign-in and sign-up now only follow `next` links that stay inside the app.

## 1.3.0

- **Profile page**: everyone can now change their display name and their password (user menu, bottom of the sidebar, *Profile*). Changing the password asks for the current one and can sign out your other devices. People who sign in with Google or GitHub only see their name, since they have no Nutmeg password. Email stays fixed.

## 1.2.0

- **Team report for workspace admins** (sidebar, *Team report*): for each member, how many tasks are assigned to them and still open, how many are overdue, and how many they completed today, over the last 7, 14 or 30 days, and all time, with a per-day grid. Completion is now recorded when a task moves into a Done status and credited to whoever was assigned at that moment. Tasks finished before this version use their last update as the date.

## 1.1.1

- **Security update**: Next.js, better-auth, nodemailer and zod are updated to versions with security fixes, including fixes affecting Google and GitHub sign-in. Everyone on 1.1.0 or earlier should update.
- The security page on the website now lists every library, container image and external service Nutmeg uses.

## 1.1.0


- **Database backups in the operator panel** (`/admin/backups`): take a backup on demand, see and download the daily ones, delete old ones, and read what else to back up (files, `.env`) and how to restore. The backup service does the dumping, so the web app never holds database-owner credentials. Backups now keep the app role's grants and row-level security, so a restore is complete. Files are not included.
- **Store files on the server's own disk**: choose *This server's disk* in the operator panel's Storage page, no bucket needed. The page shows the folder and free space. Docker installs keep files in `./uploads` next to `docker-compose.yml`.
- **Express entry** (renamed from Quick capture; the old address redirects): add a task with the round + button or ⌘/Ctrl+Enter, with the shortcut shown beside it. Screenshots can be pasted anywhere on the page. The final button reads "Create all N tasks".

## 1.0.0

The first stable release. Nutmeg now covers the full loop for a small team: plan, capture, discuss and connect to your other tools.

**New**

- **Task comments** with pasted screenshots, edit and delete, shown under each task.
- **Description when creating a task**: an optional, collapsed "Add description" section with image paste.
- **Quick capture** (`/w/<workspace>/capture`): paste screenshots, links and notes, pick a project and default assignee, and turn each message into a task. Understands `Bug:` prefixes, `@name` and `due fri`.
- **Spreadsheet import** (`/w/<workspace>/import`): create tasks from an `.xlsx` or `.csv` file, with column matching, a review step and a download of rows that failed. Files are read in the browser.
- **Storage settings in the operator panel** (`/admin/storage`): set up an S3-compatible bucket without editing `.env`, with a connection test. The secret is encrypted in the database and never shown again. If nothing is saved there, the `R2_*` variables are used as before.
- **MCP server** (`/api/mcp`) and workspace API tokens (Settings → Integrations) so Claude, Cursor and other tools can create, search, comment on and update tasks. Tokens act as their creator in one workspace, can be read-only, expire and can be revoked.
- Search (⌘K) now finds tasks and opens them directly (`?task=<id>` deep links).
- Website: system requirements section, an MCP guide, and a refreshed maker's note.

**Fixed**

- ⌘K search crashed with "Something went wrong".
- Saving a description or comment containing an image failed.
- The Content-Security-Policy is now set per request, so a bucket endpoint configured at runtime (MinIO, S3, or saved in the operator panel) is allowed. Previously it was fixed at image build time, which blocked uploads for self-hosters on the prebuilt image.

**Upgrading:** run `./scripts/update.sh`. Five new database migrations apply automatically. Changing `BETTER_AUTH_SECRET` makes a storage secret saved in the operator panel unreadable; enter it again there.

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
