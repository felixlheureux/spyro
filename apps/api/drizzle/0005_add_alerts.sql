CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sensor_id" uuid NOT NULL,
	"type" text NOT NULL,
	"severity" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"measured_value" double precision NOT NULL,
	"reference_value" double precision,
	"first_detected_at" timestamp with time zone NOT NULL,
	"last_detected_at" timestamp with time zone NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "alerts_type_valid" CHECK ("alerts"."type" IN ('temperature_rise', 'humidity_drop', 'smoke_high')),
	CONSTRAINT "alerts_severity_valid" CHECK ("alerts"."severity" IN ('info', 'warning', 'critical')),
	CONSTRAINT "alerts_status_valid" CHECK ("alerts"."status" IN ('active', 'acknowledged', 'resolved'))
);
--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_sensor_id_sensors_id_fk" FOREIGN KEY ("sensor_id") REFERENCES "public"."sensors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alerts_sensor_type_unresolved_unique" ON "alerts" USING btree ("sensor_id","type") WHERE "alerts"."status" <> 'resolved';