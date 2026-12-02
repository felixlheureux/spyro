# Setup

How to install and run the project on a fresh machine (macOS, Linux, or Windows with WSL).

## 1. Prerequisites

| Tool   | Version        | Purpose                           |
| :----- | :------------- | :-------------------------------- |
| Git    | recent         | Clone the repository              |
| nvm    | recent         | Install the right Node.js version |
| Docker | Docker Desktop | Run the database                  |

### Git

Check that it is installed:

```bash
git --version
```

### nvm (Node.js)

Install nvm by following [the official instructions](https://github.com/nvm-sh/nvm#installing-and-updating), then reopen your terminal.

Check:

```bash
nvm --version
```

### Docker

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it.

Check that Docker is running:

```bash
docker info
```

## 2. Installation

Run all commands from the repository root.

```bash
# 1. Clone the repository
git clone https://github.com/felixlheureux/spyro.git
cd spyro

# 2. Install and use Node.js 24 (version read from .nvmrc)
nvm install
nvm use

# 3. Enable pnpm (ships with Node.js; the project pins the version)
corepack enable

# 4. Install project dependencies
pnpm install

# 5. Create the local configuration file
cp .env.example .env

```

Phone calls are optional: without Twilio credentials everything else works. See [phone calls](LOCAL_DEVELOPMENT.md#phone-calls).

## 3. Run the project

Docker Desktop must be running.

```bash
pnpm dev
```

Then open <http://localhost:3000>.

Startup applies migrations, creates the sensor fleet only if its table is empty and prepares the current fire grid. Existing data is preserved. `pnpm db:prepare` runs this preparation separately after migrations; `pnpm setup` remains an explicit sensor/telemetry reset.

Stop with `Ctrl+C`.

## 4. Useful commands

| Command         | Effect                                    |
| :-------------- | :---------------------------------------- |
| `pnpm dev`      | Runs the whole application                |
| `pnpm db:reset` | Resets the database with the initial data |
| `pnpm test`     | Runs the tests                            |

## 5. Common problems

- **`nvm: command not found`**: reopen your terminal after installing nvm.
- **`pnpm: command not found`**: run `corepack enable` again after `nvm use`.
- **Database connection error**: make sure Docker Desktop is running, then restart `pnpm dev`.
- **Port 3000, 8080 or 5432 already in use**: close the application using that port.
