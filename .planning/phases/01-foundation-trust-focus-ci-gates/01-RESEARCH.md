# Phase 1: Foundation — Trust, Focus & CI Gates - Research

**Researched:** 2026-12-24
**Domain:** Client-side game hardening, local relay security, persistence resilience, WebGL startup/context recovery, deterministic CI test harness, bounded caches and benchmark seams
**Confidence:** HIGH (repo-grounded; verified against installed dependencies)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Input focus & hotkey context (QUAL-01)
- **D-01:** Add one shared focus-target classifier (e.g. `src/focus-guard.js`, pure helpers usable by Node tests and the keyboard path) that recognizes editable/control targets: `input` (all text-like and control types such as range/checkbox/radio), `textarea`, `select`, `[contenteditable]`/`isContentEditable`, and focused interactive controls (`button`, `a[href]`, `[role="button"]`). Apply it at the very top of `createInput`'s `keydown`/`keyup` handlers **before** `preventDefault()`, `keys.add()` and the hotkey switch. Native typing, caret movement, Space/Enter button activation and arrow keys on ranges/selects must behave normally.
- **D-02:** Clear held keyboard drive state (`keys.clear()`) when focus enters a guarded target (`focusin`) and keep the existing window-blur clear, so focusing a field mid-drive never leaves stuck throttle/steer. `keyup` for a key not held is harmless. Do not alter pad/remote/gyro merging or the `createInput` callback API.
- **D-03:** Gate race hotkeys (`Enter` global start/resume, `R`, `C`, `M`, `V`, `P`, `Q`) on an **active driving context**: engine session `running`, not paused, no modal/overlay open (`modalOpen()` incl. results, replay, photo, share, challenge, career, controls, credits), and not a guarded focus target. `Escape` remains available to close any open modal from a single app-level escape router (including when focus is inside a modal input); when no modal is open and driving, Escape toggles pause, and while paused Enter/Escape resumes. Focused buttons keep native Enter/Space activation. Global hotkeys do nothing in the garage/menus/modals.
- **D-04:** Add browser regression coverage for typing `W/A/S/D/R/Space/Enter` in `#driver-name`, using selects/ranges/checkboxes/buttons in modals, Escape closing each modal, and hotkeys still working while driving with body focus. Keyboard remapping is explicitly deferred to Phase 8 (CTRL-01).

#### Controller relay trust & protocol (QUAL-02)
- **D-05:** Extract the shared protocol into `src/controller-protocol.js` (ES module importable from browser, controller page and Node): default ports 4174/4175, single room rule `^[A-Z0-9]{4}$`, room alphabet, token query parameter name, message types/limits. Server, `src/remote.js` and `public/controller.html` consume it; the relay serves the same module to the controller page (e.g. `GET /controller-protocol.js` mapped to `src/controller-protocol.js`, `no-store`) so room rules cannot drift. Unify on the existing four-character client room contract (server's 4–8 acceptance is removed); port copy/errors derive from the shared constants. — **Reversibility:** costly — changes the relay/controller protocol contract across server, game client, raw page and tests.
- **D-06:** Make HTTP handling crash-proof: wrap URL parsing and `decodeURIComponent` in try/catch and return **400** for malformed paths such as `/%`/bad escapes; replace `startsWith` containment in `serveStatic` with `path.relative` (plus absolute/`..`/NUL/regular-file checks) so traversal and sibling-prefix escapes return 403/404; contain all request-handler and upgrade errors so a bad request never takes down the relay. Keep `/health`, `/`, `/controller`, `/api/info` and static serving for the production site working.
- **D-07:** Pairing uses a per-relay-run cryptographic token (≥128-bit, generated at server start, never logged). `/api/info` returns only the minimum `{ ok, port, httpsPort, secure, lan, token }` to allowlisted origins and removes `addresses`, `interfaces`, `rooms` and `Access-Control-Allow-Origin: *`. `src/remote.js` builds the pairing URL from `lan` + `room` + token on every connect/regenerate (`tarmac.phone.room` / `tarmac.phone.url` keys and persistence behavior remain; a persisted token is never trusted after relay restart, and a stale link fails with a readable "scan a fresh QR" message). QR/link keeps HTTPS on 4175 when available so the gyro secure-context contract is unchanged. — **Reversibility:** costly — invalidates pre-existing pairing URLs/QR codes and changes the local-network pairing contract.
- **D-08:** Enforce **Origin + token on `/ws` for both `game` and `pad` roles** (plus same-origin controller pages served by the relay). Origin allowlist defaults to localhost dev/preview origins (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, loopback equivalents), the live Pages origin (`https://unknown-fig.github.io`), and same-origin relay controller pages; allow env/config overrides for tests/custom hosting. Refuse missing/mismatched Origin or token at upgrade/join with 401/403 or a clear WS close code before creating rooms or joining pads. Node tests/clients explicitly send allowed Origin + token; do not weaken production checks for test convenience. Only allowed origins get reflected CORS headers (`Vary: Origin`), and preflight is not required for the plain GET.
- **D-09:** Add configurable abuse limits with generous defaults: per-IP rate limiting on HTTP (429 on excess) and failed WS joins, a pad cap per room (e.g. 4) and a room cap (e.g. 64) with cleanup of empty rooms, plus proper socket/server/timer cleanup on close so tests exit cleanly. Keep `maxPayload` 8192 and validate message envelope/type minimally. Existing input/status/event message shapes stay byte-compatible; only auth/query and info payload change.
- **D-10:** Keep QR pairing, phone command/status/event flow and the gyro contract exactly intact: static mapping `0.583`/`0.479`, 30° `GYRO_LOCK`, deadzone 0.04, sensitivity 0.5–2.0, predictive lead only during real motion and settling to static values when still. Update `scripts/controls-check.mjs` only for the intentional protocol changes (token, Origin, trimmed `/api/info`, controller-protocol route) and add negative tests (malformed `%`, traversal/prefix, bad room, wrong/missing token, bad Origin, rate-limit/cap).

#### Persistence resilience (QUAL-03)
- **D-11:** Add a central `src/persistence.js` adapter wrapping `window.localStorage` (injectable storage backend for tests). All `src/*` storage reads/writes/removes go through it (main.js settings/best laps/medals/ghosts/challenges/audio, customization.js, input.js key prefs, remote.js phone prefs, career data). Operations never throw and return status; JSON helpers parse safely and fall back. Existing `tarmac.*` key names and payload formats stay byte-compatible; no migration is required in this phase. Reading/writing a blocked `localStorage` (including property access throwing) is handled. — **Reversibility:** costly — centralizes persistence call sites across most gameplay modules.
- **D-12:** On write/remove failure (quota, private mode, blocked storage), keep in-memory game state and the running session alive, record health state and emit a deduplicated failure notification (queued so an early failure is shown when UI mounts; at most one banner per session until dismissed). Show a non-blocking, accessible warning banner (e.g. `#storage-warning`, `role="status"`/`aria-live="polite"`, dismiss button, plain-text "Progress can't be saved in this browser" guidance) that does not pause input, trap focus or block modals. Reads that fail degrade to existing defaults and may report health. Expose health/status through the existing dev hook (`window.__tarmac`) for tests.
- **D-13:** Test by making `localStorage.setItem` throw `QuotaExceededError`/`SecurityError` in Playwright: changing a saved setting/customization still updates the live UI/game, no uncaught page error occurs, the banner appears once and dismisses, and normal persistence tests still pass.

#### Startup & WebGL resilience (QUAL-04)
- **D-14:** Add a small boot seam (`src/boot.js` + `src/boot-guard.js`; `index.html` loads the boot module, which dynamically imports existing `src/main.js`) that probes WebGL support and catches renderer/startup failures. If WebGL is unavailable or startup throws before the game is usable, reveal a static accessible fallback panel (e.g. `#webgl-fallback`, `role="alert"`) with plain-language explanation, browser/hardware-acceleration tips and a reload button; no blank canvas, no dead controls. Keep the fallback styling independent of the game/Three initialization path and leave normal startup/loading visually unchanged.
- **D-15:** Register `webglcontextlost`/`webglcontextrestored` handling on the renderer canvas: on loss call `preventDefault()`, mark the simulation loop paused/held (no physics catch-up spiral while hidden), suppress error spam and show a non-blocking overlay explaining recovery with a Reload fallback; on restore resume from the same game state, let Three rebuild GPU resources, hide the overlay once rendering is valid; if recovery does not complete, keep the explanation and reload action visible. Never leave a silent blank canvas or reset an in-progress race. Cover both forced-unavailable WebGL and `WEBGL_lose_context` lose/restore in browser checks.

#### CI browser gates & isolated test harness (QUAL-05)
- **D-16:** Add a shared test/browser helper (e.g. `scripts/test-harness.mjs` / `scripts/browser.mjs`) that resolves Playwright Chromium cross-platform: prefer the Chromium binary installed for `playwright-core` (`chromium.executablePath()`) and explicit env overrides; only fall back to installed Chrome/Edge locally when Chromium is absent. CI installs Chromium deterministically (`npx playwright-core install --with-deps chromium`, using the existing `playwright-core` dependency) and never relies on a pre-installed Edge. Launch headless with stable SwiftShader flags.
- **D-17:** Browser suites start their **own** isolated servers: Vite dev server programmatically on an ephemeral port and a dedicated relay on ephemeral HTTP/HTTPS ports, with the relay port injected into the page before scripts (test-only runtime config read alongside the defaults in `remote.js`). Disable/avoid the Vite plugin's default 4174/4175 relay in test mode so a developer's running dev server/relay on 5173/4174/4175 is never touched. `controls-check`, `features-check`, `prod-check` and shared helpers must all work standalone on Windows and Linux CI without a pre-running `npm run dev`; `check:prod` keeps its own static server and `--dist` support. Close all servers/sockets in `finally`. Existing npm script names stay; capture/diag may adopt the shared helper without becoming CI gates.
- **D-18:** Isolate test data with fresh browser contexts/storage and unique origin ports/temp artifacts; collect `pageerror`, `console.error` and failed navigations/requests and fail on unexpected entries (scoped allowances only for negative relay tests). Keep full existing feature coverage; do not delete assertions to make CI pass, updating only intentional contract changes with rationale.

- **D-19:** Extend `.github/workflows/ci.yml` (PR + push to main, existing concurrency) to run `npm ci`, Playwright Chromium install, `npm run smoke`, `npm run build -- --base=/TRAMAC/`, `npm run test:controls`, `npm run test:features`, `npm run check:prod -- --dist dist`, and a non-brittle `npm run bench -- --check` sanity gate. Jobs may be split for clarity/parallelism, but every listed gate must run on every PR. Keep `deploy.yml` and the `/TRAMAC/` base, and add no dependency that does not already exist (`playwright-core` is existing).

#### Bounded caches, nearest lookup & baseline benchmark (QUAL-06)
- **D-20:** Replace the unbounded decoded-GLB cache in `src/car-model.js` with bounded LRU semantics that respect mounted models: track pin/refcount per prepared model; never evict a scene in use; keep only a small bounded set of unpinned entries (e.g. 3–4); when unpinned entries exceed the cap, evict LRU and dispose geometries/materials/textures once. Remove the eager all-11-rival garage warm-up (`preloadRivalModels` / call sites); load rival/browse models on demand, and release references when quitting to menu/rebuilding a field. Preserve scene immutability/shared-use safety and expose cache stats for tests. — **Reversibility:** costly — touches model lifecycle, rival field mounting/disposal and cache ownership.
- **D-21:** Cache recently built tracks in a small bounded LRU of at most 2 layouts keyed by layout id (helper or main seam): the active track is pinned; switching layouts reuses a cached built track (removing/adding its root cleanly) and evicts + disposes the LRU unpinned track via existing `disposeTrack` only when over cap. Layout switches must not leak scene objects or retain disposed tracks; cache stats exposed for tests.
- **D-22:** Add cached/local-window nearest-segment lookup: a per-caller locator/hint (last matched segment per player car and rival) searches a wrapped local window around the hint (e.g. ±32 segments), falling back to a full scan when there is no hint, the hit lands on the window boundary, or the distance is unexpectedly large. Results must match the existing full `track.nearest(x,z)` exactly within floating tolerance; keep `track.nearest` correct for all existing callers and update hot per-car call sites in `main.js` to keep their own hint. Reuses must remain safe across resets/teleports/shortcuts/mode changes. Prefer a pure query helper usable in Node benchmarks.
- **D-23:** Add `scripts/bench.mjs` + `npm run bench` (new script; all existing scripts preserved), pure Node with no DOM/WebGL. Fixed deterministic inputs measure current fixed-step `stepCar` cost and nearest lookup cost (full scan vs local-window hit vs fallback) with warmup and median-of-batches; emit readable + JSON output with environment metadata (date, Node, OS/CPU, git commit). Commit a baseline under `benchmarks/baseline.json` (`--write-baseline` to refresh) **before** any physics-rate work; `--check` compares against generous, non-brittle ceilings (e.g. 4–5× baseline) so CI catches only gross regressions, and Phase 3 can compare its new kernel against the recorded baseline.

#### Cross-cutting compatibility guardrails
- **D-24:** Additive only: preserve 12 cars, 24 circuits, existing `tarmac.*` keys/formats, DOM IDs/selectors used by tests, `window.__tarmac` dev hooks, gyro static mapping and motion-lead behavior, npm script names, `/TRAMAC/` base, Vite 8 + Three.js + vanilla JS/no framework, MIT/clean-room constraints, and the live dev server on 5173 + relay 4174/4175 (tests must not restart, bind over or disturb them). No new runtime dependency in Phase 1.

### the agent's Discretion
Auto mode (`--auto`, YOLO): all gray areas were auto-selected with the recommended options above. Exact numeric limits (window size, cache capacities, rate-limit buckets/caps, recovery timeout), banner/overlay wording, internal module names beyond the shared seams above, and test fixture details are left to the planner/executor within these boundaries.

### Deferred Ideas (OUT OF SCOPE)
- Keyboard remapping/binding capture and conflict swap → Phase 8 (CTRL-01); this phase only builds the focus/context guard it depends on.
- HUD editor focus handling, widget layouts, drag/resize → Phase 7 (HUD-01).
- Versioned storage migrations, IndexedDB for large payloads, storage usage/reset UI → Phase 6/8 as applicable.
- Physics rate increase, slip tyres, validation traces and physicsVersion tagging → Phase 3; Phase 1 records the baseline benchmark only.
- PWA/service-worker offline behavior and graphics presets → Phase 8 (PLAT-01/PLAT-03).
- CSP tightening and extracting the controller page's inline script/styles into separate assets beyond the shared protocol module → later hardening, not required by QUAL-01..06.
- Richer cache instrumentation UI, adaptive quality/pixel-ratio scaling, low-FPS hints → not in Phase 1 scope.

</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| QUAL-01 | Typing in garage/profile text inputs and using open modals never steers or triggers race hotkeys, and race hotkeys fire only in active driving context | Shared pure classifier in `src/focus-guard.js`; guard at top of `createInput` keydown/keyup (`src/input.js:330-375`); `focusin` clears held keys; centralized modal/Escape router in `src/main.js` replacing partial listener at `:4967-4979`; regression tests in browser harness. |
| QUAL-02 | Controller relay rejects malformed URL paths with 400 without crashing, serves only files inside the public root, matches its room-code rules to the controller page, requires a valid pairing token/Origin for WebSocket pairing, trims `/api/info` disclosure, and rate-limits requests | Shared `src/controller-protocol.js`; crash-proof URL/decode and `path.relative` containment in `scripts/controller-server.mjs`; per-run token + Origin allowlist + token-gated `/api/info` and `/ws`; caps/rate limits/cleanup; `src/remote.js` and `public/controller.html` consume shared protocol and append token; negative Node/browser tests. |
| QUAL-03 | When browser storage writes fail (quota, private mode, blocked), the game keeps running and shows a non-blocking warning banner instead of failing silently | Central `src/persistence.js` wrapping injectable storage backend; all `src/*` localStorage sinks routed through it; write/remove failure records health and queues one non-blocking `#storage-warning` (`role="status"`, dismiss); Playwright mocking `setItem` throws verifies live UI and banner. |
| QUAL-04 | A WebGL-unavailable start shows a readable fallback screen, and a lost WebGL context recovers or explains the failure instead of leaving a blank canvas | `src/boot.js` + `src/boot-guard.js` dynamic import of `main.js`, WebGL2 probe, static accessible `#webgl-fallback`; renderer canvas `webglcontextlost`/`webglcontextrestored` handling holding loop and preserving state; browser checks with stubbed `getContext` and `WEBGL_lose_context`. |
| QUAL-05 | CI runs `smoke`, `build`, `test:controls`, `test:features` and `check:prod` on pull requests, with deterministic headless browser setup and test data isolation | Shared `scripts/browser.mjs` resolver + `scripts/test-harness.mjs` ephemeral Vite/relay lifecycle and error collectors; migrate three browser suites off hardcoded Edge/5173/4174/4399 assumptions; Chromium install + full gate set in `ci.yml` and `deploy.yml`; no new dependencies. |
| QUAL-06 | Car-model and track caches are bounded with eviction, nearest-track-segment lookup uses a cached/local window, and a reproducible baseline benchmark is recorded before physics work starts | Pinned/unpinned LRU in `src/car-model.js` + remove eager rival warm-up; two-layout pinned LRU in `src/main.js` using `disposeTrack`; pure local-window nearest helper with per-caller hints in `src/main.js`; `scripts/bench.mjs` + `benchmarks/baseline.json` + CI `--check`. |

</phase_requirements>

## Summary

Phase 1 is an additive hardening pass over an existing 59k-line vanilla ES-module game. The repo already contains every seam the phase needs: a single keyboard sink (`src/input.js`), one production composition root (`src/main.js`), a dependency-injectable local relay (`scripts/controller-server.mjs`), three Playwright-core browser suites, and pure Node-testable modules. No external sources or packages are required; research was verified against the checked-in code and installed `three`/`playwright-core` distributions.

The highest-risk work is not algorithmic but contract-preservation: protocol changes touch four files plus tests simultaneously; focusing a modal must not regress the 6,580-line feature suite or the exact gyro contract; cache eviction must not dispose a mounted/shared scene; and the test harness must stop touching fixed dev ports (`5173`/`4174`/`4175`) while every existing assertion stays intact. Three concrete discrepancies were found and must be handled by the plan: (1) local `playwright-core` 1.66.0 expects Chromium revision 1259, which is **not** installed in this workspace (only 1254 is present), so the browser resolver must `existsSync`-check `executablePath()` and fall back to Edge/Chrome locally while CI installs 1259; (2) `src/rivals.js` has no `nearest`/`terrainHeight` callers today, so D-22's "rival hint" is a generic locator capability, not an existing call site to rewrite; (3) the controller page is currently a classic inline script, so consuming a shared ES module requires converting it to `<script type="module">` (still inline) and serving the shared module from the relay.

**Primary recommendation:** Build the seam modules and shared test harness first (Wave 1), because QUAL-02, QUAL-04, QUAL-06 and the harness migration all add regression tests that depend on the isolated ephemeral-port harness and the pre-existing `window.__tarmac` contract.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Keyboard focus classifier & held-key clearing (QUAL-01) | Browser / Client (`src/focus-guard.js`, `src/input.js`) | DOM events (`focusin`, `keydown/keyup`) | Input events and focus live only in the browser; classifier is pure so Node tests can exercise it. |
| Modal/hotkey context routing (QUAL-01) | Browser / Client (`src/main.js`) | — | `modalOpen()`, session state, and modal close functions are all owned by the composition root. |
| Relay protocol constants, room/token rules (QUAL-02) | Shared pure module (`src/controller-protocol.js`) | Local companion relay + browser game client + phone page | Pure ES module importable by Node, Vite browser bundle and relay-served controller page. |
| URL/decode crash-proofing, static containment, rate limits, Origin/token admission (QUAL-02) | Local companion relay (`scripts/controller-server.mjs`) | Local browser CORS preflight-free GET | Network boundary is the Node HTTP/HTTPS/WS server; token and Origin must be checked before room mutation. |
| Pairing URL construction & stale-token error state (QUAL-02) | Browser / Client (`src/remote.js`) | Relay `/api/info` | Only the page can assemble the LAN URL from `lan`, room and fresh token; persisted token is never trusted. |
| Persistence adapter, health state & failure banner (QUAL-03) | Browser / Client (`src/persistence.js` + `src/main.js` DOM) | Browser `localStorage` | Storage API is browser-only; adapter is injectable for Node tests; UI banner lives in DOM. |
| WebGL pre-flight, startup fallback (QUAL-04) | Browser / Client (`src/boot.js`, `src/boot-guard.js`, `index.html` static panel) | Vite entry | Must run before importing Three/main so failure never depends on game styles or modules. |
| Context loss hold/resume (QUAL-04) | Browser / Client (`src/main.js` renderer canvas + loop, Three.js `WebGLRenderer`) | Three.js internal listeners | Canvas events belong to the renderer owner; loop hold/reset must be coordinated with accumulator/timing. |
| Playwright browser resolution, isolated Vite/relay lifecycle, error collection (QUAL-05) | Node tooling (`scripts/browser.mjs`, `scripts/test-harness.mjs`) | Chromium/Chrome/Edge binary | Test processes own servers/ports/browser contexts; app code only accepts a test-only relay port override. |
| Car-model / track bounded LRU caches & nearest local-window helper (QUAL-06) | Browser / Client (`src/car-model.js`, `src/main.js`, `src/track-query.js`/pure helper) | Node benchmark (`scripts/bench.mjs`) | Cache ownership sits with scene builders; pure query helper lets Node benchmark the same code path. |
| CI gates & baseline benchmark (QUAL-05/06) | CI (`.github/workflows/ci.yml`, `deploy.yml`) | Node scripts | Reproducible headless execution and failure gating happen in workflows. |

## Project Constraints (from GEMINI.md)

Verbatim directives from `.agents/GEMINI.md:15-22` (treat as locked, equal to CONTEXT.md):

- **Tech stack:** "Vanilla JS ES modules + Three.js + Vite, no UI framework and no TypeScript migration; all game assets bundled locally; single Vite HTML entry. Keep Node-only tooling in `scripts/`/optional companion server." `[CITED: .agents/GEMINI.md:15]`
- **Platform:** "Static GitHub Pages deploy with `/TRAMAC/` base; must not require a backend for core play. New online features must be optional." `[CITED: .agents/GEMINI.md:16]`
- **Backwards compatibility:** "Preserve existing 12 cars, 24 circuits, modes, localStorage keys, `window.__tarmac` dev hooks (dev-only, stripped in prod), and all existing npm scripts/tests. Keep CI and Deploy green; verify live Pages after code pushes." `[CITED: .agents/GEMINI.md:17]`
- **Gyro contract:** "Exact static gyro mapping values and lead/settle behaviour must stay unchanged (tests in `scripts/controls-check.mjs` assert `0.583`/`0.479`, 30° lock, 0.04 deadzone, sensitivity 0.5–2.0, moving-only predictive lead ≤ 140 ms)." `[CITED: .agents/GEMINI.md:18]`
- **Performance:** "Keep driving at 60 fps pacing, input-change early redraw, adaptive render scale, capped pixel ratio; do not add input latency (phone send/relay/input→render currently ~4 ms median input→render) and keep the existing redraw-on-input path." `[CITED: .agents/GEMINI.md:19]`
- **Licensing:** "TARMAC code MIT; model licences in `CREDITS.md` preserved (two CC BY-NC-SA models non-commercial); clean-room feature implementations only." `[CITED: .agents/GEMINI.md:20]`
- **Environment safety:** "Never change VPN/network state or kill unrelated processes; keep local dev server on `5173` and relay on `4174`/`4175`." `[CITED: .agents/GEMINI.md:21]`
- **Workflow:** "Build one feature per phase; each phase ships with Node/headless verification and keeps `smoke`, `test:controls`, `test:features`, `capture`, `check:prod` green where affected." `[CITED: .agents/GEMINI.md:22]`

Additional convention constraints relevant to this phase: named exports only, no default exports or barrels in `src/`; pure modules must not import `three` or touch DOM/window; `window.__tarmac` assigned only inside `if (import.meta.env.DEV)`; no new logging in browser code except existing non-fatal warnings. `[CITED: .agents/GEMINI.md:137-140, 190]`

## Standard Stack

### Core (all pre-existing; no new dependencies per D-24)
| Library | Version | Purpose | Why Standard / Verified |
|---------|---------|---------|-------------------------|
| `three` | 0.187.0 | WebGL2 renderer, scene, GLTF/KTX2/Meshopt car loading | Already the entire 3D engine; r187 `WebGLRenderer` is WebGL2-only and owns context loss/restore hooks. `[VERIFIED: package.json:18-23 — "three": "^0.187.0"]` |
| `vite` | 8.4.2 | Dev/build tooling, single HTML entry | Existing build/dev stack; CLI `--base=/TRAMAC/` in deploy. `[VERIFIED: package.json:24-27 — "vite": "^8.4.2"]` |
| `ws` | 8.23.2 | Relay WebSocket server + test WS clients | Existing relay dependency; `maxPayload: 8192` already set. `[VERIFIED: package.json:18-23 — "ws": "^8.23.2"]` |
| `selfsigned` | 5.5.0 | Self-signed TLS cert on 4175 | Required for phone gyro secure context; unchanged. `[VERIFIED: package.json:18-23 — "selfsigned": "^5.5.0"]` |
| `qrcode-generator` | 2.0.4 | Lazy QR rendering in `src/main.js` | Existing pairing QR; unchanged. `[VERIFIED: package.json:18-23 — "qrcode-generator": "^2.0.4"]` |
| `playwright-core` | 1.66.0 | Headless browser automation for test suites | Existing devDependency; no browser download included. `[VERIFIED: package.json:24-27 — "playwright-core": "^1.66.0"]` |

Runtime: Node.js 22 in CI (`node-version: 22`), local verified Node `v26.14.0` / npm `11.21.3`; `"type": "module"` in `package.json:5`. No TypeScript, no UI framework, no test framework beyond Node built-ins and existing `playwright-core`.

### Supporting (built-ins / repo-local, not npm)
| Tool / Module | Version | Purpose | When to Use |
|---------------|---------|---------|-------------|
| Node built-in `node:test` + `node:assert/strict` | Node 22+ | Pure unit tests for `focus-guard`, `controller-protocol`, `persistence` adapter, nearest query helper, cache policy | New `tests/*.test.mjs` run via `node --test tests/*.test.mjs`; recommended by stack verdict, zero dependencies |
| `src/car-physics.js` `stepCar` | repo | Deterministic fixed-step 120 Hz physics, pure Node | Benchmark target; header states "Runs at a fixed 120 Hz in the browser and in plain Node for tests." `[VERIFIED: src/car-physics.js:4 — "Runs at a fixed 120 Hz in the browser and in plain Node for tests."]` |
| `src/track-math.js` | repo | Pure track math (`pointAt`, `speedAtDistance`, etc.) | Deterministic fixture generation for bench and nearest tests; has no imports |
| Playwright-core CLI (`node_modules/.bin/playwright-core`) | 1.66.0 | Browser install in CI: `npx playwright-core install --with-deps chromium` | CI/deploy only; not run locally if a browser already exists |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Vanilla ES module seam modules | New framework/utility dependencies (e.g. rate-limit lib, schema lib) | Rejected: D-24 forbids new runtime deps; additions are small pure modules. |
| Node built-in `node:test` | Vitest/Jest/Playwright Test | Rejected: none installed; stack verdict explicitly blesses `node --test`; keeps CI install lean. |
| Shared Playwright-core resolver | System Edge only / downloading a second browser tool | Rejected: Linux CI has no Edge and D-16 requires Chromium resolved through existing `playwright-core`. |

**Installation (Phase 1):** no `npm install` of new packages. CI-only browser install:
```bash
npx playwright-core install --with-deps chromium
```
`[ASSUMED]` this command succeeds on `ubuntu-latest`; the local CLI help confirms the subcommand exists (`install --with-deps`, `--dry-run`, `--only-shell`), but it was not executed against CI in this session.

**Version verification notes:**
- Installed `playwright-core` expects Chromium revision `"1259"` `[VERIFIED: node_modules/playwright-core/browsers.json:4-10 — "name": "chromium", "revision": "1259", "browserVersion": "160.0.8195.19"]`. Local `%LOCALAPPDATA%\ms-playwright` only contains `chromium-1254` / `chromium_headless_shell-1254`, so `chromium.executablePath()` points at a non-existent `chromium-1259` path. Resolver must check `existsSync(exe)` before returning it.
- Local browsers verified present: `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`, `C:/Program Files/Google/Chrome/Application/chrome.exe`.

## Package Legitimacy Audit

**No new packages are installed or recommended in Phase 1.** All dependencies listed above already exist in `package.json`/`package-lock.json`; D-24 explicitly requires "No new runtime dependency in Phase 1."

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `three` 0.187.0 | npm (existing) | mature | n/a (pre-installed) | github.com/mrdoob/three.js | N/A — pre-existing | Approved as-is; no install task |
| `ws` 8.23.2 | npm (existing) | mature | n/a (pre-installed) | github.com/websockets/ws | N/A — pre-existing | Approved as-is; no install task |
| `selfsigned` 5.5.0 | npm (existing) | existing | n/a (pre-installed) | npm package | N/A — pre-existing | Approved as-is; no install task |
| `qrcode-generator` 2.0.4 | npm (existing) | mature | n/a (pre-installed) | github.com/kazuhikoarase/qrcode-generator | N/A — pre-existing | Approved as-is; no install task |
| `playwright-core` 1.66.0 | npm (existing) | mature | n/a (pre-installed) | github.com/microsoft/playwright | N/A — pre-existing | Approved as-is; CI installs its Chromium binary, not a new package |
| `vite` 8.4.2 | npm (existing) | mature | n/a (pre-installed) | github.com/vitejs/vite | N/A — pre-existing | Approved as-is; no install task |

**Packages removed due to `[SLOP]` verdict:** none.
**Packages flagged as suspicious `[SUS]`:** none.
**New package additions requiring `checkpoint:human-verify`:** none. Do not let the CI Chromium browser download be mistaken for a dependency addition; it uses the already-locked `playwright-core` package.

## Architecture Patterns

### System Architecture Diagram

```text
                         [index.html: module entry]
                                     |
                          (boot.js dynamic import)
                                     v
   +------------------+   probe WebGL2 / catch import+start   +----------------------+
   | boot-guard.js    |--------------------------------------->| static #webgl-fallback|
   | pure-ish helpers |                                        +----------------------+
   +------------------+
            | success
            v
   +---------------------------------------------------------------+
   | src/main.js (composition root)                                |
   |  renderer canvas <- webglcontextlost/restored -> loop hold    |
   |  inputApi <- createInput(handlers) <- focus-guard.js          |
   |  modal router (Escape/Enter) -> closeX()/togglePause()        |
   |  track cache (<=2, active pinned) -> track-query local window |
   |  car-model pinned/unpinned LRU <- GLB loader                  |
   |  persistence adapter -> localStorage | health -> #storage-warn|
   +----------------------+---------------------+------------------+
                          |                     |
                          v                     v
                 [src/rivals.js]         [src/remote.js]
                 on-demand models        /api/info (token) + WS
                          |                     |
                          |       +-------------v------------------+
                          |       | scripts/controller-server.mjs  |
                          |       | Origin allowlist + per-run token|
                          |       | rate/caps/clean URL/path safety |
                          |       | serves /controller, /controller-|
                          |       | protocol.js, static dist        |
                          |       +-------------+------------------+
                          |                     |
                          |                     v
                          |       [public/controller.html module]
                          |       imports shared protocol; appends token
                          v
   +---------------------------------------------------------------+
   | Pure modules imported by both browser + Node tests/bench      |
   |  controller-protocol.js | focus-guard.js | persistence.js      |
   |  track query helper (over points array) | car-physics.js       |
   +---------------------------------------------------------------+
                          ^
                          | ephemeral ports injected before page scripts
   +---------------------------------------------------------------+
   | scripts/browser.mjs + scripts/test-harness.mjs                |
   |  resolve browser -> Vite dev (port 0) + relay (ephemeral)    |
   |  fresh context/storage, error collector, finally cleanup      |
   +---------------------------------------------------------------+
```

### Recommended Project Structure
```text
src/
├── focus-guard.js       # NEW pure editable/control target classification
├── controller-protocol.js # NEW shared ports/room/token/message limits (pure)
├── persistence.js       # NEW central storage adapter, injectable backend, health
├── boot-guard.js        # NEW pure WebGL probe + fallback helpers (testable in Node)
├── boot.js              # NEW browser entry: probe, dynamic import main, fallback UI
└── track-query.js       # NEW (or inside track-math) pure full/local nearest query over points
scripts/
├── browser.mjs          # NEW cross-platform Playwright executable resolver + launch options
├── test-harness.mjs     # NEW ephemeral Vite/relay lifecycle, URL, diagnostics collectors
├── foundation-check.mjs # NEW browser checks QUAL-01/03/04 (+ relay negative integration if not in controls)
├── bench.mjs            # NEW deterministic Node benchmark + --check/--write-baseline/--json
└── (modified) controller-server.mjs, controls-check.mjs, features-check.mjs,
               prod-check.mjs, capture.mjs, diag.mjs
tests/
├── focus-guard.test.mjs
├── controller-protocol.test.mjs
├── persistence.test.mjs
├── nearest-query.test.mjs
└── controller-server.test.mjs
benchmarks/baseline.json  # NEW committed baseline (generated before Phase 3)
```

### Pattern 1: Guard at the single keyboard sink + centralized modal router (QUAL-01)

**What:** `src/focus-guard.js` exports pure helpers, e.g. `isGuardedFocusTarget(target)` and
`isActiveDrivingContext({ running, paused, raceFinished, modalOpen })` (names at executor discretion).
Classifier returns true for `input` (every type), `textarea`, `select`, `[contenteditable]`/
`isContentEditable`, and focused interactive controls (`button`, `a[href]`, `[role="button"]`).
Duck-type against `tagName`/`type`/`isContentEditable`/`getAttribute` so Node tests can pass plain objects.

**Why here:** `createInput` is the only keyboard sink and currently has no focus guard: its handler
begins with `if (DRIVE_KEYS.has(event.code)) event.preventDefault(); keys.add(event.code); if (event.repeat) return;`
`[VERIFIED: src/input.js:333-336 — "if (DRIVE_KEYS.has(event.code)) event.preventDefault(); keys.add(event.code); if (event.repeat) return;"]`,
with `DRIVE_KEYS` containing `"ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD", "Space"`
`[VERIFIED: src/input.js:1-11 — "const DRIVE_KEYS = new Set([ \"ArrowUp\", \"ArrowDown\", \"ArrowLeft\", \"ArrowRight\", \"KeyW\", \"KeyA\", \"KeyS\", \"KeyD\", \"Space\", ]);"]`. Guard must run before those lines in both
`onKeyDown` and `onKeyUp`, and a `focusin` listener calls `keys.clear()` alongside the existing
`window.addEventListener("blur", () => keys.clear())` `[VERIFIED: src/input.js:375 — "window.addEventListener(\"blur\", () => keys.clear());"]`.

**Context wiring:** `onKeyDown` switch maps `Enter→onStart`, `Escape→onPause`, `KeyR→onReset`, `KeyC→onCamera`,
`KeyM→onMute`, `KeyV→onReplay`, `KeyP→onPhoto`, `KeyQ→onQuit` `[VERIFIED: src/input.js:338-341 — "switch (event.code) { case \"Enter\": handlers.onStart?.(); break; case \"Escape\": handlers.onPause?.(); break; case \"KeyR\": handlers.onReset?.(); break; case \"KeyC\": handlers.onCamera?.(); break;"]` and `[VERIFIED: src/input.js:351-362 — "case \"KeyM\": handlers.onMute?.(); break; case \"KeyV\": handlers.onReplay?.(); break; case \"KeyP\": handlers.onPhoto?.(); break; case \"KeyQ\": handlers.onQuit?.(); break;"]`. Currently
handlers in `main.js:4046-4096` use ad-hoc modal checks per action; `modalOpen()` covers
`controlsUi.modal`, `creditsModal`, `challengeModal`, `careerModal`, `shareModal`, `resultsEl`, `replayActive`, `photoActive`
`[VERIFIED: src/main.js:3927-3937 — "return ( !controlsUi.modal.hidden || !creditsModal.hidden || ... || replayActive || photoActive );"]`.
The existing partial Escape listener only closes controls/credits/career and calls
`stopImmediatePropagation` `[CITED: src/main.js:4967-4979]`; replace it with one router shared by `onPause` (keyboard Escape)
and the existing gamepad/pad pause paths so:
- Escape closes any open modal (`controls`, `credits`, `challenge`, `career`, `share`, results/replay/photo exit as appropriate) even when focus is in a modal input.
- Escape with no modal while `running && !paused && !raceFinished` toggles pause; while paused Enter or Escape resumes.
- Enter/Space on focused buttons stay native (guard runs first in `createInput`; do not bind global capture handlers that call `preventDefault` on them).
- Q is documented on the pause screen (`index.html:574-577`) and current `onQuit` only fires when `paused` (`src/main.js:4050-4051`); see Open Questions for the ambiguity with D-03's "active driving" list.

### Pattern 2: Shared protocol + hardened relay (QUAL-02)

**What:** One pure ES module `src/controller-protocol.js` exports the default ports (`4174`/`4175`), the room alphabet, a single four-character room pattern (`^[A-Z0-9]{4}$`), the token query parameter name, token byte length, caps (`MAX_PADS_PER_ROOM`, `MAX_ROOMS`, payload limit 8192) and message/command allowlists. It imports nothing and touches no DOM/Node globals.

**Drift being removed:** server currently uses a different rule and hardcodes the port:
`const DEFAULT_PORT = 4174; const ROOM_RE = /^[A-Z0-9]{4,8}$/;`
`[VERIFIED: scripts/controller-server.mjs:11-12 — "const DEFAULT_PORT = 4174; const ROOM_RE = /^[A-Z0-9]{4,8}$/;"]`,
while the game client already uses `const ROOM_PATTERN = /^[A-Z0-9]{4}$/;` alongside `CONTROLLER_PORT = 4174`, `ROOM_ALPHABET`, `STORAGE_ROOM = "tarmac.phone.room"`, `STORAGE_URL = "tarmac.phone.url"`
`[VERIFIED: src/remote.js:1-5 — "const CONTROLLER_PORT = 4174; const ROOM_ALPHABET = \"ABCDEFGHJKLMNPQRSTUVWXYZ23456789\"; const STORAGE_ROOM = \"tarmac.phone.room\"; const STORAGE_URL = \"tarmac.phone.url\"; const ROOM_PATTERN = /^[A-Z0-9]{4}$/;"]`.
The controller page has its own room regex and hardcoded `/ws` URL `[CITED: public/controller.html:1750-1752, 1807-1867]` and is currently a classic inline script, not a module `[CITED: public/controller.html:1126-1887]`.

**Server changes in `scripts/controller-server.mjs`:**
- Import shared constants; delete local `ROOM_RE`/port literals. Serve `GET /controller-protocol.js` straight from `src/controller-protocol.js` with `content-type: text/javascript; charset=utf-8` and `cache-control: no-store` (so dev and standalone both work without a build step; `public/controller.html` `<script type="module">` imports it).
- **Ephemeral port correctness:** current signature `{ port = DEFAULT_PORT, httpsPort = port + 1, ... }` `[VERIFIED: scripts/controller-server.mjs:146-152 — "export function createControllerServer({ port = DEFAULT_PORT, httpsPort = port + 1, host = \"0.0.0.0\", root = process.cwd(), logger = console, } = {}) {"]` breaks when tests pass `port: 0` (httpsPort becomes `1`). Default `httpsPort` only when `port !== 0`, allow `httpsPort: 0` explicitly, capture actual `server.address().port` / `secureServer.address().port` in `listen()`, and return/expose those bound values for `/api/info` and the handle. Keep default `4174`/`4175` unchanged for dev.
- **Token:** generate at server construction (or `listen`) with `crypto.randomBytes(16)` (≥128-bit), encode URL-safe, never log. Compare via `crypto.timingSafeEqual` on equal-length buffers. Rotate per server instance/listen (per relay run).
- **Origin allowlist:** options `{ allowedOrigins }` (plus env override); defaults include `http://localhost:5173`, `http://127.0.0.1:5173`, `[::1]` equivalents, `http://localhost:4173`, `http://127.0.0.1:4173`, `https://unknown-fig.github.io`, and same-origin relay pages derived from `req.socket.encrypted ? "https" : "http"` + `Host`. Normalize by exact origin string; never suffix-match. For `/api/info`, if Origin is missing or not allowed return 403 with no CORS header; if allowed reflect that exact Origin + `Vary: Origin`. `/api/info` payload becomes exactly `{ ok, port, httpsPort, secure, lan, token }` (drop `addresses`, `interfaces`, `rooms`). `httpsPort` is `null` until TLS is ready, matching current `secureReady` behavior `[VERIFIED: scripts/controller-server.mjs:209-219 — "JSON.stringify({ ok: true, port, httpsPort: secureReady ? httpsPort : null, secure: secureReady, lan: list.find((item) => !item.linkLocal)?.address ?? null, addresses: list.map((item) => item.address), interfaces: list.map(({ name, address }) => ({ name, address })), rooms: rooms.size, })"]`.
  - Note: `/api/info` is Origin-gated only (it must return the token to the allowlisted game page); `/ws` requires Origin **and** token. Do not add a token requirement that makes the token undiscoverable to the game page.
- **WS admission:** validate Origin, token, room (`ROOM_PATTERN`), role (`game|pad`) and per-IP failed-join rate limit before `getRoom`/socket registration. Because browser WebSocket cannot inspect HTTP 401/403, reject bad WS admission by accepting the upgrade then immediately closing with a documented app code/reason (e.g. `4401` bad/stale token, `4403` bad/missing Origin, `4429` rate-limit/room full/pad cap) **before** sending hello or mutating `rooms`; keep HTTP `401/403` allowed for non-browser clients. Inspector tests can assert the close code/reason. Ensure room creation only occurs after successful admission.
- **Rate limits/caps:** simple per-IP fixed-window/token-bucket HTTP limiter -> `429` (configurable, generous defaults), failed-WS-join limiter, `pads.size >= MAX_PADS_PER_ROOM` closes new pad with app code, `rooms.size >= MAX_ROOMS` refuses new room (existing-room joins still allowed). Keep `maxPayload: 8192` `[VERIFIED: scripts/controller-server.mjs:268 — "const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });"]`; validate envelope minimally (`message.type` string, existing command allowlist), keep input/status/event shapes and existing hello/pads/game/error messages byte-compatible. Clean up interval timers, upgrade sockets, `wss.clients` on `close()`.
- **Crash-proof URLs/paths:** wrap `handleRequest`/`handleUpgrade` bodies in try/catch; safe URL parser returning `null` -> 400/destroy; `decodeURIComponent` try/catch -> `400 Bad Request` for `/%`/bad escapes. `serveStatic` currently relies on `resolved.startsWith(path.resolve(distDir))` `[VERIFIED: scripts/controller-server.mjs:180-186 — "const resolved = path.resolve(filePath); if (!resolved.startsWith(path.resolve(distDir))) { res.writeHead(403); res.end(\"Forbidden\"); return; }"]`, which accepts sibling `dist-evil`; replace with `path.relative` containment (`rel === ""` or startsWith `..`/isAbsolute -> 403), reject NUL, confirm regular file, 404 missing. Handle `/` redirect preserving both `room` and `token` when redirecting `?room=...` to `/controller`; keep `/health`, `/controller`, `/controller.html`, static `dist/` and `/TRAMAC/` production assets working.

**Client changes:**
- `src/remote.js`: import shared constants. `fetchServerInfo()` tries relay origin(s) on default/override ports; remove port-number prose or build from constants. Accept a test-only runtime override injected before scripts (e.g. `globalThis.__TARMAC_CONFIG__ = { relayPort }`, read alongside default) to replace hardcoded 4174/4175. `phoneHost` must use only `info.lan` (remove `info.addresses` fallback) with sane fallback (window hostname / `127.0.0.1`). Token is used only from fresh `/api/info`; never persist it as trusted and never read from `state.url`. Build pairing URL every `connect()`/`regenerate()` as `${secure ? "https" : "http"}://${lan}:${secure ? info.httpsPort : info.port}/controller?room=${room}&token=${encodeURIComponent(token)}`; fix `regenerate()` which currently derives the room from the old URL and would carry a stale token. Map stale rejection (relay restarted) to readable `state.error` containing "Scan a fresh QR code from the game." Keep persisted `tarmac.phone.room`/`tarmac.phone.url` keys and reconnect-from-saved-room behavior; QR keeps HTTPS/`wss` when `info.secure` so gyro stays in secure context.
- `public/controller.html`: change inline script to `<script type="module">` importing `./controller-protocol.js` (relative works when served at `/controller` because route `/controller-protocol.js`); read `room` and `token` from URLSearchParams, validate room via shared pattern, preserve token (and any query params) through `history.replaceState`; dial `${protocol}//${location.host}/ws?role=pad&room=${encodeURIComponent(room)}&token=${encodeURIComponent(token)}`. On close with auth codes or missing token show a readable "Scan a fresh QR code from the game." message and return to room gate. Keep gyro constants and lead logic untouched `[CITED: public/controller.html:1159-1175]`.
- Test-only relay port config must be readable from `remote.js` without exposing it in production UI; default remains shared constants.

### Pattern 3: Central persistence adapter with queued non-blocking warning (QUAL-03)

**What:** `src/persistence.js` is a pure-ish module usable in browser and Node. Export a factory (e.g. `createPersistence({ getStorage, onFailure } = {})`) and a shared default instance used by `src/*`. `getStorage` resolves storage lazily inside `try/catch` on every access — this is required because merely reading `window.localStorage` can throw `SecurityError` in blocked/private contexts.

**API shape (recommended):**
```js
// returns { ok: true, value } or { ok: false, error }
readRaw(key, fallback = null)
writeRaw(key, value)      // never throws; emits failure on false
removeRaw(key)            // never throws; emits failure on false
readJson(key, fallback)   // parse failure/absent -> fallback; reports read health only
writeJson(key, value)     // JSON.stringify guarded; emits failure on false
getHealth()               // { status: "ok" | "degraded", lastFailure, failedWrites, canWrite }
subscribe(listener)       // listener(event) for first write failure; returns unsubscribe
notifyUiMounted()         // flushes a failure that occurred before DOM was ready
dismissWarning()          // marks banner dismissed for this session
```
All operations swallow exceptions. Reads return defaults and update health (`lastReadError`) without requesting the banner (D-12 only requires banner on write/remove failure). Writes/removes set `status: "degraded"`, invoke listeners once (deduplicated "warned" flag), and never mutate caller state.

**Migration of existing sinks (all must route through the adapter):**
- `src/main.js`: replace the try/catch localStorage helpers (read/write/readNumber/remove around `:467-504`), init reads (`:508-534`), selected-car write (`:579`), volume/mute (`:588-595`), `loadBest/saveBest` (`:844-860`), `readMedal/saveMedal` (`:874-892`), ghost save/load (`:934-979`), challenge best (`:1046-1063`), and audio setters `setAudioVolume`/`toggleAudioMute` (`:4736-4747`). Preserve the existing `readNumber` guard that avoids `Number(null) === 0` `[CITED: src/main.js:484-496]`.
- `src/customization.js`: `loadCustom`/`saveCustom`/`clearCustom` keys `tarmac.custom.<carId>` at lines 83/118/126 `[CITED: src/customization.js:79-130]`.
- `src/input.js`: `readJson`/`storeJson` at `:40-55` using `tarmac.controls` / `tarmac.controls.rest` (`:13-14`).
- `src/remote.js`: `tarmac.phone.room` / `tarmac.phone.url` reads/writes around `:23-31` (keep same payload strings).
- `src/career.js` is pure (no direct storage); `main.js` already handles `tarmac.driver`, `tarmac.helmet`, `tarmac.career` reads/writes via helpers.
- `public/controller.html` phone-only keys (`tarmac.phone.layout`, `tarmac.phone.gyroSens`) stay on the page's own try/catch — D-11 scopes the adapter to `src/*`. Do not alter their formats.
- Leave the existing `readJson/storeJson` fallback semantics and serialization (`JSON.stringify` of same values, raw strings stored as-is) identical so all existing data loads byte-compatibly. No migration/version bump.

**Banner/UI:**
- Static markup in `index.html` (hidden by default), e.g. `<div id="storage-warning" role="status" aria-live="polite" hidden>` with text and a `<button id="storage-warning-dismiss" type="button">Dismiss</button>`. Style in `src/style.css` as a compact non-modal banner (fixed top/bottom, `pointer-events` only on the button, never a backdrop, no focus trap).
- Because storage failures can occur before `index.html` DOM is parsed (e.g. early preference write in `main.js` bootstrap), `subscribe` queues the pending notification; once `main.js` binds the banner (or `notifyUiMounted()` runs after DOM refs), it shows if a failure occurred. At most one display per session: after dismiss (or first show if you choose sticky) later failures only update `getHealth()`. Dismiss only hides; it does not retry writes or clear health.
- Never gate `startEngine`, physics, audio, or UI updates on persistence result: always apply in-memory mutation and DOM update first, then persist best-effort.
- Expose health/status on `window.__tarmac` (e.g. getter `persistenceHealth`, plus optional test helper to flush) inside the existing DEV block `[CITED: src/main.js:5014-5525]`; do not remove/rename any existing member.
- Accessibility: `role="status"` + `aria-live="polite"` on the banner; dismiss button labeled; text plain English: "Progress can't be saved in this browser. You can keep racing, but settings, best laps and career progress may be lost when you close this tab." (wording at executor discretion).

**Test strategy (D-13):** Playwright `context.addInitScript` overriding `Storage.prototype.setItem` (and separately a throwing `localStorage` getter for blocked storage) with `QuotaExceededError`/`SecurityError`. Trigger a setting/customization change, assert live UI/game state changed, banner visible exactly once, `pageerror` count zero, dismiss hides it, a second failing write does not re-show it, and starting/resuming a race still works. Also run existing suites unmodified (normal storage path must still persist).

### Pattern 4: Boot seam + WebGL fallback + context-loss recovery (QUAL-04)

**What:** `index.html` stops loading `src/main.js` directly; it loads `src/boot.js` as the single module entry and contains a static fallback panel + minimal inline critical CSS. `src/boot.js` statically imports pure helpers from `src/boot-guard.js`, probes WebGL2, then `await import("./main.js")`. A failure before the game is usable reveals `#webgl-fallback`.

**Current entry & renderer facts:**
- `index.html` has a single app root `<div id="app"></div>` and loads `<script type="module" src="/src/main.js"></script>` at line 780 `[CITED: index.html:14, 780]`. Styles (`src/style.css`) are imported by `src/main.js`, so fallback styling must live in `index.html` inline `<style>` (or a boot-only stylesheet that is not imported through main/Three). Normal app startup/loading must look unchanged — keep fallback `hidden` until a failure.
- Renderer creation `new THREE.WebGLRenderer({ antialias: (window.devicePixelRatio || 1) <= MAX_RENDER_RATIO, powerPreference: "high-performance" })` then `app.appendChild(renderer.domElement)` occurs at module top level `[VERIFIED: src/main.js:373-376 — "const renderer = new THREE.WebGLRenderer({ antialias: (window.devicePixelRatio || 1) <= MAX_RENDER_RATIO, powerPreference: \"high-performance\", });"]` and `[VERIFIED: src/main.js:390 — "app.appendChild(renderer.domElement);"]`. It can throw synchronously if context creation fails; because it's top-level, dynamic import rejection catches it.
- Three r187 requires WebGL2: `[VERIFIED: node_modules/three/src/renderers/WebGLRenderer.js:59-63 — "This renderer uses WebGL 2 to display scenes. WebGL 1 is not supported since `r163`."]`.

**Boot probe & fallback:**
- `src/boot-guard.js` (pure/injectable, Node-testable) exports `probeWebGL2({ createCanvas } = {})` -> `{ ok, reason }` and fallback state helpers (`showFallback`, message selection, maybe `createBootController` with injected document/location timers). Create a disposable canvas and call `getContext("webgl2")` inside `try/catch`; reject null/falsy or thrown errors. Optionally release probe context via `WEBGL_lose_context` to avoid consuming a context slot. Do **not** use Three in the probe.
- `src/boot.js`: wire reload button (`location.reload()`), install early `error`/`unhandledrejection` watchers scoped to the boot window, run probe. On probe failure -> show fallback immediately and do not import `main.js` (no Three console error/no black canvas). Otherwise dynamic import `main.js`; on rejection -> show fallback. Have `main.js` signal readiness after first successful render (import a tiny callback or expose `window.dispatchEvent(new Event("tarmac:ready"))`), so boot can call `markReady()`; after ready, errors are handled by app, not boot. Expose status for tests in DEV (e.g. `window.__tarmacBoot = { state, fallbackVisible, contextLost, restored }` or via a boot event) — do not rename or move existing `window.__tarmac` members. In production keep dev-only hooks absent.
- Static fallback markup: `<section id="webgl-fallback" role="alert" hidden>` with heading ("TARMAC couldn't start 3D graphics"), plain explanation that WebGL 2 is unavailable or blocked, actionable tips (turn on hardware acceleration in browser settings, update browser/graphics driver, close other 3D tabs, try another browser), and a `<button id="webgl-reload" type="button">Reload</button>`. `boot.js` removes `hidden` and sets a body class (e.g. `webgl-failed`) that hides/disables the app shell via inline CSS so dead controls are not shown/focusable. Keep the text English like existing UI.
- Recovery overlay for context loss: separate static panel (e.g. `#webgl-recovery`, `role="status"`, `aria-live="polite"`, `hidden` by default) or created by boot/main; shows "Graphics context lost — recovering…" with fallback sentence and a Reload button. Must not depend on the lost GL context or Three to render.

**Context loss/restore lifecycle:** Three r187 already registers `webglcontextlost`/`webglcontextrestored` before creating the context, calls `event.preventDefault()`, logs `"WebGLRenderer: Context Lost."`, toggles `_isContextLost`, and on restore calls `initGLContext()`
`[VERIFIED: node_modules/three/src/renderers/WebGLRenderer.js:405-406 — "canvas.addEventListener( 'webglcontextlost', onContextLost, false ); canvas.addEventListener( 'webglcontextrestored', onContextRestore, false );"]`
`[VERIFIED: node_modules/three/src/renderers/WebGLRenderer.js:1117-1131 — "function onContextLost( event ) { event.preventDefault(); log( 'WebGLRenderer: Context Lost.' ); _isContextLost = true; } function onContextRestore( /* event */ ) { log( 'WebGLRenderer: Context Restored.' ); _isContextLost = false;"]`.
App responsibilities on top of Three:
1. In `main.js` after renderer creation, add listeners on `renderer.domElement` for `webglcontextlost` and `webglcontextrestored` (do not rely solely on Three; keep the same event target).
2. On loss: call `event.preventDefault()` (safe/idempotent), set `contextLost = true`, record `contextLostAt`. Show recovery overlay. In `frame(now)` early-return while `contextLost` is true: skip `simulate`, skip `render`, reset timing (`last = now`, accumulator = 0 if held there) and just schedule the next `requestAnimationFrame`. Do not call `togglePause`/`quitToMenu`/reset state, do not mutate `running`, `paused`, `raceClock`, `progress`, `lastIndex`, or lap state. Guard any code path that logs GL errors to avoid per-frame spam.
3. On restore: keep `contextLost` true until a render succeeds (`renderer.render(scene, camera)` with `renderer.getContext().isContextLost() === false`); Three's restore handler rebuilds its GL state/resources during the same event. Once the first post-restore render completes: set `contextLost = false`, reset frame timing (`last = performance.now()` or latest `now`, accumulator = 0, ignore elapsed gap), hide recovery overlay, resume from identical game state.
4. If restore never fires or a render after restore fails, keep the recovery overlay with explanation + Reload action visible; do not leave blank canvas.
5. `frame(now)` currently computes `const dt = Math.min(now - last, 0.1)` `[CITED: src/main.js:5605-5857]` and caps physics at 10 steps; resetting timing avoids catch-up spiral even though existing dt clamp also protects. Existing adaptive render scale (`renderScale` 5826–5839) can stay untouched; Three `render()` already skips when `_isContextLost` `[CITED: node_modules/three/src/renderers/WebGLRenderer.js:1650]`.
6. Consider pausing optional Web Audio engine? Not required; keep state unchanged. Do not call `renderer.dispose()` or recreate renderer on loss.

**Browser test recipes:**
- Forced unavailable: `context.addInitScript` wrapping `HTMLCanvasElement.prototype.getContext` to return `null` for `webgl`/`webgl2` (leave `2d` intact); goto game; assert `#webgl-fallback` visible, contains actionable text, reload button reachable, no canvas gameplay, and no unhandled `pageerror`. If boot probe runs before any Three import, no `WebGLRenderer` console error should occur.
- Context lose/restore: after game is ready/race started, run in page:
  ```js
  const canvas = document.querySelector("#app canvas");
  const gl = canvas.getContext("webgl2");
  const ext = gl.getExtension("WEBGL_lose_context");
  ext.loseContext();
  // assert recovery overlay visible and snapshot/race clock held steady across ~300ms
  ext.restoreContext();
  // wait overlay hidden; assert snapshot resumes and lap/time/progress did not reset
  ```
  Game canvas is appended to `#app`; verify selector in tests. If `ext.restoreContext()` on the stale extension is flaky in headless SwiftShader, call `loseContext()`/`restoreContext()` via fresh `getExtension` on the same context or assert one failure path; plan should keep a deterministic fallback check if restore is unsupported.

### Pattern 5: Shared browser resolver + isolated test harness (QUAL-05)

**What:** two thin Node helpers imported by every browser script (repo convention: `scripts/*.mjs`, no deps):
- `scripts/browser.mjs`: executable discovery + launch/context defaults.
- `scripts/test-harness.mjs`: ephemeral Vite dev server, ephemeral relay (+ TLS), page config injection, error collector, cleanup.

**Browser resolver (`scripts/browser.mjs`):**
- `resolveBrowserExecutable()` precedence: explicit env overrides if set and existing (`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, `CHROME_PATH`, `CHROME_BIN`, `EDGE_PATH` — keep existing env names working), then `chromium.executablePath()` only if `fs.existsSync(path)` is true, then platform candidates (Windows Edge/Chrome paths, macOS Chrome/Edge/Chromium, Linux `google-chrome`, `chromium`, `chromium-browser`, `microsoft-edge`), else throw an actionable error ("Run npx playwright-core install chromium or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH").
- Important verified gap: installed `playwright-core` 1.66.0 expects Chromium revision 1259 `[VERIFIED: node_modules/playwright-core/browsers.json:4-9 — "\"name\": \"chromium\", \"revision\": \"1259\", \"installByDefault\": true, \"browserVersion\": \"160.0.8195.19\", \"title\": \"Chrome for Testing\""]`, while this machine's `%LOCALAPPDATA%/ms-playwright` only has revision 1254. `chromium.executablePath()` therefore returns a non-existent path locally; without `existsSync` gating the harness would fail locally even though Edge/Chrome are installed. CI installs 1259 and takes the preferred path.
- Export `launchBrowser()` / `browserLaunchOptions()`: `chromium.launch({ executablePath, headless: true, args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] })`. Existing suites already launch Edge with these two SwiftShader flags `[CITED: scripts/controls-check.mjs:219-239; scripts/features-check.mjs:2532-2545; scripts/prod-check.mjs:838-875]`; keep them for consistent software WebGL2 in headless CI.
- Export `newContext(browser, options)` helper defaulting `ignoreHTTPSErrors: true` for relay HTTPS pages and fresh storage per context.

**Harness (`scripts/test-harness.mjs`):**
- `startViteDevServer({ root = repoRoot } = {})`: use Vite programmatic API `createServer({ configFile: false, root, server: { host: "127.0.0.1", port: 0, strictPort: false }, logLevel: "error" })` then `await server.listen()`. Why `configFile: false`: the repo config's only non-default hook is `phoneControllerPlugin()` `[CITED: vite.config.js:7-40]` which starts a relay on fixed 4174/4175; bypassing it guarantees tests never touch developer ports. Defaults in config (`port 5173`, `chunkSizeWarningLimit 900`) don't affect dev transform. Return `{ server, url, port, close }` where `url = http://127.0.0.1:${address.port}`. Verify `vite` dev resolves `/src/boot.js`, CSS import, GLB assets; `configFile:false` keeps `public/` asset serving and `/` HTML. Close with `await server.close()` in `finally` (also close sockets; Vite close awaits HTTP server close; if hung, track and destroy sockets? server.close is normally clean after pages closed).
- `startRelay({ root, allowedOrigins, lan = "127.0.0.1", tlsCache } = {})`: `createControllerServer({ root, port: 0, httpsPort: 0, host: "127.0.0.1", logger: null, allowedOrigins, lan, tlsCache }).listen()`; returns `{ relay, port, httpsPort, origin, secureOrigin, close }` using actual bound ports. **Why `host: "127.0.0.1"`/`lan` override:** CI runners' LAN interface list can be empty or unroutable; page pairing needs deterministic host. Production default remains `"0.0.0.0"` + real LAN interface. `tlsCache` option pointing under a unique temp dir avoids parallel tests racing on repo `.tarmac-cache/controller-tls.json`; if not adding option, sequential tests still share cache (acceptable, but parallel-safe temp is better per D-18).
- `configForPage(context, { relayPort, relayHttpsPort })`: `context.addInitScript((cfg) => { window.__TARMAC_CONFIG__ = cfg; }, { relayPort, relayHttpsPort })` before any page navigation. `src/remote.js` reads `globalThis.__TARMAC_CONFIG__?.relayPort` / `relayHttpsPort` alongside shared defaults (production build ignores/absent). This is the only test-only runtime config; never hardcode test ports in app code. Relay origin (`http://127.0.0.1:<vitePort>`) must be in `allowedOrigins` for `/api/info` CORS and game WS Origin.
- `attachErrorCollector(page, { allow = [] } = {})`: listen to `page.on("pageerror")`, `page.on("console", msg => msg.type() === "error")`, `page.on("requestfailed", req => ...)`, and navigation failures (failed or 4xx/5xx main-frame responses if desired). Normalize entries, filter ONLY entries matching explicitly passed predicates/strings, expose `unexpected()`, `assertClean()` (prints all entries + throws/records failure), include URL/text/stack. Print allowed entries in verbose mode for transparency. The collector must be attached before `page.goto`; fresh context/page per scenario group.
- `withPage`/`setupSuite` helper optional to standardize try/finally closing `page`, `context`, `browser`, `relay.close()`, `server.close()`, temp dir removal. Never call `process.exit()` inside helper before finally; suites already accumulate `failed` and set `process.exitCode = 1` at end.
- Pure Node unit tests do not use this harness; they run directly via `node --test tests/*.test.mjs`.
- Add `npm run test:unit` (or run `node --test` in CI directly) while preserving all existing script names; D-19 permits new script names. Add `npm run test:foundation` if QUAL-01/03/04 browser checks live in a new `scripts/foundation-check.mjs`; alternatively fold them into `features-check.mjs` so they run under `test:features`. Either way CI must execute them.

**Why isolation matters (verified couplings to remove):**
- `scripts/controls-check.mjs` header says browser test expects `npm run dev` on 5173 `[CITED: scripts/controls-check.mjs:1-3]`; relay fixed at port 4399 line 62; Edge candidates 219–227; page goto `http://localhost:5173/` line 252; live info from `http://127.0.0.1:4174/api/info` line 323; pairing assertions assume `httpsPort === port + 1` lines 326–337; raw Node WS clients connect without Origin/token (many lines 82–198, 368, 2389, 2546).
- `scripts/features-check.mjs` hardcodes `http://localhost:5173` at lines 788, 2554, 3857, 4068, 4744 and probes Edge at 2532–2539, launches at 2541–2545.
- `scripts/prod-check.mjs` has its own `findBrowser()` at 838–875 and launches at line 147, builds/serves under `/TRAMAC/` itself, checks no `window.__tarmac` in prod at 343–347, and collects console/page/request errors at 974–987 / 1291–1294.
- All three launch a browser before failing on ports; after migration, no default test path should listen on 5173/4174/4175. Verify in tests by starting a dummy listener? Optional; ephemeral port 0 guarantees OS assignment.

### Pattern 6: Bounded caches, local-window nearest lookup, baseline benchmark (QUAL-06)

#### 6a. Pinned/unpinned LRU for prepared car models
- Current unbounded cache: `const preparedCache = new Map();` `[VERIFIED: src/car-model.js:383 — "const preparedCache = new Map();"]`; `loadPrepared(spec)` returns a cached promise or stores a new one and deletes on rejection `[VERIFIED: src/car-model.js:1155-1157 — "function loadPrepared(spec) { const cached = preparedCache.get(spec.id); if (cached) return cached;"]` and `[VERIFIED: src/car-model.js:1175-1177 — "preparedCache.set(spec.id, promise); promise.catch(() => preparedCache.delete(spec.id)); return promise; }"]`.
- Eager warm-up to remove: `warmRivals()` calls `preloadRivalModels(key)` `[VERIFIED: src/main.js:1231-1236 — "function warmRivals() { const key = carModel.id; if (rivalWarmKey === key) return; rivalWarmKey = key; preloadRivalModels(key).catch(() => {}); }"]`, which preloads all 11 other cars `[VERIFIED: src/rivals.js:114-120 — "export function preloadRivalModels(playerCarId) { return Promise.all( CAR_ORDER.filter((id) => id !== playerCarId).map((id) => preloadCarModel(id) ) ); }"]`. Call sites to remove: `warmRivals` at `main.js:3091` (`selectCar`), `3764` (`startEngine`), and the remaining `4166`, `5005`, `5414` references (grep before editing; also remove the `preloadRivalModels` import at `main.js:72`).
- Cache entry shape: `{ id, promise, prepared, status: "loading"|"ready"|"failed", pins, lastUsed }`. Capacity: small bounded set of **unpinned ready** entries (recommend cap 3; D-20 permits 3–4). Pinned or in-flight entries are never evicted; because a race mounts player + 11 rivals, up to 12 entries can legitimately be pinned at once — the cap governs entries no longer in use. Do not treat 12 pinned > cap as a violation; stats should report both `pinned`, `unpinnedReady`, `cap`.
- Pin lifecycle: `createCarModel` increments pin when it needs a car id (before awaiting `loadPrepared`, so the promise can't be evicted mid-flight) and `dispose()` decrements exactly once (idempotent guard). When a model is disposed while still loading, mark it disposed; when the promise resolves, do not mount it and release the entry for eviction. `preloadCarModel` may stay for explicit on-demand use but no longer batch-preloads rivals; units that call it should not implicitly pin forever.
- Eviction: after any release/unpin (and after ready insertion when over cap), while `unpinnedReady.length > cap`, evict the least-recently-used unpinned ready entry (update `lastUsed` on every `loadPrepared` hit/use). Remove from Map first, then dispose GPU resources in the evicted `prepared.scene`: traverse once collecting unique `geometry`, `material` (array or single), and material texture maps in `Set`s, call `.dispose()` once per unique resource. Never dispose a scene with `pins > 0`; never dispose the shared scene in `createCarModel.dispose()` (current dispose only un-mounts — ownership moves to cache) `[CITED: src/car-model.js:1435-1449, 1554-1564]`. Keep the existing invariant that prepared GLB scenes are shared read-only and re-parented safely when remounted.
- Release references on session exit: `quitToMenu()` currently only hides rivals (`rivalField?.setVisible(false)`) `[VERIFIED: src/main.js:2850 — "rivalField?.setVisible(false);"]`; change to `rivalField?.dispose(); rivalField = null;` so `rivalField.dispose()` releases each rival model pin and allows LRU eviction. `ensureRivals()` (`main.js:2061-2089`) must rebuild after null and still dispose on track/car/difficulty/weather/player-identity invalidation. `selectLayout` already disposes `rivalField` (`main.js:3061-3064`).
- Expose `getPreparedCacheStats()` from `src/car-model.js` and a dev-hook getter (`window.__tarmac.carCacheStats` or `getCarCacheStats()`); stats include `{ size, pinned, unpinnedReady, cap, hits, misses, evictions, loads }`. Do not expose raw scenes.
- Disposal details to verify when implementing: inspect `buildPrepared`/prepared object for other owned resources beyond the scene (wheel/hub meshes are inside scene; common materials/textures deduped). Procedural fallback disposal (`disposeFallback`) stays separate and unchanged. Handle load rejection by deleting only if the entry in the Map is still that entry (generation/id guard) and releasing any pin.

#### 6b. Bounded track LRU (max 2 layouts, active pinned)
- Current layout switch disposes immediately: `scene.remove(track.group); disposeTrack(track.group); track = createTrack(id); scene.add(track.group); applyWeatherScene();` `[VERIFIED: src/main.js:3049-3053 — "scene.remove(track.group); disposeTrack(track.group); track = createTrack(id); scene.add(track.group); applyWeatherScene();"]` (full function `selectLayout` at `:3044-3068`; initial track created around `main.js:527` and `disposeTrack` at `:3022-3042`).
- Add a small cache in `main.js` (or `src/track-cache.js` pure policy helper with injected create/dispose callbacks for Node tests): `Map<layoutId, { track, pins, lastUsed }>`, total cap 2 entries, active track pinned (`pins > 0`). On initial boot and `selectLayout(id)` use `acquireTrack(id)`:
  1. If same id already active, return.
  2. If id in cache: remove old active root from scene, release old track pin (update LRU), pin cached track, `scene.add(cached.track.group)`, `applyWeatherScene()` (reapply weather/wetness/start lights), set `track = cached.track`.
  3. If not cached: create new `createTrack(id)`, add cache entry pinned, set active, add root, `applyWeatherScene()`.
  4. Release previous active pin only after new active is pinned. Then while cache size > 2, evict LRU **unpinned** entry: delete from Map first, remove its group if still attached (`scene.remove(entry.track.group)`), call existing `disposeTrack(entry.track.group)` exactly once. If all entries pinned (shouldn't happen with single active), do not evict; assert/log in DEV.
- Keep `selectLayout`'s rest of behavior unchanged (persist `tarmac.layout`, load best lap, rebuild minimap, place menu stage, reset car, camera, menu info, dispose rival field, refresh ghost, medal/launch UI). Reused track must not retain stale scene parent or wetness state — `applyWeatherScene()` re-applies current state; verify `track.setWetness`, `setStartLights`, `reset`/animation state. `track.animate` reading elapsed time is stateless per call; no session state should be cached in track besides wetness/start lights. Reset any cached reference on layout change so evicted tracks are never retained.
- Expose stats via dev hook (`trackCacheStats`: `{ size, cap, activeId, ids, pinned, hits, misses, evictions }`). Tests: switch A→B→A asserts hit (no new build) and same `track` object root reattached; A→B→C evicts A (`disposeTrack` called once, A absent from cache, scene children count stable, reloading A misses/rebuilds); `applyWeatherScene` correctness persists; game still functions after switching.

#### 6c. Pure local-window nearest helper + per-caller hints
- Existing `track.nearest(x,z)` is a full scan over all `N` segments with strict `<` tie handling `[VERIFIED: src/track.js:1454-1458 — "if (d < bestDistSq) { bestDistSq = d; bestIndex = i; bestT = t; }"]` and returns `{ index, t, distance, lateral, nx, nz, centerX, centerZ, height }` `[VERIFIED: src/track.js:1471-1481 — "return { index: i, t: bestT, distance: Math.sqrt(bestDistSq), lateral: px * nx + pz * nz, nx, nz, centerX: a.x + sx * bestT, centerZ: a.z + sz * bestT, height: a.y + (b.y - a.y) * bestT, };"]`. `terrainHeight` simply calls it `[VERIFIED: src/track.js:1485-1486 — "function terrainHeight(x, z) { const hit = nearest(x, z);"]`.
- New pure module `src/track-query.js` (imports nothing; works in Node) exports:
  - `fullNearest(points, x, z)` — exact same loop/math/return fields (lowest index wins ties because loop ascending with strict `<`). `track.js` can delegate `nearest(x,z)` to `fullNearest(points,x,z)` so helper and game cannot diverge.
  - `createSegmentLocator(points, { window = 32, fallbackDistance = null } = {})` returning `{ query(x, z, hint?), reset(), get hint(), stats }` or stateless `localNearest(points, x, z, hint, opts)` plus locator wrapper. Design choice: caller owns hint; locator stores last hint and updates on hit. For independent call sites use separate locator instances (per-car/per-caller).
- **Exact local scan:** wrap offsets from `-W` to `+W` around `hint` via `(hint + offset + N) % N`. Compute `t`, `cx`, `cz`, squared distance with identical arithmetic. Tie rule must match global scan: update when `d < bestDistSq || (d === bestDistSq && i < bestIndex)` (smallest original segment index wins), otherwise a vertex equidistant to two segments could return a different index than full scan.
- **Fallback to full scan** when any of: no valid hint; `N <= 2W + 1` (window covers all); winning offset is at window boundary (`-W` or `+W`, meaning a better segment may sit just outside); winning distance exceeds a generous threshold (e.g. `fallbackDistance ?? 100` or `halfWidth*2 + 90`) so shortcuts/teleports/off-track positions recover globally. On fallback run `fullNearest` and update hint to its index. Return shape identical; optional stats counter separate from hit object so callers can swap seamlessly.
- **Hot call sites in `main.js` to migrate** (grep list: `613, 2109, 3209, 3255, 3432, 3450, 3547, 3548, 5165, 5210, 5304`):
  - `simulate()` before-step `track.nearest(carState.x, carState.z)` `[VERIFIED: src/main.js:3432 — "const before = track.nearest(carState.x, carState.z);"]` and after-step `const hit = track.nearest(carState.x, carState.z); lastHit = hit;` `[VERIFIED: src/main.js:3450-3451 — "const hit = track.nearest(carState.x, carState.z); lastHit = hit;"]` — use the player locator (hint = previous `lastHit.index`); keep `lastHit` shape.
  - `updateCarVisual()` `ahead`/`behind` lookups `[VERIFIED: src/main.js:3547-3548 — "const ahead = track.nearest(aheadX, aheadZ); const behind = track.nearest(behindX, behindZ);"]` — use local query with hint `lastHit.index` (or a separate visual locator); ensure `terrainHeight` off-corridor calls can stay full-scan.
  - `resetCar()` (`track.nearest` at 3209), `resolveWallCollision()` (at 3255): reset player locator/reset hint on every reset/teleport; wall collision runs after step at nearby position so local hint is valid, fallback handles exceptions.
  - Other sites (initial placement 613, grid/rival setup 2109, dev-hook teleports/inspection 5165/5210/5304): keep correct; after any `carState` teleport, layout change, car change, grid reset, or mode change call `playerLocator.reset()` (or let large-distance fallback handle it). Inspect dev-hook functions before editing; do not break `window.__tarmac` snapshots/`parkAt` semantics.
  - `src/rivals.js` currently has **no** `nearest(` or `terrainHeight(` call sites (repo grep returned none) `[CITED: src/rivals.js]`; therefore D-22's "per player car and rival" is satisfied by exposing the same locator API for any future rival caller, not by inventing rival calls. If future rivals need queries, each rival gets its own locator; the benchmark still exercises local hit/fallback via the player locator.
  - Keep `track.nearest(x,z)` full-scan public API unchanged for `terrainHeight` and all external tests. Never let cached hint leak across layouts (new points array => new locator, created/reset in `selectLayout`/`resetCar`).
- Unit tests (`tests/nearest-query.test.mjs`): deterministic generated track points (e.g. 600+ segments); for many query points including vertices, far outside, wrap-around near segment 0/N-1, and random points, assert local (with correct hint) deep-equals `fullNearest` fields within `1e-9` and exact `index`; assert boundary/no-hint/large-distance paths set `usedFallback` and match full scan; assert teleport reset recovers; assert tie behavior on a synthetic symmetric fixture.

#### 6d. Baseline benchmark (`scripts/bench.mjs`)
- Pure Node (`node scripts/bench.mjs`), imports only pure modules (`src/car-physics.js`, `src/track-query.js`, built-ins). No `three`, no DOM, no browser. Header of `car-physics.js` confirms Node compatibility `[VERIFIED: src/car-physics.js:4 — "Runs at a fixed 120 Hz in the browser and in plain Node for tests."]`.
- Fixed deterministic inputs:
  - Physics: `createCarState()` plus a fixed repeating input pattern (throttle/brake/steer sequence keyed by step index, fixed surface/handling); run N warmup steps then B batches of M `stepCar(state, input, FIXED_STEP, surface, handling)` calls. Capture state checksum/output so JIT cannot dead-code-eliminate; use fresh fixed state per batch or continue deterministic sequence.
  - Nearest: deterministic closed fixture points (e.g. generated ellipse/varied-radius loop of ~640 segments matching circuit segment order; or pure `track-math` helper), fixed query list (on-line points, points offset ±lane, far points). Bench full scan (`fullNearest`), local hit (locator with hint from previous query / known segment), and fallback (no hint or far point). Verify each batch result matches full scan (throw if mismatch) so benchmark does not measure an incorrect fast path.
- Measurement: `performance.now()`/`process.hrtime.bigint()`, warmup per case, median across e.g. 5–9 batches; report `msPerOp` (or ns/op) for `physicsStep`, `nearestFull`, `nearestLocalHit`, `nearestFallback`. Keep total runtime a few seconds.
- Output: human-readable table to stdout plus JSON (`--json` prints only/machine JSON; default prints table and JSON block or writes if requested). Metadata: ISO date, Node version, `os.platform()/release()/arch()`, CPU model `os.cpus()[0]?.model`, CPU count, git commit (`git rev-parse HEAD` via `execFileSync`, fallback `"unknown"`), schema/version number.
- Flags: `--write-baseline` writes `benchmarks/baseline.json` (fixed path or `--baseline <path>`), `--check` reads baseline and compares each current metric to `baseline.metrics[name]`; fail (exit 1) only when `current > baseline * factor` (default factor 5, configurable `--factor`, plus optional small absolute floor to avoid noise on tiny timings). Missing/corrupt baseline fails with clear message. `--json` optional. Add npm script `"bench": "node scripts/bench.mjs"`; preserve all existing scripts.
- Commit `benchmarks/baseline.json` generated on this machine during implementation. CI gate `npm run bench -- --check` compares Linux CI timings against that baseline; generous 4–5× factor is intentional per D-23. If Linux CI proves much faster/slower hardware, adjust factor/absolute floor rather than deleting the gate; document in baseline metadata.
- Tests: a Node unit test can sanity-check nearest benchmark correctness; CI runs `--check`.

### Anti-Patterns to Avoid
- **Guarding only `keydown` hotkeys but not `DRIVE_KEYS`/`preventDefault`:** typing in an input would still block native keys/steer; apply classifier at the very top of both handlers before any preventDefault/add.
- **Ad-hoc per-handler modal checks instead of one context contract:** duplicate/missing cases lead to hotkeys firing in results/replay/share/photo; centralize with `modalOpen()` and one Escape router. Do not use a global capture key listener that swallows Enter/Space from focused buttons.
- **Clearing keys only on blur:** focusing an input mid-drive leaves stuck throttle; add `focusin` clear.
- **Rejecting `/api/info` for missing Origin in ways that break the game page:** browser fetch from Vite/Pages always sends Origin; tests must send allowed Origin. Never revert to wildcard CORS to make tests pass.
- **Using `window.localStorage` property access outside try/catch:** blocked storage throws on the getter, not only on `getItem`.
- **Showing the storage banner on every failed write or making it modal:** one per session, non-blocking, never pauses/inputs/focus-traps.
- **Creating WebGLRenderer during probe or depending on `style.css` for fallback:** double context/log spam; fallback must render even when Three/main never loads.
- **Letting the frame loop keep simulating during context loss or resetting the race on restore:** hold simulation and timing, preserve all race state, resume same session.
- **Using the `startsWith` path check or raw `decodeURIComponent`:** sibling-prefix escape / URIError crashes relay; use `path.relative` + try/catch; no path info leaks.
- **Validating WS only after `getRoom`/`handleUpgrade`:** bad token/Origin would create rooms or register pads; refuse before any mutation and clean up rejected sockets.
- **Evicting pinned car/track entries or disposing shared prepared scenes from `createCarModel.dispose()`:** causes black/missing models mid-race; cache owns disposal once, only for unpinned entries.
- **Local nearest with non-matching tie-break or scanning only `±W` around the *car's* last segment for ahead/behind queries:** can pick a different index at vertices; compare smallest index and fallback on window boundary/large distance.
- **Benchmarking through `src/track.js` in Node:** imports `three` and needs DOM; keep query math in pure helper.
- **Tests binding 5173/4174/4175 or using default Vite config with relay plugin:** tramples developer servers; use `configFile:false`, port 0, dedicated relay options, and injected runtime config.
- **`chromium.executablePath()` without `existsSync`:** fails locally when installed revision differs (verified 1254 installed vs 1259 expected).
- **Fixing CI by deleting/weakening existing assertions:** only update intentional protocol contracts (token/Origin/info shape/ephemeral ports) and keep feature coverage intact.

<!-- gsd-write-continue -->
