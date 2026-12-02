// The map fills the window behind the floating top bar and side panel. Its visible area is
// what they leave uncovered, published by SensorMap as `--map-inset-*` CSS variables.

export type MapInset = { top: number; right: number; bottom: number; left: number };

export const NO_INSET: MapInset = { top: 0, right: 0, bottom: 0, left: 0 };

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

// Positions an absolute overlay box over the visible area, so centred and cornered
// overlays inside it never sit under the panels.
export const MAP_VISIBLE_AREA =
  'top-[var(--map-inset-top,0px)] right-[var(--map-inset-right,0px)] bottom-[var(--map-inset-bottom,0px)] left-[var(--map-inset-left,0px)]';

// How far the visible rectangle sits inside the map's on each side.
export function visibleInset(map: DOMRect, visible: DOMRect): MapInset {
  return {
    top: Math.max(0, visible.top - map.top),
    right: Math.max(0, map.right - visible.right),
    bottom: Math.max(0, map.bottom - visible.bottom),
    left: Math.max(0, visible.left - map.left),
  };
}

export function sameInset(a: MapInset, b: MapInset) {
  return SIDES.every((side) => a[side] === b[side]);
}

export function publishInset(element: HTMLElement, inset: MapInset) {
  for (const side of SIDES) element.style.setProperty(`--map-inset-${side}`, `${inset[side]}px`);
}
