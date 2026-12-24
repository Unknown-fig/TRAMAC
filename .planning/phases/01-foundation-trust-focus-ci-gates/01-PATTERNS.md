# Phase 1 — Pattern Map

**Mapped:** 2026-12-24
**Sources:** `01-CONTEXT.md`, `01-RESEARCH.md`, tracked source in `tarmac/`
**Purpose:** Identify the closest existing code analog for every file Phase 1 creates or modifies so plans copy proven repo conventions instead of inventing new ones.

---

## File Classification

| File | Action | Role | Data Flow | Closest Tracked Analog |
|------|--------|------|-----------|------------------------|
| `src/focus-guard.js` | create | utility (pure) | transform | `src/track-math.js` (dependency-free pure module, named exports) |
| `src/persistence.js` | create | service (pure/injectable) | request-response (storage I/O) | `scripts/controller-server.mjs` (factory with injected options) + `src/main.js:467-504` (existing guarded storage helpers) |
| `src/boot-guard.js` | create | utility (pure/injectable) | transform | `src/track-math.js`, `src/lap-data.js` (pure logic, factory/injected deps) |
| `src/boot.js` | create | bootstrap/entry | event-driven | `src/main.js:1-120` (module entry, side-effect wiring), `src/remote.js` (lifecycle) |
| `src/controller-protocol.js` | create | utility/contract (pure) | transform | `src/track-math.js`, `src/characters.js` (shared named-export constants + helpers) |
| `src/track-query.js` | create | utility (pure) | transform | `src/track-math.js`; algorithm extracted from `src/track.js:1436-1482` (`nearest`) |
| `src/input.js` | modify | controller | event-driven | existing `createInput` closure + window listeners (`src/input.js:330-384`) |
| `src/main.js` | modify | composition root | event-driven | existing module-level state, helpers and `window.__tarmac` dev hook |
| `src/customization.js` | modify | model/store | CRUD | existing `loadCustom`/`saveCustom` storage wrappers |
| `src/remote.js` | modify | service | request-response + pub-sub | existing `connect`/`regenerate` state machine |
| `src/car-model.js` | modify | model/cache | cache | existing `preparedCache` / `loadPrepared` / `createCarModel` lifecycle |
| `src/rivals.js` | modify | model/field | batch → on-demand | existing `createRivalField` dispose/mount lifecycle |
| `src/track.js` | modify | model/factory | cache/query | existing `nearest` + public track API |
| `public/controller.html` | modify | view/controller | event-driven (WS) | existing inline IIFE script and DOM id contracts |
| `scripts/controller-server.mjs` | modify | server | request-response + WS pub-sub | existing `createControllerServer` factory, `handleRequest`/`handleUpgrade`/room maps |
| `index.html` | modify | view shell | static markup | existing static modal/banner markup + single module script tag |
| `src/style.css` | modify | styles | static | existing fixed HUD/overlay styles (e.g. `#damage-vignette`, pause overlays) |
| `scripts/browser.mjs` | create | test utility | transform/launch | `scripts/prod-check.mjs:838-875` (`findBrowser`), `controls-check.mjs:219-239` launch args |
| `scripts/test-harness.mjs` | create | test utility | lifecycle / event-driven | `scripts/prod-check.mjs:877+` (static server), `scripts/controller-server.mjs` (listen/close), `scripts/capture.mjs` (server+page setup) |
| `scripts/foundation-check.mjs` | create | test suite | event-driven | `scripts/features-check.mjs` (`check`/error accumulation/final JSON), `scripts/controls-check.mjs` |
| `scripts/bench.mjs` | create | test utility/CLI | batch | `scripts/smoke.mjs` (pure Node physics checks, PASS/FAIL style), `scripts/prod-check.mjs` CLI flags |
| `scripts/controls-check.mjs` | modify | test suite | event-driven | self (relay unit block `:62-216`, browser block `:218-...`) |
| `scripts/features-check.mjs` | modify | test suite | event-driven | self (browser bootstrap `:2530-2556`, `reloadPage` `:787`) |
| `scripts/prod-check.mjs` | modify | test suite | event-driven | self (`findBrowser` `:838-875`, browser launch, static server) |
| `scripts/capture.mjs` | modify (optional) | tooling | event-driven | self + shared browser helper |
| `.github/workflows/ci.yml` | modify | config | CI pipeline | existing `ci.yml`; keep `deploy.yml` parity |
| `package.json` | modify | config | scripts | existing scripts block (preserve every existing key) |
| `tests/*.test.mjs` | create | test | unit | Node built-in `node:test` + `node:assert/strict`; pure modules follow `src/track-math.js` importability |

---

## Pattern Assignments

### 1. Pure helper modules (`src/focus-guard.js`, `src/track-query.js`, `src/controller-protocol.js`, `src/boot-guard.js`, `src/persistence.js`)

**Analog:** `src/track-math.js` (named exports, no imports, no DOM at module top-level, Node-importable) and `src/characters.js` (constants + normalisers).

**Copy from the repo:**
- Named exports only, no default exports, no barrels (`.agents/GEMINI.md`).
- Pure math/validation functions with small helpers (`clamp`) at module scope, no top-level `window`/`document` access.
- Inject browser objects (`document`, `window`, `storage`, `canvas`) through factory/parameter options rather than reaching for globals so `node --test` can import the module directly.
- For DOM-dependent helpers (`isGuardedTarget`, `probeWebGL2`), accept duck-typed objects and guard property access inside `try/catch`.

**Design constraints from research:**
- `track-query.js`: exact arithmetic and return shape of `track.nearest` (`src/track.js:1436-1482`): `{ index, t, distance, lateral, nx, nz, centerX, centerZ, height }`; strict `<` full-scan tie rule (lowest index wins); local scan tie-break must choose smallest original segment index.
- `controller-protocol.js`: constants-only + small validators; must be safe to serve raw to `public/controller.html` via `<script type="module">` and to import from Node (`scripts/controller-server.mjs`).
- `persistence.js`: default singleton for app modules plus `createPersistence({ storage, ... })` factory for tests. Every method swallows exceptions and returns status; never throws.

### 2. Input guard and hotkey routing (`src/input.js`, `src/main.js`)

**Analog (current code, `src/input.js:330-384`):**
- `createInput(handlers = {})` registers `keydown`/`keyup`/`blur` on `window`, keeps a `Set` of held codes, calls `preventDefault()` on `DRIVE_KEYS`, and switches on `event.code` for hotkeys.
- Existing callback API: `onStart`, `onPause`, `onReset`, `onCamera`, `onMute`, `onReplay`, `onPhoto`, `onQuit` (plus gamepad handlers). Must not change signature.

**Pattern to apply:**
- Import `isGuardedTarget` from `./focus-guard.js`; at the very top of `onKeyDown` and `onKeyUp`, `if (isGuardedTarget(event.target)) return;` before `preventDefault`, `keys.add/delete`, or the switch.
- Keep meaning of `handlers.onPause` for Escape exactly as today (it decides pause vs resume). No new Escape logic inside `input.js` except the guarded-target early return.
- Add a `window.addEventListener("focusin", (event) => { if (isGuardedTarget(event.target)) keys.clear(); })` beside the existing `blur` clear. Keep `blur` clear.
- `main.js` existing modal/hotkey callbacks (`src/main.js` around createInput callbacks) must gate race hotkeys on `running && !paused && !modalOpen() && !isGuardedTarget(document.activeElement)` (plus not finished where relevant) while preserving existing toggle behaviours. Do not route Escape through this gate: Escape closes modals first and toggles pause/resume when driving.

**Analog for Escape (current code, `src/main.js:4967-4979`):** existing single `window` keydown listener checks `event.key !== "Escape"`, closes `controlsUi.modal` / `creditsModal` / `careerModal` in order and calls `stopImmediatePropagation()`. Extend this same listener to cover all modals (results, replay, photo, share, challenge, career, controls, credits) using the existing close functions and `modalOpen()` definition (`src/main.js:3927-3938`); it must run even when focus is inside a modal input (this is app-level, not guarded).

### 3. Persistence migration (`src/main.js`, `src/customization.js`, `src/input.js`, `src/remote.js`)

**Analog (current code, `src/main.js:467-504`):** `readStored`, `store`, `readNumber`, `readRaw` try/catch wrappers; `readNumber` explicitly guards against `Number(null) === 0`.
- Replace helper bodies with calls into `persistence` while keeping the local helper names/signatures used throughout `main.js` (`readStored(key, allowed, fallback)`, `store(key, value)`, `readNumber(key, fallback, min, max)`, `readRaw(key)`) to minimise diff risk.
- `customization.js` (`loadCustom`/`saveCustom`/`clearCustom`), `input.js` (`readJson`/`storeJson`), `remote.js` (`readStored`/`storeValue`) keep their serialization formats (`JSON.stringify` / raw strings) and key strings byte-identical; only the storage access swaps to `persistence.getItem/setItem/removeItem`.
- Never gate gameplay on return status: mutate in-memory/DOM first, then persist best-effort (matches existing call-site order).

**Banner analog:** existing static hidden overlays/modals in `index.html` (e.g. `#controls-modal`, `#credits-modal`) toggled via `.hidden` and styled by id/class in `src/style.css`; banner uses `role="status" aria-live="polite"`, no backdrop/focus trap, and a dismiss `<button type="button">`. Because a failure may happen before DOM lookup, `main.js` registers a `persistence.subscribe` listener at bootstrap and flushes queued notification once after DOM refs exist.

**Dev hook analog (`src/main.js:5014`):** add getters inside the existing `if (import.meta.env.DEV) { window.__tarmac = { ... } }` block only; never rename existing keys.

### 4. Boot / WebGL guard (`src/boot.js`, `src/boot-guard.js`, `index.html`, `src/main.js`, `src/style.css`)

**Analog (current entry, `index.html:780`):** `<script type="module" src="/src/main.js"></script>`. Change only the script `src` to `/src/boot.js`; keep `<div id="app">` and all existing markup.

**Analog (renderer setup, `src/main.js:373-390`):** top-level `new THREE.WebGLRenderer({...})` then `app.appendChild(renderer.domElement)`. Because it is synchronous at module evaluation, top-level throw rejects `await import("./main.js")` in `boot.js`.

**Pattern to apply:**
- `boot-guard.js`: pure `probeWebGL2({ createCanvas })` creates a detached canvas and calls `getContext("webgl2")` inside `try/catch`; no Three import in boot path. Export failure-message/state helpers.
- `index.html`: static `<section id="webgl-fallback" role="alert" hidden>` with actionable text and `<button id="webgl-reload" type="button">`; static `#webgl-recovery` (`role="status" aria-live="polite"`) overlay or panel with Reload; inline critical `<style>` in `<head>` so fallback renders even if `style.css`/main never loads. Keep fallback hidden until failure so normal startup is visually unchanged.
- `main.js` context handling: attach `webglcontextlost` / `webglcontextrestored` listeners on `renderer.domElement` after renderer creation; hold frame simulation while lost (reset frame clock, early return with rAF reschedule), never reset race state; hide recovery only after a successful post-restore render; mark dev-only boot ready flag/event after first render so `boot.js` stops treating later errors as boot failure. Existing frame loop pattern is at `src/main.js` `frame(now)`/`requestAnimationFrame`.

### 5. Relay protocol + hardening (`src/controller-protocol.js`, `scripts/controller-server.mjs`, `src/remote.js`, `public/controller.html`)

**Analog (server, `scripts/controller-server.mjs`):**
- `createControllerServer({ port, httpsPort, host, root, logger })` factory already returns `{ server, wss, rooms, listen, close, ... }` and wraps request/upgrade handlers; extend options `allowedOrigins`, `token`, `lan`, `tlsCache`, rate-limit/cap config while preserving defaults.
- `handleRequest` currently does raw `new URL(...)` and `decodeURIComponent(...)`; `serveStatic` uses `startsWith(path.resolve(distDir))`; `/api/info` returns `access-control-allow-origin: "*"` and `addresses`/`interfaces`/`rooms`.
- `listen()` starts HTTP and best-effort HTTPS with self-signed cert (`controllerCertificate`), `close()` closes rooms/servers and cleans intervals. Extend with unref'd/cleaned timers, rate-limit buckets, and explicit bound ports.
- Keep message shapes `hello`, `pads`, `game`, `status`, `event`, `input`, `command`, `error` byte-compatible; room cleanup rule (`dropRoom` when gate null and pads empty) stays.

**Analog (client, `src/remote.js`):** `createRemoteControls(handlers = {})` already encapsulates state machine, `fetchServerInfo`, `phoneHost`, persisted `tarmac.phone.room`/`tarmac.phone.url`, reconnect timers. Replace hardcoded constants with shared imports, add test-only `globalThis.__TARMAC_CONFIG__` port override read alongside defaults, build pairing URL from `lan + room + token` on connect/regenerate; keep all existing state fields/methods used by `main.js` and tests.

**Analog (phone page, `public/controller.html:1126-1889`):** inline classic IIFE with room gate, `localStorage`, `WebSocket` connect/reconnect, gyro mapping constants. Convert `<script>` to `<script type="module">`, import shared protocol from `/controller-protocol.js`, append token to WS URL and preserve it in `history.replaceState` URL; do not touch gyro constants/lead logic or DOM ids.

**Test-friendly option analog:** existing `scripts/controls-check.mjs` calls `createControllerServer({ port: 4399, logger: null })`, and browser tests use raw `new WebSocket(url)`. New Node WS tests must pass `{ headers: { Origin: allowedOrigin } }`; browser tests must use the injected relay port instead of `4174`.

### 6. Bounded caches and nearest lookup (`src/car-model.js`, `src/rivals.js`, `src/track.js`, `src/main.js`)

**Car-model analog (`src/car-model.js:383, 1155-1186, 1382-1480`):**
- `preparedCache` `Map<id, Promise<prepared>>`; `loadPrepared(spec)` returns cached promise; `preloadCarModel` warm-up; `createCarModel` mounts `prepared.scene` by reparenting (`prepared.scene.parent.remove`, `group.add`), toggles `fallback.group.visible`, tracks `active`, `disposed`, `ready` promise.
- Convert map values to entries with `{ id, promise, prepared, status, pins, lastUsed }`; pin before awaiting; release on `dispose()` once; evict only unpinned ready entries over cap (3); dispose geometries/materials/textures from the evicted prepared scene once; delete failed entries only if still current.
- Remove `preloadRivalModels` (`src/rivals.js:112-120`) and callers/imports (`warmRivals` in `src/main.js`); keep rival `createCarModel` on-demand creation; dispose `rivalField` on `quitToMenu`/layout/car changes so pins release.

**Track analog (`src/main.js:3022-3068`):** `disposeTrack(root)` traverses geometries/materials/textures; `selectLayout(id)` removes old root, disposes, creates, adds, calls `applyWeatherScene()`, then rebuilds minimap/menu/reset. Replace with a 2-entry pinned LRU (active pinned): reuse cached `track` by re-adding its `group` and calling `applyWeatherScene()`, evict+dispose only unpinned entries over cap; force a fresh locator for the player on layout switch.

**Nearest analog (`src/track.js:1436-1482`):** full scan over `points` (closed loop, `N = points.length`, segment `i -> (i+1)%N`) with projection `t` clamped, squared distance, strict `<`, returns `{index,t,distance,lateral,nx,nz,centerX,centerZ,height}`. Move this loop into `src/track-query.js` (`fullNearest`) and have `track.js` delegate so behavior cannot drift. Add `createSegmentLocator(points, { window = 32, fallbackDistance })` used by `main.js` hot sites (`lastHit`, `resetCar`, `resolveWallCollision`, `simulate` before/after, `updateCarVisual` ahead/behind, `armLap`, `parkAt`, `armRivalClash`) with reset on layout/teleport/reset.

### 7. Shared browser resolver, harness and benchmark (`scripts/browser.mjs`, `scripts/test-harness.mjs`, `scripts/bench.mjs`, suites)

**Resolver analog (`scripts/prod-check.mjs:838-875`, `scripts/controls-check.mjs:219-239`):** both hardcode Edge paths; `prod-check` already checks env (`EDGE_PATH`, `CHROME_PATH`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`) and platforms. Wrap into `scripts/browser.mjs`:
- Precedence: explicit existing env paths → `chromium.executablePath()` if `existsSync` → platform candidate paths (Windows Edge/Chrome, macOS, Linux) → actionable throw. Launch args `["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]`, `headless: true`.
- Pure resolver accepts injected `{ env, platform, exists, executablePath, localAppData }` for `tests/browser-resolver.test.mjs`.

**Harness analog (`scripts/prod-check.mjs:877+` static server lifecycle, `scripts/controller-server.mjs` listen/close):**
- `startViteDevServer` uses Vite programmatic `createServer({ configFile: false, root, server: { host: "127.0.0.1", port: 0 }, logLevel: "error" })` — bypasses `vite.config.js` `phoneControllerPlugin()` (which would bind fixed 4174/4175).
- `startRelay` calls `createControllerServer({ root, host: "127.0.0.1", port: 0, httpsPort: 0, logger: null, allowedOrigins, lan: "127.0.0.1", tlsCache })` and returns actual bound ports (wait for `listen()` including best-effort HTTPS; read `relay.secureServer?.address()?.port`).
- `applyPageConfig(context, { relayPort, relayHttpsPort })` uses `context.addInitScript((cfg) => { window.__TARMAC_CONFIG__ = cfg; }, cfg)` BEFORE first navigation.
- `attachErrorCollector(page, { allow })` follows existing suites' `console` (type error) / `pageerror` arrays (`features-check.mjs:2548-2551`, `controls-check.mjs:240-245`), adding `requestfailed` and failed navigation tracking with explicit allow predicates.
- Close order in `finally`: pages/contexts/browser, relay.close(), Vite server.close(), temp dirs.

**Migration analog:** `features-check.mjs` hardcodes `http://localhost:5173/` (`reloadPage` and four direct `goto`s); replace with harness base URL from `startViteDevServer`. `controls-check.mjs` relay tests at hardcoded `4399`/`4174` switch to ephemeral relay+harness with token/Origin headers. `prod-check.mjs` builds and serves itself already; only swap browser discovery/launch to `scripts/browser.mjs` and preserve `--dist`/`--shots`.

**Bench analog (`scripts/smoke.mjs`):** imports pure `src/car-physics.js` (`createCarState`, `stepCar`, `SURFACES`), output `PASS/FAIL` with exit code. `scripts/bench.mjs` imports `src/car-physics.js` and `src/track-query.js` only, no Three/DOM; flags `--json`, `--write-baseline`, `--check`, `--factor`; metadata date/Node/OS/CPU/git commit (`execFileSync("git", ["rev-parse", "HEAD"])` fallback `"unknown"`); median across batches after warmup; writes `benchmarks/baseline.json`; `--check` fails only above `baseline * factor` (default 5) with generous absolute floor.

### 8. CI config (`.github/workflows/ci.yml`)

**Analog:** current `ci.yml` has one `build` job on `ubuntu-latest`, Node 22, `npm ci`, `npm run smoke`, `npm run build`. Keep `on` triggers and concurrency; add `npx playwright-core install --with-deps chromium` after `npm ci`, then gates:
`npm run test:unit`, `npm run smoke`, `npm run build -- --base=/TRAMAC/`, `npm run test:controls`, `npm run test:features`, `npm run test:foundation`, `npm run check:prod -- --dist dist`, `npm run bench -- --check`.
Keep `deploy.yml` intact.

---

## Shared Patterns

| Concern | Convention | Where Applied |
|---------|-----------|---------------|
| Module style | Vanilla ES modules, named exports only, no default exports/barrels | all new `src/*.js`, `scripts/*.mjs` |
| Purity | Pure helpers import nothing from `three`, touch no DOM/window at import time | `focus-guard`, `persistence`, `boot-guard`, `controller-protocol`, `track-query` |
| Error handling | Swallow recoverable failures, preserve live state, surface readable user message; no uncaught `pageerror` | persistence, boot guard, context loss, relay request/upgrade handlers |
| Test isolation | Fresh contexts/storage/temp artifacts; ephemeral ports only; close in `finally`; no fixed 5173/4174/4175 binding | `browser.mjs`, `test-harness.mjs`, all suites |
| Dev hooks | Add getters/fields inside existing `if (import.meta.env.DEV)` `window.__tarmac` block; never rename/remove members; keep prod free of hooks | `main.js` |
| Persistence keys | Keep every `tarmac.*` key string and serialized payload format byte-compatible | `persistence.js` migration |
| Protocol constants | Single source in `src/controller-protocol.js`; server, remote client and controller page import/serve it; no duplicated room regex | relay hardening |
| DOM contracts | Preserve all existing ids/selectors; new ids `#storage-warning`, `#webgl-fallback`, `#webgl-recovery` hide via `hidden` attribute and plain accessible roles | index.html/style.css |

---

## Anti-Patterns To Avoid (from RESEARCH)

- No guard before `preventDefault()`/`keys.add()` in both keydown and keyup.
- No ad-hoc per-modal keyboard listeners that swallow focused button activation.
- No raw `decodeURIComponent` or `startsWith` path containment in the relay.
- No WS admission after room creation; check Origin+token first.
- No disposing pinned/shared prepared car scenes in `createCarModel.dispose()`.
- No caching hints across layout/track changes without locator reset.
- No default Vite config in browser tests (starts relay on 4174/4175), no hardcoded Edge path, no binding 5173/4174/4175.
- No new npm dependencies; no UI redesign; no changes to gyro constants/lead behavior.
