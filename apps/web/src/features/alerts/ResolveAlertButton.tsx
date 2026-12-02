import type { ComponentProps } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/api';
import { Button } from '@/components/ui/button';

// Resolves an alert, shared by the alerts menu and the alert details.
export function ResolveAlertButton({
  alertId,
  size,
}: {
  alertId: string;
  size?: ComponentProps<typeof Button>['size'];
}) {
  const resolveAlert = useMutation(api.alerts.resolve());

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size={size}
        variant="outline"
        disabled={resolveAlert.isPending}
        onClick={() => resolveAlert.mutate(alertId)}
      >
        Resolve
      </Button>
      {resolveAlert.isError && (
        <span role="alert" className="text-xs text-red-600">
          Could not resolve this alert.
        </span>
      )}
    </div>
  );
}
