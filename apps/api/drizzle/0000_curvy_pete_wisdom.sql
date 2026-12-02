CREATE EXTENSION IF NOT EXISTS postgis;
--> statement-breakpoint
CREATE TABLE "sensors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"location" geometry(point) NOT NULL,
	"status" varchar(32) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sensors_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "telemetry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sensor_id" uuid NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"temperature" double precision NOT NULL,
	"humidity" double precision NOT NULL,
	"wind_speed" double precision NOT NULL,
	"wind_direction" double precision NOT NULL,
	"smoke" double precision NOT NULL,
	"battery" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telemetry" ADD CONSTRAINT "telemetry_sensor_id_sensors_id_fk" FOREIGN KEY ("sensor_id") REFERENCES "public"."sensors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sensors_location_idx" ON "sensors" USING gist ("location");--> statement-breakpoint
CREATE INDEX "telemetry_sensor_observed_idx" ON "telemetry" USING btree ("sensor_id","observed_at");--> statement-breakpoint
CREATE INDEX "telemetry_observed_at_idx" ON "telemetry" USING btree ("observed_at");
