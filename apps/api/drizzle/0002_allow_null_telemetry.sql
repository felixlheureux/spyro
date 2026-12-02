ALTER TABLE "telemetry" ALTER COLUMN "temperature" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "telemetry" ALTER COLUMN "humidity" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "telemetry" ALTER COLUMN "wind_speed" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "telemetry" ALTER COLUMN "wind_direction" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "telemetry" ALTER COLUMN "smoke" DROP NOT NULL;