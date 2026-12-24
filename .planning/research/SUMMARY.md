# Project Research Summary

**Project:** TARMAC
**Domain:** Brownfield browser racing game (static Three.js + Vite, vanilla ES modules) closing its LibreCorsa feature gap
**Researched:** 2026-12-24
**Confidence:** HIGH (stack, repo-grounded architecture/pitfalls) / MEDIUM-HIGH overall

## Executive Summary

TARMAC is a live, fully static, MIT-licensed Three.js racing game (12 cars, 24 hand-authored circuits, local ghosts, career, LAN phone controller) and this milestone closes its feature gap against LibreCorsa one verified feature per phase. All four research passes agree: extend the existing seams with custom pure-JS modules behind factory adapters (`createX(deps)`), add only a few lazy-loaded dependencies (`trystero`, `fflate`, `vite-plugin-pwa`, WebAuthn helpers for an optional backend), and do not migrate to a framework, physics engine, auth SDK or required server. Two constraints shape every phase: **clean-room only** (LibreCorsa is AGPL-3.0; no code, assets, sounds, track data or branding are copied, TARMAC stays MIT, and `CREDITS.md` including the two CC BY-NC-SA models is preserved) and **static-first** (the GitHub Pages `/TRAMAC/` build must play fully offline with no backend; anything online is optional, lazy-loaded and degrades to local records).

The recommended v1 is **8 phases covering 30 gap IDs**: foundation hardening and CI gates (QUAL-01..06) → assists, presets and per-car profiles (PHYS-02, PHYS-08) → high-rate slip-tyre kernel, surfaces and validation (PHYS-01, PHYS-03, PHYS-07, PHYS-09) → dynamic weather, thermal tyres and track evolution (WX-01, WX-02, WX-04, PHYS-04) → race weekend (RACE-02, RACE-04, RACE-05) → telemetry, ghosts, replay and sharing (PRACT-01, PRACT-02, PRACT-04, PRACT-05, CAR-04) → HUD layouts and colour-blind palettes (HUD-01, HUD-04) → key remapping, on-device touch, PWA and graphics presets (CTRL-01, CTRL-03, PLAT-01, PLAT-03). Fourteen IDs defer to v1.x, nine to v2+, and eight are deliberately out of scope.

The main risks are known and repo-grounded: raising the physics rate against the 10-step cap and linear `nearest()` scans while silently invalidating records (Pitfall 1); full-sim defaults making keyboard play undriveable (Pitfall 2); double-counted wet grip and thermal instability (Pitfall 3); per-frame weather rebuilds (Pitfall 4); silent quota failures and untrusted imports (Pitfalls 5–6); a service worker serving stale builds under `/TRAMAC/` (Pitfall 7); relay, hotkey and gyro regressions (Pitfalls 8–10). Mitigate with Phase 1 foundation/CI gates first, a compatibility `Standard` default and `physicsVersion` record tagging, one grip pipeline, and capability-gated hardware. Open items to validate during planning: the 240–480 Hz substep CPU budget, thermal/wet calibration constants, and PWA update/cache behavior under `/TRAMAC/`.

## Key Findings

### Recommended Stack

Keep the existing core: Vite 8.4.2, Three.js 0.187.0, vanilla ES modules, `playwright-core@1.66.0`, `ws@8.23.2`, and Node 22's built-in `node --test`. No Three.js upgrade is needed (r187 already has `renderer.xr`, `setViewOffset`, `Sky`). Area verdicts: physics, weather, cars, tracks, race logic, telemetry, HUD and input all stay custom; only storage/zip, PWA, P2P signaling and the optional backend add libraries.

**New dependencies (verified against npm registry 2026-12-24):**
- `vite-plugin-pwa@2.0.0` — PWA precache/manifest under `/TRAMAC/` (Workbox 7.4.1, supports Vite `^8.0.0`); shell only, runtime-cache GLBs.
- `fflate@0.8.4` — zip/unzip for bundled ghost/setup exports and data-only mod packages (v2+).
- `trystero@0.27.0` — zero-backend WebRTC room discovery for MP-01 (v2+); lazy dynamic import, raw `RTCDataChannel` data plane.
- Optional only when needed: `idb-keyval@6.3.0`, `uplot@1.6.32`; backend-only `@simplewebauthn/server@14.2.1` / `@simplewebauthn/browser@14.2.0`.

**Do not adopt:** Rapier/cannon-es/ammo.js/planck (no tyre model, WASM weight), `peerjs` (needs a signaling server), Supabase/Firebase/better-auth (pause/quotas/no functions on free tier), `i18next`, `ajv` default codegen (`new Function` breaks strict CSP), Vitest, or any UI framework. Deferred wrappers: Tauri 2.13.1 / Bubblewrap 1.28.1 (PLAT-02 out of scope). **Optional backend when MP/ONLINE start:** Cloudflare Workers + D1 + Durable Objects (SQLite), deployed separately, never bundled; free-tier limits checked (Workers 100k req/day, D1 5M reads/day, DO 100k req/day). Not part of v1.

### Expected Features

**Must have (v1 table stakes):**
- Assists and realism presets (TC, ABS, slip-limited steering assist, keyboard pedal help, Casual/Standard/Full) — keyboard-first players need them.
- Per-car handling, higher-rate load-transfer dynamics and load-sensitive slip tyres — the 12 cars should feel distinct without a 6-DOF rewrite.
- Surface and track-limit consequences (kerbs, run-off, grass, gravel, pit lane, bumps) — running wide must cost time.
- Evolving weather and wet track (seeded wetness continuum, drying/rubbered line, thermal tyres, spray, wipers) — rain must change a run.
- Complete race weekend (qualifying, standing/rolling starts, cool-down, podium, AI skill slider, wet strategy, split gaps).
- Portable ghost files, 20-minute replay with free camera, setup sheets/share codes, telemetry traces and corner analysis.
- Rearrangeable HUD with ≥4 presets plus opt-in colour-blind palettes; remappable keys and phone-only on-device touch/tilt.
- Installable offline PWA and Low/Medium/High graphics presets; no silent failures (focus-aware hotkeys, storage banner, WebGL fallback).

**Should have / differentiators (mostly v1.x):** seeded weather drama, corner coach feeding engineer radio, shareable setups, flashback rewind (PRACT-03), 2026 aero/DRS/dirty air (PHYS-06), pit stops and flags/VSC (RACE-03), WebHID wheel FFB (HW-01), rumble/DualSense (CTRL-02), richer audio/cockpits (CAR-02/03), time of day (WX-03), full camera set (HUD-02), alternate layouts and track detail (TRK-01/03), setup wizard (CTRL-04), i18n (HUD-03), docs (PLAT-05).

**Defer / avoid (anti-features):** no mandatory accounts or server-gated core features; no full 6-DOF 500 Hz 2 kHz model (PHYS-05, v2+); no executable mods (data-only PLAT-04, v2+); no VR, triple screens or desktop/Android wrappers in the core roadmap; no P2P rooms, career ladders, extra cars or online leaderboards before v2+; no scheduled open races or leagues (out of scope along with accounts, public stats, site catalogues).

### Architecture Approach

Keep the hub-and-spoke vanilla app. New rules live in pure domain modules (no `three`, DOM or storage) that `node --test` exercises; Three.js/Web Audio/DOM adapters are created by `createX(deps)` and wired from a thin `src/main.js`. Every boundary crossing (storage keys, files, replay, network, dev snapshot) gets a versioned envelope with a validates-or-defaults decoder. Simulation must be deterministic by fixed tick (seeded RNG, tick-indexed sampling, no `Math.random()`).

**Major components:**
1. **Foundation adapters** — `persistence.js` (`{ok,error}` writes, health events), `settings.js` domain registry, `controller-protocol.js` shared relay constants, `boot-guard.js`, focus guard/action dispatcher in `input.js`, `game-loop.js` extracted only when a phase needs it.
2. **Simulation pure modules** — `physics-assists.js`, `vehicle-model.js` (`car-physics.js` stays a facade), `tyre-model.js`, `surface-model.js`, `weather-state.js`, `race-field.js`, `race-control.js`, `spotter.js`, `track-zones.js`.
3. **Practice/data pure modules** — `telemetry-recorder.js`, `telemetry-analysis.js`, `replay.js` extension, `setup-share.js`, `file-transfer.js`, `mod-packages.js`.
4. **Presentation adapters** — `weather-scene.js`, `hud-view.js` + `hud-layout.js`, `camera-rig.js`, `i18n.js`, extended audio handle.
5. **Optional edges** — `online-client.js` (null provider default), `multiplayer-room.js` + `room-transport.js`, `pwa.js`/service worker.

**Rate ladder:** keep the 120 Hz outer fixed step and 10-step cap; 240–480 Hz inner substeps for the player car only, rivals stay cheap/kinematic; 30 Hz HUD/audio, 20 Hz minimap/ghost, 10 Hz replay. Existing contracts stay intact: localStorage keys, `window.__tarmac` dev hooks (prod-stripped), gyro constants, `SURFACES`/`car-physics` shape, `/TRAMAC/` base, single Vite entry.

### Critical Pitfalls

1. **Higher-rate physics against the step cap and linear track scans** — cache each car's nearest segment and search a local window, micro-benchmark before raising rates, derive lap time from fixed ticks, tag records/ghosts by `physicsVersion`; never compare old records to new physics. Phase 3, gated by Phase 1, rules set in Phase 2.
2. **Full-sim defaults break keyboard drivability and records** — `Standard` must reproduce today's feel; assists are explicit tunables in one handling/condition pipeline, with a Casual preset and keyboard-only acceptance checks. Put the assist/profile layer (Phase 2) before the kernel (Phase 3).
3. **Tyre thermal runaway and double-counted wet grip** — one grip pipeline (`base × weather/tyre × track state × thermal`), one owner per factor, clamped stable integrator, convergence tests, reset track/tyre state per session and never persist it. Phase 4, re-validate in Phase 5.
4. **Per-frame weather rebuilds and visual budget** — interpolate numeric uniforms only; never call `applyWeather` or dispose rivals on transition ticks; pool spray, gate reflections/headlights behind presets; keep time-of-day out of lap timing. Phase 4, presets in Phase 8.
5. **Silent quota failures, unversioned keys, untrusted imports** — central persistence adapter with non-blocking banner, legacy keys readable and migrated lazily, IndexedDB for large blobs, size caps before parse, explicit field allowlists (no deep merge, reject `__proto__`), `textContent` only. Phase 1, then Phases 6–8.

Also route: relay hardening and hotkey/remap/HUD focus (Pitfalls 8, 9 → Phases 1, 7, 8), gyro contract drift (10 → Phase 8), PWA staleness under `/TRAMAC/` (7 → Phase 8, test guard Phase 1), WebHID/FFB/VR portability (11 → Phase 8 touch/tilt; hardware in v1.x), P2P/online client-trust (12 → v2+ with static guarantee enforced from Phase 1), CI browser flakiness (13 → Phase 1 and every phase), scope/refactor/clean-room erosion (14 → every phase).

## Implications for Roadmap

The three inputs reconcile to **8 v1 phases (3–5 plans each) covering all 30 v1 gap IDs**, matching FEATURES' v1 scope with two ordering adjustments from ARCHITECTURE/PITFALLS/LIBRECORSA-GAPS: the assist/profile layer comes **before** the high-rate kernel, and weather state and presentation (WX-02) ship together. ARCHITECTURE's 13 packages collapse into these 8 phases (packages 1–8, trimmed to v1 IDs) plus post-v1 buckets (content, career, platform, P2P, online).

**Disagreement and recommendation (assists vs kernel):** FEATURES orders kernel (PHYS-01/03/07/09) before assists (PHYS-08/02) because TC/ABS consume wheel slip. ARCHITECTURE, PITFALLS and the gap list put assists/per-car profiles first. **Recommendation: Phase 2 = assists, presets and per-car profiles; Phase 3 = kernel.** Rationale: the `Standard` default and `smoke` baselines must be locked before physics changes (Pitfall 2), and the assist shaping layer is the stable API the kernel plugs under. Phase 2 ships steering assist, keyboard pedal modulation, presets and profiles with TC/ABS attached to the current grip limit; final slip-driven TC/ABS calibration lands with the slip kernel in Phase 3 under `PHYS-09` traces.

**Gap disposition (all 61 IDs):**
- **v1 (30):** Phase 1 `QUAL-01..06`; Phase 2 `PHYS-02, PHYS-08`; Phase 3 `PHYS-01, PHYS-03, PHYS-07, PHYS-09`; Phase 4 `WX-01, WX-02, WX-04, PHYS-04`; Phase 5 `RACE-02, RACE-04, RACE-05`; Phase 6 `PRACT-01, PRACT-02, PRACT-04, PRACT-05, CAR-04`; Phase 7 `HUD-01, HUD-04`; Phase 8 `CTRL-01, CTRL-03, PLAT-01, PLAT-03`.
- **v1.x (14):** `PHYS-06, WX-03, CAR-02, CAR-03, TRK-01, TRK-03, RACE-03, PRACT-03, HUD-02, HUD-03, CTRL-02, CTRL-04, HW-01, PLAT-05`.
- **v2+ (9):** `PHYS-05, CAR-01, TRK-02, TRK-04, RACE-01, MP-01, ONLINE-01, HW-02, PLAT-04`.
- **Out of scope (8):** `MP-02, MP-03, ONLINE-02, ONLINE-03, ONLINE-04, HW-03, HW-04, PLAT-02`.

### Phase 1: Foundation — Trust, Focus & CI Gates
**Rationale:** Every later phase builds on focus-safe input, versioned persistence/settings, a hardened relay protocol and browser CI gates; shipping these first stops the known input/storage/relay bugs multiplying into remap, HUD editor and new persisted data.
**Delivers:** Focus guard + action dispatcher in `src/input.js`; `persistence.js` versioned envelopes with `{ok,error}`, lazy migrations, storage-health events and a non-blocking failure banner; `settings.js` registry; shared `controller-protocol.js` with relay fixes (400 on malformed URL, separator-safe containment, room regex parity, Origin + pairing token, trimmed `/api/info`, rate limits); `boot-guard.js` WebGL-unavailable screen and context-loss recovery; CI browser job on Playwright Chromium (trimmed PR suite, full suites scheduled), baseline benchmarks, bounded GLB/track caches.
**Addresses:** QUAL-01, QUAL-02, QUAL-03, QUAL-04, QUAL-05, QUAL-06
**Uses:** Node 22 `node --test`, existing `playwright-core@1.66.0`, existing `ws`; no new runtime dependencies.
**Implements:** `persistence.js`, `settings.js`, `controller-protocol.js`, `boot-guard.js`, `input.js` focus guard, `game-loop.js` extraction deferred until needed.
**Avoids:** Pitfalls 5, 6 (hygiene), 8, 9, 13, 14; sets the CI/test-isolation guard that protects Pitfall 7 later.
**Suggested plans:** 5 · **Research flag:** Standard patterns — skip research-phase.

### Phase 2: Assists, Realism Presets & Per-Car Profiles
**Rationale:** Recommended before the kernel (swapping FEATURES phases 2 and 3) so the default `Standard` feel and `smoke` baselines are fixed before physics changes; the pure assist shaping layer becomes the API under which the new kernel and per-car data plug.
**Delivers:** `src/physics-assists.js` with TC, ABS, slip-limited steering assist (keyboard/gamepad only), keyboard pedal modulation, Casual/Standard/Full presets; 12 pure per-car physics profiles (mass, power, drivetrain, grip, drag, downforce, brakes, steering, aero) seeded from today's tune multipliers; persisted `tarmac.settings.assists`; baseline regression fixtures; assists locked during challenges/career rounds.
**Addresses:** PHYS-02, PHYS-08
**Uses:** Pure JS over existing `car-physics.js`, `settings.js` domain; no new dependencies.
**Implements:** `physics-assists.js`, per-car profile data in `vehicle-model.js` data layer, `settings.js` domain.
**Avoids:** Pitfalls 2, 14; sets timing ground rules for Pitfall 1.
**Suggested plans:** 3 · **Research flag:** Standard patterns — skip research-phase.

### Phase 3: High-Rate Dynamics Kernel, Slip Tyres, Surfaces & Validation
**Rationale:** Highest-risk core and prerequisite for thermal tyres, weather grip, FFB torque and any netcode; ships after the assist/profile contract (Phase 2) and the CI baseline (Phase 1).
**Delivers:** `src/vehicle-model.js` pure kernel with 240–480 Hz inner substeps inside the unchanged 120 Hz outer loop; Pacejka-style slip curves, friction ellipse, load sensitivity, relaxation; 4-corner load transfer; final slip-driven TC/ABS calibration; `src/surface-model.js` table (road, kerb, sausage kerb, run-off, grass, gravel dry/wet, pit lane, bumps) and track-limit status; `scripts/physics-check.mjs` deterministic trace suite with numeric tolerances; per-car segment hint/local-window `nearest()` and `physicsVersion` tagging; `car-physics.js` remains a facade.
**Addresses:** PHYS-01, PHYS-03, PHYS-07, PHYS-09
**Uses:** No new dependencies; Node micro-benchmark; existing `scripts/smoke.mjs` baselines kept.
**Implements:** `vehicle-model.js`, `tyre-model.js` slip layer, `surface-model.js`, minimal `track-zones.js` surface/limit metadata.
**Avoids:** Pitfalls 1, 2 (protect), 14; zero per-substep allocation.
**Suggested plans:** 5 · **Research flag:** NEEDS RESEARCH — substep CPU budget is unbenchmarked (MEDIUM confidence); profile per-step cost and segment-hint lookup on target hardware before fixing step rate, and validate tyre curve parameters via deterministic fixtures.

### Phase 4: Dynamic Weather, Thermal Tyres & Track Evolution
**Rationale:** Depends on the slip/load/tyre hooks from Phase 3 and settings from Phase 1; keeping state, tyres and presentation in one vertical slice avoids two wet-grip owners (Pitfall 3) and per-frame rebuilds (Pitfall 4). Time-of-day (WX-03) is deferred to v1.x.
**Delivers:** `src/weather-state.js` seeded wetness continuum with Clear/Overcast/Light rain/Heavy rain/Drying/Dynamic transitions; track wetness grid with drying racing line and rubbering; `tyre-model.js` 3-strip temperature/pressure/wear and aquaplaning for five compounds; single grip pipeline (`base × weather/tyre × track state × thermal`); `src/weather-scene.js` extracted from `applyWeatherScene()` applying numeric uniforms only; pooled spray, cockpit rain, wipers; HUD/menu weather and forecast display; legacy `weather.js` tables kept as compatibility wrappers.
**Addresses:** WX-01, WX-02, WX-04, PHYS-04
**Uses:** Three.js r187 `Sky`, fog, lights and PMREM env map; native JS; no new dependencies.
**Implements:** `weather-state.js`, `tyre-model.js` thermal layer, `weather-scene.js`, track drying/rubber state.
**Avoids:** Pitfalls 3, 4, 1 (render budget), 14.
**Suggested plans:** 5 · **Research flag:** NEEDS RESEARCH — thermal integrator stability, wet/drying-line calibration and low-end visual budget need numerical/validation spikes; no reference data may be copied (clean-room).

### Phase 5: Race Weekend
**Rationale:** Needs the deterministic kernel/events (Phase 3) and wet tyre state/AI wet strategy (Phase 4); turns the 3-lap grid race into a full weekend while extracting pure race logic that later pit/flag and multiplayer phases reuse.
**Delivers:** `src/race-field.js` pure extraction from `rivals.js` (meshes stay in the adapter); `src/race-control.js` session state machine; qualifying (1 lap / 3 / 5 min) sets grid with session-order fallback; standing and rolling starts with formation limiter and pace bar; cool-down lap, podium, classification; ~10-step AI skill slider controlling pace/consistency/mistakes/aggression plus wet-compound choice; sector split gaps at three boundaries; `src/spotter.js` optional local `speechSynthesis` spotter, off by default.
**Addresses:** RACE-02, RACE-04, RACE-05
**Uses:** `speechSynthesis` (built in), no new dependencies.
**Implements:** `race-field.js`, `race-control.js`, `spotter.js`, `track-zones.js` sector boundaries.
**Avoids:** Pitfalls 3 (re-validate), 1 (baselines), 14; keeps pit stops/flags (RACE-03) and MP out of scope.
**Suggested plans:** 4 · **Research flag:** Standard patterns — skip research-phase.

### Phase 6: Practice, Telemetry & Sharing
**Rationale:** Needs the deterministic tick kernel (Phase 3), race events/zones (Phase 5) and the file/persistence adapters (Phase 1); all static-friendly and high player value for hot-lappers. Flashback (PRACT-03) is deferred to v1.x.
**Delivers:** `src/telemetry-recorder.js` tick-indexed typed-array ring buffers; `src/telemetry-analysis.js` traces, driving-line map, corner list with min speed and time loss; Canvas 2D two-lap trace comparison; ghost export/import wrapping existing `encodeGhost` v1 in a `tarmac.ghost` file envelope (versioned, size-capped, re-validated, invalid laps flagged); 20-minute replay at 10 Hz with free-fly camera on compact arrays stored in IndexedDB; `src/setup-share.js` setup sheets, share codes and JSON with preview and car-mismatch clamp; `src/file-transfer.js`; setup schema shared with CAR-04; import hardening.
**Addresses:** PRACT-01, PRACT-02, PRACT-04, PRACT-05, CAR-04
**Uses:** Native `CompressionStream("gzip")`, IndexedDB, Canvas 2D, `fflate@0.8.4` for bundled archives; `uplot`/`idb-keyval` optional only if needed.
**Implements:** `telemetry-recorder.js`, `telemetry-analysis.js`, `replay.js` extension, `setup-share.js`, `file-transfer.js`.
**Avoids:** Pitfalls 5, 6, 14, 1 (legacy ghosts decode as v1); Pitfall 3 state reset.
**Suggested plans:** 4–5 · **Research flag:** Standard patterns — skip research-phase; spike 20-min replay memory during planning.

### Phase 7: HUD Layouts & Accessibility
**Rationale:** Needs new widget data from Phases 5–6 and settings/persistence from Phase 1; the HUD must become a widget registry before camera-aware widgets, i18n, palettes or the setup wizard can be added. Cameras and i18n (HUD-02/03) are v1.x.
**Delivers:** `src/hud-layout.js` pure widget registry, ≥4 layout presets with today's HUD as default, edit operations and viewport/safe-area clamping; `src/hud-view.js` DOM adapter applying CSS custom properties/classes with 30 Hz visible-only updates; live editor from pause/menu using Pointer Events/pointer capture (not pointer lock), Done/Cancel, Escape precedence and focus guard; `tarmac.settings.hud`; opt-in protan/deutan/tritan colour-blind palettes via CSS variables, default palette unchanged.
**Addresses:** HUD-01, HUD-04
**Uses:** Vanilla DOM, CSS custom properties, Pointer Events; no UI framework.
**Implements:** `hud-layout.js`, `hud-view.js`, `settings.js` HUD domain.
**Avoids:** Pitfalls 5, 9, 14 (keep literal default RGBs/selectors green; no one-pass i18n sweep).
**Suggested plans:** 3 · **Research flag:** Standard patterns — skip research-phase.

### Phase 8: Input, Mobile & Platform
**Rationale:** Last v1 phase: remapping depends on the focus guard (Phase 1) and HUD key hints (Phase 7); PWA needs stable hashed assets, so it lands after feature churn stops. Completes control access and installability with no backend.
**Delivers:** `src/keybindings.js` pure remap table (`KeyboardEvent.code`, primary/alternate slots, conflict swap, reset, WASD/Arrows preset, reserved Escape, `tarmac.settings.keybindings`, key hints updated); `src/touch-controls.js` on-device steering/throttle/brake with optional tilt permission prompt, multi-touch, size/position settings, touch devices only; `vite-plugin-pwa@2.0.0` with `/TRAMAC/` scope, build-versioned shell precache, runtime GLB caching, "update ready" prompt, prod-only registration and test-isolation guard; `tarmac.settings.graphics` Low/Medium/High presets mapping pixel-ratio cap, shadows, AA, scenery density and render-scale floor plus `?quality=`; physics/HUD rates unchanged.
**Addresses:** CTRL-01, CTRL-03, PLAT-01, PLAT-03
**Uses:** `vite-plugin-pwa@2.0.0` (Workbox 7.4.1), browser Pointer/Touch/DeviceOrientation APIs, no other new dependencies.
**Implements:** `keybindings.js`, `input.js` refactor, `touch-controls.js`, `pwa.js` + manifest/service worker, `settings.js` graphics domain.
**Avoids:** Pitfalls 7, 9, 10, 11, 13, 14; leaves `remote.js`/gyro path and `tarmac.controls` untouched.
**Suggested plans:** 4 · **Research flag:** NEEDS RESEARCH — PWA update/caching under `/TRAMAC/` with Vite 8 and Playwright test isolation, plus mobile touch/tilt permission quirks, need a focused research pass before planning.

### Phase Ordering Rationale

- **Foundation first:** QUAL-05 gates every phase; QUAL-01 → CTRL-01 → CTRL-04; persistence/settings (Phase 1) precede every domain that persists (Phases 2, 6, 7, 8).
- **Dynamics chain:** Phase 2 assists/profile contract → Phase 3 kernel (`PHYS-01 → PHYS-03 → PHYS-04`, `PHYS-01/03 → PHYS-07`, `PHYS-03 → PHYS-08` calibration, `PHYS-01/03/04 → PHYS-09`); `WX-01 ↔ PHYS-04 ↔ WX-04` share one wetness field and grip pipeline; `PHYS-07 → PHYS-04` and RACE-03 (v1.x).
- **Weather before race weekend:** AI wet strategy and wet tyre choice (`RACE-04`) consume Phase 4 state; `RACE-04 → RACE-02 → RACE-03 (v1.x) → RACE-01 (v2+)`; `RACE-05` only needs three sector boundaries.
- **Practice after events:** Phase 3 + Phase 5 → Phase 6; `PRACT-01 → PRACT-02/PRACT-03/HW-02/ONLINE-01`; `CAR-04 = PRACT-05` (one setup schema and export path).
- **HUD registry before extensions:** `HUD-01 → HUD-02/HUD-03/HUD-04/CTRL-04`; camera-rig extraction precedes HUD-02, triple-screen and VR.
- **Platform/posts last:** `PLAT-01 → CTRL-03` home-screen behavior and `PLAT-02` (v1.x/out); PWA after build hashing is stable; `PLAT-03` never changes physics step or lap validity; post-v1 content/mod packages need bounded caches and pure data splits first; MP-01/ONLINE need pure `race-field`/`race-control` and deterministic ticks.

### Research Flags

Phases likely needing deeper research during planning:
- **Phase 3:** unbenchmarked 240–480 Hz substep CPU budget and segment-hint scan; fix rates only after profiling.
- **Phase 4:** thermal tyre integration stability, drying-line/rubber calibration (clean-room) and low-end visual budget for weather effects.
- **Phase 8:** service-worker lifecycle/update strategy under `/TRAMAC/` base with Vite 8 and headless test isolation; touch/tilt permission behavior on mobile browsers.

Phases with standard patterns (skip research-phase):
- **Phase 1:** repo-grounded hardening, storage adapter, relay fixes and CI browser install are well-documented patterns.
- **Phase 2:** pure assist shaping and profile data with baseline fixtures.
- **Phase 5:** state machines, AI sliders and `speechSynthesis` are established patterns.
- **Phase 6:** versioned file codecs, IndexedDB and typed-array telemetry are well-documented (spike memory budget during planning).
- **Phase 7:** DOM/CSS-variable layouts, widget registry and Pointer Events editor.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | All versions, licences and peer engines checked against npm registry 2026-12-24; Cloudflare/Steam/WebHID docs checked. Hardware/WebXR edges MEDIUM/LOW. |
| Features | MEDIUM-HIGH | LibreCorsa scope and behaviour from official docs (HIGH); TARMAC fit from repo docs (HIGH); browser-racing comparator rows are product-level knowledge only (LOW-MEDIUM). |
| Architecture | HIGH (MEDIUM for substep perf budget and Cloudflare backend) | Every existing seam verified in `src/` (HIGH); new module boundaries sound in direction, naming/timing MEDIUM until phase tests run; 480 Hz cost unbenchmarked. |
| Pitfalls | HIGH repo-grounded / MEDIUM for browser-API support claims | Pitfalls verified against repo code, tests and CONCERNS.md (HIGH); WebHID/WebRTC/WebXR/PWA claims from training knowledge as MDN timed out — re-verify per phase. |

**Overall confidence:** MEDIUM-HIGH

### Gaps to Address

- **Substep perf budget:** 240–480 Hz player kernel cost is unmeasured; profile per-step CPU and local-window `nearest()` in Phase 3 before committing rates, with fallback to fewer substeps (never raising the outer step cap).
- **Tyre/weather calibration:** thermal, aquaplaning and drying-line constants have no reference dataset and must not be copied; derive from acceptance bounds, convergence tests and clean-room tuning.
- **PWA under `/TRAMAC/`:** Workbox config with the single Vite entry, update prompt UX and Playwright isolation are unspiked; resolve in Phase 8 research.
- **20-minute replay memory:** compact typed-array budget on low-end/mobile is unverified; spike during Phase 6 planning and keep large blobs in IndexedDB.
- **Browser/hardware portability:** touch/tilt permissions, Gamepad rumble, WebHID FFB/DualSense and WebXR support vary and are mostly v1.x/out of scope; feature-detect and re-verify before promising any platform.
- **Optional backend:** Cloudflare free-tier fit for MP-01/ONLINE (v2+) is unproven; keep the null-provider port and zero boot-time off-base requests so play never depends on it.
- **Licensing hygiene:** clean-room notes, `CREDITS.md` (including CC BY-NC-SA models) and no LibreCorsa assets/code need an audit point in Phase 1 and each content phase.

## Sources

### Primary (HIGH confidence)
- Repo code and docs (`src/main.js`, `src/car-physics.js`, `src/input.js`, `src/remote.js`, `src/weather.js`, `src/track.js`, `scripts/controller-server.mjs`, `.planning/codebase/*`, `.planning/PROJECT.md`, `.planning/research/LIBRECORSA-GAPS.md`) — verified 2026-12-24.
- npm registry metadata — versions, licences, engines, peer dependencies for `trystero`, `fflate`, `vite-plugin-pwa`, `workbox-build`, `idb-keyval`, `uplot`, `three`, `@simplewebauthn/*`, and rejected packages.
- Cloudflare docs — Workers, D1 and Durable Objects pricing/limits; Steamworks OpenID 2.0 docs; caniuse WebHID; web.dev service-worker lifecycle.

### Secondary (MEDIUM confidence)
- LibreCorsa official docs (`https://docs.librecorsa.org/`) — feature descriptions only, paraphrased clean-room; no source, assets or branding consulted.
- Trystero 0.27.0 README/signaling docs; WebXR browser/device matrices; LibreCorsa controls/wheel support page (capability reference only).

### Tertiary (LOW confidence)
- Browser-API support details not re-verified this session (WebHID inside Tauri WebView2, WebSerial, DualSense report semantics, Gamepad `vibrationActuator` per browser) — re-check at phase research.
- Slow Roads / PolyTrack comparator positioning — product-level knowledge, not verified.

---
*Research completed: 2026-12-24*
*Ready for roadmap: yes*
