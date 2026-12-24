# Pitfalls Research

**Domain:** Brownfield browser racing game — closing TARMAC's LibreCorsa feature gap (static Three.js + Vite, vanilla ES modules, localStorage, LAN phone relay)
**Researched:** 2026-12-24
**Confidence:** HIGH for repo-specific traps (code map, CONCERNS.md, tests, gap list) / MEDIUM for browser-API support claims not re-verified today (re-check during phase research)

Phase references use the 15-step suggested phasing in `.planning/research/LIBRECORSA-GAPS.md` (P0 1–5, P1 6–12, P2 13–15); gap IDs are included so mappings survive roadmap renumbering. Every pitfall assumes the existing game, its static deploy and its 12 cars / 24 circuits / phone controller stay shippable after each phase.

## Critical Pitfalls

### Pitfall 1: Raising the physics rate against a 10-step cap and linear track scans
**What goes wrong:** Moving from `FIXED_STEP = 1 / 120` (`src/main.js:127`) to 240–500 Hz multiplies per-step work that is already linear in track size: `track.nearest()` scans 560–760 segments and is called for the `before` hit, `lastHit` and every rival each step (`src/main.js:3435–3478`). The loop runs at most 10 steps then resets the accumulator (`src/main.js:5634–5642`), so low-end laptops/phones hit slow motion sooner while `raceClock += dt` (`:5633`) still advances — lap timing and simulation diverge. Integration changes also shift every existing baseline: `scripts/smoke.mjs` bounds, 20 Hz ghosts (`GHOST_MAX_SAMPLES = 6000`), 10 Hz replay, `buildPaceProfile`/`paceFor` rival pace, medal factors, `tarmac.bestLap.*`, `tarmac.medals.*` and seeded `tarmac.challenge.*` times.
**Why it happens:** "High-rate model" is treated as a constant bump, not a performance-plus-data-migration project; the cost is invisible on a fast dev desktop with no rivals.
**How to avoid:** Keep 120 Hz as the default compatibility profile and add per-car profiles, micro-substeps (brakes/low speed) and physics versioning. Before raising the rate: cache each car's nearest segment and search a local window, add a Node micro-benchmark, make the step cap / spiral-of-death guard explicit, derive lap time from fixed steps rather than wall `dt`, and tag ghosts/best laps/medals/challenge records by `physicsVersion`; never silently invalidate or compare records across versions. If render cadence decouples from physics, interpolate only visuals between the last two poses and never feed interpolated state into lap, ghost or replay logic.
**Warning signs:** `smoke` thresholds loosened "for the new model"; impossible or unbeatable challenge times; dropped-step logs > 0 on mid hardware; stutter only once 11 rivals spawn; old ghosts drifting sideways.
**Phase to address:** Suggested Phase 3 (PHYS-01/03, PHYS-09), gated by Phase 1 (CI + benchmark baseline); timing ground rules set in Phase 2 (PHYS-02/08).

---

### Pitfall 2: Full-sim defaults break keyboard driveability and existing records
**What goes wrong:** Per-car physics, TC/ABS/steering assists, weight transfer and Pacejka-style grip applied by default make binary-keyboard driving twitchy, understeery or spin-prone, and silently change every car's lap time. Assists become mandatory or hidden; a "realistic" default contradicts TARMAC's arcade feel and the keyboard ramp (`CAR.steerRate`).
**Why it happens:** Sim fidelity is chased as the goal, forgetting keyboard players have binary pedals and a steering ramp — not an analog wheel.
**How to avoid:** Make the current feel the default `Standard` profile; add assists as explicit, deterministic tunables in the handling/condition pipeline (not forked `stepCar` copies), with keyboard pedal modulation and a `Casual` preset. Per-car profiles must still pass `smoke`-style bounds plus keyboard-only hotlap checks. Record the active handling profile in saved records' metadata.
**Warning signs:** Keyboard testers spinning on exit; "assists on" required to finish a lap; median lap times shift by more than a few percent without a migration note; `smoke` checks edited instead of kept.
**Phase to address:** Suggested Phase 2 (PHYS-02/08); protect through Phase 3 and Phase 10.

---

### Pitfall 3: Tyre thermal runaway and double-counted wet grip
**What goes wrong:** Adding temperature/pressure/wear strips (PHYS-04) on top of `conditionFactors(weatherId, tyreId, wear)` and `tyreGripAtWetness()` (`src/weather.js:293`), plus dynamic track wetness/rubbering (WX-01/04), applies two wet penalties for one rain event or integrates thermal state unstably at higher rates. Per-step wear already quantises at 0.5% and rebuilds `handling` (`src/main.js:3458–3468`); finer thermal state can make that thrash or oscillate.
**Why it happens:** Each feature adds its own grip multiplier and per-step integrator; nobody owns a single grip equation or update cadence.
**How to avoid:** Define one grip pipeline (`base × weather/tyre × track state × thermal`) with one owner per factor; track wetness/rubber is a shared state consumed once, never applied on both tyre and track sides. Use a stable (semi-)implicit, clamped thermal integrator and bound all ranges. Add Node limiting-case tests: steady-state temperature, monotonic wet grip between compounds, step-size convergence, no NaN under extreme wear. Reset track/tyre state (including drying-line and rubbering arrays) on layout and session change, and never persist it in localStorage.
**Warning signs:** Grip drops quadratically when rain starts; temperature spikes in one frame on kerbs; wet laps double-counted against the heavy-rain baseline; tests only check endpoints, not convergence.
**Phase to address:** Suggested Phase 4 (Tyres 2.0: PHYS-04, WX-01/04); re-validate in Phase 5.

---

### Pitfall 4: Per-frame world rebuilds for dynamic weather and time of day
**What goes wrong:** Driving transitions through `applyWeather()` disposes the rival field (`src/main.js:1396–1408`) and `ensureRivals()` rebuilds 11 GLB rivals; per-frame material/light/texture rebuilds trigger shader recompiles and frame spikes. Changing light counts, always-on wet reflections or headlights tank low-end GPUs (render scale already floors at 0.72, `src/main.js:5832–5836`). Time acceleration leaks into physics if visual time shares the race clock.
**Why it happens:** Transitions re-run the existing "switch weather" function per tick, and visual time is stored with race time.
**How to avoid:** Interpolate numeric uniforms only (wetness, fog, sky colours, exposure) with a fixed light count and pre-warmed materials; never call `applyWeather`/rival disposal from a transition path. Keep `raceClock` and lap timers independent of time-of-day (time-of-day is visual or a separately tested deterministic track-temperature input). Pool and cap spray particles; put reflections, headlights and shadow updates behind quality presets and throttle them; fake wet reflections where possible.
**Warning signs:** Frame-time spike on weather change; rival cars reload when rain starts; `needsUpdate` or allocations in the tick path; lap time changes with only time-of-day; night scenes below 30 fps on mid phones.
**Phase to address:** Suggested Phase 5 (WX-01..04); graphics presets in Phase 15 (PLAT-03).

---

### Pitfall 5: Silent quota failures and unversioned keys lose player saves
**What goes wrong:** `store()` swallows all exceptions (`src/main.js:476–482`), as do `src/customization.js`, `src/remote.js` and relay pairing persistence. Ghosts, telemetry traces, 20-min replays, HUD layouts, key maps, setup shares and mods push `localStorage` past its typical ~5–10 MB origin budget; saves fail while the UI says "saved". Renaming or reshaping `tarmac.*` keys without migration loses career/setup/best-lap/phone pairing on upgrade. Two tabs overwrite each other; a second game tab in the same room displaces the first (`room.game.close(4001)` in `scripts/controller-server.mjs:299–303`).
**Why it happens:** Persistence is helper-by-helper try/catch with no adapter, versioning, quota accounting or error surface.
**How to avoid:** In Phase 1, centralise a storage adapter returning `{ ok, error }` with a non-blocking "storage unavailable/full" warning and tests that mock `setItem` throwing. Keep every existing key readable; add explicit schema versions and idempotent migrators that preserve unknown keys. Move large blobs (telemetry, replay, mods) to IndexedDB with LRU eviction; compact ghosts and export to files. Handle `storage` events / last-write-wins merge and stop per-feature catch blocks.
**Warning signs:** Save missing after reload in private mode; best lap updates only in memory; quota errors during long ghost collections; migration deleting unrecognised keys; second tab resets settings.
**Phase to address:** Suggested Phase 1 (QUAL-03), then every phase adding persisted data (7, 8, 9, 15).

---

### Pitfall 6: IndexedDB races and untrusted import/mod input
**What goes wrong:** Async IDB writes race reads (ghost/setup read before write resolves); `onblocked` upgrades hang when another tab holds an old DB; `versionchange` is ignored. Importing ghost/setup/mod JSON parses multi-MB payloads on the main thread, lets attacker-shaped keys (`__proto__`, `constructor`, `prototype`) through generic deep merges, or feeds names into `innerHTML` (`src/main.js:926, 1576, 1611`; `normaliseDriver` only trims/uppercases/slices — charset scrubbing lives only in the `#driver-name` listener). Mods that allow JS or unvalidated GLB/physics patches become arbitrary code execution or GPU OOM.
**Why it happens:** Import is treated as trusted local data and merge helpers are generic; modding is scoped as a feature with no threat model.
**How to avoid:** Cap size before `JSON.parse`/IDB; validate schema; allowlist fields and build objects explicitly (no deep merges from input); enforce the allowed driver-name charset inside `normaliseDriver` (`src/characters.js:129–149`) and render with `textContent`. Use one versioned IDB schema, handle `onblocked`/`versionchange`, close connections on `pagehide`, make writes idempotent and surface transaction errors. Mods stay declarative data with validated manifests, asset/size caps, no `eval`/inline script, CSP, a physics-profile hash so modded runs are not ranked with stock, and preserved `CREDITS.md` attribution/licence fields.
**Warning signs:** "First save after reload is blank, second works"; IDB upgrade hangs with two tabs; `__proto__` appears in imported payloads; imported name renders markup; mods shipped as JS bundles.
**Phase to address:** Phase 1 for name/HTML/JSON hygiene; Suggested Phase 7 (PRACT-02/05) and Phase 15 (PLAT-04).

---

### Pitfall 7: Service worker under `/TRAMAC/` caches stale builds and breaks tests
**What goes wrong:** A root-scoped, cache-first SW serves old HTML pointing at purged hashed chunks after deploy → white screen. `skipWaiting()`/`clients.claim()` lets a new worker take over mid-race while the page still runs old JS; old tabs then request chunks that no longer exist. Pre-caching the 12 GLBs (~39.8 MB) blocks install and floods storage. In dev it makes Vite HMR lie; Playwright suites on `:5173` or `check:prod` can pass against cached old assets. Cache names collide with sibling sites on the shared `unknown-fig.github.io` origin, and an SW intercepting the controller page defeats its `cache-control: no-store` (`scripts/controller-server.mjs:193–197, 235–238`).
**Why it happens:** PWA is bolted on with boilerplate `skipWaiting` + `clients.claim`, ignoring Vite's base path and the test harness.
**How to avoid:** Register only under `import.meta.env.PROD` with a base-aware URL/scope (`/TRAMAC/sw.js`, scope `/TRAMAC/`). Precache build-generated hashed app assets; use network-first navigation; never precache the 40 MB model pack (runtime cache with limits). Ship an explicit "update ready — reload when safe" prompt, reload only outside a live session, handle lazy-chunk load errors, and clean only `tarmac-*` prefixed caches. Block SW in existing dev/feature/prod suites except one dedicated PWA test; verify offline and update flows against the `/TRAMAC/` build; keep manifest `start_url`/`scope`/icons base-correct, and provide manual install guidance for browsers without an install prompt.
**Warning signs:** "Works after Ctrl+Shift+R"; stale UI after a Pages deploy; tests pass once then fail when cached; `skipWaiting()` in the install handler; SW registered on `localhost:5173`.
**Phase to address:** Suggested Phase 15 (PLAT-01); test-isolation guard added with Phase 1 CI work.

---

### Pitfall 8: Relay and phone pairing regressions while adding controls and P2P
**What goes wrong:** Today's relay binds `0.0.0.0` (`scripts/controller-server.mjs:149`), returns LAN interfaces/addresses/room counts with `access-control-allow-origin: *` (`:202–220`), accepts any WS upgrade with only room+role (`:270–285`), lets `role=game` displace the real game (`:299–303`), crashes on malformed `%` at `decodeURIComponent` (`:258`), has a prefix-only containment check (`:182`), and a client/server room regex mismatch (4 vs 4–8). Extending this protocol for remapping, on-device touch setup or P2P signaling — or changing the QR/pairing URL — breaks `npm run test:controls` (real relay on `4399`, dev relays `4174/4175`, HTTPS phone page) and exposes the LAN.
**Why it happens:** The relay is treated as dev plumbing; new features extend rooms without a threat model.
**How to avoid:** Phase 1: try/catch decode → 400, separator-safe path containment, shared `src/controller-protocol.js` constants/regex, `Origin`+`Host` validation, a per-session pairing token in the QR URL validated on `/ws`, join rate limits, trimmed `/api/info` (no interface list), and pairing verified from both `:5173` and the Pages HTTPS origin. Reuse that hardened protocol with high-entropy rooms and expiry — never expose public signaling on an unauthenticated `0.0.0.0` bind. Keep relay/HTTPS/QR assertions green and add Origin/token tests.
**Warning signs:** New QR link drops `room`/token; Safari/Firefox phone pairing fails; `/api/info` shape changes without `src/remote.js`; controls-check port conflicts; a second tab steals the game role.
**Phase to address:** Suggested Phase 1 (QUAL-02); reused by Phase 9 (CTRL) and Phase 13 (MP-01 signaling).

---

### Pitfall 9: Hotkey bug replicated into remapping, modals and HUD editor
**What goes wrong:** `src/input.js` handles window-level keydown, calls `preventDefault()` for `DRIVE_KEYS` and fires actions regardless of focus (`:330–375`); `modalOpen()` counts the controls modal as open but Space/Arrows are still prevented, breaking selects/ranges/checkboxes. New keyboard remapping, setup-wizard fields, HUD/editor inputs and layout naming inherit this: typing a binding letter fires reset/mute/camera or never reaches the field; pointer-lock orbit conflicts with HUD drag and `Escape`.
**Why it happens:** Input is a global listener with no focus/edit context; remap capture is added as another global listener.
**How to avoid:** Fix Phase 1 first: return early for editable/focused controls and open modals, allow only explicit `Escape` close, and add typing + keyboard-modal regression tests in `controls-check`. Remap capture uses `event.code` (layout/IME-safe), consumes events only while active, detects duplicate bindings, reserves `Escape`, supports reset/defaults, ignores key repeat and clears keys on blur/visibilitychange. HUD editor uses pointer capture (not pointer lock), pauses/zeros driving input, has explicit Done/Cancel, and `Escape` closes the editor without also toggling pause.
**Warning signs:** Typing in a new field changes camera/weather; Space clicks twice or scrolls in a modal; remap capture steals gameplay keys; `Escape` both cancels and opens pause; no typing tests in `controls-check`.
**Phase to address:** Suggested Phase 1 (QUAL-01), then Phase 8 (HUD-01 editor) and Phase 9 (CTRL-01 remapping).

---

### Pitfall 10: Drifting the phone gyro contract while refactoring controller code
**What goes wrong:** `scripts/controls-check.mjs` asserts exact gyro behaviour: 30° lock, 0.04 deadzone, sensitivity 0.5–2.0, steady values 0.583/0.479 (±0.01), immediate first send < 8 ms (not the 30 Hz keepalive), moving-only predictive lead (`GYRO_LEAD_TIME = 0.06 s`, `GYRO_MOTION_STALE = 140 ms`), ZERO calibration, tilt independence. Refactoring `public/controller.html` (≈1.7k inline lines) for remapping, on-device touch, setup wizard or i18n — or batching sends/changing permission requests — breaks these and pairing; orientation still needs HTTPS plus one user gesture, and a new touch/HUD layer can swallow pointer events.
**Why it happens:** Gyro lives inline in one controller page; new controller features touch the same send path and pointer handlers.
**How to avoid:** Treat `GYRO_LOCK`, `GYRO_DEADZONE`, `GYRO_LEAD_TIME`, `GYRO_MOTION_STALE` and the immediate-send path as frozen; extract only pure functions with identical constants, then run `npm run test:controls`. Request orientation+motion in the same click gesture, keep `?room=` parsing and touch-pad handlers exclusive with `.gyro-on`, keep the 30 Hz keepalive/retry, and keep the `#steer-value` text format the tests read (or update tests deliberately).
**Warning signs:** `controls-check` 0.583/0.479 assertions fail; steering waits for a timer tick; gyro works on dev HTTP but not the HTTPS page; permission needs two taps; on-device steering steals touch from the gyro tray.
**Phase to address:** Suggested Phase 9 (CTRL-02..04), gate enforced from Phase 1 CI; Phase 15 i18n re-runs it.

---

### Pitfall 11: Assuming WebHID/FFB/VR are portable browser APIs
**What goes wrong:** WebHID (`navigator.hid`) is Chromium-only, secure-context-only, and `requestDevice()` needs a user gesture; permissions are per-origin, so localhost and `https://unknown-fig.github.io` do not share them. FFB output reports are vendor/device-specific; a force left applied on blur, pause, finish or unplug becomes a stuck wheel. Gamepad rumble support varies; DualSense triggers/lightbar need WebHID report quirks and can conflict with Windows drivers; WebXR needs HTTPS + user activation with browser/device-dependent support and comfort/perf risk at racing speed. Browser telemetry cannot send UDP directly — it needs a local bridge reachable by any web page unless Origin/token-checked. Desktop/Android wrappers add code-signing, notarisation, Play Store asset-links and auto-update maintenance for little reach beyond the PWA. No `beforeinstallprompt` exists on every browser (iOS uses its own Share → Add to Home Screen flow).
**Why it happens:** The gap list names APIs, and implementation assumes one Chromium desktop with the developer's hardware.
**How to avoid:** Feature-detect at runtime; hide/disable unsupported options; never block boot or existing gamepad/wheel detection. Keep WebHID protocol builders as pure functions tested with fake devices; test the gesture/permission flow only in supported Chromium. Build an FFB safety state machine that clips/zeros force on `blur`, `visibilitychange`, `pagehide`, pause, finish and disconnect with a watchdog, unit-tested in Node. Gate VR behind opt-in, comfort settings and a quality preset, leaving the default camera loop untouched. Telemetry bridge stays optional, local-only and token-gated (HW-02). Prefer the PWA over Tauri/Electron/Android wrappers; if wrappers are pursued, budget signing/notarisation/update infrastructure and ship them as thin opt-in shells after PLAT-01.
**Warning signs:** Firefox/Safari throws during controls init; wheel stays heavy after alt-tab; device picker opens without click; telemetry expects `ws://localhost` from the static site; VR work alters the default render loop.
**Phase to address:** Suggested Phase 9 (CTRL-02, CTRL-04) and Phase 15 (HW-01..04, PLAT-02).

---

### Pitfall 12: P2P/online turns into mandatory backend, desync and client-trust
**What goes wrong:** WebRTC without TURN fails on symmetric NAT/cellular; manual copy-paste signaling is high friction; a 4-character room on an unauthenticated LAN relay is inadequate for public rooms. Lockstep determinism across browsers/CPUs fails (float math, `Math.random`, wall-clock `raceClock`, differing tick rates/profiles) → desync. Trusting client-submitted lap times makes leaderboards trivially spoofable. Online code imported at boot violates the static-first rule: `check:prod` flags off-base requests, GitHub Pages cannot hold OAuth secrets and its origin/CORS rules must be allowed by any backend, accounts become required to play, and free-tier limits (cold starts, write quotas, WebSocket limits) surprise at launch.
**Why it happens:** Multiplayer is designed as "sync physics", and online as "call an API", without separating optional services from the local game.
**How to avoid:** Host-authoritative simulation with 10–20 Hz snapshots + interpolation and local input prediction/reconciliation; send inputs to the host, sync clocks from the host with round-trip adjustment, and never require determinism or trust client timestamps. Signaling uses the hardened relay pattern (Phase 1) or manual SDP fallback, with STUN + TURN, high-entropy rooms, expiry and ticket auth. Online features lazy-load only after explicit opt-in, make zero boot-time off-base requests, use OAuth Authorization Code + PKCE (public client, minimal scopes, privacy notice), validate submitted laps server-side or mark them unranked, and rate-limit. Keep local records usable offline and degrade gracefully when the backend is down.
**Warning signs:** Online import in the main bundle/boot; impossible lap records on a leaderboard; multiplayer tested only on one Wi-Fi; room state tied to `Date.now`; no offline path; account wall before the garage.
**Phase to address:** Suggested Phase 13 (MP-01) and Phase 14 (MP-02/03, ONLINE-01..03); must never regress Phase 1 static guarantees.

---

### Pitfall 13: CI browser coverage added in a way that flakes or races ports
**What goes wrong:** Headless WebGL via SwiftShader is slow; fixed sleeps (`waitForTimeout` of 120/250/1400 ms) flake under CI load, and `Math.random()` scenery makes pixel comparisons nondeterministic. Browser suites assume dev server `:5173`, relay `:4174/4175`, Windows Edge paths and the dev-only `window.__tarmac` hook; they can clash on ports, room displacement or leftover storage. On `ubuntu-latest` CI there is no Edge and `playwright-core` downloads no browser. Running the 6.4k-line `features-check` and 2.6k-line `controls-check` on every PR can blow time/memory budgets; renaming any `window.__tarmac` method breaks hundreds of assertions.
**Why it happens:** "Add browser tests to CI" is treated as a YAML change rather than harness hardening.
**How to avoid:** Keep `smoke` fast and required. In CI install Playwright Chromium (`npx playwright install --with-deps chromium`) and use env/executable discovery (generalise the dev-server suites the way `prod-check.mjs` already discovers browsers); run a trimmed critical-path suite on PRs and full `test:controls`/`test:features`/`capture`/`check:prod` on schedule or merge queue. Replace sleeps with `waitForFunction` on state/DOM, keep console/pageerror assertions, isolate browser contexts/localStorage and use unique rooms; keep the test relay on `4399`. Treat `window.__tarmac` names as a stable API and assert its absence in prod; keep explicit inventory regression gates for 12 cars, 24 circuits' lengths/surfaces, and the gyro suite. Never kill the developer's running `:5173`/`:4174`/`:4175` or touch VPN/network state (`ProTUN`).
**Warning signs:** PR runs time out sporadically; pass locally, fail in Actions; port-in-use warnings in logs; screenshot/pixel failures; test counts cut to make CI pass; hard-coded Edge paths.
**Phase to address:** Suggested Phase 1 (QUAL-05); extended in every phase that touches tests.

---

### Pitfall 14: Scope/process traps — mega-phases, refactor-while-shipping, clean-room erosion
**What goes wrong:** Bundling "physics + tyres + weather" or "HUD editor + 15 layouts + colour-blind + i18n" into one phase makes regressions untraceable and burns context. Extracting `src/main.js` (~5.9k lines) in the same phase as a behaviour change breaks `window.__tarmac` and giant test scripts with no bisect point. Chasing full sim fidelity (500 Hz, 6-DOF, Pacejka) or copying LibreCorsa's AGPL code/assets/track data/branding contaminates MIT and violates clean-room; mandatory accounts/backend contradict out-of-scope; colour-blind palette work trips literal RGB assertions in `features-check` (`rgb(255, 140, 132)`), and i18n across hardcoded English in `index.html`, `public/controller.html`, `src/main.js`, aria-labels and canvas share cards breaks exact-text tests unless staged.
**Why it happens:** The gap list is used as a delivery checklist; refactoring feels convenient while a file is open; the reference is easy to paste "just one table".
**How to avoid:** Ship one feature per phase (engine + UI + persistence + tests + revert point). Do `src/main.js` seam extractions as separate no-behaviour-change steps with tests green before/after, preserving `__tarmac` API names. Clean-room: write from feature descriptions only, keep own design notes, never paste/translate LibreCorsa code/assets/sounds/track data/logos, audit new files for foreign headers, preserve `CREDITS.md` (BMW/AMG models are CC BY-NC-SA non-commercial). Keep `Standard` arcade keyboard-first; treat the reference as a ceiling, not a spec. Defer the full 15 HUD layouts, 12 languages, triple-screen and VR to opt-in slices — ship the mechanism plus 2–3 presets first.
**Warning signs:** Phase plan lists >3 gap IDs with new files; refactor diff mixed with feature diff; a new file mirrors reference structure; new hardcoded English or literal palette RGBs; feature needs sign-in to reach the garage; "we'll fix baselines later".
**Phase to address:** Every phase (roadmap rule), especially Suggested Phases 1, 8 and 15; clean-room/licence audit at Phase 1 and before content-heavy phases.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Adding features into `src/main.js` as new module-level `let`s | Fast wiring | 5.9k-line file already; hidden coupling, conflicts, fragile hook | Only thin wiring; new subsystems use `createX(deps)` + pure modules |
| Leaving storage in per-feature `try/catch` | No error UI to build | Silent data loss, no quota control | Never after the Phase 1 adapter lands |
| Re-running `applyWeather()` per transition tick | Less new code | Rival GLB rebuilds, spikes, shader churn | Never in the frame loop; only user-initiated condition switches |
| Comparing new physics against old ghosts/medals | No migration work | Impossible times, corrupted baseline, lost trust | Never; version records instead |
| One-pass refactor of all HUD/i18n strings | One sweep | Unreviewable, breaks exact-text tests, context burn | Only behind a keyed i18n layer, staged with tests |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| GitHub Pages `/TRAMAC/` | Hard-coding `/models`, `/sw.js`, absolute manifest paths | Build URLs via `import.meta.env.BASE_URL`/`assetUrl()`; verify with `check:prod --dist dist` |
| Vite dev/preview + relay | Starting a second relay or assuming ports are free | Let the Vite plugin own `:4174/4175`; tests use isolated relay `:4399`; leave dev servers running |
| Static site + optional online | Boot-time fetch to an external API | Lazy-load after opt-in; boot must make zero off-base requests (`check:prod` enforces) |
| Phone controller | Caching `/controller` via SW or changing room regex on one side | Keep `no-store`, shared protocol module, Origin/token checks; test `:5173` and Pages HTTPS origins |
| WebHID / Gamepad | Assuming permissions carry across origins or sessions | Request on user gesture per origin; feature-detect; fall back to keyboard/gamepad |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Higher tick with linear `nearest()` scan | Frame time grows with segments/rivals; accumulator resets drop time | Per-car segment hint + local-window scan; benchmark before raising rate | >10 cars or >120 Hz per-step cost on mobile |
| Dynamic weather / 7 times of day rebuilding materials or lights | Shader-compile hitch on each transition | Numeric uniform interpolation, fixed light count, pre-baked reflections, quality presets | First transition on mid GPU; night scenes on phones |
| Spray / full-screen wet reflections overdraw | Fill-rate bound, thermal throttling | Pooled capped particles, low-res probes, gated reflections | Mobile GPUs at night/wet with low camera |
| Unbounded GLB cache + eager rival preload (~40 MB) | Garage stalls, memory pressure, tab eviction | Bounded LRU, lazy rival load at race start, disposal path on quit | Mid/low-memory phones and multi-tab desktops |
| localStorage as telemetry/replay store | Main-thread stalls, quota failures | IndexedDB + compact encodings + pruning/export | After a few long sessions or 20-min replays |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Copying/adapting LibreCorsa code, assets or data (AGPL/CC) | Licence contamination, takedown | Clean-room from feature descriptions; own notes; licence-header audit; own assets only |
| Extending the relay on `0.0.0.0` without Origin/token/rate limit | LAN takeover, topology leak, DoS | Phase 1 hardening; token in QR; Origin checks; no `*` CORS; trimmed `/api/info` |
| HTML injection through imported names/liveries/mod metadata | XSS on a site without CSP headers | `textContent`, charset in `normaliseDriver`, schema allowlist, restrictive meta CSP |
| Generic deep merge of imported JSON/mod/setup data | Prototype pollution, memory DoS | Size cap before parse, explicit field copy, reject `__proto__`/`constructor`/`prototype` |
| Client-submitted leaderboard laps; OAuth secrets in the bundle | Spoofed times, credential leak | Server-side validation/replay or unranked flag; public PKCE client, minimal scopes, no secrets |
| Mods as code or unsandboxed assets | Arbitrary code execution, GPU OOM, cheating | Data-only validated mods, asset caps, no `eval`, physics-profile hash for ranked play |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| "More sim" defaults on binary keyboard | Players spin and cannot finish laps | Legacy `Standard` default; visible assists; keyboard-only acceptance test |
| Storage failure with no message | Lost career/ghosts, perceived data loss | Non-blocking warning + export/reset; visible pruning |
| Silent SW auto-update mid-race | Race reloads or white screen | "Update ready" prompt; reload only in garage/results; handle chunk errors |
| HUD editor/remap colliding with Escape/pointer lock | Stuck editor, unexpected pause, unusable modal | Pointer capture, explicit Done/Cancel, Escape precedence, focus return |
| Unsupported WebHID/VR toggles shown everywhere | Broken toggles on Firefox/Safari/mobile | Detect and hide/disable, explain requirements, never block start |
| Expanded/RTL HUD labels overflowing gauges or share cards | Unreadable HUD at speed | Logical CSS, pseudo-locale + layout tests, no mirroring of car/controls |

## "Looks Done But Isn't" Checklist

- [ ] **Higher-rate physics (PHYS-01):** A legacy ghost and old medal times still load after the upgrade and are labelled by physics version; no record compares across profiles.
- [ ] **Dynamic weather (WX-01..04):** A clear→rain→dry transition with rivals visible completes without rival disposal or a frame-time spike.
- [ ] **Tyre model (PHYS-04):** Temperature is stable over 5 minutes of constant cornering/braking; wet grip is applied once; step-size convergence test passes.
- [ ] **Storage (QUAL-03):** Mocked `QuotaExceededError` shows a warning and the previous save survives reload; legacy keys still decode.
- [ ] **Import/mod (PRACT-02/05, PLAT-04):** Oversized, malformed and prototype-polluting JSON is rejected before parse/merge; a bad mod leaves stock game booting.
- [ ] **PWA (PLAT-01):** A deploy update keeps one version per page, works offline under `/TRAMAC/`, and does not poison dev/Playwright suites.
- [ ] **Input/remap (QUAL-01, CTRL-01):** Typing W/A/S/D/R/Enter in every text field and keyboard operation of modal selects/ranges/checkboxes work; remap capture is Escape-safe.
- [ ] **Gyro/phone (CTRL-02..04):** `npm run test:controls` still passes 0.583/0.479, <8 ms immediate send, moving-only lead, ZERO calibration and HTTPS phone pairing.
- [ ] **Hardware (HW-01, CTRL-02):** FFB outputs zero on blur/pause/finish/disconnect; unsupported browsers hide the control and gamepad/wheel input still works.
- [ ] **Online (MP/ONLINE):** With network disabled, boot still reaches garage/hotlap and makes zero off-base requests; leaderboard rejects impossible times.
- [ ] **CI (QUAL-05):** Browser suite runs on a clean Ubuntu runner via discovered Chromium, isolated ports/localStorage, no fixed sleeps, and fails on console/page errors.

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Physics baseline drift breaks records | MEDIUM | Keep versioned baseline snapshots; segment records by physics version; offer export + "reset records"; re-lock `smoke` bounds |
| Storage migration/quota corruption | HIGH | Stop writes; preserve raw backing keys; run schema-aware recovery decoder; allow export then reset only the affected domain |
| SW serves stale build | LOW–MEDIUM | Ship corrected SW, purge only `tarmac-*` caches on activate, prompt reload; verify update path with `check:prod` and offline test |
| Relay pairing broken | MEDIUM | Accept legacy room URL for one release, regenerate QR with token, clear `tarmac.phone.*` only on explicit re-pair |
| Online outage or API mismatch | LOW if static-first | Feature-flag off the online module, fall back to local records, show "online unavailable" without blocking play |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| 1 Higher-rate physics & baselines | Phase 3 (PHYS-01/03/09); baseline in Phase 1 | Node micro-benchmark + `smoke` bounds + legacy ghost load |
| 2 Handling/assists & keyboard | Phase 2 (PHYS-02/08) | `smoke` + keyboard-only hotlap browser check; default-profile regression |
| 3 Tyre thermal & wet double count | Phase 4 (PHYS-04, WX-01/04) | Limiting-case and step-convergence Node tests; wet lap monotonicity |
| 4 Weather/time visuals & race clock | Phase 5 (WX-01..03) | Transition frame-time probe, rival-survival check, clock-isolation test |
| 5 Quota/versioned persistence | Phase 1 (QUAL-03); data phases 7/8/9/15 | Throwing-storage test, legacy-key fixtures, multi-tab storage event test |
| 6 IDB/import/mod hardening | Phase 1 hygiene; Phases 7, 15 | Reject-before-parse tests; `__proto__`/size cases; mod sandbox test |
| 7 PWA/SW stale & base | Phase 15 (PLAT-01); test guard Phase 1 | `/TRAMAC/` offline+update Playwright test; dev suites with SW blocked |
| 8 Relay/pairing security | Phase 1 (QUAL-02); Phases 9, 13 reuse | Relay tests: 400 malformed, 403 traversal, Origin/token, room regex |
| 9 Hotkeys/remap/HUD focus | Phase 1 (QUAL-01); Phases 8, 9 | `controls-check` typing, keyboard modal, remap capture tests |
| 10 Gyro contract drift | Phase 9 (CTRL-02..04); every controller edit | `npm run test:controls` (0.583/0.479, <8 ms, lead windows) |
| 11 WebHID/FFB/VR portability | Phases 9, 15 (HW-01..04) | Fake-device protocol tests, FFB safety state-machine test, feature detection |
| 12 P2P/online traps | Phases 13 (MP-01), 14 (ONLINE-01..03) | Offline boot + `check:prod`; snapshot/reconcile test; spoofed-lap rejection |
| 13 CI browser flakiness | Phase 1 (QUAL-05) and every phase | Clean Ubuntu CI green; isolated ports/storage; zero console errors |
| 14 Scope/refactor/clean-room | Every phase; Phase 1 and content phases | One-feature plan checklist; licence/file audit; `__tarmac` diff review |

## Sources

- Repo evidence: `.planning/codebase/CONCERNS.md`, `ARCHITECTURE.md`, `TESTING.md`, `STACK.md` (mapped at commit `460fd6d`, 2026-12-24); `.planning/PROJECT.md`; `.planning/research/LIBRECORSA-GAPS.md`.
- Code inspected: `src/main.js` (`FIXED_STEP`, loop, storage helpers, weather/apply paths, modal handling), `src/input.js`, `src/track.js` (`nearest` via map), `src/weather.js`, `src/lap-data.js`, `src/replay.js`, `src/characters.js`, `src/remote.js`, `public/controller.html`, `scripts/controller-server.mjs`, `scripts/controls-check.mjs`, `scripts/smoke.mjs`, `scripts/features-check.mjs`, `vite.config.js`, `package.json`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`.
- Service worker lifecycle/update hazards verified against web.dev, "The Service Worker Lifecycle" (fetched 2026-12-24): https://web.dev/articles/service-worker-lifecycle — scope defaults, `skipWaiting()` mixing versions, and origin-shared caches on project pages.
- Browser API support claims (WebHID Chromium-only/secure-context/user-gesture, WebRTC TURN need, WebXR HTTPS/activation, PWA install-prompt differences) are MEDIUM confidence from training knowledge; MDN references (`WebHID_API`, `WebRTC_API/Protocols`, `WebXR_Device_API`) timed out during this run. Re-verify at each phase's research step before promising a browser or platform.
- LibreCorsa was used only as a feature list via the gap analysis; no LibreCorsa source, assets, track data or branding were consulted or copied.

---

*Pitfalls research for: TARMAC brownfield feature-gap closure*
*Researched: 2026-12-24*
