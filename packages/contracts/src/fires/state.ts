import { z } from 'zod';
import { FireCellSchema } from './cell.js';
import { FireSimulationIdSchema } from './combustion.js';

export const FireCellStateSchema = z.enum(['burning', 'burned']);
export type FireCellState = z.infer<typeof FireCellStateSchema>;

export const FireStateCellSchema = FireCellSchema.pick({
  cellId: true,
  geometry: true,
}).extend({
  state: FireCellStateSchema,
});
export type FireStateCell = z.infer<typeof FireStateCellSchema>;

export const FireStateResponseSchema = z
  .object({
    simulationId: FireSimulationIdSchema,
    asOf: z.iso.datetime(),
    cells: z.array(FireStateCellSchema),
  })
  .superRefine(({ cells }, context) => {
    const cellIds = new Set<string>();

    cells.forEach((cell, index) => {
      if (cellIds.has(cell.cellId)) {
        context.addIssue({
          code: 'custom',
          path: ['cells', index, 'cellId'],
          message: 'A cell must appear only once in a fire state response.',
        });
      }

      cellIds.add(cell.cellId);
    });
  });
export type FireStateResponse = z.infer<typeof FireStateResponseSchema>;
