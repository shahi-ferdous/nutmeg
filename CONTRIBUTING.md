# Contributing

Thanks for helping! Nutmeg needs Node 24, pnpm and a local PostgreSQL.

```bash
pnpm install
cp .env.example .env.local   # set DATABASE_URL, DATABASE_ADMIN_URL, BETTER_AUTH_SECRET
pnpm db:migrate
pnpm dev
```

Before opening a pull request run `pnpm typecheck`, `pnpm lint` and `pnpm test`
(the tests need Postgres and create a `nutmeg_test` database). Keep changes
focused, and add a test when you touch tenancy, invites or storage. A change to
`src/server/db/schema.ts` needs a migration from `pnpm db:generate`.

By contributing you agree your work is released under the MIT license.
