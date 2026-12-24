# Architecture Research

**Domain:** Browser racing game — integrating LibreCorsa-parity features into TARMAC
**Researched:** 2026-12-24
**Confidence:** HIGH for repo seam facts (verified in `C:/Users/utsab/tarmac`); MEDIUM for optional-backend and performance-budget choices

## Scope & Constraints

This is a subsequent-milestone integration study: how the missing features in `.planning/research/LIBRECORSA-GAPS.md` fit the existing TARMAC architecture. It does not re-research gameplay rules and does not inspect LibreCorsa source (clean-room: feature descriptions only). Hard constraints: flat vanilla ES modules, Vite 8, Three.js r187, static `/TRAMAC/` GitHub Pages build, localStorage/no required backend, MIT code, preserved 12 cars / 24 circuits / gyro contract / `window.__tarmac` dev hooks / npm scripts.

The existing shape remains valid: a single-page hub-and-spoke app with factory closures (`createX(deps)`) for stateful adapters and pure, Node-testable domain modules. The problem to solve is not "add a framework" — it is **stop `src/main.js` from absorbing every new feature while adding deterministic tick data, versioned persistence and optional network boundaries**.

## Standard Architecture

### Target System Overview (proposed)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Browser shell: index.html · src/style.css · optional PWA manifest/SW         │
├──────────────────────────────────────────────────────────────────────────────┤
│ Composition root: src/main.js (thin) + src/game-loop.js (extracted late)     │
│ boots adapters · owns session flags · wires explicit callbacks · dev hook    │
├───────────────────────┬─────────────────────────┬────────────────────────────┤
│ Simulation services   │ Presentation / UI       │ Platform adapters          │
│ vehicle/tyre/assists  │ hud-view · camera-rig   │ persistence · settings     │
│ weather-state         │ weather-scene · audio   │ input transports · haptics │
│ race-field/race-ctl   │ i18n · hud-layout       │ telemetry-out · file I/O   │
│ telemetry/replay/log  │ garage/career UI        │ online-client · room xport │
├───────────────────────┴─────────────────────────┴────────────────────────────┤
│ Pure domain modules (no three/DOM/localStorage; imported by browser + Node)  │
│ vehicle-model · tyre-model · physics-assists · surface-model · weather-state │
│ race-field · race-control · telemetry-recorder · telemetry-analysis          │
│ replay · lap-data · track-math · challenge · characters · career · codecs    │
├──────────────────────────────────────────────────────────────────────────────┤
│ Optional network edges: local phone relay (:4174/:4175) · optional remote    │
│ signaling/online backend · static JSON catalogues in public/                 │
└──────────────────────────────────────────────────────────────────────────────┘
```

Rules that keep this from becoming another monolith:

- **Pure domain first.** New rules live in modules with no `three`, DOM or storage imports, so `node` suites can exercise them. Three.js/Web Audio/DOM ownership stays in adapters created by `createX(deps)` and attached from the composition root.
- **No new module-scope state in `main.js`.** A phase adds a factory handle and a small wiring block; if `main.js` must grow, extract the touched seam first (e.g. weather scene, HUD DOM refs, camera rig) so net growth stays near zero.
- **Explicit callbacks, not a global event bus for ticks.** Per-tick data crosses function arguments/returns; a small per-session event list is recorded only for discrete markers (lap, sector, flag, contact, pit, weather change).
- **Observed facts stay versioned.** Anything crossing a boundary (localStorage, files, replay, network messages, dev snapshot) carries a schema version and a validates-or-defaults decoder.

### Existing Seams (verified)

| Seam | Verified code | Contract to preserve | Architectural use |
|------|---------------|----------------------|-------------------|
| Fixed-step loop | `FIXED_STEP = 1 / 120` (`src/main.js:127`); accumulator, max 10 steps then reset (`src/main.js:5628-5655`); `simulate(input)` (`src/main.js:3413-3530`) calls `stepCar(carState, driveInput, FIXED_STEP, surface, handling)` at `3435`; `surfaceAt()` `3235`; `resolveWallCollision()` `3242`; `rivalField.update(FIXED_STEP, raceClock)` `3438` | Outer 120 Hz step, step cap, render pacing (`5541-5595`), input-change redraw (`5723-5734`) | Keep outer loop unchanged; hook new pure steps inside `simulate()`; use inner substeps for "high-rate" physics instead of changing the accumulator |
| Physics model | `src/car-physics.js`: `CAR`, `SURFACES`, `createCarState()`, `stepCar(state, input, dt, surface, tuning)`; pure Node tests in `scripts/smoke.mjs` | Function names/shape and default handling feel expected by tests | `car-physics.js` becomes the compatibility facade/arcade profile over the new kernel; assists/tyres/surfaces slot around it |
| Weather & tyres | `src/weather.js`: `WEATHERS`, `TYRES`, `tyreGripAtWetness()` `245`, `conditionFactors()` `293`, `tyreStatus()`, `weatherWearFactor()`; `src/main.js`: `applyWeatherScene()` `1271`, `applyHandling()` `1378`, `applyWeather()` `1396`, `applyTyre()` `1410`, `quantizedWear()` via `wipe` logic | Static tables and modifiers used by rivals and feature checks; `tarmac.weather` / `tarmac.tyre` | Keep static data + `conditionFactors` as a compatibility wrapper; add dynamic state in `weather-state.js`; move palette application into `weather-scene.js` |
| Setup/tune & storage | `src/customization.js`: `loadCustom()` `79`, `saveCustom()` `116`, `effectiveStats()` `137`, `tarmac.custom.<carId>`; `src/main.js`: `readStored`/`store`/`readNumber`/`readRaw` `467-504` (catch-and-swallow); dead `tarmac.livery` write `3112` | Existing keys, decoders, garage tests | Route new writes through `persistence.js`/`settings.js`; preserve raw legacy keys; extend `custom` with optional setup fields only |
| Input & phone | `src/input.js`: `DRIVE_KEYS` `1-11`, `createInput()` `330`, `onKeyDown` `333-366` (global window listener; no editable-target guard), `mergeStates()` `309`, `poll()` `402`, `setRemoteState()` `468`, `tarmac.controls`/`controls.rest` `13-14`; `src/remote.js`: `createRemoteControls()` `71`, `sendStatus()` `363`, `sendEvent()` `381`, `tarmac.phone.room/url` `3-4`; `handleRemoteCommand()` `main.js:4032` | `mergeStates` analog semantics, remote 700 ms freshness, gyro constants/lead in `public/controller.html` + `scripts/controls-check.mjs`, relay protocol | Add focus guard + action dispatcher before remapping; keybindings layer sits above raw keyboard/action reads; never alter remote/gyro path or `freshRemote()` timing |
| Replay & ghosts | `src/replay.js`: `REPLAY_RATE = 10`, `REPLAY_LIMIT = 240`, `createReplayBuffer()` `19`; `src/lap-data.js`: `GHOST_VERSION = 1`, `GHOST_RATE = 20`, `GHOST_MAX_SAMPLES = 6000`, `encodeGhost()` `28`, `decodeGhost()` `38`, `ghostStorageKey()` `24`, `poseAtTime()` `93`, `deltaAtDistance()` `127`; sampling in `frame()` `5645-5654` | Existing ghost v1 decode/encode, 20 Hz delta, 4-min replay hook `openReplay()` `2626` | Add tick-aligned sampler and event markers; reuse ghost encoder for export; expand replay buffer options without breaking handle API |
| HUD / DOM | `index.html` static DOM; `src/style.css`; DOM refs via `$()` `main.js:133`; `updateHud()` `3661` at 30 Hz (`5741-5744`), minimap 20 Hz, phone telemetry 10 Hz, audio 30 Hz (`5810`); `modalOpen()` `3927` | Static IDs/data-attributes used by headless suites; `body.racing`/`hidden` state hooks | Extract `hud-view.js`, `hud-layout.js`, `camera-rig.js`; keep IDs and data attributes stable; new widgets are registry-driven |
| Track model | `createTrack()` `src/track.js:1364`; returned handle `2892-2972` (`group`, `layout`, `points`, `tangents`, `cum`, `length`, `segments`, `halfWidth`, `barrierOffset`, `nearest`, `wallLimit`, `terrainHeight`, `heightAt`, `setWetness`, `wetness`, `animate`, `setStartLights`); `src/track-math.js` `indexAtDistance`/`pointAt`/`paceFor` | Handle shape and 24 layouts; `track.wetness`, `nearest` semantics | Add surface/zones metadata to layouts; keep queries pure in helpers; do not add per-tick object allocation |
| Audio | `createEngineAudio()` `src/audio.js:15`; handle `443-460` (`start`, `update`, `setVoice`, `setVolume`, `toggleMute`, `shift`, `collide`, `clash`, `clap`, `cheer`, `radio`, `ready`); 30 Hz `audio.update()` `main.js:5810-5824` | No audio files; synthesized default; 30 Hz updates | Extend handle with new layered methods (turbo, transmission, backfire, limiter); keep async loading optional and fall back silently |
| Session & dev hook | `startEngine()` `3733`, `finishSession()` `2480`, `quitToMenu()` `2831`, `window.__tarmac` dev-gated `5014-5525`, `prod-check.mjs` asserts absence in prod | Hook method/property names and shapes consumed by 6.5k-line `features-check.mjs` / `controls-check.mjs` | Add hook methods additively only in dev; never expose test-only paths in prod; extract lifecycle only after tests exist per seam |
| Build & CI | `vite.config.js` (`phoneControllerPlugin`, dev `5173`, preview `4173`, single entry); `package.json` scripts; `scripts/controller-server.mjs`; CI currently `smoke` + `build` | `npm run dev/build/preview/smoke/test:controls/test:features/capture/diag/controller/check:prod` | No new Vite entry/framework; pure tests stay Node-fast; CI browser gates come from QUAL-05 before large refactors |

### Target Module Map (v1 = first parity release; proposed names)

Some rows refactor existing files; new names are proposals, not existing APIs. Each module is either **pure** (Node-testable, no `three`/DOM/storage) or an **adapter** (browser/Three.js/Web Audio/platform) created by a factory and wired from `main.js`.

**Foundation & extracted platform**

| Module | Responsibility | Inputs → Outputs | Must not own | Gaps |
|--------|----------------|------------------|--------------|------|
| `src/persistence.js` (adapter, injectable backend) | Versioned envelopes, legacy key compatibility, migrations, write-health events; wraps existing `main.js:467-504` helpers | `backend` → `read(key, codec)`, `write(key, data, codec) → {ok,error}`, `remove`, `health()`/events | Game data schemas, DOM toasts | QUAL-03 |
| `src/settings.js` (pure registry, injected store) | Per-domain defaults, validators, change subscriptions; one domain per storage key | domain schemas + store → `get(domain)`, `set(domain, patch)`, `reset`, `subscribe` | UI rendering, physics interpretation | PHYS-08, HUD, CTRL, PLAT-03, i18n |
| `src/controller-protocol.js` (pure shared by browser + `scripts/controller-server.mjs`) | Single source of ports, room regex/length, message types/command allow-list | constants → shared import in `remote.js`, server, `controller.html` build step | State machines, sockets | QUAL-02 |
| `src/boot-guard.js` (adapter) | Startup error boundary, WebGL-unavailable panel, context-lost/restored pause overlay | renderer bootstrap callbacks → guarded init, `contextLost` events | Game logic, retry scheduling correctness | QUAL-04 |
| `src/game-loop.js` (extract late, adapter) | rAF pacing, accumulator, input-change redraw, frame hook feeding callbacks | `{ step(tick), render(dt), onFrame(dt) }` → loop handle | Race state; stays behavior-identical to `main.js:5527-5859` | QUAL-06 |
| `src/file-transfer.js` (adapter) | Download/upload/Web Share for JSON files with size caps; no domain parsing | `Blob/File` ↔ text; user gesture | Validation rules (codecs own those), telemetry formats | PRACT-02,05, CAR-04 |

**Simulation, data and UI modules**

| Module | Responsibility | Inputs → Outputs | Must not own | Gaps |
|--------|----------------|------------------|--------------|------|
| `src/physics-assists.js` (pure) | TC, ABS, steering assist, keyboard pedal modulation, Casual/Standard/Full presets | raw merged input + vehicle state + assist config + surface → `{ driveInput, interventions }` | Physics integration, key mapping, DOM | PHYS-02, PHYS-08 |
| `src/vehicle-model.js` (pure; `car-physics.js` facade remains) | Load transfer, suspension/steering geometry approximation, aero/ride-height, per-car profiles, fixed inner substeps | state + effective input + `dt` + `{ profile, tyres, surface, aero, weather }` → updated state + slip/load report | Tyre material model, Three.js transforms, input polling | PHYS-01,02,05,06,09; CAR-02 |
| `src/tyre-model.js` (pure) | Pacejka-style slip, load sensitivity, 3-strip thermal/pressure layers, wear, aquaplaning, 5 compounds | tyre set + `dt` + per-corner load/slip/surface/wetness → grip/slip + temperatures/pressure/wear + wear deltas | Wheel visuals, weather scene, HUD | PHYS-03,04; WX-01 |
| `src/surface-model.js` (pure) | Surface table (road, kerb, sausage kerb, run-off, pit lane, grass, gravel dry/wet, bumps), classification and grip/drag factors | track hit/zone + state → surface descriptor | Track geometry/textures; keeps `SURFACES` shape re-exported by `car-physics.js` | PHYS-07; RACE-03; TRK-03 |
| `src/weather-state.js` (pure) | Evolving weather phases, track wetness grid/drying line, rubbering, water shedding; optional time-of-day phase | weather config + tick time + car positions → wetness/rubber/state + transition events | Sky/lights/particles (adapter owns visuals) | WX-01..04 |
| `src/weather-scene.js` (adapter; extract `main.js:1271-1293`) | Apply weather/time state to sky uniforms, hemi/sun/fill, fog, exposure, `track.setWetness`, `weatherFx` | scene handles + `weather-state` snapshot → `apply(state)` | State authority, tyre factors | WX-02, WX-03 |
| `src/race-field.js` (pure; extract logic from `src/rivals.js`) | Rival/competitor state, AI skill/strategy, pit plans, qualifying times, gaps/splits, positions, results; deterministic seeded | session config + tick + player progress → updated field + standings/events | Three.js groups; `rivals.js` keeps meshes and binds poses | RACE-02..05; TRK-04; MP-03 |
| `src/race-control.js` (pure) | Session state machine: qualifying → race → cool-down/podium; standing/rolling start, flags/VSC, pit entry/exit/limiter, penalties, required stops | tick events/lap/sector/pit/contact + config → phase, flags, penalties, events | Rendering, audio, UI copy; UI subscribes to events | RACE-02..05; MP-03 |
| `src/spotter.js` (pure rules + optional speech adapter) | Turns race-control/field events into spotter calls (spoken via SpeechSynthesis if enabled) | events + gap data + locale strings → utterances | Core radio/audio engine; must be disable-able | RACE-04 |
| `src/track-zones.js` (pure; or extend `track-math.js`) | Sector boundaries, speed traps, DRS zones, pit entry/exit, surface/run-off/DRS metadata queries | layout metadata + distance/index → zone lookups | Geometry building | TRK-03; RACE-03,05; PHYS-07 |
| `src/telemetry-recorder.js` (pure) | Tick-indexed typed-array ring buffers for channels (speed, throttle, brake, steer, gear, rpm, slip, surface, tyre temps/wear, gaps) + event markers | `createRecorder({ hz, seconds, channels })`; `sample(tick, frame)`, `events.push`, `slice(t0,t1)` | Storage, DOM, analysis | PRACT-01,03,04; HW-02; RACE-05 |
| `src/telemetry-analysis.js` (pure) | Trace series, braking points, corner observations, sector deltas compared to best/ghost/reference | recorder slice(s) + ghost/reference + zones → analysis model | Canvas/DOM drawing, storage | PRACT-01 |
| `src/replay.js` (extend existing pure) | Pose/event ring for long replay, 20-min config, checkpoint/input-log support for flashback; keep `createReplayBuffer` handle | tick/pose/event + options → `record`, `poseAt`, `eventsIn`, `checkpoint/restore` | Rewind UI, storage, renderer | PRACT-03,04 |
| `src/setup-share.js` (pure) | Setup sheet schema, encode/decode to `tarmac.setup` files and compact links; versioned validation | car setup + metadata → file object/link; file/string → decoded setup or error | Download/upload plumbing, garage DOM | CAR-04; PRACT-05 |
| `src/hud-layout.js` (pure) | 15 layout presets, widget registry (id/rect/visible/options), edit ops, palette ids, validation/clamping | layout + edit operation → new layout; layout + viewport → resolved rects | DOM nodes, game values | HUD-01,04 |
| `src/hud-view.js` (adapter; extract HUD refs from `main.js`) | Owns HUD widget DOM, applies layout CSS vars/classes, binds formatted model values, dirty/throttled updates | root element + layout + i18n + palette → `applyLayout`, `update(model)` | Simulation state, formatting rules? (formatting helpers pure) | HUD-01..04 |
| `src/i18n.js` + `src/locales/*.js` (pure + DOM helper) | Locale catalogues, `t(key, params)`, plural/number/unit formats, `dir` flag, `apply(root)` via `data-i18n*` / accessors; English bundled, others lazy `import()` | locale id + messages → string/format; DOM root → text/attributes | Game rules, hard-coded strings inside new UI modules | HUD-03; PLAT-05 |
| `src/camera-rig.js` (adapter; extract from `main.js:3571-3647` etc.) | Named rigs (chase/cockpit/dash/shoulder/T-cam/free-fly), look-ahead, impact shake injection; later multi-viewport | camera + car pose + model anchors + mode → per-frame camera transform | Car physics, HUD; replay cameras can reuse rig | HUD-02; HW-03, HW-04 |
| `src/keybindings.js` (pure) | Action/control registry, default bindings, conflict resolution, `resolveKeyboard(code)` / `resolvePadAction`, serialization schema | bindings + `KeyboardEvent.code` / pad input → logical control bits + action edges | Device polling, `remote.js` gyro/touch semantics | CTRL-01 |
| `src/input.js` (refactor existing adapter) | Device transports → merged analog input + action edges; focus guard before `preventDefault`; uses `settings`/`keybindings` injected, not direct storage | DOM events, gamepads, remote state, on-device touch → `poll()` merged state + `diagnostics()` | Game actions, persistence (`tarmac.controls` compat handled by injected store), pointer-lock UI | QUAL-01; CTRL-01..04 |
| `src/haptics.js` (adapter, progressive enhancement) | Gamepad rumble, DualSense WebHID, wheel FFB capability detection/adapters; all methods no-op when unsupported | device handles + feedback events → hardware output, capability reports | Gameplay rules; rate limits | CTRL-02; HW-01 |
| `src/touch-controls.js` + `src/setup-wizard.js` (adapters) | On-device pointer/tilt controls feeding the same input aggregator; wizard UI over diagnostics → settings | pointer/tilt/DOM events → normalized analog input; diagnostics + UI → settings patch | Key mapping, physics; no second input path | CTRL-03, CTRL-04 |
| `src/telemetry-out.js` (optional adapter) | Publishes recorder frames at e.g. 30–60 Hz to optional local companion (WS/HTTP) via a `publish` port; no-op without endpoint | frame snapshots + endpoint → send result/status; mobile bridge optional | Core loop blocking; stores no data; no UDP in browser (companion does UDP) | HW-02 |
| `src/career.js` extension + `src/career-ui.js` (pure + adapter) | Multi-ladder seasons, promotions, test days, pre-race show schedule; extract career DOM builders from `main.js` | career state + round results → updated career + view model; UI → modal DOM | Race simulation, main session flags | RACE-01 |

**Optional online, modding and platform**

| Module | Responsibility | Inputs → Outputs | Must not own | Gaps |
|--------|----------------|------------------|--------------|------|
| `src/multiplayer-room.js` (pure/protocol) | Lobby slots/grid, race config handshake, tick-indexed input/snapshot exchange, prediction/reconciliation rules, chat/ready state | room config + local input/snapshots + remote messages → room state, confirmed grid, corrections | Sockets/WebRTC; any default import by core physics | MP-01, MP-03 |
| `src/room-transport.js` (adapter) | Transport implementations: BroadcastChannel (cross-tab), WebRTC DataChannel (P2P via signalling), loopback; cleanup/capability | peer address + signaling messages ↔ channels | Game rules; the host carrier itself is optional | MP-01, MP-02 |
| `src/online-client.js` (optional adapter) | Offline-first port for accounts/profile, leaderboards, scheduled races, leagues, stats; `available:false` when unconfigured; bounded local outbox | endpoint + `fetchImpl` → submit/fetch methods, capability flags, explicit errors | Core saves (localStorage stays source of truth), boot-time network calls | ONLINE-01..03; MP-02,03 |
| `src/mod-packages.js` (pure) | Data-only mod manifest/file validation, version checks, applying validated data overrides through existing decoders | package file/manifest → validated data or error; registration hooks for car/layout/livery/sound/physics-patch data | Arbitrary code/eval, unbundled remote URLs | PLAT-04; CAR-01; TRK-01 |
| `public/sw.js` + `src/pwa.js` + `public/manifest.webmanifest` | Offline cache of built shell/assets/models keyed by build revision; install prompt; prod-only registration | build manifest/config → cached unit; online/cache events → responses | Dev server caching, core session state | PLAT-01, PLAT-02 |
| Content data splits (`src/track-layouts.js` / `src/car-specs.js` proposed) | Move pure data tables out of `src/track.js` and `src/car-model.js` before adding content; bounded model/track LRU caches | data tables → builders; cache policy → load/dispose | Three.js geometry builders (stay in adapter modules) | CAR-01..03; TRK-01..04; QUAL-06 |

## Data Flow

### 1. Fixed-step simulation (physics / assists / tyres / weather)

```text
rAF frame(dt)                                   [main.js:5605; unchanged pacing]
  ├─ inputApi.poll()                            merged kb + pad/wheel + phone/touch
  ├─ accumulator += dt; while >= FIXED_STEP && steps < 10   (outer = 120 Hz, kept)
  │    simulate(activeInput)                    [main.js:3413]
  │      hit = track.nearest(x,z) → surface = surfaceModel.at(track, hit)
  │      effective = physicsAssists.shape(input, vehicleState, assistCfg, surface)
  │      vehicleModel.stepVehicle(state, effective, FIXED_STEP, {
  │          profile, surface, tyreSet, weatherState, aero          })
  │          └─ 4 inner substeps (≈480 Hz): force integration, tyre slip/load, aero
  │      resolveWallCollision(); raceField.update(FIXED_STEP, tick)
  │      tyreSet.step(FIXED_STEP/4 × 4, slip, load, surface, wetness)  [or fused in kernel]
  │      raceControl.onTick(tick, events) → laps, sectors, flags, pits, penalties
  │      track progress / ghost / lap completion (existing logic moves to session helpers)
  │      recorder.sample(tick, snapshot); replay.maybeRecord(tick); events.push(...)
  │      → discrete events queued: lap, sector, contact, flag, pit, weather change
  └─ if shouldRender: weatherScene.apply(weatherState); renderer.render(...)
```

| Rate | Work | Notes |
|------|------|-------|
| 120 Hz outer fixed tick | `simulate`, input shaping, collisions, lap/sector logic, race-field step | Outer `FIXED_STEP` and 10-step cap stay; this preserves timing, speed feel and slow-motion threshold |
| ≈480 Hz inner substeps (4×) | Vehicle force integration, tyre slip/thermal coupling, aero/suspension states | Inside `stepVehicle`/tyre kernel, **not** by raising the outer accumulator; benchmark CPU; reuse scratch objects, zero per-substep allocation |
| 60 Hz max render (existing pacing 60/30/15) | Camera, car visuals, scene animation, weather FX, adaptive resolution | Already rate-limited in `frame()`; never step physics from render ticks |
| 30 Hz | HUD DOM, audio parameters, controls live panel, optional telemetry-out | Existing throttle cadence (`main.js:5741-5758`, `5810-5824`) |
| 20 Hz | Minimap, ghost samples (existing `GHOST_RATE`) | Tick-aligned ghost sampling should stay 20 Hz encoded samples |
| 10 Hz | Phone status, replay pose samples, slow weather/track evolution | Weather-independent of FPS: derive from fixed tick count, not `frame()` dt |
| Events / debounced | Storage writes, lap/ghost save, settings change, sector splits, UI toast | Never write localStorage per tick |

**Determinism requirement (new, cross-cutting):** pure kernel + race logic must use the fixed tick index, seeded RNG (`hashString`/`mulberry32` from `src/challenge.js`), and no `Math.random()`; checkpoint state + recorded tick inputs are what make physics validation, flashback and multiplayer reconciliation possible. Visual-only randomness (`impactFx`, camera shake) stays outside recorded state.

### 2. Input → remapping → game actions

```text
KeyboardEvent keydown/keyup ──► focus guard: editable target (input/textarea/select/
                                contenteditable/button) or modal open → ignore (except
                                explicit Escape close)                    [QUAL-01]
   → keybindings.resolveKeyboard(code) → logical drive bits + action edge
Gamepad/wheel poll ──► existing axis/button mapping + pedal calibration    [input.js]
Phone WS input ──► remote.js → inputApi.setRemoteState() (700 ms freshness, untouched)
On-device touch/tilt ──► normalized analog state via same aggregator
   → mergeStates(keyboard, pad, remote)  → { steer, throttle, brake, handbrake, steerAnalog }
   → physicsAssists.shape(...)           [assists only after merge; never on remote/gyro path]
Action edges (Start/Pause/Camera/Reset/Replay/Photo/Quit) → command router
   → modal/focus guard → startOrResume/togglePause/cycleCamera/startEngine/... [main.js]
Remote commands: server allow-list in controller-protocol.js → handleRemoteCommand()
```

- Wheel/gamepad axes, pedal rest calibration (`tarmac.controls`, `tarmac.controls.rest`), `freshRemote()` timing and `steerAnalog` behavior stay in `input.js`; keyboard remapping is additive in `keybindings.js` and persisted separately.
- Only one window `keydown`/`keyup` listener exists (inside `createInput`); never add feature-local `window.addEventListener("keydown")` handlers (HUD editor, wizard, modals use focused element handlers).

### 3. Telemetry, replay, ghost and flashback

```text
simulate tick ──► telemetry-recorder ring (typed arrays, e.g. 60 Hz × 120 s+)
                   ├─ on-demand telemetry-analysis (traces, braking/corner observations)
                   ├─ telemetry-out adapter (optional local bridge, 30–60 Hz, non-blocking)
                   ├─ ghost write on valid lap (20 Hz, lap-data v1 encoder) ──► localStorage
                   └─ replay buffer slice (pose+events; 20-min mode) ──► replay UI / free cams
simulate tick ──► replay checkpoint ring (full player state + input frame, every N ticks)
                   └─ flashback restore: nearest checkpoint + deterministic fast-forward
```

- `telemetry-recorder` is the single high-rate sampler; analysis, telemetry export and replay markers consume slices instead of re-instrumenting `simulate()`.
- Ghost export/import wraps existing `encodeGhost` JSON (`v:1`) in a file envelope; keep decoding v1 forever. Replay files are an export of the buffer/event log, not a new live format.
- Flashback scope starts with hotlap/practice (no AI) where player + tyre + weather + damage state is sufficient; full-race flashback needs deterministic `race-field` snapshots and is deliberately deferred until `race-field.js` is pure and seeded.
- `replay.record(dt, pose)` stays callable; add tick-indexed methods rather than changing existing sample behavior in one step.

### 4. HUD, layout, camera and i18n

```text
settings.get("hud") + settings.get("locale") + palettes
   → hud-layout.resolve(layout, viewport)  [pure rects/visibility]
   → hud-view.applyLayout(rects)            [CSS vars/classes, only on layout/locale/resize]
every 30 Hz: session model → hud-view.update(model) [visible widgets only, textContent]
locale change event → i18n.apply(root) + hud-view.refreshLabels() + document.dir
camera mode change → camera-rig.setMode(mode); each rendered frame → camera-rig.update(dt)
```

Formatting lives in pure `i18n.js`/telemetry helpers; DOM writes stay inside `hud-view.js`. Selectors used by headless tests (IDs/data-attributes) are not translated. RTL is applied via `dir` + CSS logical properties in new rules, not by flipping existing hard-coded left/right rules blindly.

## Persistence & Versioned Schemas

### Envelope and key ownership

- **Storage envelope (new keys):** `{"v":1,"data":{...}}` at `tarmac.<domain>`-style keys, decoded by a per-domain pure codec with `decode(raw)`/`encode(data)`; unknown newer `v` returns defaults and never overwrites; corrupt payload returns defaults + a storage-health warning.
- **File envelope (exports/imports):** `{"format":"tarmac.setup"|"tarmac.ghost"|"tarmac.replay"|"tarmac.telemetry","v":1,"createdAt":"ISO-8601","data":{...}}`. Import rejects files over a per-format size cap (e.g. setup/ghost ≤ 256 KB, replay/telemetry via explicit user-opened stream), validates finite numbers/enums/lengths, never `eval`s, never injects imported strings as HTML. Ghost data remains the existing `encodeGhost` payload inside `data`.

| New key (proposed) | Contents | Codec / owner | Notes |
|--------------------|----------|---------------|-------|
| `tarmac.settings.assists` | `{ preset, tc, abs, steerAssist, pedalModulation, realism }` | `physics-assists.js` + `settings.js` | Defaults reproduce today's handling ("Standard/arcade" or current feel) |
| `tarmac.settings.keybindings` | `{ keyboard: { actionId: [codes...] }, gamepadActions?: {...} }` | `keybindings.js` + `settings.js` | Separate from legacy `tarmac.controls` wheel calibration; do not mutate that key's schema |
| `tarmac.settings.hud` | `{ layoutId, widgets: { id: { x,y,w,h,visible,opts } }, palette, cameraMode }` | `hud-layout.js` + `settings.js` | Presets are data; user overrides stored per layoutId if needed |
| `tarmac.settings.locale` | `{ locale: "en", units?: "metric" }` | `i18n.js` + `settings.js` | English bundled; other locales lazy static chunks |
| `tarmac.settings.graphics` | `{ preset, renderScale max, shadows, sceneryDensity }` | `settings.js` + graphics bootstrap | Feeds existing adaptive `renderScale` bounds (currently 0.72–1.0) |
| `tarmac.settings.online` | `{ leaderboardsOptIn, statsOptIn, displayName }` | `online-client.js` prefs | Non-sensitive preferences only; never store account tokens/passwords here |
| `tarmac.records.outbox` | `{ items: [{ kind, payload, savedAt }] }` capped list | `online-client.js` | Best-effort leaderboard submissions; oldest dropped; core records remain local |

### Legacy keys and migration strategy

Existing keys stay readable and writable in place until each owning phase migrates its domain; no in-place reformat of live user data.

- **Untouched legacy keys (compatibility wrappers):** `tarmac.car`, `tarmac.layout`, `tarmac.mode`, `tarmac.difficulty`, `tarmac.weather`, `tarmac.tyre`, `tarmac.volume`, `tarmac.muted`, `tarmac.custom.<carId>`, `tarmac.bestLap.<layoutId>`, `tarmac.medals.<layoutId>`, `tarmac.ghost.<scope>.<carId>`, `tarmac.challenge.<id>`, `tarmac.driver`, `tarmac.helmet`, `tarmac.career`, `tarmac.controls`, `tarmac.controls.rest`, `tarmac.phone.room`, `tarmac.phone.url`, phone page `tarmac.phone.layout`/`tarmac.phone.gyroSens`. `src/main.js` helpers become thin wrappers over `persistence.js` so tests and headless localStorage assertions still pass.
- **Migration procedure:** (1) readers accept legacy bare/JSON values via existing decoders (`loadCustom`, `decodeCareer`, `sanitizeSettings`, `decodeGhost`); (2) a domain migration runs lazily on first read/write of that domain, validates, writes the new key, and leaves the legacy key in place for rollback; (3) existing keys are only removed in a later release with explicit tests. `tarmac.livery` has a write (`main.js:3112`) and no reader — remove the dead write rather than migrating it.
- **Backward-compatible extension inside existing keys:** setup sheets add optional fields to `tarmac.custom.<carId>` via `defaultCustomFor()`/`loadCustom()` defaults; old payloads decode without them. Do not rename the key or bump a wrapper version for this.
- **Quota/failure:** `persistence.write()` returns `{ok, error}` and emits `storage-health`; `main.js` shows one non-blocking banner/toast ("Saving unavailable — storage full/blocked") and keeps session state in memory. Prune large ghost/challenge records oldest-first only when quota fails (never career/driver/custom); offer export/import as relief. Large saved replays/telemetry go to IndexedDB (`tarmac` database), opened lazily only when a user saves/opens them — not on boot. Tests mock `setItem` throwing `QuotaExceededError` and corrupt JSON.

## Static-First & Optional Backend Boundary

| Capability | Static/offline? | Needs optional service? | Boundary / rule |
|------------|-----------------|-------------------------|-----------------|
| Core play, physics, races, career, practice, local ghosts, settings | Yes — all bundled, localStorage/IndexedDB | None | Core modules never import `online-client.js`; default production build makes zero network calls beyond own assets |
| Phone controller | Yes on LAN with local companion | Local Node relay `scripts/controller-server.mjs` only | `remote.js` + shared `controller-protocol.js`; relay stays a local companion, never exposed publicly |
| Cross-tab multiplayer (same browser) | Yes | None | `room-transport.js` BroadcastChannel adapter; useful test harness for room protocol |
| P2P multiplayer rooms (MP-01) | No for discovery; game data is P2P | Optional signaling service (+ STUN, optional TURN) | `multiplayer-room.js` depends on a `RoomTransport` port; WebRTC DataChannel carries inputs/snapshots after handshake |
| Leaderboards, profiles, accounts, cloud sync (ONLINE-01/02) | Local records yes; online sharing optional | Optional HTTP backend | `online-client.js` port; local records/saves remain source of truth; outbox/retry; opt-in |
| Scheduled open races, leagues (MP-02/03) | No (authoritative schedule/results) | Optional backend + clock/scheduler | Server owns schedule/deadlines; client receives room config and uses same race/multiplayer protocol |
| Public stats (ONLINE-03) | No | Optional backend; static aggregate page can be cached | Explicit opt-in, aggregate counts, no identifiers |
| Catalogues, docs, press/privacy pages (ONLINE-04, PLAT-05) | Yes | None | Build-time generated static JSON/markdown in `public/catalogue/` and Pages from `CARS`, `LAYOUTS`, `CREDITS.md` |

**Port shape (proposed):** `createOnlineClient({ endpoint = import.meta.env.VITE_ONLINE_URL || "" })` returns `{ available: false }` with no fetch/socket when `endpoint` is empty. Only online/multiplayer UI modules (lazily imported on user action) receive the client; core modules never see it. Network failures produce explicit status objects, never throw into the game loop; local records always remain playable.

**Recommended optional backend (when MP/ONLINE phases start):** a separate deploy (own repo or `online/` workspace, not in the Pages `dist/`) on **Cloudflare Workers** — Worker for HTTP/auth/leaderboards, Durable Objects for signalling/room coordination/scheduled race state, D1 or KV for records/accounts, Cron Triggers for 15-minute open races/leagues. Alternatives (Supabase, PartyKit, Node relay) can implement the same port. Constraints: CORS limited to GitHub Pages origin + localhost; no secrets in bundle; endpoint injected at build time (`VITE_ONLINE_URL`) so the default static build remains backend-free; trust is limited — client times are untrusted, so submit compact replay/telemetry digests, apply server-side bounds/sanity checks and rate limits, and label casual leaderboards honestly. The existing unauthenticated controller relay (`0.0.0.0`, no Origin/token checks) must not be repurposed as this backend; harden it first under QUAL-02.

## Build Order Implications

Dependency-ordered integration packages (each ships green `smoke` + relevant browser checks; architecture work listed before the features that depend on it):

| # | Package (gap IDs) | Architecture prerequisites | Risky integrations / extractions |
|---|-------------------|----------------------------|----------------------------------|
| 1 | Foundation hardening + seams (QUAL-01..06) | None. Deliver `persistence.js`, `settings.js`, `controller-protocol.js`, `boot-guard.js`; focus guard in `input.js`; relay path/Origin/token fixes; CI runs browser suites | Do not rename existing keys/hooks first; storage wrappers preserve exact legacy behavior; add regression tests for typing in `#driver-name` and keyboard modal use |
| 2 | Assists & per-car handling (PHYS-02, PHYS-08) | 1 (settings, persistence, focus guard) | Default preset must feel like current handling so smoke/smoke-like tests pass; assist shaping must not alter remote/gyro/analog paths; per-car profiles are pure data separate from `custom` tune multipliers |
| 3 | High-rate kernel, tyres, surfaces, validation (PHYS-01,03,04,05,06,09; PHYS-07 table) | 2 (assist API, settings) | **Highest risk:** keep outer 120 Hz/10-step cap, use 4 inner substeps; only player car gets full kernel (rivals stay kinematic/race-field); zero allocations per substep; freeze deterministic tick contract and event list here; `car-physics.js` exports remain facade; add `scripts/physics-check.mjs` fixed-scenario traces plus perf budget |
| 4 | Dynamic weather, track evolution & time (WX-01..04; PHYS-07 full) | 3 (tyre wetness/surface hooks); 1 settings | Extract `weather-scene.js` from `applyWeatherScene()` without changing `window.__tarmac.weatherInfo` fields; step weather on fixed tick, apply palette on render; track rubber grid cheap/per-segment, not per-car O(n) |
| 5 | Race weekend (RACE-02..05; TRK-03 sectors/DRS) | 4 (weather/tyres), 3 (kernel, deterministic events) | Split pure `race-field.js` from `rivals.js` while keeping 11 rivals, 3 difficulty presets, career results tests; race-control flags/VSC/pits as pure state machine; do not move session flags out of `main.js` yet |
| 6 | Practice & telemetry suite (PRACT-01..05; CAR-04) | 3 deterministic tick + 5 race events/zones; 1 persistence/file adapter | Introduce `telemetry-recorder` before analysis/flashback; move ghost/replay sampling to tick-aligned without breaking v1 ghost decode; flashback starts hotlap/practice only (no AI) using checkpoints+input log; file codecs versioned and size-capped |
| 7 | HUD, cameras, a11y, i18n (HUD-01..04) | 1 settings + i18n; 5/6 data model (gaps, tyre temps, flags) | Extract HUD DOM refs into `hud-view.js` and camera math into `camera-rig.js`; keep IDs/data-attr selectors; only visible widgets updated at 30 Hz; i18n English catalog keys extracted from static HTML without text-based test breakage; RTL CSS logical properties; colour-blind palette via CSS variables |
| 8 | Controls & hardware (CTRL-01..04, HW-01, HW-02, PLAT-03) | 1 focus guard/settings/protocol, 6 recorder | Keybindings layer above `input.js`; preserve gyro constants/`mergeStates`; WebHID/FFB/rumble behind capability checks and no-op fallbacks; telemetry-out uses optional local companion, protocol constants shared; graphics presets only tune existing renderer/adaptive bounds and are persisted via settings |
| 9 | Content expansion & mod boundary (CAR-01..03, TRK-01..04, PLAT-04) | 3 profiles, 4 surfaces/weather, 5 zones, 7 HUD/camera; bounded caches | Bound/prepare model & track caches (`car-model.js` preparedCache, track dispose) before adding assets; split data tables from builders; new audio layers stay synthesized/optional; mod packages are data-only validated through existing decoders; licences/CREDITS updated |
| 10 | Career 2.0 (RACE-01) | 5 race weekend, 9 calendar/content | Extend pure `career.js` with versioned multi-ladder state; extract career UI from `main.js`; preserve existing 24-round save decode and tests; pre-race show consumes existing weather/tyre/calendar data, no new physics |
| 11 | Platform & packaging (PLAT-01,02,05; ONLINE-04; HW-03,04) | 7 camera rig, 8 graphics settings, 9 content | Service worker keyed by build hash, prod-only, never cache dev; manifest/TWA/desktop wrappers outside Vite entry; triple-screen/VR use camera-rig multi-view hooks; static catalogue/docs generated from data modules; no backend needed |
| 12 | Multiplayer P2P rooms (MP-01) | 3 deterministic kernel, 5 race-control, 6 input/replay logs, 8 bindings, 9 content sync | `multiplayer-room.js` protocol on top of `room-transport.js`; BroadcastChannel adapter first (testable headless); WebRTC signaling optional service; serializable tick snapshots must be versioned; host migration/disconnect rules explicit |
| 13 | Online services (MP-02, MP-03, ONLINE-01..03) | 12 room protocol + outbox; 11 static site/docs | Separate optional Worker deployment; `online-client.js` null provider default; accounts/auth cookies/tokens never in localStorage; leaderboard anti-cheat limited/opt-in; scheduled race authority server-side; code-split online UI via dynamic import only when available |

**Where architecture must precede feature work**

- Focus guard + central action dispatcher (package 1) **before** key remapping, HUD editor, setup wizard, or any new modal/hotkey.
- Persistence/settings registry (package 1) **before** assists, keybindings, HUD layouts, locale, graphics presets, online opt-ins.
- Deterministic fixed-tick kernel + recorder/event log (packages 3/6) **before** lap analysis, ghost export, flashback, 20-minute replay, physics validation and any netcode.
- Race-control/event markers (package 5) **before** spotter, flags/VSC, pit stops, scheduled races and leagues.
- `weather-scene.js` + surface/zones data (package 4/5) **before** dynamic weather visuals, drying line, pit rules and wet strategy.
- Bounded model/track caches + data splits (package 9) **before** adding cars/layouts, or memory and load stalls worsen immediately.
- Camera-rig extraction + quality settings (packages 7/8) **before** new camera sets, triple-screen, VR; PWA/service worker only after build hashing/asset manifests are stable.

### Scaling & Performance Priorities

1. **First bottleneck — physics CPU when substeps land:** 480 Hz player kernel + 120 Hz field queries + segment scans. Keep rivals kinematic; add local-window `nearest()` lookup (last-segment cache) before raising detail; benchmark per tick in Node and headless; drop inner substeps or tyre update cadence (not outer step cap) under load.
2. **Second bottleneck — memory with content/settings growth:** bounded LRU for decoded GLBs and built tracks, typed-array telemetry rings, no per-tick object churn; IndexedDB for large saved files; prune old ghosts only on quota.
3. **Third bottleneck — DOM/CSS during HUD/locale/layout changes:** apply layout via CSS custom properties only on edits, throttle value updates to 30 Hz and skip hidden widgets; lazy-import non-English locales; keep single bundled CSS during v1.
4. **Fourth bottleneck — optional backend load/cost:** static Pages stays independent; Worker/Durable Object limits isolate online scaling; cache leaderboard reads; outbox retry with backoff.

## Anti-Patterns to Avoid

| Anti-pattern | Why wrong here | Do instead |
|--------------|----------------|------------|
| Adding feature state/DOM refs/loops to `src/main.js` | Monolith is already 5.9k lines; every new `let` increases change coupling and test breakage | Pure module + factory adapter + thin wiring; extract touched seam when a phase would grow the hub |
| New global `window.addEventListener("keydown")` hotkeys | Caused QUAL-01 (typing in garage triggers reset/actions) and conflicts with modals | One listener in `input.js`, focus/edit guard first, action resolver + command router; DOM widgets use focused listeners |
| Direct `localStorage` reads/writes in new modules or unversioned new payloads | Silent quota failures, corrupt values, no migration path; duplicates existing decoders | `persistence.js` + `settings.js`, versioned envelope/file codec, explicit `{ok,error}` health handling |
| Making an inner/fixed step depend on rAF `dt` or display FPS | Physics/timing/ghost/replay drift across 60/120/144 Hz; breaks determinism and slow-motion behavior | Fixed outer tick + inner substeps; sample telemetry/replay by tick; visuals only read state in render |
| Coupling core simulation or saves to an online service | Violates static-first constraint; offline play and GitHub Pages must keep working | Required modules never import `online-client.js`; null provider default; opt-in dynamic import; local records authoritative |
| Reusing the phone relay as a public backend | Unauthenticated, LAN-scoped, 8 KB payload, no persistence/auth | Harden it separately for phone pairing; build signalling/online backend as its own optional service |
| Per-tick allocation, arrays of objects, or global event bus for every step | GC pauses at 480 Hz + 11 rivals; untraceable data flow | Preallocated scratch/typed-array rings, explicit arguments/returns, events only for discrete markers |
| Mixing Three.js/DOM into pure modules, or storage at module scope | Breaks Node `smoke`/`features` checks and creates HMR duplicate state/listeners | Pure modules stay DOM-free; factories receive deps; no new module-scope storage reads/listeners |
| Mutating shared cached GLB scenes / unbounded model caches when adding cars | Shared cache corruption and tab memory blow-up (known CONCERNS) | Treat cached scenes as immutable templates or clone wrappers; bounded LRU; dispose per-instance resources only |
| Breaking selectors, key names, gyro constants or hooks to simplify new UI/tests | Headless suites and live users depend on them; gyro mapping is a product contract (`0.583`/`0.479`, 30° lock, 0.04 deadzone, 0.5–2.0 sensitivity, moving-only lead) | Additive changes; keep `tarmac.*` keys and `window.__tarmac` names; keep `remote`/gyro path outside remapping/assists; run `test:controls`, `test:features`, `check:prod` |

## Sources

- Repo files verified directly (2026-12-24): `src/main.js` (storage `467-504`, weather `1271-1429`, `simulate` `3413-3530`, `frame` `5605-5857`, `__tarmac` `5014-5525`), `src/car-physics.js`, `src/input.js`, `src/remote.js`, `src/replay.js`, `src/lap-data.js`, `src/weather.js`, `src/customization.js`, `src/track.js`, `src/audio.js`, `vite.config.js`, `package.json`, `scripts/controller-server.mjs`; codebase map `.planning/codebase/{ARCHITECTURE,STRUCTURE,CONCERNS}.md`.
- Feature gap references: `.planning/research/LIBRECORSA-GAPS.md`; project constraints `.planning/PROJECT.md`. No LibreCorsa source, assets or branding were read.
- Confidence: existing seam facts HIGH (direct reads); new module boundaries HIGH in direction, MEDIUM in exact naming/timing until each phase's tests/spikes run; optional-backend choice and 480 Hz substep budget MEDIUM (unbenchmarked, to validate in packages 3 and 12/13).

---

*Architecture research for: TARMAC closing LibreCorsa feature gaps — subsequent milestone*
*Researched: 2026-12-24*
