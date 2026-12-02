CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"status" text NOT NULL,
	"called_at" timestamp with time zone NOT NULL,
	CONSTRAINT "calls_status_valid" CHECK ("calls"."status" IN ('started', 'failed'))
);
