---
last_mapped_commit: 460fd6d87cb1ff493d4cf5daa77509eb95224017
last_mapped_at: 2026-12-24
---
<!-- refreshed: 2026-12-24 -->
# Architecture

**Analysis Date:** 2026-12-24

## System Overview

TARMAC is a single-page, static three-dimensional browser racing game (Three.js + Vite, vanilla ES modules, no UI framework, no backend). One browser entry (`index.html`) loads one orchestrator (`src/main.js`), which owns the DOM, the WebGL renderer/scene, all mutable session state, the fixed-rate simulation loop and the render loop, and delegates world building, car models, rivals, input, audio, weather effects, analysis and UI to factory closures and pure data/math modules. An optional local-network Node relay (`scripts/controller-server.mjs`) lets a phone act as a controller.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Browser Shell                                                                 │
│ `index.html` (HUD, garage, modals) · `src/style.css` · `public/controller.html` │
├──────────────────────────────────────────────────────────────────────────────┤
│ Orchestrator — `src/main.js` (5,859 lines)                                   │
│ DOM refs · WebGL renderer/scene/camera/sky/lights · global session state     │
│ rAF loop + render pacing · 120 Hz fixed-step accumulator · mode/lifecycle    │
├────────────────────┬────────────────────┬──────────────────┬─────────────────┤
│ World & FX         │ Car & Input        │ Races & Audio    │ Retention/Meta  │
│ `track.js`         │ `car-model.js`     │ `rivals.js`      │ `lap-data.js`   │
│ `weather-fx.js`    │ `car-mesh.js`      │ `input.js`       │ `challenge.js`  │
│ `impact-fx.js`     │ `rival-mesh.js`    │ `remote.js`      │ `characters.js` │
│ `share-card.js`    │ `customization.js` │ `audio.js`       │ `career.js`     │
│                    │                    │ `replay.js`      │                 │
├────────────────────┴────────────────────┴──────────────────┴─────────────────┤
│ Pure domain modules (no DOM/WebGL; imported by browser code AND Node tests)  │
│ `car-physics.js` · `track-math.js` · `weather.js` · `collision.js`          │
│ `lap-data.js` · `challenge.js` · `characters.js` · `career.js` · `replay.js` │
├──────────────────────────────────────────────────────────────────────────────┤
│ Platform & Runtime                                                            │
│ Three.js/WebGL · Web Audio · Canvas 2D · Gamepad API · localStorage           │
│ WebSocket/fetch → `scripts/controller-server.mjs` (HTTP :4174 / HTTPS :4175) │
│ Vite dev/preview (`vite.config.js`) → static `dist/` on GitHub Pages          │
└──────────────────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| App shell | Static HUD (`#hud`), garage overlay (`#overlay` / `#menu-view`), results/pause/replay/photo/share/career/challenge/controls modals; loads `/src/main.js` as a module (line 780) | `index.html` |
| Stylesheet | All garage, HUD, pause, modal, responsive and phone-force-rotation rules; bundled Chakra Petch fonts via `@font-face` from `src/fonts/*.woff2` | `src/style.css` |
| Orchestrator | Renderer/scene/sky/camera/lights, DOM refs, global state, fixed 120 Hz `simulate()`, mode/session lifecycle, results, share card, replay/photo, minimap, controls wiring, rAF loop and render pacing | `src/main.js` |
| Track & world | 24 circuit layout definitions (`LAYOUTS`), centreline generation (`loopLayout()`), full textured world builder (`createTrack()`), `nearest()` queries, wetness look, start lights, scenery animation | `src/track.js` |
| Pure track maths | Arc-length lookup (`indexAtDistance`, `pointAt`, `pointAtOffset`), cached reference pace profile (`buildPaceProfile`, `paceFor`, `speedAtDistance`), `wrapDistance`, `TAU` | `src/track-math.js` |
| Car catalogue & model loader | 12 car specs (`CARS`, `CAR_ORDER`, `DEFAULT_CAR`), liveries (`LIVERIES`), GLB loading with `GLTFLoader` + `MeshoptDecoder` + `KTX2Loader`, material/wheel rigging, paint/tune setters, model cache, procedural fallback wrapping, camera anchors | `src/car-model.js` |
| Procedural fallback car | Lightweight Three.js car mesh used while a GLB decodes or if decoding fails, and by model-less smoke/capture flows | `src/car-mesh.js` |
| Vehicle physics | Pure 120 Hz bicycle-style arcade model: `CAR`, `SURFACES`, `createCarState()`, `stepCar()` | `src/car-physics.js` |
| Collision maths | Pure oriented-box SAT test: `CAR_COLLIDER` (1.0 × 2.42 half-extents), `obbContact()` minimum translation vector + contact point | `src/collision.js` |
| Garage setup model | Per-car custom setup defaults, validation, presets, tuning, stat maths, `localStorage` persistence (`tarmac.custom.<carId>`); imports car metadata and `CLASS_STATS` | `src/customization.js` |
| AI rival field | 11 kinematic rivals (`RIVAL_COUNT`), grid (`PLAYER_GRID`), difficulty profiles (`DIFFICULTIES`), weather pace scaling, per-rival Three.js groups using the other 11 official car models, contact/damage state, standings/results | `src/rivals.js` |
| Rival/ghost mesh | Lightweight procedural car used for the translucent ghost car (rivals use official models via `car-model.js`) | `src/rival-mesh.js` |
| Weather & tyre model | Pure data + rules: 4 weather states (`WEATHERS`, `WEATHER_ORDER`), 5 compounds (`TYRES`, `TYRE_ORDER`), `conditionFactors()`, `tyreGripAtWetness()`, wear, `tyreStatus()`, `formatWeatherGrip()` | `src/weather.js` |
| Weather effects | Pooled `LineSegments` rain-streak field driven by active weather/wetness; `createWeatherFx(scene)` → `setWeather()`, `update(dt, focus)` | `src/weather-fx.js` |
| Impact effects | Pooled sparks, smoke puffs and flash particles; `createImpactEffects(scene)` → `sparks/smoke/flash/damageSmoke/reset/update` | `src/impact-fx.js` |
| Input layer | Keyboard state, wheel/gamepad detection and remappable axes/buttons, pedal-rest calibration, `mergeStates()` of keyboard + pad + remote, action edge handlers; `createInput(handlers)` | `src/input.js` |
| Phone game-side client | Pairing code persistence, `/api/info` discovery, HTTPS/HTTP + WSS/WS candidate dialling, room socket lifecycle, `sendStatus()` (throttled to 10 Hz), `sendEvent()`, `connect/disconnect/regenerate`; `createRemoteControls()` | `src/remote.js` |
| Phone relay server | Node HTTP + HTTPS + shared `WebSocketServer` rooms keyed by 4-char code, `/api/info`, `/controller`, `/health`, LAN adapter ranking, cached self-signed TLS cert (`.tarmac-cache/controller-tls.json`), static `dist/` serving; also loaded by `vite.config.js` on dev/preview | `scripts/controller-server.mjs` |
| Phone controller page | Self-contained HTML/CSS/JS controller: room gate, telemetry, drag steering pad, gyro steering, pedals, command bar, forced-horizontal layout; persisted in `tarmac.phone.layout` / `tarmac.phone.gyroSens` | `public/controller.html` |
| Audio engine | Fully synthesized Web Audio graph (engine voices, wind, scrub, shift, impacts, crowd bed, cheer, claps, compressor, volume/mute); `createEngineAudio()` | `src/audio.js` |
| Characters & radio | Pure driver/helmet normalisation, `helmetSvg()`, `drawHelmetCanvas()`, 11 teams (`TEAMS`), 11 rival drivers (`RIVAL_DRIVERS`), engineer/rival deterministic radio lines over `hashString`/`mulberry32` | `src/characters.js` |
| Career state | Pure career save model: 24-round `CALENDAR`, points table, seeded form order, standings, rivalry heat, contracts, season rollover, decoders; storage keys `tarmac.career`, `tarmac.driver`, `tarmac.helmet` | `src/career.js` |
| Ghost, medals, standings | Pure ghost encode/decode (`GHOST_RATE = 20`), interpolation (`poseAtTime`, `timeAtDistance`, `deltaAtDistance`), medal thresholds and formatting, `rankStandings()`, `ghostStorageKey()` | `src/lap-data.js` |
| Seeded challenges | Pure deterministic daily/weekly challenge derivation (`hashString`, `mulberry32`, `challengeFor`, `dailyChallenge`, `weeklyChallenge`, `challengeFromSearch`, `shareUrlFor`, `challengeStorageKey`) | `src/challenge.js` |
| Replay buffer | Pure 10 Hz pose ring buffer (`createReplayBuffer`, `REPLAY_LIMIT = 240` s) with sampling and interpolation | `src/replay.js` |
| Result share card | Canvas 2D 1200×630 result card (`drawResultCard`) and `shareCanvas()` PNG download / Web Share fallback | `src/share-card.js` |
| Verification harness | Node physics suite, headless Edge Playwright flows, feature sweep, phone/controls suite, production bundle check, page-error diagnostic | `scripts/smoke.mjs`, `scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`, `scripts/prod-check.mjs`, `scripts/diag.mjs` |
| Build config | Vite config + `phoneControllerPlugin` starting the controller server on dev (`5173`) and preview (`4173`) | `vite.config.js` |

## Pattern Overview

**Overall:** Hub-and-spoke monolith — one large orchestrator module (`src/main.js`) over small factory-closure adapters (`createX(...)` returning plain objects) and pure, side-effect-free domain modules.

**Key Characteristics:**
- Single-page static app: no router, no server-side rendering, no backend. All persistence is `window.localStorage` (plus `localStorage` in `src/input.js`, `src/remote.js`, `src/customization.js` and `public/controller.html`).
- `src/main.js` is the single integration point: every feature module is imported there (lines 1–125), its state variables are declared at module scope (lines 526–685), wired into DOM event listeners at module scope (lines 4046–4985), and consumed inside `frame()` (line 5605) and `simulate()` (line 3413).
- Factory closures own subsystem state and expose plain object APIs with getters and methods, never classes: `createTrack()`, `createCarModel()`, `createInput()`, `createRemoteControls()`, `createEngineAudio()`, `createRivalField()`, `createReplayBuffer()`, `createWeatherFx()`, `createImpactEffects()`, `createCarMesh()`, `createRivalMesh()`.
- Pure domain modules contain data tables, deterministic maths and serialisation decoders; they do not import `three`, touch the DOM or call `localStorage`, and are imported directly by Node test scripts (`scripts/features-check.mjs`, `scripts/smoke.mjs`).
- Deterministic seeding: `hashString()` + `mulberry32()` in `src/challenge.js` drive challenge selection, rival form order, engineer/rival radio copy and career calendar weather/tyre packages.
- Fixed-timestep simulation with a display-paced renderer: physics runs at 120 Hz (`FIXED_STEP = 1 / 120`, `src/main.js:127`); rendering is rate-limited to integer multiples of display refresh ticks (60 fps driving/replay/photo, 30 fps garage, 15 fps paused/results) with immediate redraws on steering/pedal changes.
- Three.js objects are created outside the pure layer and attached to `scene` (or a track/rival `THREE.Group`) in the owning module; `src/main.js` passes `scene`, `track`, `renderer` into adapters via explicit arguments.

## Layers

**Shell & Styling:**
- Purpose: Static DOM surface and CSS for the garage studio, HUD, pause/results cards, modals, replay/photo overlays and the phone controller page.
- Location: `index.html`, `src/style.css`, `public/controller.html`
- Contains: HUD (`#hud`), garage overlay (`#overlay` → `#menu-view` with car/layout/tune/tyres/driver tabs), `#challenge-modal`, `#career-modal`, `#pause-view`, `#results`, `#replay-ui`, `#photo-ui`, `#share-modal`, body-level `#controls-modal`, `#credits-modal`.
- Depends on: DOM IDs referenced through the `$` helper in `src/main.js:133` and `data-*` attributes (`data-car`, `data-layout`, `data-livery`, `data-finish`, `data-tab`, `data-mode`, `data-difficulty`, `data-weather`, `data-tyre`, `data-medal`).
- Used by: Users directly (browser) and headless tests that click/assert against DOM IDs.

**Orchestrator:**
- Purpose: Own the simulation/render loop, global state, mode/session transitions, DOM syncing, event wiring and dev test hook.
- Location: `src/main.js` (sections marked with banner comments: game modes at 626, medals/ghosts at 869, challenges at 1035, modes UI at 1223, weather/tyres at 1261, characters & career at 1507, AI field at 2059, results at 2121, share card at 2486, replay/photo at 2601, minimap at 3839, input at 3926, retention UI at 4119, controls wiring at 4887, loop at 5527, render pacing at 5541).
- Contains: module-level `let`/`const` state, ~170 DOM element references, all `start*/finish*/update*/apply*/sync*/build*/open*/close*` functions, the `window.__tarmac` dev hook (5014–5525 at `import.meta.env.DEV`), and `frame()`.
- Depends on: every module in `src/`; Three.js; browser APIs.
- Used by: `index.html` only (`<script type="module" src="/src/main.js"></script>`).

**Scene Builders & Visual Adapters:**
- Purpose: Create and animate Three.js/Web Audio/Canvas objects and expose imperative handles.
- Location: `src/track.js`, `src/car-model.js`, `src/car-mesh.js`, `src/rival-mesh.js`, `src/weather-fx.js`, `src/impact-fx.js`, `src/audio.js`, `src/share-card.js`
- Contains: `createTrack()`, `createCarModel()`, `createWeatherFx()`, `createImpactEffects()`, `createEngineAudio()`, `createRivalMesh()`, `createCarMesh()`, `drawResultCard()`, `shareCanvas()`.
- Depends on: `three` (and `three/addons/*` in `car-model.js`/`car-mesh.js`), Canvas 2D, Web Audio, pure modules (`characters.js` for helmets, `track-math.js`, `weather.js`).
- Used by: `src/main.js`, `src/rivals.js` (calls `createCarModel`/`preloadCarModel`).

**Feature Services & Input Adapters:**
- Purpose: Own stateful subsystems that bridge platform APIs and pure rules.
- Location: `src/input.js`, `src/remote.js`, `src/rivals.js`, `src/customization.js`
- Contains: merged input polling and mapping (`createInput`), phone WebSocket pairing (`createRemoteControls`), AI rival field construction/update/results (`createRivalField`), garage setup defaults/validation/persistence (`loadCustom`, `saveCustom`, `effectiveStats`, etc.).
- Depends on: browser APIs (`localStorage`, `fetch`, `WebSocket`, `Gamepad API`), `three` (`rivals.js` only), pure modules.
- Used by: `src/main.js`.

**Pure Domain Modules:**
- Purpose: Deterministic rules, data tables, serialisation and geometry maths testable in plain Node.
- Location: `src/car-physics.js`, `src/track-math.js`, `src/weather.js`, `src/collision.js`, `src/lap-data.js`, `src/challenge.js`, `src/characters.js`, `src/career.js`, `src/replay.js`
- Contains: constants (`CAR`, `SURFACES`, `WEATHERS`, `TYRES`, `CAR_COLLIDER`, `POINTS_TABLE`, `CALENDAR`, `TEAMS`, `RIVAL_DRIVERS`, `MEDAL_FACTORS`, `GHOST_RATE`, `REPLAY_RATE`, …), step functions, formatters, decoders.
- Depends on: only each other (`src/characters.js` → `src/challenge.js` for `hashString`/`mulberry32`; `src/career.js` → `src/challenge.js`, `src/characters.js`, `src/weather.js`); `src/car-physics.js`, `src/track-math.js`, `src/weather.js`, `src/collision.js`, `src/lap-data.js`, `src/challenge.js` and `src/replay.js` have no imports.
- Used by: `src/main.js`, `src/track.js` (`src/track.js` itself imports `three`, so it is a scene builder, not pure), `src/rivals.js`, `src/car-model.js`, `src/car-mesh.js`, `src/share-card.js`, and Node scripts.

**Local Companion Server (optional, dev/phone only):**
- Purpose: Relay phone pad input/commands to the game tab and telemetry/events back; serve the controller page and optionally built `dist/`.
- Location: `scripts/controller-server.mjs`, wired into Vite dev/preview by `phoneControllerPlugin()` in `vite.config.js`; standalone via `npm run controller` (`if (enteredDirectly)` block at line 517).
- Contains: `createControllerServer({ port, httpsPort, host, root, logger })` → `listen()`, `close()`; rooms `Map` of `{ game, pads:Set, lastStatus }`; endpoints `/api/info`, `/health`, `/controller`, `/`; WS `/ws?role=game|pad&room=CODE`.
- Depends on: Node `http`, `https`, `ws`, `selfsigned`, `os`/`fs`/`path`.
- Used by: Vite dev/preview plugin, `npm run controller`, `scripts/controls-check.mjs`.

**Verification & CI:**
- Purpose: Node-level and headless-browser regression checks; build/deploy gates.
- Location: `scripts/smoke.mjs`, `scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`, `scripts/prod-check.mjs`, `scripts/diag.mjs`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`
- Contains: custom `check()` assertions, Playwright-core launch of local Edge/Chromium with SwiftShader flags, production subpath server, GitHub Pages build + upload.
- Depends on: `playwright-core`, Vite dev server (`npm run dev`) for browser scripts, built output for `prod-check.mjs`.
- Used by: npm scripts in `package.json` and CI/deploy workflows.

## Data Flow

### Boot & Initialization

1. `index.html` renders the static shell and loads `/src/main.js` as a module (`index.html:780`).
2. `src/main.js` imports all modules and `./style.css` (lines 1–125), then executes module-scope setup in order: constants (`FIXED_STEP = 1 / 120`, `MAX_SPEED`, `COUNTDOWN_TIME`, `GEAR_BANDS`, `DAMAGE_LOSS`, lines 127–131); DOM element refs via `$` (line 133 onward); Three.js `WebGLRenderer` and `applyRendererSize()` (`main.js:373–391`); `configureCarTextures(renderer)` (`main.js:391`); `scene`, sky dome shader, `camera`, hemisphere/sun/fill lights (`main.js:393–465`).
3. `localStorage` helpers (`readStored`, `store`, `readNumber`, `readRaw`, `main.js:467–504`) load driver/helmet/career saves (`main.js:508–515`), then `layoutId` and `track = createTrack(layoutId)` (`src/track.js:1364`) is added to the scene (`main.js:526–529`), followed by `weatherId`/`tyreId`, `weatherFx`, menu stage ring, `carState`, `carId`, `custom`, `carModel = createCarModel(carId)` (`src/car-model.js:1382`) added to the scene (`main.js:574–585`), `audio`, and all session flags/state (`main.js:587–685`).
4. `inputApi = createInput({...})` (`main.js:4046`) and `remote = createRemoteControls({...})` (`main.js:4098`) are created at module scope; DOM listeners for buttons, tabs, pickers, modals and keyboard are attached (`main.js:4110–4985`).
5. Init calls run at `main.js:4987–5012`: `buildCarRail`, `buildLayouts`, `buildPresets`, `buildTyrePicker`, `buildWeatherPicker`, `buildHelmetPicker`, `buildCredits`, `buildControlsForm`, `refreshPadSelect`, `syncControlsForm`, `syncRemoteUi`, `buildMinimap`, `placeMenuCamera`, `syncAudioUi`, `applyWeatherScene`, `updateMenuInfo`, `updateMedalHud`, `updateModeUi`, optional `warmRivals()`, then `carModel.ready.then(() => updateMenuInfo())`.
6. A shared deep link is resolved once: `requestedChallenge = challengeFromSearch(window.location.search, garagePools)` and, if present, `setTimeout(() => startChallenge(requestedChallenge), 0)` (`main.js:5009–5012`). `challengeFromSearch` lives in `src/challenge.js:189`.
7. In dev builds only (`import.meta.env.DEV`), `window.__tarmac` is attached (`main.js:5014–5525`) with snapshot/control methods used by the headless tests. `prod-check.mjs` asserts it is absent from production bundles.
8. `requestAnimationFrame(frame)` starts the loop (`main.js:5859`). The model finishes loading asynchronously; until then the procedural fallback mesh is shown and `carModel.status` is `"loading"`.

### Frame Loop (`src/main.js:5605–5857`)

1. Schedule next frame: `requestAnimationFrame(frame)` (`main.js:5606`); `dt = Math.min(now - last, 0.1)` (`main.js:5608`); `renderDt += dt`; `sampleRafCadence(nowMs)` records rAF gaps 2–50 ms into a 40-sample window (`main.js:5574–5581`).
2. Render pacing: `targetRenderFps()` (`main.js:5567–5572`) returns 60 when `photoActive` or replay is playing or `running && !paused`; 30 when not running (garage); 15 otherwise (paused/results). `nextRenderDivider()` (`main.js:5583–5595`) picks an integer tick divisor from the 20th-percentile rAF interval, yielding 1 when the page is already slow. `shouldRender` is true every `renderDivider`-th tick (`main.js:5613–5619`).
3. Input: `input = inputApi.poll()` (`main.js:5621`). `liveInput = running && !paused && countdown <= 0`; when not live, `activeInput` is a zeroed input (`main.js:5622–5625`).
4. Simulation while `running && !paused` (`main.js:5628–5656`): `updateRadio(dt)`; if `countdown > 0` call `updateCountdown(dt)`; otherwise advance `raceClock += dt`, accumulate `accumulator += dt`, and run up to 10 fixed steps of `simulate(activeInput)` (`FIXED_STEP = 1 / 120`), zeroing the accumulator if the cap is hit. If not `raceFinished`, record a 20 Hz ghost sample (`recordGhostSample(dt)`) and a 10 Hz replay pose (`replay.record(dt, {...})` from `src/replay.js:19`). When not live, `accumulator = 0`.
5. Visual/effects updates every tick (`main.js:5661–5721`): damage smoke (`impactFx.damageSmoke`) every 0.07 s for player damage > 32% and rival damage > 0.32; `impactFx.update(dt)`; `updateGoFlash(dt)`; `sceneryClock += dt`; then either `updateReplay(dt)`, or `updateCarVisual(dt)` (`main.js:3532`) plus photo-mode orbit camera (`updatePhotoCamera`) / live camera (`updateCamera(dt, now)`, `main.js:3571`) / menu `camera.lookAt(lookTarget)`; `updateGhostVisual(now)` (`main.js:5721`).
6. Forced redraw on input change (`main.js:5726–5734`): if live input was actually applied in a physics step and differs from `lastRenderedInput` (`inputNeedsFrame`, `main.js:5558–5565`), set `shouldRender = true` and record the rendered input.
7. Throttled UI/telemetry/audio (`main.js:5739–5824`): HUD at 30 Hz (`updateHud(input)`, `main.js:3661`, only while `running && !paused`); minimap at 20 Hz (`drawMinimap()`); controls panel live values at 10 Hz when open; phone telemetry at 10 Hz only when `remote.connected` (`remote.sendStatus({...})`, `main.js:5758–5775`); clap crowds under corner load; `audio.update({ rpm, throttle, speed, slip, corner })` at 30 Hz (`main.js:5810–5824`).
8. Adaptive resolution (`main.js:5828–5839`): EMA of frame time (clamped at 80 ms) over 1.5 s windows; step `renderScale` down by 0.1 (floor 0.72) when average frame > 24 ms, up by 0.05 (cap 1.0) when < 15.5 ms; `applyRendererSize()` re-applies DPR capped at 1.5 (`MAX_RENDER_RATIO`, `main.js:371`).
9. Render (`main.js:5841–5856`), only when `shouldRender`: `sky.position.copy(camera.position)`; sun and fill lights follow `carModel.group.position`; `track.animate(renderDt, sceneryClock)`; `weatherFx.update(renderDt, focus)`; `renderer.render(scene, camera)`; `renderDt = 0`.
10. `visibilitychange` handler resets the clock, rAF sample window and drops stale gaps on tab return (`main.js:5597–5603`).

### Fixed Physics Step (`simulate(input)`, `src/main.js:3413–3530`)

1. Early-out if `raceFinished` (`main.js:3414`). If race-like and `playerDamage >= 100` and not yet retired, `markPlayerRetired()` (`main.js:3415–3417`).
2. If retired, replace driver input with zero throttle/steer and braking (then handbrake below 0.5 m/s forward) and advance `retireClock += FIXED_STEP` (`main.js:3421–3431`).
3. Query `before = track.nearest(carState.x, carState.z)` and classify `surface = surfaceAt(before)` (road / kerb / grass from lateral offset, `main.js:3235–3240`).
4. Integrate one step: `stepCar(carState, driveInput, FIXED_STEP, surface, handling)` (`src/car-physics.js:53`).
5. Wall resolution: `resolveWallCollision()` (`main.js:3242–3302`) tests four corner probes against `track.wallLimit(index, side)`, pushes the car back along the wall normal (two passes), kills outward velocity with small bounce, scrubs speed, triggers `audio.collide`, `impactShake` and a remote `impact` event on hard hits.
6. Race-like only (`isRaceLike()`, `main.js:778–780`, true for `gameMode === "race" || "career"`): if `rivalField` exists and is visible, call `rivalField.update(FIXED_STEP, raceClock)` (`src/rivals.js`) and `resolveRivalCollisions()` (`main.js:3304`); any contact triggers a second `resolveWallCollision()` (`main.js:3437–3440`).
7. Retirement completion: if retired and (`carState.speed < 0.45` or `retireClock >= 12`), call `finishSession()` and return (`main.js:3442–3448`).
8. Refresh `lastHit = track.nearest(...)`; detect grass entry edge (`previousSurface !== grass && currentSurface === grass`) → `onGrassEntry()` (`main.js:3450–3456`).
9. Tyre wear accrues per metre (`moved / track.length * wearPerLap * surfaceWear`, ×1.25 kerb, ×1.5 grass); whenever the 0.5%-quantised wear bucket changes, `applyHandling()` rebuilds `handling` (`main.js:3458–3468`); `checkTyreRadio()` (`main.js:3469`).
10. Lap progress: signed centreline delta `track.cum[hit.index] - track.cum[lastIndex]`, wrapped by ±`length / 2`, clamped to `max(segmentSpacing * 1.5, speed * FIXED_STEP * 3)` so shortcuts cannot complete a lap; `progress += delta` (`main.js:3471–3481`).
11. Lap-start detection on first throttle/brake/speed (`main.js:3483–3487`).
12. Lap completion when `progress >= track.length` (`main.js:3489–3528`): compute `lapTime = raceClock - lapStart`, `lastDelta` vs previous best, update `sessionBestLap`; non-race-like records ghost finish (`finishGhostLap`); save best (`saveBest`, key `tarmac.bestLap.<layoutId>`); save medal per layout (`tarmac.medals.<layoutId>`); `lap += 1`; reset `lapStart`, subtract length from progress; `remote.sendEvent("lap", ...)`; engineer radio (`finalLap` / `lap`); if `gameMode !== "hotlap" && lap > raceTotalLaps` call `finishSession()` and return.
13. `trackCleanPasses()` (`main.js:3529`) for career overtakes/rivalry heat.

### Session Lifecycle

1. **Launch:** garage button (`startButton`, `main.js:4110`) or `Enter`/gamepad Start/phone `start` command → `startOrResume()` (`main.js:3960`) → `startEngine()` (`main.js:3733`) when not running. Challenge/career launches go through `startChallenge()` (`main.js:1178`) / `startCareerRound()` (`main.js:2000`), which set the mode and fixed conditions first, then call `startEngine()`.
2. **`startEngine()`** (`main.js:3733–3790`): starts audio and sets voice; resets results/share/replay/photo/radio/career tracking; sets `baseStats` from `effectiveStats()` (`challengeTune` override when in a challenge); calls `resetCar()` (`main.js:3190`); refreshes ghost; for race-like modes calls `warmRivals()`, `ensureRivals()` (`main.js:2061`), `rivalField.reset()`, `placeOnGrid()` (`main.js:2091`), emits lights/weather radio; sets `running = true`, `paused = false`, `countdown = COUNTDOWN_TIME` (4.6 s), shows start-light DOM, hides overlay/pause/menu.
3. **Countdown:** `updateCountdown(dt)` (`main.js:3792–3828`) steps five start lights every 0.7 s via DOM classes and `track.setStartLights(on)`; at `countdown <= 0` sets `goTimer = 1.1`, resets `raceClock = 0`, calls `audio.cheer(1)`, emits engineer `go` radio and remote `go` event. Rival taunt at third light (`main.js:3806–3811`).
4. **Racing:** `frame()` steps `simulate()` at 120 Hz; `updateHud()` (`main.js:3661`), minimap, camera, audio, ghost delta, phone telemetry and radio run alongside. Pause (`Escape` / gamepad / phone `pause`) → `togglePause()` (`main.js:3994`), shows `#pause-view`, freezes the clock and simulation.
5. **Finish:** race-like end via lap completion (`lap > raceTotalLaps`), retirement stop, or dev hook → `finishSession()` (`main.js:2480–2484`) dispatches to `finishRace()` (`main.js:2252`), `finishCareer()` (`main.js:2319`) or `finishChallenge()` (`main.js:2424`). Each sets `raceFinished = true`, hides HUD/overlay state changes, computes standings/medals/best, builds `lastResults`, fills `#results` (podium/list/stats), draws the share card (`shareLastResult()`) and emits remote `finish`.
6. **After results:** `#results` buttons (`results-again` → `handleResultsAgain()` at `main.js:3940`, `results-garage` → `handleResultsGarage()` at `main.js:3951`) either restart (`startEngine()`), start the next career round, or quit to the hub. Restart or quit resets via the same `resetCar()` path.
7. **Quit to garage:** `quitToMenu()` (`main.js:2831`) resets the car/session, restores menu camera/stage and overlay, closes modals, clears transient state; if the mode was challenge/career, `returnFromChallenge()` (`main.js:1204`) or `returnFromCareer()` (`main.js:2042`) restores the snapshotted garage layout/car/weather/tyre/lap count.

### Mode & Condition Transitions

- **Modes:** `garageMode` is `"hotlap" | "race"` (persisted in `tarmac.mode`); `gameMode` is the live mode `"hotlap" | "race" | "challenge" | "career"`. `modeLabel()` (`main.js:771`) and `updateModeUi()` derive HUD badges, pickers and difficulty locking from `gameMode`. `isRaceLike()` (`main.js:778`) gates rival spawning, damage, retirement, grid start and position HUD.
- **Challenges:** `startChallenge(challenge)` (`main.js:1178–1202`) snapshots `{ carId, layoutId, weatherId, tyreId }` into `challengeReturn`, selects the challenge circuit/car (`selectLayout` `main.js:3044`, `selectCar` `main.js:3070`), applies fixed weather/tyre with `{ persist: false }`, sets `gameMode = "challenge"`, `raceTotalLaps = challenge.laps`, refreshes ghost and starts. Weather/tyre/layout/car/difficulty pickers are disabled while `gameMode === "challenge" || "career"` (`syncConditionControls`, `main.js:1354–1376`).
- **Career:** the career hub modal (`#career-modal`, built/updated around `main.js:1507–1999`) reads/writes `career` via pure functions in `src/career.js` (`createCareer`, `careerRounds`, `recordRound`, `acceptContract`, `contractOffers`, `rankedStandings`, `decodeCareer`). `startCareerRound()` snapshots garage state into `careerReturn`, applies the round's fixed weather/tyre with `persist: false`, selects the round circuit and starts a 3-lap (`CAREER_LAPS`) race-like session. `finishCareer()` records the round, renders points/standings and share card.
- **Weather/tyre:** `applyWeather(id, { persist })` (`main.js:1396–1408`) disposes any existing `rivalField`, calls `applyWeatherScene()` (`main.js:1271–1293`, updates sky shader uniforms, hemisphere/sun/fill lights, fog, exposure, `track.setWetness()`, `weatherFx.setWeather()`), `applyHandling()` (`main.js:1378–1394`, recomputes `handling = baseStats × damage loss × conditionFactors()`, refreshes damage/tyre/weather UI) and `syncConditionControls()`. `applyTyre(id, { persist, fresh })` (`main.js:1410–1419`) resets `tyreWear = 0` when fresh and calls `applyHandling()`. Both persist to `tarmac.weather` / `tarmac.tyre` only when `persist` is true.
- **Rival field invalidation:** `ensureRivals()` (`main.js:2061–2089`) rebuilds `rivalField` when track id, player car id, difficulty, weather or player identity key changes; `applyWeather()` disposes it eagerly. `warmRivals()` (`main.js:1231`) preloads the 11 other official models.

### Input & Phone Controller Pipeline

1. **Local input:** `src/input.js` module scope loads `settings`/`restAxes` from `tarmac.controls` / `tarmac.controls.rest` (`src/input.js:95–97`). `inputApi.poll()` reads keyboard (`DRIVE_KEYS`), the selected gamepad/wheel via `navigator.getGamepads()` (wheel detection via `WHEEL_RE` and non-standard mapping), applies axis mapping/inversion/deadzone and measured pedal rest points, edge-triggers action buttons (`onStart`, `onPause`, `onQuit`, `onReset`, `onCamera`, `onReplay`, `onPhoto`, `onMute`, `onDevicesChanged`), and merges keyboard + pad + remote with `mergeStates()` (strongest absolute steer wins, max throttle/brake, handbrake OR, `steerAnalog` flag). `setRemoteState()` stores the latest phone input with a timestamp; `freshRemote()` expires it after a short window.
2. **Phone pairing (game side):** `createRemoteControls()` (`src/remote.js:71`) restores `tarmac.phone.room` / `tarmac.phone.url`, generates a 4-char room (`ROOM_ALPHABET`), fetches `/api/info` from candidate `127.0.0.1:4174` (HTTP) then `:4175` (HTTPS) on HTTPS pages, or `localHost():4174` on HTTP pages, picks a LAN address via `phoneHost()`, builds `https://<lan>:<httpsPort>/controller?room=CODE` when TLS is ready else `http://...:4174/controller?room=CODE`, opens the game WebSocket (`/ws?role=game&room=CODE`, ws/wss candidates), and emits state changes (`status`: `idle | connecting | waiting | connected | error`, `pads`, `server`). Generation counters make stale fetches/sockets inert.
3. **Messages:** phone → server → game: `{ type: "input", steer, throttle, brake, handbrake }` → `onInput` → `inputApi.setRemoteState`; `{ type: "command", command }` → `onCommand` → `handleRemoteCommand()` (`main.js:4032–4044`, maps `start`/`pause`/`camera`/`reset`, dismissing the controls sheet first). Game → server → phone: `remote.sendStatus({...})` at 10 Hz from `frame()` (`main.js:5758–5775`, also throttled internally to 100 ms in `sendStatus`, `src/remote.js:363–379`), `remote.sendEvent(name, payload)` for `lap`, `impact`, `go`, `finish`. Server forwards `{ type: "pads", count }` and caches `lastStatus` to replay to a late phone.
4. **Relay server:** `createControllerServer()` (`scripts/controller-server.mjs:146–535`) ranks LAN interfaces (Wi-Fi/Ethernet before VPN/Hyper-V/WSL/etc.), starts HTTP on `DEFAULT_PORT` (4174, overridable by `CONTROLLER_PORT`) and best-effort HTTPS on `port + 1` (4175) using a cached self-signed cert in `.tarmac-cache/controller-tls.json` regenerated when addresses change, shares one `WebSocketServer` across both listeners, runs a 30 s ping/pong heartbeat, and serves `public/controller.html` (or `dist/controller.html`) at `/controller`.
5. **Phone page:** `public/controller.html` is standalone; it reads its own `localStorage` keys (`tarmac.phone.layout`, `tarmac.phone.gyroSens`), connects directly to the relay WS as `role=pad`, and sends input frames (drag pad or gyro-derived roll; gyro push happens per sensor event, with a 30 Hz keepalive), commands and haptics handling.
6. **Controller actions:** Local device actions (keyboard/gamepad/wheel/phone) and DOM buttons all converge on orchestrator functions: `startOrResume()` (`main.js:3960`), `togglePause()` (`main.js:3994`), `cycleCamera()` (`main.js:4026`), `handleRemoteCommand()` (`main.js:4032`), `quitToMenu()` (`main.js:2831`), `startEngine()` (`main.js:3733`). `modalOpen()` (`main.js:3927`) guards most game actions while any modal/results/replay/photo is active.

### Persistence Map (all `localStorage`)

| Key | Written by | Purpose |
|-----|------------|---------|
| `tarmac.car` | `src/main.js:3073` | Selected car id |
| `tarmac.custom.<carId>` | `src/customization.js:83,118,126` | Per-car colours, finish, tint, rims, calipers, wheel scale, stance, tune, preset |
| `tarmac.layout` | `src/main.js:3047` | Selected circuit id |
| `tarmac.mode` | `src/main.js:4165,5413` | Garage mode `hotlap` / `race` |
| `tarmac.difficulty` | `src/main.js:1450` | `easy` / `moderate` / `hard` |
| `tarmac.weather`, `tarmac.tyre` | `src/main.js:1399,1413` | Selected weather / compound |
| `tarmac.volume`, `tarmac.muted` | `src/main.js:4739,4746` | Audio volume (0–100) and mute |
| `tarmac.livery` | `src/main.js:3112` | Last chosen livery preset id (written by `selectLivery()` alongside `tarmac.custom.<carId>`) |
| `tarmac.bestLap.<layoutId>` | `src/main.js:846,856` | Best lap per circuit |
| `tarmac.medals.<layoutId>` | `src/main.js:876,888` | Best medal per circuit |
| `tarmac.ghost.<scope>.<carId>` | `src/lap-data.js:25` (`ghostStorageKey`) | Encoded best-lap ghost trace (`scope` = `hotlap` or `challenge`) |
| `tarmac.challenge.<id>` | `src/challenge.js:120` | Challenge best time record |
| `tarmac.driver`, `tarmac.helmet`, `tarmac.career` | `src/career.js:27–29` (via `src/main.js:517–524`) | Driver profile, helmet, career save |
| `tarmac.controls`, `tarmac.controls.rest` | `src/input.js:13–14` | Wheel/gamepad mapping and pedal rest points |
| `tarmac.phone.room`, `tarmac.phone.url` | `src/remote.js:3–4` | Saved phone pairing |
| `tarmac.phone.layout`, `tarmac.phone.gyroSens` | `public/controller.html` | Phone layout preference and gyro sensitivity |

All reads/writes are wrapped in `try/catch` because storage may be unavailable; decoders (`decodeCareer`, `decodeDriver`, `decodeHelmet`, `decodeGhost`, `normaliseCareer`, `normaliseDriver`, `normaliseHelmet`, `loadCustom`) sanitise or repair malformed values.

### Rendering, Weather & World Pacing

- World animation (`track.animate(renderDt, sceneryClock)`) and weather FX (`weatherFx.update(renderDt, focus)`) advance only on rendered ticks, using the accumulated `renderDt`; HUD/minimap DOM work runs only during a live unpaused session.
- Camera modes: `cameraMode` cycles `chase → cockpit → bumper` (`cycleCamera`, `main.js:4026`); `updateCamera()` (`main.js:3571`) blends chase near/far anchors from `carModel.chase` (fallback `SAFE_CAMERAS`), or uses `carModel.cockpit` / `carModel.bumper` anchors extracted from GLB `extras.cameras`.
- Menu/turntable: while not running, `updateCarVisual()` rotates `carModel.group` around `menuAngle` and `placeMenuStage()` positions the ring at the start line; `placeMenuCamera()` sets the establishing shot.
- Replay and photo: `openReplay()` (`main.js:2626`) switches the frame loop to `updateReplay(dt)` driven by the `createReplayBuffer` samples; `openPhoto()` (`main.js:2739`) switches to `updatePhotoCamera(dt)` and captures the WebGL canvas synchronously in the same task (`capturePhoto()` around `main.js:2779`) because the renderer does not keep `preserveDrawingBuffer`.
- Share card: `drawResultCard(canvas, data)` (`src/share-card.js:25`) draws a 1200×630 PNG on `#share-canvas`; `shareCanvas()` (`src/share-card.js:178`) uses Web Share when available or triggers a download.

## Key Abstractions

**Track handle (`createTrack(layoutId)`, `src/track.js:1364–2973`):**
- Purpose: One object combining layout data, Three.js world (`group`), spatial queries and world animation.
- Examples: `src/track.js`, consumed in `src/main.js:527–529`, `simulate()` (`main.js:3432–3450`), `rivals.js`.
- Shape: `{ group, layout, id, name, label, spec, abbr, surface, pitSide, fogFar, points, tangents, cum, length, segments, halfWidth, kerbWidth, barrierOffset, wetness (getter), animate(dt, elapsed), wallLimit(index, side), nearest(x, z), terrainHeight(x, z), heightAt(index, t), setStartLights(n), setWetness(w, cloudTint, cloudOpacity), startHeading, start }`.
- Pattern: factory closure over a shared `group`; topology built once by `loopLayout()` (`src/track.js:21`) and rescaled so `cum[N] === layout.length` exactly; `nearest()` is a global nearest-segment scan over 560–760 segments.

**Car model handle (`createCarModel(carId, { castShadows })`, `src/car-model.js:1382–1566`):**
- Purpose: Uniform facade over 12 unrelated GLB bodies + procedural fallback; owns appearance setters, camera anchors and the cockpit helmet.
- Examples: `src/car-model.js`; instantiated in `src/main.js:582` and for each rival in `src/rivals.js` (via `createCarModel(..., { castShadows: false })`), preloaded by `preloadRivalModels()` (`src/rivals.js:114`) / `preloadCarModel()` (`src/car-model.js:1182`).
- State: `status` (`"loading" | "ready" | "fallback" | "disposed"`), `ready` Promise resolving `"ready"` or `"fallback"`, `info`, `appearance`, `cockpit`, `bumper`, `chase { near, far }`, `group`.
- Methods: `setColors`, `setRimColor`, `setCaliperColor`, `setWindowTint`, `setFinish`, `setWheelScale`, `setStance`, `setSteer`, `spin`, `setDriverHelmet`, `setDriverHidden`, `dispose`.
- Pattern: facade + cache — module-level `loader`, `ktx2Loader`, prepared-model cache keyed by car id; procedural `createCarMesh()` (`src/car-mesh.js:40`) is added immediately and hidden/replaced when the GLB resolves.

**Car physics state (`createCarState`, `stepCar`, `src/car-physics.js`):**
- Purpose: Pure 2D arcade vehicle state at 120 Hz.
- Shape: `{ x, z, heading, vx, vz, vF, vR, speed, steer, wheelSpin }`; `stepCar(state, input, dt, surface, handling)` mutates and returns the state using `CAR` and `SURFACES` constants and the caller's `handling` multipliers (`power`, `grip`, `brakes`, `steering`). `steerAnalog` input sets steering directly; binary keyboard input uses the `CAR.steerRate` ramp.
- Used by: `simulate()` (`main.js:3435`) and `scripts/smoke.mjs` + `scripts/features-check.mjs` in Node.

**Rival field handle (`createRivalField({ scene, track, pace, laps, playerCarId, difficulty, weather, player })`, `src/rivals.js:126–484`):**
- Purpose: Owns the 11 rival `THREE.Group`s, kinematic pace/lane updates, contact/damage state and race classification.
- Shape: `{ group, rivals, place(), reset(), update(dt, raceClock), entries(), positionOf(playerDistance, playerFinishTime, playerRetired), results(...), setVisible(visible), dispose(), trackId, playerCarId, difficulty, weather, player, visible (getter) }`.
- Pattern: one group added to `scene` by `main.js`; models built from `createCarModel` with official assets, excluding the player's car; `update()` steps each rival along the reference pace profile (`paceFor(track)` from `src/track-math.js:136`) scaled by difficulty and weather `rivalPace`.

**Merged input handle (`createInput(handlers)`, `src/input.js:330–493`):**
- Purpose: Single source of truth for driving inputs and action buttons.
- API: `poll()`, `diagnostics()`, `getSettings()`, `updateSettings(patch)`, `resetSettings()`, `recalibrate()`, `setRemoteState(state)`, `clearRemoteState()`.
- Poll result: `{ steer, throttle, brake, handbrake, steerAnalog }` plus keyboard/pad/remote diagnostics inside `diagnostics()`.
- Pattern: module-level persisted settings + per-call sampling; handlers are callbacks passed from `main.js:4046`.

**Phone remote handle (`createRemoteControls({ onInput, onCommand, onChange })`, `src/remote.js:71–407`):**
- Purpose: Pairing/discovery/socket state machine for the phone controller.
- API: `connect()`, `disconnect()`, `regenerate()`, `newRoom` (alias), `sendStatus(payload)`, `sendEvent(name, payload)`, getters `connected`, `state` (`{ status, room, url, error, pads, server }`).
- Pattern: generation counter guards async races; socket is dropped/zeroed before close.

**Condition factors (`conditionFactors(weatherId, tyreId, wear)`, `src/weather.js:293`):**
- Purpose: Single pure function supplying multipliers (`power`, `grip`, `brakes`, `steering`, `gripRatio`, `wearPerLap`, …) applied in `applyHandling()`.
- Used by: `src/main.js:1297,1380`, `src/rivals.js` (weather pace), `scripts/features-check.mjs`.

**Seeded identity/radio/calendar helpers (`src/challenge.js`, `src/characters.js`, `src/career.js`):**
- `hashString(text)` + `mulberry32(seed)` (`src/challenge.js:48,57`) are the single deterministic RNG pattern; `challengeFor()`, `dailyChallenge()`, `weeklyChallenge()`, `challengeFromSearch()`, `engineerLine()` (`src/characters.js:768`), `rivalLine()` (`src/characters.js:843`), `careerRounds()` (`src/career.js:70`) and `formOrder()` (`src/career.js:341`) are pure functions of their inputs.

**Challenge object & deep links (`src/challenge.js`):**
- `challengeFromSearch(search, pools, now)` parses `?daily[=YYYY-MM-DD]` / `?weekly[=YYYY-Www]`; `shareUrlFor(location, challenge)` rebuilds the link; seeded event fields include layout, car, tune, weather, tyre, laps and dates.

## Entry Points

**Browser app (`index.html`):**
- Location: `index.html` → `<script type="module" src="/src/main.js"></script>` (line 780)
- Triggers: Vite dev server (`npm run dev`, port 5173), preview (`npm run preview`, port 4173), or static deployment (`dist/` on GitHub Pages under `/TRAMAC/`).
- Responsibilities: Provides the complete static DOM that `src/main.js` binds to; nothing renders via a framework.

**Module entry & loop (`src/main.js`):**
- Location: `src/main.js:1–5859`; module top-level init `main.js:1–4985`; init calls `4987–5012`; dev hook `5014–5525`; loop `frame()` `5605–5857`; start `requestAnimationFrame(frame)` `5859`.
- Triggers: Module import by `index.html`; frames from `requestAnimationFrame`; input events from DOM/keyboard/gamepad/phone; deep link `?daily=`/`?weekly=` handled at `5009–5012`.
- Responsibilities: Boot the renderer/scene and all subsystems, own state and lifecycle, run simulation and render loops.

**Phone relay server (`scripts/controller-server.mjs`):**
- Location: `export function createControllerServer(...)` at line 146; direct-run block at line 517; `DEFAULT_PORT = 4174` (line 11).
- Triggers: `phoneControllerPlugin()` in `vite.config.js:7–40` calls `createControllerServer({ root: process.cwd(), logger: console }).listen()` in `configureServer` and `configurePreviewServer`; standalone via `npm run controller` (`node scripts/controller-server.mjs`); tests call `createControllerServer({ port: 4399, ... })` (`scripts/controls-check.mjs`).
- Responsibilities: HTTP/HTTPS servers, `/api/info`, `/health`, `/controller`, static `dist/` under `/`, WebSocket rooms and message relay.

**Phone controller page (`public/controller.html`):**
- Location: `public/controller.html`, served by the controller server at `/controller` (and copied to `dist/controller.html` by Vite).
- Triggers: QR code / pairing link opened on the phone; `?room=CODE` prefill.
- Responsibilities: Standalone touch/gyro controller, room join gate, telemetry and command bar.

**Dev-only test hook (`window.__tarmac`):**
- Location: `src/main.js:5014–5525`, gated by `import.meta.env.DEV`.
- Triggers: Headless scripts (`scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`) call `snapshot()`, `skipCountdown()`, `armLap()`, `parkAt()`, `selectCar()`, `selectLivery()`, `selectLayout()`, `selectTab()`, `setMode()`, `setDifficulty()`, `startChallenge()`, `openChallenges()`, `startCareerRound()`, `openCareer()`, `closeCareer()`, `acceptContract()`, `finishCareer()`, `finishSession()`, `setWeather()`, `setTyre()`, `setTyreWear()`, `setDamage()`, `armRivalClash()`, `setDriver()`, `setHelmet()`, `startEngine()`, `quitToMenu()`, `finishRace()`, `openReplay()`, `seekReplay()`, `openPhoto()`, `closePhoto()`, `daily()`, `weekly()`.
- Responsibilities: Deterministic test control/observation; absent in production (`scripts/prod-check.mjs` asserts this).

**Verification scripts:**
- `scripts/smoke.mjs` — pure Node physics assertions, no browser.
- `scripts/capture.mjs` — headless Edge Playwright flow and screenshots against the dev server.
- `scripts/features-check.mjs` — pure Node module checks + static markup/CSS checks + full headless Edge feature sweep.
- `scripts/controls-check.mjs` — isolated relay (`:4399`) + dev server phone pairing, controller page landscape/portrait/gyro checks.
- `scripts/prod-check.mjs` — builds with `--base=/TRAMAC/` (or `--dist`), serves under `/TRAMAC/`, verifies production bundle without `__tarmac`.
- `scripts/diag.mjs` — loads dev page, waits 5 s, reports console/page errors and checks hook/overlay presence.

## Architectural Constraints

- **Threading:** Everything in the browser is single-threaded on the main thread (no Web Workers, no SharedArrayBuffer, no offscreen canvas). Physics runs in the rAF callback through a fixed-step accumulator (`FIXED_STEP = 1 / 120`, max 10 steps per frame, `main.js:5634–5642`); the Node relay server runs in its own process/event loop.
- **Global state:** `src/main.js` carries all mutable session state as module-level `let` bindings — e.g. `running`, `paused`, `countdown`, `goTimer`, `raceClock`, `lapStart`, `lap`, `bestLap`, `progress`, `lastIndex`, `tyreWear`, `handling`, `playerDamage`, `playerRetired`, `gameMode`, `garageMode`, `raceTotalLaps`, `raceFinished`, `activeChallenge`, `challengeReturn`, `careerReturn`, `rivalField`, `replayActive`, `photoActive`, `ghostData`, `ghostSamples` (`main.js:526–685`) — plus the `renderer`, `scene`, `camera`, `track`, `carModel`, `audio`, `weatherFx`, `impactFx`, `ghostCar`, `replay`, `inputApi`, `remote` handles. `src/input.js` holds module-level `settings`, `restAxes`, `remoteState`, `previousButtons` (`src/input.js:95–101`); `src/car-model.js` holds module-level `loader`/`ktx2Loader` and the prepared-model cache (`src/car-model.js:8–24`); `src/challenge.js`/`characters.js` hold no mutable state; `src/track.js` `shapeCache`-style caches live in `main.js` (`shapeCache`, `targetCache`, `main.js:689–690`).
- **Module dependency direction:** pure modules → feature/adapters → `src/main.js`. No circular imports observed. Notable coupling exceptions: `src/customization.js` imports `src/car-model.js` (pulls `three`), and `src/rivals.js` imports both `three` and `car-model.js`.
- **No backend:** static hosting only. The phone controller server is optional and local-network scoped; the hosted build cannot depend on it.
- **Persistence:** `localStorage` only. Every game-side key uses the `tarmac.<domain>` prefix; phone-specific keys live in `public/controller.html`. Numeric reads must use `readNumber` rather than `Number(raw)` because `Number(null) === 0` (handled in `main.js:484–496`).
- **Renderer/canvas capture:** `new THREE.WebGLRenderer({ antialias: (devicePixelRatio || 1) <= 1.5, powerPreference: "high-performance" })` does not set `preserveDrawingBuffer`; photo capture must run in the same task after rendering (`openPhoto`/`capturePhoto`, `main.js:2739–2829`).
- **Asset base path:** All public asset URLs go through `assetUrl()` in `src/car-model.js:15` (`${import.meta.env.BASE_URL}...`) so `/TRAMAC/` Pages builds resolve `models/<id>/<id>.glb` and `basis/basis_transcoder.js|.wasm`.
- **Dev/prod split:** `window.__tarmac` is gated on `import.meta.env.DEV` (`main.js:5014`) and stripped from production; tests depend on its shape and `prod-check.mjs` asserts its absence in production.
- **Determinism contract:** pure modules must stay free of DOM/WebGL/`localStorage` and use `mulberry32` seeded by `hashString` so daily/weekly challenges, radio lines and career form are reproducible across devices (verified in `scripts/features-check.mjs`).
- **Render-pacing contract:** `track.animate()` and `weatherFx.update()` are called only inside `if (shouldRender)`; simulation, input, replay recording and ghost sampling run every tick. Input changes force an early render (`inputNeedsFrame`, `main.js:5558`).
- **Game mode gating:** fixed conditions and locked pickers apply when `gameMode === "challenge" || "career"` (`main.js:1356,1422,1428`); race-only systems (rivals, damage, retirement, grid start, position HUD) are gated by `isRaceLike()` (`main.js:778`).
- **Browser requirements:** WebGL2/WebGL, Web Audio (requires a user gesture; `audio.start()` is called from `startEngine()`), Canvas 2D, ES modules, `localStorage` (optional/degraded gracefully), Gamepad API (optional), secure context for phone gyro (`DeviceOrientationEvent` only over HTTPS).

## Anti-Patterns

### Rendering dependency leaked into the setup/data module

**What happens:** `src/customization.js:1` imports `CARS`, `LIVERIES`, `DEFAULT_LIVERY`, `DEFAULT_CAR` from `src/car-model.js`, and `src/car-model.js:1–18` imports `three`, `GLTFLoader`, `KTX2Loader` and `MeshoptDecoder` at module scope. Importing `src/customization.js` in Node (or any non-WebGL context) pulls in the Three.js browser loader stack.
**Why it's wrong:** The pure garage setup maths (`effectiveStats`, `loadCustom`, `applyPreset`, etc.) cannot be unit-tested the way `weather.js`/`lap-data.js` are; `scripts/features-check.mjs` imports pure modules but not `customization.js`. It blurs the otherwise clean pure-vs-adapter boundary.
**Do this instead:** Keep car/livery metadata (`CARS`, `LIVERIES`, `CAR_ORDER`, `DEFAULT_CAR`) in a pure data module (or accept base stats/metadata as parameters) and let `src/car-model.js` import from it, mirroring how `src/weather.js` stays independent of `src/weather-fx.js`.

### Three.js ownership mixed into race simulation

**What happens:** `src/rivals.js:1–7` imports `three` and `createCarModel`/`preloadCarModel` and `createRivalField()` returns both a `THREE.Group` with 11 official car models (plus `setVisible`, `dispose`, model cache handling) and the kinematic race simulation/collision/standings state (`update`, `entries`, `positionOf`, `results`).
**Why it's wrong:** The pace/contact/standings logic cannot be exercised in Node without WebGL-side imports, and model load/dispose concerns are entangled with simulation correctness; `rivals.js` also depends on async model readiness.
**Do this instead:** Follow the `src/replay.js` / `src/lap-data.js` split: extract rival race state (grid, pace, contacts, damage, classification) into a pure module and let `src/rivals.js` (or `main.js`) own only mesh creation/update wrappers that consume it.

### Import-time side effects and wiring

**What happens:** `src/main.js` performs DOM lookups, creates the `WebGLRenderer` and Three.js scene, reads `localStorage`, constructs `createTrack`/`createCarModel`, binds all listeners and starts side effects at module evaluation (lines 133–585, 4046–5012, 5859). `src/input.js:95–97` reads `localStorage` into module-level state at import time; `src/car-model.js:8–18` constructs loaders at module load; `src/remote.js:385` binds a global `pagehide` listener as a construction side effect inside `createRemoteControls()`.
**Why it's wrong:** Importing any of these modules in tests or tooling boots browser-only side effects; adding features requires editing module-scope ordering, making initialization order (state vars declared before functions that close over them, init calls at the bottom) fragile. New features that follow this pattern increase the monolith's coupling.
**Do this instead:** Put new subsystems behind a `createX(deps)` factory with explicit dependencies (as `createInput`, `createRemoteControls`, `createEngineAudio` already do) and keep new top-level boot logic inside an explicit `init()` if you touch the entry point. Do not add more read/write `localStorage` at module scope outside existing helpers.

### Monolithic orchestrator

**What happens:** `src/main.js` is 5,859 lines and owns ~170 DOM element lookups, all session state, all mode switching, results rendering, replay/photo, share, minimap, controls wiring and the dev test hook. Functions communicate through shared module-level free variables (`paused`, `running`, `raceFinished`, `currentSurface`, `carState`, etc.) rather than parameters.
**Why it's wrong:** Any change to one domain (weather, career, phone, UI) touches the same file and must understand unrelated state; merge conflicts and accidental cross-effects (e.g., modal/keys/phone commands) are likely. `modalOpen()` (`main.js:3927`) and ad-hoc guards in `startOrResume()`, `togglePause()`, `handleResultsAgain()` duplicate precedence rules.
**Do this instead:** For new features, add a dedicated module with a small API (e.g. `createX(...)` returning `{ update, state, dispose }` or pure functions plus a small UI binder) and only add thin wiring to `src/main.js`. Prefer explicit state transitions over adding another boolean flag.

### Duplicated helpers and logic

**What happens:** `hexToCss` exists in both `src/customization.js:54` and `src/characters.js:9`; `clamp` is redefined in `src/input.js:38`, `src/remote.js:7`, `src/customization.js:40`, `src/car-physics.js:29`, `src/track-math.js`, `src/main.js`; storage read/store wrappers are repeated (`src/main.js:467–504`, `src/input.js:40–55`, `src/remote.js:21–36`, `src/customization.js:79–130`); track geometry rescaling logic exists both in `src/track.js` (`loopLayout`) and `trackShape()` in `src/main.js:692–751`.
**Why it's wrong:** Fixes (e.g., colour formatting, storage quota handling, length-scaling invariants) must be applied in multiple places and can drift; `trackShape()` must stay bit-for-bit consistent with `createTrack()` or medal targets/HUD mismatch.
**Do this instead:** Put new shared helpers in a small pure utility module (or reuse the existing pure export) instead of copying; keep the track-shape computation in a single shared function used by both `createTrack()` and `trackShape()`.

## Error Handling

**Strategy:** Graceful degradation with silent fallbacks; no global error boundary, no telemetry/Sentry, no user-facing error dialogs except actionable phone-link messages. Pure decoders clamp or reject malformed persisted data rather than throwing.

**Patterns:**
- **Storage guards:** `readStored`/`store`/`readNumber`/`readRaw` in `src/main.js:467–504`, `readStored`/`storeValue` in `src/remote.js:21–36`, `readJson`/`storeJson` in `src/input.js:40–55`, `loadCustom`/`saveCustom`/`clearCustom` in `src/customization.js:79–130` all wrap `localStorage` in `try/catch` and fall back to defaults; missing numeric keys use `readNumber` to avoid `Number(null) === 0`.
- **Model loading fallback:** `createCarModel()` (`src/car-model.js:1382`) immediately adds a procedural fallback (`createCarMesh()`), catches GLB failures, logs `console.warn("[tarmac] ... body unavailable, using procedural car", error)` (`src/car-model.js:1478`), sets `status = "fallback"` and resolves `ready("fallback")`.
- **Pure data validation:** `decodeGhost()` (`src/lap-data.js:38`) rejects malformed payloads; `decodeCareer`/`decodeDriver`/`decodeHelmet`/`normaliseCareer`/`normaliseDriver`/`normaliseHelmet` repair/clamp; `sanitizeSettings()` (`src/input.js:74`) clamps deadzone and axis/button indices; `loadCustom` clamps colours/tune ranges.
- **Physics/collision guards:** `resolveWallCollision()` (`main.js:3242`) two-pass push-back; progress delta clamp (`main.js:3471–3480`); wear quantization; `stepCar` clamps reverse and speed; `isFinite` guards in pure modules.
- **Phone link errors:** `src/remote.js` catches fetch/WebSocket failures and surfaces an actionable message via `state.error` (`connectError`, `src/remote.js:134–145`); generation counters discard stale async results; `controller-server.mjs` catches TLS generation/listen failures and falls back to HTTP (Vite plugin warns and keeps the existing server if `EADDRINUSE`, `vite.config.js:18–25`).
- **Async race safety:** `disposed` checks in `createCarModel` before resolving/attaching (`car-model.js` catch/load path); generation checks in `remote.connect()`; replay/photo exit functions guard state.
- **Verification as safety net:** No runtime error-reporting pipeline; regressions are caught by `scripts/smoke.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`, `scripts/capture.mjs`, `scripts/diag.mjs` (collects console/page errors) and `scripts/prod-check.mjs` (asserts zero console/page/network/off-base errors), plus CI (`smoke` + `build`) and deploy (`check:prod` on `dist`).
- **Not handled:** WebGL context creation/loss (no `webglcontextlost` handler found, renderer construction at `main.js:373` is unguarded), audio context creation failures, and out-of-memory for large scene builds are not explicitly recovered.

## Cross-Cutting Concerns

**Logging:** No logging framework on the client. `src/car-model.js:1478` uses `console.warn` for the GLB fallback; the controller server uses an injected `logger` (`createControllerServer({ logger })`, `scripts/controller-server.mjs:151`) with `[controller] ...` prefixes; verification scripts print `check()` results and capture `console`/`pageerror` events.

**Validation:** Input sanitisation at the boundary of every persisted or external value: `sanitizeSettings()` (`src/input.js:74`), `readStored`/`readNumber` (`src/main.js:467–496`), decoders/normalisers in `src/career.js`, `src/characters.js`, `src/lap-data.js`, `src/challenge.js`, `loadCustom()` (`src/customization.js:79`), and controller-page room code validation (`ROOM_PATTERN = /^[A-Z0-9]{4}$/`, `src/remote.js:5`; relay `ROOM_RE`, `scripts/controller-server.mjs`).

**Authentication & Authorization:** None. No accounts, no backend, no tokens. Phone pairing is a 4-character room code over the local network relay with no server-side auth and `access-control-allow-origin: *` on `/api/info` (`scripts/controller-server.mjs:207`); the relay binds `0.0.0.0` by default (`controller-server.mjs:149`) and TLS uses a self-signed certificate cached in `.tarmac-cache/controller-tls.json`.

**API base & subpath:** All asset fetches resolve through `import.meta.env.BASE_URL` via `assetUrl()` (`src/car-model.js:15`); share links use `window.location` (`shareUrlFor`, `src/challenge.js:209`) and `copyResultLink()` (`src/main.js:4121`).

**Accessibility & Input:** Semantic buttons with `aria-label`/`aria-pressed` attributes in static HTML; keyboard controls and gamepad/wheel remapping; phone controller page has layout toggle and ARIA labels; all UI copy is English only (no i18n layer).

**Time/RNG:** Challenge keys derive from `new Date()` (`dailyKey`, `weeklyKey`, `src/challenge.js:69,73`) and are pure functions of the key once derived; in-game variation uses `Math.random()` for scenery placement (`src/track.js`), impact particles, randomize studio and clap timing, while deterministic systems use `mulberry32`.

**CSS architecture:** One global stylesheet `src/style.css` (4,900 lines) with section banner comments and `@media` breakpoints; state is expressed through body/overlay classes (`racing`, `photo`, `replay`, `hidden`) and element `hidden` attributes, `data-*` attributes (`data-weather`, `data-tyre`, `data-tone`, `data-medal`) and CSS custom properties (`--tyre`, etc.).

---

*Architecture analysis: 2026-12-24*
