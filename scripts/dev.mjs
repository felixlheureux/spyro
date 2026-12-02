import { spawn, spawnSync, execSync } from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';

const colors = {
  reset: '\x1b[0m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  gray: '\x1b[90m',
  red: '\x1b[31m',
  bold: '\x1b[1m',
};

function logSys(msg) {
  console.log(`${colors.gray}[SYS]   ${msg}${colors.reset}`);
}

const logsDir = path.resolve('logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

// Subsystem definitions
const SUBSYSTEMS = {
  api: {
    key: 'api',
    name: 'API',
    prefix: '[API]',
    color: colors.cyan,
    command: 'pnpm',
    args: ['dev:api'],
    file: 'api.log',
    num: '1',
  },
  web: {
    key: 'web',
    name: 'WEB',
    prefix: '[WEB]',
    color: colors.magenta,
    command: 'pnpm',
    args: ['dev:web'],
    file: 'web.log',
    num: '2',
  },
  iot: {
    key: 'iot',
    name: 'IOT',
    prefix: '[IOT]',
    color: colors.green,
    command: 'pnpm',
    args: ['dev:worker'],
    file: 'iot.log',
    num: '3',
  },
  fire: {
    key: 'fire',
    name: 'FIRE',
    prefix: '[FIRE]',
    color: colors.yellow,
    command: 'pnpm',
    args: ['dev:fire'],
    file: 'fire.log',
    num: '4',
  },
};

const SERVICE_ALIASES = {
  api: 'api',
  web: 'web',
  frontend: 'web',
  iot: 'iot',
  worker: 'iot',
  fire: 'fire',
  runner: 'fire',
};

// Parse command line arguments for initial display filter
const rawArgs = process.argv.slice(2);
let visibleServices = {
  api: true,
  web: true,
  iot: true,
  fire: true,
};

const positiveFilters = new Set();
const negativeFilters = new Set();

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === '--help' || arg === '-h') {
    console.log(`
Wildfire Dev Stack Runner

Usage:
  pnpm dev                     Run all services with all logs visible
  pnpm dev --api               Run all services, only display API logs
  pnpm dev --show api,fire     Run all services, display API and Fire logs
  pnpm dev --mute iot          Run all services, mute noisy IoT logs
  pnpm dev --no-iot            Alias to mute IoT logs

Interactive Shortcuts (while running):
  1: Toggle API logs
  2: Toggle WEB logs
  3: Toggle IOT logs
  4: Toggle FIRE logs
  a: Show all logs
  m: Mute all logs
  c: Clear terminal screen
  ?: Show keyboard shortcuts
  q / Ctrl+C: Quit
`);
    process.exit(0);
  }

  // Direct flags: --api, --web, --iot, --fire, --worker
  const matchDirect = arg.match(/^--(api|web|frontend|iot|worker|fire|runner)$/);
  if (matchDirect) {
    const mapped = SERVICE_ALIASES[matchDirect[1]];
    if (mapped) positiveFilters.add(mapped);
    continue;
  }

  // Exclusion flags: --no-api, --no-iot, etc.
  const matchNo = arg.match(/^--no-(api|web|frontend|iot|worker|fire|runner)$/);
  if (matchNo) {
    const mapped = SERVICE_ALIASES[matchNo[1]];
    if (mapped) negativeFilters.add(mapped);
    continue;
  }

  // Explicit inclusion flags: --show, --logs, --filter
  const matchShow = arg.match(/^--(show|logs|filter)(?:=(.*))?$/);
  if (matchShow) {
    const val = matchShow[2] !== undefined ? matchShow[2] : rawArgs[++i] || '';
    for (const item of val.split(',')) {
      const trimmed = item.trim().toLowerCase();
      const mapped = SERVICE_ALIASES[trimmed];
      if (mapped) positiveFilters.add(mapped);
    }
    continue;
  }

  // Explicit mute flags: --mute, --hide
  const matchMute = arg.match(/^--(mute|hide)(?:=(.*))?$/);
  if (matchMute) {
    const val = matchMute[2] !== undefined ? matchMute[2] : rawArgs[++i] || '';
    for (const item of val.split(',')) {
      const trimmed = item.trim().toLowerCase();
      const mapped = SERVICE_ALIASES[trimmed];
      if (mapped) negativeFilters.add(mapped);
    }
    continue;
  }
}

if (positiveFilters.size > 0) {
  visibleServices = {
    api: positiveFilters.has('api'),
    web: positiveFilters.has('web'),
    iot: positiveFilters.has('iot'),
    fire: positiveFilters.has('fire'),
  };
} else if (negativeFilters.size > 0) {
  for (const muted of negativeFilters) {
    visibleServices[muted] = false;
  }
}

logSys('Starting Wildfire Monitoring Platform development stack...');

// 1. Start PostGIS in Docker
logSys('Ensuring PostGIS container is running...');
spawnSync('docker', ['compose', '-f', 'docker/compose.yaml', 'up', '-d'], {
  stdio: 'ignore',
});

// 2. Wait for DB health
logSys('Waiting for PostgreSQL/PostGIS readiness...');
let isDbReady = false;
for (let i = 0; i < 30; i++) {
  try {
    const res = spawnSync('docker', [
      'compose',
      '-f',
      'docker/compose.yaml',
      'exec',
      '-T',
      'db',
      'pg_isready',
      '-U',
      'spyro',
      '-d',
      'spyro',
    ]);
    if (res.status === 0) {
      isDbReady = true;
      break;
    }
  } catch {
    // Retry
  }
  execSync('sleep 1');
}

if (!isDbReady) {
  console.error(
    `${colors.red}[SYS]   Database failed to become healthy. Run pnpm infra:logs for details.${colors.reset}`,
  );
  process.exit(1);
}

logSys('Database is healthy.');

// 3. Run migrations
logSys('Applying database migrations...');
const migrateRes = spawnSync('pnpm', ['db:migrate'], { stdio: 'pipe', encoding: 'utf-8' });
if (migrateRes.status !== 0) {
  console.error(
    `${colors.red}[SYS]   Migrations failed:${colors.reset}\n${migrateRes.stderr || migrateRes.stdout}`,
  );
  process.exit(1);
}
logSys('Migrations up to date.');

// Prepare once before any worker can observe an empty fleet or grid.
logSys('Preparing missing development data...');
const prepareRes = spawnSync('pnpm', ['db:prepare'], { stdio: 'inherit' });
if (prepareRes.status !== 0) {
  console.error(
    `${colors.red}[SYS]   Development data preparation failed; services were not started.${colors.reset}`,
  );
  process.exit(1);
}

// 4. Start subsystems
const children = [];
const logStreams = [];

function spawnSubsystem(config) {
  const { key, prefix, color, command, args, file } = config;
  const child = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '1' },
  });

  const logFilePath = path.join(logsDir, file);
  const logStream = fs.createWriteStream(logFilePath, { flags: 'w' });
  logStreams.push(logStream);

  const formattedPrefix = `${color}${prefix.padEnd(8)}${colors.reset}`;

  const rlOut = readline.createInterface({ input: child.stdout });
  rlOut.on('line', (line) => {
    logStream.write(line + '\n');
    if (visibleServices[key]) {
      console.log(`${formattedPrefix} ${line}`);
    }
  });

  const rlErr = readline.createInterface({ input: child.stderr });
  rlErr.on('line', (line) => {
    logStream.write(`[ERR] ${line}\n`);
    if (visibleServices[key]) {
      console.error(`${formattedPrefix} ${line}`);
    }
  });

  child.on('close', (code) => {
    if (code !== 0 && code !== null) {
      const exitMsg = `Process exited with code ${code}`;
      logStream.write(`[ERR] ${exitMsg}\n`);
      if (visibleServices[key]) {
        console.log(`${formattedPrefix} ${exitMsg}`);
      }
    }
  });

  children.push(child);
  return child;
}

logSys('Launching API, Frontend, IoT Worker, and Fire Runner...');

spawnSubsystem(SUBSYSTEMS.api);
spawnSubsystem(SUBSYSTEMS.web);
spawnSubsystem(SUBSYSTEMS.iot);
spawnSubsystem(SUBSYSTEMS.fire);

function getStatusBadge(svc) {
  const isVisible = visibleServices[svc.key];
  const color = isVisible ? colors.green : colors.gray;
  const status = isVisible ? 'ON' : 'MUTED';
  return `[${svc.num}:${svc.name} ${color}${status}${colors.reset}]`;
}

function printStatus() {
  const badges = [
    getStatusBadge(SUBSYSTEMS.api),
    getStatusBadge(SUBSYSTEMS.web),
    getStatusBadge(SUBSYSTEMS.iot),
    getStatusBadge(SUBSYSTEMS.fire),
  ].join(' ');
  logSys(`Active streams: ${badges}`);
}

function toggleService(key) {
  const svc = SUBSYSTEMS[key];
  if (!svc) return;
  visibleServices[key] = !visibleServices[key];
  const state = visibleServices[key]
    ? `${colors.green}SHOWING${colors.reset}`
    : `${colors.yellow}MUTED${colors.reset} (still running in background; logged to logs/${svc.file})`;
  logSys(`${svc.name} stream is now ${state}`);
  printStatus();
}

function toggleAll() {
  const anyMuted = Object.values(visibleServices).some((v) => !v);
  for (const k of Object.keys(visibleServices)) {
    visibleServices[k] = anyMuted;
  }
  logSys(anyMuted ? 'All log streams enabled.' : 'All log streams muted.');
  printStatus();
}

function muteAll() {
  for (const k of Object.keys(visibleServices)) {
    visibleServices[k] = false;
  }
  logSys('All log streams muted (use "a" or [1-4] to restore).');
  printStatus();
}

function printHelp() {
  logSys('Keyboard Shortcuts:');
  console.log(`  ${colors.cyan}1${colors.reset}: Toggle API logs`);
  console.log(`  ${colors.cyan}2${colors.reset}: Toggle WEB logs`);
  console.log(`  ${colors.cyan}3${colors.reset}: Toggle IOT logs`);
  console.log(`  ${colors.cyan}4${colors.reset}: Toggle FIRE logs`);
  console.log(`  ${colors.cyan}a${colors.reset}: Show all logs`);
  console.log(`  ${colors.cyan}m${colors.reset}: Mute all logs`);
  console.log(`  ${colors.cyan}c${colors.reset}: Clear screen`);
  console.log(
    `  ${colors.cyan}q${colors.reset} or ${colors.cyan}Ctrl+C${colors.reset}: Quit all services`,
  );
  console.log(`  ${colors.cyan}?${colors.reset}: Show this help`);
}

printStatus();
logSys(
  'Interactive keys: [1-4] toggle stream, [a] all, [m] mute all, [c] clear, [?] help, [q] quit',
);
logSys('All individual service logs are also written to logs/*.log');

// Setup interactive keyboard handling if terminal is a TTY
if (process.stdin.isTTY) {
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();

  process.stdin.on('keypress', (str, key) => {
    if (!key) return;
    if ((key.ctrl && key.name === 'c') || key.name === 'q' || str === '\u0003') {
      cleanup();
      return;
    }

    if (key.name === '1') toggleService('api');
    else if (key.name === '2') toggleService('web');
    else if (key.name === '3') toggleService('iot');
    else if (key.name === '4') toggleService('fire');
    else if (key.name === 'a') toggleAll();
    else if (key.name === 'm') muteAll();
    else if (key.name === 'c') {
      console.clear();
      printStatus();
    } else if (key.name === 'h' || str === '?') {
      printHelp();
    }
  });
}

// Handle graceful shutdown
let isShuttingDown = false;
function cleanup() {
  if (isShuttingDown) return;
  isShuttingDown = true;

  if (process.stdin.isTTY) {
    try {
      process.stdin.setRawMode(false);
      process.stdin.pause();
    } catch {
      // Ignore
    }
  }

  logSys('Stopping all services...');
  for (const child of children) {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore
    }
  }

  for (const stream of logStreams) {
    try {
      stream.end();
    } catch {
      // Ignore
    }
  }

  setTimeout(() => {
    for (const child of children) {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore
      }
    }
    logSys('All services stopped. Docker PostGIS remains running.');
    process.exit(0);
  }, 1000).unref();
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
