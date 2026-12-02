import { describe, expect, it } from 'vitest';
import {
  FireWeatherSelectionSchema,
  FireWeatherSnapshotSchema,
  type FireWeatherSelection,
  type FireWeatherSnapshot,
} from '@spyro/contracts';

const historicalSelection: FireWeatherSelection = {
  temperature: { source: 'historical' },
  humidity: { source: 'historical' },
  wind: { source: 'historical' },
};

const validSnapshot: FireWeatherSnapshot = {
  observedAt: '2026-11-25T18:00:00.000Z',
  temperature: 18.5,
  humidity: 45,
  windSpeed: 12,
  windDirection: 270,
  sources: {
    temperature: 'historical',
    humidity: 'custom',
    wind: 'custom',
  },
};

describe('Fire weather selection contract', () => {
  it('accepts independent historical and custom choices', () => {
    const selection: FireWeatherSelection = {
      temperature: { source: 'custom', valueC: -50 },
      humidity: { source: 'historical' },
      wind: { source: 'custom', speedKmh: 200, directionDegrees: 0 },
    };

    expect(FireWeatherSelectionSchema.parse(selection)).toEqual(selection);
    expect(FireWeatherSelectionSchema.parse(historicalSelection)).toEqual(historicalSelection);
  });

  it.each([
    {
      name: 'maximum temperature',
      selection: {
        ...historicalSelection,
        temperature: { source: 'custom', valueC: 60 },
      },
    },
    {
      name: 'minimum humidity',
      selection: {
        ...historicalSelection,
        humidity: { source: 'custom', valuePercent: 0 },
      },
    },
    {
      name: 'maximum humidity',
      selection: {
        ...historicalSelection,
        humidity: { source: 'custom', valuePercent: 100 },
      },
    },
    {
      name: 'minimum wind speed and direction just below 360 degrees',
      selection: {
        ...historicalSelection,
        wind: { source: 'custom', speedKmh: 0, directionDegrees: 359.999 },
      },
    },
  ])('accepts the $name custom boundary', ({ selection }) => {
    expect(FireWeatherSelectionSchema.safeParse(selection).success).toBe(true);
  });

  it.each([
    {
      field: 'temperature',
      choice: { source: 'custom', valueC: -50.1 },
    },
    {
      field: 'temperature',
      choice: { source: 'custom', valueC: 60.1 },
    },
    {
      field: 'humidity',
      choice: { source: 'custom', valuePercent: -0.1 },
    },
    {
      field: 'humidity',
      choice: { source: 'custom', valuePercent: 100.1 },
    },
    {
      field: 'wind',
      choice: { source: 'custom', speedKmh: -0.1, directionDegrees: 0 },
    },
    {
      field: 'wind',
      choice: { source: 'custom', speedKmh: 200.1, directionDegrees: 0 },
    },
    {
      field: 'wind',
      choice: { source: 'custom', speedKmh: 10, directionDegrees: -0.1 },
    },
    {
      field: 'wind',
      choice: { source: 'custom', speedKmh: 10, directionDegrees: 360 },
    },
  ])('rejects custom $field values outside their allowed range', ({ field, choice }) => {
    const parsed = FireWeatherSelectionSchema.safeParse({
      ...historicalSelection,
      [field]: choice,
    });

    expect(parsed.success).toBe(false);
  });

  it('requires both custom wind speed and direction', () => {
    const parsed = FireWeatherSelectionSchema.safeParse({
      ...historicalSelection,
      wind: { source: 'custom', speedKmh: 10 },
    });

    expect(parsed.success).toBe(false);
  });
});

describe('Fire weather snapshot contract', () => {
  it('accepts resolved values and their source metadata', () => {
    expect(FireWeatherSnapshotSchema.parse(validSnapshot)).toEqual(validSnapshot);
  });

  it.each([
    { temperature: -50, sources: { ...validSnapshot.sources, temperature: 'custom' } },
    { temperature: 60, sources: { ...validSnapshot.sources, temperature: 'custom' } },
    { windSpeed: 200, sources: { ...validSnapshot.sources, wind: 'custom' } },
  ])('accepts custom values at their maximum supported boundaries: %j', (override) => {
    expect(FireWeatherSnapshotSchema.safeParse({ ...validSnapshot, ...override }).success).toBe(
      true,
    );
  });

  it.each([
    { temperature: -50.1, sources: { ...validSnapshot.sources, temperature: 'custom' } },
    { temperature: 60.1, sources: { ...validSnapshot.sources, temperature: 'custom' } },
    { windSpeed: 200.1, sources: { ...validSnapshot.sources, wind: 'custom' } },
  ])('rejects custom snapshot values outside their source ranges: %j', (override) => {
    expect(FireWeatherSnapshotSchema.safeParse({ ...validSnapshot, ...override }).success).toBe(
      false,
    );
  });

  it.each([
    { temperature: null },
    { humidity: 100.1 },
    { windSpeed: -1 },
    { windDirection: 360 },
    { observedAt: 'not-a-date' },
    { sources: { temperature: 'live', humidity: 'custom', wind: 'historical' } },
  ])('rejects invalid resolved snapshot values: %j', (override) => {
    const parsed = FireWeatherSnapshotSchema.safeParse({ ...validSnapshot, ...override });

    expect(parsed.success).toBe(false);
  });
});
