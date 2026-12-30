ALTER TABLE "user" ADD COLUMN "avatar_color" smallint;--> statement-breakpoint
-- Give existing accounts distinct colours in sign-up order (16 = palette size
-- in src/lib/avatar-colors.ts).
UPDATE "user" u SET "avatar_color" = (r.n - 1) % 16
FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM "user") r
WHERE u.id = r.id AND u."avatar_color" IS NULL;
