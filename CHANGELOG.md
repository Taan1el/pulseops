# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed

- Right after the workspace loads, reloads or is imported, the page title field shows the saved title instead of the previous one, and Save title stays disabled until you change it.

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
