import { spawnSync, execSync } from 'node:child_process';

console.log('💥 Nuking database and volumes...');

// 1. Tear down containers and volumes
spawnSync('docker', ['compose', '-f', 'docker/compose.yaml', 'down', '-v', '--remove-orphans'], {
  stdio: 'inherit',
});

// 2. Start container fresh
console.log('🚀 Starting fresh PostGIS container...');
spawnSync('docker', ['compose', '-f', 'docker/compose.yaml', 'up', '-d'], {
  stdio: 'inherit',
});

// 3. Wait for PostgreSQL readiness
console.log('⏳ Waiting for PostgreSQL to be ready...');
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
  console.error('❌ Database failed to become ready in time.');
  process.exit(1);
}

// Extra 1s grace period for socket settling
execSync('sleep 1');

console.log('✅ PostgreSQL is ready.');

// 4. Run migrations
console.log('📦 Running migrations...');
const migrateRes = spawnSync('pnpm', ['db:migrate'], { stdio: 'inherit' });
if (migrateRes.status !== 0) {
  console.error('❌ Migration failed.');
  process.exit(1);
}

// 5. Run seed
console.log('🌱 Seeding database...');
const seedRes = spawnSync('pnpm', ['db:seed'], { stdio: 'inherit' });
if (seedRes.status !== 0) {
  console.error('❌ Seeding failed.');
  process.exit(1);
}

console.log('✨ Database nuked, migrated, and seeded successfully!');
