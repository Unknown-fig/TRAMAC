# TARMAC

**A browser racing game built to ship, not to simulate.** Twelve licensed car bodies, a full paint and tune studio, all 24 hand-authored Grand Prix circuits of the 2026 calendar at their real lap lengths, F1-style weather and tyre compounds, named rival drivers with team radio, a helmet and driver profile studio, a 24-round career mode, and a lap clock. Three.js + Vite, fully static: no backend, no accounts, no runtime asset fetches.

[![build](https://github.com/Unknown-fig/TRAMAC/actions/workflows/ci.yml/badge.svg)](https://github.com/Unknown-fig/TRAMAC/actions/workflows/ci.yml)
[![demo](https://img.shields.io/badge/play-in%20browser-e10600)](https://unknown-fig.github.io/TRAMAC/)
[![licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)
[![three.js](https://img.shields.io/badge/three.js-r187-black)](https://threejs.org)
[![vite](https://img.shields.io/badge/vite-8-646CFF)](https://vite.dev)

**[Play in the browser](https://unknown-fig.github.io/TRAMAC/)** · [Architecture notes](ARCHITECTURE-NOTES.md) · [Credits](CREDITS.md)

![TARMAC garage studio](docs/screenshots/garage.png)

| Chase camera, Autodromo Nazionale Monza | Cockpit camera |
| --- | --- |
| ![Chase camera](docs/screenshots/drive.png) | ![Cockpit camera](docs/screenshots/cockpit.png) |

![Start lights](docs/screenshots/start-lights.png)

## At a glance

| | |
| --- | --- |
| **What** | Single-page 3D racing game, desktop-first, keyboard, wheel/gamepad and phone controller |
| **Stack** | Three.js, Vite, vanilla JS (no framework), Web Audio, Canvas HUD |
| **Sim** | Fixed 120 Hz physics loop with an accumulator; WebGL scene paced to the state and locked to display-refresh ticks (60 fps driving/replay/photo, 30 fps garage, 15 fps paused/results), forcing an immediate redraw when steering or pedals change |
| **Content** | 12 GLB car bodies, 24 hand-authored GP circuit layouts, 11 named rival drivers across 11 teams, 100% procedural scenery |
| **Persistence** | `localStorage` only: per-car setup, layout, weather, tyre compound, volume, driver profile, helmet, career save, best laps, ghosts, medals, challenge records, mode, difficulty, phone pairing |
| **Tests** | Node physics suite + headless Playwright flows + feature checks + production build check |
| **Deploy** | Static build to GitHub Pages via Actions |

## Run it

```bash
npm install
npm run dev        # http://localhost:5173, phone controller on :4174 (HTTPS :4175)
```

```bash
npm run build      # production bundle to dist/
npm run preview    # serve the build at http://localhost:4173
npm run controller # standalone phone-controller server, if you are not running Vite
```

The static build stays fully static. The phone controller is an optional companion server that Vite starts on port `4174` for dev and preview; it is only reachable on your local network. The same server also listens over HTTPS on `port + 1` (`4175` by default) so the phone page is a secure context and gyro steering works.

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
- Keyboard, wheel/gamepad and phone input merge live: the strongest steering wins, the highest throttle and brake win, and handbrake is OR. Analog steering sources (wheel, stick, phone gyro or drag) set the wheels directly, while binary keyboard keys keep the short steering ramp.

Force feedback is not implemented: a wheel works as an input device, with no motor torque.

### Phone as a controller

1. Run `npm run dev` (or `npm run preview`, or `npm run controller` alongside a static build).
2. Open **Controls** and press **Connect Phone**. A four-character room code, a QR code and a link appear, and the pairing is saved on the game side (`tarmac.phone.room` / `tarmac.phone.url`).
3. Scan the QR code, or open `https://<your-computer-lan-ip>:4175/controller` on the phone and type the code. The first visit shows a warning for the local self-signed certificate: choose **Advanced → Proceed** once. The secure page is what lets the browser expose motion events for gyro steering.
4. Both devices must be on the same Wi-Fi network. The game lists Wi-Fi/Ethernet addresses ahead of VPN, Hyper-V and other virtual adapters, so the QR code points at the network the phone can actually reach. If the page still will not load, allow Node.js through the Windows firewall.

The phone page is a full controller and presents horizontally by default, even when the phone is held upright: on a portrait viewport the shell is rotated 90 degrees clockwise into the 844x390-style landscape grid, while a naturally landscape viewport stays unrotated. The header layout toggle switches between landscape and portrait and remembers the choice in `tarmac.phone.layout` (`landscape` is the default). The room gate always stays upright for pairing. Landscape is the primary layout: the steering pad fills the left side like a wheel, while telemetry, pedals and the command bar stack in the right column. The portrait fallback stacks a full-width drag steering pad over two large throttle/brake pedals and a two-row command bar. The command bar carries **Start / Resume** and **Handbrake** on top and **Pause / Camera / Gyro** below, plus live speed/gear/lap/time telemetry and haptic feedback on impacts and the start. Tap the room chip to type a different code without reloading (Cancel keeps the current link; switching rooms resets inputs and telemetry).

**GYRO** switches from drag steering to phone motion. Hold the phone like a wheel and rotate it left or right; the angle is measured against the pose captured when gyro was enabled, so it does not matter how far the phone is tilted back. It maps all four screen orientations, re-centres when the phone is rotated, laid flat or the controller layout is switched, and ignores the compass. **ZERO** re-calibrates the current pose as straight, and **SENS** scales steering from 0.5× to 2.0× (`tarmac.phone.gyroSens`). Gyro needs `DeviceOrientationEvent`, which browsers expose only in a secure context, so the pairing link uses HTTPS. On iOS, tap **GYRO** and allow motion access when prompted; if motion is blocked, allow it in the browser's site settings. Every tilt is pushed to the game the moment the sensor event fires (a 30 Hz keepalive only refreshes a steady pose), so gyro steering has no added send-timer delay. Fused orientation lags the wrist slightly, so the page also asks for `DeviceMotionEvent` and adds a short 60 ms lead from the raw rotation rate while the phone is actually turning; the lead drops to zero on the next still sample or after 140 ms without motion data, so a steady pose maps to the exact same steering angle. The device z-axis direction is checked against observed roll so the lead cannot turn the wrong way.

The controller server keeps plain HTTP on `4174` for the game relay and as a fallback, and serves the phone page over HTTPS on `4175`. If HTTPS cannot start, the pairing link falls back to HTTP and every control except gyro still works. The self-signed certificate is cached in `.tarmac-cache/controller-tls.json` and regenerated automatically when the laptop's LAN addresses change. A local page dials the relay over `ws://127.0.0.1:4174`; the HTTPS deployment (or any HTTPS-served page) cannot use plain LAN sockets, so it tries the relay on the same machine over loopback instead (`http://127.0.0.1:4174`, then `https://127.0.0.1:4175`, and the matching `ws://`/`wss://` socket). Some browsers gate that behind a local-network permission prompt; if it is denied or the server is not running, the sheet shows a clear message pointing at `npm run dev` and `http://localhost:5173`.

The link survives interruptions on both sides. Disconnecting or reloading the game keeps the saved room code and URL, so **Reconnect Phone** reuses the same pairing; **New Code** is an explicit action that swaps the relay room, rewrites the link/QR and abandons the old code. If the PC link drops, the phone stays in the room, shows a game-offline banner and relinks automatically when the game reconnects to the same code. Pairing a new game tab replaces the stale game socket without asking the phone to re-pair.

While racing, the HUD phone pill and the pause card's **Phone** button open the Controls sheet (the HUD pill auto-pauses first); the main phone button always shows the current link state (`Connect Phone`, `Reconnect Phone`, `Connecting…`, `Waiting for Phone`, `Phone Linked`).

The phone link is local-network only: the game must be on the same machine as the controller server (`npm run dev`, `npm run preview`, or `npm run controller`). The hosted HTTPS page attempts the loopback relay when its browser permits local-network access; otherwise use the local dev/preview build for phone control.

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

- **Garage studio.** Three paint zones on every body that exposes them, four finishes, glass tint, rim and caliper colour, wheel size, ride height, and per-car power/grip/brake/steering tune. Five one-click livery presets (Works, Tarmac, Azzurro, Verde, Notte). Each car saves its own setup; Randomize and Full Reset are one click away. Unavailable paint zones read `N/A` instead of silently doing nothing, and the AMG's baked livery and the Omni's model paint disable their swatches rather than pretending the recolour took effect. The **DRIVER** tab edits the driver's name, race number and helmet (pattern, visor and three colours) — see below.
- **Generic GLB adapter.** The third-party bodies do not share a rig convention, so wheel resolution falls through `WHEEL_LF/RF/LR/RR` nodes, descriptive hubs such as `wheel_front_L`, loose tyre meshes, and finally a single baked low-poly mesh whose wheel discs are separate geometry islands. Material roles for rims, calipers and glass are classified by word token across all twelve bodies.
- **Procedural fallback car** so the menu is never empty and the game still runs if a GLB fails to decode.

### Circuits and world

- **All 24 Grand Prix circuits of the 2026 calendar**, hand-authored as control-point sketches that follow each venue's corner sequence, smoothed with Chaikin corner cutting, centred and then rescaled so the driven centreline is exactly the venue's official lap length to the metre (raw chord length matches the official figure to under 0.0005%). These are approximations built for gameplay, not official track data. The garage footer shows every round as a 12×2 picker (four rows on phones) with the venue's three-letter code:

  | Circuit | Length | Surface | Character |
  | --- | --- | --- | --- |
  | Autodromo Nazionale Monza | 5.793 km, 11 turns | Road | flat Temple of Speed: long straights, Rettifilo chicane, Lesmos, Parabolica |
  | Circuit de Monaco | 3.337 km, 19 turns | Street | tight street loop: Casino Square, Grand Hotel hairpin, tunnel, harbour chicane |
  | Silverstone Circuit | 5.891 km, 18 turns | Road | fast and flowing: Abbey, Maggotts-Becketts-Chapel esses, Hangar straight, Stowe |
  | Circuit de Spa-Francorchamps | 7.004 km, 19 turns | Road | Eau Rouge/Raidillon climb, Kemmel straight, roughly 30 m of elevation change |
  | Autódromo José Carlos Pace (Interlagos) | 4.309 km, 15 turns | Road | anti-clockwise: Senna S, Reta Oposta, Ferradura, Junção |
  | Albert Park Circuit (Melbourne) | 5.278 km, 14 turns | Park | lakeside parkland loop: fast Turns 1-3, chicane, tight final complex |
  | Shanghai International Circuit | 5.451 km, 16 turns | Road | the "Shang" snail: tightening Turns 1-4 spiral, multi-apex complex, long hairpin |
  | Suzuka International Racing Course | 5.807 km, 18 turns | Road | flowing figure-eight character: first-curve sweep, climbing esses, Degner, 130R |
  | Bahrain International Circuit | 5.412 km, 15 turns | Road | stop-and-go desert loop: long straight, Turn 1 braking zone, Turn 8 hairpin |
  | Jeddah Corniche Circuit | 6.174 km, 27 turns | Street | fastest street circuit: high-speed sweeps along the Red Sea corniche |
  | Miami International Autodrome | 5.412 km, 19 turns | Road | stadium infield section and a 180-degree final complex |
  | Circuit Gilles Villeneuve (Montreal) | 4.361 km, 14 turns | Park | island park loop: Casino straight, Turn 6 hairpin, Pont de la Concorde, final chicane |
  | Circuit de Barcelona-Catalunya | 4.657 km, 14 turns | Road | long main straight uphill to Turn 1, Turn 3 sweep, stadium final sector |
  | Red Bull Ring (Austria) | 4.318 km, 10 turns | Road | steep alpine climbs: uphill Turn 1, fast downhill sweep, tight final two corners |
  | Hungaroring | 4.381 km, 14 turns | Road | tight dusty bowl: constant medium-speed corners with almost no rest |
  | Circuit Zandvoort | 4.259 km, 14 turns | Road | dune circuit: fast banked opening sweep, technical middle, flat-out final corner |
  | Madring (Madrid) | 5.474 km, 22 turns | Road | modern street circuit around the IFEMA exhibition centre |
  | Baku City Circuit | 6.003 km, 20 turns | Street | flat-out run past the old city walls, tight castle section, 2.2 km main straight |
  | Marina Bay Street Circuit (Singapore) | 4.940 km, 19 turns | Street | floodlit 90-degree street loop, Anderson Bridge, long final straight |
  | Circuit of the Americas (Austin) | 5.513 km, 20 turns | Road | uphill Turn 1 hairpin, fast esses, long back straight, stadium section |
  | Autódromo Hermanos Rodríguez (Mexico City) | 4.304 km, 17 turns | Road | high-altitude loop: long straight, fast esses, stadium hairpin, Peraltada |
  | Las Vegas Strip Circuit | 6.201 km, 17 turns | Street | flat-out dash down the Strip, Koval Lane chicane, sweeping final corner |
  | Lusail International Circuit (Qatar) | 5.419 km, 16 turns | Road | flowing high-speed sweeps: long straight, Turn 1 complex, medium-speed esses |
  | Yas Marina Circuit (Abu Dhabi) | 5.281 km, 16 turns | Road | marina loop: long straight, tight marina hairpin, floodlit hotel section |
- Each layout declares its own surface label (`Road`, `Street` or `Park`) shown in the circuit spec and HUD, plus an elevation profile, fog distance and pit side. The pit lane, wall, garages and timing tower are cut on the infield side regardless of the loop's winding, and the grandstands sit opposite the pits. Scenery (trees, bushes, grass tufts) is placed with a whole-centreline clearance test, so nothing lands on the road, kerbs, gravel, barriers, grandstands or pit complex even where a winding lap passes close to itself.
- Circuit furniture scaled per layout: kerbs, edge lines, gravel traps, run-off aprons, barriers with posts, tyre walls, advertising boards, a start gantry with working lights, and a sponsor bridge.
- Pit lane, continuous pit wall, garage building, timing tower, and three grandstands with tiered seating, roofs and instanced spectators.
- Environment: terrain heightfield blended into a flat verge, conifer and broadleaf tree belts, bushes, instanced grass tufts on the verge, marshal posts, layered mountain ridges with snow caps, drifting sprite clouds, circling birds, wind-animated start-line flags and distance fog.

### Weather and tyres

- **Four track conditions**: `CLEAR`, `OVERCAST`, `LIGHT RAIN` and `HEAVY RAIN`, picked in the garage **TYRES** tab (hidden in the minimap chip while driving). Each condition reshapes the whole scene — sky dome colours and sun strength, hemisphere and sun light, fog distance and tint, exposure — and sets track wetness (dry, damp, wet sheen, standing water), animated rain streaks (495 or 1100 instances) and overall grip loss (100%, 98.5%, 90% or 80% even on the right tyre).
- **Five F1-style compounds**: `SOFT` (red S), `MEDIUM` (yellow M), `HARD` (white H), `INTERMEDIATE` (green I) and `WET` (blue W). Slicks lose grip sharply as the track wets up; intermediates peak on a damp track and wets on standing water. Each garage card shows dry and wet grip and the compound's pace; the HUD shows the fitted compound, a live life bar and a status line (`OPTIMAL`, `MATCHED`, `OFF PACE` or `WRONG TYRE`) that warns in red when the compound is wrong for the weather.
- **Handling and wear are physical, not cosmetic.** Weather and compound multiply the tuned power, grip, brakes and steering, and tyres wear per metre travelled (faster on the wrong compound, plus kerbs ×1.25 and grass ×1.5). Worn tyres lose grip progressively; the default clear/medium setup on fresh tyres leaves the tuned handling exactly unchanged. Fitting new tyres or quitting to the garage resets wear; restarting resets wear too.
- **Conditions are part of the event.** Daily and weekly challenges seed their own weather and tyre compound along with the circuit, car and tune, show them on the challenge tile, lock the pickers for the event and restore your garage setup on exit. In a race, the AI field slows to match the conditions. Weather and compound persist in `tarmac.weather` and `tarmac.tyre`.

### Drivers, teams, radio and career

- **Driver profile and helmet studio.** The garage **DRIVER** tab holds your driver name (up to 14 characters), race number (1–99) and a helmet designer: five patterns (`STRIPES`, `SPLIT`, `CHEVRON`, `BAND`, `SOLID`), five visors (`SMOKE`, `GOLD`, `MIRROR`, `BLUE`, `RED`) and primary, secondary and accent colours, with a live 78 px preview. The name, number and helmet appear on the garage header chip, the launch-stage driver card, the 3D car's cockpit helmet, the race HUD, the timing tower, the results list, the podium and the share card. They persist in `tarmac.driver` and `tarmac.helmet` and are restored on reload.
- **Eleven named rivals across eleven teams.** `src/characters.js` defines the grid — drivers such as V. KOVAC (AURORA), R. TANAKA (KESTREL) and the rest of the field — each with a number, country, team, team colour, tier, personality, bio, signature helmet, starting rivalry heat, victory taunts and radio lines. Teams sit on a tier ladder from the front-running works entries down to the ARROW underdog outfit, each with its own objective. Race grids, results, podiums and the career hub use these identities instead of anonymous placeholder labels.
- **Deterministic race engineer and rival radio.** Race engineer MAYA (`RACE ENGINEER`) and rival drivers talk over a HUD radio feed capped at three visible messages with timed expiry. Messages cover lights out, the go call, lap calls, weather, overtakes, off-track excursions, wall hits, tyre wear, finish, win, lose, pre-race taunts and retirement. Every line comes from pure seeded functions (`engineerLine`, `rivalLine`, `pickLine` over `mulberry32`) in `src/characters.js`, so the same session produces the same messages and the copy is unit-tested in Node without a speaker.
- **Career mode.** The garage **CAREER** button opens a hub showing your driver profile and helmet, team objective progress, contract offers, the 12-driver championship standings, rivalry heat bars and all 24 rounds of the season calendar. A new career starts at ARROW (tier 3, 18-point objective) and runs one three-lap race per round through all 24 circuits, each with its own fixed weather and tyre compound; event conditions are locked for the round and the garage's layout, weather and tyre are restored when you quit back to the hub. Points follow the top-ten table (25, 18, 15, 12, 10, 8, 6, 4, 2, 1; DNF scores zero), rivals score in their seeded form order, and contact and clean passes build rivalry heat. Completing round 24 locks the season, records a season summary and opens contract talks with every team whose score threshold you meet; signing a new contract carries your profile into the next season. Your team name and colours replace `TARMAC` on the HUD, results and share card during a career round. Career results show points earned, best lap, season points and championship position, with share-card downloads named `tarmac-career-s{season}-r{round}.png`. Progress persists in `tarmac.career`.

### Driving

- Arcade handling at a fixed 120 Hz: engine fade, braking, reverse, quadratic drag, lateral grip with a force cap, speed-sensitive steering and handbrake. Analog steering sources (phone gyro/touch, wheel, stick) apply directly to the wheels; binary keyboard input keeps the short input ramp (`steerRate`).
- Road, kerb and grass surfaces with distinct grip and top speed.
- Barrier collisions use four corner probes. The car is pushed back inside the outer barrier or pit wall, with speed scrub, camera shake and a generated impact sound.
- **Rivals collide and take damage.** In a race the player and each rival are oriented boxes tested with a separating-axis check. Contact separates the cars, scrubs the player's speed, kicks the rival's lane and yaw, and adds `0–100%` player damage (rivals track their own damage too). Damage trims power, grip, brakes and steering, shows in the HUD damage row with a red screen vignette, and adds frame smoke past 32%; rivals lose pace as they take damage, up to 38%. Contacts throw pooled sparks, smoke puffs and a flash, add camera shake, play a clash sound and send an `impact` event to the paired phone. Contact damage scales with the chosen difficulty.
- **Retirement at 100% damage.** A race car at 100% damage retires instead of driving on: driver input is ignored, the car brakes to a stop without reversing, and the race ends as a DNF once it is nearly stationary (or after 12 seconds). Restarting, quitting to the garage or starting a new race clears damage, retirement, effects and handling.
- Start-light countdown, lap counting, per-layout best-lap records, live ghost delta and a minimap.
- Chase, cockpit (model camera anchor) and bumper cameras with speed-based FOV. The cockpit and bumper mounts are rigid to the body with only a slow, low-amplitude vibration, so bumps do not translate into view shake.
- HUD with lap and tower timing, rev LEDs, speed, gear, throttle/brake bars and surface state.
- Pause card with Resume and Quit to Garage; quitting resets the race and returns to the studio without reloading.
- Four-oscillator layered engine (V12, V10, V8, flat-six, kei and EV voices) with exhaust noise, low-pass filter and compressor, plus wind, tyre-scrub, gearshift and impact layers. A filtered crowd bed swells into a synthesized cheer and scattered claps when the lights go out, and hard cornering triggers trackside claps. Volume and mute live in the garage top bar. **No audio files.**
- Render cost is kept down on three fronts. The WebGL scene is paced to what the current state can show and locked to integer display ticks (60 fps while driving, replaying or in photo mode; 30 fps for the garage turntable; 15 fps for paused/results backdrops, while DOM menus stay at native refresh), so a 120-240 Hz display no longer renders idle frames several times faster than a 60 Hz one. Scenery animation and rain step only on rendered frames, HUD/minimap DOM work runs at 30 Hz/20 Hz and only during a live unpaused session, audio parameters update at 30 Hz (the Web Audio graph does its own smoothing), and phone telemetry is only built and sent while a phone is actually connected. Steering or pedal changes force a redraw on the next animation frame instead of waiting for the render divider, so input is never held back by a skipped tick. On top of that, the device pixel ratio is capped at 1.5, the adaptive render scale moves between 0.72 and 1.0 when the average frame misses 60 fps, antialiasing is requested only when the device can afford it, the shadow map is 1536 px, and distant instanced scenery does not cast shadows.

### Ghosts, medals, challenges, races and replays

- **Ghost car.** Your best lap in a hotlap or challenge is recorded at 20 Hz as `[time, distance, x, z, heading]`, quantised and stored per scope and car, and replayed on track as a translucent car. The HUD switches from `DELTA` to `LIVE` and compares your elapsed time with the ghost's time at the same track distance.
- **Bronze / silver / gold.** Medal targets are derived from the layout's reference pace (gold ×1.03, silver ×1.11, bronze ×1.21) and shown in the HUD and on the launch card. The best earned medal per layout persists.
- **Daily and weekly challenges.** Seeded from the date or ISO week, so the same link gives everyone the same car, circuit and tune. Three laps, fixed setup, best lap counts. The tune is applied for the event only and never overwrites your garage setup. Challenge bests persist per event, and the results screen draws a 1200×630 share card with a PNG download or the Web Share API.
- **AI race.** Flip the garage mode to RACE for a three-lap, twelve-car grid start. Eleven kinematic rivals each drive the official GLB body of one of the other eleven garage cars, so swapping your car rebuilds the field around it and the player is always the one car not duplicated. The player starts P7 on a staggered grid. Easy, Moderate (default) and Hard set rival pace (`0.88`, `0.97` and `1.035` at the front, tapering back through the field), acceleration, braking, launch delay, lane wobble and contact damage; rain also slows the field through the weather's `rivalPace` factor. Difficulty is chosen in the garage, persists in `tarmac.difficulty`, locks once a race is running and is shown in the HUD badge and results. Every rival follows the circuit's reference pace profile at its own commitment, with real car-to-car contact: a separating-axis oriented-box test separates clashing cars, kicks lanes and yaw, damages both cars and costs the damaged cars pace. The HUD shows position, lap total, damage and difficulty, and the results screen classifies the twelve-car field by actual or projected finish time, with a retired player classified last as DNF.
- **Replay and photo mode.** `V` replays the session from the 10 Hz pose buffer (240 s) with chase and TV cameras, scrub and play/pause. `P` is a free orbit camera with drag, scroll zoom and a PNG capture button. Both are also available from the pause card.

## Engineering notes

The interesting problems were not rendering the cars. They were making twelve unrelated GLB exports behave as one system, and keeping a browser game frame-rate independent without a full rigid-body sim.

- **Fixed timestep, state-paced render.** 120 Hz accumulator on every tick; the WebGL scene is redrawn only every N display ticks for the current state (60 fps driving/replay/photo, 30 fps garage, 15 fps paused/results), never skipping when the page is already slow, and drawing immediately on the next animation frame when steering or pedals change. Frame-rate independent on the physics side and no idle CPU burn on high-refresh displays.
- **Lap validation.** Progress accumulates signed centreline distance, wrapped to the shorter side and clamped per step, so cutting across the infield cannot complete a lap.
- **Cheap correctness.** A global nearest-point scan over the active layout's 560-760 segments at 120 Hz is ~67k-91k checks per second. That is affordable, and unlike windowed lookups it stays correct through spins and reversing.
- **Out-of-bounds is explicit.** Each step tests the four car corners against the outer barrier and the closer inner pit wall, pushes the body back inside, cancels outward velocity, scrubs speed on a hard hit, and triggers shake plus a generated impact sound. Two passes settle a corner pinched between walls.
- **Never sink through the world.** If the car leaves the flat track corridor, its visual height follows the terrain heightfield rather than the distant centreline, so it cannot fall through a hillside.
- **Cockpit and bumper cameras** use anchors embedded in each GLB (`extras.cameras`), falling back to hand-tuned constants while the model decodes.
- **Wheel spin sign.** Bodies rotated to face +Z roll about a local axis that may point backwards, so each wheel carries a spin sign derived from body orientation and forward motion always turns all four the same way in world space.
- **The Omni is one baked mesh.** Its wheel faces are found by union-find over the index buffer, filtered to the common wheel height and radius, then cut into four meshes with their own geometry bounds. The only body whose geometry is edited at runtime.
- **Persistence without a backend.** `tarmac.car`, `tarmac.custom.<id>`, `tarmac.layout`, `tarmac.mode`, `tarmac.difficulty`, `tarmac.weather`, `tarmac.tyre`, `tarmac.driver`, `tarmac.helmet`, `tarmac.career`, `tarmac.volume`, `tarmac.muted`, plus best laps keyed per layout, medals per layout, ghosts per `scope.car` and challenge records per event. A missing numeric key falls back to its default instead of `Number(null)`, so a fresh profile opens at 80% volume. Seeded challenges use a pure hash of their key, so the event is identical on every device with no server; driver names, helmet maths, radio lines and career rounds are pure functions in `src/characters.js` and `src/career.js`.

Full reasoning, including the reverse-engineering scope and the observed target, is in [ARCHITECTURE-NOTES.md](ARCHITECTURE-NOTES.md).

## Code map

```
index.html            garage studio, HUD, start lights and credits markup
src/main.js           renderer, sky/sun, loop, countdown, lap logic, cameras, race retirement
src/car-model.js      GLB loading, paint zones, wheel rigging, material roles, model cache
src/customization.js  per-car setup model, presets, tuning maths and persistence
src/car-mesh.js       procedural fallback car
src/track.js          24 GP circuit layouts, centreline, terrain, scenery and animation
src/track-math.js     pure track-space distance, point and pace helpers
src/lap-data.js       ghost encode/decode/interpolation, deltas and medal targets
src/challenge.js      seeded daily/weekly challenges and share links
src/rivals.js         eleven official-model AI rivals: grid, difficulty, weather pace, contact state and standings
src/characters.js     driver profile, helmet renderer, 11 rival drivers/teams, engineer and rival radio lines
src/career.js         pure career state: 24-round calendar, points, standings, rivalries, contract offers and seasons
src/weather.js        pure weather/tyre data: grip curves, handling factors, wear and compound status
src/weather-fx.js     pooled rain-streak effect driven by track wetness
src/collision.js      oriented-box (SAT) car-to-car contact maths
src/impact-fx.js      pooled sparks, smoke puffs and impact flash
src/replay.js         session pose buffer and replay interpolation
src/rival-mesh.js     lightweight procedural ghost car mesh
src/share-card.js     canvas result card and PNG/share fallback
src/car-physics.js    pure vehicle model, testable in Node
src/input.js          keyboard, wheel/gamepad mapping and merged input state
src/remote.js         game-side phone link: saved pairing, reconnect, new code
src/audio.js          layered engine, wind, tyre, impact, clash and crowd audio
src/style.css         garage studio, controls, HUD, pause and responsive layout
public/controller.html phone controller page (horizontal by default, portrait fallback, touch + gyro)
src/fonts/            bundled Chakra Petch woff2 (OFL)
public/models/        twelve GLB bodies
scripts/smoke.mjs     physics checks, no browser needed
scripts/capture.mjs   headless browser checks and screenshots, including the exact circuit-length sweep
scripts/controls-check.mjs wheel, mapping, phone relay, reconnect, portrait/landscape and gyro checks
scripts/features-check.mjs pure weather/tyre model, ghosts, medals, challenges, characters/career, collisions, race, weather UI, replay and photo checks
scripts/controller-server.mjs local HTTP/HTTPS/WebSocket phone-controller server
scripts/diag.mjs      loads the page and reports console/page errors
scripts/prod-check.mjs production-build check (Pages base, models, gameplay)
docs/screenshots/     README images, captured from the running game
.github/workflows/    CI (physics + build) and GitHub Pages deployment
```

## Verification

`capture`, `test:controls`, `test:features` and `diag` drive the dev server from `npm run dev`; `check:prod` is self-contained (builds, serves and drives its own browser, so no preview server is needed).

```bash
npm run smoke       # physics: acceleration, top speed, braking, steering, surfaces
npm run capture     # headless browser flow + screenshots
npm run test:controls # wheel mapping, merged input, phone relay/pairing, portrait, landscape and gyro
npm run test:features # weather/tyres, ghosts, medals, challenges, characters/career, car contact/damage, AI race, replay, photo and share cards
npm run diag        # page-error check against the dev server
npm run check:prod  # /TRAMAC/ production build: all models, hotlap + race render, errors asserted
```

`smoke.mjs` runs the vehicle model in plain Node, with no browser: 5 s full-throttle above 130 km/h, top speed inside 240-275 km/h (lands near 257), braking, steering direction, a slip bound at speed, the grass penalty, the reverse cap, and a ~64 m turning radius at 100 km/h.

`capture.mjs` drives the real game in headless Edge through Playwright. It waits for GLB decode, checks all twelve car chips and that every body reports a four-wheel rig, one active rail row and plausible dimensions, verifies livery persistence and that the AMG and Omni disable their swatches, then exercises the studio end to end: paint, finish, tint, rims, calipers, wheel size, ride height and tune, including a reload to prove the per-car setup and volume persist, and a Full Reset. It cycles all 24 circuits and asserts each layout's length, surface, abbreviation, pit side, spec text, closed loop, bounds and elevation profile (including Spa's and Austria's climbs), then starts the race, runs the crowd cheer and clap hooks, crosses the line, asserts lap 2 and a saved best, cycles all three cameras, asserts pause freezes the clock, quits back to the garage and asserts the studio overlay returns, asserts restart resets lap and progress, and aims at the barrier at 60 m/s to assert the car stays inside the wall and loses speed. It also asserts a fresh profile opens at 80% volume. It then opens the DRIVER tab, switches the helmet to the chevron pattern, gold visor and custom colours, renames the driver and number, captures `tarmac-driver.png`, opens the 24-round career hub for `tarmac-career.png`, starts career round 1 at Monza, skips the lights, drives for `tarmac-career-race.png`, finishes the round and asserts the career results screen and `+PTS` before capturing `tarmac-career-results.png`.

`diag.mjs` loads the dev page, waits 5 s and reports console events, page errors and the presence of the test hook and overlay, catching runtime regressions that the driven flow may skip.

`controls-check.mjs` runs a throwaway controller relay on port `4399`, then verifies the HTTP page, room join, phone-to-game input, phone commands, filtered commands, telemetry, events, last-frame replay and room cleanup, plus pads staying in the room across game disconnect/rejoin (input sent while the game is away is not buffered) and a newer game socket replacing a stale one. In headless Edge it opens the body-level controls sheet, merges remote input, pairs a real WebSocket phone to the dev server on `4174`, asserts the pairing link is HTTPS on the secure port (`4175`), drives the game from that socket, checks the HUD phone pill and pause-card phone button, disconnects and reconnects on the saved code, then opens the real HTTPS controller page at 390×844 and asserts the default forced-horizontal frame (rotated 844×390 logical geometry, every control inside the horizontal frame, accessible layout toggle), switches to natural portrait and checks persistence across reload, restores horizontal, then verifies the room gate (prefill, invalid code, cancel, switching rooms while holding throttle resets inputs and telemetry), the game-offline banner and relink, throttle after rejoin, **New Code** regeneration (new room, host preserved, old pad input isolated) and a page reload that restores the saved pairing and reconnects. It resizes the phone to 844×390 and asserts the natural landscape grid (steering fills the left column, telemetry, pedals and commands stack on the right, no scrolling or clipped commands), drives the game with landscape drag steering, then enables gyro and feeds synthetic `deviceorientation` frames: right and left roll reach the game, roll is independent of tilt-back angle, a flat phone centres, **ZERO** recalibrates, sensitivity scales and persists, all four screen orientations map correctly, device-motion rotation leads the gyro roll while turning and settles back to the exact steady angle when still, rotating re-arms neutral, drag steering is locked out, forced-rotation drag maps to logical steering, and turning gyro off restores drag. It finishes with a synthetic Logitech wheel through rest calibration, full pedal travel, live remapping, persistence, reset, start, camera and pause button edges.

`features-check.mjs` exercises the pure modules in Node (weather and tyre model: defaults, grip curves, compound status per condition, condition factors, wear model, weather selection for seeded challenges across a 60-day sweep; challenge determinism and seeding, the 24-circuit data set and geometry including uniform arc-length sampling, exact official length to the metre, non-degenerate tangents and a trackside-furniture clearance audit against the whole road corridor, default circuit pool, ghost round trip and distance delta, medal thresholds, standings, replay interpolation, oriented-box contact separation/normals/rotation) plus static markup/style checks for the circuit picker, difficulty toggle, damage HUD, pause tools, weather picker, tyre picker and TYRES tab, and the real game in headless Edge: fresh-profile hotlap boot, targets and circuit details, a sweep through all 24 picker buttons asserting each circuit's name, exact 3-decimal spec, HUD label, official length, surface (`Road`/`Street`/`Park`), elevation, unit tangents, three mountain ridge rings enclosing the circuit by at least 400 m and that every instanced tree, bush and grass tuft clears the whole centreline by at least 14 m beyond the road edge, mode and difficulty toggles with persistence, the challenge sheet and fixed-setup start, replay open/camera/scrub/exit, photo mode with a real PNG download, challenge exit restoring the garage, a twelve-car race grid built from the other eleven official car models, an armed rival clash (damage, rival reaction, handling loss, HUD/vignette, FX, reset), retirement at 100% damage (car brakes to a stop, ignores throttle, DNF results with the player classified last), difficulty pace scaling from easy through moderate to hard, rain slowing rival pace, swapping the player car and rebuilding the rival field, race results, the share-card canvas and PNG export, an injected ghost loading with a live delta, medal persistence after a lap, and a shared `?daily=` link booting into the same event. The weather/tyre section then clears the stored keys, reloads to prove a fresh profile opens on clear/medium with handling identical to the tuned stats, opens the TYRES tab, picks heavy rain and wets with real clicks, drives single-condition checks for light rain + intermediates and all 20 weather × compound combinations (handling, HUD, garage readouts, scene palette and rain count), steps wear through low/half/high/full/clamp/zero/invalid values against quantised handling, fits fresh tyres, drives on softs to accrue real wear, quits to confirm wear resets, checks daily challenge tiles show their seeded conditions and lock the pickers without touching stored preferences, restores the garage setup on exit, and reloads to prove overcast/hard persists. The same run unit-tests the pure character/career modules (driver and helmet normalisation, the eleven rival drivers and teams, engineer and rival radio lines, the 24-round calendar, points, standings, rivalries, contract offers and season rollover) and drives the `window.__tarmac` character and career flow in headless Edge: DRIVER tab edits and persistence, garage/stage/helmet preview DOM, radio feed transcripts across a race, career round retirement, hub states, round records, points, standings, contract acceptance, share cards, reload persistence and the season 2 opener.

`check:prod` builds with `--base=/TRAMAC/` into a temporary directory, serves it strictly under `/TRAMAC/` (never the domain root), and drives it in headless Edge. It checks the menu renders with all 24 circuits and default Monza details (`5.793 km · 11 turns · Road`) and default clear/medium weather and tyre readouts, the difficulty toggle switches and persists before locking in a running race, the dev-only `window.__tarmac` hook is absent, all twelve official GLB bodies and the KTX2 transcoder JS/WASM load from the subpath, and both the default hotlap flow and race mode start, drive and render non-black gameplay frames with no console, page, network or off-base errors; race mode also asserts the MODERATE difficulty badge, locked difficulty buttons and visible `P7 / 12` grid position. In the production bundle it also opens the DRIVER tab, edits the helmet pattern, visor, colours and driver name/number, asserts the DOM and `localStorage` updates while screenshotting the driver and career panels, opens the fresh 24-round career hub, and reloads to prove the driver profile, helmet and career save persist. The Pages deploy workflow runs the same check against its built `dist/` before uploading the artifact.

## Scope decisions

TARMAC is a deliberately simpler take on [LibreCorsa](https://librecorsa.org). The point was to keep the core loop (pick a car, drive out of a corner, chase a lap time) and cut everything that needs a years-long pipeline.

| LibreCorsa | TARMAC |
| --- | --- |
| 500 Hz physics, 2 kHz substeps, tyre thermodynamics | 120 Hz arcade model, one grip curve |
| 24 circuits, 40 layouts, hosted GLB assets | 24 hand-authored Grand Prix circuit layouts |
| 20+ cars with per-car physics and cockpits | twelve bodies sharing one handling model, tuned per car |
| Career, AI races, pit stops, flags, VSC | open practice, a three-lap twelve-car AI race with three difficulty modes, and a 24-round team career with rivalries, objectives and contracts (no pit stops, flags or VSC) |
| P2P and scheduled multiplayer | none |
| Accounts, leaderboards, stats | local best lap per layout, ghosts and medals |
| Wheel FFB, VR, triple screens, telemetry | keyboard, wheel/gamepad input (no FFB), phone controller |
| Rain, time of day, dynamic rubber | four fixed weather states (clear to heavy rain) with five tyre compounds, wear and wet-track grip; no time-of-day cycle or dynamic rubber |
| Next.js static app + Cloudflare Worker | Vite static build, no server |

## Licence and attribution

The TARMAC code, hand-authored circuit layouts, liveries, customization studio and procedural art are original and released under the [MIT licence](LICENSE). Circuit layouts approximate famous Grand Prix venues for gameplay and are not official track data; circuit names are used descriptively. The MIT licence applies to the source code only: the bundled 3D models keep their upstream licences.

The Porsche 911 GT3 RS, Ferrari 296 GT3, Maruti Omni, TARMAC GT, VXR-12, E-GT and V8 '69 meshes are reused under [CC0](https://creativecommons.org/publicdomain/zero/1.0/); the three open-wheel and prototype meshes under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the BMW and Mercedes-AMG meshes under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Authors, source links and the changes made are listed in [CREDITS.md](CREDITS.md) and in the in-game credits panel. Chakra Petch is bundled under the SIL Open Font License.

TARMAC is a free, non-commercial project. The CC BY-NC-SA bodies may not be used in a commercial release; remove `public/models/bmw/` and `public/models/amg/` or obtain separate permission before monetising. See [CREDITS.md](CREDITS.md) for the full licence breakdown.

TARMAC is not affiliated with LibreCorsa. LibreCorsa's code is AGPL-3.0 and its name and logos are separately protected, so this project uses a different name and its own circuits. No LibreCorsa circuit assets, sounds, or branding are included.
