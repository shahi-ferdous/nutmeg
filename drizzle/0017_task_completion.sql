ALTER TABLE "task" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "completed_by" text;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_completed_by_user_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_completed_idx" ON "task" USING btree ("workspace_id","completed_at");--> statement-breakpoint
-- Stamp completion when a task enters a "done" status; clear it when it leaves.
CREATE OR REPLACE FUNCTION task_track_completion() RETURNS trigger AS $$
DECLARE
  new_cat status_category;
  old_cat status_category;
BEGIN
  SELECT category INTO new_cat FROM status WHERE id = NEW.status_id;
  IF TG_OP = 'INSERT' THEN
    IF new_cat = 'done' THEN
      NEW.completed_at := now();
      NEW.completed_by := NEW.assignee_id;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status_id IS DISTINCT FROM OLD.status_id THEN
    SELECT category INTO old_cat FROM status WHERE id = OLD.status_id;
    IF new_cat = 'done' AND old_cat IS DISTINCT FROM 'done' THEN
      NEW.completed_at := now();
      NEW.completed_by := NEW.assignee_id;
    ELSIF new_cat IS DISTINCT FROM 'done' THEN
      NEW.completed_at := NULL;
      NEW.completed_by := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER task_track_completion_trg BEFORE INSERT OR UPDATE ON task
  FOR EACH ROW EXECUTE FUNCTION task_track_completion();
--> statement-breakpoint
-- Existing finished tasks: best available estimate is their last update.
UPDATE task SET completed_at = updated_at, completed_by = assignee_id
  WHERE completed_at IS NULL
    AND status_id IN (SELECT id FROM status WHERE category = 'done');
