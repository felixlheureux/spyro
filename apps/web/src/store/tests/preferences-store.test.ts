import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  PANEL_WIDTH,
  PREFERENCES_STORAGE_KEY,
  parsePreferences,
  usePreferencesStore,
} from '../preferences-store';

function storeRaw(value: string) {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, value);
}

describe('preferences store', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
  });

  it('defaults to the dark theme', () => {
    expect(usePreferencesStore.getState().theme).toBe('dark');
  });

  it('saves a changed theme to localStorage', () => {
    usePreferencesStore.getState().setTheme('light');

    const saved = JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null');
    expect(saved).toMatchObject({ state: { theme: 'light' }, version: 1 });
  });

  it('restores a saved theme', async () => {
    storeRaw(JSON.stringify({ state: { theme: 'light' }, version: 1 }));

    await usePreferencesStore.persist.rehydrate();

    expect(usePreferencesStore.getState().theme).toBe('light');
  });

  it('falls back to the default for an invalid saved value', async () => {
    storeRaw(JSON.stringify({ state: { theme: 'blue' }, version: 1 }));

    await usePreferencesStore.persist.rehydrate();

    expect(usePreferencesStore.getState().theme).toBe('dark');
  });

  it('keeps working when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    usePreferencesStore.getState().setTheme('light');

    expect(usePreferencesStore.getState().theme).toBe('light');
  });

  it('resets to the defaults', () => {
    usePreferencesStore.getState().setTheme('light');

    usePreferencesStore.getState().resetPreferences();

    expect(usePreferencesStore.getState().theme).toBe('dark');
  });

  it.each([undefined, null, 'light', 42, {}, { theme: null }])(
    'parses %j to the defaults',
    (stored) => {
      expect(parsePreferences(stored)).toEqual(DEFAULT_PREFERENCES);
    },
  );
});

describe('panel width preference', () => {
  beforeEach(() => {
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
  });

  it('clamps the width to the allowed range', () => {
    usePreferencesStore.getState().setPanelWidth(10);
    expect(usePreferencesStore.getState().panelWidth).toBe(PANEL_WIDTH.min);

    usePreferencesStore.getState().setPanelWidth(5000);
    expect(usePreferencesStore.getState().panelWidth).toBe(PANEL_WIDTH.max);
  });

  it.each([
    [420, 420],
    [9999, PANEL_WIDTH.max],
    ['wide', PANEL_WIDTH.default],
    [null, PANEL_WIDTH.default],
  ])('restores a saved width of %j as %j', (saved, expected) => {
    expect(parsePreferences({ theme: 'dark', panelWidth: saved }).panelWidth).toBe(expected);
  });
});

describe('dialer position preference', () => {
  it('restores a saved position and ignores an invalid one', () => {
    expect(parsePreferences({ dialerPosition: { x: 120, y: 64 } }).dialerPosition).toEqual({
      x: 120,
      y: 64,
    });
    expect(parsePreferences({ dialerPosition: { x: 'left' } }).dialerPosition).toBeNull();
  });
});
