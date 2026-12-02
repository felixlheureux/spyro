import { useEffect, useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePreferencesStore } from '@/store/preferences-store';
import { useAppStore } from '@/store/app-store';
import { SensorMap } from '@/features/sensors/SensorMap';
import { TopBar } from '@/components/layout/TopBar';
import { SidePanel } from '@/components/layout/SidePanel';
import { MonitoringPanel } from '@/features/panel/MonitoringPanel';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AlertNotifier } from '@/features/alerts/AlertNotifier';
import { Dialer } from '@/features/calls/Dialer';
import { Toaster } from '@/components/ui/sonner';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5000,
      retry: 1,
    },
  },
});

function Dashboard() {
  const showStartedFire = useAppStore((state) => state.showStartedFire);
  const mapViewportRef = useRef<HTMLDivElement>(null);

  return (
    <div className="relative h-dvh overflow-hidden bg-background text-foreground">
      {/* The top bar and side panel float over the map with a gap that shows it behind.
          Clicks in the gaps and the empty viewport reach the map. */}
      <div className="pointer-events-none relative z-10 flex h-full flex-col gap-2 p-2">
        <TopBar />

        <div className="flex min-h-0 flex-1 gap-2">
          <SidePanel label="Monitoring panel">
            <MonitoringPanel />
          </SidePanel>

          {/* The visible part of the map: overlays and camera padding follow it. */}
          <div ref={mapViewportRef} className="min-w-0 flex-1" />
        </div>
      </div>

      <main className="absolute inset-0 z-0">
        <SensorMap onFireStarted={showStartedFire} viewportRef={mapViewportRef} />
      </main>
    </div>
  );
}

export default function App() {
  const theme = usePreferencesStore((state) => state.theme);
  const notificationsExpanded = useAppStore((state) => state.notificationsExpanded);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Dashboard />
        <AlertNotifier />
        <Dialer />
        <Toaster position="bottom-right" closeButton expand={notificationsExpanded} theme={theme} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
