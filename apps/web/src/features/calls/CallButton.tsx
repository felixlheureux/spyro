import { PhoneIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/app-store';

export function CallButton() {
  const open = useAppStore((state) => state.isDialerOpen);
  const setOpen = useAppStore((state) => state.setDialerOpen);

  return (
    <Button
      variant="outline"
      size="sm"
      aria-expanded={open}
      aria-controls="dialer"
      onClick={() => setOpen(!open)}
    >
      <PhoneIcon aria-hidden="true" />
      Call
    </Button>
  );
}
