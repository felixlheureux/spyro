# Deployment (self-hosted)

Side project, outside the sprints: the whole stack on one Linux VM, served through a Cloudflare Tunnel. Local development is unchanged.

```text
browser → Cloudflare (HTTPS) → tunnel → cloudflared → caddy (web app, /api) → api
                                                       db · migrate · fire-runner · iot-worker · reset
```

- `pnpm deploy:up` runs on your machine and drives the VM's Docker over SSH. Images build on the VM: no registry, no clone there.
- No port opened on the VM or the router; Cloudflare provides HTTPS and the DNS record.
- Public demo: no login. Anyone with the URL can use it, so phone calls stay disabled (`TWILIO_*` empty).
- Every midnight (Quebec time): an active fire is stopped; telemetry, alerts, fire and call history are cleared; sensors are re-enabled. Fleet and grid are kept.

## 1. VM (once)

amd64 Linux VM with internet access.

```bash
# On the VM
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # then log out and back in

# On your machine
ssh-copy-id user@<vm-ip>
ssh user@<vm-ip> docker info    # must work without a password
```

Your machine needs Docker (CLI) and this repository.

## 2. Cloudflare (once)

Requires a domain whose DNS is managed by Cloudflare.

1. Zero Trust dashboard → **Networks → Tunnels → Create a tunnel** → **Cloudflared** → name it (e.g. `spyro`).
2. Environment **Docker**: copy the token (the long string after `--token`). Do not run the command.
3. **Public hostname** (or **Published application routes**): subdomain `spyro`, your domain, service type **HTTP**, URL `caddy:80`. Save.

Cloudflare creates the DNS record. The tunnel shows **Healthy** after the first deploy.

## 3. Config (once)

```bash
cp docker/.env.example docker/.env
```

Fill in `docker/.env` (git-ignored, stays on your machine):

| Variable                  | Value                                 |
| :------------------------ | :------------------------------------ |
| `DEPLOY_SSH`              | `user@<vm-ip>`                        |
| `POSTGRES_PASSWORD`       | `openssl rand -hex 24`                |
| `CLOUDFLARE_TUNNEL_TOKEN` | token from step 2                     |
| `TWILIO_*`                | keep empty (public demo)              |
| `VITE_MAP_STYLE_URL`      | optional; empty = default Streets map |

Caddy needs no other configuration: `docker/Caddyfile` already serves the app and proxies `/api`.

## 4. Deploy

```bash
pnpm deploy:up
```

Deploys the current checkout: builds on the VM (first time takes a few minutes), runs migrations and data preparation, restarts what changed. Run it again after every update (`git pull` first).

| Command              | Effect                      |
| :------------------- | :-------------------------- |
| `pnpm deploy:up`     | Deploy / update             |
| `pnpm deploy:status` | Service status              |
| `pnpm deploy:logs`   | Follow logs                 |
| `pnpm deploy:down`   | Stop everything (data kept) |

Reset now instead of waiting for midnight:

```bash
node scripts/deploy.mjs run --rm reset node --import tsx src/platform/database/daily-reset.ts --now
```

## Troubleshooting

- **Cloudflare error 1033 / tunnel down**: `pnpm deploy:logs` → check `cloudflared` and the token.
- **502 from Cloudflare**: the hostname's service must be `HTTP` → `caddy:80`; check `pnpm deploy:status`.
- **`Cannot connect to the Docker daemon` over SSH**: step 1 (`ssh user@<vm-ip> docker info`).

Data lives in the `spyro_postgres-data` volume and survives deploys; `node scripts/deploy.mjs down -v` deletes it.
