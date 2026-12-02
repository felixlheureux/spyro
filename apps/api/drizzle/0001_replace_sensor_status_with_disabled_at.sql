ALTER TABLE "sensors" ADD COLUMN "disabled_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "sensors"
SET "disabled_at" = now()
WHERE "status" <> 'active';
--> statement-breakpoint
ALTER TABLE "sensors" DROP COLUMN "status";