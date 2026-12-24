---
phase: 01-foundation-trust-focus-ci-gates
plan: 04
status: complete
requirements:
  - QUAL-02
---

# Plan 01-04 Summary: Shared Controller Protocol & Hardened Phone Relay

## Completed
- Added pure `src/controller-protocol.js` (no imports, no Node/DOM globals): default ports `4174`/`4175`, 4-character room contract (`ROOM_LENGTH 4`, existing 32-symbol alphabet without ambiguous glyphs, `ROOM_PATTERN /^[A-Z0-9]{4}$/`), `room`/`token`/`role` parameter names and `game`/`pad` roles, token contract (`16` bytes, 22–128 URL-safe chars), `MAX_WS_PAYLOAD 8192`, `MAX_PAD_PAYLOAD 1024`, message types/limits, command allowlist, default allowed origins, and pure validators/generators (`normalizeRoom`, `isValidRoom`, `isValidToken`, `isValidCommand`, `generateRoom`, `generateToken`, `isMessageEnvelope`).
- Added `tests/controller-protocol.test.mjs` (10 tests) pinning purity via source inspection, constants, room rule/alphabet/generator, token validation/generation (32 hex chars from 16 bytes), message limits/commands and default origins.
- Hardened `scripts/controller-server.mjs`:
  - Crash-proof request routing: URL parse and `decodeURIComponent` wrapped; malformed escapes and malformed URLs return 400; top-level request/upgrade handlers are contained.
  - Static containment: `path.relative` containment plus absolute/`..`/NUL/regular-file/realpath checks; traversal and sibling-prefix escapes return 403/404; serves the shared module at `GET /controller-protocol.js` (`text/javascript`, `no-store`).
  - `/api/info` trimmed to `{ ok, port, httpsPort, secure, lan, token }` with actual bound ephemeral ports; CORS reflects only allowlisted/location-compatible origins plus same-origin relay pages, adds `Vary: Origin`, never wildcard; missing/disallowed Origin returns 403 without CORS headers. `/health` stays reachable without Origin for stale-link probes.
  - `/ws` upgrade rejects raw HTTP before any room/pad mutation: 400 bad path/room/role, 403 Origin, 401 token, 429 failed-attempt limiter with `Retry-After`, 503 room/pad caps. Token is per-run crypto-random, generated via shared module, never logged; server logs contain no request URLs.
  - Configurable `token`, `allowedOrigins`, `lan`, `tlsCache`, `rateLimit { windowMs, maxHttp, maxFailedWs }`, `maxRooms`, `maxPadsPerRoom`, `httpsPort: 0` ephemeral binding; pad frames over `MAX_PAD_PAYLOAD` dropped before JSON parse; existing room cleanup, game replacement and message shapes preserved. `close()` remains idempotent and closes sockets/servers/timers.
  - Root `/?room=...&token=...` 302 to `/controller` preserves both room and token.
- Rewrote `src/remote.js` on shared protocol constants: test-only `globalThis.__TARMAC_CONFIG__` `{ relayPort, relayHttpsPort }` overrides (production defaults 4174/4175; relay-port override without https port disables HTTPS candidate), validated `/api/info`, pairing URLs rebuilt from fresh `info.lan` (fallback page hostname or loopback), room and current token on every connect/regenerate; stored URLs are restored for display only when the room and token shape are valid and are never trusted on connect; token-bearing game WS URLs; existing state fields/methods and status/event/input payloads unchanged.
- Updated `public/controller.html` to a module script importing shared constants/validators from `./controller-protocol.js`: token read/validated from query, token included on every pad WS URL, room+token preserved in `history.replaceState` URL, missing-token links show the re-pair gate immediately without dialing, rejected/stale tokens probe `/health` and show the stale-link gate with `LINK EXPIRED` instead of retrying forever. All DOM ids, gyro constants (`0.583`/`0.479`, 30° lock, 0.04 deadzone, 0.5–2.0 sensitivity, predictive lead only in motion), pointer layout and reconnect behavior preserved.
- Rewrote `scripts/controls-check.mjs` to self-host on isolated ephemeral Vite + relay servers with injected ports (no hardcoded `5173`/`4174`, no Edge path list, uses shared `launchChromium`/`startViteDevServer`/`startRelay`/`applyPageConfig`/`attachErrorCollector`):
  - Relay checks cover trimmed info/CORS reflection/`Vary`, token absence in logs, missing/disallowed Origin 403, same-origin `/api/info`, open `/health`, shared module served `no-store`, module-based controller page, room+token root redirect, raw malformed/escaping paths with relay survival, 9 WS rejection classes with zero rooms created, positive linking/telemetry/events/relink/replacement flows, and isolated relays for room cap, pad cap, HTTP 429 and failed-WS 429.
  - Browser checks keep the full pairing, layouts, gyro, reconnect, room gate, new-code, reload and wheel flows, adding token assertions, URL-host rewriting for injected LAN host, stale stored-URL rebuild scenario, missing-token and rejected-token negative controller contexts, and error-collector assertions including scoped allowance for the expected rejected handshake console error.
- `vite.config.js` needed no changes: dev pairing origins are already in the shared default allowlist and relay pages pass same-origin checks.

## Verification
- `node --test tests/controller-protocol.test.mjs` -> 10 pass, 0 fail.
- `npm run test:unit` -> 53 pass, 0 fail.
- `npm run test:controls` -> 152/152 checks passed (including gyro contract and negative security cases).
- `npm run test:features` -> `ok: true`, `failures: []`, `errors: []`.
- `npm run build -- --base=/TRAMAC/` -> built (existing chunk-size warning only).
- `npm run check:prod -- --dist dist` -> `failures: []`, `consoleErrors: []`, `pageErrors: []`, `requestFailures: []`, `httpErrors: []`, `offBaseRequests: []`, `errors: []` (12 cars, 24 layouts verified under `/TRAMAC/`).

## Deviations
- The rejected-token browser context on Chromium logs one console error for the failed WebSocket handshake (`HTTP Authentication failed; no valid credentials available`); the stale-page collector scopes its allowance to that console handshake failure only and still asserts the collector unexpected list is empty.
- Managed Playwright Chromium is not installed locally; local runs use the shared `launchChromium` fallback to installed Edge. CI installs Chromium for `playwright-core`.
