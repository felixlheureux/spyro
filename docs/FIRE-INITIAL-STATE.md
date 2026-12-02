# US-12 — initial fire display

Reuses the rendering from #71/#73: `GET /api/fires/:simulationId/state` returns server-computed geometries and states. See [polling and retry rules](FIRE-COMBUSTIONS.md#frontend-polling) for active simulation updates, final combustion intervals and bounded recovery.

## Confirmed start handoff

- `useAppStore.getState().showStartedFire(response)` receives a `FireStartResponse` already validated by the API client: `simulationId`, `ignitionCellId`, `ignitedAt`.
- The action selects the fire and its ignition cell together. A newly displayed fire turns the **Fire** layer toggle on (**Layers** panel) to make it visible while preserving the selected sensor. Other layer toggles remain unchanged.
- A valid start POST ACK closes the ignition confirmation and ends picking mode. The status pill then shows the fire.
- The existing Query then loads the first state for this identifier. No combustion state or geometry is stored in the UI store.
- Changing or clearing the identifier through `setActiveFireSimulationId` clears the previous ignition cell; selecting the same identifier preserves that marker.

## Rediscovering a fire after a reload

- `GET /api/fires/current` queries the Fire Runner: `idle` without a current fire, `starting` during initial persistence, or `active` with the confirmed fire's `FireStartResponse`.
- The map recovers the UUID and ignition cell after a reload, then resumes snapshot polling. A rejected start with `409` also triggers this lookup without repeating the command.
- Pending initialization is not a start confirmation. Runner unavailability is a lookup error, not an absence of fire.
- An `idle` response or an error does not remove the last displayed fire: burned cells remain visible. Recovery does not reframe the map and preserves the selected sensor.
- This lookup follows the current runner process; it does not restore execution after a runner restart. Database history alone cannot identify an active fire.

## Error display and manual recovery

- Initial loading, an empty grid and a failed consultation have distinct inline messages. A successful empty grid can be loaded again using **Retry grid loading**; it does not enable ignition.
- A failed snapshot consultation shows one error even when an older snapshot is available. The map and ignition marker retain that snapshot; the message makes clear that updates are paused and the displayed data is the last received state.
- **Retry fire updates**, **Retry grid loading** and **Retry fire discovery** start a new bounded consultation. Buttons are disabled and marked busy during the request, preventing repeated clicks. An existing error stays visible during retry and clears after a successful read.
- Manual recovery neither repeats start/stop commands nor clears combustion history. Successful snapshot recovery resumes the polling policy described in [frontend polling](FIRE-COMBUSTIONS.md#frontend-polling).

## Ending a simulation

- **End simulation** appears at the top centre of the map. It requests confirmation and targets the UUID presented to the operator. Cancelling sends no command.
- `POST /api/fires/:simulationId/stop` blocks new propagation, confirms persistence of already calculated combustions, then releases the runner. Success is announced after a valid ACK; a failure offers a retry.
- History remains intact. Already ignited cells become `burned` at the end of their original duration according to the SQL clock; stopping does not rewrite these intervals. A new start uses another UUID.
- After the stop ACK, the displayed UUID, ignition outline and cells remain. The current-fire lookup runs again to confirm idle, then the banner shows the ended simulation with `Burning` at zero. The map snapshot and the `Burned` count still follow the stored intervals. A late response for the previous fire must not replace its successor.
- Leaving or cancelling picking leaves the runner operating. Hiding the **Fire** layer hides the cells; it does not stop the fire.

## Clearing displayed results

- **Clear** appears in the bottom-left status pill after a confirmed `idle`, including natural completion. It is unavailable while current status is unknown or a lookup fails.
- `clearFire(simulationId)` is a local UI action: it removes the targeted display's UUID, cells, ignition outline and status pill without a stop/delete HTTP request. The UUID guard prevents a stale action from clearing a newer fire.
- Sensor and alert selection, telemetry, alerts and combustion history are preserved. Once idle, a new start does not require **Clear**; its confirmed ACK replaces the previous displayed fire.

## Simulation indicator

- A violet status pill at the bottom left of the map identifies the simulation. **Simulation details** expands upward at the same width to show elapsed time, burning/burned/total cell counts and affected territory percentage. During an active simulation it also shows the weather snapshot. See [frontend polling](FIRE-COMBUSTIONS.md#frontend-polling). A violet frame drawn over the whole map marks simulated content without changing the canvas dimensions or pushing the layout.
- **SIMULATION IN PROGRESS** explicitly labels the fire as simulated. The **End simulation** action above the map asks for confirmation before sending the command.
- After confirmed idle, whether stopped or naturally completed, **SIMULATION ENDED — Simulated results displayed** remains visible with **Clear** while results are shown. Clearing completed results removes this indicator; hiding the Fire layer does not.
- A failed current-fire lookup retains the simulation label and reports unavailable status rather than claiming completion or offering **Clear**.

## Map

- Red: `burning`; brown-grey: `burned`; yellow outline: confirmed ignition cell.
- The outline uses snapshot geometry only when the snapshot belongs to the selected fire and contains that cell. The ACK adds no optimistic cell.
- The first cell in the array is not necessarily the ignition cell. An ignition cell already marked `burned` keeps that state.
- The fire cells and ignition outline follow the **Fire** layer toggle; the **Layers** panel keeps the fire section, and the simulation status stays visible, while the layer is hidden. Initial loading, errors without an available state and empty snapshots are reported. Existing polling handles last-known state retention and recovery.

## Integration with US-11

`App` passes `showStartedFire` to `SensorMap.onFireStarted(response)`. The ignition confirmation calls this callback after a valid API response from backend #83: the UUID and cell identifier are retained together, then the viewer loads the corresponding snapshot. The selection preview is removed after confirmation; the visible fire comes from the snapshot.

Tests verify this handoff and the flow from picking to state retrieval and rendering using simulated HTTP responses, without starting a fire in the development database. Full manual validation then uses the actual API and Fire Runner processes.
