import { z } from 'zod';

export const FireWeatherSourceSchema = z.enum(['historical', 'custom']);
export type FireWeatherSource = z.infer<typeof FireWeatherSourceSchema>;

const HistoricalWeatherChoiceSchema = z.object({
  source: z.literal('historical'),
});

export const FireWeatherSelectionSchema = z.object({
  temperature: z.discriminatedUnion('source', [
    HistoricalWeatherChoiceSchema,
    z.object({
      source: z.literal('custom'),
      valueC: z.number().min(-50).max(60),
    }),
  ]),
  humidity: z.discriminatedUnion('source', [
    HistoricalWeatherChoiceSchema,
    z.object({
      source: z.literal('custom'),
      valuePercent: z.number().min(0).max(100),
    }),
  ]),
  wind: z.discriminatedUnion('source', [
    HistoricalWeatherChoiceSchema,
    z.object({
      source: z.literal('custom'),
      speedKmh: z.number().min(0).max(200),
      directionDegrees: z.number().min(0).lt(360),
    }),
  ]),
});
export type FireWeatherSelection = z.infer<typeof FireWeatherSelectionSchema>;

export const FireWeatherSnapshotSchema = z
  .object({
    observedAt: z.iso.datetime(),
    temperature: z.number(),
    humidity: z.number().min(0).max(100),
    windSpeed: z.number().min(0),
    windDirection: z.number().min(0).lt(360),
    sources: z.object({
      temperature: FireWeatherSourceSchema,
      humidity: FireWeatherSourceSchema,
      wind: FireWeatherSourceSchema,
    }),
  })
  .superRefine((snapshot, context) => {
    if (
      snapshot.sources.temperature === 'custom' &&
      (snapshot.temperature < -50 || snapshot.temperature > 60)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['temperature'],
        message: 'Custom temperature must be between -50 and 60 °C.',
      });
    }
    if (snapshot.sources.wind === 'custom' && snapshot.windSpeed > 200) {
      context.addIssue({
        code: 'custom',
        path: ['windSpeed'],
        message: 'Custom wind speed must not exceed 200 km/h.',
      });
    }
  });
export type FireWeatherSnapshot = z.infer<typeof FireWeatherSnapshotSchema>;
