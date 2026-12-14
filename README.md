# TARMAC

**A browser racing game built to ship, not to simulate.** Twelve licensed car bodies, a full paint and tune studio, five original circuits and a lap clock. Three.js + Vite, fully static: no backend, no accounts, no runtime asset fetches.

[![build](https://github.com/Unknown-fig/TRAMAC/actions/workflows/ci.yml/badge.svg)](https://github.com/Unknown-fig/TRAMAC/actions/workflows/ci.yml)
[![demo](https://img.shields.io/badge/play-in%20browser-e10600)](https://unknown-fig.github.io/TRAMAC/)
[![licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)
[![three.js](https://img.shields.io/badge/three.js-r187-black)](https://threejs.org)
[![vite](https://img.shields.io/badge/vite-8-646CFF)](https://vite.dev)

**[Play in the browser](https://unknown-fig.github.io/TRAMAC/)** · [Architecture notes](ARCHITECTURE-NOTES.md) · [Credits](CREDITS.md)

![TARMAC garage studio](docs/screenshots/garage.png)

| Chase camera, Tarmadrome GP | Cockpit camera |
| --- | --- |
| ![Chase camera](docs/screenshots/drive.png) | ![Cockpit camera](docs/screenshots/cockpit.png) |

![Start lights](docs/screenshots/start-lights.png)

## At a glance

| | |
| --- | --- |
| **What** | Single-page 3D racing game, desktop-first, keyboard, wheel/gamepad and phone controller |
| **Stack** | Three.js, Vite, vanilla JS (no framework), Web Audio, Canvas HUD |
| **Sim** | Fixed 120 Hz physics loop with an accumulator, render at display rate |
| **Content** | 12 GLB car bodies, 5 spline-built circuits, 100% procedural scenery |
| **Persistence** | `localStorage` only: per-car setup, layout, volume, best laps, ghosts, medals, challenge records, mode |
| **Tests** | Node physics suite + headless Playwright flows + feature checks + production build check |
| **Deploy** | Static build to GitHub Pages via Actions |

## Run it

```bash
npm install
npm run dev        # http://localhost:5173, phone controller on :4174
```

```bash
npm run build      # production bundle to dist/
npm run preview    # serve the build at http://localhost:4173
npm run controller # standalone phone-controller server, if you are not running Vite
```

The static build stays fully static. The phone controller is an optional companion server that Vite starts on port `4174` for dev and preview; it is only reachable on your local network.

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | throttle |
| `S` / `↓` | brake, then reverse |
| `A` `D` / `←` `→` | steer |
| `Space` | handbrake |
| `Enter` | start / resume |
| `Esc` | pause |
| `Q` | quit to the garage (while paused) |
| `R` | restart |
| `C` | cycle chase / cockpit / bumper camera |
| `V` | open the replay, or play / pause it |
| `P` | photo mode |
| `M` | mute engine |

A standard gamepad works out of the box through the Gamepad API: left stick steers, RT/LT throttle and brake, A handbrake, Start begins. Everything is remappable in the Controls sheet.

### Wheels and gamepads

Open **Controls** in the garage top bar. The game auto-detects wheels (Logitech, Thrustmaster, Fanatec, Moza, Simucube and friends) and switches to separate steering, throttle and brake axes. Standard controllers use the left stick and analogue triggers.

- Every axis and the handbrake, camera, start and pause buttons can be remapped from the panel.
- Pedal rest points are measured on first use; **Recalibrate Pedals** re-samples them if a wheel reports a different idle value.
- Invert flags cover wheels whose steering or pedals report backwards.
- Deadzone, device pinning and the full mapping persist in `localStorage` (`tarmac.controls`).
- **Reset Mapping** returns every device to automatic detection.
- Keyboard, wheel/gamepad and phone input merge live: the strongest steering wins, the highest throttle and brake win, and handbrake is OR.

Force feedback is not implemented: a wheel works as an input device, with no motor torque.

### Phone as a controller

1. Run `npm run dev` (or `npm run preview`, or `npm run controller` alongside a static build).
2. Open **Controls** and press **Connect Phone**. A four-character room code, a QR code and a link appear.
3. Scan the QR code, or open `http://<your-computer-lan-ip>:4174/controller` on the phone and type the code.
4. Both devices must be on the same Wi-Fi network. The game lists Wi-Fi/Ethernet addresses ahead of VPN, Hyper-V and other virtual adapters, so the QR code points at the network the phone can actually reach. If the page still will not load, allow Node.js through the Windows firewall.

The phone page has drag steering, optional tilt steering, throttle and brake pedals, handbrake, start/pause/camera commands, live speed/gear/lap/time telemetry and haptic feedback on impacts and the start. Keep the page open; the link reconnects automatically if the phone sleeps.

The phone link is local-network only. It cannot be reached from the static HTTPS deployment because browsers block an insecure `ws://` link from an HTTPS page; use the local dev/preview build for phone control.

## What is in the box

### Cars and studio

- **Twelve bodies**, decoded at runtime with `GLTFLoader` + `MeshoptDecoder`:

  | Car | Class | Licence |
  | --- | --- | --- |
  | LC26 | open-wheel 2026 concept | CC BY 4.0 |
  | LC25 | open-wheel 2025 car | CC BY 4.0 |
  | LC-LMDH | endurance prototype | CC BY 4.0 |
  | M4 GT3 | BMW M4 GT3 Evo | CC BY-NC-SA 4.0 |
  | AMG GT3 | Mercedes-AMG GT3 Evo, factory Red Bull livery | CC BY-NC-SA 4.0 |
  | 911 GT3 RS | Porsche 911 GT3 RS (992) | CC0 |
  | 296 GT3 | Ferrari 296 GT3 | CC0 |
  | VXR-12 | mid-engine V12 supercar | CC0 |
  | E-GT | electric grand tourer, EV engine voice | CC0 |
  | V8 '69 | fastback muscle car | CC0 |
  | OMNI | Maruti Omni, from a Suzuki Every model | CC0 |
  | TARMAC GT | house sports coupe | CC0 |

- **Garage studio.** Three paint zones on every body that exposes them, four finishes, glass tint, rim and caliper colour, wheel size, ride height, and per-car power/grip/brake/steering tune. Five one-click livery presets (Works, Tarmac, Azzurro, Verde, Notte). Each car saves its own setup; Randomize and Full Reset are one click away. Unavailable paint zones read `N/A` instead of silently doing nothing, and the AMG's baked livery and the Omni's model paint disable their swatches rather than pretending the recolour took effect.
- **Generic GLB adapter.** The third-party bodies do not share a rig convention, so wheel resolution falls through `WHEEL_LF/RF/LR/RR` nodes, descriptive hubs such as `wheel_front_L`, loose tyre meshes, and finally a single baked low-poly mesh whose wheel discs are separate geometry islands. Material roles for rims, calipers and glass are classified by word token across all twelve bodies.
- **Procedural fallback car** so the menu is never empty and the game still runs if a GLB fails to decode.

### Circuits and world

- **Five original layouts**: four generated from the same polar spline tool, plus one hand-built test oval:

  | Layout | Length | Character | Segments |
  | --- | --- | --- | --- |
  | Tarmadrome GP | 5.34 km, 14 turns | long sweepers, fast esses, heavy-braking hairpin | 760 |
  | Tarmadrome Coast | 4.31 km, 9 turns | open fast sweepers, rising coastal section | 720 |
  | Tarmadrome Strip | 4.38 km, 1.5 km straights | flat test oval, wide flat-out bends | 760 |
  | Tarmadrome National | 2.96 km, 11 turns | long back straight, tight technical infield | 640 |
  | Tarmadrome Club | 1.66 km, 12 turns | smooth loop, two tighter corners | 560 |
- Circuit furniture scaled per layout: kerbs, edge lines, gravel traps, run-off aprons, barriers with posts, tyre walls, advertising boards, a start gantry with working lights, and a sponsor bridge.
- Pit lane, continuous pit wall, garage building, timing tower, and three grandstands with tiered seating, roofs and instanced spectators.
- Environment: terrain heightfield blended into a flat verge, conifer and broadleaf tree belts, bushes, instanced grass tufts on the verge, marshal posts, layered mountain ridges with snow caps, drifting sprite clouds, circling birds, wind-animated start-line flags and distance fog.

### Driving

- Arcade handling at a fixed 120 Hz: engine fade, braking, reverse, quadratic drag, lateral grip with a force cap, speed-sensitive steering and handbrake.
- Road, kerb and grass surfaces with distinct grip and top speed.
- Barrier collisions use four corner probes. The car is pushed back inside the outer barrier or pit wall, with speed scrub, camera shake and a generated impact sound.
- Start-light countdown, lap counting, per-layout best-lap records, live ghost delta and a minimap.
- Chase, cockpit (model camera anchor) and bumper cameras with speed-based FOV. The cockpit and bumper mounts are rigid to the body with only a slow, low-amplitude vibration, so bumps do not translate into view shake.
- HUD with lap and tower timing, rev LEDs, speed, gear, throttle/brake bars and surface state.
- Pause card with Resume and Quit to Garage; quitting resets the race and returns to the studio without reloading.
- Four-oscillator layered engine (V12, V10, V8, flat-six, kei and EV voices) with exhaust noise, low-pass filter and compressor, plus wind, tyre-scrub, gearshift and impact layers. A filtered crowd bed swells into a synthesized cheer and scattered claps when the lights go out, and hard cornering triggers trackside claps. Volume and mute live in the garage top bar. **No audio files.**
- Render cost is kept down with an adaptive pixel ratio, a capped device ratio, a smaller shadow map, no shadow casting from distant instanced scenery, and HUD/minimap updates throttled below the render rate.

### Ghosts, medals, challenges, races and replays

- **Ghost car.** Your best lap in a hotlap or challenge is recorded at 20 Hz as `[time, distance, x, z, heading]`, quantised and stored per scope and car, and replayed on track as a translucent car. The HUD switches from `DELTA` to `LIVE` and compares your elapsed time with the ghost's time at the same track distance.
- **Bronze / silver / gold.** Medal targets are derived from the layout's reference pace (gold ×1.03, silver ×1.11, bronze ×1.21) and shown in the HUD and on the launch card. The best earned medal per layout persists.
- **Daily and weekly challenges.** Seeded from the date or ISO week, so the same link gives everyone the same car, circuit and tune. Three laps, fixed setup, best lap counts. The tune is applied for the event only and never overwrites your garage setup. Challenge bests persist per event, and the results screen draws a 1200×630 share card with a PNG download or the Web Share API.
- **AI race.** Flip the garage mode to RACE for a three-lap, six-car grid start. Five kinematic rivals follow the reference pace profile at different commitments; the HUD shows position and lap total, and the results screen classifies the field by actual or projected finish time.
- **Replay and photo mode.** `V` replays the session from the 10 Hz pose buffer (240 s) with chase and TV cameras, scrub and play/pause. `P` is a free orbit camera with drag, scroll zoom and a PNG capture button. Both are also available from the pause card.

## Engineering notes

The interesting problems were not rendering the cars. They were making twelve unrelated GLB exports behave as one system, and keeping a browser game frame-rate independent without a full rigid-body sim.

- **Fixed timestep, variable render.** 120 Hz accumulator, render at display rate. Frame-rate independent without the cost of 2 kHz substeps.
- **Lap validation.** Progress accumulates signed centreline distance, wrapped to the shorter side and clamped per step, so cutting across the infield cannot complete a lap.
- **Cheap correctness.** A global nearest-point scan over the active layout's 560-760 segments at 120 Hz is ~67k-91k checks per second. That is affordable, and unlike windowed lookups it stays correct through spins and reversing.
- **Out-of-bounds is explicit.** Each step tests the four car corners against the outer barrier and the closer inner pit wall, pushes the body back inside, cancels outward velocity, scrubs speed on a hard hit, and triggers shake plus a generated impact sound. Two passes settle a corner pinched between walls.
- **Never sink through the world.** If the car leaves the flat track corridor, its visual height follows the terrain heightfield rather than the distant centreline, so it cannot fall through a hillside.
- **Cockpit and bumper cameras** use anchors embedded in each GLB (`extras.cameras`), falling back to hand-tuned constants while the model decodes.
- **Wheel spin sign.** Bodies rotated to face +Z roll about a local axis that may point backwards, so each wheel carries a spin sign derived from body orientation and forward motion always turns all four the same way in world space.
- **The Omni is one baked mesh.** Its wheel faces are found by union-find over the index buffer, filtered to the common wheel height and radius, then cut into four meshes with their own geometry bounds. The only body whose geometry is edited at runtime.
- **Persistence without a backend.** `tarmac.car`, `tarmac.custom.<id>`, `tarmac.layout`, `tarmac.mode`, `tarmac.volume`, `tarmac.muted`, plus best laps keyed per layout, medals per layout, ghosts per `scope.car` and challenge records per event. A missing numeric key falls back to its default instead of `Number(null)`, so a fresh profile opens at 80% volume. Seeded challenges use a pure hash of their key, so the event is identical on every device with no server.

Full reasoning, including the reverse-engineering scope and the observed target, is in [ARCHITECTURE-NOTES.md](ARCHITECTURE-NOTES.md).

## Code map

```
index.html            garage studio, HUD, start lights and credits markup
src/main.js           renderer, sky/sun, loop, countdown, lap logic, cameras
src/car-model.js      GLB loading, paint zones, wheel rigging, material roles, model cache
src/customization.js  per-car setup model, presets, tuning maths and persistence
src/car-mesh.js       procedural fallback car
src/track.js          five layouts, centreline, terrain, scenery and animation
src/track-math.js     pure track-space distance, point and pace helpers
src/lap-data.js       ghost encode/decode/interpolation, deltas and medal targets
src/challenge.js      seeded daily/weekly challenges and share links
src/rivals.js         five kinematic AI rivals, grid placement and standings
src/replay.js         session pose buffer and replay interpolation
src/rival-mesh.js     lightweight procedural rival and ghost meshes
src/share-card.js     canvas result card and PNG/share fallback
src/car-physics.js    pure vehicle model, testable in Node
src/input.js          keyboard, wheel/gamepad mapping and merged input state
src/remote.js         game-side phone-controller WebSocket link
src/audio.js          layered engine, wind, tyre, impact and crowd audio
src/style.css         garage studio, controls, HUD, pause and responsive layout
public/controller.html phone touch/tilt controller page
src/fonts/            bundled Chakra Petch woff2 (OFL)
public/models/        twelve GLB bodies
scripts/smoke.mjs     physics checks, no browser needed
scripts/capture.mjs   headless browser checks and screenshots
scripts/controls-check.mjs wheel, gamepad, mapping and phone-link checks
scripts/features-check.mjs ghosts, medals, challenges, race, replay and photo checks
scripts/controller-server.mjs local HTTP/WebSocket phone-controller server
scripts/diag.mjs      loads the page and reports console/page errors
scripts/prod-check.mjs production-build smoke check
docs/screenshots/     README images, captured from the running game
.github/workflows/    CI (physics + build) and GitHub Pages deployment
```

## Verification

`capture`, `test:controls`, `test:features` and `diag` drive the dev server from `npm run dev`; `check:prod` expects `npm run preview` on port 4173.

```bash
npm run smoke       # physics: acceleration, top speed, braking, steering, surfaces
npm run capture     # headless browser flow + screenshots
npm run test:controls # wheel mapping, merged input and the phone WebSocket link
npm run test:features # ghosts, medals, challenges, AI race, replay, photo and share cards
npm run diag        # page-error check against the dev server
npm run check:prod  # production build, driven for two seconds, errors asserted
```

`smoke.mjs` runs the vehicle model in plain Node, with no browser: 5 s full-throttle above 130 km/h, top speed inside 240-275 km/h (lands near 257), braking, steering direction, a slip bound at speed, the grass penalty, the reverse cap, and a ~64 m turning radius at 100 km/h.

`capture.mjs` drives the real game in headless Edge through Playwright. It waits for GLB decode, checks all twelve car chips and that every body reports a four-wheel rig, one active rail row and plausible dimensions, verifies livery persistence and that the AMG and Omni disable their swatches, then exercises the studio end to end: paint, finish, tint, rims, calipers, wheel size, ride height and tune, including a reload to prove the per-car setup and volume persist, and a Full Reset. It cycles all five layouts and asserts the Strip oval's 4.38 km length and straight-mode geometry, then starts the race, runs the crowd cheer and clap hooks, crosses the line, asserts lap 2 and a saved best, cycles all three cameras, asserts pause freezes the clock, quits back to the garage and asserts the studio overlay returns, asserts restart resets lap and progress, and aims at the barrier at 60 m/s to assert the car stays inside the wall and loses speed. It also asserts a fresh profile opens at 80% volume.

`diag.mjs` loads the dev page, waits 5 s and reports console events, page errors and the presence of the test hook and overlay, catching runtime regressions that the driven flow may skip.

`controls-check.mjs` runs a throwaway controller relay on port `4399`, then verifies the HTTP page, room join, phone-to-game input, phone commands, filtered commands, telemetry, events, last-frame replay and room cleanup. In headless Edge it opens the controls sheet, merges remote input, pairs a real WebSocket phone to the dev server on `4174`, drives the game from that socket, closes the sheet with Escape without pausing, and runs a synthetic Logitech wheel through rest calibration, full pedal travel, live remapping, persistence, reset, start, camera and pause button edges.

`features-check.mjs` exercises the pure modules in Node (challenge determinism and seeding, ghost round trip and distance delta, medal thresholds, standings, replay interpolation) and the real game in headless Edge: fresh-profile hotlap boot and targets, mode toggle, the challenge sheet and fixed-setup start, replay open/camera/scrub/exit, photo mode with a real PNG download, challenge exit restoring the garage, a six-car race grid and results, the share-card canvas and PNG export, an injected ghost loading with a live delta, medal persistence after a lap, and a shared `?daily=` link booting into the same event.

`check:prod` builds, serves, drives for two seconds and confirms there are no errors and that the dev-only `window.__tarmac` test hook is absent from the production bundle.

## Scope decisions

TARMAC is a deliberately simpler take on [LibreCorsa](https://librecorsa.org). The point was to keep the core loop (pick a car, drive out of a corner, chase a lap time) and cut everything that needs a years-long pipeline.

| LibreCorsa | TARMAC |
| --- | --- |
| 500 Hz physics, 2 kHz substeps, tyre thermodynamics | 120 Hz arcade model, one grip curve |
| 24 circuits, 40 layouts, hosted GLB assets | five original circuits |
| 20+ cars with per-car physics and cockpits | twelve bodies sharing one handling model, tuned per car |
| Career, AI races, pit stops, flags, VSC | open practice plus a three-lap six-car AI race |
| P2P and scheduled multiplayer | none |
| Accounts, leaderboards, stats | local best lap per layout, ghosts and medals |
| Wheel FFB, VR, triple screens, telemetry | keyboard, wheel/gamepad input (no FFB), phone controller |
| Rain, time of day, dynamic rubber | fixed dry afternoon |
| Next.js static app + Cloudflare Worker | Vite static build, no server |

## Licence and attribution

The TARMAC code, circuits, liveries, customization studio and procedural art are original and released under the [MIT licence](LICENSE). That applies to the source code only: the bundled 3D models keep their upstream licences.

The Porsche 911 GT3 RS, Ferrari 296 GT3, Maruti Omni, TARMAC GT, VXR-12, E-GT and V8 '69 meshes are reused under [CC0](https://creativecommons.org/publicdomain/zero/1.0/); the three open-wheel and prototype meshes under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the BMW and Mercedes-AMG meshes under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Authors, source links and the changes made are listed in [CREDITS.md](CREDITS.md) and in the in-game credits panel. Chakra Petch is bundled under the SIL Open Font License.

TARMAC is a free, non-commercial project. The CC BY-NC-SA bodies may not be used in a commercial release; remove `public/models/bmw/` and `public/models/amg/` or obtain separate permission before monetising. See [CREDITS.md](CREDITS.md) for the full licence breakdown.

TARMAC is not affiliated with LibreCorsa. LibreCorsa's code is AGPL-3.0 and its name and logos are separately protected, so this project uses a different name and its own circuits. No LibreCorsa circuit assets, sounds, or branding are included.
