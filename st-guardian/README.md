# ST-Guardian

Lightweight Node.js sidecar service for Sprout Track. Acts as a reverse proxy, health monitor, maintenance page server, and update orchestrator.

## Quick Start

### Systemd Installation (recommended for production)

```bash
sudo bash st-guardian-setup.sh
```

The setup script will prompt for configuration and install st-guardian as a systemd service.

### Manual / Development

```bash
cd st-guardian
npm install
ST_GUARDIAN_KEY=your-secret-key ST_APP_DIR=/path/to/sprout-track node index.js
```

## How It Works

- Listens on port 3001 (configurable) and proxies all requests to the Next.js app on port 3000
- Guardian's own routes (`/status`, `/uptime`, `/health`, `/maintenance`, `/update`, `/logs`) are intercepted before reaching the proxy
- In maintenance mode, a branded status page is served instead of proxying
- Health checks ping the app periodically; if it goes down, guardian attempts automatic restart
- Stopping or restarting guardian leaves the app running; it only stops proxying to it
- Docker-aware: when running in Docker, update/restart/log features are disabled (proxy + maintenance only)
- Can run on a different machine than the app (see [Remote Mode](#remote-mode)) so outages of the app server itself are measured
- `/status` is the public status page with a 60-day uptime history. Days are bucketed in the viewer's timezone, and each failed health check counts as one health interval of downtime

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `ST_GUARDIAN_PORT` | `3001` | Port guardian listens on |
| `ST_APP_HOST` | `127.0.0.1` | Host the app runs on: a hostname, IPv4 or IPv6 address. Any non-loopback value enables [Remote Mode](#remote-mode) |
| `ST_APP_PORT` | `3000` | Port the Next.js app runs on |
| `ST_GUARDIAN_KEY` | *(required)* | API key for authenticated management endpoints |
| `ST_HEALTH_INTERVAL` | `30000` | Health check interval in milliseconds |
| `ST_SCRIPTS_DIR` | `./scripts` | Path to Sprout Track scripts directory |
| `ST_APP_DIR` | `.` | Path to the Sprout Track installation |
| `ST_LOG_BUFFER` | `500` | Max log lines retained for `/logs` and update output |

## API Reference

### Public Endpoints

**GET /status**

The public status page (HTML): current state, 60-day uptime history, and recent incidents. Its data comes from `GET /status/data?tz=<minutes east of UTC>`.

**GET /uptime**
```bash
curl http://localhost:3001/uptime
```
Returns: `{ "status": "up|down|maintenance", "version": "...", "guardianVersion": "1.1.0", "uptime": 3600, "dockerMode": false, "remoteMode": false }`

**GET /health**
```bash
curl http://localhost:3001/health
```
Returns 200 `{"status":"healthy"}` or 503 `{"status":"unhealthy"}`

### Authenticated Endpoints

Pass the key as a query parameter or header:

```bash
# Query parameter
curl -X POST "http://localhost:3001/maintenance?key=YOUR_KEY"

# Header
curl -X POST http://localhost:3001/maintenance -H "X-Guardian-Key: YOUR_KEY"
```

**POST /maintenance** — Enable maintenance mode
```bash
curl -X POST "http://localhost:3001/maintenance?key=KEY" \
  -H "Content-Type: application/json" \
  -d '{"message": "Updating to v2.0..."}'
```

**DELETE /maintenance** — Disable maintenance mode
```bash
curl -X DELETE "http://localhost:3001/maintenance?key=KEY"
```

**POST /update** — Trigger deployment
```bash
curl -X POST "http://localhost:3001/update?key=KEY"
```
Returns 202 with `{"pollUrl": "/update/status"}`. Automatically enters maintenance mode, runs `deployment.sh`, and exits maintenance when the app is healthy.

**GET /update/status** — Check update progress
```bash
curl "http://localhost:3001/update/status?key=KEY"
```

**GET /logs** — Read application logs
```bash
curl "http://localhost:3001/logs?key=KEY&lines=50"
```

## Docker Mode

When `/.dockerenv` is detected, the following endpoints return 403:
- `POST /update`
- `GET /logs`

Auto-restart and process management are also disabled. Guardian operates as a proxy and maintenance page server only.

## Remote Mode

A guardian on the same machine as the app cannot see that machine going down: it stops recording along with it, so reboots and host outages never reach the uptime page. Run guardian on a second machine to measure them.

Set `ST_APP_HOST` to the app server's address (the setup script asks for it). Only the `st-guardian` folder is needed on the monitoring machine, not the whole app.

`ST_APP_HOST` takes a hostname (`app-server`, `app.example.com`), an IPv4 address (`10.0.0.5`), or an IPv6 address with or without brackets (`fd00::5`, `[fd00::5]`). Case and surrounding spaces are ignored. It is the host only: a scheme, port, or path (`http://10.0.0.5`, `10.0.0.5:3000`) is rejected and guardian exits at startup with an error naming `ST_APP_HOST`; the port goes in `ST_APP_PORT`.

`localhost`, anything in `127.0.0.0/8`, `::1`, `::ffff:127.0.0.1`, `0.0.0.0` and `::` mean this machine. Everything else is remote, including this machine's own LAN address: guardian does not try to recognize it, so use a loopback address for a same-machine install.

In remote mode guardian proxies, health checks, records uptime, and serves the maintenance page, but like Docker mode it does not auto-restart the app and `POST /update` and `GET /logs` return 403, because it has no access to the app's scripts or journal. To keep in-app updates and auto-restart, leave a local guardian running on the app server and point the remote one at it:

```
reverse proxy -> remote guardian (ST_APP_HOST=<app server>, ST_APP_PORT=3001) -> local guardian :3001 -> app :3000
```

The app keeps talking to its local guardian on `127.0.0.1`, so nothing changes in the app's `.env`.

**Security:** guardian listens on all interfaces, and in this layout the app server's guardian port (3001) has to be reachable from the monitoring machine over plain HTTP. Its update, logs, and maintenance endpoints are protected only by the guardian key. Restrict that port to the monitoring machine with a firewall, or carry it over a private link or tunnel (WireGuard, Tailscale, SSH).

## Uninstall

```bash
sudo bash st-guardian-setup.sh --uninstall
```

This stops the service, removes the systemd unit, and cleans up the sudoers configuration.

## Troubleshooting

- **"Invalid ST_APP_HOST"** — Use a bare hostname or IP address; put the port in `ST_APP_PORT`
- **"ST_GUARDIAN_KEY not configured"** — Set the `ST_GUARDIAN_KEY` environment variable
- **"SERVICE_NAME not found"** — Ensure the Sprout Track `.env` file has `SERVICE_NAME="your-service"`
- **Logs endpoint returns errors** — The user running guardian needs to be in the `systemd-journal` group
- **Service management fails** — Check that `/etc/sudoers.d/st-guardian` exists and grants the correct permissions

## Release Notes

### 1.1.0

- Added remote mode: set `ST_APP_HOST` to run guardian on a different machine than the app, so outages of the app server itself show up in the uptime history
- **Breaking:** `/status` and `/uptime` have swapped. `/status` is now the status page (HTML) and `/uptime` is the JSON summary
- Stopping or restarting guardian no longer stops the app
- Status page fixes: days follow the viewer's timezone, a single failed health check counts as one interval of downtime instead of 0s, and a window with any downtime never rounds up to 100%
- The in-app Update button keeps working while a guardian 1.0.0 is still running, instead of disappearing until guardian is restarted
- `ST_APP_HOST` is now checked at startup and in the setup script: `[::1]` no longer crash-loops guardian, and loopback spellings such as `LOCALHOST`, `127.0.0.2` or `0.0.0.0` no longer switch a same-machine install into remote mode

**Upgrading from 1.0.0:** anything polling guardian's old paths (uptime monitors, dashboards, scripts) needs updating. JSON that used to come from `/status` is now at `/uptime`, and the page that used to be at `/uptime` is now at `/status`.
