# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.2.0] - 2026-12-18

### Added

- `PATCH /api/incidents/:id` to change an incident's title, severity or status, and `DELETE /api/incidents/:id`. A status change is added to the incident's timeline, resolving or deleting the last open incident restores the service, and reopening one or raising its severity applies the same service rules as declaring it. The client has matching calls for the API and for the in-browser sample data.
- `ETag` on `GET /api/services/:id` and `GET /api/incidents/:id`, and an optional `If-Match` header on every edit and delete. A stale value is refused with 412 and nothing is changed. Clients that do not send it work as before.
- `/livez` and `/readyz`. The first answers while the process runs, the second checks the database and turns 503 as soon as shutdown starts. `/api/health` is unchanged.
- A graceful shutdown on SIGTERM and SIGINT: not ready first, then the server stops accepting connections, idle ones are closed, the database is closed, and the process exits after `SHUTDOWN_TIMEOUT_MS` at the latest.
- JSON logs on stdout with a request id on every request (a valid incoming `X-Request-Id` is kept, otherwise one is generated and echoed). Authorization headers, cookies, passwords, tokens and secrets are redacted, and request headers are never logged. Set the level with `LOG_LEVEL`.
- Rate limits per client address: 300 requests a minute, and 60 a minute for writes. Going over answers 429 with `Retry-After`. Tune them with `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` and `RATE_LIMIT_WRITE_MAX`.
- `TRUST_PROXY` (a hop count, never `true`) and `CORS_ORIGINS` (exact origins) in `server/.env.example`.
- The database now records its schema version in `PRAGMA user_version`, and an existing database is adopted without changing its data.
- An error summary on every form in the dashboard and the workspace editor: it lists what is wrong and how to fix it, takes focus, links to each field and keeps what was typed.
- The editor asks the browser to keep your workspace after the first save and shows the answer beside the save status.
- The dashboard says when the sample data cannot be saved because browser storage is full or blocked.

### Changed

- Error responses are `application/problem+json` with `type`, `title`, `status`, `detail` and `instance`. The `success` and `error` fields are still there with the same text. The client reads `detail` first.
- Every route checks its body, query and path ids against an allowlist. An unknown field, a wrong type or a value over its limit is now a 400 instead of being ignored. An empty PATCH is a 400, and a malformed id in the path is a 400 rather than a 404.
- A request body must be `application/json` (415 otherwise), at most 16 KB (413 otherwise) and uncompressed.
- CORS is off unless `CORS_ORIGINS` lists an origin. It used to answer every origin.
- Moving an incident out of resolved through a status update now clears its resolution time.
- SQLite connections use WAL, `synchronous=NORMAL`, a 5 second busy timeout and enforced foreign keys.
- The container health check calls `/livez` with node and the image no longer installs curl. The CI smoke test also checks `/livez`, `/readyz`, the page's Content Security Policy and the container's health status.
- `.dockerignore` also excludes env files and coverage output.

### Fixed

- `/api/health` reports the version from `package.json` instead of a fixed string.
- A database that could not be opened no longer stays open.
- A failed browser write, including a full store, now says so, tells you to export status.json and free space, and leaves what is on screen and what was saved as it was.
- Closing a dialog in the dashboard puts focus back on the button that opened it, or on the page heading if that button is gone, instead of the page body.
- While a toast is showing, keyboard focus scrolls clear of it.
- Right after the workspace loads, reloads or is imported, the page title field shows the saved title instead of the previous one, and Save title stays disabled until you change it.
- Updated body-parser, qs and proxy-addr to releases without known advisories.

### Security

- Security headers on every response: HSTS, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a Permissions-Policy denying camera, microphone and geolocation, `Cross-Origin-Opener-Policy: same-origin`, no `X-Powered-By`, and `Cache-Control: no-store` under `/api`. The dashboard page is served with a Content Security Policy matching the published build.
- A 500 response has a generic body. Messages, stacks, SQL and paths stay in the log.
- Rate limiting reads `X-Forwarded-For` only when `TRUST_PROXY` says how many proxies to believe.

## [1.1.0] - 2026-12-13

### Added

- A workspace editor on the published site (choose "Your workspace"): register services, set their status by hand, declare incidents with an optional earlier start time, post timeline updates, resolve, edit and delete. Changes are saved in IndexedDB as you make them.
- A 90-day history strip per service and the page headline, open list and recently resolved list, all derived from your incidents.
- Export status.html: one self-contained file with inline CSS, no scripts and no external references, under its own Content Security Policy. The same snapshot always produces the same bytes.
- Export and import of status.json (`pulseops.status`, version 1). Import validates the whole file, reports the file name and the first problem, shows what will be replaced before saving, and leaves the saved workspace untouched on failure.
- A reminder of how many changes were made since the last status.json export.
- Cross-tab protection: other tabs are notified when the workspace changes, and a stale tab is refused instead of overwriting newer work.
- Recovery when saved data cannot be read: the editor says why, changes nothing, and offers retry or a confirmed clear.
- An offline Pages build: self-hosted fonts, an install manifest, a versioned service worker cache, a Content Security Policy, and an update notice that activates a new version only when you choose.
- Confirmation dialogs for deleting a service (with the number of incidents and updates that go with it), deleting an incident, importing and clearing, with focus kept inside every dialog and returned to the control that opened it.
- A test that finds every scrolling container in the stylesheet and checks it is keyboard reachable and named, so new scrollable areas cannot ship without that.
- Automated accessibility checks (axe, WCAG 2 A and AA rules) for the status page, the declare incident dialog and the register service dialog. Color contrast is verified outside jsdom.

### Changed

- The Pages build now offers both the sample dashboard and the workspace editor behind a data source selector.
- The screenshots in the README show the editor, the exported status page and the phone layout.
- New visual identity modeled on a newsroom status page: one large serif sentence states the current health ("All systems operational" or the number of active incidents), with the 30-day figures on a single line below it.
- The page now has two regions: a narrow service sidebar (status dot, name, uptime meter) on the left and the incident timeline as the main column on the right. On phones the timeline comes first.
- Switched to Source Serif 4 for headings, Albert Sans for text and Spline Sans Mono for numbers and times, on a cool paper background with hairline rules and 4px corners.
- Redesigned the dashboard: a light paper theme with one signal-blue accent color, replacing the dark navy header and its four saturated status-pill colors.
- Self-hosted the Sora, Geist and Geist Mono fonts instead of the system font stack, with numbers, IDs and timestamps set in mono everywhere.
- Removed all gradients and drop shadows from the header, stat cards, service cards and buttons; dialogs keep a shadow since they float above the page.
- Replaced the four identical stat cards with a single stats strip (SLA, services healthy, open incidents, resolved).
- Rebuilt the service list as a table (service, status, tier, SLA, updated) instead of cards with a colored left border.
- Rebuilt the incident feed as a vertical timeline: severity as a small bordered badge, status steps as plain text with the current step marked, and each incident's own updates as a nested timeline.
- Turned the tier, status and severity filters into compact 44px segmented controls.
- Resized every button, input and link so no control is shorter than 44px.
- Rewrote the UI copy in plain terms ("Declare incident", "Register service", "Update status") and removed promotional and jargon-heavy phrasing.
- Replaced the cream demo banner with a slim, ink-on-white demo bar.

### Fixed

- The data source bar no longer squeezes its text into a narrow column on phones when the install button is shown.

## [1.0.0] - 2026-09-13

### Added

- Dashboard for monitoring service health, declaring incidents, and following incident timelines, with live SLA and status counters.
- Automatic service status transitions: a P1 incident forces an outage, P2 degrades a service that is not already in outage, P3 degrades an operational service, and resolving the last active incident on a service restores it to operational.
- Persistent error banner with a retry action when the dashboard fails to load. If a snapshot was already loaded, the last good data stays visible with an outdated-data notice instead of being cleared.
- In-browser demo mode for the GitHub Pages build. It reuses the same slug, status-transition, and metrics logic as the API, stores data in `localStorage`, and includes a "Reset demo data" control.
- Keyboard support for the incident, service, and update modals: Escape closes the open modal, and focus moves to its first field automatically.

### Changed

- The Express server now serves the built client and falls back to `index.html` for client-side routes, so the Docker image can run the API and the dashboard from one container.
- API endpoints validate input up front (duplicate service name, invalid tier or status, invalid severity) instead of forwarding raw database error messages to the client.
- The Vite dev server's API proxy target is now read from `VITE_API_TARGET`, defaulting to `http://localhost:4000` as before.

### Fixed

- The compiled server's `start` script and the Docker image's `CMD` pointed at `dist/index.js`, a path that never existed once the build ran; the production image could not start. Both now point at the real compiled entry point.
- The favicon referenced a file that was never part of the project and always 404ed.
