---
last_mapped_commit: 460fd6d87cb1ff493d4cf5daa77509eb95224017
last_mapped_at: 2026-12-24
---
# External Integrations

**Analysis Date:** 2026-12-24

## APIs & External Services

**Third-party APIs:**
- None - no runtime calls to external services, no analytics, no CDN. All assets (car GLBs, fonts, Basis transcoder) are bundled locally; the game is fully static (`README.md`, `ARCHITECTURE-NOTES.md`)

**Browser platform APIs (client-side, not external services):**
- WebGL2 via `THREE.WebGLRenderer` - `src/main.js`; GLB/KTX2/Meshopt loading in `src/car-model.js`
- Web Audio API (`window.AudioContext || window.webkitAudioContext`) - engine, exhaust, wind, tyre, impact, clash and crowd audio all synthesized at runtime in `src/audio.js`; no audio files exist
- Canvas 2D - minimap/HUD (`src/main.js`), procedural textures and scenery (`src/track.js`, `src/car-mesh.js`), result share card (`src/share-card.js`)
- Gamepad API (`navigator.getGamepads`) - wheel/gamepad input with remapping in `src/input.js`
- Web Share API (`navigator.canShare` / `navigator.share`) with PNG download fallback - `src/share-card.js`, `src/main.js`; Clipboard API (`navigator.clipboard.writeText`) for challenge and pairing links - `src/main.js`
- Web Crypto (`window.crypto.getRandomValues`) - random 4-character room codes in `src/remote.js`
- WebSocket + `fetch` - phone relay client in `src/remote.js`; phone page in `public/controller.html`
- Vibration API (`navigator.vibrate`), `DeviceOrientationEvent`, `DeviceMotionEvent`, `screen.orientation` - phone haptics and gyro steering in `public/controller.html`

**Local companion server (optional, same machine / LAN only):**
- `scripts/controller-server.mjs` (started by the `phoneControllerPlugin` in `vite.config.js` for dev/preview, or standalone via `npm run controller`)
  - HTTP listener `0.0.0.0:4174` (default; `CONTROLLER_PORT` or first CLI argument overrides)
  - HTTPS listener `0.0.0.0:4175` (`port + 1`) using a cached self-signed certificate for the secure context gyro requires
  - Endpoints:
    - `GET /api/info` - JSON `{ ok, port, httpsPort, secure, lan, addresses, interfaces, rooms }` with `access-control-allow-origin: *` and `cache-control: no-store`
    - `GET /health` - plain `ok`
    - `GET /controller` and `/controller.html` - serves `public/controller.html` (or `dist/controller.html`)
    - `GET /` - serves `dist/index.html` when built, otherwise redirects to `/controller`; `?room=` redirects to `/controller?room=...`
    - Static files from `dist/` only (path-escape check returns 403); `cache-control: no-store`
    - `WS /ws?role=game|pad&room=CODE` - room relay with `maxPayload: 8192`, room code pattern `/^[A-Z0-9]{4,8}$/`, 30-second ping/pong heartbeat
  - WebSocket message types relayed: `hello`, `pads`, `input` (server clamps steer/throttle/brake, coerces handbrake boolean), `command` (allowlist `start`, `pause`, `camera`, `reset`), `status` (telemetry), `event`, `game` (connected flag), `error`
  - A newer `role=game` socket closes the old one with code `4001`; pads stay in the room and wait for the game to reconnect

## Data Storage

**Databases:**
- None. No database server, ORM, or remote persistence.

**Client-side persistence (`localStorage` only):**
- Settings and garage state (`src/main.js`, `src/customization.js`, `src/input.js`, `src/remote.js`):
  - `tarmac.car`, `tarmac.livery`, `tarmac.layout`, `tarmac.mode`, `tarmac.difficulty`, `tarmac.weather`, `tarmac.tyre`, `tarmac.volume`, `tarmac.muted`
  - `tarmac.custom.<carId>` - per-car paint, wheels and tune setup
  - `tarmac.controls`, `tarmac.controls.rest` - wheel/gamepad mapping and pedal rest points
  - `tarmac.phone.room`, `tarmac.phone.url` - saved phone pairing
- Progress (`src/main.js`, `src/lap-data.js`, `src/challenge.js`, `src/career.js`):
  - `tarmac.bestLap.<layoutId>`, `tarmac.medals.<layoutId>`
  - `tarmac.ghost.<scope>.<carId>` where scope is `hotlap.<layoutId>` or `challenge.<challengeId>` (ghost format v1, 20 Hz quantised samples)
  - `tarmac.challenge.<challengeId>` - best challenge lap
  - `tarmac.driver`, `tarmac.helmet`, `tarmac.career`
- Phone controller page (`public/controller.html`):
  - `tarmac.phone.layout` (`landscape` default, `portrait` fallback), `tarmac.phone.gyroSens`
- Access is wrapped in try/catch so storage is optional; the game still runs if unavailable.

**File Storage:**
- Local filesystem only: static assets in `public/`, build output in `dist/`
- Controller TLS cache: `.tarmac-cache/controller-tls.json` (gitignored; auto-generated self-signed key/cert, regenerated when LAN addresses change; not read during this analysis)
- `scripts/prod-check.mjs` builds into a temp directory and serves it locally for verification

**Caching:**
- No remote cache. In-memory prepared GLB model cache in `src/car-model.js`; in-memory room map in `scripts/controller-server.mjs`. Controller responses use `cache-control: no-store`.

## Authentication & Identity

**Auth Provider:**
- None - no accounts, login, sessions, or cookies. Driver profile and progress live purely in `localStorage`.

**Phone pairing (room-code trust model):**
- Implementation: `src/remote.js` generates a 4-character code from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` via `crypto.getRandomValues`; the pairing URL embeds `?room=CODE` and the QR is drawn client-side with `qrcode-generator`
- The WebSocket relay accepts any client presenting a valid room code and `game`/`pad` role; there is no token, password, or secret beyond the room code
- `/api/info` is unauthenticated and CORS-enabled (`access-control-allow-origin: *`), exposing LAN interface names/IPs and room count
- Both HTTP and HTTPS listeners bind `0.0.0.0`, reachable by any device on the LAN/Wi-Fi
- HTTPS uses a self-signed certificate (SANs for `localhost`, `127.0.0.1`, and current LAN addresses) generated with `selfsigned` and cached in `.tarmac-cache/controller-tls.json`

## Monitoring & Observability

**Error Tracking:**
- None (no Sentry, analytics, or telemetry)

**Logs:**
- Controller server logs via `console` (`logger` injectable): phone link URL, HTTPS-unavailable warning, TLS cache warning
- `scripts/diag.mjs` loads the dev page and prints console events and page errors
- Verification scripts print pass/fail summaries and write screenshots outside the repo

## CI/CD & Deployment

**Hosting:**
- GitHub Pages project site: `https://unknown-fig.github.io/TRAMAC/` (static `dist/` built with base `/TRAMAC/`)
- Runtime is entirely static; the phone controller is an optional local companion. The hosted HTTPS page tries a loopback relay (`http://127.0.0.1:4174` then `https://127.0.0.1:4175`, and matching `ws://`/`wss://`) when the browser permits local-network access

**CI Pipeline:**
- `.github/workflows/ci.yml` - on push/PR to `main`: Node 22, `npm ci`, `npm run smoke`, `npm run build`
- `.github/workflows/deploy.yml` - on push to `main` and `workflow_dispatch`: Node 22, `npm ci`, `npm run build -- --base=/TRAMAC/`, `npm run check:prod -- --dist dist`, `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4` (`github-pages` environment)

## Environment Configuration

**Required env vars:**
- None for the app or build

**Optional env vars:**
- `CONTROLLER_PORT` - standalone controller server HTTP port (default `4174`; HTTPS is `port + 1`)
- `EDGE_PATH`, `CHROME_PATH`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, `CHROME_BIN` - override the browser executable used by verification scripts
- Vite (`import.meta.env`): `BASE_URL` drives asset URLs (`src/car-model.js`, including the `basis/` transcoder path); `DEV` gates the `window.__tarmac` test hook

**URL query parameters:**
- `?daily` / `?daily=YYYY-MM-DD` and `?weekly` / `?weekly=YYYY-Www` - open a seeded daily/weekly challenge (`src/challenge.js`, `src/main.js`)
- `?room=CODE` - phone controller room (`public/controller.html`, controller server redirect)

**Secrets location:**
- No secrets are committed and no `.env` files exist. `.tarmac-cache/controller-tls.json` holds an auto-generated local self-signed private key/cert and is gitignored.

## Webhooks & Callbacks

**Incoming:**
- None external. Local-only callbacks: controller server HTTP routes (`/api/info`, `/health`, `/controller`, `/ws`) and WebSocket messages (`input`, `command`, `status`, `event`, `hello`, `pads`)

**Outgoing:**
- None external. The game connects only to the local controller relay (`ws://`/`wss://` on loopback or LAN) and browser-local APIs; sharing uses URL links, the Web Share API, or a PNG download
- External URLs in `src/car-model.js` (`sourceUrl`) and docs are attribution strings only and are never fetched at runtime

---

*Integration audit: 2026-12-24*
