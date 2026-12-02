import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast, useSonner } from 'sonner';
import type { Alert, AlertSeverity } from '@spyro/contracts';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/app-store';
import { usePreferencesStore } from '@/store/preferences-store';
import { alertDescription, alertTitle } from './alert-text';
import { SEVERITY_RANK } from './severity';

const SEVERITY_CLASSES: Record<AlertSeverity, string> = {
  info: 'border-l-4! border-l-yellow-400!',
  warning: 'border-l-4! border-l-orange-500!',
  critical: 'border-l-4! border-l-red-600!',
};

// A fire raises dozens of alerts: a few notifications plus one summary stay readable,
// and every extra notification would cost a full re-measure of the stack.
export const MAX_ALERT_NOTIFICATIONS = 3;
// The app may remove a notification and show it again before sonner reports the first
// removal: each shown notification is its own instance, so a late report is ignored.
type Shown = { severity: AlertSeverity };
type Summary = { id: string; alertIds: string[] };

// Most severe first. At equal severity a shown notification keeps its place, so a fire's
// stream of new alerts does not rotate the cards every second; then most recent first.
function byPriority(shown: Map<string, Shown>) {
  return (a: Alert, b: Alert) =>
    SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
    Number(shown.has(b.id)) - Number(shown.has(a.id)) ||
    b.lastDetectedAt.localeCompare(a.lastDetectedAt);
}

// Top edge of the visible notification cards and whether the stack is open, followed every
// frame: the stack animates when it opens on hover or gains and loses cards.
function useNotificationStack() {
  const [top, setTop] = useState<number | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    let frame = 0;
    const follow = () => {
      const cards = document.querySelectorAll(
        '[data-sonner-toast][data-visible="true"]:not([data-removed="true"])',
      );
      let next = Infinity;
      let open = false;
      cards.forEach((card) => {
        next = Math.min(next, card.getBoundingClientRect().top);
        open ||= card.getAttribute('data-expanded') === 'true';
      });
      setTop(Number.isFinite(next) ? Math.round(next) : null);
      setIsOpen(open);
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, []);

  return { top, isOpen };
}

// Sits on top of the cards while the stack is open. Closing a notification acknowledges its
// alerts, so clearing them all acknowledges every notified alert.
function ClearNotificationsButton() {
  const { top, isOpen } = useNotificationStack();
  const setExpanded = useAppStore((state) => state.setNotificationsExpanded);

  // Clearing removes the button under the pointer, without a mouse leave.
  useEffect(() => () => setExpanded(false), [setExpanded]);

  // Hovering the button keeps the stack open (Toaster `expand`), so it never hides under the pointer.
  if (!isOpen) return null;

  return (
    // The bottom padding bridges the gap to the cards, so the stack stays open on the way up.
    <div
      className="fixed right-6 z-50 pb-1.5"
      style={{ bottom: top === null ? 24 : window.innerHeight - top }}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
    >
      <Button
        size="xs"
        variant="outline"
        className="bg-card shadow-sm hover:bg-accent dark:bg-card dark:hover:bg-accent"
        title="Close every notification and mark its alerts as seen"
        onClick={() => toast.dismiss()}
      >
        Clear all
      </Button>
    </div>
  );
}

// Notifies the most important new alerts, a few at a time; the others wait in one summary.
// A more severe alert takes the place of a less severe one, which returns to the summary.
// Notifications stay until closed, opened, replaced, seen elsewhere or resolved.
export function AlertNotifier() {
  const { data: alerts } = useQuery(api.alerts.list());
  const { data: sensors } = useQuery(api.sensors.list());
  const { mutate: acknowledge } = useMutation(api.alerts.acknowledge());
  const { mutate: acknowledgeMany } = useMutation(api.alerts.acknowledgeMany());
  const setSelectedAlertId = useAppStore((state) => state.setSelectedAlertId);
  const setPanelTab = usePreferencesStore((state) => state.setPanelTab);
  // Notified severity per shown alert: an escalation updates its notification.
  const shown = useRef(new Map<string, Shown>());
  // The summary of the other new alerts, while displayed.
  const summary = useRef<Summary | null>(null);
  const summaryCount = useRef(0);
  // Alerts closed or opened from a notification, kept out until seen or resolved.
  const silenced = useRef(new Set<string>());
  const { toasts } = useSonner();

  useEffect(() => {
    if (!alerts) return;

    // The sensor code tells the operator where it happens, when the fleet is known.
    const sensorCodes = new Map((sensors ?? []).map((sensor) => [sensor.id, sensor.code]));

    function showNotification(alert: Alert) {
      const instance: Shown = { severity: alert.severity };
      shown.current.set(alert.id, instance);
      const code = sensorCodes.get(alert.sensorId);
      toast(alertTitle(alert), {
        id: alert.id,
        description: code ? `${code} · ${alertDescription(alert)}` : alertDescription(alert),
        duration: Infinity,
        className: SEVERITY_CLASSES[alert.severity],
        action: {
          label: 'View details',
          // The details dialog marks the alert as seen when it opens; its place frees now.
          onClick: () => {
            silenced.current.add(alert.id);
            setSelectedAlertId(alert.id);
          },
        },
        // Notification X. Ignored once the alert left the notifications (replaced, seen or
        // resolved). Its place frees now, without waiting for the acknowledgement.
        onDismiss: () => {
          if (shown.current.get(alert.id) !== instance) return;
          silenced.current.add(alert.id);
          acknowledge(alert.id);
        },
      });
    }

    const listed = new Map(alerts.map((alert) => [alert.id, alert]));

    // Closed or opened notifications stay out until their alert is seen or resolved.
    for (const id of silenced.current) {
      if (listed.get(id)?.status !== 'active') silenced.current.delete(id);
    }

    // The places always go to the most important new alerts.
    const ranked = alerts
      .filter((alert) => alert.status === 'active' && !silenced.current.has(alert.id))
      .sort(byPriority(shown.current));
    const top = ranked.slice(0, MAX_ALERT_NOTIFICATIONS);
    const topIds = new Set(top.map((alert) => alert.id));

    // A replaced, seen or resolved alert leaves; a replaced one returns to the summary.
    for (const id of shown.current.keys()) {
      if (topIds.has(id)) continue;
      shown.current.delete(id);
      toast.dismiss(id);
    }
    for (const alert of top) {
      const severity = shown.current.get(alert.id)?.severity;
      // New, or escalated: the notification is updated in place.
      if (severity === undefined || SEVERITY_RANK[alert.severity] > SEVERITY_RANK[severity]) {
        showNotification(alert);
      }
    }

    const next = ranked.slice(MAX_ALERT_NOTIFICATIONS);
    if (next.length === 0) {
      if (summary.current) toast.dismiss(summary.current.id);
      summary.current = null;
      return;
    }
    summary.current ??= { id: `alert-summary-${++summaryCount.current}`, alertIds: [] };
    summary.current.alertIds = next.map((alert) => alert.id);
    const current = summary.current;
    toast(`${next.length} more new alert${next.length === 1 ? '' : 's'}`, {
      id: current.id,
      description: 'Listed in the Alerts tab.',
      duration: Infinity,
      className: SEVERITY_CLASSES[next[0].severity],
      action: {
        label: 'View alerts',
        onClick: (event) => {
          // Keeps the summary: its alerts are still new.
          event.preventDefault();
          setPanelTab('alerts');
        },
      },
      // Closing the summary marks the alerts it counts as seen.
      onDismiss: () => {
        if (summary.current !== current) return;
        summary.current = null;
        for (const id of current.alertIds) silenced.current.add(id);
        acknowledgeMany(current.alertIds);
      },
    });
  }, [alerts, sensors, acknowledge, acknowledgeMany, setSelectedAlertId, setPanelTab]);

  return toasts.length >= 2 ? <ClearNotificationsButton /> : null;
}
