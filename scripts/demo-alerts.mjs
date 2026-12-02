// US-08 demo: sends telemetry through the real API to trigger every alert case,
// so the web notifications and the sensor colors on the map can be checked.
//
// Requirements: `pnpm dev` running for at least 1 minute. Temperature and humidity
// gaps need 60 readings in the sensor's 5-minute average. A single signal stops at
// warning; critical needs two signals at warning or above, or more than 45 °C.
//
// Usage:
//   pnpm demo:alerts          full scenario (resolves open alerts first)
//   pnpm demo:alerts reset    resolves every open alert

const API = 'http://localhost:8080/api';
const PAUSE_SECONDS = 4;

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function request(method, path, body) {
  const response = await fetch(API + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    throw new Error(`${method} ${path} → ${response.status} ${await response.text()}`);
  }
  return response.json();
}

// Resolves in batches of at most 500, the API limit.
async function resolveAlerts(alerts) {
  for (let start = 0; start < alerts.length; start += 500) {
    const alertIds = alerts.slice(start, start + 500).map((alert) => alert.id);
    await request('POST', '/alerts/resolve', { alertIds });
  }
}

async function resetAlerts() {
  const alerts = await request('GET', '/alerts');
  await resolveAlerts(alerts);
  console.log(`${alerts.length} open alert(s) resolved.`);
}

// Active sensors whose latest reading has both a temperature and a humidity.
async function pickSensors(count) {
  const sensors = (await request('GET', '/sensors')).filter((sensor) => !sensor.disabledAt);
  const picked = [];
  for (const sensor of sensors) {
    const latest = await request('GET', `/sensors/${sensor.id}/telemetry/latest`).catch(() => null);
    if (latest?.temperature != null && latest?.humidity != null) picked.push({ ...sensor, latest });
    if (picked.length === count) return picked;
  }
  throw new Error(`Only ${picked.length} usable sensor(s) found. Is the IoT worker running?`);
}

// Sends a normal reading for the sensor, with some values replaced.
async function send(sensor, overrides, label) {
  const { latest } = sensor;
  const reading = {
    sensorId: sensor.id,
    observedAt: new Date().toISOString(),
    temperature: latest.temperature,
    humidity: latest.humidity,
    windSpeed: latest.windSpeed,
    windDirection: latest.windDirection,
    smoke: 0,
    battery: latest.battery,
    ...overrides,
  };
  await request('POST', '/telemetry/batch', { items: [reading] });
  console.log(`  ${sensor.code} → ${label}`);
}

// Gaps from the sensor's 5-minute average, in the middle of each level to keep a margin:
// temperature +3 / +6 / +10 °C and humidity −10 / −15 / −20 points.
const SEVERITIES = [
  { name: 'info', temperature: 4.5, humidity: 12.5, smoke: 40 },
  { name: 'warning', temperature: 8, humidity: 17.5, smoke: 60 },
];
const FIRE = { temperature: 12, humidity: 25, smoke: 160 };

const raised = (sensor, gap) => sensor.latest.temperature + gap;
const lowered = (sensor, points) => Math.max(0, sensor.latest.humidity - points);

async function step(title) {
  await sleep(PAUSE_SECONDS);
  console.log(`\n${title}`);
}

async function demo() {
  await resetAlerts();
  // 6 sensors for the type × severity matrix, then fire signature, absolute threshold, lifecycle.
  const sensors = await pickSensors(9);
  const matrix = sensors.slice(0, 6);
  const [fire, absolute, lifecycle] = sensors.slice(6);
  console.log(`Sensors used: ${sensors.map((sensor) => sensor.code).join(', ')}`);

  await step('1. A single signal at info and warning, each on its own sensor');
  for (const [index, severity] of SEVERITIES.entries()) {
    const [smoke, temperature, humidity] = [matrix[index], matrix[index + 2], matrix[index + 4]];
    await send(
      smoke,
      { smoke: severity.smoke },
      `smoke ${severity.smoke} µg/m³ (${severity.name})`,
    );
    await send(
      temperature,
      { temperature: raised(temperature, severity.temperature) },
      `temperature +${severity.temperature} °C (${severity.name})`,
    );
    await send(
      humidity,
      { humidity: lowered(humidity, severity.humidity) },
      `humidity −${severity.humidity} points (${severity.name})`,
    );
  }

  await step('2. Fire signature: heat, dryness and smoke together are corroborated (3 × critical)');
  await send(
    fire,
    {
      temperature: raised(fire, FIRE.temperature),
      humidity: lowered(fire, FIRE.humidity),
      smoke: FIRE.smoke,
    },
    `+${FIRE.temperature} °C, −${FIRE.humidity} points, smoke ${FIRE.smoke} µg/m³`,
  );

  await step('3. Absolute threshold: above 45 °C is critical on its own');
  await send(absolute, { temperature: 50 }, '50 °C (critical)');

  await step('4. Lifecycle: the same smoke alert escalates, critical only once corroborated');
  await send(lifecycle, { smoke: 40 }, 'smoke 40 µg/m³ (info)');
  await sleep(PAUSE_SECONDS);
  await send(lifecycle, { smoke: 60 }, 'smoke 60 µg/m³ (warning, same alert escalates)');
  await sleep(PAUSE_SECONDS);
  await send(lifecycle, { smoke: 160 }, 'smoke 160 µg/m³ alone (stays warning: no corroboration)');
  await sleep(PAUSE_SECONDS);
  await send(
    lifecycle,
    { smoke: 160, temperature: raised(lifecycle, SEVERITIES[1].temperature) },
    'smoke 160 µg/m³ + temperature warning (smoke escalates to critical)',
  );

  await step('5. Same anomaly again: no new notification (the alert is extended)');
  await send(lifecycle, { smoke: 160 }, 'smoke 160 µg/m³ (already open)');

  await step('6. Lower severity: no notification (severity never decreases)');
  await send(lifecycle, { smoke: 40 }, 'smoke 40 µg/m³ (info)');

  await step(`7. Resolution: ${lifecycle.code}'s alerts are resolved`);
  const lifecycleAlerts = (await request('GET', '/alerts')).filter(
    (alert) => alert.sensorId === lifecycle.id,
  );
  await resolveAlerts(lifecycleAlerts);
  console.log(`  ${lifecycle.code} → notifications closed, sensor back to normal`);

  const open = await request('GET', '/alerts');
  console.log(
    `\nDone: ${open.length} open alerts on ${new Set(open.map((a) => a.sensorId)).size} sensors.`,
  );
  console.log('Check the Alerts tab, the map colours and the legend counts.');
  console.log(
    'If temperature or humidity alerts are missing, wait 1 minute for the average and run again.',
  );
  console.log('Start over: pnpm demo:alerts reset');
}

try {
  await (process.argv[2] === 'reset' ? resetAlerts() : demo());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
