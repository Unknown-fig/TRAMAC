# Architecture notes

Reverse-engineering scope: the public site and its documentation were inspected to find the core loop worth keeping and the complexity worth removing. No LibreCorsa code, circuits, sounds or branding were reused. Twelve car bodies are reused: seven published under CC0, three under CC BY 4.0 and two under CC BY-NC-SA 4.0, so this stays a free, non-commercial build. See `CREDITS.md` for authors and changes.

## What the target is (observed)

- `GET https://librecorsa.org/` returns a Next.js app shell: `_next/static` chunks, self-hosted Chakra Petch and Geist fonts, dark theme, Cloudflare in front. The marketing page is server-rendered Next.js.
- `/play` is a 44 KB shell. The actual game loads from client chunks, which is consistent with a static-exported single-page app.
- The repository README states the stack and scale: Next.js 16 static export, React 19, Three.js/WebGL2, Web Audio, WebRTC, WebHID, Tailwind 4. It lists 500 Hz physics with 2 kHz substeps, a thermal tyre model, double-wishbone suspension, 24 circuits, 20+ cars, career mode, AI races with pit stops, P2P multiplayer, FFB, VR and 12 languages.
- The README also states that car and circuit assets are not in the repository; they are hosted separately and fetched at runtime. A clone runs but has no content until assets are fetched.

## Where the complexity actually lives

1. Content pipeline: licensed 3D models, track GLBs, audio banks, liveries, mod packaging, R2 hosting.
2. Simulation depth: per-car physics, tyre temperature and wear, aero modes, suspension geometry, validation against MoTeC logs, CI physics suites.
3. Game systems: race control, AI strategy, career progression, netcode, replay, telemetry, input devices.
4. Platform: static export plus a Cloudflare Worker, service worker offline cache, desktop/Android wrappers, WebHID.

Reproducing all four is a multi-year solo project. Reproducing the feel of driving a lap is a weekend.

## The loop that was kept

Pick a car, drive out of a corner, chase a lap time. Everything in the build serves that: a track with real geometry, a car that rotates and slides predictably, a speed sensation, and a clock.

## Substitutions

| Original approach | Simpler approach | Why it still works |
| --- | --- | --- |
| Hand-modelled circuits with physics meshes | Four closed polar-spline layouts at 760 points for the 5.34 km GP, 720 for Coast, 640 for National and 560 for the 1.66 km club loop, plus a hand-built stadium oval driven through `pathAt(t)`. Elevation-aware ribbon meshes, kerbs, gradients and a nearest-segment query | Gives a real racing line, kerbs, gradients and lap distance for a few hundred lines |
| 500 Hz rigid-body sim with Pacejka tyres | 120 Hz bicycle model with slip decay and a lateral force cap | Same inputs and outputs at the arcade level: grip, understeer, power slides |
| Per-car physics and setups | One handling model with per-car class multipliers and a saved power/grip/brake/steering tune | Twelve bodies share a predictable feel but each class and setup drives differently |
| Hosted GLB cars and a content pipeline | Twelve local GLB bodies (seven CC0, three CC BY 4.0, two CC BY-NC-SA 4.0) with a runtime paint, wheel and tune studio, and the procedural car as fallback | Reuses real licensed meshes without a backend or an asset fetcher |
| Race control, AI, career | Practice laps with a per-layout best-lap record | The core reward is the lap time |
| Multiplayer, accounts, leaderboards | `localStorage` | No server, no privacy surface |

## Deliberate choices

- Fixed 120 Hz physics with an accumulator, render at display rate. Frame-rate independent without the cost of 2 kHz substeps.
- Global nearest-point scan over the active layout (560-760 segments). At 120 Hz that is roughly 67k-91k checks per second, cheap, and it stays correct through spins and reversing.
- Lap progress accumulates signed centreline distance, wrapped to the shorter side and clamped per step, so cutting across the infield cannot complete a lap.
- Out-of-bounds handling is explicit rather than a free drive into the scenery. Each physics step tests the four car corners against the outer barrier and the closer inner pit wall, pushes the body back inside, cancels outward velocity, scrubs speed on a hard hit and triggers camera shake plus a generated impact sound. Two passes settle a corner pinched between walls.
- If the car is ever outside the flat track corridor, its visual height follows the terrain heightfield rather than the distant centreline, so it cannot sink through a hillside or fall to the bottom of the map.
- Cockpit and bumper cameras use the anchors embedded in each GLB (`extras.cameras`). The game falls back to hand-tuned constants while the model is decoding or if it fails. Both mounts are rigid to the car body, with only a slow low-amplitude vibration and a mild FOV curve, so kerbs and bumps are felt in the chassis rather than translated into view shake. Cockpit view asks the model to hide its driver head; the GLB bodies ship without one, but the procedural fallback has a helmet that would otherwise block the view.
- Paint is applied per material zone. Ten of the twelve bodies expose a body-paint material; the AMG body carries a baked factory livery and the Omni carries model paint, so their swatches are disabled instead of pretending the recolour took effect. Where a body exposes only one paint zone, the other zone controls are disabled and read `N/A`. Rim, caliper and glass materials are classified from their names by word token (not substring), because the twelve imports do not share a naming convention; tire, brake-disc and mirror-glass materials are excluded so the wheel and tint controls only touch the intended parts.
- The studio stores one setup per car: three paint colours, finish, glass tint, rim and caliper colour, wheel scale, ride height and four tuning multipliers. `src/customization.js` owns defaults, validation, presets, randomization, stat maths and persistence; `src/car-model.js` exposes the setters that apply that setup to the live model.
- Third-party bodies do not follow the LibreCorsa rig conventions. `src/car-model.js` resolves wheels in order: exact `WHEEL_LF`/`RF`/`LR`/`RR` nodes, descriptive hubs such as `wheel_front_L`, loose `Tire` meshes, and finally a single baked low-poly mesh whose wheel faces are separate geometry islands. Every wheel is reparented to a pivot at its measured centre; the spin axis is taken from the wheel's smallest bounding-box dimension, and steering rotates the front pair about Y. Because bodies rotated to face +Z roll about a local axis that may point backwards, each wheel also carries a spin sign derived from the body's orientation, so forward motion always turns all four wheels the same way in world space.
- The Maruti Omni is one baked mesh. Its wheel faces are found by union-find over the index buffer, filtered to the common wheel height and radius, then cut into four wheel meshes with their own geometry bounds; the remaining triangles stay on the body. This is the only body whose geometry is edited at runtime.
- Visual fidelity is procedural rather than asset-driven apart from the cars. The terrain is a heightfield blended to a wide flat verge around the road, so coarse triangles can never rise through the asphalt on elevation changes. Crowds are instanced boxes plus a fine noise texture; mountains are vertex-coloured ridge rings; clouds are soft elliptical sprites. `track.animate(dt, elapsed)` drifts the clouds, waves the start-line flags, circles bird flocks and sways instanced verge grass, so the world is never a still frame.
- The Strip exists for straight-line running. It is a 4.38 km stadium oval with two 1.5 km straights and 220 m wide bends, built by `pathAt(t)` instead of a polar radius. It keeps the same closed-spline pipeline, so lap counting, the minimap, barriers and pits all work unchanged while the driver can hold full throttle for most of a lap.
- The start sequence runs a 4.6 s light countdown; the dev hook skips it in tests so the lap assertions stay deterministic.
- Pausing freezes the clock and shows Resume and Quit. Quit calls the same `resetCar()` path as Restart, restores the menu camera and studio overlay, and restores the fallback driver head; no page reload and no lost setup.
- Render cost is adapted rather than fixed. The device pixel ratio is capped at 1.5, the internal render scale moves between 0.72 and 1.0, antialiasing is requested only when the device can afford it, the shadow map is 1536 px, and distant instanced trees, bushes and spectators do not cast shadows. HUD and minimap DOM work runs at 30 Hz and 20 Hz instead of every frame.
- Crowd audio is synthesized, not sampled. A filtered noise bed sits under the engine, `cheer(intensity)` adds a swell of band-passed noise and staggered claps when the lights go out, and `audio.update` turns sustained cornering load into scattered trackside claps. Everything goes through the same compressor and volume/mute controls as the engine.
- Car, setup, layout and volume choices persist in `localStorage` (`tarmac.car`, `tarmac.custom.<id>`, `tarmac.layout`, `tarmac.volume`, `tarmac.muted`); best laps are keyed per layout (`tarmac.bestLap.<layoutId>`). A missing numeric key falls back to its default instead of `Number(null)`, so a fresh profile opens at 80% volume.


## Verification

- `scripts/smoke.mjs`: 0-100 km/h, top speed (about 257 km/h), braking, steering direction, slip bound, grass penalty, reverse cap, 100 km/h turning radius (about 64 m).
- `scripts/capture.mjs`: real browser run. Waits for the GLB to decode, checks all twelve car chips and that every body reports a four-wheel rig, one active rail row and plausible dimensions, verifies livery selection/persistence and that the AMG and Omni disable the swatches, exercises the studio (paint, finish, tint, rims, calipers, wheel size, ride height and tune), reloads to prove the per-car setup and volume persist, then resets it. It cycles all five layouts in order (`gp, club, national, coast, straight`), asserts the Strip's 4.38 km length and stadium-oval spans, and checks `track.animate` exists. It starts the race, calls the cheer and clap hooks without errors, crosses the line, asserts lap 2 and a saved best, cycles all three cameras, asserts pause freezes the clock, quits to the garage and asserts the studio overlay returns, asserts restart resets lap and progress, and aims at the barrier at 60 m/s to assert the car stays inside the wall and loses speed. Screenshots are written outside the repo.
- `scripts/diag.mjs`: loads the dev page, waits 5 s, and prints console events, page errors, and a check that the test hook and overlay exist. Used to catch runtime regressions that the driven flow may skip.
- Dev-only `window.__tarmac` hook is used by the capture script and is absent from production builds. It exposes `snapshot`, `skipCountdown`, `armLap`, `parkAt`, `carY`, `selectCar`, `selectLivery`, `selectLayout`, `selectTab`, `modelReady`, `modelStatus`, `modelInfo`, `carId`, `cars`, `liveryId`, `custom`, `stats`, `volume`, `muted`, `layouts`, `renderScale`, `cheer` and `clap` for deterministic tests and screenshots.
