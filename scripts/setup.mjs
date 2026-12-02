import { spawnSync, execSync } from 'node:child_process';

console.log('[SETUP] Ensuring PostGIS container is running...');
spawnSync('docker', ['compose', '-f', 'docker/compose.yaml', 'up', '-d'], { stdio: 'inherit' });

console.log('[SETUP] Waiting for database readiness (pg_isready)...');
let ready = false;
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
      const queryRes = spawnSync('docker', [
        'compose',
        '-f',
        'docker/compose.yaml',
        'exec',
        '-T',
        'db',
        'psql',
        '-U',
        'spyro',
        '-d',
        'spyro',
        '-c',
        'SELECT 1;',
      ]);
      if (queryRes.status === 0) {
        ready = true;
        break;
      }
    }
  } catch {
    // Retry
  }
  execSync('sleep 1');
}

if (!ready) {
  console.error('[SETUP] Database failed to become ready in time.');
  process.exit(1);
}

execSync('sleep 1');

console.log('[SETUP] Database ready. Applying migrations...');
const migrateRes = spawnSync('pnpm', ['db:migrate'], { stdio: 'inherit' });
if (migrateRes.status !== 0) {
  process.exit(migrateRes.status ?? 1);
}

console.log('[SETUP] Seeding initial fleet and telemetry...');
const seedRes = spawnSync('pnpm', ['db:seed'], { stdio: 'inherit' });
if (seedRes.status !== 0) {
  process.exit(seedRes.status ?? 1);
}

console.log('[SETUP] Initial setup complete! You can now run "pnpm dev".');
