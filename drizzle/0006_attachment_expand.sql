CREATE TYPE "public"."attachment_status" AS ENUM('pending', 'ready', 'orphaned', 'failed');--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "extension" text NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "etag" text;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "status" "attachment_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "reservation_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "storage_reserved_bytes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_workspace_status_idx" ON "attachment" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "attachment_project_id_idx" ON "attachment" USING btree ("project_id");