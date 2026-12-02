import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { Map } from 'maplibre-gl';
import type { FireCell, FireStartResponse, FireWeatherSelection } from '@spyro/contracts';
import { Flame, LoaderCircle } from 'lucide-react';
import { api, ApiError } from '@/api';
import { useAppStore } from '@/store/app-store';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { MAP_VISIBLE_AREA } from '@/features/map/visible-area';
import { FireIgnitionLayer, type FireIgnitionSelection } from './FireIgnitionLayer';
import { FireWeatherConfiguration } from './FireWeatherConfiguration';

const EMPTY_CELLS: FireCell[] = [];

// Anything floating over the map is solid, never the translucent outline style.
const FLOATING = 'rounded-md border bg-card text-xs shadow-sm';
const SIMULATION_BUTTON =
  'pointer-events-auto border border-violet-500/60 bg-card text-foreground shadow-sm hover:bg-accent';
// Secondary buttons inside those surfaces: visible outline and solid fill.
const SOLID_SECONDARY =
  'border-border bg-background hover:bg-accent dark:border-input dark:bg-background dark:hover:bg-accent';

function startErrorMessage(error: Error): string {
  if (error instanceof ApiError) {
    if (error.code === 'FIRE_WEATHER_UNAVAILABLE') return error.message;
    if (error.status === 409) return 'A fire is already active or awaiting confirmation.';
    if (error.status === 422) return 'The selected location cannot be used. Choose another cell.';
    if (error.status === 503) {
      return 'The fire runner is temporarily unavailable. The fire start could not be confirmed.';
    }
  }
  return 'The fire start could not be confirmed. Verify the simulation before trying again.';
}

function stopErrorMessage(error: Error): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'You are not allowed to end this simulation.';
    if (error.status === 404) {
      return 'This simulation is no longer available. Check the current fire and try again.';
    }
    if (error.status === 409) return 'The simulation could not be ended in its current state.';
  }
  return 'The end could not be confirmed. Try again or refresh the current fire.';
}

/**
 * Fire simulation flow on the map:
 * - bottom left: discovery errors and simulation status;
 * - bottom: **Simulate fire**, centred while results are displayed;
 * - top centre: **End simulation**, map messages and ignition-picking instructions;
 * - centred over the map: the ignition confirmation.
 * The start and stop rules are unchanged; see docs/FIRE-IGNITION.md.
 */
export function FireSimulationControls({
  map,
  isSelecting,
  onSelectingChange,
  onFireStarted,
  endTargetId,
  onEndTargetChange,
  status,
  mapMessages,
  mapLayers,
}: {
  map: Map | null;
  isSelecting: boolean;
  onSelectingChange: (selecting: boolean) => void;
  onFireStarted?: (response: FireStartResponse) => void;
  endTargetId?: string | null;
  onEndTargetChange?: (id: string | null) => void;
  status?: ReactNode;
  mapMessages?: ReactNode;
  mapLayers?: ReactNode;
}) {
  const pickTitleId = useId();
  const confirmTitleId = useId();
  const [selection, setSelection] = useState<FireIgnitionSelection | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [layerError, setLayerError] = useState<string | null>(null);
  const [mapAttempt, setMapAttempt] = useState(0);
  const [localStopTargetId, setLocalStopTargetId] = useState<string | null>(null);
  const stopTargetId = endTargetId === undefined ? localStopTargetId : endTargetId;
  const setStopTargetId = (id: string | null) => {
    if (endTargetId === undefined) setLocalStopTargetId(id);
    onEndTargetChange?.(id);
  };
  const currentFire = useQuery(api.fires.current());
  const [previousFireStatus, setPreviousFireStatus] = useState(currentFire.data?.status);
  const grid = useQuery({ ...api.fires.grid(), enabled: isSelecting });
  // Keep a failed consultation visible during retry, until a successful read replaces it.
  const hasDiscoveryError =
    currentFire.isError || currentFire.errorUpdatedAt > currentFire.dataUpdatedAt;
  const hasGridError = grid.isError || grid.errorUpdatedAt > grid.dataUpdatedAt;
  const hasEmptyGrid = !hasGridError && grid.data?.cells.length === 0;
  const start = useMutation(api.fires.start());
  const stop = useMutation(api.fires.stop());
  const activeFireSimulationId = useAppStore((state) => state.activeFireSimulationId);
  const isCommandPending = start.isPending || stop.isPending;
  const currentFireId =
    currentFire.data?.status === 'active' ? currentFire.data.fire.simulationId : null;
  const canConfirmStop =
    stopTargetId !== null &&
    ((currentFire.data?.status === 'active' &&
      currentFire.data.fire.simulationId === stopTargetId) ||
      (currentFire.data?.status === 'idle' && activeFireSimulationId === stopTargetId));
  const cells = grid.data?.cells ?? EMPTY_CELLS;
  const fireIsAvailable = currentFire.data?.status === 'idle' && !hasDiscoveryError;
  const canSelect =
    Boolean(map) && cells.length > 0 && !hasGridError && !layerError && fireIsAvailable;
  const outcomeUnknown =
    start.isError &&
    !(start.error instanceof ApiError && start.error.status >= 400 && start.error.status < 500);
  const showLauncher =
    !isSelecting &&
    !start.isPending &&
    currentFire.data?.status !== 'starting' &&
    currentFire.data?.status !== 'active';
  const cancelSelection = useCallback(() => {
    if (start.isPending) return;
    onSelectingChange(false);
    setSelection(null);
    setLocationError(null);
  }, [onSelectingChange, start.isPending]);

  // Picking only makes sense while no fire runs; the draft itself is cleared on the next start.
  useEffect(() => {
    if (isSelecting && !fireIsAvailable && !start.isPending) onSelectingChange(false);
  }, [isSelecting, fireIsAvailable, start.isPending, onSelectingChange]);

  // Esc leaves picking mode. Captured first and consumed, so it does not also close
  // the details panel behind the map.
  useEffect(() => {
    if (!isSelecting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      cancelSelection();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isSelecting, cancelSelection]);

  // Discovery invalidates another draft; our pending command keeps its confirmation until its response.
  if (previousFireStatus !== currentFire.data?.status) {
    setPreviousFireStatus(currentFire.data?.status);
    if (
      !start.isPending &&
      (currentFire.data?.status === 'starting' || currentFire.data?.status === 'active')
    ) {
      setSelection(null);
    }
  }

  // A new cell updates the confirmation; picking mode stays on until confirmed or cancelled.
  // While a start is pending, the chosen cell is final: no new choice, and the pending
  // command keeps its state until the server answers.
  const isStartPending = start.isPending;
  const resetStart = start.reset;
  const handleSelect = useCallback(
    (next: FireIgnitionSelection) => {
      if (isStartPending) return;
      resetStart();
      setSelection(next);
      setLocationError(null);
    },
    [isStartPending, resetStart],
  );
  const handleInvalidLocation = useCallback((message: string) => {
    setSelection(null);
    setLocationError(message);
  }, []);

  const startPicking = () => {
    start.reset();
    stop.reset();
    setSelection(null);
    setLocationError(null);
    void currentFire.refetch();
    onSelectingChange(true);
  };

  const confirmIgnition = (weatherSelection: FireWeatherSelection) => {
    if (!selection || !canSelect || isCommandPending || outcomeUnknown) return;
    start.mutate(
      { ignitionPoint: selection.point, weatherSelection },
      {
        onSuccess: (response) => {
          setSelection(null);
          onSelectingChange(false);
          onFireStarted?.(response);
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 409) {
            setSelection(null);
            onSelectingChange(false);
          }
        },
      },
    );
  };

  const confirmStop = () => {
    if (!stopTargetId || !canConfirmStop || isCommandPending) return;
    stop.mutate(stopTargetId, {
      onSuccess: () => setStopTargetId(null),
    });
  };

  return (
    <>
      <div className={`@container pointer-events-none absolute ${MAP_VISIBLE_AREA}`}>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col gap-2">
          {showLauncher && (
            <div
              className={
                status
                  ? 'self-center @min-[56rem]:absolute @min-[56rem]:bottom-0 @min-[56rem]:left-1/2 @min-[56rem]:-translate-x-1/2'
                  : 'order-last self-start'
              }
            >
              <Button
                className={SIMULATION_BUTTON}
                disabled={!fireIsAvailable || isCommandPending || !map}
                onClick={startPicking}
              >
                {currentFire.isPending && !hasDiscoveryError ? (
                  <LoaderCircle aria-hidden="true" className="animate-spin" />
                ) : (
                  <Flame aria-hidden="true" className="text-violet-500" />
                )}
                Simulate fire
              </Button>
            </div>
          )}
          <div className="flex w-[21rem] max-w-full flex-col items-start gap-2">
            {hasDiscoveryError && !isSelecting && (
              <div className={`pointer-events-auto space-y-2 p-2 ${FLOATING}`}>
                <p role="alert" className="text-destructive">
                  Current fire could not be checked.
                </p>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={currentFire.isFetching}
                  aria-busy={currentFire.isFetching}
                  onClick={() => void currentFire.refetch()}
                >
                  Retry fire discovery
                </Button>
              </div>
            )}
            {start.isError &&
              !isSelecting &&
              start.error instanceof ApiError &&
              start.error.status === 409 && (
                <p role="alert" className={`pointer-events-auto p-2 text-destructive ${FLOATING}`}>
                  {startErrorMessage(start.error)}
                </p>
              )}
            {showLauncher && !map && (
              <p role="status" className={`p-2 ${FLOATING}`}>
                Map selection is unavailable.
              </p>
            )}
            {status}
          </div>
        </div>

        {/* Layers sits apart in the top-left corner; open, it grows downward. */}
        <div className="pointer-events-none absolute top-3 left-3 z-20 flex max-h-[calc(100%-1.5rem)] max-w-[calc(100%-1.5rem)]">
          {mapLayers}
        </div>

        <div className="pointer-events-none absolute top-14 left-1/2 z-20 flex w-max max-w-[calc(100%-7rem)] -translate-x-1/2 flex-col items-center gap-2 @min-[56rem]:top-3 @min-[56rem]:max-w-[calc(100%-18rem)]">
          {currentFireId && (
            <Button
              className={SIMULATION_BUTTON}
              disabled={isCommandPending}
              onClick={() => setStopTargetId(currentFireId)}
            >
              End simulation
            </Button>
          )}
          {mapMessages}
          {isSelecting && (
            <section
              aria-labelledby={pickTitleId}
              className={`pointer-events-auto flex w-max max-w-full flex-col gap-2 border-violet-500/60 p-2 ${FLOATING}`}
            >
              <div className="flex items-center gap-3">
                <h3 id={pickTitleId} className="sr-only">
                  Fire simulation
                </h3>
                <p role="status" className="truncate">
                  {grid.isPending && !hasGridError
                    ? 'Loading simulation grid...'
                    : 'Click a land cell to ignite · Esc to cancel'}
                </p>
                <Button
                  variant="outline"
                  size="xs"
                  className={SOLID_SECONDARY}
                  onClick={cancelSelection}
                  disabled={start.isPending}
                >
                  Cancel selection
                </Button>
              </div>
              {(hasGridError || hasEmptyGrid) && (
                <div className="flex items-center gap-2">
                  {hasGridError ? (
                    <p role="alert" className="text-destructive">
                      Simulation grid could not be loaded.
                    </p>
                  ) : (
                    <p role="status">No simulation cells are available.</p>
                  )}
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={grid.isFetching}
                    aria-busy={grid.isFetching}
                    onClick={() => void grid.refetch()}
                  >
                    Retry grid loading
                  </Button>
                </div>
              )}
              {(locationError || layerError) && (
                <p role="alert" className="text-destructive">
                  {locationError || layerError}
                </p>
              )}
              {layerError && (
                <Button
                  variant="outline"
                  size="xs"
                  className="self-start"
                  onClick={() => {
                    setLayerError(null);
                    setMapAttempt((attempt) => attempt + 1);
                  }}
                >
                  Retry map display
                </Button>
              )}
            </section>
          )}
        </div>

        {isSelecting && (
          <FireIgnitionLayer
            key={mapAttempt}
            map={map}
            cells={cells}
            isSelecting={isSelecting && canSelect && !start.isPending}
            selection={selection}
            onSelect={handleSelect}
            onLocationError={handleInvalidLocation}
            onLayerError={setLayerError}
          />
        )}

        {isSelecting && selection && (
          <div
            role="dialog"
            aria-labelledby={confirmTitleId}
            className={`pointer-events-auto absolute top-1/2 left-1/2 z-30 w-[min(34rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-1/2 max-h-[calc(100%-1.5rem)] space-y-2 overflow-y-auto border-violet-500/60 p-2 ${FLOATING}`}
          >
            <p id={confirmTitleId} className="font-semibold">
              Start simulated fire?
            </p>
            <p className="text-muted-foreground">
              Ignition at longitude {selection.point.coordinates[0].toFixed(5)}, latitude{' '}
              {selection.point.coordinates[1].toFixed(5)}.
            </p>
            {start.isError && (
              <p role="alert" className="text-destructive">
                {startErrorMessage(start.error)}
              </p>
            )}
            <FireWeatherConfiguration
              disabled={start.isPending}
              canConfirm={canSelect && !isCommandPending && !outcomeUnknown}
              onConfirm={confirmIgnition}
              onCancel={cancelSelection}
            />
          </div>
        )}
      </div>

      <AlertDialog
        open={stopTargetId !== null}
        onOpenChange={(open) => {
          if (!open && !stop.isPending) {
            setStopTargetId(null);
            stop.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End simulation?</AlertDialogTitle>
            <AlertDialogDescription>
              Stop propagation and keep the simulated results on the map? Its history will be
              preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {!canConfirmStop && !stop.isPending && (
            <p role="status">
              The current simulation has changed. Close this dialog and try again.
            </p>
          )}
          {stop.isError && (
            <p role="alert" className="text-sm text-destructive">
              {stopErrorMessage(stop.error)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={stop.isPending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={isCommandPending || !canConfirmStop}
              onClick={confirmStop}
            >
              {stop.isPending ? 'Ending simulation...' : 'Confirm end'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
