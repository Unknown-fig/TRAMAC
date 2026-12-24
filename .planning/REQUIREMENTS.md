# Requirements: TARMAC

**Defined:** 2026-12-24
**Core Value:** Close TARMAC's feature gap with LibreCorsa one verified feature at a time without breaking the existing game, its static deployment, or its phone controller.

**Scope basis:** `.planning/research/FEATURES.md` and `.planning/research/SUMMARY.md`. Every gap ID from `.planning/research/LIBRECORSA-GAPS.md` is accounted for: 30 in v1, 23 deferred (v1.x / v2+), 8 out of scope.

## v1 Requirements

Requirements for the first gap-closing release. Static-first (no backend for core play), clean-room, and additive to everything TARMAC already ships. Each maps to exactly one roadmap phase.

### Foundation & Quality

- [x] **QUAL-01**: Typing in garage/profile text inputs and using open modals never steers or triggers race hotkeys, and race hotkeys fire only in active driving context
- [x] **QUAL-02**: Controller relay rejects malformed URL paths with 400 without crashing, serves only files inside the public root, matches its room-code rules to the controller page, requires a valid pairing token/Origin for WebSocket pairing, trims `/api/info` disclosure, and rate-limits requests
- [x] **QUAL-03**: When browser storage writes fail (quota, private mode, blocked), the game keeps running and shows a non-blocking warning banner instead of failing silently
- [x] **QUAL-04**: A WebGL-unavailable start shows a readable fallback screen, and a lost WebGL context recovers or explains the failure instead of leaving a blank canvas
- [x] **QUAL-05**: CI runs `smoke`, `build`, `test:controls`, `test:features` and `check:prod` on pull requests, with deterministic headless browser setup and test data isolation
- [x] **QUAL-06**: Car-model and track caches are bounded with eviction, nearest-track-segment lookup uses a cached/local window, and a reproducible baseline benchmark is recorded before physics work starts

### Vehicle Dynamics, Assists & Tyres

- [ ] **PHYS-01**: The player car simulates suspension load transfer with four-corner weight shift and deterministic fixed-step substeps at a higher inner rate (≥240 Hz, profiled before fixing the rate) inside the unchanged 120 Hz outer loop with its step cap, holding 60 fps pacing
- [ ] **PHYS-02**: Each of the 12 car bodies has its own pure physics profile (mass, power/drivetrain, grip, drag/downforce, brakes, steering, aero) seeded from today's tune multipliers, producing measurably different acceleration, top speed and cornering while preserving current feel
- [ ] **PHYS-03**: Tyres use slip-based combined grip (slip angle/ratio curves, friction ellipse, load sensitivity, relaxation) with lock-up and wheelspin behaviour, calibrated so keyboard players with assists stay in control
- [ ] **PHYS-07**: Surfaces (road, kerb, run-off, grass, gravel dry/wet, pit lane, bumps) each have distinct grip, drag and roughness effects; gravel slows the car, track-limit status is exposed to HUD/lap logic, and shortcut lap invalidation still rejects cuts
- [ ] **PHYS-08**: Player can set traction control, ABS, steering assist and keyboard pedal modulation, and choose Casual/Standard/Full realism presets; Standard with assists off matches today's feel, settings persist, and assists lock in challenges and career rounds
- [ ] **PHYS-09**: A deterministic physics validation suite runs in CI with bit-reproducible fixed-input traces and numeric tolerances for braking/cornering/top-speed; records and ghosts are tagged with `physicsVersion` so old and new physics results are never silently compared

### Weather, Tyres & Track Evolution

- [ ] **WX-01**: Weather can evolve during a session from a seeded wetness timeline (Clear, Overcast, Light rain, Heavy rain, Drying, Dynamic) with smooth transitions, a weather/forecast HUD readout, and identical results for the same seed
- [ ] **WX-02**: Rain is presented with pooled car spray, cockpit rain and wipers, and wet track/sky reflection upgrades that stay within the adaptive render budget and never rebuild scene objects per frame
- [ ] **WX-04**: Track state evolves continuously: the driven racing line dries first and rubbers in, off-line areas hold water and marbles, heavy rain washes rubber away, and grip comes from one shared wetness/state pipeline
- [ ] **PHYS-04**: Tyres track temperature, pressure and 3-band wear for all five compounds, including aquaplaning on standing water, overheating/wear when the wrong compound is used, and effects on grip; tyre state resets for each session

### Race Weekend

- [ ] **RACE-02**: Race flow includes optional qualifying (short lap/time formats) that sets the grid with a fallback to current rules, standing or rolling starts (formation limiter and pace bar), a cool-down lap, podium ceremony and final classification, while the default race behaves like today
- [ ] **RACE-04**: AI difficulty is a multi-step skill slider (pace, consistency, mistakes, aggression) and AI chooses wet-weather tyres sensibly; an optional local voice spotter uses `speechSynthesis`, is off by default, and stays silent when unavailable
- [ ] **RACE-05**: Timing shows live gaps to the cars ahead and behind at three sector splits per lap, with correct sign and value

### Practice, Telemetry & Sharing

- [ ] **PRACT-01**: Player can record per-lap telemetry (≥20 Hz: time, distance, speed, throttle, brake, steer, gear, surface) and review two-lap traces, a driving-line map and a corner list with minimum speed and time loss
- [ ] **PRACT-02**: Player can export a best-lap ghost to a versioned file and import one back, with validation, size caps and readable errors for corrupt/wrong-version files; existing local ghosts still load
- [ ] **PRACT-04**: Replay covers up to 20 minutes at 10 Hz with free-fly camera, scrub, play/pause and compact storage, within the agreed memory budget; the existing 4-minute replay flow still works
- [ ] **PRACT-05**: Player can share a car setup as a setup sheet, share code or JSON file, with an import preview listing changed fields, car-mismatch clamping notice, clipboard fallback and persistence after apply
- [ ] **CAR-04**: Garage includes a versioned, car-aware setup sheet schema used as the single format for saved, exported and imported setups

### HUD & Accessibility

- [ ] **HUD-01**: HUD is a widget registry with at least 4 layout presets (today's HUD as default) and a live edit mode to drag, resize, toggle and reset widgets with safe-area clamping, persisted per preset, navigable by keyboard/controller, and never leaking input into driving
- [ ] **HUD-04**: Player can opt into protan/deutan/tritan-safe colour-blind palettes that recolour HUD, timing, minimap and share cards with text contrast ≥4.5:1, leaving the default palette unchanged

### Input, Mobile & Platform

- [ ] **CTRL-01**: Every drive/action keyboard binding is remappable with primary and alternate slots, conflict swap, reset to defaults and a WASD/Arrows preset (Esc reserved), persisted, with HUD key hints updated; wheel/gamepad mapping is untouched
- [ ] **CTRL-03**: Touch devices can play on the game page with multi-touch steering plus throttle/brake, optional tilt steering behind a permission prompt, size/position settings and graceful fallback when tilt is denied; controls stay hidden on desktop
- [ ] **PLAT-01**: The app is installable as a PWA and boots offline after the first visit, scoped to `/TRAMAC/` with build-versioned app-shell precache, runtime GLB caching, prod-only service worker registration with test isolation, and an explicit "update ready" prompt instead of silent mid-session swaps
- [ ] **PLAT-03**: Player can pick Low/Medium/High graphics presets (pixel-ratio cap, shadows, antialiasing, scenery density, render-scale floor) plus a `?quality=` override; changes apply without reload and persist, without changing physics or HUD rates

## v2 Requirements

Deferred to future releases. Tracked, not in the current roadmap.

### v1.x — Next Increments (after v1 ships)

- **PHYS-06**: 2026-style active aero, DRS-style zones, slipstream and dirty-air loss
- **WX-03**: Seven times of day, time acceleration and floodlit night running
- **CAR-02**: Animated steering wheel/dashboard, per-car cockpit, shift lights
- **CAR-03**: Richer per-car audio layers (turbo, transmission, shifts, limiter, TC cut, interior/exterior mix)
- **TRK-01**: Alternate circuit layouts (short/alternate variants of existing venues)
- **TRK-03**: Section names, DRS zones, skid marks, trackside TV cameras and richer 3D detail
- **RACE-03**: Pit stops, pit lane limiter, mandatory stops, yellow/blue flags, VSC, wet tyre strategy
- **PRACT-03**: Flashback rewind with lap invalidation
- **HUD-02**: Full camera set (T-Cam, cockpit with mirrors, dash, shoulder, chase presets, trackside TV, free-fly)
- **HUD-03**: Multiple languages including RTL, via an extracted string table
- **CTRL-02**: Gamepad rumble and DualSense WebHID features (adaptive triggers, haptics, lightbar)
- **CTRL-04**: Guided control setup wizard (device detect, steering/pedal calibration)
- **HW-01**: Wheel force feedback via WebHID for supported bases, with graceful fallback
- **PLAT-05**: Player/porting/architecture docs site

### v2+ — Future Consideration

- **PHYS-05**: Full double-wishbone suspension/steering geometry, camber, Ackermann, bump steer, anti-dive/squat
- **CAR-01**: Additional licensed car classes/bodies beyond the 12
- **TRK-02**: Point-to-point hill climbs
- **TRK-04**: Per-class optimal racing lines
- **RACE-01**: Career 2.0 — multiple ladders, promotions, test days, pre-race show
- **MP-01**: Optional private P2P multiplayer rooms (manual/tracked signaling, host-authoritative, ghosted lap 1)
- **ONLINE-01**: Optional leaderboards and driver profiles on a separately deployed backend with local fallback
- **HW-02**: Optional local telemetry bridge (HTTP/WebSocket companion) for dashboards and motion rigs
- **PLAT-04**: Data-only, schema-validated mod packages (no executable code)

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| MP-02 Scheduled open races | Requires always-on matchmaking, moderation and persistent identity; conflicts with the static-first product |
| MP-03 Leagues & broadcast | Live-service operations, referee/spectator tooling — out of scope for a no-backend game |
| ONLINE-02 Accounts & cloud sync | Local driver profile plus exportable ghost/setup/identity files cover identity without an account backend |
| ONLINE-03 Public stats | Needs backend telemetry/analytics; conflicts with the no-tracker static build |
| ONLINE-04 Site catalogues & press pages | Marketing site is separate from the game; README, CREDITS and the v1.x docs cover project info |
| HW-03 Triple screens | Niche hardware with an off-axis viewport renderer/perf overhaul; not worth the core budget |
| HW-04 VR | Niche hardware + renderer/comfort/performance overhaul; revisit only on a dedicated milestone |
| PLAT-02 Desktop & Android wrappers | Store/signing/auto-update burden; installable PWA (PLAT-01) already gives offline, home-screen play |
| Copying LibreCorsa code, assets, sounds or branding | AGPL-3.0 / protected branding; clean-room implementations only, TARMAC stays MIT |
| Copying official F1/FIA data, marks or liveries | Trademark/copyright risk; circuits stay hand-authored approximations with descriptive names |
| Mandatory accounts or a server for core play | Core game must stay playable offline on static GitHub Pages |
| Paid features, crypto, donations | TARMAC is free and non-commercial |
| Full 6-DOF 500 Hz / 2 kHz simulation fidelity | Blows the 60 fps/mobile budget and keyboard playability; PHYS-01/03/04 cover the believable middle ground |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| QUAL-01 | Phase 1 | Complete |
| QUAL-02 | Phase 1 | Complete |
| QUAL-03 | Phase 1 | Complete |
| QUAL-04 | Phase 1 | Complete |
| QUAL-05 | Phase 1 | Complete |
| QUAL-06 | Phase 1 | Complete |
| PHYS-01 | Phase 3 | Pending |
| PHYS-02 | Phase 2 | Pending |
| PHYS-03 | Phase 3 | Pending |
| PHYS-07 | Phase 3 | Pending |
| PHYS-08 | Phase 2 | Pending |
| PHYS-09 | Phase 3 | Pending |
| WX-01 | Phase 4 | Pending |
| WX-02 | Phase 4 | Pending |
| WX-04 | Phase 4 | Pending |
| PHYS-04 | Phase 4 | Pending |
| RACE-02 | Phase 5 | Pending |
| RACE-04 | Phase 5 | Pending |
| RACE-05 | Phase 5 | Pending |
| PRACT-01 | Phase 6 | Pending |
| PRACT-02 | Phase 6 | Pending |
| PRACT-04 | Phase 6 | Pending |
| PRACT-05 | Phase 6 | Pending |
| CAR-04 | Phase 6 | Pending |
| HUD-01 | Phase 7 | Pending |
| HUD-04 | Phase 7 | Pending |
| CTRL-01 | Phase 8 | Pending |
| CTRL-03 | Phase 8 | Pending |
| PLAT-01 | Phase 8 | Pending |
| PLAT-03 | Phase 8 | Pending |

**Coverage:** 30 total / 30 mapped / 0 unmapped ✓

- v1 requirements: 30 total
- Mapped to phases: 30
- Unmapped: 0

---
*Requirements defined: 2026-12-24*
*Last updated: 2026-12-25 — Phase 1 complete (QUAL-01..QUAL-06 verified)*
