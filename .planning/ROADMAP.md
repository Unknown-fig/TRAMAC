# Roadmap: TARMAC

## Overview

Close TARMAC's LibreCorsa feature gap in eight verified, feature-complete phases — from a hardened, CI-gated foundation through vehicle dynamics, dynamic weather, a full race weekend, practice/sharing tools, configurable HUD, and installable offline play. Every phase keeps the core game static-first and playable with no backend, stays clean-room (MIT, no LibreCorsa code, assets, sounds, track data or branding), and preserves the existing 12 cars, 24 circuits, `window.__tarmac` dev hooks, npm scripts, live GitHub Pages deploy and phone-controller gyro contract.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Foundation — Trust, Focus & CI Gates** - Context-aware input, hardened phone relay, storage/WebGL fallback surfaces, browser CI gates and bounded caches with a recorded baseline (completed 2026-12-25)
- [ ] **Phase 2: Assists, Realism Presets & Per-Car Profiles** - Tunable TC/ABS/steering assists, Casual/Standard/Full presets and distinct pure physics profiles for all 12 cars
- [ ] **Phase 3: High-Rate Dynamics Kernel, Slip Tyres, Surfaces & Validation** - Higher-rate load-transfer kernel, slip-based tyres, surface/track-limit effects and deterministic physics validation
- [ ] **Phase 4: Dynamic Weather, Thermal Tyres & Track Evolution** - Seeded evolving weather, drying/rubbering track state, thermal tyres for five compounds and budgeted rain presentation
- [ ] **Phase 5: Race Weekend** - Qualifying, standing/rolling starts, cool-down and podium, AI skill slider with wet strategy and live sector split gaps
- [ ] **Phase 6: Practice, Telemetry & Sharing** - Per-lap telemetry traces and corner analysis, ghost files, 20-minute replay with free camera and setup sharing
- [ ] **Phase 7: HUD Layouts & Accessibility** - Widget-registry HUD with four-plus presets, live layout editor and opt-in colour-blind-safe palettes
- [ ] **Phase 8: Input, Mobile & Platform** - Keyboard remapping, on-device touch/tilt controls, offline PWA under /TRAMAC/ and graphics presets

## Phase Details

### Phase 1: Foundation — Trust, Focus & CI Gates
**Goal:** Make TARMAC's baseline trustworthy before feature work: typing and modals never trigger driving or race hotkeys, the phone relay rejects hostile requests without crashing, storage and WebGL failures surface clearly instead of failing silently, and browser suites, bounded caches and a recorded benchmark gate every later phase.
**Mode:** mvp
**Depends on:** Nothing (first phase)
**Requirements:** QUAL-01, QUAL-02, QUAL-03, QUAL-04, QUAL-05, QUAL-06
**Success Criteria** (what must be TRUE):
  1. Typing W/A/S/D/R/Space/Enter in garage and profile text fields, and operating selects, ranges or checkboxes inside any open modal, edits normally and never steers, pauses, resets or fires race hotkeys; race hotkeys fire only in active driving context.
  2. The controller relay returns 400 without crashing on malformed `%` URLs, rejects path traversal and prefix escapes outside the public root, matches the controller page's room-code rules, requires a valid pairing token and Origin for WebSocket pairing, trims LAN-interface disclosure from `/api/info`, and rate-limits requests — with existing QR/HTTPS pairing and the gyro contract (0.583/0.479, 30° lock, 0.04 deadzone, 0.5–2.0 sensitivity) still passing `test:controls`.
  3. When storage writes fail (quota, private mode, blocked), the game keeps running and shows a non-blocking warning banner instead of failing silently; a WebGL-unavailable start shows a readable fallback screen and a lost WebGL context recovers or explains the failure instead of leaving a blank canvas.
  4. CI runs `smoke`, `build`, `test:controls`, `test:features` and `check:prod` on pull requests with deterministic headless Chromium, isolated storage and ports, zero console/page errors, and no dependency on a local dev server or a pre-installed Edge.
  5. Car-model and track caches are bounded with eviction, nearest-track-segment lookup uses a cached/local window, and a reproducible baseline benchmark is recorded in the repo before any physics-rate work begins.
**Plans:** 6/6 plans complete
- [x] 01-01-PLAN.md
- [x] 01-02-PLAN.md
- [x] 01-03-PLAN.md
- [x] 01-04-PLAN.md
- [x] 01-05-PLAN.md
- [x] 01-06-PLAN.md
**UI hint**: yes

### Phase 2: Assists, Realism Presets & Per-Car Profiles
**Goal:** Keep TARMAC keyboard-first while making all 12 cars feel distinct: explicit tunable traction control, ABS, steering assist and keyboard pedal modulation behind Casual/Standard/Full presets, with pure per-car physics profiles seeded from today's handling.
**Mode:** mvp
**Depends on:** Phase 1
**Requirements:** PHYS-02, PHYS-08
**Success Criteria** (what must be TRUE):
  1. Player can set traction control, ABS, steering assist and keyboard pedal modulation independently and choose a Casual, Standard or Full realism preset; all choices persist across reloads.
  2. Standard with assists off reproduces today's feel within documented `smoke` tolerances (braking, cornering, top speed), while assists measurably bound wheelspin and lock-up in deterministic tests and keep keyboard-only hotlaps controllable.
  3. All 12 existing car bodies carry their own pure physics profile (mass, power/drivetrain, grip, drag/downforce, brakes, steering, aero) seeded from today's tune multipliers, and a table-driven test shows measurably different acceleration, top speed and steady-state cornering per car while existing paint/tune saves still load.
  4. Assists lock during seeded challenges and career rounds and stay editable in free hotlap/race sessions, with settings changing only outside locked events.
  5. A procedural fallback car and old `tarmac.custom.<carId>` saves without the new fields load defaults safely, steering assist never applies to analog wheel/stick/phone steering, and the remote/gyro input path is untouched.
**Plans:** TBD
**UI hint**: yes

### Phase 3: High-Rate Dynamics Kernel, Slip Tyres, Surfaces & Validation
**Goal:** Give the player car believable high-rate dynamics inside the unchanged 120 Hz outer loop — four-corner load transfer, combined-slip tyres with lock-up and wheelspin, and distinct surface/track-limit effects — proven by deterministic physics validation and version-tagged records.
**Mode:** mvp
**Depends on:** Phase 2
**Requirements:** PHYS-01, PHYS-03, PHYS-07, PHYS-09
**Success Criteria** (what must be TRUE):
  1. The player car simulates four-corner suspension load transfer with deterministic fixed-step inner substeps at 240 Hz or higher (rate fixed only after profiling), inside the unchanged 120 Hz outer loop and its 10-step cap, holding existing 60 fps pacing and input responsiveness while rivals and outer-step behaviour stay as before.
  2. Tyres use combined slip-based grip (slip-angle and slip-ratio curves, friction ellipse, load sensitivity, relaxation), producing lock-up under braking and wheelspin on throttle while keyboard players with assists remain in control.
  3. Road, kerb, run-off, grass, gravel (dry and wet), pit lane and bumps each apply distinct grip, drag and roughness effects; gravel slows the car, track-limit status is exposed to HUD and lap logic, and shortcut lap invalidation still rejects cuts while wall push-out, retirement and elevation following still work.
  4. A deterministic physics validation suite runs in CI with bit-reproducible fixed-input traces and numeric tolerances for braking, cornering and top speed; existing `smoke` baselines stay green or are updated only with recorded rationale.
  5. Best-lap records, medals and ghosts are tagged with `physicsVersion`, legacy records still load labelled with their version and are never silently compared with new-physics results; segment-hint/local-window nearest-segment lookup keeps step cost bounded and `car-physics.js` remains a compatible facade.
**Plans:** TBD
**Research**: Needs focused research during planning — profile 240–480 Hz substep CPU cost and local-window segment lookup on target hardware before fixing the inner rate, and validate tyre slip-curve and load-sensitivity calibration with deterministic fixtures.

### Phase 4: Dynamic Weather, Thermal Tyres & Track Evolution
**Goal:** Make rain a live, deterministic part of every session: seeded evolving weather and a shared track wetness/rubber state drive one grip pipeline, thermal/pressure/wear tyres for all five compounds, and pooled spray, cockpit rain and wipers within the adaptive render budget.
**Mode:** mvp
**Depends on:** Phase 3
**Requirements:** WX-01, WX-02, WX-04, PHYS-04
**Success Criteria** (what must be TRUE):
  1. Weather evolves during a session from a seeded wetness timeline across Clear, Overcast, Light rain, Heavy rain, Drying and Dynamic states with smooth visual and grip transitions; the same seed gives identical results, a weather/forecast readout appears in HUD/menu, and the existing weather picker and challenge condition locks still work.
  2. Track state evolves continuously from one shared pipeline: the driven racing line dries first and rubbers in, off-line areas hold water and marbles, heavy rain washes rubber away, and every grip factor has one owner with no double-counted wet penalty.
  3. All five tyre compounds track temperature, pressure and 3-band wear per corner, including aquaplaning on standing water and overheating/extra wear when the wrong compound is used; compound-by-wetness pace ordering (slick/intermediate/wet) is verified and wrong-tyre warnings still fire.
  4. Rain is presented with pooled car spray, cockpit rain and wipers plus wet track/sky reflections that stay within the adaptive render budget; transitions interpolate numeric uniforms only, never rebuilding scene objects or disposing rivals per frame, with no frame-time spike on weather change.
  5. Track wetness, drying line, rubber and tyre state reset on session or layout change and are never persisted; thermal limiting-case and step-convergence tests pass without NaN, and legacy `tarmac.weather` and `tarmac.tyre` keys still load.
**Plans:** TBD
**UI hint**: yes
**Research**: Needs focused research during planning — thermal-integrator stability, clean-room drying-line/rubber calibration, and low-end visual budget for spray and wet reflections.

### Phase 5: Race Weekend
**Goal:** Turn the 3-lap grid race into a complete race weekend — optional qualifying sets the grid, standing or rolling starts run through a cool-down lap and podium, AI skill is tunable with sensible wet-tyre strategy, and live split gaps keep players informed — while the default race and existing modes behave as today.
**Mode:** mvp
**Depends on:** Phase 4
**Requirements:** RACE-02, RACE-04, RACE-05
**Success Criteria** (what must be TRUE):
  1. Player can run optional qualifying (1 flying lap, 3 minutes or 5 minutes) whose best clean lap sets the grid; with no clean lap or on a tie the current session/grid order is used, skipping qualifying starts the player at the back, and the default race still starts as today.
  2. Race flow supports standing starts with the current lights and rolling starts with a formation speed limiter and 3-2-1 pace bar, then a cool-down lap, podium ceremony and final classification before results; quitting mid-race returns cleanly to the garage.
  3. AI difficulty is a multi-step skill slider controlling pace, consistency, mistakes and aggression, and AI chooses wet-weather tyres sensibly from the Phase 4 condition state; the optional local `speechSynthesis` spotter is off by default, makes no network calls and stays silent when unavailable.
  4. Timing shows live gaps to the cars ahead and behind at three sector splits per lap with correct sign and value, verified by deterministic field tests; session settings lock once a session starts.
  5. Existing 11 named rivals, 3-lap default race, hotlap, career round results and difficulty presets keep their checks green, with pure `race-field` and `race-control` logic kept separate from Three.js meshes.
**Plans:** TBD
**UI hint**: yes

### Phase 6: Practice, Telemetry & Sharing
**Goal:** Give hot-lappers a full local practice toolkit: per-lap telemetry traces with corner analysis, portable versioned ghost files, 20-minute replays with a free-fly camera, and one car-aware setup sheet and share format used for saved, exported and imported setups.
**Mode:** mvp
**Depends on:** Phase 5
**Requirements:** PRACT-01, PRACT-02, PRACT-04, PRACT-05, CAR-04
**Success Criteria** (what must be TRUE):
  1. Player can record per-lap telemetry at 20 Hz or higher (time, distance, speed, throttle, brake, steer, gear, surface, validity), compare two laps' traces side-by-side, view a driving-line map and a corner list with minimum speed and time loss; invalid or off-track laps are flagged and never stored as best.
  2. Player can export a best-lap ghost to a versioned file and import it back with round-trip accuracy within quantisation; corrupt, oversized, wrong-version or invalid-lap files are rejected with readable errors, and existing local v1 ghosts still load.
  3. Replay records up to 20 minutes at 10 Hz with play/pause, scrub and a free-fly camera within the agreed memory budget using compact typed arrays and IndexedDB, while the existing 4-minute replay flow still works.
  4. Garage includes a versioned, car-aware setup sheet schema (CAR-04) used as the single format for saved, exported and imported setups; player can share a setup as a sheet, compact share code or JSON file with an import preview listing changed fields, a car-mismatch clamping notice, clipboard fallback and persistence after apply.
  5. Imports are hardened — size caps checked before parse, explicit field allowlists rejecting prototype-pollution keys, no HTML injection — and large payloads are stored in IndexedDB so existing localStorage saves are not pushed over quota.
**Plans:** TBD
**UI hint**: yes
**Research**: Standard patterns — spike the 20-minute replay memory budget (typed arrays + IndexedDB + gzip) during planning.

### Phase 7: HUD Layouts & Accessibility
**Goal:** Make the HUD a configurable, accessible widget system: at least four layout presets including today's HUD as default, a live edit mode with drag, resize, toggle and reset, and opt-in protan/deutan/tritan-safe colour-blind palettes — with the default look and existing test selectors unchanged.
**Mode:** mvp
**Depends on:** Phase 6
**Requirements:** HUD-01, HUD-04
**Success Criteria** (what must be TRUE):
  1. The HUD is a widget registry with at least four layout presets and today's HUD as the default; the default keeps existing HUD selectors/IDs used by tests, and layouts persist per preset across reloads.
  2. Player can open a live edit mode from pause/menu to drag, resize, toggle and reset widgets with safe-area clamping at different viewport sizes, keyboard/controller navigation, explicit Done/Cancel, Escape precedence and no input leaking into driving.
  3. Malformed or older saved layouts fall back to the default, widgets added later default to hidden, and HUD updates stay at the 30 Hz visible-only cadence with no frame regression.
  4. Player can opt into protan/deutan/tritan-safe colour-blind palettes that recolour HUD, timing states, minimap and share cards with text contrast of at least 4.5:1, while the default palette and its literal colour assertions remain unchanged.
**Plans:** TBD
**UI hint**: yes

### Phase 8: Input, Mobile & Platform
**Goal:** Make TARMAC installable and playable anywhere with no backend: every keyboard action remappable, on-device touch steering/throttle/brake with optional tilt on phones, an offline-capable PWA scoped to /TRAMAC/, and Low/Medium/High graphics presets that never change physics or HUD rates.
**Mode:** mvp
**Depends on:** Phase 7
**Requirements:** CTRL-01, CTRL-03, PLAT-01, PLAT-03
**Success Criteria** (what must be TRUE):
  1. Every drive and action keyboard binding is remappable with primary and alternate slots, conflict swap, reset to defaults and a WASD/Arrows preset (Escape reserved); bindings persist using `KeyboardEvent.code`, HUD key hints show the current keys, and wheel/gamepad mapping plus the phone gyro contract remain untouched.
  2. On touch devices the game page offers multi-touch steering plus throttle/brake, optional tilt steering behind a permission prompt, size/position settings and graceful fallback when tilt is denied; controls stay hidden on desktop and simultaneous steer plus throttle works on a phone viewport.
  3. The app is installable as a PWA and boots offline after the first visit, scoped to /TRAMAC/ with build-versioned app-shell precache, runtime GLB caching, prod-only service-worker registration with test isolation, and an explicit "update ready" prompt instead of silent mid-session swaps.
  4. Player can choose Low/Medium/High graphics presets (pixel-ratio cap, shadows, antialiasing, scenery density, render-scale floor) plus a `?quality=` override; changes apply without reload and persist, never altering physics step, lap validity or HUD rates, and Low improves frame rate on a weak GPU.
  5. The production build stays static-first: `check:prod` passes with no off-base requests, existing 12 cars, 24 circuits, dev-only `window.__tarmac` hooks, npm scripts and the gyro contract (0.583/0.479, 30° lock, 0.04 deadzone, 0.5–2.0 sensitivity) remain green, and phone-controller pairing still works.
**Plans:** TBD
**UI hint**: yes
**Research**: Needs focused research during planning — service-worker update/cache strategy under the /TRAMAC/ base with Vite 8 and Playwright test isolation, plus mobile touch/tilt permission behaviour.

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Foundation — Trust, Focus & CI Gates | 6/6 | Complete    | 2026-12-25 |
| 2. Assists, Realism Presets & Per-Car Profiles | 0/TBD | Not started | - |
| 3. High-Rate Dynamics Kernel, Slip Tyres, Surfaces & Validation | 0/TBD | Not started | - |
| 4. Dynamic Weather, Thermal Tyres & Track Evolution | 0/TBD | Not started | - |
| 5. Race Weekend | 0/TBD | Not started | - |
| 6. Practice, Telemetry & Sharing | 0/TBD | Not started | - |
| 7. HUD Layouts & Accessibility | 0/TBD | Not started | - |
| 8. Input, Mobile & Platform | 0/TBD | Not started | - |
