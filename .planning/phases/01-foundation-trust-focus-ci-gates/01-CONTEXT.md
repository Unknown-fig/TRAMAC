# Phase 1: Foundation — Trust, Focus & CI Gates - Context

**Gathered:** 2026-12-24
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver the six Foundation requirements only: **QUAL-01..QUAL-06**. Make the existing game's baseline trustworthy before feature work:

1. Context-aware keyboard focus/hotkey guard so garage/profile editing and modal controls never steer, reset, pause or fire race hotkeys.
2. Hardened LAN phone-controller relay: crash-free URL handling, safe static containment, unified protocol/room rules, pairing token + Origin checks, trimmed `/api/info`, rate limits and caps.
3. Central persistence adapter with a non-blocking storage-failure warning banner; the game keeps running when storage is blocked or full.
4. WebGL-unavailable fallback screen plus WebGL context-loss/restore handling instead of a blank canvas.
5. CI gates running `smoke`, `build`, `test:controls`, `test:features` and `check:prod` with deterministic headless Chromium, isolated ports/storage and zero unexpected console/page errors.
6. Bounded car-model and track caches with eviction, cached/local-window nearest-segment lookup, and a reproducible committed baseline benchmark before any physics-rate work.

**Out of this phase:** new driving physics rates/tyres/surfaces (Phase 3), assists/presets (Phase 2), weather (Phase 4), race weekend (Phase 5), telemetry/ghost/replay work (Phase 6), HUD layouts (Phase 7), keyboard remapping/touch/PWA/graphics presets (Phase 8), CSP overhaul, any new runtime dependency. This is a hardening phase: additive seams and fallbacks, not a UI redesign.
</domain>

<decisions>
## Implementation Decisions

### Input focus & hotkey context (QUAL-01)
- **D-01:** Add one shared focus-target classifier (e.g. `src/focus-guard.js`, pure helpers usable by Node tests and the keyboard path) that recognizes editable/control targets: `input` (all text-like and control types such as range/checkbox/radio), `textarea`, `select`, `[contenteditable]`/`isContentEditable`, and focused interactive controls (`button`, `a[href]`, `[role="button"]`). Apply it at the very top of `createInput`'s `keydown`/`keyup` handlers **before** `preventDefault()`, `keys.add()` and the hotkey switch. Native typing, caret movement, Space/Enter button activation and arrow keys on ranges/selects must behave normally.
- **D-02:** Clear held keyboard drive state (`keys.clear()`) when focus enters a guarded target (`focusin`) and keep the existing window-blur clear, so focusing a field mid-drive never leaves stuck throttle/steer. `keyup` for a key not held is harmless. Do not alter pad/remote/gyro merging or the `createInput` callback API.
- **D-03:** Gate race hotkeys (`Enter` global start/resume, `R`, `C`, `M`, `V`, `P`, `Q`) on an **active driving context**: engine session `running`, not paused, no modal/overlay open (`modalOpen()` incl. results, replay, photo, share, challenge, career, controls, credits), and not a guarded focus target. `Escape` remains available to close any open modal from a single app-level escape router (including when focus is inside a modal input); when no modal is open and driving, Escape toggles pause, and while paused Enter/Escape resumes. Focused buttons keep native Enter/Space activation. Global hotkeys do nothing in the garage/menus/modals.
- **D-04:** Add browser regression coverage for typing `W/A/S/D/R/Space/Enter` in `#driver-name`, using selects/ranges/checkboxes/buttons in modals, Escape closing each modal, and hotkeys still working while driving with body focus. Keyboard remapping is explicitly deferred to Phase 8 (CTRL-01).

### Controller relay trust & protocol (QUAL-02)
- **D-05:** Extract the shared protocol into `src/controller-protocol.js` (ES module importable from browser, controller page and Node): default ports 4174/4175, single room rule `^[A-Z0-9]{4}$`, room alphabet, token query parameter name, message types/limits. Server, `src/remote.js` and `public/controller.html` consume it; the relay serves the same module to the controller page (e.g. `GET /controller-protocol.js` mapped to `src/controller-protocol.js`, `no-store`) so room rules cannot drift. Unify on the existing four-character client room contract (server's 4–8 acceptance is removed); port copy/errors derive from the shared constants. — **Reversibility:** costly — changes the relay/controller protocol contract across server, game client, raw page and tests.
- **D-06:** Make HTTP handling crash-proof: wrap URL parsing and `decodeURIComponent` in try/catch and return **400** for malformed paths such as `/%`/bad escapes; replace `startsWith` containment in `serveStatic` with `path.relative` (plus absolute/`..`/NUL/regular-file checks) so traversal and sibling-prefix escapes return 403/404; contain all request-handler and upgrade errors so a bad request never takes down the relay. Keep `/health`, `/`, `/controller`, `/api/info` and static serving for the production site working.
- **D-07:** Pairing uses a per-relay-run cryptographic token (≥128-bit, generated at server start, never logged). `/api/info` returns only the minimum `{ ok, port, httpsPort, secure, lan, token }` to allowlisted origins and removes `addresses`, `interfaces`, `rooms` and `Access-Control-Allow-Origin: *`. `src/remote.js` builds the pairing URL from `lan` + `room` + token on every connect/regenerate (`tarmac.phone.room` / `tarmac.phone.url` keys and persistence behavior remain; a persisted token is never trusted after relay restart, and a stale link fails with a readable "scan a fresh QR" message). QR/link keeps HTTPS on 4175 when available so the gyro secure-context contract is unchanged. — **Reversibility:** costly — invalidates pre-existing pairing URLs/QR codes and changes the local-network pairing contract.
- **D-08:** Enforce **Origin + token on `/ws` for both `game` and `pad` roles** (plus same-origin controller pages served by the relay). Origin allowlist defaults to localhost dev/preview origins (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, loopback equivalents), the live Pages origin (`https://unknown-fig.github.io`), and same-origin relay controller pages; allow env/config overrides for tests/custom hosting. Refuse missing/mismatched Origin or token at upgrade/join with 401/403 or a clear WS close code before creating rooms or joining pads. Node tests/clients explicitly send allowed Origin + token; do not weaken production checks for test convenience. Only allowed origins get reflected CORS headers (`Vary: Origin`), and preflight is not required for the plain GET.
- **D-09:** Add configurable abuse limits with generous defaults: per-IP rate limiting on HTTP (429 on excess) and failed WS joins, a pad cap per room (e.g. 4) and a room cap (e.g. 64) with cleanup of empty rooms, plus proper socket/server/timer cleanup on close so tests exit cleanly. Keep `maxPayload` 8192 and validate message envelope/type minimally. Existing input/status/event message shapes stay byte-compatible; only auth/query and info payload change.
- **D-10:** Keep QR pairing, phone command/status/event flow and the gyro contract exactly intact: static mapping `0.583`/`0.479`, 30° `GYRO_LOCK`, deadzone 0.04, sensitivity 0.5–2.0, predictive lead only during real motion and settling to static values when still. Update `scripts/controls-check.mjs` only for the intentional protocol changes (token, Origin, trimmed `/api/info`, controller-protocol route) and add negative tests (malformed `%`, traversal/prefix, bad room, wrong/missing token, bad Origin, rate-limit/cap).

### Persistence resilience (QUAL-03)
- **D-11:** Add a central `src/persistence.js` adapter wrapping `window.localStorage` (injectable storage backend for tests). All `src/*` storage reads/writes/removes go through it (main.js settings/best laps/medals/ghosts/challenges/audio, customization.js, input.js key prefs, remote.js phone prefs, career data). Operations never throw and return status; JSON helpers parse safely and fall back. Existing `tarmac.*` key names and payload formats stay byte-compatible; no migration is required in this phase. Reading/writing a blocked `localStorage` (including property access throwing) is handled. — **Reversibility:** costly — centralizes persistence call sites across most gameplay modules.
- **D-12:** On write/remove failure (quota, private mode, blocked storage), keep in-memory game state and the running session alive, record health state and emit a deduplicated failure notification (queued so an early failure is shown when UI mounts; at most one banner per session until dismissed). Show a non-blocking, accessible warning banner (e.g. `#storage-warning`, `role="status"`/`aria-live="polite"`, dismiss button, plain-text "Progress can't be saved in this browser" guidance) that does not pause input, trap focus or block modals. Reads that fail degrade to existing defaults and may report health. Expose health/status through the existing dev hook (`window.__tarmac`) for tests.
- **D-13:** Test by making `localStorage.setItem` throw `QuotaExceededError`/`SecurityError` in Playwright: changing a saved setting/customization still updates the live UI/game, no uncaught page error occurs, the banner appears once and dismisses, and normal persistence tests still pass.

### Startup & WebGL resilience (QUAL-04)
- **D-14:** Add a small boot seam (`src/boot.js` + `src/boot-guard.js`; `index.html` loads the boot module, which dynamically imports existing `src/main.js`) that probes WebGL support and catches renderer/startup failures. If WebGL is unavailable or startup throws before the game is usable, reveal a static accessible fallback panel (e.g. `#webgl-fallback`, `role="alert"`) with plain-language explanation, browser/hardware-acceleration tips and a reload button; no blank canvas, no dead controls. Keep the fallback styling independent of the game/Three initialization path and leave normal startup/loading visually unchanged.
- **D-15:** Register `webglcontextlost`/`webglcontextrestored` handling on the renderer canvas: on loss call `preventDefault()`, mark the simulation loop paused/held (no physics catch-up spiral while hidden), suppress error spam and show a non-blocking overlay explaining recovery with a Reload fallback; on restore resume from the same game state, let Three rebuild GPU resources, hide the overlay once rendering is valid; if recovery does not complete, keep the explanation and reload action visible. Never leave a silent blank canvas or reset an in-progress race. Cover both forced-unavailable WebGL and `WEBGL_lose_context` lose/restore in browser checks.

### CI browser gates & isolated test harness (QUAL-05)
- **D-16:** Add a shared test/browser helper (e.g. `scripts/test-harness.mjs` / `scripts/browser.mjs`) that resolves Playwright Chromium cross-platform: prefer the Chromium binary installed for `playwright-core` (`chromium.executablePath()`) and explicit env overrides; only fall back to installed Chrome/Edge locally when Chromium is absent. CI installs Chromium deterministically (`npx playwright-core install --with-deps chromium`, using the existing `playwright-core` dependency) and never relies on a pre-installed Edge. Launch headless with stable SwiftShader flags.
- **D-17:** Browser suites start their **own** isolated servers: Vite dev server programmatically on an ephemeral port and a dedicated relay on ephemeral HTTP/HTTPS ports, with the relay port injected into the page before scripts (test-only runtime config read alongside the defaults in `remote.js`). Disable/avoid the Vite plugin's default 4174/4175 relay in test mode so a developer's running dev server/relay on 5173/4174/4175 is never touched. `controls-check`, `features-check`, `prod-check` and shared helpers must all work standalone on Windows and Linux CI without a pre-running `npm run dev`; `check:prod` keeps its own static server and `--dist` support. Close all servers/sockets in `finally`. Existing npm script names stay; capture/diag may adopt the shared helper without becoming CI gates.
- **D-18:** Isolate test data with fresh browser contexts/storage and unique origin ports/temp artifacts; collect `pageerror`, `console.error` and failed navigations/requests and fail on unexpected entries (scoped allowances only for negative relay tests). Keep full existing feature coverage; do not delete assertions to make CI pass, updating only intentional contract changes with rationale.
- **D-19:** Extend `.github/workflows/ci.yml` (PR + push to main, existing concurrency) to run `npm ci`, Playwright Chromium install, `npm run smoke`, `npm run build -- --base=/TRAMAC/`, `npm run test:controls`, `npm run test:features`, `npm run check:prod -- --dist dist`, and a non-brittle `npm run bench -- --check` sanity gate. Jobs may be split for clarity/parallelism, but every listed gate must run on every PR. Keep `deploy.yml` and the `/TRAMAC/` base, and add no dependency that does not already exist (`playwright-core` is existing).

### Bounded caches, nearest lookup & baseline benchmark (QUAL-06)
- **D-20:** Replace the unbounded decoded-GLB cache in `src/car-model.js` with bounded LRU semantics that respect mounted models: track pin/refcount per prepared model; never evict a scene in use; keep only a small bounded set of unpinned entries (e.g. 3–4); when unpinned entries exceed the cap, evict LRU and dispose geometries/materials/textures once. Remove the eager all-11-rival garage warm-up (`preloadRivalModels` / call sites); load rival/browse models on demand, and release references when quitting to menu/rebuilding a field. Preserve scene immutability/shared-use safety and expose cache stats for tests. — **Reversibility:** costly — touches model lifecycle, rival field mounting/disposal and cache ownership.
- **D-21:** Cache recently built tracks in a small bounded LRU of at most 2 layouts keyed by layout id (helper or main seam): the active track is pinned; switching layouts reuses a cached built track (removing/adding its root cleanly) and evicts + disposes the LRU unpinned track via existing `disposeTrack` only when over cap. Layout switches must not leak scene objects or retain disposed tracks; cache stats exposed for tests.
- **D-22:** Add cached/local-window nearest-segment lookup: a per-caller locator/hint (last matched segment per player car and rival) searches a wrapped local window around the hint (e.g. ±32 segments), falling back to a full scan when there is no hint, the hit lands on the window boundary, or the distance is unexpectedly large. Results must match the existing full `track.nearest(x,z)` exactly within floating tolerance; keep `track.nearest` correct for all existing callers and update hot per-car call sites in `main.js` to keep their own hint. Reuses must remain safe across resets/teleports/shortcuts/mode changes. Prefer a pure query helper usable in Node benchmarks.
- **D-23:** Add `scripts/bench.mjs` + `npm run bench` (new script; all existing scripts preserved), pure Node with no DOM/WebGL. Fixed deterministic inputs measure current fixed-step `stepCar` cost and nearest lookup cost (full scan vs local-window hit vs fallback) with warmup and median-of-batches; emit readable + JSON output with environment metadata (date, Node, OS/CPU, git commit). Commit a baseline under `benchmarks/baseline.json` (`--write-baseline` to refresh) **before** any physics-rate work; `--check` compares against generous, non-brittle ceilings (e.g. 4–5× baseline) so CI catches only gross regressions, and Phase 3 can compare its new kernel against the recorded baseline.

### Cross-cutting compatibility guardrails
- **D-24:** Additive only: preserve 12 cars, 24 circuits, existing `tarmac.*` keys/formats, DOM IDs/selectors used by tests, `window.__tarmac` dev hooks, gyro static mapping and motion-lead behavior, npm script names, `/TRAMAC/` base, Vite 8 + Three.js + vanilla JS/no framework, MIT/clean-room constraints, and the live dev server on 5173 + relay 4174/4175 (tests must not restart, bind over or disturb them). No new runtime dependency in Phase 1.

### the agent's Discretion
Auto mode (`--auto`, YOLO): all gray areas were auto-selected with the recommended options above. Exact numeric limits (window size, cache capacities, rate-limit buckets/caps, recovery timeout), banner/overlay wording, internal module names beyond the shared seams above, and test fixture details are left to the planner/executor within these boundaries.
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Planning & research
- `.planning/PROJECT.md` — project context, constraints, out-of-scope, compatibility guarantees.
- `.planning/REQUIREMENTS.md` — v1 QUAL-01..QUAL-06 definitions plus deferred/out-of-scope; do not re-scope.
- `.planning/ROADMAP.md` — Phase 1 goal, requirements, five success criteria, mode mvp.
- `.planning/STATE.md` — current phase position and workflow state.
- `.planning/research/SUMMARY.md` — phase ordering, foundation rationale, confidence and flags.
- `.planning/research/ARCHITECTURE.md` — proposed module boundaries (`persistence`, `controller-protocol`, `track-zones`, bounded caches, boot-guard, test seams).
- `.planning/research/PITFALLS.md` — focus/remapping, localStorage loss, CI headless/port coupling, relay security, cache disposal traps.
- `.planning/research/FEATURES.md` — QUAL feature boundaries and anti-features.
- `.planning/research/STACK.md` — stack verdicts (vanilla JS, `playwright-core`, `node --test`, no Vitest/framework).
- `.planning/codebase/CONCERNS.md` §Tech Debt, §Known Bugs, §Security Considerations, §Performance Bottlenecks, §Fragile Areas — exact bug/perf locations this phase fixes.
- `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/TESTING.md`, `.planning/codebase/STACK.md`, `.planning/codebase/STRUCTURE.md` — seams, test contracts, module inventory.
- `.planning/config.json` — mode yolo, granularity standard, workflow flags.
- `.agents/GEMINI.md` — generated project conventions and workflow instructions.

### Existing source seams
- `src/input.js` — `DRIVE_KEYS`, `createInput` (~line 330), global keydown/keyup/preventDefault/hotkeys, window blur, pad/remote merge; stored key prefs.
- `src/main.js` — renderer creation (~line 373), `modalOpen()` (~3927), `startOrResume`/`togglePause` (~3960–4024), `createInput` wiring (~4046), global Escape listener (~4967), `window.__tarmac` dev hook (~5016), `disposeTrack`/layout switch (~3022–3051), localStorage call sites (~469–1059), physics/track loops.
- `src/remote.js` — `CONTROLLER_PORT`, `ROOM_PATTERN`, `fetchServerInfo`, `phoneHost`, `gameSocketUrls`, `connect`/`regenerate`, persisted phone keys.
- `scripts/controller-server.mjs` — `ROOM_RE`, `/api/info` CORS + interface disclosure, `serveStatic` prefix check, `decodeURIComponent` handler, `/ws` upgrade, room maps, TLS cache.
- `public/controller.html` — inline controller script, room gate, gyro constants/lead, WebSocket connection and reconnect behavior.
- `src/car-model.js` — `preparedCache` (~383), `loadPrepared` (~1155), `preloadCarModel` (~1182), mounted shared scene handling (~1382–1449), model dispose paths.
- `src/rivals.js` — `preloadRivalModels` (~114) eager all-rival warm-up and rival field mounting/disposal.
- `src/track.js` — `createTrack` (~1364), full-scan `nearest` (~1436), track API (~2961), wall/height/minimap consumers.
- `src/track-math.js`, `src/car-physics.js` — pure modules usable by Node tests/benchmarks.
- `src/customization.js`, `src/input.js`, `src/lap-data.js` — storage call sites and ghost encoding limits.
- `index.html`, `src/style.css` — boot script tag, DOM ids/selectors, banner/fallback styling conventions.
- `vite.config.js` — `phoneControllerPlugin()` dev/preview relay startup and ports.
- `package.json` — scripts/deps (existing `playwright-core`; no new deps planned).

### Tests, CI & deployment
- `scripts/controls-check.mjs` — relay unit checks + browser phone pairing/gyro/controller coverage; Windows Edge path and localhost:5173/4174 coupling to replace with harness.
- `scripts/features-check.mjs` — 6k-line browser feature suite; console/pageerror collection, Edge path and localhost:5173 coupling to replace with harness.
- `scripts/prod-check.mjs` — production `/TRAMAC/` build/serve checks; browser discovery and base handling.
- `scripts/smoke.mjs` — pure Node physics baseline; `scripts/capture.mjs`, `scripts/diag.mjs` — browser helpers that may share discovery/harness.
- `.github/workflows/ci.yml` — currently only `npm ci`, `npm run smoke`, `npm run build`; extend with browser gates.
- `.github/workflows/deploy.yml` — keep Pages build `--base=/TRAMAC/`, `check:prod -- --dist dist`, deploy flow intact.
</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `window.__tarmac` dev hook: add health/cache/context diagnostics there without renaming existing members; browser suites already drive the game through it.
- `createInput(handlers)` single keyboard sink: one guard at its top covers both keydown/keyup for keyboard driving and hotkey callbacks.
- `modalOpen()` plus existing modal close functions: a single escape/modal router can centralize keyboard dismissal instead of per-modal listeners.
- `createControllerServer({ port, logger })`: already injectable for tests and supports ephemeral ports/HTTPS; extend options for allowed origins/token/rate limits rather than spawning a separate server.
- Pure Node modules (`car-physics.js`, `track-math.js`, `smoke.mjs` pattern): fit the new focus-guard/protocol/benchmark tests and `node --test`/`node` scripts with zero browser.
- Existing cache/load seams (`preparedCache`, `loadPrepared`, `preloadCarModel`, `rivals.preloadRivalModels`, `disposeTrack`, `track.nearest`) are the only ownership points to convert to bounded/pinned behavior.

### Established Patterns
- Flat vanilla ES modules + factory closures (`createX(deps)`), Vite 8, Three.js r187, no TypeScript/framework/tests runner beyond Node + Playwright-core.
- Gameplay and tests rely on exact DOM ids/selectors, `window.__tarmac` method names, localStorage key strings, and gyro constants; treat those as stable contracts.
- Fixed-step 120 Hz loop and full-scan nearest calls are performance-sensitive; Phase 1 must not change physics math, only prepare the cache/lookup/benchmark seams.
- Phone pairing runs via dev Vite plugin relay (`npm run dev`) or standalone `npm run controller`; hosted HTTPS page reaches localhost relay and gets LAN host from `/api/info`.
- CI is Node 22 on ubuntu-latest; local scripts currently assume Windows Edge and `http://localhost:5173`.

### Integration Points
- Keyboard path: `src/input.js` handlers ↔ `src/main.js` modal/driving state and handlers (~4046, 4967).
- Relay protocol: `src/controller-protocol.js` ↔ `scripts/controller-server.mjs`, `src/remote.js`, `public/controller.html`, `scripts/controls-check.mjs`.
- Persistence: all `src/*` localStorage lines ↔ `src/persistence.js` ↔ banner in `index.html`/`src/style.css`/`src/main.js`.
- Boot/WebGL: `index.html` entry ↔ `src/boot.js`/`boot-guard.js` ↔ dynamic import `src/main.js` ↔ renderer canvas/listeners/loop.
- Tests/CI: `scripts/test-harness.mjs`/browser helper ↔ `controls-check`, `features-check`, `prod-check`, `capture` ↔ `.github/workflows/ci.yml`; relay port override injected before page scripts.
- Cache/lookup/bench: `src/car-model.js` + `src/rivals.js` mount/dispose lifecycle; `src/main.js` layout switching + per-car `lastHit`; `src/track.js` nearest ↔ pure query helper ↔ `scripts/bench.mjs` + `benchmarks/baseline.json` + `package.json`.
</code_context>

<specifics>
## Specific Ideas

- Failure UI must be plain-spoken and actionable: storage banner explains progress won't be saved and stays non-blocking; WebGL fallback explains how to enable hardware acceleration/update browser and offers reload; context loss says recovery is in progress with a reload fallback. Chinese translation not needed — UI copy follows existing English style.
- Phone pairing should remain zero-config for the player in the normal flow (scan QR / open link); the security token is embedded automatically, only stale/old links require re-scanning.
- Keep the UI/DOM treatment minimal: one banner + one fallback/overlay; no new design system or layout changes.
- Tests must be runnable by a developer while their own dev server stays up on 5173/4174/4175; no test may bind those fixed ports by default.
</specifics>

<deferred>
## Deferred Ideas

- Keyboard remapping/binding capture and conflict swap → Phase 8 (CTRL-01); this phase only builds the focus/context guard it depends on.
- HUD editor focus handling, widget layouts, drag/resize → Phase 7 (HUD-01).
- Versioned storage migrations, IndexedDB for large payloads, storage usage/reset UI → Phase 6/8 as applicable.
- Physics rate increase, slip tyres, validation traces and physicsVersion tagging → Phase 3; Phase 1 records the baseline benchmark only.
- PWA/service-worker offline behavior and graphics presets → Phase 8 (PLAT-01/PLAT-03).
- CSP tightening and extracting the controller page's inline script/styles into separate assets beyond the shared protocol module → later hardening, not required by QUAL-01..06.
- Richer cache instrumentation UI, adaptive quality/pixel-ratio scaling, low-FPS hints → not in Phase 1 scope.
</deferred>

---

*Phase: 1-Foundation — Trust, Focus & CI Gates*
*Context gathered: 2026-12-24*
