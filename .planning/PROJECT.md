# TARMAC

## What This Is

TARMAC is a browser racing game built to ship: pick one of 12 licensed car bodies in a paint/tune studio, drive 24 hand-authored 2026 Grand Prix circuits at their real lap lengths, and race with F1-style weather and tyres, named rivals, team radio, seeded challenges and a 24-round career. It is a fully static Three.js + Vite app (MIT code) with a local phone-controller companion and no backend.

We are now closing TARMAC's feature gap with [LibreCorsa](https://librecorsa.org/) one missing feature at a time, keeping everything that already works. The full comparison lives in `.planning/research/LIBRECORSA-GAPS.md`.

## Core Value

Close TARMAC's feature gap with LibreCorsa one verified feature at a time without breaking the existing game, its static deployment, or its phone controller.

## Requirements

### Validated

- ✓ 12 GLB car bodies with paint/tune studio (3 paint zones, 4 finishes, glass tint, rims/calipers, wheel size, ride height, power/grip/brake/steering tune, 5 livery presets, per-car persistence) — existing
- ✓ 24 hand-authored 2026 Grand Prix circuits at exact official lap lengths, procedural scenery, furniture, pit complex, grandstands and start gantry — existing
- ✓ Four fixed weather states (clear, overcast, light rain, heavy rain) and five tyre compounds (soft/medium/hard/intermediate/wet) with wet grip, wear and condition factors — existing
- ✓ Driver profile and helmet studio, 11 named rivals across 11 teams, deterministic engineer/rival radio, 24-round career with points, rivalries, objectives, contracts and multi-season persistence — existing
- ✓ Ghost car (local best lap, 20 Hz), live delta, bronze/silver/gold medals, seeded daily and weekly challenges, share cards (PNG/Web Share), local best-lap records — existing
- ✓ 12-car, 3-lap AI race with three difficulty levels, grid start, contact damage/retirement, rain pace, results; hotlap mode; 4-minute replay; photo mode — existing
- ✓ Distance-based lap validation, wall/pit collisions, three driving cameras, HUD with timing tower/rev LEDs/damage, fully synthesized audio, pause/reset flows — existing
- ✓ Keyboard, wheel/gamepad auto-detection with remappable axes/buttons and pedal calibration, LAN phone controller (QR pairing, touch steering, gyro steering with predictive lead, haptics, telemetry, commands) — existing
- ✓ Static Vite build to GitHub Pages (`/TRAMAC/`) with CI (smoke + build), deploy workflow, and Node/Playwright verification suites (`smoke`, `capture`, `test:controls`, `test:features`, `check:prod`, `diag`) — existing
- ✓ Phone controller gyro mapping and predictive lead (`GYRO_LOCK` 30°, deadzone 0.04, sensitivity 0.5–2.0, static `0.583`/`0.479`, lead only while moving) — existing, must not regress
- ✓ GSD codebase map (`.planning/codebase/`, 7 docs) and LibreCorsa gap analysis (`.planning/research/LIBRECORSA-GAPS.md`) — existing

### Active

- [ ] Close the LibreCorsa feature gaps in prioritized phases, grouped as: (1) input/reliability/security hardening + CI browser coverage; (2) vehicle dynamics — assists/realism presets, per-car physics, high-rate model, tyre thermal model; (3) dynamic weather, track evolution and time of day; (4) race weekend depth — qualifying, starts, pit stops, flags/VSC, AI skill/spotter, split gaps; (5) practice and telemetry tools — traces/corner analysis, ghost export/import, setup sharing, flashback rewind, 20-min replay/free cameras; (6) HUD layouts/editor, camera set, colour-blind palettes, languages; (7) controls and hardware — keyboard remapping, rumble/DualSense, on-device touch, setup wizard, wheel FFB, telemetry out, triple screens, VR; (8) car roster/classes, cockpits/sounds, alternate layouts and hill climbs, per-class racing lines; (9) career 2.0 ladders and pre-race show; (10) multiplayer P2P rooms; (11) online leaderboards/accounts/open races/leagues/stats; (12) platform — PWA/offline, graphics presets, desktop/Android apps, modding, docs/site catalogues.

### Out of Scope

- Copying LibreCorsa code, assets, sounds, track data or branding — LibreCorsa code is AGPL-3.0 and its name/logo are protected; TARMAC stays MIT with clean-room implementations from feature descriptions only
- Making the core game depend on a server or account — the static build must keep working fully offline/local; any online backend is optional and degrades gracefully
- Paid/commercial model, cryptocurrency, donations — TARMAC is a free, non-commercial project
- Official circuit data or FIA/team trademarks — circuits remain hand-authored approximations with descriptive names
- Breaking or removing existing features to reach parity — existing behaviour, test hooks and deployments are preserved

## Context

- **Repo:** `C:\Users\utsab\tarmac` (branch `main`, latest code commit `460fd6d` "perf: lead gyro steering and redraw on input"; planning commits follow on top).
- **Live site:** <https://unknown-fig.github.io/TRAMAC/> via GitHub Pages (`/TRAMAC/` base). CI `.github/workflows/ci.yml` runs `npm run smoke` + `npm run build`; deploy `.github/workflows/deploy.yml` builds, runs `check:prod`, deploys Pages.
- **Stack:** Vite 8 + Three.js r187 + vanilla JS ES modules (no framework/TypeScript), single `index.html` + `src/*.js` (22 modules, flat), `src/style.css`, `public/controller.html`, 12 GLB models in `public/models/<id>/<id>.glb`, Node tooling in `scripts/`.
- **State/persistence:** localStorage only (`tarmac.*` keys) — settings, per-car setups, driver/helmet, career, best laps, medals, ghosts, challenges, phone pairing. No backend, accounts, analytics or runtime external asset fetches.
- **Dev environment:** `npm run dev` serves `http://localhost:5173` and starts the phone relay on `4174` (HTTP) / `4175` (HTTPS); keep the dev server running. Do not touch VPN/network state (`ProTUN` at `10.2.0.2` stays untouched).
- **Tests:** `npm run smoke` (Node physics), `npm run test:controls` (116 checks: wheel mapping, merged input, relay/phone pairing, HTTPS controller page, gyro lead/settle), `npm run test:features` (Node pure modules + headless Edge sweep), `npm run capture`, `npm run check:prod`, `npm run diag`. Browser suites use `playwright-core` with local Edge/Chromium and expect the dev server on `5173`.
- **Known concerns from `.planning/codebase/CONCERNS.md`:** global race hotkeys block typing in garage inputs and fire behind modals (high priority); controller server has a malformed-URL crash risk, path-containment prefix issue, client/server room regex mismatch, no Origin check/pairing token, `/api/info` discloses LAN interfaces; localStorage failures are silently swallowed; no WebGL-unavailable/context-loss handling; CI does not run the browser suites; `src/main.js` (~5.9k lines) and unbounded GLB cache are scaling/change-coupling risks.
- **Gap reference:** `.planning/research/LIBRECORSA-GAPS.md` lists every missing/partial feature by area with IDs (PHYS, WX, CAR, TRK, RACE, PRACT, MP, ONLINE, HUD, CTRL, HW, PLAT, QUAL), statuses, and a suggested phase order.

## Constraints

- **Tech stack:** Vanilla JS ES modules + Three.js + Vite, no UI framework and no TypeScript migration; all game assets bundled locally; single Vite HTML entry. Keep Node-only tooling in `scripts/`/optional companion server.
- **Platform:** Static GitHub Pages deploy with `/TRAMAC/` base; must not require a backend for core play. New online features must be optional.
- **Backwards compatibility:** Preserve existing 12 cars, 24 circuits, modes, localStorage keys, `window.__tarmac` dev hooks (dev-only, stripped in prod), and all existing npm scripts/tests. Keep CI and Deploy green; verify live Pages after code pushes.
- **Gyro contract:** Exact static gyro mapping values and lead/settle behaviour must stay unchanged (tests in `scripts/controls-check.mjs` assert `0.583`/`0.479`, 30° lock, 0.04 deadzone, sensitivity 0.5–2.0, moving-only predictive lead ≤ 140 ms).
- **Performance:** Keep driving at 60 fps pacing, input-change early redraw, adaptive render scale, capped pixel ratio; do not add input latency (phone send/relay/input→render currently ~4 ms median input→render) and keep the existing redraw-on-input path.
- **Licensing:** TARMAC code MIT; model licences in `CREDITS.md` preserved (two CC BY-NC-SA models non-commercial); clean-room feature implementations only.
- **Environment safety:** Never change VPN/network state or kill unrelated processes; keep local dev server on `5173` and relay on `4174`/`4175`.
- **Workflow:** Build one feature per phase; each phase ships with Node/headless verification and keeps `smoke`, `test:controls`, `test:features`, `capture`, `check:prod` green where affected.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Use LibreCorsa as a feature reference only, clean-room | LibreCorsa code is AGPL-3.0 and branding is protected; TARMAC is MIT | — Pending |
| Keep static-first architecture; online features optional | Core game must stay self-contained on GitHub Pages with no backend dependency | — Pending |
| Close gaps one feature per phase, ordered by player value and dependency | User intent: "check once with librecorse what else is not in my project and then we will start building it one by one" | — Pending |
| Start with input/reliability/CI hardening before feature work | Known hotkey bug blocks text entry and new controls would build on input; relay crash/security and test gaps risk every later phase | — Pending |
| Brownfield onboarding via GSD codebase map + gap analysis | Existing code is live and tested; map captures validated behaviour and concerns | ✓ Good |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-24 after initialization*
