import { useRef } from 'react';

function directionFromPointer(clientX: number, clientY: number, bounds: DOMRect): number {
  const dx = clientX - (bounds.left + bounds.width / 2);
  const dy = clientY - (bounds.top + bounds.height / 2);
  if (dx === 0 && dy === 0) return 0;
  return Math.round((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}

export function CircularDirectionSlider({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const draggingPointer = useRef<number | null>(null);
  const radians = (value * Math.PI) / 180;
  const handleX = 50 + 36 * Math.sin(radians);
  const handleY = 50 - 36 * Math.cos(radians);
  const circumference = 2 * Math.PI * 36;

  const updateFromPointer = (element: HTMLDivElement, clientX: number, clientY: number) => {
    onChange(directionFromPointer(clientX, clientY, element.getBoundingClientRect()));
  };

  return (
    <div className="space-y-1">
      <div
        role="slider"
        aria-label="Wind direction (degrees from north)"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={value}
        aria-valuetext={`${value} degrees clockwise from north`}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        className="mx-auto size-32 touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onPointerDown={(event) => {
          if (disabled) return;
          event.preventDefault();
          draggingPointer.current = event.pointerId;
          updateFromPointer(event.currentTarget, event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (draggingPointer.current !== event.pointerId) return;
          updateFromPointer(event.currentTarget, event.clientX, event.clientY);
        }}
        onPointerUp={(event) => {
          if (draggingPointer.current === event.pointerId) draggingPointer.current = null;
        }}
        onPointerCancel={() => {
          draggingPointer.current = null;
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          let next: number | null = null;
          switch (event.key) {
            case 'ArrowRight':
            case 'ArrowUp':
              next = (value + 1) % 360;
              break;
            case 'ArrowLeft':
            case 'ArrowDown':
              next = (value + 359) % 360;
              break;
            case 'PageUp':
              next = (value + 10) % 360;
              break;
            case 'PageDown':
              next = (value + 350) % 360;
              break;
            case 'Home':
              next = 0;
              break;
            case 'End':
              next = 359;
              break;
          }
          if (next !== null) {
            event.preventDefault();
            onChange(next);
          }
        }}
      >
        <svg viewBox="0 0 100 100" className="size-full" aria-hidden="true">
          <circle
            cx="50"
            cy="50"
            r="36"
            fill="none"
            className="stroke-muted-foreground/30"
            strokeWidth="3"
          />
          {value > 0 && (
            <circle
              cx="50"
              cy="50"
              r="36"
              fill="none"
              className="stroke-primary"
              strokeWidth="3"
              strokeDasharray={`${(value / 360) * circumference} ${circumference}`}
              transform="rotate(-90 50 50)"
            />
          )}
          <circle cx={handleX} cy={handleY} r="5" className="fill-primary" />
          <text
            x="52"
            y="56"
            textAnchor="middle"
            className="fill-foreground font-mono text-[15px] font-semibold"
          >
            {value}°
          </text>
          <text x="50" y="9" textAnchor="middle" className="fill-muted-foreground text-[6px]">
            N
          </text>
          <text x="91" y="52" textAnchor="middle" className="fill-muted-foreground text-[6px]">
            E
          </text>
          <text x="50" y="97" textAnchor="middle" className="fill-muted-foreground text-[6px]">
            S
          </text>
          <text x="9" y="52" textAnchor="middle" className="fill-muted-foreground text-[6px]">
            W
          </text>
        </svg>
      </div>
      <p className="text-center text-[11px] text-muted-foreground">
        From north, clockwise · 0°–359°
      </p>
    </div>
  );
}
