import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  clampSensorListHeight,
  SENSOR_LIST_HEIGHT,
  usePreferencesStore,
} from '@/store/preferences-store';

const KEYBOARD_STEP = 28; // One sensor row.
const MIN_DETAILS_HEIGHT = 160;

// A list on top and the selected item below, with a draggable divider.
// Without a bottom section, the top one takes the whole height.
export function StackedSplit({
  top,
  bottom,
  label = 'Resize sensor list',
}: {
  top: ReactNode;
  bottom: ReactNode | null;
  label?: string;
}) {
  const savedHeight = usePreferencesStore((state) => state.sensorListHeight);
  const setHeight = usePreferencesStore((state) => state.setSensorListHeight);
  // While dragging, the height stays local and is saved once on release.
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const height = dragHeight ?? savedHeight;

  const heightAt = (clientY: number) =>
    clampSensorListHeight(clientY - (containerRef.current?.getBoundingClientRect().top ?? 0));

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragHeight(heightAt(event.clientY));
  };

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragHeight !== null) setDragHeight(heightAt(event.clientY));
  };

  const endDrag = () => {
    if (dragHeight === null) return;
    setHeight(dragHeight);
    setDragHeight(null);
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowUp: height - KEYBOARD_STEP,
      ArrowDown: height + KEYBOARD_STEP,
      Home: SENSOR_LIST_HEIGHT.min,
      End: SENSOR_LIST_HEIGHT.max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setHeight(next);
  };

  const hasBottom = bottom !== null;

  // The top section keeps the same place in the tree whether or not a bottom section is
  // shown: remounting it would reset its state (scroll, search, one-time default selection).
  return (
    <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
      <div
        className={`flex min-h-0 flex-col ${hasBottom ? 'shrink-0' : 'flex-1'}`}
        // The details always keep some room, whatever height was saved.
        style={
          hasBottom
            ? { height: `min(${height}px, calc(100% - ${MIN_DETAILS_HEIGHT}px))` }
            : undefined
        }
      >
        {top}
      </div>

      {hasBottom && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={label}
          aria-valuemin={SENSOR_LIST_HEIGHT.min}
          aria-valuemax={SENSOR_LIST_HEIGHT.max}
          aria-valuenow={height}
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          data-dragging={dragHeight !== null || undefined}
          onPointerDown={startDrag}
          onPointerMove={drag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => setHeight(SENSOR_LIST_HEIGHT.default)}
          onKeyDown={resizeWithKeyboard}
          className="relative z-10 -my-1 h-2 shrink-0 cursor-row-resize touch-none outline-none after:absolute after:inset-x-0 after:top-1/2 after:h-px after:-translate-y-1/2 after:bg-border after:transition-colors hover:after:bg-primary focus-visible:after:h-0.5 focus-visible:after:bg-primary data-dragging:after:bg-primary"
        />
      )}

      {hasBottom && <div className="min-h-0 flex-1 overflow-y-auto p-3">{bottom}</div>}
    </div>
  );
}
