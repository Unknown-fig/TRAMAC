---
last_mapped_commit: 460fd6d87cb1ff493d4cf5daa77509eb95224017
last_mapped_at: 2026-12-24
---
# Codebase Structure

**Analysis Date:** 2026-12-24

## Directory Layout

```text
tarmac/
├── index.html                  # Static app shell: HUD, garage studio, results, modals; loads /src/main.js
├── src/                        # Flat ES-module browser application (22 JS modules + 1 stylesheet + fonts/)
│   ├── main.js                 # Orchestrator/hub: renderer, scene, state, loop, lifecycle (5,859 lines)
│   ├── track.js                # 24 circuit layouts + createTrack() world builder (2,973 lines)
│   ├── car-model.js            # Car catalogue, GLB/KTX2 loading, material/wheel rigging (1,566 lines)
│   ├── characters.js           # Driver/helmet/team/rival data + deterministic radio lines (878 lines)
│   ├── career.js               # Pure career save model: calendar, points, standings, contracts (563 lines)
│   ├── input.js                # Keyboard/wheel/gamepad/remote merged input + mapping (493 lines)
│   ├── rivals.js               # 11-rival AI field (Three.js groups + kinematic race state) (484 lines)
│   ├── audio.js                # Synthesized Web Audio engine/ambience/crowd (461 lines)
│   ├── car-mesh.js             # Procedural fallback car mesh (431 lines)
│   ├── remote.js               # Game-side phone pairing/link client (407 lines)
│   ├── weather.js              # Pure weather + tyre model (325 lines)
│   ├── impact-fx.js            # Pooled sparks/smoke/flash particles (257 lines)
│   ├── customization.js        # Garage studio setup model, presets, tuning, persistence (230 lines)
│   ├── challenge.js            # Seeded daily/weekly challenges + share links (215 lines)
│   ├── share-card.js           # Canvas 2D result card + PNG/Web Share export (204 lines)
│   ├── lap-data.js             # Ghost encode/decode, medals, standings (186 lines)
│   ├── track-math.js           # Pure arc-length/pace helpers (150 lines)
│   ├── rival-mesh.js           # Procedural ghost car mesh (143 lines)
│   ├── car-physics.js          # Pure 120 Hz arcade vehicle model (141 lines)
│   ├── weather-fx.js           # Rain-streak particle field (127 lines)
│   ├── collision.js            # Pure OBB SAT car-to-car contact (117 lines)
│   ├── replay.js               # 10 Hz session pose buffer (92 lines)
│   ├── style.css               # All garage/HUD/pause/modal/responsive styles (4,900 lines)
│   └── fonts/                  # Bundled Chakra Petch woff2 (4 files, OFL)
├── public/                     # Static assets copied verbatim to dist/ root
│   ├── controller.html         # Standalone phone controller page (~60 KB: touch + gyro)
│   ├── basis/                  # KTX2/Basis transcoder JS + WASM
│   └── models/<id>/<id>.glb    # 12 official car bodies (amg, bmw, coupe, electricgt, f25, f26,
│                               #   ferrari, lmdh, muscle, omni, porsche, supercar)
├── scripts/                    # Node tooling: relay server + verification harnesses
│   ├── controller-server.mjs   # LAN HTTP/HTTPS/WebSocket phone relay (535 lines)
│   ├── features-check.mjs      # Pure-module + static markup + headless feature sweep (6,579 lines)
│   ├── controls-check.mjs      # Wheel mapping + phone relay/controller page checks (2,756 lines)
│   ├── prod-check.mjs          # /TRAMAC/ production bundle verification (1,321 lines)
│   ├── capture.mjs             # Headless browser flow + screenshots (718 lines)
│   ├── smoke.mjs               # Pure Node physics checks (83 lines)
│   └── diag.mjs                # Dev page console/page-error check (27 lines)
├── docs/screenshots/           # README images: garage.png, drive.png, cockpit.png, start-lights.png
├── .github/workflows/          # ci.yml (smoke + build), deploy.yml (Pages build + check:prod + deploy)
├── .planning/codebase/         # GSD codebase analysis docs (this directory)
├── vite.config.js              # Vite config + phoneControllerPlugin (dev :5173, preview :4173)
├── package.json                # Scripts and dependencies ("type": "module")
├── package-lock.json           # npm lockfile (lockfileVersion 3)
├── README.md                   # Player/dev guide, code map, verification overview
├── ARCHITECTURE-NOTES.md       # Design rationale, substitutions, verification detail
├── CREDITS.md                  # Third-party model/font licences and changes
├── LICENSE                     # MIT (source code)
├── .gitignore                  # node_modules/, dist/, .tarmac-cache/, *.local, .tmp-pages-dist/
├── .gitattributes              # text=auto eol=lf + binary markers for glb/wasm/woff2/png/jpg
├── dist/                       # Generated Vite build (gitignored; do not edit)
├── .tarmac-cache/              # Generated controller TLS cert cache (gitignored)
└── node_modules/               # npm dependencies (gitignored)
```

## Directory Purposes

**`src/`:**
- Purpose: All browser application code. Flat directory — no subdirectories other than `src/fonts/`.
- Contains: ES modules (`.js`), one stylesheet (`src/style.css`), bundled fonts (`src/fonts/*.woff2`).
- Key files: `src/main.js` (orchestrator), `src/track.js` (world), `src/car-model.js` (cars), `src/rivals.js` (AI field), `src/input.js`/`src/remote.js` (controls), `src/car-physics.js`/`src/track-math.js`/`src/weather.js`/`src/lap-data.js`/`src/challenge.js`/`src/characters.js`/`src/career.js`/`src/collision.js`/`src/replay.js` (pure domain modules).

**`src/fonts/`:**
- Purpose: Self-hosted Chakra Petch font files referenced by `@font-face` in `src/style.css`; bundled by Vite.
- Contains: `chakra-normal-600.woff2`, `chakra-normal-700.woff2`, `chakra-italic-600.woff2`, `chakra-italic-700.woff2`.
- Key files: `src/style.css` (`@font-face` declarations).

**`public/`:**
- Purpose: Vite static asset root — files are copied verbatim to `dist/` and served from the deploy base (`import.meta.env.BASE_URL`) or by the controller server.
- Contains: `controller.html`, `basis/basis_transcoder.js` + `basis_transcoder.wasm`, `models/<id>/<id>.glb` for all 12 car ids.
- Key files: `public/controller.html`, `public/models/f26/f26.glb` (default car), `public/models/amg/amg.glb` and `public/models/porsche/porsche.glb` (largest, ~7–10 MB).

**`scripts/`:**
- Purpose: Node-only tooling — the optional phone-controller relay server and all verification scripts.
- Contains: `.mjs` ES modules executed directly with `node`; no build step.
- Key files: `scripts/controller-server.mjs` (imported by `vite.config.js`, `scripts/controls-check.mjs`; runnable directly), `scripts/smoke.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`, `scripts/capture.mjs`, `scripts/prod-check.mjs`, `scripts/diag.mjs`.

**`docs/screenshots/`:**
- Purpose: Committed README screenshots captured from the running game (`garage.png`, `drive.png`, `cockpit.png`, `start-lights.png`); not used by the app at runtime.

**`.github/workflows/`:**
- Purpose: CI and deployment automation.
- Contains: `ci.yml` (Node 22, `npm ci`, `npm run smoke`, `npm run build`), `deploy.yml` (Node 22, `npm run build -- --base=/TRAMAC/`, `npm run check:prod -- --dist dist`, `configure-pages` v5, `upload-pages-artifact` v3, `deploy-pages` v4).

**`.planning/codebase/`:**
- Purpose: GSD codebase maps consumed by planning/execution workflows (`STACK.md`, `INTEGRATIONS.md`, `ARCHITECTURE.md`, `STRUCTURE.md`, `CONVENTIONS.md`, `TESTING.md`, `CONCERNS.md`). Not bundled.

## Key File Locations

**Entry Points:**
- `index.html`: App shell; ends with `<script type="module" src="/src/main.js"></script>` (line 780). Contains `#app` canvas mount (line 14), `#hud` (17), `#overlay`/`#menu-view` garage (117–118), `#challenge-modal` (501), `#career-modal` (518), `#pause-view` (559), `#results` (583), `#replay-ui` (606), `#photo-ui` (618), `#share-modal` (629), body-level `#controls-modal` (652).
- `src/main.js`: Module entry + boot (`1–4985`), init calls (`4987–5012`), dev-only `window.__tarmac` (`5014–5525`), loop state (`5527–5540`), render pacing (`5541–5604`), `frame()` (`5605–5857`), `requestAnimationFrame(frame)` (`5859`).
- `scripts/controller-server.mjs`: `createControllerServer()` at line 146, direct-run block at line 517, `DEFAULT_PORT = 4174` at line 11.
- `public/controller.html`: Phone controller page served at `/controller`; standalone HTML/CSS/JS.
- `vite.config.js`: Vite config; `phoneControllerPlugin()` starts the controller server in dev/preview.
- `?daily[=YYYY-MM-DD]` / `?weekly[=YYYY-Www]`: Shared challenge deep links resolved at `src/main.js:5009–5012` via `challengeFromSearch()` (`src/challenge.js:189`).
- `window.__tarmac`: Dev-only test hook (`src/main.js:5014–5525`); stripped from production builds.
- npm scripts (`package.json:6–17`): `dev`, `build`, `preview`, `smoke`, `capture`, `diag`, `test:controls`, `test:features`, `controller`, `check:prod`.

**Configuration:**
- `vite.config.js`: Plugins (`phoneControllerPlugin`), dev port `5173`, preview port `4173`, build `chunkSizeWarningLimit: 900`.
- `package.json`: `"type": "module"`; dependencies `three ^0.187.0`, `ws ^8.23.2`, `selfsigned ^5.5.0`, `qrcode-generator ^2.0.4`; devDependencies `vite ^8.4.2`, `playwright-core ^1.66.0`.
- `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`: Node 22 pipelines.
- `.gitignore`: `node_modules/`, `dist/`, `.tarmac-cache/`, `*.local`, `.tmp-pages-dist/`.
- `.gitattributes`: `* text=auto eol=lf`; binary markers for `glb`, `wasm`, `woff2`, `png`, `jpg`.
- `index.html` `<head>`: viewport, theme-color `#08090b`, inline data-URI SVG favicon.

**Core Logic (browser modules in `src/`):**
- `src/main.js` — renderer/scene/sky/lights (`373–465`), storage helpers (`467–504`), state init (`508–685`), `trackShape()` (`692`) / `targetsFor()` (`753`), `isRaceLike()` (`778`), medals/ghosts (`869`), `startChallenge()` (`1178`) / `returnFromChallenge()` (`1204`), weather/tyres (`1271–1427`), characters/career UI (`1507–2057`), `startCareerRound()` (`2000`) / `returnFromCareer()` (`2042`), `ensureRivals()` (`2061`), results (`2121–2484`), share card (`2486`), replay/photo (`2601–2829`), `quitToMenu()` (`2831`), `selectLayout()`/`selectCar()`/`selectLivery()` (`3044`/`3070`/`3107`), `resetCar()` (`3190`), `surfaceAt()` (`3235`), `resolveWallCollision()` (`3242`), `resolveRivalCollisions()` (`3304`), `simulate()` (`3413`), `updateCarVisual()` (`3532`), `updateCamera()` (`3571`), `updateHud()` (`3661`), `startEngine()` (`3733`), `updateCountdown()` (`3792`), minimap (`3839`), input/commands (`3926–4117`), pickers/builders (`4372–4504`), controls wiring (`4887–4985`), loop (`5527–5859`).
- `src/track.js` — `TRACK` constants (`3`), `loopLayout()` (`21`), `LAYOUTS` 24 entries (`108`), `DEFAULT_LAYOUT = "monza"` (`1015`), `createTrack()` (`1364`), returned handle (`2892–2972`).
- `src/car-model.js` — shared `GLTFLoader`/`KTX2Loader` (`8–18`), `assetUrl()` (`15`), `configureCarTextures()` (`22`), `FINISH_PRESETS` (`35`), `CARS` (`76`), `CAR_ORDER` (`333`), `DEFAULT_CAR` (`347`), `LIVERIES` (`352`), `preloadCarModel()` (`1182`), `createCarModel()` (`1382`).
- `src/customization.js` — `CLASS_STATS` (`5`), `FINISH_OPTIONS` (`19`), `TUNE_RANGES` (`26`), `defaultCustomFor()` (`63`), `loadCustom()`/`saveCustom()`/`clearCustom()` (`79`/`116`/`124`), `baseStatsFor()` (`132`), `effectiveStats()` (`137`), `statReadout()` (`148`), `applyPreset()` (`169`), `randomizeCustom()` (`184`), `clampTune()` (`224`).
- `src/rivals.js` — `RIVAL_COUNT = 11` (`26`), `PLAYER_GRID_SLOT = 6` (`27`), `DIFFICULTIES` (`29`), `DEFAULT_DIFFICULTY` (`74`), `PLAYER_GRID` (`107`), `preloadRivalModels()` (`114`), `createRivalField()` (`126`).
- `src/input.js` — `DEFAULT_SETTINGS` (`18`), `sanitizeSettings()` (`74`), `mergeStates()`, `createInput()` (`330`).
- `src/remote.js` — `CONTROLLER_PORT = 4174` (`1`), `createRemoteControls()` (`71`), `sendStatus()` (`363`), `pagehide` cleanup (`385`).
- `src/weather.js` — `WEATHERS`/`WEATHER_ORDER` (`6–15`), `TYRES`/`TYRE_ORDER` (`150–160`), `weatherFor()`/`tyreFor()` (`237`/`241`), `tyreGripAtWetness()` (`245`), `tyreStatus()` (`315`), `conditionFactors()` (`293`).
- `src/weather-fx.js` — `createWeatherFx(scene)` (`12`).
- `src/impact-fx.js` — `createImpactEffects(scene)` (`13`).
- `src/audio.js` — `createEngineAudio()` (`15`).
- `src/car-physics.js` — `CAR` (`6`), `SURFACES` (`23`), `createCarState()` (`31`), `stepCar()` (`53`).
- `src/track-math.js` — `indexAtDistance()` (`16`), `pointAt()` (`33`), `pointAtOffset()` (`55`), `buildPaceProfile()` (`77`), `paceFor()` (`136`), `speedAtDistance()` (`145`), re-export `wrapDistance`/`TAU` (`150`).
- `src/collision.js` — `CAR_COLLIDER` (`5`), `obbContact()` (`36`).
- `src/lap-data.js` — `GHOST_RATE = 20` (`6`), `ghostStorageKey()` (`24`), `encodeGhost()`/`decodeGhost()` (`28`/`38`), `poseAtTime()` (`93`), `timeAtDistance()` (`113`), `deltaAtDistance()` (`127`), `medalTargets()` (`143`), `medalFor()`/`nextMedalFor()` (`153`/`161`), `formatDelta()` (`170`), `rankStandings()` (`178`).
- `src/challenge.js` — `hashString()` (`48`), `mulberry32()` (`57`), `dailyKey()`/`weeklyKey()` (`69`/`73`), `normaliseKey()` (`84`), `challengeStorageKey()` (`119`), `challengeFor()` (`127`), `dailyChallenge()`/`weeklyChallenge()` (`180`/`184`), `challengeFromSearch()` (`189`), `shareUrlFor()` (`209`); default pools `DEFAULT_LAYOUTS`/`DEFAULT_CARS` at the top of the file.
- `src/characters.js` — `HELMET_PATTERN_ORDER`/`HELMET_PATTERNS` (`38`/`40`), `HELMET_VISOR_ORDER`/`HELMET_VISORS` (`68`/`70`), `normaliseHelmet()`/`normaliseDriver()` (`116`/`129`), `TEAMS` (`157`), `RIVAL_DRIVERS` (`322`), `RIVAL_BY_ID` (`501`), `helmetSvg()` (`542`), `drawHelmetCanvas()` (`567`), `ENGINEER` (`674`), `engineerLine()` (`768`), `rivalLine()` (`843`).
- `src/career.js` — storage keys (`27–29`), `POINTS_TABLE` (`32`), `CALENDAR` (`41`), `careerRounds()` (`70`), `createCareer()` (`141`), `normaliseCareer()` (`231`), decoders (`283–326`), `teamObjective()` (`326`), `rankedStandings()` (`364`), `contractOffers()` (`409`), `recordRound()` (`420`), `acceptContract()` (`542`).
- `src/replay.js` — `REPLAY_RATE = 10` (`5`), `REPLAY_LIMIT = 240` (`6`), `createReplayBuffer()` (`19`).
- `src/share-card.js` — `drawResultCard()` (`25`), `shareCanvas()` (`178`).
- `src/rival-mesh.js` — `createRivalMesh()` (`26`); `src/car-mesh.js` — `createCarMesh()` (`40`).
- `public/controller.html`: Self-contained phone controller (room gate, telemetry, steering pad, gyro tray, pedals, command bar).
- `scripts/controller-server.mjs`: relay server (rooms `Map`, `/api/info`, `/health`, `/controller`, static `dist/`, shared `WebSocketServer`, command allow-list `["start", "pause", "camera", "reset"]` at line 346).

**Content & Assets:**
- `public/models/<id>/<id>.glb`: 12 car bodies loaded via `CARS[id].file` in `src/car-model.js`; ids listed in `CAR_ORDER` (`src/car-model.js:333`).
- `public/basis/basis_transcoder.js` + `basis_transcoder.wasm`: KTX2 transcoder loaded from `assetUrl("basis/")` (`src/car-model.js:17`).
- `public/controller.html`: phone controller page.
- `src/fonts/*.woff2`: bundled fonts referenced in `src/style.css`.
- `docs/screenshots/*.png`: README visuals only.

**Styling:**
- `src/style.css`: single global stylesheet imported by `src/main.js:2`; contains garage studio, HUD, minimap, pause/results, modal, replay/photo and responsive rules; owned selectors use kebab-case IDs/classes and `[hidden]`/`body.racing`/`body.photo`/`body.replay` state hooks.

**Testing:**
- `scripts/smoke.mjs` — pure Node physics: 0–100 km/h, top speed, braking, steering direction, analog vs keyboard ramp, slip bound, grass penalty, reverse cap, turning radius.
- `scripts/capture.mjs` — headless Edge via `playwright-core` (Edge executable candidates, SwiftShader flags), full studio/track/race/camera/pause/reset/career flow and screenshots.
- `scripts/features-check.mjs` — Node checks for pure modules + static markup/CSS checks + headless Edge sweep (24 circuits, weather/tyres, challenges, races, damage/retirement, ghosts, medals, replay, photo, share card, career).
- `scripts/controls-check.mjs` — throwaway relay on port `4399` protocol checks + dev-server phone pairing/reconnect/HUD pill + real HTTPS controller page in landscape/portrait/gyro modes.
- `scripts/prod-check.mjs` — builds `--base=/TRAMAC/` (or `--dist <dir>`), serves strictly under `/TRAMAC/`, verifies no `__tarmac`, models/transcoder load, hotlap + race render, driver/career persistence.
- `scripts/diag.mjs` — awaits dev page load, reports console/page errors and hook/overlay presence.
- Manual browser test: `npm run dev` → `http://localhost:5173` (phone controller relay on `:4174` / HTTPS `:4175`).

## Naming Conventions

**Files:**
- Multi-word browser modules: kebab-case with domain noun — `car-model.js`, `car-mesh.js`, `car-physics.js`, `track-math.js`, `lap-data.js`, `rival-mesh.js`, `share-card.js`, `weather-fx.js`, `impact-fx.js`. Single-word modules: lowercase (`main.js`, `track.js`, `rivals.js`, `input.js`, `remote.js`, `audio.js`, `weather.js`, `collision.js`, `characters.js`, `career.js`, `replay.js`, `challenge.js`, `customization.js`).
- Stylesheet: `style.css` (singular). Shell: `index.html`.
- Scripts: kebab-case `.mjs` — `smoke.mjs`, `capture.mjs`, `diag.mjs`, `features-check.mjs`, `controls-check.mjs`, `prod-check.mjs`, `controller-server.mjs`.
- Assets: `public/models/<carId>/<carId>.glb` (lowercase id in directory and file name); `public/basis/basis_transcoder.{js,wasm}`; fonts `chakra-{normal|italic}-{600|700}.woff2`.

**Directories:**
- Flat by layer at root (`src/`, `public/`, `scripts/`, `docs/`, `.github/workflows/`, `.planning/codebase/`). No feature folders inside `src/`.
- `public/models/` groups by car id; `public/basis/` groups transcoder; `docs/screenshots/` groups README images.

**Functions:**
- camelCase, verb-led. Factory closures always `createX(...)` returning a plain object handle: `createTrack`, `createCarModel`, `createInput`, `createRemoteControls`, `createEngineAudio`, `createRivalField`, `createRivalMesh`, `createCarMesh`, `createWeatherFx`, `createImpactEffects`, `createReplayBuffer`, `createCarState`, `createCareer`, `createChallenge`-family uses `challengeFor`/`dailyChallenge`/`weeklyChallenge`.
- Orchestrator naming: `applyX` (apply state), `syncX` (mirror state into DOM), `updateX` (per-frame/refresh), `buildX` (construct DOM), `openX`/`closeX` (overlays/replay/photo), `startX`/`finishX`/`returnFromX` (session lifecycle), `selectX` (user pick), `resolveX` (collision), `handleX` (commands/results), `placeX` (camera/grid/menu stage), `showX`/`hideX`, `refreshX`, `clearX`, `toggleX`, `cycleX`, `checkX`, `ensureX`, `warmX`, `recordX`, `saveX`.
- Pure helpers: verb/noun in camelCase — `stepCar`, `obbContact`, `indexAtDistance`, `pointAt`, `pointAtOffset`, `paceFor`, `wrapDistance`, `weatherFor`, `tyreFor`, `conditionFactors`, `tyreGripAtWetness`, `encodeGhost`, `decodeGhost`, `poseAtTime`, `timeAtDistance`, `deltaAtDistance`, `medalTargets`, `medalFor`, `nextMedalFor`, `rankStandings`, `hashString`, `mulberry32`, `challengeFor`, `challengeFromSearch`, `shareUrlFor`, `normaliseKey`, `normaliseDriver`, `normaliseHelmet`, `engineerLine`, `rivalLine`, `helmetSvg`, `drawHelmetCanvas`, `drawResultCard`, `effectiveStats`, `defaultCustomFor`, `applyPreset`, `randomizeCustom`, `formatTime`/`formatDelta`/`formatWeatherGrip`.
- Internal helpers camelCase and non-exported (`placement`, `resolveWall`, `freshRemote`, `readStored`, `storeValue`, `sanitizeSettings`).

**Variables:**
- camelCase. Session booleans are short adjectives: `running`, `paused`, `raceFinished`, `replayActive`, `replayPlaying`, `photoActive`, `playerRetired`; event/radio timers are `...Clock` / `...At` (`radioChatterClock`, `lastRadioWallAt`, `ghostSampleClock`); DOM refs are element-like (`startButton`, `resultsEl`, `pauseView`, `hudPhone`, `controlsUi`).
- Module constants UPPER_SNAKE_CASE: `FIXED_STEP`, `CAR`, `SURFACES`, `TRACK`, `LAYOUTS`, `DEFAULT_LAYOUT`, `CARS`, `CAR_ORDER`, `DEFAULT_CAR`, `LIVERIES`, `LIVERY_ORDER`, `DEFAULT_LIVERY`, `WEATHERS`, `WEATHER_ORDER`, `TYRES`, `TYRE_ORDER`, `CLASS_STATS`, `TUNE_RANGES`, `DIFFICULTIES`, `DEFAULT_DIFFICULTY`, `RIVAL_COUNT`, `PLAYER_GRID_SLOT`, `PLAYER_GRID`, `CAR_COLLIDER`, `GHOST_RATE`, `GHOST_MAX_SAMPLES`, `REPLAY_RATE`, `REPLAY_LIMIT`, `CAREER_VERSION`, `CAREER_LAPS`, `CAREER_ROUND_COUNT`, `POINTS_TABLE`, `CALENDAR`, `TEAMS`, `RIVAL_DRIVERS`, `ENGINEER`, `DEFAULT_SETTINGS`, `DEFAULT_PORT`, `MAX_RENDER_RATIO`, `ROOM_ALPHABET`, `ROOM_PATTERN`, `STORAGE_ROOM`.

**Types:**
- Plain JavaScript, no TypeScript, no PropTypes. Data contracts are implicit plain objects (`carState`, `custom`, `challenge`, `career`, `lastResults`, `remote.state`, `input` = `{ throttle, brake, steer, handbrake, steerAnalog }`), documented by inline field names and decoder functions (`normalise*`, `decode*`, `sanitizeSettings`, `loadCustom`).

**DOM IDs & data attributes:**
- IDs: kebab-case (`start-button`, `start-label`, `results-again`, `results-garage`, `car-picker`, `layout-picker`, `tyre-picker`, `weather-picker`, `finish-picker`, `helmet-pattern-picker`, `controls-modal`, `damage-vignette`, `hud-phone`, `share-canvas`).
- Data attributes: kebab-case keys and lowercase values — `data-car="<carId>"`, `data-layout="<layoutId>"`, `data-livery`, `data-finish`, `data-tab`, `data-mode`, `data-difficulty`, `data-weather`, `data-tyre`, `data-medal`, `data-tone`.

**Storage keys:**
- Game side: `tarmac.<domain>` or `tarmac.<domain>.<id>` (`tarmac.custom.<carId>`, `tarmac.bestLap.<layoutId>`, `tarmac.medals.<layoutId>`, `tarmac.ghost.<hotlap|challenge>.<carId>`, `tarmac.challenge.<eventId>`, `tarmac.controls.rest`, `tarmac.phone.room`). Phone page: `tarmac.phone.layout`, `tarmac.phone.gyroSens`.

**CSS:**
- Global stylesheet with section banner comments; IDs/classes kebab-case; state via `hidden` attribute, `.hidden` class, `body.racing`/`body.photo`/`body.replay`, and data attributes; responsive `@media (max-width: ...)`; CSS custom properties for dynamic colours (`--tyre`, etc.).

**npm scripts:**
- Simple verbs (`dev`, `build`, `preview`, `smoke`, `capture`, `diag`, `controller`) and colon-scoped checks (`test:controls`, `test:features`, `check:prod`).

**Test scripts:**
- Custom `check(name, condition)`-style helpers inside each script (no test framework); headless scripts resolve local Edge/Chromium executable from env/candidate paths and pass `--enable-unsafe-swiftshader` + `--use-angle=swiftshader`; browser flows drive the dev server (`npm run dev`) or self-serve production (`prod-check.mjs`).

## Where to Add New Code

**New Car:**
- Define the spec in `CARS` (`src/car-model.js:76`) with `id`, `name`, `fullName`, `className`, `year`, `spec`, `file: "/models/<id>/<id>.glb"`, `colors { primary, secondary, accent }`, `fallbackCameras` (or omit for `CAMERA_DEFAULTS`), `credit` + `sourceUrl`, `audio` voice (`v12|v10|v8|flat6|kei|ev`), and optional `factoryLivery`/`fixedPaint` flags; add the id to `CAR_ORDER` (`src/car-model.js:333`). Keep `DEFAULT_CAR = "f26"`.
- Add the GLB at `public/models/<id>/<id>.glb` (lowercase directory + file name); Vite copies `public/` verbatim.
- Add its class multipliers to `CLASS_STATS` in `src/customization.js:5` (keyed by the spec's `className`); tune `statReadout()` only if the class needs new presentation.
- Add the id to `DEFAULT_CARS` in `src/challenge.js` so seeded challenges can pick it.
- Add licence/attribution details to `CREDITS.md` (in-game credits are built from `CARS[id].credit`/`sourceUrl` by `buildCredits()`, `src/main.js:4467`).

**New Circuit Layout:**
- Add an entry to `LAYOUTS` (`src/track.js:108`) built with `loopLayout({ id, name, label, abbr, spec, surface, length, segments, control, elevationAt, terrain size/budget fields, fogFar, ... })` following existing entries; `DEFAULT_LAYOUT` stays `"monza"` (`src/track.js:1015`).
- Add the id to `DEFAULT_LAYOUTS` in `src/challenge.js` and to `CALENDAR` in `src/career.js:41` if the career season should include it (`CAREER_ROUND_COUNT = CALENDAR.length`; career tests and docs assume 24 rounds).
- `src/main.js` builds the picker from `Object.keys(LAYOUTS)` (`buildLayouts()`, `main.js:4372`), derives medal targets through `trackShape()` (`main.js:692`), and persists selection in `tarmac.layout` — no manual list edit in `main.js` unless the picker layout/columns or `garagePools` shape changes.
- Audit the circuit with the pure geometry checks in `scripts/features-check.mjs` (uniform arc-length sampling, exact official length, non-degenerate tangents, furniture/vegetation clearance) and update hard-coded counts/expectations in `scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/prod-check.mjs` and `README.md` (they assert 24 circuits).

**New Weather State or Tyre Compound:**
- Add the entry to `WEATHERS` or `TYRES` in `src/weather.js` and register its id in `WEATHER_ORDER` (`src/weather.js:6`) or `TYRE_ORDER` (`src/weather.js:150`); keep `DEFAULT_WEATHER = "clear"` and `DEFAULT_TYRE = "medium"`. Weather entries must supply the scene `palette` (sky/light/fog/exposure/cloud), `wetness`, `rain` intensity and `rivalPace` because `applyWeatherScene()` (`src/main.js:1271`) and `src/rivals.js` read them; tyre entries need dry/wet grip curves, `wearLaps`, colour/code and blurb used by `tyreStatus()`/`updateTyreMeters()`.
- Picker buttons are generated from `WEATHER_ORDER`/`TYRE_ORDER` by `buildWeatherPicker()` (`src/main.js:4448`) and `buildTyrePicker()` (`src/main.js:4426`) into `#weather-picker`/`#tyre-picker` (empty containers in `index.html:346,369`) — no hard-coded HTML list to edit.
- Extend Node assertions in `scripts/features-check.mjs` (defaults, grip curves at wetness 0/0.55/1, status per condition, condition factors, wear/wear-per-lap, seeded challenge weather/tyre coverage) and static checks for the picker markup.

**New Garage/HUD UI Control or Modal:**
- Markup: add static DOM in `index.html` with a kebab-case `id` (place modals alongside `#controls-modal` at body level only if they must overlay a paused race; otherwise inside `#overlay`/`#hud`).
- Orchestrator wiring: add the DOM ref near the top of `src/main.js` via `$("...")` (line 133 pattern), a `buildX()` if the options are data-driven (pattern: `buildCarRail`, `buildLayouts`, `buildTyrePicker`, `buildWeatherPicker`, `buildHelmetPicker`, `buildCredits`, `buildControlsForm`, `main.js:4372–4504`), a `syncX()`/`applyX()` to mirror state into DOM, and listeners in the controls-wiring section (`src/main.js:4110–4985`).
- Guard modal/overlays in `modalOpen()` (`src/main.js:3927`) if keyboard/gamepad/phone actions must not fire while it is open; handle `Escape` in the `keydown` listener (`src/main.js:4967–4979`).
- Styling: add rules in `src/style.css` under the matching section; use existing `hidden`/`.hidden`/`body.racing` conventions and kebab-case classes.
- Persistence: use `readStored`/`store`/`readNumber` (`src/main.js:467–504`) for a `tarmac.<domain>` key, or add a decoder in the owning pure module; do not read `localStorage` at module scope in new files.
- Tests: add static markup/CSS assertions plus a headless flow in `scripts/features-check.mjs` (or `scripts/capture.mjs` for the main tour); expose state through `window.__tarmac` only when needed (`src/main.js:5014–5525`, dev-only).

**New Pure Rule/System Module:**
- Create `src/<kebab-name>.js` (e.g. `src/tyre-temp.js`) importing no `three`, no DOM and no `localStorage`. Follow the shape of `src/weather.js`, `src/lap-data.js` or `src/collision.js`: exported UPPER_SNAKE data tables, exported UPPER_SNAKE defaults and camelCase pure functions; deterministic randomness must use `hashString`/`mulberry32` from `src/challenge.js` rather than `Math.random()`.
- Wire it into `src/main.js` with an `import` at the top (grouped with the domain imports, lines 3–125) and a dedicated banner section (`// --- <name>` pattern used at lines 626, 869, 1035, 1261, 1507, 2059, 2121, 2486, 2601, 3839, 3926, 5527).
- Test it in Node in `scripts/features-check.mjs` (imported alongside the other pure modules at the top of that file), or add a focused `scripts/<name>-check.mjs` registered in `package.json` and optionally in `.github/workflows/ci.yml` (CI runs `smoke` + `build`; keep pure checks fast and browser-free if adding to CI).

**New Stateful Browser Subsystem:**
- Prefer a factory in a new `src/<name>.js` exporting `createX(deps)`, returning a plain handle with methods/getters (model on `createInput` in `src/input.js:330`, `createRemoteControls` in `src/remote.js:71`, `createEngineAudio` in `src/audio.js:15`, `createRivalField` in `src/rivals.js:126`). Pass `scene`, `track`, `renderer`, handlers and callbacks as explicit arguments; keep mutable state inside the closure instead of adding more module-level `let` flags to `src/main.js`. Avoid introducing new module-scope `localStorage` reads or side effects.
- If it needs a Three.js group, create and own it in the factory and attach it to `scene` once; call its `update(dt)`/`animate()` from the relevant section of `frame()` only when `shouldRender` or every tick per the render-pacing contract (`src/main.js:5541–5857`).

**New Rival/Simulation Rule:**
- Pure competition maths (grid, pace, contact, standings) belongs in a pure module (such as `src/collision.js` or a new module) rather than growing `src/rivals.js`, which already mixes Three.js model ownership with race logic. If touching `src/rivals.js`, keep the mesh setup (`createCarModel`, `setColors`, `setDriverHelmet`, `group`) isolated from the per-step `update()` and results classification so the pure parts remain testable.
- Grid constants live in `src/rivals.js:26–27,107` (`RIVAL_COUNT = 11`, `PLAYER_GRID_SLOT = 6`, `PLAYER_GRID`); `createRivalField()` picks rival cars from `CAR_ORDER.filter(id => id !== playerCarId)` cyclically, so adding or removing cars changes which models appear on the grid.

**New Phone Controller Feature/Command:**
- Page UI/input in `public/controller.html` (self-contained CSS/JS; room gate, steering pad, gyro, pedals, command bar); send `{ type: "command", command: "..." }` or input frames over the relay.
- Relay forwarding: `scripts/controller-server.mjs` validates the command against the allow-list at line 346 (`["start", "pause", "camera", "reset"]`); extend it there if adding a new command, and remember `handleRemoteCommand()` (`src/main.js:4032`) must implement the game-side action (dismissing modals first).
- Game-side connection/pairing changes belong in `src/remote.js` (`createRemoteControls`); telemetry fields are assembled in `frame()` (`src/main.js:5758–5775`).
- Extend `scripts/controls-check.mjs` (isolated relay on port `4399` for protocol checks; dev server `:4174` for real phone pairing, HTTPS controller page, layout and gyro checks).

**New Audio / Visual Effect:**
- Audio belongs inside `createEngineAudio()` (`src/audio.js`); new synth layers are exposed as methods on the returned handle and called from `src/main.js` (`startEngine()`, `simulate()` collision paths, `frame()` audio block at `src/main.js:5810`). No audio files — synthesize with Web Audio.
- Pooled Three.js effects follow `src/impact-fx.js` (`createImpactEffects(scene)` → methods + `update(dt)`) or `src/weather-fx.js`; add to `scene` in `src/main.js` and step them in `frame()` without allocating per frame.

**New Shared Utility:**
- Do not duplicate helpers. Existing shared logic is replicated across files (`hexToCss` in `src/characters.js:9` and `src/customization.js:54`; `clamp`/storage wrappers in several modules); if adding shared code, create a small pure `src/<name>.js` (no `three`/DOM) and import it from consumers. Prefer reusing existing pure exports (`formatDelta`, `formatTime`, `clampTune`, `tyreFor`, `weatherFor`) before writing new ones.

**Styling:**
- All CSS lives in `src/style.css`; append under the matching section banner, reuse existing kebab-case class conventions and `@media (max-width: ...)` breakpoints, and avoid inline styles in `index.html` except `hidden`/ARIA/data attributes.

**Tests:**
- Pure rule: add `check(...)` assertions to `scripts/features-check.mjs` (Node section at top), or create `scripts/<name>-check.mjs` and register it in `package.json` (and optionally `.github/workflows/ci.yml`).
- Browser flow: extend `scripts/features-check.mjs` for retention/feature-level flows, `scripts/capture.mjs` for the main studio→race tour, `scripts/controls-check.mjs` for input/phone, `scripts/prod-check.mjs` for production-bundle guarantees (no `__tarmac`, subpath assets, console error assertion).
- Headless scripts assume the Vite dev server is running on `http://localhost:5173`; `prod-check.mjs` is self-contained (builds/serves its own output). `scripts/diag.mjs` is the quick 5-second runtime smoke check.

**Do Not Edit:**
- `dist/` and `.tarmac-cache/` (generated, gitignored), `node_modules/`, `package-lock.json` by hand, `docs/screenshots/` by hand (captured from the running game). Do not add new browser entries or framework build steps — the app is intentionally a single Vite HTML entry.

## Special Directories

**`public/`:**
- Purpose: Static assets copied verbatim into `dist/` at the deploy base and served by Vite/Pages/controller server.
- Generated: No.
- Committed: Yes.
- Notes: `public/models/<id>/<id>.glb` are third-party meshes under upstream licences (7 CC0, 3 CC BY 4.0, 2 CC BY-NC-SA 4.0 — see `CREDITS.md`; `bmw` and `amg` are non-commercial). `public/basis/` is the KTX2 transcoder required by the GLB loader. `public/controller.html` is the phone page (also copied to `dist/controller.html`).

**`src/fonts/`:**
- Purpose: Bundled Chakra Petch woff2 files (SIL OFL) referenced by `src/style.css`.
- Generated: No.
- Committed: Yes.

**`docs/screenshots/`:**
- Purpose: README images (`garage.png`, `drive.png`, `cockpit.png`, `start-lights.png`).
- Generated: Captured from the running game (scripts write screenshots outside the repo by default).
- Committed: Yes.

**`dist/`:**
- Purpose: Production build output from `vite build` (`index.html`, `controller.html`, `assets/` hashed JS/CSS/fonts, copied `models/` and `basis/`).
- Generated: Yes (`npm run build`; Pages build uses `--base=/TRAMAC/`).
- Committed: No (`.gitignore`).

**`.tarmac-cache/`:**
- Purpose: Runtime cache for the controller server's self-signed TLS certificate (`controller-tls.json`), regenerated when LAN addresses change.
- Generated: Yes (created by `scripts/controller-server.mjs` on first HTTPS listen).
- Committed: No (`.gitignore`).

**`.tmp-pages-dist/`:**
- Purpose: Gitignored scratch directory name reserved for Pages-subpath builds; the current `scripts/prod-check.mjs` builds into an OS temp directory (`mkdtemp(join(tmpdir(), "tarmac-prod-check-"))`) instead, so this folder is normally absent.
- Generated: Yes (only if created manually).
- Committed: No (`.gitignore`).

**`node_modules/`:**
- Purpose: npm dependencies installed with `npm install`/`npm ci`.
- Generated: Yes.
- Committed: No.

**`.planning/codebase/`:**
- Purpose: GSD codebase analysis documents (this file, `ARCHITECTURE.md`, `STACK.md`, `INTEGRATIONS.md`, `CONVENTIONS.md`, `TESTING.md`, `CONCERNS.md`).
- Generated: By GSD mapper agents.
- Committed: Yes (planning artifacts; not part of the app build).

---

*Structure analysis: 2026-12-24*
