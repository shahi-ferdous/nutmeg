CREATE TABLE "board" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "board_id" uuid;--> statement-breakpoint
ALTER TABLE "board" ADD CONSTRAINT "board_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board" ADD CONSTRAINT "board_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board" ADD CONSTRAINT "board_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_project_id_idx" ON "board" USING btree ("project_id","sort_order");--> statement-breakpoint
CREATE INDEX "board_workspace_id_idx" ON "board" USING btree ("workspace_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_board_id_board_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."board"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_board_id_idx" ON "task" USING btree ("board_id");--> statement-breakpoint
-- Every existing project gets one board, "General", holding all its tasks.
-- `task` and `project` force row-level security even for their owner, so lift that for the
-- backfill (a non-superuser migration role would otherwise update nothing).
ALTER TABLE "task" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "board" ("workspace_id", "project_id", "name", "sort_order", "created_by")
SELECT p."workspace_id", p."id", 'General', 0, p."created_by" FROM "project" p;--> statement-breakpoint
UPDATE "task" t SET "board_id" = b."id" FROM "board" b WHERE b."project_id" = t."project_id" AND t."board_id" IS NULL;--> statement-breakpoint
ALTER TABLE "task" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task" ALTER COLUMN "board_id" SET NOT NULL;--> statement-breakpoint
-- Same tenant isolation as the other project tables (see 0001).
ALTER TABLE "board" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "board_tenant_access" ON "board"
  USING (workspace_id = app_current_workspace_id())
  WITH CHECK (workspace_id = app_current_workspace_id());
