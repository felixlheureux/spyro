import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { clampPanelWidth, PANEL_WIDTH, usePreferencesStore } from '@/store/preferences-store';

const KEYBOARD_STEP = 16;

// Left panel with a user-resizable width, remembered across visits.
// It floats over the map; the width never leaves less than 320 px of it visible (CSS max-width).
export function SidePanel({ label, children }: { label: string; children: ReactNode }) {
  const savedWidth = usePreferencesStore((state) => state.panelWidth);
  const setPanelWidth = usePreferencesStore((state) => state.setPanelWidth);
  // While dragging, the width stays local and is saved once on release.
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const width = dragWidth ?? savedWidth;

  const widthAt = (clientX: number) =>
    clampPanelWidth(clientX - (panelRef.current?.getBoundingClientRect().left ?? 0));

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragWidth(widthAt(event.clientX));
  };

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragWidth !== null) setDragWidth(widthAt(event.clientX));
  };

  const endDrag = () => {
    if (dragWidth === null) return;
    setPanelWidth(dragWidth);
    setDragWidth(null);
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowLeft: width - KEYBOARD_STEP,
      ArrowRight: width + KEYBOARD_STEP,
      Home: PANEL_WIDTH.min,
      End: PANEL_WIDTH.max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setPanelWidth(next);
  };

  return (
    <aside
      ref={panelRef}
      aria-label={label}
      style={{ width }}
      className="@container pointer-events-auto relative flex max-w-[calc(100vw-320px)] min-w-0 shrink-0 flex-col rounded-md border bg-card shadow-sm"
    >
      {/* Children own their scrolling, so stacked sections can scroll independently. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
        {children}
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={PANEL_WIDTH.min}
        aria-valuemax={PANEL_WIDTH.max}
        aria-valuenow={width}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        data-dragging={dragWidth !== null || undefined}
        onPointerDown={startDrag}
        onPointerMove={drag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setPanelWidth(PANEL_WIDTH.default)}
        onKeyDown={resizeWithKeyboard}
        className="absolute inset-y-0 -right-1 z-30 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:transition-colors hover:after:bg-primary focus-visible:after:w-0.5 focus-visible:after:bg-primary data-dragging:after:bg-primary"
      />
    </aside>
  );
}
