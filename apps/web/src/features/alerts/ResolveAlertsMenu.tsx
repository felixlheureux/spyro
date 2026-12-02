import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { EllipsisIcon } from 'lucide-react';
import type { Alert } from '@spyro/contracts';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const plural = (count: number) => `${count} alert${count === 1 ? '' : 's'}`;

// Resolves the alerts shown in the list, behind a menu and a confirmation.
export function ResolveAlertsMenu({ alerts, filtered }: { alerts: Alert[]; filtered: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  // Frozen when the dialog opens: an alert detected afterwards is never resolved unseen.
  const [selection, setSelection] = useState<string[] | null>(null);
  const resolve = useMutation(api.alerts.resolveMany());

  function close(open: boolean) {
    if (open || resolve.isPending) return;
    resolve.reset();
    setSelection(null);
  }

  return (
    <>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger
          render={<Button variant="ghost" size="icon-xs" aria-label="More alert actions" />}
        >
          <EllipsisIcon aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-48 p-1">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-destructive hover:text-destructive"
            onClick={() => {
              setMenuOpen(false);
              setSelection(alerts.map((alert) => alert.id));
            }}
          >
            {filtered ? 'Resolve shown alerts' : 'Resolve all alerts'}
          </Button>
        </PopoverContent>
      </Popover>

      <AlertDialog open={selection !== null} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resolve {plural(selection?.length ?? 0)}?</AlertDialogTitle>
            <AlertDialogDescription>
              They leave the list and their notifications close. An anomaly that continues raises a
              new alert.{filtered && ' Alerts hidden by the filter stay open.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {resolve.isError && (
            <p role="alert" className="text-sm text-destructive">
              Could not resolve these alerts.
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resolve.isPending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={resolve.isPending || !selection}
              onClick={() =>
                selection &&
                resolve.mutate(selection, {
                  onSuccess: () => setSelection(null),
                })
              }
            >
              {resolve.isPending ? 'Resolving...' : `Resolve ${plural(selection?.length ?? 0)}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
