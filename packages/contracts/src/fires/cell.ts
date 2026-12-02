import { z } from 'zod';

export const FireCellIdSchema = z.string().trim().min(1);

const GeoPositionSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

const GeoLinearRingSchema = z
  .array(GeoPositionSchema)
  .min(4)
  .refine(
    (positions) => {
      const first = positions[0];
      const last = positions[positions.length - 1];

      return (
        first !== undefined && last !== undefined && first[0] === last[0] && first[1] === last[1]
      );
    },
    { message: 'A polygon ring must end at its starting position.' },
  );

// Structural validation only; PostGIS validates topology and cell dimensions.
export const GeoPolygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z.array(GeoLinearRingSchema).min(1),
});
export type GeoPolygon = z.infer<typeof GeoPolygonSchema>;

export const FireCellSchema = z.object({
  cellId: FireCellIdSchema,
  column: z.number().int().nonnegative(),
  row: z.number().int().nonnegative(),
  geometry: GeoPolygonSchema,
  isWater: z.boolean(),
});
export type FireCell = z.infer<typeof FireCellSchema>;

export const FireGridResponseSchema = z
  .object({
    cells: z.array(FireCellSchema),
  })
  .superRefine(({ cells }, context) => {
    const cellIds = new Set<string>();
    const positions = new Set<string>();

    cells.forEach((cell, index) => {
      if (cellIds.has(cell.cellId)) {
        context.addIssue({
          code: 'custom',
          path: ['cells', index, 'cellId'],
          message: 'A cell must appear only once in a fire grid response.',
        });
      }

      const position = `${cell.column}:${cell.row}`;
      if (positions.has(position)) {
        context.addIssue({
          code: 'custom',
          path: ['cells', index, 'column'],
          message: 'Grid cells must have distinct column and row pairs.',
        });
      }

      cellIds.add(cell.cellId);
      positions.add(position);
    });
  });
export type FireGridResponse = z.infer<typeof FireGridResponseSchema>;
