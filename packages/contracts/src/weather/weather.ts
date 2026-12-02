import { z } from 'zod';

// null = mesure indisponible dans la source historique pour l'instant.
export const CurrentRegionalWeatherSchema = z.object({
  observedAt: z.iso.datetime(),
  temperature: z.number().nullable(),
  humidity: z.number().min(0).max(100).nullable(),
  windSpeed: z.number().min(0).nullable(),
  windDirection: z.number().min(0).lt(360).nullable(),
});
export type CurrentRegionalWeather = z.infer<typeof CurrentRegionalWeatherSchema>;
