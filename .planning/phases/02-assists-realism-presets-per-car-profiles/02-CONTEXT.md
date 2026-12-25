---
phase: 2
slug: assists-realism-presets-per-car-profiles
status: ready
requirements:
  - PHYS-02
  - PHYS-08
---

# Phase 2: Assists, Realism Presets & Per-Car Profiles - Context

**Gathered:** 2026-12-25
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver PHYS-02 and PHYS-08 only: pure per-car physics profiles for the 12 existing cars and tunable traction control, ABS, steering assist and keyboard pedal modulation behind Casual/Standard/Full realism presets.

1. Pure `src/assists.js`: four assist channels, three presets and strict decode/encode/sanitize helpers with lock rules for challenge/career modes.
2. Pure `src/car-profiles.js`: deterministic profile table for all 12 cars seeded from today's tune multipliers, procedural fallback, validation and normalized factors.
3. Extend `src/car-physics.js` with an additive options path (`stepCar(..., options)`) for per-profile longitudinal/lateral/aero/drag/steering/brake behaviour, TC/ABS cut, steering assist and keyboard pedal ramp; the legacy no-options path stays bit-identical for `smoke`/`bench`.
4. Wire realism/assists persistence, TUNE panel controls, lock behaviour, weather severity/wear scaling and dev hooks into `src/main.js`, `src/weather.js`, `src/input.js`, `index.html` and `src/style.css`.
5. Pure `node:test` coverage plus Phase 2 browser assertions in existing `scripts/features-check.mjs`.

**Out of this phase:** higher-rate physics kernels/slip tyres/surfaces (Phase 3), dynamic weather/thermal tyres/track evolution (Phase 4), new UI layouts or redesigns, new runtime dependencies, changes to remote/gyro input paths, 12-car/24-circuit content changes, or any external/network/backend behavior.
</domain>

<decisions>
## Implementation Decisions

### Assists model (PHYS-08)
- **D-01:** Channels are `tc`, `abs`, `steering`, `pedals`, each normalised 0..1, stored in `tarmac.assists` as JSON with key order `tc,abs,steering,pedals`. `tarmac.realism` stores a plain preset id string.
- **D-02:** Presets in order `casual`, `standard`, `full`:
  - `casual`: assists `{tc:0.82,abs:0.82,steering:0.65,pedals:0.7}`, `wearScale:0.65`, `weatherSeverity:0.7`, `thermalScale:0.65`
  - `standard` (default): assists all `0`, `wearScale:1`, `weatherSeverity:1`, `thermalScale:1`
  - `full`: assists all `0`, `wearScale:1.25`, `weatherSeverity:1.2`, `thermalScale:1.25`
- **D-03:** Decoding and sanitising are strict and never throw: plain-string preset ids only (invalid → `standard`); assist values must be finite numeric/0..1 after clamping, non-numeric/null/boolean/empty/object values fall back to the supplied preset defaults, absent/invalid stored assist blobs fall back to current preset defaults (and Standard zeros with no fallback). Encoding always emits the four keys in fixed order.
- **D-04:** Preset selection applies its four assist defaults and persists preset id + assists, resets handling/weather UI. Independent sliders tweak only their assist and persist, leaving the realism preset id unchanged. Settings lock during `challenge` and `career` modes; both dev-hook setters reject locked writes; UI buttons/sliders disable with `aria-pressed`/values kept in sync. Free `hotlap`/`race` sessions remain editable.

### Per-car profiles (PHYS-02)
- **D-05:** Pure `src/car-profiles.js` (no `car-model.js`/DOM/Three imports) owns the 12-profile table keyed by `CAR_ORDER` ids and a procedural fallback profile. `profileFor(id)` returns the table entry or `PROCEDURAL_PROFILE` for unknown/null; `resolveProfile(input)` accepts an id, full/partial object, maps null/false/unknown to `f26`, and validates every numeric field as positive finite with `f26` per-field fallback plus drivetrain in `RWD|AWD|FWD`.
- **D-06:** Normalised factors around `f26` (whose factors are all exactly `1`): mass acceleration `(798/mass)^0.3`, power `(power/1.12)^0.35`, grip `(grip/1.18)^0.35`, steering `(steering/1.12)^0.5`, drag `drag/0.86`, brakes `massAccel*(brakes/1.15)^0.35`, acceleration factor `massAccel*powerFactor`, drivetrain traction limits (RWD `1`, AWD `1.18`, FWD `0.92`), and speed-ramped aero grip `1+(downforce-1)*0.18*ramp+(aero-1)*0.12*ramp` with `ramp=clamp((|speed|-12)/(60-12),0,1)`.
- **D-07:** Profile table calibrated values (adjusted from class-handling seeds so all 12 profiles produce clearly distinct deterministic 5 s acceleration, top speed and 100 km/h cornering radius; tests lock these values):
  - `f26`: `{798,1.12,RWD,1.18,0.86,1.00,1.15,1.12,1.00}`
  - `f25`: `{745,1.10,RWD,1.15,0.90,0.96,1.12,1.08,0.98}`
  - `lmdh`: `{1030,1.15,AWD,1.10,0.76,1.25,1.10,1.02,1.12}`
  - `bmw`: `{1320,1.03,RWD,1.05,0.93,1.10,1.05,1.07,1.04}`
  - `amg`: `{1345,0.99,RWD,1.06,0.96,1.08,1.04,0.98,1.02}`
  - `porsche`: `{1450,1.00,RWD,1.10,0.97,1.16,1.08,1.05,1.08}`
  - `ferrari`: `{1290,1.06,RWD,1.04,1.06,1.12,1.06,1.00,1.06}`
  - `supercar`: `{1420,1.16,RWD,1.06,0.92,1.15,1.03,0.96,1.05}`
  - `electricgt`: `{1850,1.10,AWD,0.98,1.11,0.88,1.00,0.92,0.94}`
  - `muscle`: `{1620,1.05,RWD,0.84,1.18,0.72,0.90,0.82,0.88}`
  - `omni`: `{940,0.62,FWD,0.62,1.24,0.45,0.70,0.80,0.72}`
  - `coupe`: `{1240,0.92,RWD,0.92,1.12,0.90,0.92,0.94,0.92}`
  Fields are `{mass, power, drivetrain, grip, drag, downforce, brakes, steering, aero}`.

### Gameplay physics integration
- **D-08:** `stepCar(state, input, dt, surface, tuning, options=null)` keeps the existing five-argument path bit-identical. Only an options object `{profile, assists}` runs the profile/TC/ABS/steering-assist/pedal model. `tuning`/handling keeps exactly four keys `{power,grip,brakes,steering}`.
- **D-09:** Longitudinal options model: throttle demand `appliedThrottle*CAR.engineAccel*power*surface.engine*fade*accelFactor`; traction limit `surface.maxLat*0.5*gripScale*profileGripFactor*aeroGrip*drivetrainTraction`; brake demand `appliedBrake*CAR.brakeDecel*brakes*brakeFactor`; brake limit `surface.maxLat*0.9*gripScale*profileGripFactor*aeroGrip`. When demand exceeds limit: `excess=demand-limit`, `cut=excess*assist`, `remaining=excess-cut`, `applied=limit-remaining*loss` (wheelspin loss `0.45`, lockup loss `0.35`), `wheelSlip`/`lockup = remaining/max(demand,1e-6)`, `tcCut`/`absCut = cut`; when under limit applied=demand and metrics zero. Reverse braking multiplies by `brakeFactor` and clears lockup metrics.
- **D-10:** Lateral options model multiplies grip exponential and force cap by `gripMul = profileGripFactor*aeroGripFactor(speed)` while keeping handbrake scaling. Steering options model uses `steerUnit = CAR.maxSteer*sqrt(steering)*steeringFactor/(1+CAR.steerFalloff*|vF|)`; steering assist applies only when `assists.steering>0 && input.steerAnalog` is falsy: lateral grip limit `surface.maxLat*gripScale*profileGripFactor*aeroGrip`, `maxAngle=atan(gripLimitLat*0.92*CAR.wheelbase/max(vF²,1))`, `maxSteer=min(1,maxAngle/steerUnit)`, `limited=clamp(state.steer,-maxSteer,maxSteer)`, `slip=vR/max(|vF|,6)`, `slipRamp=clamp((|slip|-0.01)/0.18,0,1)`, `correction=-clamp(slip*1.8,-1,1)*assists.steering*0.4*slipRamp`, `effectiveSteer=clamp(limited+correction,-1,1)`. Telemetry: `steerAssist=|effectiveSteer-state.steer|`, `steerAssistActive=steerAssist>1e-9`; zero/false when disabled or analog.
- **D-11:** Keyboard pedal modulation applies only in the options path when `assists.pedals>0 && input.keyboard`; rate `2.5+3.5*assists.pedals`. Keyboard-held throttle/brake ramps `pedalThrottle`/`pedalBrake` toward raw input via `approach(..., rate*dt)` and sets `pedalThrottleKey`/`pedalBrakeKey`; non-keyboard raw input while key flag not active sets direct value and clears flag; released key ramps toward zero then clears flag; otherwise direct raw. Assist `0`/missing metadata sets direct raw and flags false. `src/input.js` adds only `keyboard:{throttle,brake,steer}` metadata to merged polling output; remote/gyro/pad mapping is untouched.
- **D-12:** `createCarState` adds zeroed telemetry fields (`wheelSlip`, `lockup`, `tcCut`, `absCut`, `steerAssist`, `steerAssistActive`, `pedalThrottle`, `pedalBrake`, `pedalThrottleKey`, `pedalBrakeKey`). `resetAssistTelemetry(state)` clears them and is called from `resetCar`, `placeOnGrid`, `parkAt`, `armLap` and `armRivalClash`. `simulate` passes `{profile: profileFor(carModel.id), assists}` into `stepCar`.

### Presets, weather scaling & persistence (PHYS-08)
- **D-13:** `conditionFactors(weatherId, tyreId, wear=0, severity=1)` returns the exact legacy object for `severity===1` (or invalid/default). For other severities it scales only `grip`, `power`, `brakes` and `steering` via `1-(1-base)*severity` (clamping severity sensibly), leaving `tyreGrip`, `gripRatio` and `wearPerLap` untouched. `main.js` passes the active preset's `weatherSeverity`, scales `wearPerLap = factors.wearPerLap * preset.wearScale`, and exposes `thermalScale` for future phases without applying extra physics.
- **D-14:** State loads `realismId = decodeRealismPreset(readRaw("tarmac.realism"))`, `assists = decodeAssists(readRaw("tarmac.assists"), assistsForPreset(realismId))`. `setAssist(key,value)` / `setAssistPreset(id)` reject locked modes, unknown keys/presets and non-finite/null/boolean/empty values, clamp 0..1, persist `tarmac.assists` / `tarmac.realism`, and keep UI synced. Preset changes also run `applyHandling` and `syncConditionControls`.
- **D-15:** Dev hook additions are additive only: `assists` copy, `assistPreset` id, `assistPresets` copies, `assistsLocked`, `realism` copy, `setAssist`, `setAssistPreset`, `carProfile` copy; `weatherInfo` adds `realism`; `snapshot` adds `assists`/`realism` without changing existing fields/values, keeping Standard default outputs byte-compatible for existing checks.

### UI & compatibility
- **D-16:** Add an additive `ASSISTS & REALISM` `<em>03</em>` control block after SETUP in the TUNE panel: `#realism-picker.realism-grid` with three `[data-realism="casual|standard|full"]` buttons; `#assist-tc`, `#assist-abs`, `#assist-steering`, `#assist-pedals` range inputs (0..100, step 1) with outputs `#assist-tc-value` etc.; `#assist-hint.panel-hint`. Minimal CSS only (`.realism-grid` 3 columns, disabled states) and no layout redesign; existing tabs, selectors, counts and labels unchanged.
- **D-17:** `syncAssistControls()` toggles active/`aria-pressed`/disabled on preset/assist controls, sets values/output percentages and locked-vs-free hint, and is invoked from `syncConditionControls` and setters (reached at boot via `updateModeUi`/`updateMenuInfo`). Slider listeners call `setAssist`, preset buttons call `setAssistPreset`.
- **D-18:** Additive only: preserve 12 cars, 24 circuits, existing `tarmac.*` keys/formats, `window.__tarmac` hooks, npm scripts, `/TRAMAC/` deploy, four runtime dependencies, legacy `tarmac.custom.<carId>` saves (unknown/missing fields load today's defaults), clean-room MIT constraints and the phone gyro/remote contract.
</decisions>

<canonical_refs>
- `.planning/ROADMAP.md` — Phase 2 goal, requirements PHYS-02/PHYS-08, success criteria.
- `.planning/REQUIREMENTS.md` — PHYS-02/PHYS-08 text and clean-room/out-of-scope boundaries.
- `.planning/phases/01-foundation-trust-focus-ci-gates/01-VERIFICATION.md` — verified baseline and gate commands.
- `src/car-physics.js` — legacy arcade model contract.
- `src/customization.js` — 12 class handling multipliers and legacy custom save schema.
- `src/weather.js` — condition factors and weather/tyre pipeline.
- `src/input.js` — merged keyboard/pad/remote/gyro input contract.
- `src/main.js` — mode lifecycle, UI sync, dev hooks, resets and simulate loop.
- `scripts/smoke.mjs`, `scripts/bench.mjs` — legacy feel/benchmark tolerances that must stay green.
- `scripts/features-check.mjs` — existing browser assertions that must stay green with additive Phase 2 coverage.
</canonical_refs>

<threat_model>
| ID | Threat | Mitigation |
|----|--------|------------|
| T-02-01 | Tampered/malformed `tarmac.assists`/`tarmac.realism` storage breaks boot or injects unbounded values | Pure strict decoders with try/catch, finite-number checks, 0..1 clamping, fixed key order and safe fallbacks |
| T-02-02 | Players edit assists during locked challenge/career events | `assistsLockedForMode` checked in both setters (reject without mutation/persist), UI disabled/aria-pressed sync, browser assertions |
| T-02-03 | Steering assist or pedal ramp affects analog wheel/stick/phone/gyro input | Gate steering assist on `!input.steerAnalog` and pedal ramp on `input.keyboard`; input.js adds metadata only; `test:controls` gyro/remote untouched |
| T-02-04 | Legacy physics or existing UI tests regress | Options-only new model; legacy path unchanged; `f26` profile factors exact 1; Standard assists 0; all Phase 1 gates stay green |
| T-02-05 | Unknown/procedural car or old custom saves break | Procedural profile fallback, per-field f26 validation, no changes to `loadCustom`/`saveCustom` schema |
| T-02-06 | Weather severity changes existing condition-factor expectations | Exact legacy return for `severity===1`; severity modifies only four factors; Standard default uses 1 |
</threat_model>
