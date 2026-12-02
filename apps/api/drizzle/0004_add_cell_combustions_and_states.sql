CREATE TABLE "cell_combustions" (
	"simulation_id" uuid NOT NULL,
	"cell_id" text NOT NULL,
	"ignited_at" timestamp with time zone NOT NULL,
	"burn_duration_ms" bigint NOT NULL,
	CONSTRAINT "cell_combustions_simulation_id_cell_id_pk" PRIMARY KEY("simulation_id","cell_id"),
	CONSTRAINT "cell_combustions_duration_positive" CHECK ("cell_combustions"."burn_duration_ms" > 0),
	CONSTRAINT "cell_combustions_duration_safe_integer" CHECK ("cell_combustions"."burn_duration_ms" <= 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "cell_combustions" ADD CONSTRAINT "cell_combustions_cell_id_simulation_cells_id_fk" FOREIGN KEY ("cell_id") REFERENCES "public"."simulation_cells"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE VIEW "public"."fire_cell_states" AS (
  SELECT "cell_combustions"."simulation_id" AS simulation_id,
    "cell_combustions"."cell_id" AS cell_id,
    ST_AsGeoJSON(ST_ForcePolygonCCW(ST_Transform("simulation_cells"."geometry", 4326)), 9, 0)::jsonb AS geometry,
    CASE
      WHEN EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - "cell_combustions"."ignited_at")) * 1000
        < "cell_combustions"."burn_duration_ms" THEN 'burning'
      ELSE 'burned'
    END AS state,
    CURRENT_TIMESTAMP AS as_of
  FROM "cell_combustions"
  JOIN "simulation_cells" ON "simulation_cells"."id" = "cell_combustions"."cell_id"
  WHERE "cell_combustions"."ignited_at" <= CURRENT_TIMESTAMP
);