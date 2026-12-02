import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, intervalToDuration } from 'date-fns';
import {
  DeleteIcon,
  GripVerticalIcon,
  PhoneCallIcon,
  PhoneIcon,
  PhoneOffIcon,
  PhoneOutgoingIcon,
  PhoneMissedIcon,
  XIcon,
} from 'lucide-react';
import { cn } from 'cn';
import { PhoneNumberSchema } from '@spyro/contracts';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppStore } from '@/store/app-store';
import { usePreferencesStore, type Position } from '@/store/preferences-store';
import { clampToViewport, defaultDialerPosition, DIALER_WIDTH } from './dialer-position';
import { usePhoneCall, type CallPhase } from './use-phone-call';

type PhoneControls = ReturnType<typeof usePhoneCall>;

const NUMBER_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '0'];
const TONE_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

const FAILURES = {
  'not-connected': {
    title: 'Phone (VoIP) service not connected',
    detail: 'Calling is not configured on the server. The attempt is kept in the history.',
  },
  'call-failed': {
    title: 'Call failed',
    detail: 'Check the number and the microphone permission, then retry.',
  },
} as const;

// Pasted numbers often contain spaces, dashes or parentheses.
function cleanNumber(value: string): string {
  return value.replace(/[^\d+]/g, '');
}

function formatDuration(ms: number): string {
  const { hours = 0, minutes = 0, seconds = 0 } = intervalToDuration({ start: 0, end: ms });
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

// Re-renders only itself every second.
function CallTimer({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  return <>{formatDuration(Math.max(0, now - since))}</>;
}

function windowSize() {
  return { width: window.innerWidth, height: window.innerHeight };
}

function Keypad({
  keys,
  label,
  onPress,
  children,
}: {
  keys: string[];
  label: string;
  onPress: (key: string) => void;
  // Extra keys after the digits (e.g. delete, bottom right).
  children?: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-3 gap-1">
      {keys.map((key) => (
        <Button
          key={key}
          type="button"
          variant="outline"
          className="h-10 text-base tabular-nums"
          onClick={() => onPress(key)}
        >
          {key}
        </Button>
      ))}
      {children}
    </div>
  );
}

// One screen per call state: an icon, a title, the number and the state's actions.
function CallScreen({
  icon,
  tone,
  title,
  detail,
  number,
  children,
}: {
  icon: ReactNode;
  tone: 'primary' | 'muted' | 'destructive';
  title: string;
  detail?: ReactNode;
  number: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 pt-2 text-center">
      <div
        className={cn(
          'flex size-14 items-center justify-center rounded-full border-2 [&_svg]:size-6',
          tone === 'primary' && 'border-primary text-primary',
          tone === 'muted' && 'border-border text-muted-foreground',
          tone === 'destructive' && 'border-destructive text-destructive',
        )}
      >
        {icon}
      </div>
      <div role="status" className="flex flex-col gap-1">
        <p
          className={cn(
            'text-sm font-semibold',
            tone === 'primary' && 'text-primary',
            tone === 'destructive' && 'text-destructive',
          )}
        >
          {title}
        </p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
      <p className="text-lg tabular-nums">{number}</p>
      <div className="flex w-full flex-col gap-2">{children}</div>
    </div>
  );
}

function NumberEntry({
  phone,
  number,
  onNumberChange,
}: {
  phone: PhoneControls;
  number: string;
  onNumberChange: (number: string) => void;
}) {
  const validation = PhoneNumberSchema.safeParse(number);
  const canCall = validation.success;
  // Why the number cannot be called yet; nothing while the field is empty.
  const problem = number !== '' && !validation.success ? validation.error.issues[0].message : null;

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (canCall) void phone.call(number);
      }}
    >
      <Input
        aria-label="Phone number"
        aria-describedby={problem ? 'dialer-number-problem' : undefined}
        aria-invalid={problem ? true : undefined}
        inputMode="tel"
        autoComplete="off"
        placeholder="+15145550123"
        className="h-10 text-lg tabular-nums md:text-lg"
        value={number}
        onChange={(event) => onNumberChange(event.target.value)}
      />
      {problem && (
        <p id="dialer-number-problem" className="text-xs text-muted-foreground">
          {problem}
        </p>
      )}
      <Keypad keys={NUMBER_KEYS} label="Keypad" onPress={(key) => onNumberChange(number + key)}>
        <Button
          type="button"
          variant="outline"
          className="h-10"
          aria-label="Delete last digit"
          title="Delete last digit"
          disabled={number === ''}
          onClick={() => onNumberChange(number.slice(0, -1))}
        >
          <DeleteIcon aria-hidden="true" />
        </Button>
      </Keypad>
      <Button type="submit" className="mt-1 h-10" disabled={!canCall}>
        <PhoneIcon aria-hidden="true" />
        Call
      </Button>
    </form>
  );
}

function CallView({
  phase,
  phone,
  number,
  onNumberChange,
  onClose,
}: {
  phase: CallPhase;
  phone: PhoneControls;
  number: string;
  onNumberChange: (number: string) => void;
  onClose: () => void;
}) {
  const [showTones, setShowTones] = useState(false);

  const hangUpButton = (
    <Button type="button" variant="destructive" className="h-10" onClick={phone.hangUp}>
      <PhoneOffIcon aria-hidden="true" />
      Hang up
    </Button>
  );
  const afterCallButtons = (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" className="h-10" onClick={() => void phone.call(number)}>
          <PhoneIcon aria-hidden="true" />
          Retry
        </Button>
        <Button type="button" variant="outline" className="h-10" onClick={onClose}>
          Close
        </Button>
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={phone.reset}>
        Dial another number
      </Button>
    </>
  );

  switch (phase.name) {
    case 'idle':
      return <NumberEntry phone={phone} number={number} onNumberChange={onNumberChange} />;
    case 'calling':
      return (
        <CallScreen
          tone="primary"
          icon={<PhoneOutgoingIcon aria-hidden="true" className="motion-safe:animate-pulse" />}
          title="Calling…"
          detail="Connecting through the phone service"
          number={number}
        >
          {hangUpButton}
        </CallScreen>
      );
    case 'in-call':
      return (
        <CallScreen
          tone="primary"
          icon={<PhoneCallIcon aria-hidden="true" />}
          title="In call"
          detail={
            <span className="text-base text-foreground tabular-nums">
              <CallTimer since={phase.connectedAt} />
            </span>
          }
          number={number}
        >
          {showTones && <Keypad keys={TONE_KEYS} label="Tones" onPress={phone.sendDigits} />}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={showTones}
            onClick={() => setShowTones(!showTones)}
          >
            {showTones ? 'Hide keypad' : 'Keypad'}
          </Button>
          {hangUpButton}
        </CallScreen>
      );
    case 'ended':
      return (
        <CallScreen
          tone="muted"
          icon={<PhoneOffIcon aria-hidden="true" />}
          title="Call ended"
          detail={
            phase.duration === null ? (
              'The call did not connect'
            ) : (
              <span className="tabular-nums">Duration {formatDuration(phase.duration)}</span>
            )
          }
          number={number}
        >
          {afterCallButtons}
        </CallScreen>
      );
    case 'failed': {
      const failure = FAILURES[phase.reason];
      return (
        <CallScreen
          tone="destructive"
          icon={<PhoneMissedIcon aria-hidden="true" />}
          title={failure.title}
          detail={failure.detail}
          number={number}
        >
          {afterCallButtons}
        </CallScreen>
      );
    }
  }
}

function CallHistory({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (number: string) => void;
}) {
  const history = useQuery(api.calls.history());

  if (history.isPending) return <p className="text-xs text-muted-foreground">Loading calls…</p>;
  if (history.isError) return <p className="text-xs text-muted-foreground">History unavailable</p>;
  if (history.data.length === 0) {
    return <p className="text-xs text-muted-foreground">No calls yet</p>;
  }

  return (
    <ul aria-label="Call history" className="-mx-1 max-h-80 overflow-y-auto">
      {history.data.map((record) => {
        const failed = record.status === 'failed';
        return (
          <li key={record.id}>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-sm px-1 py-1.5 text-left hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
              disabled={disabled}
              title={`Call ${record.number} again`}
              onClick={() => onPick(record.number)}
            >
              {failed ? (
                <PhoneMissedIcon aria-hidden="true" className="size-4 shrink-0 text-destructive" />
              ) : (
                <PhoneOutgoingIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm tabular-nums">{record.number}</span>
                <time
                  dateTime={record.calledAt}
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {format(new Date(record.calledAt), 'MMM d, yyyy · HH:mm:ss')}
                </time>
              </span>
              <span
                className={cn(
                  'shrink-0 text-[0.7rem] tracking-wider uppercase',
                  failed ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {failed ? 'Failed' : 'Started'}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function DialerPanel({
  phone,
  number,
  onNumberChange,
  onClose,
}: {
  phone: PhoneControls;
  number: string;
  onNumberChange: (number: string) => void;
  onClose: () => void;
}) {
  const savedPosition = usePreferencesStore((state) => state.dialerPosition);
  const setSavedPosition = usePreferencesStore((state) => state.setDialerPosition);
  const [tab, setTab] = useState<'call' | 'history'>('call');
  const active = phone.phase.name === 'calling' || phone.phase.name === 'in-call';

  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerX: number; pointerY: number; start: Position } | null>(null);
  const [dragPosition, setDragPosition] = useState<Position | null>(null);
  const [viewport, setViewport] = useState(windowSize);
  const [size, setSize] = useState({ width: DIALER_WIDTH, height: 0 });

  useEffect(() => {
    const onResize = () => setViewport(windowSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // The height follows the shown view; knowing it keeps the whole panel inside the window.
  useLayoutEffect(() => {
    const panel = panelRef.current!;
    const measure = () =>
      setSize((current) =>
        current.width === panel.offsetWidth && current.height === panel.offsetHeight
          ? current
          : { width: panel.offsetWidth, height: panel.offsetHeight },
      );
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  const position = clampToViewport(
    dragPosition ?? savedPosition ?? defaultDialerPosition(size, viewport),
    size,
    viewport,
  );

  const draggedTo = (event: PointerEvent) => {
    const drag = dragRef.current!;
    return clampToViewport(
      {
        x: drag.start.x + event.clientX - drag.pointerX,
        y: drag.start.y + event.clientY - drag.pointerY,
      },
      size,
      viewport,
    );
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = { pointerX: event.clientX, pointerY: event.clientY, start: position };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) setDragPosition(draggedTo(event));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    setSavedPosition(draggedTo(event));
    dragRef.current = null;
    setDragPosition(null);
  };

  return (
    <div
      ref={panelRef}
      id="dialer"
      role="dialog"
      aria-modal="false"
      aria-labelledby="dialer-title"
      className="fixed z-40 flex flex-col rounded-md border bg-card text-card-foreground"
      style={{ left: position.x, top: position.y, width: DIALER_WIDTH }}
    >
      <div
        title="Drag to move"
        className="flex h-9 cursor-grab touch-none items-center gap-2 border-b pr-1 pl-2 select-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <GripVerticalIcon aria-hidden="true" className="size-4 text-muted-foreground" />
        <h2 id="dialer-title" className="text-xs font-semibold tracking-wider uppercase">
          Phone
        </h2>
        <span className="text-[0.7rem] text-muted-foreground">· drag to move</span>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                className="ml-auto"
                aria-label="Close phone"
                onClick={onClose}
              />
            }
          >
            <XIcon aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>
            {active ? 'Hide phone (the call continues)' : 'Close phone'}
          </TooltipContent>
        </Tooltip>
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as typeof tab)}
        className="gap-3 p-3"
      >
        <TabsList className="w-full">
          <TabsTrigger value="call">Call</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="call">
          <CallView
            phase={phone.phase}
            phone={phone}
            number={number}
            onNumberChange={onNumberChange}
            onClose={onClose}
          />
        </TabsContent>
        <TabsContent value="history">
          <CallHistory
            disabled={active}
            onPick={(picked) => {
              phone.reset();
              onNumberChange(picked);
              setTab('call');
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// Floating, movable and non-modal: the operator keeps using the map and panels during a call.
// The call lives here, outside the panel, so hiding the panel keeps an ongoing call.
export function Dialer() {
  const open = useAppStore((state) => state.isDialerOpen);
  const setOpen = useAppStore((state) => state.setDialerOpen);
  const phone = usePhoneCall();
  const [number, setNumber] = useState('');

  if (!open) return null;

  const active = phone.phase.name === 'calling' || phone.phase.name === 'in-call';

  return (
    <DialerPanel
      phone={phone}
      number={number}
      onNumberChange={(next) => setNumber(cleanNumber(next))}
      onClose={() => {
        if (!active) phone.reset();
        setOpen(false);
      }}
    />
  );
}
