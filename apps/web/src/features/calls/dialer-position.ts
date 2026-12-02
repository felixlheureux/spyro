import type { Position } from '@/store/preferences-store';

interface Size {
  width: number;
  height: number;
}

export const DIALER_WIDTH = 288;
const MARGIN = 8;

// Centred in the window until the operator moves it.
export function defaultDialerPosition(size: Size, viewport: Size): Position {
  return { x: (viewport.width - size.width) / 2, y: (viewport.height - size.height) / 2 };
}

// Keeps the whole dialer inside the window; a window too small keeps its top-left corner visible.
export function clampToViewport(position: Position, size: Size, viewport: Size): Position {
  const maxX = Math.max(MARGIN, viewport.width - size.width - MARGIN);
  const maxY = Math.max(MARGIN, viewport.height - size.height - MARGIN);
  return {
    x: Math.round(Math.min(maxX, Math.max(MARGIN, position.x))),
    y: Math.round(Math.min(maxY, Math.max(MARGIN, position.y))),
  };
}
