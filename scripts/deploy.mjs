// Runs Docker Compose for the self-hosted deployment against the server's Docker
// over SSH: images build on the server, so no registry or clone is needed there.
// Usage: node scripts/deploy.mjs <compose arguments>, e.g. `up`, `ps`, `logs -f`.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const envFile = 'docker/.env';
const compose = ['compose', '-f', 'docker/compose.prod.yaml', '--env-file', envFile];

let target;
try {
  target = parseEnv(readFileSync(envFile, 'utf8')).DEPLOY_SSH;
} catch {
  fail(`Missing ${envFile}. Copy docker/.env.example and fill it in.`);
}
if (!target) fail(`Set DEPLOY_SSH in ${envFile} (e.g. user@192.168.1.50).`);

const env = { ...process.env, DOCKER_HOST: `ssh://${target}` };
const args = process.argv.slice(2);

function docker(dockerArgs) {
  const { status, error } = spawnSync('docker', [...compose, ...dockerArgs], {
    stdio: 'inherit',
    env,
  });
  if (error) fail(error.message);
  if (status !== 0) process.exit(status ?? 1);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (args[0] === 'up') {
  // Refresh pulled images (database, cloudflared); app images are rebuilt below.
  docker(['pull', '--ignore-buildable']);
  docker(['up', '-d', '--build', '--remove-orphans', ...args.slice(1)]);
  docker(['ps']);
} else {
  docker(args);
}
