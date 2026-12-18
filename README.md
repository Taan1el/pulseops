# PulseOps

PulseOps is a dashboard for tracking service health, declaring incidents, and following incident timelines from a single view. The published site also lets you keep your own status page in the browser and export it as a single HTML file you can host anywhere.

[![CI](https://github.com/Taan1el/pulseops/actions/workflows/ci.yml/badge.svg)](https://github.com/Taan1el/pulseops/actions/workflows/ci.yml)
[![Pages](https://github.com/Taan1el/pulseops/actions/workflows/pages.yml/badge.svg)](https://github.com/Taan1el/pulseops/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live demo:** https://taan1el.github.io/pulseops/

The site runs entirely in your browser: there is no backend behind it. Choose **Sample data** for a simulated dashboard (stored in local storage) or **Your workspace** to write your own status page (stored in IndexedDB). Nothing you enter leaves the browser.

## Screenshots

![The workspace editor: the current status sentence, publish controls, services with 90-day history strips, and the incident timeline](docs/screenshots/01-editor.png)

More screenshots: [the exported status.html page, a snapshot you can host anywhere](docs/screenshots/02-status-html.png), [the editor at phone width](docs/screenshots/03-mobile.png).

## Features

- Register services with a name, description, and criticality tier (critical, standard, internal).
- Declare incidents against a service with a title, a severity (P1 to P4), and a summary.
- Post timeline updates on an incident (investigating, identified, monitoring, resolved) with a public note.
- Automatic status transitions: declaring a P1 incident forces the service into outage, a P2 degrades it unless it is already down, and a P3 degrades it only if it was fully operational. Resolving the last active incident on a service restores it to operational.
- Live system metrics: overall SLA (the average of each service's own uptime figure), service health counts, active incident count, and resolved incident count.
- Filter services by tier and incidents by status or severity.
- A persistent error banner with a retry action when the dashboard's data fails to load. If a snapshot was already loaded, that data stays on screen with an outdated-data notice instead of disappearing.
- Keyboard support in the three modals: Escape closes the open one, and focus moves to its first field automatically.

## Your own status page

On the published site, choose **Your workspace**. You write the page by hand: PulseOps does not monitor anything, and the status you set on a service is the status it shows.

- Register services with a name, description and a status you set (operational, degraded, outage or maintenance).
- Declare an incident against a service, optionally with an earlier start time for something that already happened, then post timeline updates. Each update carries a status change, and resolving is an update too.
- The page headline, the open and recently resolved lists and a 90-day history strip per service are all derived from your incidents. A day counts from the incident's severity (P1 is an outage day, P2 to P4 are degraded days), in UTC.
- Deleting a service also deletes its incidents; the confirmation says how many. Deleting or resolving an incident is always asked about first.
- Changes are saved in this browser as you make them. If another tab changes the workspace, you are told, and a stale tab cannot overwrite the newer version.

**Export status.html** writes one self-contained file: inline CSS, no scripts, no fonts or images to fetch, and its own restrictive Content Security Policy. Publish it on any static host, or open it from disk. It is a dated snapshot and does not update itself, so export again after a change.

**Export status.json** writes an editable copy (`"schema": "pulseops.status"`, `"version": 1`) that you can import in another browser. Importing validates the whole file first, names the file and the first problem if it is rejected, and shows what will be replaced before anything is saved. The limits are 4 MiB, 100 services, 1000 incidents and 100 updates per incident. The editor reminds you how many changes you have made since your last backup.

Your work is stored unencrypted in IndexedDB in this browser, so clearing site data deletes it: keep a status.json backup. After your first save the editor asks the browser to keep the data when space runs low and tells you the answer next to the save status. If the browser refuses a write, for example because storage is full, the message says so and points to the export; what is on screen and what was saved before stay as they were. If the saved data cannot be read, the editor says so and offers to retry or clear it, without changing anything first.

The published build installs as an app and works offline after the first visit. It ships its own fonts, makes no requests to other hosts, and applies a Content Security Policy. When a new version is ready you are told, and it activates only when you choose to reload.

## Getting started

Prerequisites: Node.js 24 or later (built and tested with 24.14.1) and npm 11. No database, Docker, or other services are required.

```bash
# 1. Install dependencies for every workspace
npm install

# 2. Start the API and the dashboard together
npm run dev
```

This starts the API on [http://localhost:4000](http://localhost:4000) and the dashboard on [http://localhost:5173](http://localhost:5173). Open the dashboard URL; it proxies `/api` requests to the API for you. To run them in separate terminals instead, use `npm run dev:server` and `npm run dev:client`.

### Environment variables

Nothing needs to be set to run the app locally; these are only for overriding the defaults. Copy `server/.env.example` to `server/.env` or `client/.env.example` to `client/.env.local` if you want to change them. Both are loaded automatically (the server via Node's `--env-file-if-exists`, the client via Vite), and an exported environment variable always takes priority over the file.

| Variable | Where | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | `server/.env.example` | `4000` | Port the API listens on. |
| `DATABASE_PATH` | `server/.env.example` | `./data/pulseops.db` | Path to the SQLite database file, created automatically if missing. |
| `TRUST_PROXY` | `server/.env.example` | `0` (off) | How many reverse proxies sit in front of the server. A hop count only; `true` is refused. It decides whether `X-Forwarded-For` is believed, which the rate limits depend on. |
| `CORS_ORIGINS` | `server/.env.example` | empty (CORS off) | Comma separated origins allowed to call the API from another site, matched exactly. Not needed when the server serves the dashboard itself. |
| `LOG_LEVEL` | `server/.env.example` | `info` (`silent` in tests) | Level of the JSON logs written to stdout. |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `RATE_LIMIT_WRITE_MAX` | `server/.env.example` | `60000`, `300`, `60` | Rate limit window, requests per window per client address, and the lower budget for writes (POST, PATCH, DELETE). |
| `SHUTDOWN_TIMEOUT_MS` | `server/.env.example` | `10000` | How long to wait for open connections after SIGTERM or SIGINT before exiting anyway. |
| `VITE_API_TARGET` | `client/.env.example` | `http://localhost:4000` | Where the Vite dev server proxies `/api` requests. |

## Scripts

Run from the repository root unless noted.

| Script | What it does |
| :--- | :--- |
| `npm run dev` | Runs the API and the dashboard together. |
| `npm run dev:server` | Runs only the API, with automatic restarts on change. |
| `npm run dev:client` | Runs only the Vite dev server for the dashboard. |
| `npm run build` | Builds the server and the client for production. |
| `npm run build:pages` | Builds the client as a static, backend-free bundle for GitHub Pages: base path `/pulseops/`, the sample dashboard and the workspace editor, a service worker for offline use and a Content Security Policy. |
| `npm test` | Runs the server and client test suites. |
| `npm run lint` | Type-checks the server and the client. |

## How it works

The client is a single-page React dashboard. In normal use it talks to the Express API over `/api/*`; the API keeps its state in a SQLite database (via Node's built-in `node:sqlite`) and applies the incident state machine before returning a response. The GitHub Pages build swaps the API client for an in-browser one with the same functions, backed by `localStorage` instead of a server, so the same UI works with no backend at all. The workspace editor is separate from both: its data is a validated JSON document (`client/src/local/status.ts`) kept in IndexedDB, edited through pure functions (`ops.ts`) and rendered to `status.html` by `statusHtml.ts`.

```mermaid
flowchart LR
    subgraph Browser
        UI[React dashboard]
    end
    subgraph "Local dev or Docker"
        API[Express API]
        DB[(SQLite file)]
    end
    subgraph "GitHub Pages demo"
        Demo[In-browser demo API]
        LS[(localStorage)]
    end

    UI -- "fetch /api/*" --> API
    API --> DB
    UI -. "VITE_DEMO_MODE=true" .-> Demo
    Demo --> LS
```

Project layout:

```
pulseops/
  client/               React 19 + TypeScript dashboard (Vite)
    src/components/     Masthead, demo bar, service sidebar, incident timeline, modals
    src/services/       api.ts (HTTP client) and demoApi.ts (in-browser stand-in)
    src/local/          Workspace editor: validation, edits, derived history, exports, storage, offline support
  server/               Express + TypeScript API
    src/routes/         Route definitions per resource
    src/controllers/    Request handling and input validation
    src/services/       Incident state-machine and metrics logic
    src/repositories/   SQL access
    src/db/             Schema, seed data, and the SQLite connection
  shared/               Domain types and pure logic used by both the API and the demo build
  docs/adr/             Architecture decision records
```

## API reference

Base URL: `http://localhost:4000/api`. Successful responses are JSON shaped as `{ "success": true, "data": ... }`.

Errors use `Content-Type: application/problem+json` (RFC 9457) with `type`, `title`, `status`, `detail` and, because every request has an id, `instance` (`urn:pulseops:request:<id>`). The older `success: false` and `error` fields are still sent with the same text as `detail`. A 500 never carries a message, stack, SQL or path; the details are in the server log under the same request id.

Every response has an `X-Request-Id` header. Send your own (letters, digits, `.`, `_`, `-`, up to 64 characters) to have it used and echoed, otherwise one is generated. Responses under `/api` are `Cache-Control: no-store` and carry the usual security headers (HSTS, `nosniff`, a Referrer-Policy, a Permissions-Policy denying camera, microphone and geolocation, and `Cross-Origin-Opener-Policy: same-origin`); the dashboard page is served with a Content Security Policy matching the published build.

Requests that carry a body must be `application/json` (otherwise 415) and at most 16 KB (otherwise 413); compressed request bodies are refused. Bodies and query strings are checked against an allowlist: an unknown field is rejected with 400 instead of being ignored, and ids in the path must be positive whole numbers.

Rate limits are per client address: 300 requests per minute, and 60 per minute for writes. Going over answers 429 with a `Retry-After` header. `/api/health` and the probes are exempt.

### Health

| Method | Path | Description |
| :--- | :--- | :--- |
| GET | `/api/health` | Returns `{ status, timestamp, database, uptimeSeconds, version }`, 200 if the database responds, 503 otherwise. `version` is read from `package.json`. |
| GET | `/livez` | 200 as long as the process runs. Touches nothing else. The container health check uses it. |
| GET | `/readyz` | 200 when the database answers, 503 when it does not, and 503 as soon as shutdown has started. |

### Services

| Method | Path | Body | Success | Errors |
| :--- | :--- | :--- | :--- | :--- |
| GET | `/services` | - | 200, array of services, critical tier first then alphabetical | - |
| GET | `/services/:id` | - | 200, one service | 404 if no service has that id |
| POST | `/services` | `{ name, description, tier?, status?, slug? }` | 201, the created service | 400 if `name` or `description` is missing or not a string, or `tier`/`status` is not a valid value; 409 if the generated or given slug is already in use |
| PATCH | `/services/:id` | `{ name?, description?, status?, tier? }` | 200, the updated service | 400 for an invalid `tier`/`status` or an empty body; 404 if no service has that id; 412 if `If-Match` is stale |

Valid `tier` values: `critical`, `standard`, `internal`. Valid `status` values: `operational`, `degraded`, `outage`, `maintenance`.

### Incidents

| Method | Path | Body | Success | Errors |
| :--- | :--- | :--- | :--- | :--- |
| GET | `/incidents?status=&serviceId=` | - | 200, array of incidents (open ones first, newest first within each group), optionally filtered | - |
| GET | `/incidents/:id` | - | 200, one incident with its timeline `updates` | 404 if no incident has that id |
| POST | `/incidents` | `{ title, severity, serviceId, summary, initialStatus? }` | 201, the created incident, and an automatic status change on its service (see Features) | 400 if a required field is missing or `severity`/`initialStatus` is invalid; 404 if `serviceId` does not match a service |
| POST | `/incidents/:id/updates` | `{ status, message }` | 200, `{ incident, update }`; resolving the last active incident on a service restores it to operational | 400 if a field is missing or `status` is invalid; 404 if no incident has that id |
| PATCH | `/incidents/:id` | `{ title?, severity?, status? }` | 200, the updated incident. A status change is added to the timeline; resolving the last open incident restores the service, and reopening or raising the severity of an open one applies the usual service rules | 400 for an unknown field, an invalid value or an empty body; 404 if no incident has that id; 412 if `If-Match` is stale |
| DELETE | `/incidents/:id` | - | 200, `{ id }`. The incident and its timeline are removed, and the service is restored if it was the last open incident | 404 if no incident has that id; 412 if `If-Match` is stale |

Text limits: service `name` 100 characters, service `description` 1000, incident `title` 200, incident `summary` and update `message` 5000. `serviceId` must be a whole number.

`GET /services/:id` and `GET /incidents/:id` send a strong `ETag`. Send it back as `If-Match` on a PATCH or DELETE and the change is refused with 412 if someone else changed the record in between. `If-Match` is optional, so clients that do not send it keep working.

Valid incident `severity` values: `p1`, `p2`, `p3`, `p4`. Valid `status`/`initialStatus` values: `investigating`, `identified`, `monitoring`, `resolved`.

Example: declaring an incident.

```bash
curl -X POST http://localhost:4000/api/incidents \
  -H "Content-Type: application/json" \
  -d '{"title":"Elevated checkout errors","severity":"p1","serviceId":2,"summary":"Checkout requests failing with 502s."}'
```

```json
{
  "success": true,
  "data": {
    "id": 7,
    "title": "Elevated checkout errors",
    "status": "investigating",
    "severity": "p1",
    "serviceId": 2,
    "serviceName": "Payment Processing Gateway",
    "summary": "Checkout requests failing with 502s.",
    "createdAt": "2026-09-13T20:45:00.000Z",
    "resolvedAt": null,
    "updates": [
      {
        "id": 3,
        "incidentId": 7,
        "status": "investigating",
        "message": "Incident opened: Checkout requests failing with 502s.",
        "createdAt": "2026-09-13T20:45:00.000Z"
      }
    ]
  }
}
```

## Testing

298 tests across both workspaces (106 server, 192 client), run with `npm test`:

- **Server** (`server/test/`): the domain logic in `shared/domain.ts` (slug generation, status transitions, metrics) with edge cases; the full HTTP API through `supertest`, covering happy paths, validation errors, not-found and conflict responses, malformed JSON, and static-client serving. The hardening is tested the same way: response headers, problem+json errors and a generic 500, body limits and content types, rate limits and proxy trust, CORS, ETag and If-Match with two competing writers, probes and the shutdown sequence (with a fake server and clock), SQLite settings and migrations from an older database, and log redaction and request ids.
- **Client** (`client/src/`): the dashboard's data loading, error and retry behavior (including stale in-flight requests), modal interactions and keyboard support, and the in-browser demo API's behavior against the same rules the server enforces. The workspace editor has its own tests: strict validation of status files, every edit and its limits, the derived history and status sentence, the status.html export (structure, no scripts or external references, escaping, byte-for-byte repeatable), the JSON round trip, storage with revision checks, cross-tab notices and recovery from unreadable data, and the editor itself through dialogs, focus handling, import, export, clearing and stale-tab refusal. Storage failures are injected (a full store, a blocked upgrade, an unsupported persistence request) and the form error summaries and focus return are checked in both the dashboard and the editor.

The client suite also includes automated accessibility checks (axe, WCAG 2 A and AA rules) for the status page, the dialogs, the editor and the exported status.html. Color contrast cannot be computed in jsdom, so it is checked outside the test suite.

No test suite mocks a heading render or snapshot-tests a component tree; each test exercises real behavior.

## Deployment

### Docker

```bash
docker compose up --build
```

Builds the client and the server, then runs one container that serves the dashboard and the API from `http://localhost:4000`. Data persists in a named volume. The container runs as a non-root user and its health check calls `/livez` with node, so the image needs no curl. On `docker stop` the server marks itself not ready, stops accepting connections, closes idle ones and the database, and exits; it gives up after `SHUTDOWN_TIMEOUT_MS`. Put a reverse proxy in front for TLS and set `TRUST_PROXY` to the number of proxies. Docker is not part of this project's local development flow, so the image is built and smoke-tested in CI (see `.github/workflows/ci.yml`) rather than by hand here.

### GitHub Pages (demo build)

`npm run build:pages` builds the static client (sample dashboard plus workspace editor) into `client/dist`. `.github/workflows/pages.yml` builds and publishes that output on every push to `master`. The deploy step only runs once this repository is public; until then the build still has to pass.

## Design notes and limitations

- The API has no authentication or authorization. Anyone who can reach it can create services and incidents. Do not expose it on a public network as-is.
- State lives in a single SQLite file (`node:sqlite`, WAL mode, schema version kept in `PRAGMA user_version`), read and written by one process. It is not built for multiple API instances writing concurrently.
- The demo build's data lives only in your browser's `localStorage`. Clearing site data or opening a private window starts you over; use "Reset demo data" in the banner to do that on purpose.
- The workspace editor does not monitor anything and its exported page does not update itself. Server mode has no workspace editor. The client has calls for editing and deleting an incident through the API, but the dashboard does not offer those actions yet.
- Browser storage is not encrypted and can be cleared by the browser; export status.json to keep a copy.
- Service uptime is a value you set (100% for a newly registered service); the dashboard averages and displays it, it does not measure real uptime.

## Roadmap

- Authentication and per-user permissions for declaring incidents and managing services.
- Pagination for the incident feed once a deployment has more history than fits on one screen.
- Webhook or email notifications when a P1 or P2 incident is declared.
- Multi-service incidents, so one outage can be linked to more than one affected service.

## License

MIT, see [LICENSE](LICENSE).
