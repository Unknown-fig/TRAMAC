---
last_mapped_commit: 460fd6d87cb1ff493d4cf5daa77509eb95224017
last_mapped_at: 2026-12-24
---
# Codebase Concerns

**Analysis Date:** 2026-12-24

## Tech Debt

**Monolithic core modules and page:**
- Issue: `src/main.js` (~5,859 lines) combines DOM wiring, game loop, physics orchestration, persistence, replay, photo mode, radio, share flow, and the test hook. `src/track.js` (~2,821 lines) holds 24 circuit definitions plus procedural geometry and texture builders in one module. `src/style.css` is ~4,221 lines and `public/controller.html` is ~1,694 lines of inline markup, styles, and script.
- Files: `src/main.js`, `src/track.js`, `src/style.css`, `public/controller.html`
- Impact: High change coupling, large diffs, merge conflicts, and slow review in the most frequently edited files. Small behavior changes in the loop or DOM setup require reasoning across thousands of lines.
- Fix approach: Split along existing seams without changing behavior: `src/game-loop.js` (accumulator/step/render), `src/garage-ui.js` (picker/helmet/profile rendering), `src/persistence.js` (all localStorage access), `src/replay.js`/`src/photo.js`; split `src/track.js` into `src/track-layouts.js` (data) and `src/track-builder.js` (geometry/textures). Keep `scripts/features-check.mjs` and `scripts/controls-check.mjs` green after each extraction.

**Dead or duplicated logic:**
- Issue: `src/main.js:2546` has a no-op ternary: `tune: currentTargets() ? "GARAGE TUNE" : "GARAGE TUNE"`. `src/main.js:3112` writes `localStorage` key `tarmac.livery`, but no read of that key exists anywhere in the repo. `package.json` exposes no `test` script, and `scripts/diag.mjs` is a 25-line stub not referenced by any npm script or workflow.
- Files: `src/main.js` (`2546`, `3112`), `package.json`, `scripts/diag.mjs`
- Impact: Misleading UI branch implies a distinction that does not exist; dead storage writes add quota pressure; test entry points are inconsistent for contributors.
- Fix approach: Resolve the intended label difference or simplify the ternary to a literal. Remove the `tarmac.livery` write or wire a read path. Add a `"test"` script and remove or integrate `scripts/diag.mjs`.

**Silent persistence failures:**
- Issue: Storage helpers and per-feature readers/writers swallow all exceptions (`catch {}` or empty catch bodies). This appears in `src/main.js:469-501`, best laps (`src/main.js:845-857`), medals (`src/main.js:875-889`), ghosts (`src/main.js:940-976`), challenge times (`src/main.js:1047-1060`), `src/customization.js` setup persistence, `src/remote.js` room storage, and pairing persistence in `scripts/controller-server.mjs`.
- Files: `src/main.js`, `src/customization.js`, `src/remote.js`, `src/career.js`, `scripts/controller-server.mjs`
- Impact: When `localStorage` quota is exceeded or storage is blocked (private browsing/ITP), best laps, ghosts, custom setups, career progress, and controller pairing silently fail to save. The UI shows saved state with no warning, and there is no eviction path.
- Fix approach: Centralize persistence in a small adapter that returns `{ ok, error }`, tracks write failures, and surfaces one non-blocking toast/banner ("Saving unavailable — storage full"). Add pruning/compaction for large keys (ghosts first) and tests that mock `setItem` throwing `QuotaExceededError`.

**No lint, format, or type checking:**
- Issue: No ESLint/Prettier/Biome/TypeScript configuration exists in the repo, and `package.json` has no `lint`, `format`, or `typecheck` scripts. CI runs only `npm run smoke` and `npm run build`.
- Files: `package.json`, `.github/workflows/ci.yml`
- Impact: Unused symbols, undeclared globals, and style drift go undetected across large source files; refactors have no static safety net.
- Fix approach: Add a flat ESLint config (`no-unused-vars`, `no-undef`, `no-empty`, browser + Node globals for scripts) and Prettier, wire `npm run lint` into `ci.yml`, and add `// @ts-check` with JSDoc types for pure modules first (`src/lap-data.js`, `src/career.js`, `src/input.js`, `src/customization.js`).

**Controller protocol constants duplicated and out of sync:**
- Issue: `src/remote.js:1-5` defines `CONTROLLER_PORT = 4174` and `ROOM_PATTERN = /^[A-Z0-9]{4}$/`, while `scripts/controller-server.mjs:12` defines `ROOM_RE = /^[A-Z0-9]{4,8}$/` and hard-codes `httpsPort` default 4175. Help/error strings also hard-code `4174` (`src/remote.js:136`).
- Files: `src/remote.js`, `scripts/controller-server.mjs`
- Impact: Client-side validation rejects 5–8 character rooms the server accepts; changing a port requires edits in multiple modules and UI copy.
- Fix approach: Extract shared constants into a tiny module importable from both browser and Node (`src/controller-protocol.js`) covering ports, room regex/length, and message types. Align both sides on one room length and cover it with a protocol test.

## Known Bugs

**Global game hotkeys block typing and fire while editing garage controls:**
- Symptoms: Typing letters such as W, A, S, D, or pressing arrows/Space in garage text inputs (for example `#driver-name`) is blocked or triggers game actions. Pressing `R`, `M`, `C`, `P`, `V`, `Q`, `Enter`, or `Escape` while focused on inputs/buttons triggers global handlers (reset/start engine, mute, camera, photo, replay, quit, start/resume).
- Files: `src/input.js:1` (`DRIVE_KEYS`), `src/input.js:330-375` (`createInput` attaches `window` `keydown`/`keyup`; `event.preventDefault()` at `334`; action switch at `338-363`), `src/main.js:3927-3938` (`modalOpen()`), `src/main.js:4262-4278` (`#driver-name` listener).
- Trigger: Focus `#driver-name` in the garage and press `W`, `A`, `S`, `D`, `Space`, or `R`. `DRIVE_KEYS` (prevented at window level) never reach the input; `KeyR` invokes `handlers.onReset` and re-enters the race, `Enter` invokes `startOrResume`. Inside the controls modal, `modalOpen()` is true for `controlsUi.modal` (`src/main.js:3929`) but `onKeyDown` still prevents Space/Arrow defaults, breaking keyboard use of selects, ranges, and checkboxes.
- Workaround: Use a mouse/touch for garage fields and modal controls; avoid gameplay keys while typing.
- Fix approach: At the top of `onKeyDown` in `src/input.js`, detect editable targets and focused controls (`event.target.closest?.("input, textarea, select, [contenteditable], button")` or `document.activeElement`) and return before `preventDefault()` and before the action switch, except for explicit modal-close handling (`Escape`). Gate race hotkeys (`R`, `Enter`, `C`, `M`, `V`, `P`, `Q`) on `!modalOpen()` and active gameplay state. Add regression cases in `scripts/controls-check.mjs` that type into `#driver-name` and keyboard-operate the controls modal.

**Malformed URL path crashes or errors the controller HTTP handler:**
- Symptoms: A request with malformed percent-encoding (for example `GET /%`) reaches `decodeURIComponent(url.pathname)` outside any try/catch in `handleRequest`, throwing `URIError` and risking an uncaught exception/process exit. Encoded traversal segments (`%2e%2e%2f`) are decoded after the `URL` parser normalizes dot segments, then joined with `path.join(distDir, relative)`; `serveStatic` validates only with `resolved.startsWith(path.resolve(distDir))` (`scripts/controller-server.mjs:182`), which lacks a path separator and would allow a sibling prefix such as `dist-backup`.
- Files: `scripts/controller-server.mjs:180-198` (`serveStatic` prefix check), `scripts/controller-server.mjs:200-265` (`handleRequest`, `decodeURIComponent` at `258`).
- Trigger: Any LAN client (or cross-origin fetch) sending a malformed `%` path to the controller HTTP server; encoded dot segments combined with a sibling directory whose name starts with `dist`.
- Workaround: Run the controller only on trusted networks and do not expose the port beyond the LAN.
- Fix approach: Wrap `decodeURIComponent` in try/catch and respond `400 Bad Request`; normalize and validate containment with separator-safe logic:
  ```js
  const root = path.resolve(distDir);
  const resolved = path.resolve(filePath);
  const rel = path.relative(root, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  ```
  Add HTTP tests covering malformed percent-encoding and traversal payloads.

**Client/server room code validation mismatch:**
- Symptoms: Client accepts and persists only 4-character room codes (`/^[A-Z0-9]{4}$/`), while the server validates 4–8 characters (`/^[A-Z0-9]{4,8}$/`). A 5–8 character code written into the URL or `localStorage` works against the server directly but is discarded/rejected by `src/remote.js`.
- Files: `src/remote.js:5`, `src/remote.js:74`, `src/remote.js:90`, `scripts/controller-server.mjs:12`.
- Trigger: Manually setting `tarmac.remote...` room storage or sharing a non-4-character room URL.
- Workaround: Always use the 4-character room generated by the UI.
- Fix approach: Use one shared regex/length rule (4 characters, matching the QR/pairing flow) in a shared protocol module consumed by both client and server.

## Security Considerations

**Controller relay is unauthenticated and bound to all interfaces:**
- Risk: `scripts/controller-server.mjs:148-150` defaults `host = "0.0.0.0"`. `/api/info` returns `access-control-allow-origin: *` (`:207`) and discloses `lan`, all `addresses`, interface names, ports, and room count (`:209-220`). The WebSocket upgrade at `/ws` (`:270-285`) validates only pathname, 4–8 char `room`, and `role` (`game` or `pad`); there is no `Origin` check, pairing token, authentication, or rate limiting. A `role=game` connection displaces the existing game socket (`:299-303`, closes old socket with code 4001).
- Files: `scripts/controller-server.mjs:149`, `:202-221`, `:268-305`; room generation in `src/remote.js`.
- Impact: Any device on the LAN, or a malicious web page opened on the same machine (WebSocket connections are not blocked by CORS; no Origin validation), can query LAN topology, join a room as a pad to inject/observe controller traffic, or connect as `role=game` to displace the real game and disrupt play. A 4-character code over a 32-character alphabet is only ~1,048,576 possibilities with no attempt throttling.
- Current mitigation: Only the 4-character room code acts as a secret, and the server binds on LAN for phone pairing; no TLS client auth.
- Recommendations: Validate `Origin` (and `Host`) on `/ws` upgrades and `/api/info`; remove `access-control-allow-origin: *` or restrict to the game origin; require a random per-session pairing token (embedded in the QR/link, checked on upgrade) for `role=game` takeovers and pad joins; rate-limit failed room joins; default to binding loopback/LAN only when pairing is explicitly enabled; avoid disclosing full `interfaces`/`addresses` from `/api/info` (return only the one URL needed for pairing).

**Self-signed TLS cache and phone trust model:**
- Risk: `scripts/controller-server.mjs` generates a self-signed certificate with `selfsigned` covering `localhost`, `127.0.0.1`, and every current LAN address (`:100-138`), caching it on disk. A cache file `.tarmac-cache/controller-tls.json` exists in the worktree (gitignored via `.gitignore`; contents not inspected or reproduced here). Regeneration depends on host address matching; phones must manually accept an untrusted certificate; HTTPS startup is best-effort and falls back to HTTP/WS.
- Files: `.tarmac-cache/controller-tls.json` (presence only), `scripts/controller-server.mjs:100-138`, `:418-425`, `.gitignore`.
- Impact: Private key material sits in plaintext under the repo working directory; users are trained to bypass certificate warnings; any LAN listener can impersonate the relay over HTTP fallback.
- Recommendations: Create the cache directory/file with user-only permissions, document how to delete/rotate it, keep cert validity short and scoped to current hosts, never expose private key material through `/api/info` or static file serving, and state clearly in UI copy when HTTPS is unavailable.

**Driver-name normalisation mismatch:**
- Risk: Documentation/architecture states names are cleaned to `A-Za-z0-9 . _ -`, but `normaliseDriver` (`src/characters.js:129-149`) only trims, uppercases, and slices to 14 characters. Charset scrubbing lives only in the `#driver-name` input listener (`src/main.js:4262-4278`). Names loaded from `localStorage` via the stored driver/career state bypass the input filter.
- Files: `src/characters.js:129-149`, `src/main.js:4262-4278`, `src/career.js`.
- Impact: Persisted or tampered state can contain arbitrary Unicode/control or markup characters in driver names. Rendering mostly uses `textContent` and `helmetSvg`/`escapeAttr` (`src/characters.js:505-565`), which limits XSS, but validation is inconsistent and any future HTML interpolation becomes risky.
- Current mitigation: `textContent` for name display and attribute escaping in `helmetSvg`; input-level cleaning in `src/main.js`.
- Recommendations: Enforce the allowed charset inside `normaliseDriver` as the single source of truth (used by input, decode paths, and career state), and audit every `innerHTML` sink in `src/main.js` (for example `src/main.js:926`, `:1576`, `:1611`) to keep unbounded strings out of template literals.

**Missing Content-Security-Policy:**
- Risk: `index.html` ships a single module script with no CSP meta tag or headers (GitHub Pages provides no configurable headers). The app relies on careful `innerHTML` handling and has no defense-in-depth if an injection sink appears.
- Files: `index.html`, `src/main.js`, `public/controller.html`.
- Recommendations: Add a restrictive meta CSP (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:* ws://localhost:* http://127.0.0.1:* http://localhost:*; object-src 'none'; base-uri 'self'`), adjusting `connect-src` for the controller host and external font/CDN origins actually used. Inline styles in `public/controller.html` constrain `style-src`; prefer moving inline CSS/JS to files before tightening it.

## Performance Bottlenecks

**Permanent decoded GLB cache plus eager rival preloading:**
- Problem: `preparedCache` (`src/car-model.js:383`) stores a promise per car id with no eviction for successful entries (`src/car-model.js:1156-1176`). `preloadRivalModels` (`src/rivals.js:114-120`) warms all 11 rival car models while the player is in the garage. `public/models` totals ~39.8 MB compressed on disk; largest files are `public/models/porsche/porsche.glb` (9.47 MB), `public/models/amg/amg.glb` (7.41 MB), and `public/models/supercar/supercar.glb` (6.62 MB). Decoded geometry and textures consume substantially more RAM/VRAM than compressed GLB size.
- Files: `src/car-model.js:383`, `:1156-1182`, `:1197-1201`, `:1435-1449`, `:1554-1565`; `src/rivals.js:114-120`; `public/models/**`
- Impact: First garage visit downloads and parses ~40 MB of models and retains all decoded scenes for the page lifetime. On mobile/low-memory devices this causes long stalls, high memory pressure, and potential tab eviction.
- Improvement path: Replace the unbounded map with an LRU/size-bounded cache (keep player car plus active rivals); drop rival preloading in the garage or defer it to the race intro after the player launches; expose a model cache release path on quit-to-menu; verify shared-scene immutability (see Fragile Areas).

**Track rebuild and disposal on every layout change:**
- Problem: Changing circuits rebuilds procedural geometry, instanced scenery, and canvas textures from scratch, and the previous root is traversed/disposed in `src/main.js:3022-3042` (`disposeTrack`). `src/track.js` (~2,821 lines) allocates heavily per layout.
- Files: `src/main.js:3022-3042`, `src/track.js`
- Impact: Layout switches cause frame hitches and repeated GPU buffer/texture churn; rapid browsing between circuits repeatedly pays full build/dispose cost.
- Improvement path: Cache recent built tracks (for example last 2–3 layouts) and dispose LRU entries; share geometry/material atlases across circuits; measure build/dispose time with `performance.now()` around track swaps and surface budgets in the browser checks.

**Fixed-step catch-up cap turns low frame rates into slow motion:**
- Problem: `FIXED_STEP = 1 / 120` (`src/main.js:127`) and the loop runs at most 10 steps per frame (`src/main.js:5634-5642`), then resets `accumulator = 0` when `steps === 10`. Above ~83 ms of frame time (below ~12 fps), simulated time is discarded: the race runs slower than real time and lap timing/physics drift from wall-clock behavior.
- Files: `src/main.js:127`, `src/main.js:5634-5642`
- Impact: Low-end laptops, mobile devices, thermal throttling, or background contention degrade into slow-motion gameplay with growing input latency instead of dropping frames gracefully.
- Improvement path: Add adaptive quality scaling (renderer pixel ratio, shadow map size, scenery density) before raising the step cap; track dropped-time statistics and show a low-FPS hint; keep a hard spiral-of-death guard (for example max 12–16 steps) and log discarded time for diagnostics.

**Repeated linear segment scans in track queries:**
- Problem: `nearest`-style queries in `src/track.js` scan all track segments; these are invoked repeatedly per fixed step for the player and rivals (`src/main.js:3435-3478`), at 120 Hz in the worst case. With 24 circuits of varying segment counts, cost scales with layout size and field count.
- Files: `src/track.js`, `src/main.js:3435-3478`
- Impact: CPU cost grows with circuit detail and rival count; a hot per-step cost on larger circuits and during rival field updates.
- Improvement path: Track the last nearest segment index per car and search a local window (±N segments) before falling back to a full scan; or build a coarse spatial grid/segment buckets once per layout. Add a micro-benchmark in `scripts/smoke.mjs` or a Node perf check.

**No WebGL failure or context-loss handling:**
- Problem: `new THREE.WebGLRenderer` at `src/main.js:373` has no try/catch fallback. No `webglcontextlost`/`webglcontextrestored` listeners exist in `src/main.js`. Unsupported/blocklisted GPUs or mobile context loss leave a blank canvas or dead UI.
- Files: `src/main.js:373`
- Impact: Users on unsupported browsers/GPUs or after GPU resets see a broken page with no guidance, and no error boundary exists to recover state.
- Improvement path: Wrap renderer creation in try/catch and show a static "WebGL unavailable" panel. Register `webglcontextlost` (call `preventDefault()`, pause the loop, show an overlay) and `webglcontextrestored` (rebuild renderer resources or prompt reload). Consider detecting `renderer.getContext().isContextLost()` in the loop health check.

**Share-card font readiness:**
- Problem: `drawResultCard` in `src/share-card.js` sets canvas fonts such as `"italic 700 34px 'Chakra Petch', ..."` (`:72`, `:89`, `:95`, `:112`, `:138`, `:152`, `:160`) without ensuring the webfont is loaded. First open or slow font loading silently exports a PNG using fallback fonts.
- Files: `src/share-card.js:25-176`
- Impact: Inconsistent share cards; hard to notice because fallback text still renders.
- Improvement path: Before drawing, `await document.fonts.load('700 34px "Chakra Petch"')` (and weights used) with `document.fonts.ready` fallback; add a query flag or test assertion that `document.fonts.check(...)` passes before `drawResultCard`.

## Fragile Areas

**Unchecked top-level DOM lookups and missing error boundary:**
- Files: `src/main.js` (element map around lines `139-360`, event wiring starting around `4262`), `src/main.js:3927-3938` (`modalOpen`).
- Why fragile: Many required elements are fetched once at module load; any missing/renamed id yields `null` and a runtime `TypeError` during setup or first interaction. `modalOpen()` assumes all modal objects exist. A single thrown error at startup leaves the page inert with no message.
- Safe modification: Change markup ids cautiously and keep selectors in one validated map; run `npm run build` and the browser suites after any HTML edits.
- Test coverage: Browser suites would catch missing ids only if both pages load under the test harness; there is no explicit startup smoke test for `index.html` in CI.

**Implicit game-state transitions across main loop, UI, and input:**
- Files: `src/main.js` (`startEngine`, `quitToMenu`, `handleResultsAgain` at `3940-3949`, `openReplay`, `openPhoto`, `modalOpen` at `3927-3938`, `dom` flags around lines `338-352`), `src/input.js`.
- Why fragile: Mode is encoded in multiple booleans/strings (`gameMode`, `running`, `raceFinished`, `replayActive`, `photoActive`, modal visibility) rather than a single state machine. Results/retry/career/garage/replay/photo paths all toggle flags independently; input hotkeys bypass modal state. Regressions appear as stuck overlays, double starts, or input firing in the wrong screen.
- Safe modification: Trace every transition through these flags before edits; prefer routing new flows through existing functions (`startEngine`, `quitToMenu`, `startCareerRound`) instead of toggling booleans directly.
- Test coverage: Covered behaviorally in `scripts/features-check.mjs` (large script) but not in CI; no exhaustive transition tests.

**Shared decoded GLB scene mutation and disposal:**
- Files: `src/car-model.js:1155-1201`, `:1369-1371`, `:1435-1449`, `:1554-1565`; `src/rivals.js:114-120`, `:458-462`.
- Why fragile: Cached GLB scenes are shared across garage/rivals (comments at `src/car-model.js:1200` state one group at a time). Per-mount adjustments (castShadow, materials, visibility) mutate shared objects; disposing wrapper resources must not dispose shared cached geometries/materials or subsequent cache hits fail. Rival fields exclude the player car, which avoids some conflicts, but returning to the garage and re-mounting the same car reuses cached objects.
- Safe modification: Treat cached scenes as immutable templates; clone only lightweight wrappers or restore mutated properties in a `finally`; never dispose cached GLB geometry/material from a per-instance `dispose()`.
- Test coverage: No automated check recreates a player car after rival use and verifies visuals/resources; browser features checks touch rivals but not disposal reuse.

**Unseeded procedural randomness in track construction:**
- Files: `src/track.js` (for example `Math.random()` usage at `:1025-1028`, `:1044-1052`, `:1072-1075`, plus further scenery builders).
- Why fragile: Track textures/scenery differ on every build/reload, so visual regressions and layout-specific defects are not reproducible; screenshot/pixel tests would be nondeterministic. Existing checks inspect instanced clearances rather than pixels.
- Safe modification: Expect nondeterministic layout in tests; avoid assertions on generated texture/scenery positions unless seeded.
- Test coverage: No deterministic visual snapshots.

**Browser test harness coupled to `window.__tarmac` and local browser binaries:**
- Files: `src/main.js:5016+` (`window.__tarmac`), `scripts/features-check.mjs` (6,445 lines), `scripts/controls-check.mjs` (2,665 lines), `scripts/prod-check.mjs` (1,271 lines), `scripts/capture.mjs` (689 lines), and the `playwright-core` devDependency in `package.json`.
- Why fragile: Tests reach into internal debug hooks and rely on locally installed Edge/Chromium through `playwright-core`; internal renames break large scripts, and none of these suites run in CI. A DOM/wiring refactor in `src/main.js` can invalidate hundreds of lines of assertions at once.
- Safe modification: Keep `window.__tarmac` method/property names stable, or migrate tests to role/label selectors; run relevant scripts manually before editing DOM/state logic.
- Test coverage: Broad but unenforced; `scripts/smoke.mjs` (71 lines) and `scripts/diag.mjs` (25 lines) are the only small suites.

**Network discovery and timeout assumptions in pairing:**
- Files: `src/remote.js:107-136` (`fetchServerInfo`, `AbortSignal.timeout?.(2500)`), `src/remote.js:231-260`, `scripts/controller-server.mjs:149-220`.
- Why fragile: `AbortSignal.timeout` is optional-chained; browsers without it get no timeout on `/api/info`. An HTTPS-hosted game page reaching an HTTP/HTTPS local controller depends on browser private-network-access/mixed-content behavior; failure messages assume port 4174 and local server states. Loopback/private-network policies differ across browsers.
- Safe modification: Test pairing from both `npm run dev` (HTTP localhost) and the deployed HTTPS page; keep port/error copy aligned with `src/controller-protocol` if extracted.
- Test coverage: No automated pairing/controller integration tests.

## Scaling Limits

**Browser localStorage budget:**
- Current capacity: Origin-scoped `localStorage` (typically ~5–10 MB per browser). Ghost payloads cap at `GHOST_MAX_SAMPLES = 6000` (`src/lap-data.js:7`), serialized as JSON via `encodeGhost` (`src/lap-data.js:28-29`); keys are scoped per layout/car/challenge (`src/main.js:929-976`).
- Limit: With 24 layouts, 12 cars, hotlap + challenge scopes, and multiple long-lap ghosts, JSON ghost records plus setups/career state can approach or exceed quota; writes then fail silently (`src/main.js:965-976`).
- Scaling path: Compact ghost encoding (typed arrays/base64, lower sample rate or delta compression), cap stored ghosts per scope with LRU eviction, show storage usage/reset control, and export/import ghosts as files instead of only localStorage.

**GPU and memory budget for car models and tracks:**
- Current capacity: `public/models` is ~39.8 MB compressed across 12 GLBs; `preparedCache` keeps every loaded car decoded for the session (`src/car-model.js:383`, `:1156-1176`); rival preload warms all 11 rivals (`src/rivals.js:114-120`); procedural tracks allocate canvases, instanced meshes, and materials per layout (`src/track.js`).
- Limit: Mid/low-end mobile GPUs and browsers with per-tab memory limits; WebGL context loss or tab eviction under pressure. No adaptive quality or cache eviction exists.
- Scaling path: Bounded LRU model cache, lazy rival loading, shared texture/material atlases, renderer pixel-ratio and shadow scalability, dispose of inactive tracks; track `renderer.info` memory/geometries in diagnostics.

**Controller relay concurrency:**
- Current capacity: One in-memory Node HTTP/HTTPS/WS process (`scripts/controller-server.mjs`), rooms map with one `game` socket and a `Set` of pad sockets per room, `maxPayload: 8192` (`:268`), bound to `0.0.0.0` (`:149`).
- Limit: Single process/local network only; no auth, no rate limits, no persistence of rooms across restarts; displacing the game socket is trivial. Suitable for one household/session, not public or multi-game hosting.
- Scaling path: Add room ownership via pairing token, limit pads per room and connection rate, expire idle rooms/connections, and consider per-connection backpressure (`ws` bufferedAmount checks).

**Content/model volume and page size:**
- Current capacity: 24 procedurally built circuits and 12 car models shipped as static assets; one large HTML page (`index.html`) plus `public/controller.html` (~1,694 lines) and `src/style.css` (~4,221 lines). No route-level code splitting (single Vite entry).
- Limit: Initial JS/CSS parse and first render grow with `src/main.js`; adding more cars/layouts increases loader work and GPU memory.
- Scaling path: Dynamic imports per major subsystem, lazy track/model data modules, split the controller page's inline CSS/JS into cacheable assets.

## Dependencies at Risk

**Non-commercial model licences:**
- Risk: `public/models/bmw/bmw.glb` (BMW M4 GT3 Evo) and `public/models/amg/amg.glb` (Mercedes-AMG GT3 Evo with factory Red Bull livery) are CC BY-NC-SA 4.0 per `README.md`; that licence forbids commercial use and imposes share-alike obligations on adaptations. Brand names and Red Bull/AMG livery add trademark exposure.
- Impact: Blocks commercial release/distribution of the bundle unless assets are replaced or separately licensed; share-alike terms create licence-compatibility questions for the distributed package. Other models are CC BY 4.0 (`LC26`, `LC25`, `LC-LMDH`) or CC0 (remainder), so attribution must stay intact.
- Migration plan: Replace the two NC models with CC0/CC BY-compatible equivalents or secure written commercial permission; keep `README.md` licence table and any credits file synchronized with `public/models/`.

**Mutable GitHub Actions references and broad workflow permissions:**
- Risk: `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` reference mutable major tags (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4`). The deploy workflow grants `pages: write` and `id-token: write` at workflow level, so the build job inherits them.
- Impact: A compromised/moved action tag can execute in CI/deploy context; over-broad token permissions increase blast radius on build steps.
- Migration plan: Pin actions to full commit SHAs and update via Dependabot/Renovate; move `permissions` to the specific deploy job (`contents: read` for build) and keep top-level permissions at `contents: read`.

**Runtime dependencies used only by the local controller:**
- Risk: `package.json` lists `qrcode-generator`, `selfsigned`, and `ws` in `dependencies` even though they serve the standalone Node controller (`scripts/controller-server.mjs`, controller pairing) rather than the static site bundle; `three` (+ `vite`, `playwright-core` in dev) complete the tree. `package-lock.json` exists, and `npm audit` reports 0 vulnerabilities.
- Impact: Larger install/audit surface for a static deployment and temptation to treat controller packages as browser-shipped code; future vulnerabilities in `selfsigned`/`ws` will flag the whole app even when the controller is unused.
- Migration plan: Keep Node-only packages in a separate workspace/package or at least document the boundary clearly; pin versions through the lockfile and enable automated dependency updates; re-run `npm audit` in CI.

## Missing Critical Features

**Startup error boundary and WebGL fallback:**
- Problem: No global `error`/`unhandledrejection` handler, no WebGL-unavailable panel, and no context-loss recovery. A startup exception or GPU failure leaves a blank or broken page.
- Blocks: Reliable operation on unsupported hardware, mobile GPUs, and during ad-block/storage failures; without it, user reports contain no actionable diagnostics.

**Automated error/diagnostic reporting:**
- Problem: A fully static site has no telemetry, crash reporting, or local error log persistence. `scripts/diag.mjs` is a 25-line stub and is not wired into scripts.
- Blocks: Detecting layout-specific crashes, low-FPS patterns, storage quota failures, and controller pairing failures in the field.

**CI enforcement of browser and static checks:**
- Problem: `.github/workflows/ci.yml` runs only `npm run smoke` and `npm run build`; lint, controls (`npm run test:controls`), features (`npm run test:features`), and controller server tests are absent. Deploy runs `npm run check:prod -- --dist dist` only at release time.
- Blocks: Catching gameplay/UI regressions before merge; preventing broken builds from reaching the deploy workflow.

**Controller pairing robustness and trust UX:**
- Problem: The phone controller is LAN-only, uses uncertified self-signed TLS with manual trust, has no pairing token or room ownership, and relies on browser private-network/loopback allowances from HTTPS pages. No feature handles untrusted networks.
- Blocks: Reliable, safe phone-controller use on shared Wi-Fi, captive portals, or strict mobile browsers; the current model exposes the LAN and permits session takeover.

**Gameplay/product scope limitations:**
- Problem: Documented absences in the README/architecture notes: no force feedback, no true multiplayer, no pit stops/flags/VSC, no dynamic rubber-banding/time-of-day/weather transitions, no cloud leaderboards/accounts, no keyboard remapping, and a desktop-first layout for the main game.
- Blocks: Competitive online play, long-form race strategy features, and accessible input customization; treat as roadmap items rather than defects.

## Test Coverage Gaps

**Input and modal keyboard interactions:**
- What is not tested: Focused-input typing (driver name/number) while global hotkeys are active; `R`/`Enter` side effects in garage; keyboard operation of selects/ranges/checkboxes inside the controls modal; Enter double-fire on focused buttons.
- Files: `src/input.js`, `src/main.js:3927-3938`, `src/main.js:4262-4290`; suites `scripts/controls-check.mjs`.
- Risk: Hotkey regressions block data entry or trigger race resets/camera/mute changes; high user-visible impact.
- Priority: High

**Pure-module unit tests:**
- What is not tested: `encodeGhost`/`decodeGhost` corruption and size bounds (`src/lap-data.js`), `normaliseDriver`/`helmetSvg` escaping (`src/characters.js`), career state normalisation/round logic (`src/career.js`), setup save/load validation (`src/customization.js`), room parsing (`src/remote.js`), persistence quota failures (`src/main.js`, `src/customization.js`).
- Files: `src/lap-data.js`, `src/characters.js`, `src/career.js`, `src/customization.js`, `src/remote.js`, `src/main.js`.
- Risk: Corrupt `localStorage` payloads, malformed ghost data, and quota errors can crash or silently lose progress; no fast tests catch this.
- Priority: High

**Controller server HTTP/WS tests:**
- What is not tested: Malformed percent-encoding paths, path traversal, Origin/`role=game` takeover, room join limits, TLS cache regeneration, static file containment, `/api/info` exposure.
- Files: `scripts/controller-server.mjs`; no test file exists for the server.
- Risk: Uncaught exceptions/DoS and unauthorized session takeover pass unnoticed.
- Priority: High

**Browser E2E outside CI and accessibility coverage:**
- What is not tested: `.github/workflows/ci.yml` does not run `npm run test:controls`, `npm run test:features`, `npm run capture`, `npm run diag`, or `npm run check:prod`; no automated accessibility assertions (labels, focus order, live regions, contrast), no storage-failure simulation, no WebGL context-loss test, and no responsive/mobile pairing flow test.
- Files: `scripts/features-check.mjs` (6,445 lines), `scripts/controls-check.mjs` (2,665 lines), `scripts/prod-check.mjs` (1,271 lines), `scripts/capture.mjs` (689 lines), `scripts/smoke.mjs` (71 lines), `scripts/diag.mjs` (25 lines), `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`.
- Risk: Regressions in save/load, results, career, replay/photo, and share flows merge without detection; accessibility defects remain unknown.
- Priority: Medium

**Recommended test additions:**
- Add `node --test` suites under `tests/` for `src/lap-data.js`, `src/characters.js`, `src/career.js`, `src/customization.js`, and `src/remote.js`.
- Add a controller integration suite spawning `scripts/controller-server.mjs` on an ephemeral port and asserting `400` on malformed `%`, `403` on traversal, rejection of foreign `Origin`, and token-gated `role=game`.
- Install Playwright's Chromium in CI (`npx playwright install --with-deps chromium` or a lighter `playwright-core` browser cache path) and run a trimmed critical-path suite on PRs, with heavier `features-check` on a schedule or merge queue.
- Extend `scripts/controls-check.mjs` with typing/input-focus and keyboard-modal scenarios once the input guard is implemented.

---

*Concerns audit: 2026-12-24*
