# TARMAC vs LibreCorsa — Gap Analysis

**Analysis Date:** 2026-12-24
**Purpose:** one-time feature comparison to drive the TARMAC roadmap. LibreCorsa is a feature reference only — do not copy its AGPL-3.0 code, assets or branding.

## Sources

- LibreCorsa: <https://librecorsa.org/> (`/cars`, `/circuits`, `/stats`, `/play`), GitHub `README.md`, `docs/FEATURES.md`, <https://docs.librecorsa.org/>.
- TARMAC: `.planning/codebase/` (STACK, ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, INTEGRATIONS, CONCERNS), `README.md`, `ARCHITECTURE-NOTES.md`.

## Snapshot

| Area | TARMAC today | LibreCorsa today |
| --- | --- | --- |
| Stack | Vite 8 + Three.js r187 + vanilla JS, static GitHub Pages, MIT code | Next.js 16 static export + React 19 + Three.js, optional Cloudflare Worker backend, AGPL-3.0 code |
| Physics | 120 Hz fixed-step arcade model, one handling model tuned per car | 500 Hz fixed step (4×2 kHz substeps), 6-DOF rigid body, Pacejka tyres, thermal 3-strip tyres, double-wishbone suspension, aero, validated vs telemetry |
| Cars | 12 GLB bodies, 6 engine voices, per-car paint/tune studio | 28 cars across 8 classes, own/shared physics, dedicated cockpits, multi-layer sound banks |
| Circuits | 24 hand-authored 2026 GP circuits, one layout each, procedural scenery | 26 circuits / 43 layouts + 2 hill climbs, meshopt 3D tracks, per-class racing lines |
| Weather | 4 fixed conditions, 5 tyre compounds, wear and wet grip | Dynamic weather, drying line, spray, wipers, 7 times of day, rubbering track, PBR sky/reflections |
| Career | 24-round single ladder, 3-lap races, contracts, rivalries, objectives | Multiple regional/historic ladders, seasons, promotions, test days, TV pre-race show |
| AI races | 12-car, 3-lap grid race, 3 difficulties, contact/damage, rain pace | Up to 11 AI, 6 skill tiers, qualifying, rolling starts, pit stops, flags, VSC, voice spotter |
| Practice tools | Local ghosts + live delta, 4-min replay (chase/TV), photo mode, local setups | Telemetry traces + corner analysis, ghost export/import, flashback rewind, 20-min replay, free cameras, shareable setups |
| Multiplayer | None (phone controller relay is local input only) | P2P WebRTC rooms, scheduled open races, leagues, spectating/broadcast |
| Online | None; localStorage only | Leaderboards, profiles, optional accounts, public stats page/API |
| HUD / cameras | One HUD, 3 driving cameras + replay TV cam + photo orbit | 15 HUD layouts + live editor, colour-blind palettes, T-Cam/cockpit mirrors/dash/shoulder/chase presets/trackside TV/free camera |
| Input | Keyboard (fixed), wheel/gamepad axis remap, phone touch/gyro controller | Remappable keys/gamepad, DualSense WebHID, wheel FFB (WebHID + bridge), on-device touch/tilt, setup wizard |
| Platforms | Browser only | Browser, PWA/offline, Windows/macOS/Linux launcher, Android APK, triple screens, WebXR VR (WIP) |
| Extras | Paint/livery studio, daily/weekly seeded challenges, share cards, engineer/rival radio, hand-authored 2026 GP calendar | Mod packages + importers, docs site, press/stats/support pages, 12 languages, telemetry UDP bridge |

## Gap list

Status: **Missing** (not in TARMAC) or **Partial** (simpler subset exists).

### Driving physics & handling

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| PHYS-01 | High-rate vehicle dynamics | Partial | 500 Hz step with 2 kHz substeps, 6-DOF rigid body, wheel gyroscopic coupling | 120 Hz fixed step, arcade bicycle-style model (`src/car-physics.js`) |
| PHYS-02 | Per-car physics | Partial | Own/shared physics per car, hardpoint geometry per model | One handling model; per-car class multipliers and tune |
| PHYS-03 | Tyre model | Partial | Pacejka slip curves, friction ellipse, load sensitivity, relaxation, pneumatic trail | Single grip curve, lateral force cap |
| PHYS-04 | Thermal/pressure tyres | Missing | 3-strip contact patch × 3 thermal layers, pressure from gas law, wear, 5 compounds, aquaplaning | Wear per metre + dry/wet grip per compound; no temperature, pressure or strip model |
| PHYS-05 | Suspension & steering geometry | Missing | Double wishbone, camber, Ackermann, bump steer, roll centres, anti-dive/squat, LSD/AWD, brakes | Flat ground model, no suspension/load transfer |
| PHYS-06 | Aerodynamics | Missing | Ride-height aero, air density, dirty air, 2026 active aero, DRS | None |
| PHYS-07 | Surface model | Partial | Surface table: road, kerbs, sausage kerbs, run-off, pit lane, grass, gravel (dry+wet), bumps, track limits | Road/kerb/grass grip and top speed; gravel/pit are visual |
| PHYS-08 | Assists & realism presets | Missing | Tunable TC, ABS, steering assist, keyboard pedal modulation; Casual/Standard/Full | Keyboard steering ramp and analog direct steering only |
| PHYS-09 | Physics validation suite | Missing | Reproducible telemetry comparison reports in CI | Node smoke checks only |

### Weather, track state and time

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| WX-01 | Dynamic weather | Missing | Clear/overcast/rain/drying/dynamic transitions; water pools, drains, dries on racing line | Four fixed weather states chosen in the garage |
| WX-02 | Weather presentation | Partial | Spray, windscreen rain + wipers, wet reflections, PBR sky with volumetric clouds | Sky palette, lights, fog, rain streaks, wetness tint |
| WX-03 | Time of day | Missing | 7 times of day, time acceleration up to 60×, lit track at night | Fixed daylight |
| WX-04 | Evolving track | Missing | Racing line rubbers in as cars drive | Static grip |

### Cars and audio

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| CAR-01 | Car count & classes | Partial | 28 cars across 8 classes (open-wheel, GT, hypercar, prototypes, stock car, classic GT/touring, road cars, Formula Student) | 12 bodies (open-wheel, prototype, GT3, supercar, GT, EV, muscle, van, coupe) |
| CAR-02 | Cockpits, wheels, shift lights | Partial | Per-car cockpit, animated steering wheel, shift lights | Cockpit camera anchors + HUD rev LEDs; no steering-wheel/display animation |
| CAR-03 | Per-car sound banks | Partial | Engine, turbo, transmission, shifts, backfires, limiter, tyre skid, TC cut; interior/exterior mix | Synthesized 4-oscillator engine voices + wind/tyre/impact/crowd; no samples, turbo or transmission layers |
| CAR-04 | Setup sheets | Partial | Garage setup sheets, shareable setups | Per-car paint/tune studio with local save; no setup sheets/sharing |

### Circuits

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| TRK-01 | Layout variety | Partial | 26 circuits, 43 layouts (short/GP/alternate layouts) | 24 GP circuits, one layout each |
| TRK-02 | Hill climbs | Missing | Goodwood and Borgloh timed point-to-point runs | None |
| TRK-03 | 3D circuits & trackside detail | Partial | Meshopt-compressed 3D tracks, kerbs, section names, DRS zones, TV cameras, skidmarks, grooves | Procedural tracks, furniture, pit complex, grandstands, start gantry |
| TRK-04 | Per-class racing line | Partial | Lap-time-optimal line per car class | Reference pace profile from centreline |

### Race modes and AI

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| RACE-01 | Career structure | Partial | Multiple regional/historic ladders, seasons, promotions, test days, TV pre-race show | Single 24-round season, 3-lap races, points, rivalries, objectives, contracts, multi-season |
| RACE-02 | AI race format | Partial | Qualifying, standing or rolling starts, cool-down lap, podium, results | 3-lap 12-car grid race, 3 fixed difficulty levels, results |
| RACE-03 | Pit stops & race control | Missing | Pit lane/boxes, limiter, required stops, yellow/blue flags, VSC, wet tyre strategy | None |
| RACE-04 | AI skill & spotter | Partial | Rookie→Alien slider, wet-weather strategy, optional voice spotter | Easy/Moderate/Hard pace presets; no spotter |
| RACE-05 | Split gaps | Missing | Live gaps to cars ahead/behind at every sector split | Timing tower and lap timing only |

### Practice tools

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| PRACT-01 | Lap telemetry analysis | Missing | Speed/throttle/brake/gear/steer traces, driving-line map, corner observations | None |
| PRACT-02 | Ghost export/import | Partial | Ghost export/import, ghost for any leaderboard lap | Local best-lap ghost per layout/car, live delta |
| PRACT-03 | Flashback rewind | Missing | Flashback rewind | None |
| PRACT-04 | Long replay + free camera | Partial | Up to 20 min instant replay with free cameras | 4-min (240 s) 10 Hz pose replay, chase/TV cameras, scrub; photo mode gives orbit camera |
| PRACT-05 | Shareable setups | Partial | Shareable car setups | Local per-car setup persistence only |

### Multiplayer and online

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| MP-01 | Private multiplayer rooms | Missing | P2P WebRTC rooms (code/link/manual/cross-tab), qualifying, collisions, livery sync, relay fallback | None (phone controller is local input relay only) |
| MP-02 | Scheduled open races | Missing | Races every 15 min, hourly 30–45 min races, weekly combo, ghosting rules, results | None |
| MP-03 | Leagues & broadcast | Missing | Penalties, flags, VSC, spectators, broadcast link, championship standings, Discord export | None |
| ONLINE-01 | Leaderboards & profiles | Missing | Per circuit+car boards with filters, driver profiles/career totals | Local best lap per layout, ghosts, medals |
| ONLINE-02 | Accounts & cloud sync | Missing | Optional Discord/Google/Steam/passkey accounts | None (localStorage only) |
| ONLINE-03 | Public stats | Missing | Anonymous usage totals + `/stats` page/API | None |
| ONLINE-04 | Site catalogues & press | Partial | `/cars`, `/circuits`, `/stats`, `/press`, `/support`, `/privacy`, `/terms`, SEO, feed | README, `CREDITS.md`, screenshots |

### HUD, cameras, input and accessibility

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| HUD-01 | HUD layouts & editor | Missing | 15 layouts + live move/resize/toggle editor | One fixed HUD |
| HUD-02 | Camera set | Partial | T-Cam, cockpit eye-point with mirrors + wheel display, dash, shoulder, chase presets, trackside TV, free-fly camera | Chase, cockpit, bumper; replay TV camera; photo orbit |
| HUD-03 | Languages | Missing | 12 languages incl. RTL Arabic | English only |
| HUD-04 | Colour-blind palettes | Missing | Colour-blind HUD palettes | None |
| CTRL-01 | Keyboard remapping | Missing | Every binding remappable (keyboard + gamepad) | Wheel/gamepad axes/buttons remap; keyboard hotkeys fixed |
| CTRL-02 | Rumble & DualSense | Missing | Gamepad rumble; DualSense adaptive triggers, haptics, lightbar, gyro over WebHID | Vibration on phone only |
| CTRL-03 | On-device touch steering | Partial | On-screen pedals/steering or tilt steering on the game page, install prompt | Touch + gyro via paired phone controller page only |
| CTRL-04 | Setup wizard | Partial | Detects device, driver profile, calibrates steering/pedals/FFB | Wheel auto-detect + pedal rest calibration |

### Hardware and platform

| ID | Gap | Status | LibreCorsa | TARMAC today |
| --- | --- | --- | --- | --- |
| HW-01 | Wheel force feedback | Missing | WebHID FFB for standard PID + listed bases; Windows bridge | Wheel input without motors |
| HW-02 | Telemetry output | Missing | 60 Hz UDP JSON bridge for dashboards/motion rigs, `.json` lap format | None |
| HW-03 | Triple screens | Missing | Three off-axis viewports with physical measurements | None |
| HW-04 | VR | Missing | WebXR standalone + PCVR (WIP) | None |
| PLAT-01 | Offline/PWA | Missing | Service worker offline cache, installable PWA/manifest | Static site, no service worker/manifest |
| PLAT-02 | Desktop & Android apps | Missing | Windows/macOS/Linux launcher with offline cache + auto-update; Android TWA APK | Browser only |
| PLAT-03 | Graphics presets | Partial | Quality presets, auto scaling, URL parameters | Adaptive render scale 0.72–1.0 + fixed caps; no presets UI |
| PLAT-04 | Modding | Missing | Data-only mod packages (cars, circuits, liveries, sounds, physics patches), catalogues, importers | None |
| PLAT-05 | Docs site | Partial | docs.librecorsa.org with player, porting, modding, architecture and physics-validation guides | README, ARCHITECTURE-NOTES.md, CREDITS.md |

### Engineering health (not LibreCorsa features, but gaps from `.planning/codebase/CONCERNS.md`)

| ID | Gap | Status | Notes |
| --- | --- | --- | --- |
| QUAL-01 | Input focus / hotkey bug | Bug | Typing W/A/S/D or R/Enter in garage inputs is blocked or fires game actions |
| QUAL-02 | Controller relay hardening | Bug/Risk | Malformed `%` path crash, static prefix containment, room regex mismatch (client 4 vs server 4–8), no Origin check/pairing token, `/api/info` discloses LAN |
| QUAL-03 | Persistence failure UX | Risk | localStorage quota/blocked errors are swallowed silently |
| QUAL-04 | Startup error boundary & WebGL fallback | Risk | No WebGL-unavailable screen, no context-loss handling |
| QUAL-05 | CI coverage | Risk | CI runs only `smoke` + `build`; controls/features/browser suites are manual |
| QUAL-06 | Monolith / cache scaling | Debt | `main.js` ~5.9k lines, unbounded GLB cache, no track cache, linear segment scans |

## TARMAC strengths to keep

- Phone-as-controller: QR pairing, LAN relay, touch steering pad, gyro with predictive lead, haptic/telemetry feedback.
- Deep paint/tune studio (3 paint zones, finishes, glass, rims, calipers, wheel size, ride height, tune, presets).
- Hand-authored 2026 GP calendar at exact official lap lengths with fully procedural scenery.
- Seeded daily/weekly challenges, medals, share cards, deterministic engineer/rival radio, team contracts/objectives.
- Fully static, no backend, MIT code, self-contained assets.

## Suggested phasing (one feature per phase)

Priority considers player-visible value, fit with the static architecture, and dependency order.

**P0 — unblock and polish the core**
1. Input & reliability hardening: QUAL-01 hotkey/focus bug, QUAL-02 controller relay fixes, QUAL-03 persistence errors, QUAL-04 startup/WebGL boundary, QUAL-05 CI browser gates. (Enables safe delivery of everything after.)
2. Vehicle dynamics upgrade I — assists & realism: tunable TC, ABS, steering assist, keyboard pedal modulation, Casual/Standard/Full presets, per-car physics profiles (PHYS-02, PHYS-08).
3. Vehicle dynamics upgrade II — high-rate model: raise fixed step, weight transfer, load-sensitive tyre grip, brake thermal/braking feel (PHYS-01, PHYS-03, PHYS-05 slit).
4. Tyres 2.0: temperature/pressure/3-strip wear, aquaplaning, dynamic track state (PHYS-04, WX-01, WX-04).
5. Weather & time 2.0: dynamic transitions, drying line, spray, wipers, wet reflections, 7 times of day + time accel (WX-01..04, PHYS-07).

**P1 — depth and content**
6. Race weekend: qualifying, rolling/standing starts, pit stops + limiter, flags/VSC, cool-down/podium, AI skill levels + wet strategy (RACE-02..04, AI spotter).
7. Practice & telemetry suite: sector splits/gaps, telemetry traces + corner analysis, ghost export/import, setup sharing, 20-min replay + free cameras, flashback rewind (PRACT-01..05, RACE-05).
8. HUD & cameras: HUD layout system + live editor, colour-blind palettes, T-Cam/cockpit mirrors/dash/shoulder/chase presets/trackside TV/free-fly (HUD-01, HUD-02, HUD-04).
9. Controls & input: keyboard remapping, gamepad rumble/DualSense WebHID, on-device touch/tilt, setup wizard (CTRL-01..04).
10. Car roster & physics: add missing classes/bodies, per-car physics, cockpit/wheel/shift-light animation, richer audio layers (CAR-01..04, PHYS-06 active aero/DRS).
11. Layouts & hill climbs: alternate layouts, hill climbs, per-class racing lines, section names/DRS zones (TRK-01..04).
12. Career 2.0: series ladders, promotions, test days, pre-race broadcast (RACE-01).

**P2 — online and platform**
13. Multiplayer P2P rooms: WebRTC signaling, remote car prediction/collisions, livery sync (MP-01).
14. Online backend: accounts, leaderboards, scheduled open races, leagues, stats, cloud sync (MP-02, MP-03, ONLINE-01..03).
15. Platform: PWA/offline, graphics presets, telemetry UDP bridge, triple screens, wheel FFB, VR, desktop/Android apps, modding, docs/i18n/site catalogues (PLAT-01..05, HW-01..04, HUD-03, ONLINE-04).

## Build principles

- Clean-room: implement from feature descriptions; never copy LibreCorsa code, assets, sounds or branding. TARMAC stays MIT for its own code.
- Preserve existing behaviour and tests: 12 cars, 24 circuits, gyro mapping/tests (`GYRO_LOCK` 30°, deadzone 0.04, sensitivity 0.5–2.0, static `0.583`/`0.479`, predictive lead only while moving), `window.__tarmac`, live deploy.
- Keep the static build self-contained; anything needing a server must be optional (local companion or separately deployed backend) and degrade gracefully.
- Every phase ships with Node and headless browser checks; keep the existing npm scripts green.
- Local dev server stays up on `localhost:5173` with the phone relay on `4174`/`4175`; do not touch VPN/network state.
