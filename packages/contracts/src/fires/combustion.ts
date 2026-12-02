import { z } from 'zod';
import { FireCellIdSchema } from './cell.js';

export const FireSimulationIdSchema = z.uuid();

export const FireCombustionSchema = z.object({
  simulationId: FireSimulationIdSchema,
  cellId: FireCellIdSchema,
  ignitedAt: z.iso.datetime(),
  burnDurationMs: z.number().int().positive(),
});
export type FireCombustion = z.infer<typeof FireCombustionSchema>;

const MAX_FIRE_COMBUSTION_BATCH_SIZE = 500;

export const FireCombustionBatchRequestSchema = z
  .object({
    items: z.array(FireCombustionSchema).min(1).max(MAX_FIRE_COMBUSTION_BATCH_SIZE),
  })
  .superRefine(({ items }, context) => {
    const simulationId = items[0]?.simulationId;
    const cellIds = new Set<string>();

    items.forEach((item, index) => {
      if (item.simulationId !== simulationId) {
        context.addIssue({
          code: 'custom',
          path: ['items', index, 'simulationId'],
          message: 'All combustions in a batch must belong to the same simulation.',
        });
      }

      if (cellIds.has(item.cellId)) {
        context.addIssue({
          code: 'custom',
          path: ['items', index, 'cellId'],
          message: 'A cell must appear only once in a combustion batch.',
        });
      }

      cellIds.add(item.cellId);
    });
  });
export type FireCombustionBatchRequest = z.infer<typeof FireCombustionBatchRequestSchema>;

export const FireCombustionBatchResponseSchema = z.object({
  simulationId: FireSimulationIdSchema,
  processedCount: z.number().int().nonnegative().max(MAX_FIRE_COMBUSTION_BATCH_SIZE),
  ingestedAt: z.iso.datetime(),
});
export type FireCombustionBatchResponse = z.infer<typeof FireCombustionBatchResponseSchema>;
