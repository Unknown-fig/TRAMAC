# TARMAC

A small browser racing game: twelve car bodies, a full paint, wheel and tune studio, two original circuits and a lap clock. Built as a deliberately simpler take on [LibreCorsa](https://librecorsa.org), which is a full sim with 500 Hz physics, 24 circuits, career mode and multiplayer.

No accounts, no backend, no external asset fetches. Three.js + Vite. The twelve car bodies are shipped as local GLB files: seven under CC0 (Porsche 911 GT3 RS, Ferrari 296 GT3, Maruti Omni, the TARMAC GT coupe, the VXR-12, the E-GT and the V8 '69), three under CC BY 4.0 (the open-wheel/prototype bodies) and two under CC BY-NC-SA 4.0 (the GT3 bodies). Everything else -- circuits, scenery, physics, HUD, audio -- is original. TARMAC is free and non-commercial.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build:

```bash
npm run build
npm run preview    # http://localhost:4173
```

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | throttle |
| `S` / `↓` | brake, then reverse |
| `A` `D` / `←` `→` | steer |
| `Space` | handbrake |
| `Enter` | start / resume |
| `Esc` | pause |
| `R` | restart |
| `C` | cycle chase / cockpit / bumper camera |
| `M` | mute engine |

Gamepad works through the Gamepad API: left stick steers, RT/LT throttle and brake, A handbrake, Start begins. Touch is not implemented; this is a desktop-first build.

## What is in the box

- Twelve car bodies, decoded at runtime with `GLTFLoader` + `MeshoptDecoder`:
  - **LC26** -- open-wheel 2026 concept (CC BY 4.0).
  - **LC25** -- open-wheel 2025 car (CC BY 4.0).
  - **LC-LMDH** -- endurance prototype (CC BY 4.0).
  - **M4 GT3** -- BMW M4 GT3 Evo (CC BY-NC-SA 4.0).
  - **AMG GT3** -- Mercedes-AMG GT3 Evo with its factory Red Bull Racing livery (CC BY-NC-SA 4.0). Its paint swatches are disabled because the livery is baked into the body.
  - **911 GT3 RS** -- Porsche 911 GT3 RS (992) (CC0).
  - **296 GT3** -- Ferrari 296 GT3 (CC0).
  - **VXR-12** -- mid-engine V12 supercar (CC0).
  - **E-GT** -- electric grand tourer, with an EV engine voice (CC0).
  - **V8 '69** -- fastback muscle car (CC0).
  - **OMNI** -- Maruti Omni, from a Suzuki Every model (CC0). The body carries model paint, so its swatches are disabled.
  - **TARMAC GT** -- the house sports coupe (CC0).
- **Garage studio.** Every movable body gets three paint zones (where the mesh exposes them), four paint finishes, glass tint, rim and caliper colour, wheel size, ride height, and per-car power/grip/brake/steering tune. Five liveries -- Works, Tarmac, Azzurro, Verde and Notte -- are one-click presets on top of the same paint zones. Each car saves its own setup in `localStorage`; Randomize and Full Reset are one click away. The AMG's factory livery and the Omni's model paint stay fixed, and unavailable paint zones read `N/A` instead of silently doing nothing. Wheel and steering rigs are rebuilt at load time, and embedded cockpit/bumper/chase camera anchors are read from the GLB metadata.
- A generic third-party GLB adapter handles unfamiliar wheel naming: it recognises LibreCorsa's `WHEEL_LF` nodes, descriptive hubs such as `wheel_front_L`, loose tyre meshes, and one baked low-poly mesh whose wheel discs are separate geometry islands (the Omni). Material roles for rims, calipers and glass are classified by name across all twelve bodies.
- A procedural open-wheeler remains as a loading/error fallback, so the menu is never empty and the game still runs if a GLB fails to decode.
- Two original closed circuits built from the same spline tool:
  - **Tarmadrome GP** -- 5.34 km, 14 turns, long sweepers, esses and a hairpin. Default.
  - **Tarmadrome Club** -- 1.66 km, 12 turns.
- Circuit furniture scaled per layout: kerbs, edge lines, gravel traps, run-off aprons, barriers with posts, tyre walls, advertising boards, a start gantry with working lights and a sponsor bridge.
- Pit lane, continuous pit wall, garage building, timing tower and three grandstands with tiered seating, roofs and instanced spectators.
- Environment: terrain heightfield blended into a flat verge, conifer and broadleaf tree belts, bushes, marshal posts, layered mountain ridges with snow caps, drifting sprite clouds and distance fog.
- Arcade handling at a fixed 120 Hz: engine fade, braking, reverse, quadratic drag, lateral grip with a force cap, speed-sensitive steering, handbrake.
- Road, kerb and grass surfaces with different grip and top speed.
- Barrier collisions use four corner probes. The car is pushed back inside the outer barrier or pit wall instead of escaping into the scenery, with speed scrub, camera shake and a generated impact sound.
- Start-light countdown, lap counting, per-layout best-lap records in `localStorage`, live delta and a minimap.
- Chase, cockpit (model camera anchor) and bumper cameras with speed-based FOV.
- HUD with lap/tower timing, rev LEDs, speed, gear, throttle/brake bars and surface state, plus menu and pause screens.
- A four-oscillator layered engine (V12, V10, V8, flat-six, kei and EV voices) with exhaust noise, a low-pass filter and a compressor, plus wind, tyre-scrub, gearshift and impact layers. Volume and mute live in the garage top bar. No audio files.
- A garage-style menu with a scrollable vehicle rail, live 3D stage, paint/wheels/tune tabs, stat bars and a one-click race start. Car, setup, livery, volume and circuit choices persist in `localStorage`.

## What was cut on purpose

| LibreCorsa | TARMAC |
| --- | --- |
| 500 Hz physics, 2 kHz substeps, tyre thermodynamics | 120 Hz arcade model, one grip curve |
| 24 circuits, 40 layouts, hosted GLB assets | two original spline circuits |
| 20+ cars with per-car physics and cockpits | twelve bodies sharing one handling model, tuned per car |
| Career, AI races, pit stops, flags, VSC | single car, open practice |
| P2P and scheduled multiplayer | none |
| Accounts, leaderboards, stats | local best lap per layout |
| Wheel FFB, VR, triple screens, telemetry | keyboard and gamepad |
| Rain, time of day, dynamic rubber | fixed dry afternoon |
| Next.js static app + Cloudflare Worker | Vite static build, no server |

## Code map

```
index.html            garage studio, HUD, start lights and credits markup
src/main.js           renderer, sky/sun, loop, countdown, lap logic, cameras
src/car-model.js      GLB loading, paint zones, wheel rigging, material roles, model cache
src/customization.js  per-car setup model, presets, tuning maths and persistence
src/car-mesh.js       procedural fallback car
src/track.js          layout definitions, centreline, terrain, scenery
src/car-physics.js    pure vehicle model, testable in Node
src/input.js          keyboard and gamepad
src/audio.js          layered engine, wind, tyre and impact audio
src/style.css         garage studio, HUD, pause and responsive layout
src/fonts/            bundled Chakra Petch woff2 (OFL)
public/models/        twelve GLB bodies: LC26, LC25, LC-LMDH, M4 GT3, AMG GT3, 911 GT3 RS, 296 GT3, VXR-12, E-GT, V8 '69, OMNI, TARMAC GT
scripts/smoke.mjs     physics checks, no browser needed
scripts/capture.mjs   headless browser checks and screenshots
scripts/diag.mjs      loads the page and reports console/page errors
scripts/prod-check.mjs production-build smoke check
```

## Tests

```bash
npm run smoke      # acceleration, top speed, braking, steering, surfaces
npm run capture    # headless browser flow + screenshots
npm run diag       # page-error check against the dev server
```

`npm run capture` drives the game in headless Edge through Playwright: it waits for the GLB to decode, checks all twelve car chips and that every body reports a four-wheel rig, one active rail row and plausible dimensions, checks livery persistence and that the AMG and Omni disable the swatches, then exercises the studio: paint, finish, tint, rims, calipers, wheel size, ride height and tune, including a reload to prove the setup and volume persist and a Full Reset. It starts the race, crosses the finish line, checks lap 2 and the best time, cycles the three cameras, verifies pause freezes the clock, verifies restart, and drives into the barrier to confirm the car is stopped instead of leaving the track. It also asserts a fresh profile opens at 80% volume. It needs the dev server running and Edge installed. Screenshots are written to the OS temp directory.

`npm run build && npm run preview`, then `npm run check:prod` loads the production build, drives for two seconds and confirms there are no errors and the dev-only test hook is absent.

## Licence and attribution

The TARMAC code, circuits, liveries, customization studio and procedural art are original. The Porsche 911 GT3 RS, Ferrari 296 GT3, Maruti Omni, TARMAC GT, VXR-12, E-GT and V8 '69 meshes are reused under [CC0](https://creativecommons.org/publicdomain/zero/1.0/); the three open-wheel/prototype car meshes are reused under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the BMW and Mercedes-AMG meshes are reused under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Authors, source links and the changes made are listed in [CREDITS.md](CREDITS.md) and in the in-game credits panel. Chakra Petch is bundled under the SIL Open Font License.

TARMAC is a free, non-commercial project. The CC BY-NC-SA bodies may not be used in a commercial release; remove `public/models/bmw/` and `public/models/amg/` or obtain separate permission before monetising. See [CREDITS.md](CREDITS.md) for the full licence breakdown.

TARMAC is not affiliated with LibreCorsa. LibreCorsa's code is AGPL-3.0 and its name and logos are separately protected, so this project uses a different name and its own circuits. No LibreCorsa circuit assets, sounds, or branding are included.
