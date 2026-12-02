import { execSync } from 'node:child_process';
import net from 'node:net';

console.log('🩺 Running environment doctor...\n');

let hasErrors = false;

// 1. Check Node.js
const nodeVersion = process.version;
const majorNode = parseInt(nodeVersion.slice(1).split('.')[0], 10);
if (majorNode >= 22) {
  console.log(`✅ Node.js version: ${nodeVersion} (compatible)`);
} else {
  console.error(`❌ Node.js version ${nodeVersion} is older than required Node 22/24 LTS.`);
  hasErrors = true;
}

// 2. Check pnpm
try {
  const pnpmVersion = execSync('pnpm -v', { encoding: 'utf8' }).trim();
  console.log(`✅ pnpm version: ${pnpmVersion}`);
} catch {
  console.error('❌ pnpm is not available on PATH.');
  hasErrors = true;
}

// 3. Check Docker
try {
  const dockerVersion = execSync('docker -v', { encoding: 'utf8' }).trim();
  console.log(`✅ Docker: ${dockerVersion}`);
} catch {
  console.error('❌ Docker is not running or not available on PATH.');
  hasErrors = true;
}

// 4. Check Port 5432 (PostgreSQL)
const socket = new net.Socket();
socket.setTimeout(1500);

socket
  .on('connect', () => {
    console.log('✅ PostgreSQL/PostGIS is reachable on port 5432.');
    socket.destroy();
    finish();
  })
  .on('timeout', () => {
    console.log('⚠️  Port 5432 is not responding (run `pnpm infra:up` to start PostGIS).');
    socket.destroy();
    finish();
  })
  .on('error', () => {
    console.log(
      '⚠️  PostgreSQL is not reachable on port 5432 (run `pnpm infra:up` to start PostGIS).',
    );
    socket.destroy();
    finish();
  });

socket.connect(5432, '127.0.0.1');

function finish() {
  console.log('');
  if (hasErrors) {
    console.error('❌ Doctor check failed with errors.');
    process.exit(1);
  } else {
    console.log('✨ All system requirements satisfied!');
    process.exit(0);
  }
}
