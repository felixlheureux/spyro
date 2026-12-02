CREATE TABLE "simulation_cells" (
	"id" text PRIMARY KEY NOT NULL,
	"grid_id" text NOT NULL,
	"column" integer NOT NULL,
	"row" integer NOT NULL,
	"geometry" geometry(Polygon,32618) NOT NULL,
	"is_water" boolean NOT NULL,
	CONSTRAINT "simulation_cells_grid_position_unique" UNIQUE("grid_id","column","row"),
	CONSTRAINT "simulation_cells_column_nonnegative" CHECK ("simulation_cells"."column" >= 0),
	CONSTRAINT "simulation_cells_row_nonnegative" CHECK ("simulation_cells"."row" >= 0),
	CONSTRAINT "simulation_cells_geometry_valid" CHECK (ST_IsValid("simulation_cells"."geometry") AND NOT ST_IsEmpty("simulation_cells"."geometry"))
);
