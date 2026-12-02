import { describe, expect, it } from 'vitest';
import { NO_INSET, publishInset, sameInset, visibleInset } from '../visible-area';

describe('visibleInset', () => {
  it('measures what the floating panels cover on each side', () => {
    // 1000×800 map; top bar and side panel leave x 368–992, y 56–792.
    const inset = visibleInset(new DOMRect(0, 0, 1000, 800), new DOMRect(368, 56, 624, 736));

    expect(inset).toEqual({ top: 56, right: 8, bottom: 8, left: 368 });
  });

  it('never reports a negative inset when the visible area overflows the map', () => {
    expect(visibleInset(new DOMRect(10, 10, 100, 100), new DOMRect(0, 0, 200, 200))).toEqual(
      NO_INSET,
    );
  });
});

describe('sameInset', () => {
  it('compares every side', () => {
    expect(sameInset(NO_INSET, { top: 0, right: 0, bottom: 0, left: 0 })).toBe(true);
    expect(sameInset(NO_INSET, { top: 0, right: 0, bottom: 0, left: 1 })).toBe(false);
  });
});

describe('publishInset', () => {
  it('exposes each side as a CSS variable', () => {
    const element = document.createElement('div');
    publishInset(element, { top: 56, right: 8, bottom: 8, left: 368 });

    expect(element.style.getPropertyValue('--map-inset-top')).toBe('56px');
    expect(element.style.getPropertyValue('--map-inset-left')).toBe('368px');
  });
});
