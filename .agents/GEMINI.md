<!-- GSD:project-start source:PROJECT.md -->

## Project

**TARMAC**

TARMAC is a browser racing game built to ship: pick one of 12 licensed car bodies in a paint/tune studio, drive 24 hand-authored 2026 Grand Prix circuits at their real lap lengths, and race with F1-style weather and tyres, named rivals, team radio, seeded challenges and a 24-round career. It is a fully static Three.js + Vite app (MIT code) with a local phone-controller companion and no backend.

We are now closing TARMAC's feature gap with [LibreCorsa](https://librecorsa.org/) one missing feature at a time, keeping everything that already works. The full comparison lives in `.planning/research/LIBRECORSA-GAPS.md`.

**Core Value:** Close TARMAC's feature gap with LibreCorsa one verified feature at a time without breaking the existing game, its static deployment, or its phone controller.

### Constraints

- **Tech stack:** Vanilla JS ES modules + Three.js + Vite, no UI framework and no TypeScript migration; all game assets bundled locally; single Vite HTML entry. Keep Node-only tooling in `scripts/`/optional companion server.
- **Platform:** Static GitHub Pages deploy with `/TRAMAC/` base; must not require a backend for core play. New online features must be optional.
- **Backwards compatibility:** Preserve existing 12 cars, 24 circuits, modes, localStorage keys, `window.__tarmac` dev hooks (dev-only, stripped in prod), and all existing npm scripts/tests. Keep CI and Deploy green; verify live Pages after code pushes.
- **Gyro contract:** Exact static gyro mapping values and lead/settle behaviour must stay unchanged (tests in `scripts/controls-check.mjs` assert `0.583`/`0.479`, 30° lock, 0.04 deadzone, sensitivity 0.5–2.0, moving-only predictive lead ≤ 140 ms).
- **Performance:** Keep driving at 60 fps pacing, input-change early redraw, adaptive render scale, capped pixel ratio; do not add input latency (phone send/relay/input→render currently ~4 ms median input→render) and keep the existing redraw-on-input path.
- **Licensing:** TARMAC code MIT; model licences in `CREDITS.md` preserved (two CC BY-NC-SA models non-commercial); clean-room feature implementations only.
- **Environment safety:** Never change VPN/network state or kill unrelated processes; keep local dev server on `5173` and relay on `4174`/`4175`.
- **Workflow:** Build one feature per phase; each phase ships with Node/headless verification and keeps `smoke`, `test:controls`, `test:features`, `capture`, `check:prod` green where affected.

<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->

## Technology Stack

## Languages

- JavaScript (ES modules, no TypeScript) - All browser application code in `src/*.js` (vanilla JS, no UI framework)
- HTML5 - `index.html` (garage studio, HUD, overlays, modals), `public/controller.html` (self-contained phone controller page)
- CSS - `src/style.css` (single stylesheet; bundled Chakra Petch `@font-face` from `src/fonts/*.woff2`)
- Node.js JavaScript (ESM `.mjs`) - `vite.config.js`, `scripts/controller-server.mjs`, and verification scripts in `scripts/*.mjs`
- GLSL - Inline sky-dome `ShaderMaterial` shader in `src/main.js`
- JSON - `package.json`, `package-lock.json`, generated `.tarmac-cache/controller-tls.json`

## Runtime

- Browser (desktop-first) with WebGL2, Web Audio API, Canvas 2D, Gamepad API, Web Share/Clipboard; no server runtime required for the game itself (static build)
- Node.js 22 pinned in CI (`.github/workflows/ci.yml`, `.github/workflows/deploy.yml`); no `engines` field in `package.json`, no `.nvmrc`
- Local environment observed: Node v26.14.0, npm 11.21.3
- npm
- Lockfile: `package-lock.json` present (lockfileVersion 3)

## Frameworks

- Three.js 0.187.0 (r187) - WebGL renderer, scene graph, lighting/shadows, instanced scenery; addons in use: `GLTFLoader`, `KTX2Loader`, `MeshoptDecoder` (`three/addons/`), `RoundedBoxGeometry`
- No UI framework - vanilla DOM plus Canvas 2D for HUD/minimap/share card
- Vite 8.4.2 - dev server (`5173`), preview server (`4173`), production bundler (Rolldown 1.4.0, Lightning CSS 1.33.0)
- No test framework / assertion library (no Vitest, Jest, or Playwright Test)
- Custom `check()` assertion helpers inside plain Node scripts: `scripts/smoke.mjs` (pure physics), `scripts/features-check.mjs` (pure modules + headless browser)
- playwright-core 1.66.0 - drives a locally installed Edge/Chromium headlessly (`scripts/capture.mjs`, `scripts/controls-check.mjs`, `scripts/features-check.mjs`, `scripts/prod-check.mjs`, `scripts/diag.mjs`); no bundled browser download
- Vite 8.4.2 (`vite.config.js`) with custom `phoneControllerPlugin` that starts `createControllerServer()` on dev/preview servers (port `4174` HTTP, `4175` HTTPS)
- `npm run build` emits `dist/`; GitHub Pages build passes `--base=/TRAMAC/`

## Key Dependencies

- `three` 0.187.0 - 3D engine, GLB car body loading (`public/models/`), KTX2/Basis texture transcoding (`public/basis/basis_transcoder.js` + `.wasm`), Meshopt decompression; dominates the browser bundle
- `ws` 8.23.2 - WebSocket server for the phone-controller relay rooms in `scripts/controller-server.mjs`
- `selfsigned` 5.5.0 - generates the cached self-signed HTTPS certificate (port 4175) required for `DeviceOrientationEvent` gyro steering on LAN phones
- `qrcode-generator` 2.0.4 - lazily imported (`import("qrcode-generator")` in `src/main.js`) to render the phone pairing QR code
- `playwright-core` 1.66.0 (dev) - headless browser verification against system Edge/Chromium
- Node.js built-ins (`node:http`, `node:https`, `node:os`, `node:fs`, `node:path`, `node:url`, `node:child_process`) - controller server and test harnesses
- Browser platform APIs only on the client: WebGL2/Three.js, Web Audio API (`src/audio.js`, all audio synthesized, no audio files), Canvas 2D (`src/track.js`, `src/car-mesh.js`, `src/share-card.js`, minimap in `src/main.js`), Gamepad API (`src/input.js`), WebSocket + fetch (`src/remote.js`), Web Share + Clipboard API (`src/share-card.js`, `src/main.js`), `localStorage` persistence, `crypto.getRandomValues` (`src/remote.js`)
- Transitive notable: `rolldown` 1.4.0, `lightningcss` 1.33.0, `postcss` 8.5.35; `selfsigned` pulls `pkijs` 3.4.3, `@peculiar/x509` 1.14.3, `tsyringe` 4.10.0

## Configuration

- No `.env` files present; no required runtime environment variables for the app
- Optional env vars: `CONTROLLER_PORT` (standalone controller server port, default `4174`), test-browser overrides `EDGE_PATH`, `CHROME_PATH`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, `CHROME_BIN`
- Vite env via `import.meta.env.BASE_URL` for asset URLs (`src/car-model.js`, including `basis/` transcoder path) and `import.meta.env.DEV` to gate the `window.__tarmac` dev test hook (`src/main.js`)
- Runtime URL query parameters: `?daily[=YYYY-MM-DD]` / `?weekly[=YYYY-Www]` open seeded challenges (`src/challenge.js`, `src/main.js`); `?room=CODE` on controller page/server
- `vite.config.js` - ports (dev `5173`, preview `4173`), `chunkSizeWarningLimit: 900`, controller plugin
- `.github/workflows/ci.yml` - Node 22, `npm ci`, `npm run smoke`, `npm run build`
- `.github/workflows/deploy.yml` - Node 22, `npm ci`, `npm run build -- --base=/TRAMAC/`, `npm run check:prod -- --dist dist`, GitHub Pages artifact/deploy
- `.gitattributes` - `* text=auto eol=lf`; binary markers for `*.glb`, `*.wasm`, `*.woff2`, `*.png`, `*.jpg`
- `.gitignore` - ignores `node_modules/`, `dist/`, `.tarmac-cache/`, `*.local`, `.tmp-pages-dist/`

## Platform Requirements

- Node.js 22 (CI baseline) with npm; any OS for code/build
- Headless browser checks require a WebGL2-capable Chromium-based browser: Windows Edge paths are probed first, with Chrome/Chromium fallbacks (including Linux paths in `scripts/prod-check.mjs`)
- Phone controller requires PC and phone on the same Wi-Fi/LAN; optional local TCP ports `4174` (HTTP) and `4175` (HTTPS); self-signed TLS cert cached at `.tarmac-cache/controller-tls.json` and regenerated when LAN IPs change
- Static hosting on GitHub Pages at `https://unknown-fig.github.io/TRAMAC/` (project base `/TRAMAC/`); no backend, no runtime asset fetches
- `dist/` contains `index.html`, `controller.html`, `assets/` (main JS bundle ~954 KB, CSS ~67 KB, fonts, Basis transcoder, lazy `qrcode` chunk), and `models/` with twelve GLB car bodies
- Optional local phone-controller companion (`scripts/controller-server.mjs`) runs only on a user machine, never in production hosting

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

## Overview

- Pure/data modules: `src/car-physics.js`, `src/track-math.js`, `src/weather.js`, `src/lap-data.js`, `src/challenge.js`, `src/characters.js`, `src/career.js`, `src/collision.js`, `src/replay.js`, `src/customization.js`
- Three.js/DOM modules: `src/main.js`, `src/track.js`, `src/car-model.js`, `src/rivals.js`, `src/car-mesh.js`, `src/rival-mesh.js`, `src/input.js`, `src/remote.js`, `src/audio.js`, `src/weather-fx.js`, `src/impact-fx.js`, `src/share-card.js`

## Naming Patterns

- kebab-case for every JavaScript source and script: `src/car-physics.js`, `src/track-math.js`, `src/share-card.js`, `src/weather-fx.js`, `scripts/controls-check.mjs`, `scripts/controller-server.mjs`.
- Test/support scripts in `scripts/` are `*.mjs` ESM files.
- Asset folders and files follow lowercase ids: `public/models/<cardId>/<carId>.glb`, `src/fonts/chakra-normal-700.woff2`.
- camelCase, verb-first: `stepCar`, `buildPaceProfile`, `pointAtOffset`, `applyHandling`, `syncConditionControls`, `selectWeather`, `updateHud`.
- Factory functions are `create*` and return an object/API (often a closure over mutable state): `createCarState`, `createTrack`, `createCarModel`, `createInput`, `createRemoteControls`, `createEngineAudio`, `createRivalField`, `createReplayBuffer`, `createImpactEffects`, `createWeatherFx`.
- Sanitisation functions use British spelling `normalise*`: `normaliseHelmet`, `normaliseDriver`, `normaliseCareer`, `normaliseKey`. They always accept arbitrary input and return a valid shape with defaults.
- Persisted payload codecs are `encode*` / `decode*`: `encodeGhost`, `decodeGhost`, `decodeCareer`, `decodeDriver`, `decodeHelmet`. `decode*` returns `null` for invalid input.
- Storage helpers are `load*` / `save*` / `clear*`: `loadCustom`, `saveCustom`, `clearCustom`.
- DOM sync/state application in `src/main.js` uses `sync*`, `apply*`, `update*`, `render*`, `refresh*`.
- camelCase for locals, state fields, and function parameters: `tyreWear`, `wearPerLap`, `playerRetired`, `steerAnalog`, `weatherId`, `tyreId`.
- Module-level constants are UPPER_SNAKE_CASE: `FIXED_STEP`, `MAX_SPEED`, `COUNTDOWN_TIME`, `DAMAGE_LOSS` (`src/main.js`), `GHOST_VERSION`, `GHOST_RATE`, `GHOST_MAX_SAMPLES` (`src/lap-data.js`), `REPLAY_RATE`, `REPLAY_LIMIT` (`src/replay.js`), `CAR_COLLIDER` (`src/collision.js`), `MAX_STREAKS` (`src/weather-fx.js`).
- Exported data tables are UPPER_SNAKE_CASE keyed by lowercase ids: `WEATHERS`, `WEATHER_ORDER`, `TYRES`, `TYRE_ORDER`, `LAYOUTS`, `CARS`, `LIVERIES`, `TEAMS`, `RIVAL_DRIVERS`, `DIFFICULTIES`, `HELMET_PATTERNS`, `CALENDAR`, `POINTS_TABLE`.
- Lookup ids are lowercase, with snake_case for multi-word weather ids: `light_rain`, `heavy_rain`, `f26`, `electricgt`, `abudhabi`, `zandvoort`.
- Every `localStorage` key is namespaced `tarmac.<feature>` or `tarmac.<feature>.<id>`: `tarmac.car`, `tarmac.custom.<carId>`, `tarmac.layout`, `tarmac.mode`, `tarmac.difficulty`, `tarmac.weather`, `tarmac.tyre`, `tarmac.volume`, `tarmac.muted`, `tarmac.controls`, `tarmac.controls.rest`, `tarmac.driver`, `tarmac.helmet`, `tarmac.career`, `tarmac.bestLap.<layoutId>`, `tarmac.medals.<layoutId>`, `tarmac.ghost.<scope>.<carId>`, `tarmac.challenge.<id>`, `tarmac.phone.room`, `tarmac.phone.url`, `tarmac.phone.layout`, `tarmac.phone.gyroSens`.
- DOM ids and CSS classes are kebab-case: `#start-button`, `#difficulty-toggle`, `.race-panel`, `.pause-tools`, `data-layout`, `data-tyre`, `data-difficulty`, `data-panel`, `data-medal`.
- No TypeScript or runtime type system. Shapes are plain objects (often plain data + methods returned from factories), with defaults expressed through destructuring parameters and explicit coercion/validation helpers.
- Complex algorithms get JSDoc-style block comments in `src/car-model.js` (`attachNamedHubs`, `splitBakedWheels`, `createCarModel`). Elsewhere use `//` comments.
- Callbacks and handlers use optional chaining: `handlers.onStart?.()`, `onInput?.(message)`.

## Code Style

- Tool: none configured (no `.eslintrc*`, `.prettierrc*`, `biome.json`, `.editorconfig`, or `tsconfig.json`).
- 2-space indentation; no tabs.
- Double-quoted strings in JS. Single quotes appear only inside embedded HTML/SVG strings or CSS font stacks (e.g. `g.font = "italic 700 34px 'Chakra Petch', ..."` in `src/share-card.js`).
- Semicolons are always present.
- Trailing commas in multiline object/array literals and many multiline calls; function parameter lists generally omit a trailing comma.
- `for` loops increment with `+= 1` / `-= 1` (no `++`/`--` anywhere in `src/` or `scripts/`):
- Arrow functions for tiny pure helpers (`const clamp = (value, lo, hi) => ...`); `function` declarations for named logic, closures inside factories, and hoisted helpers.
- Strict equality (`===` / `!==`), explicit numeric coercion (`Number(...)`, `Math.round`, `Math.trunc`), `Number.isFinite` guards, optional chaining (`?.`), and nullish coalescing (`??`) are used consistently.
- Early-return guard clauses are preferred over nested conditionals.
- Multi-line object literals use one key per line; long ternaries are nested and parenthesised, e.g. `weatherId` roll mapping in `src/challenge.js` and `src/career.js`.

## Import Organization

- No path aliases, no barrel/index files, no default exports from `src/` (all named exports).
- `src/main.js` is the composition root and pulls in nearly every module; keep new logic in the owning module and import it there.
- Pure modules must not import `three` or touch `document`/`window` if they are meant to be Node-testable (`src/car-physics.js`, `src/weather.js`, `src/lap-data.js`, `src/challenge.js`, `src/characters.js`, `src/career.js`, `src/collision.js`, `src/replay.js`, `src/track-math.js`). `src/track.js` imports `three` for meshes but its layout data is still imported by Node checks.
- Scripts import production modules directly from `../src/<module>.js` (e.g. `scripts/smoke.mjs`, `scripts/features-check.mjs`).

## Error Handling

- Storage and parsing are best-effort and never throw into gameplay. `localStorage` reads/writes are wrapped in `try/catch` and return defaults/ignore failure:
- Boundary sanitisation, not exceptions: `clamp` (`src/car-physics.js`, `src/customization.js`, `src/weather.js`, `src/input.js`, `src/remote.js`, `src/career.js`, `src/rivals.js`), `pickColor`/`pickNumber` (`src/customization.js`), `normalise*` (`src/characters.js`, `src/career.js`), `sanitizeSettings` (`src/input.js`). Invalid/missing values fall back to documented defaults.
- `decode*` functions return `null` on malformed JSON, wrong version, or missing required fields (`src/lap-data.js`, `src/career.js`).
- Non-fatal external failures degrade gracefully:
- User-facing failures are state strings, not exceptions or alerts: `src/remote.js` keeps `state.error` and maps causes in `connectError(error)`; UI renders the message.
- Async/UI flows use `.catch(() => {})` only for optional waits or best-effort operations (e.g. test settle waits, `page.waitForFunction(...).catch(() => {})`).
- CLI scripts decide success with an accumulator (`failures`, `results`, `summary.failures`) and `process.exit(ok ? 0 : 1)` or `process.exitCode = 1`.

## Logging

- Browser code avoids logging except non-fatal model warnings in `src/car-model.js`, prefixed `[tarmac]`:
- `vite.config.js` logs controller startup problems with a `[controller]` prefix.
- Test/CLI scripts print human-readable results (`PASS`/`FAIL`, `ok`, counts) and a final JSON summary to stdout; fatal environment errors go to stderr (`console.error("edge not found")`).
- `scripts/controller-server.mjs` accepts an injected `logger` so tests can pass `logger: null` for silence (`createControllerServer({ port: 4399, logger: null })`).

## Comments

- Each pure/DOM module opens with a short header explaining its responsibility and why it is pure/testable (e.g. `src/track-math.js`, `src/weather.js`, `src/characters.js`, `src/career.js`, `src/replay.js`, `src/collision.js`).
- Comments explain invariants, coordinate/sign conventions, and past bugs rather than restating code (e.g. arc-length binary search invariant and `pitSide` winding in `src/track.js`; heading convention in `src/collision.js`; `Number(null) === 0` volume fallback in `src/main.js`; material-name token matching in `src/car-model.js`).
- Large files use section banners:
- `TODO`/`FIXME`/`HACK` comments: none present in `src/` or `scripts/`.
- Rare. Block comments are reserved for intricate geometry/model code in `src/car-model.js`; all other modules use `//`. No `@param`/`@returns` tags.

## Function Design

- Options object for multi-option APIs with defaults:
- Positional arguments for hot-path math/simulation: `stepCar(state, input, dt, surface = SURFACES.road, tuning = null)`, `obbContact(a, b, halfWidth, halfLength)`.
- Callbacks are option fields and invoked with optional chaining.
- Pure rules return new objects rather than mutating inputs: `recordRound`/`acceptContract` in `src/career.js`, `normaliseCareer`, `conditionFactors`, `medalTargets`, `pointAt`.
- Hot-path simulation mutates state in place and returns it for chaining: `stepCar` mutates `state` and returns `state` (`src/car-physics.js`).
- Query helpers return `null` when not applicable (`obbContact` apart, `medalFor` no medal, `poseAtTime` outside ghost range, `weatherFor`/`tyreFor` never return null — they fall back to defaults).
- Module-level scratch objects/arrays avoid per-tick allocation in hot paths (`AXES`, `boxA`, `boxB` in `src/collision.js`; pooled sparks/smoke in `src/impact-fx.js`; typed arrays in `src/weather-fx.js`; `paceCache` Map in `src/track-math.js`).
- Classic indexed `for` loops inside 120 Hz/physics/geometry loops; `.map`/`.filter`/`.reduce` for data shaping and UI lists.
- `clamp` is intentionally re-declared locally in each module instead of shared through a `utils.js`; follow that pattern.

## Module Design

- Named exports only; no `export default` in `src/` and no barrel files. Import only the symbols needed from the owning module.
- Each module is single-purpose: physics (`car-physics.js`), track math (`track-math.js`), weather/tyres (`weather.js`), ghosts/medals (`lap-data.js`), challenges (`challenge.js`), characters/teams/radio (`characters.js`), career (`career.js`), collisions (`collision.js`), replay (`replay.js`), customisation (`customization.js`), persistence/phone link (`remote.js`).
- Stateful subsystems are factory closures returning an API object with named methods and getters (e.g. `createRivalField` returns `{ group, rivals, place, reset, update, entries, positionOf, results, setVisible, dispose, get visible() }`; `createReplayBuffer` returns getters `frames`, `duration`, `empty`; `createRemoteControls` returns `get state()` returning a copy).
- Shared caches live at module scope (`paceCache` in `src/track-math.js`; decoded GLB scene cache in `src/car-model.js`).
- Element lookup uses `const $ = (id) => document.getElementById(id);` and `document.querySelector(...)` for compound selectors. Optional nodes are guarded with `if (node)`.
- Repeated interactive lists are built with template-string `innerHTML` skeletons then populated via `querySelectorAll` (`car-picker`, `tyre-picker`, `weather-picker`, `challenge-grid`); dynamic user/state text uses `textContent`.
- Visibility uses the `hidden` property/attribute (`node.hidden = ...`, `[hidden] { display: none !important; }`); state uses class toggles (`classList.toggle("active", active)`) and `data-*` attributes (`dataset.layout`, `dataset.tyre`, `dataset.weather`, `dataset.difficulty`, `dataset.tone`, `dataset.medal`).
- Event wiring is direct `addEventListener`; click delegation reads `event.target.closest("[data-...]")` / `button.dataset` and ignores disabled buttons.
- Styling is plain CSS with custom properties in `:root` (`--bg`, `--ink`, `--red`, `--panel`, `--font`, `--mono`) and kebab-case state classes (`.damage-row.warn`, `.hud-phone i.online`, `body.racing`).
- `src/main.js` assigns `window.__tarmac` only inside `if (import.meta.env.DEV)` (`src/main.js:5014`). Add new deterministic test affordances (getters/setters/hooks such as `snapshot`, `armLap`, `setDamage`, `setWeather`, `startChallenge`, `openCareer`) inside that block and nowhere else; production builds must keep it absent (asserted by `scripts/prod-check.mjs`).

<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

## System Overview

```text

```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| App shell | Static HUD (`#hud`), garage overlay (`#overlay` / `#menu-view`), results/pause/replay/photo/share/career/challenge/controls modals; loads `/src/main.js` as a module (line 780) | `index.html` |
| Stylesheet | All garage, HUD, pause, modal, responsive and phone-force-rotation rules; bundled Chakra Petch fonts via `@font-face` from `src/fonts/*.woff2` | `src/style.css` |
| Orchestrator | Renderer/scene/sky/camera/lights, DOM refs, global state, fixed 120 Hz `simulate()`, mode/session lifecycle, results, share card, replay/photo, minimap, controls wiring, rAF loop and render pacing | `src/main.js` |
| Track & world | 24 circuit layout definitions (`LAYOUTS`), centreline generation (`loopLayout()`), full textured world builder (`createTrack()`), `nearest()` queries, wetness look, start lights, scenery animation | `src/track.js` |
| Pure track maths | Arc-length lookup (`indexAtDistance`, `pointAt`, `pointAtOffset`), cached reference pace profile (`buildPaceProfile`, `paceFor`, `speedAtDistance`), `wrapDistance`, `TAU` | `src/track-math.js` |
| Car catalogue & model loader | 12 car specs (`CARS`, `CAR_ORDER`, `DEFAULT_CAR`), liveries (`LIVERIES`), GLB loading with `GLTFLoader` + `MeshoptDecoder` + `KTX2Loader`, material/wheel rigging, paint/tune setters, model cache, procedural fallback wrapping, camera anchors | `src/car-model.js` |
| Procedural fallback car | Lightweight Three.js car mesh used while a GLB decodes or if decoding fails, and by model-less smoke/capture flows | `src/car-mesh.js` |
| Vehicle physics | Pure 120 Hz bicycle-style arcade model: `CAR`, `SURFACES`, `createCarState()`, `stepCar()` | `src/car-physics.js` |
| Collision maths | Pure oriented-box SAT test: `CAR_COLLIDER` (1.0 × 2.42 half-extents), `obbContact()` minimum translation vector + contact point | `src/collision.js` |
| Garage setup model | Per-car custom setup defaults, validation, presets, tuning, stat maths, `localStorage` persistence (`tarmac.custom.<carId>`); imports car metadata and `CLASS_STATS` | `src/customization.js` |
| AI rival field | 11 kinematic rivals (`RIVAL_COUNT`), grid (`PLAYER_GRID`), difficulty profiles (`DIFFICULTIES`), weather pace scaling, per-rival Three.js groups using the other 11 official car models, contact/damage state, standings/results | `src/rivals.js` |
| Rival/ghost mesh | Lightweight procedural car used for the translucent ghost car (rivals use official models via `car-model.js`) | `src/rival-mesh.js` |
| Weather & tyre model | Pure data + rules: 4 weather states (`WEATHERS`, `WEATHER_ORDER`), 5 compounds (`TYRES`, `TYRE_ORDER`), `conditionFactors()`, `tyreGripAtWetness()`, wear, `tyreStatus()`, `formatWeatherGrip()` | `src/weather.js` |
| Weather effects | Pooled `LineSegments` rain-streak field driven by active weather/wetness; `createWeatherFx(scene)` → `setWeather()`, `update(dt, focus)` | `src/weather-fx.js` |
| Impact effects | Pooled sparks, smoke puffs and flash particles; `createImpactEffects(scene)` → `sparks/smoke/flash/damageSmoke/reset/update` | `src/impact-fx.js` |
| Input layer | Keyboard state, wheel/gamepad detection and remappable axes/buttons, pedal-rest calibration, `mergeStates()` of keyboard + pad + remote, action edge handlers; `createInput(handlers)` | `src/input.js` |
| Phone game-side client | Pairing code persistence, `/api/info` discovery, HTTPS/HTTP + WSS/WS candidate dialling, room socket lifecycle, `sendStatus()` (throttled to 10 Hz), `sendEvent()`, `connect/disconnect/regenerate`; `createRemoteControls()` | `src/remote.js` |
| Phone relay server | Node HTTP + HTTPS + shared `WebSocketServer` rooms keyed by 4-char code, `/api/info`, `/controller`, `/health`, LAN adapter ranking, cached self-signed TLS cert (`.tarmac-cache/controller-tls.json`), static `dist/` serving; also loaded by `vite.config.js` on dev/preview | `scripts/controller-server.mjs` |
| Phone controller page | Self-contained HTML/CSS/JS controller: room gate, telemetry, drag steering pad, gyro steering, pedals, command bar, forced-horizontal layout; persisted in `tarmac.phone.layout` / `tarmac.phone.gyroSens` | `public/controller.html` |
| Audio engine | Fully synthesized Web Audio graph (engine voices, wind, scrub, shift, impacts, crowd bed, cheer, claps, compressor, volume/mute); `createEngineAudio()` | `src/audio.js` |
| Characters & radio | Pure driver/helmet normalisation, `helmetSvg()`, `drawHelmetCanvas()`, 11 teams (`TEAMS`), 11 rival drivers (`RIVAL_DRIVERS`), engineer/rival deterministic radio lines over `hashString`/`mulberry32` | `src/characters.js` |
| Career state | Pure career save model: 24-round `CALENDAR`, points table, seeded form order, standings, rivalry heat, contracts, season rollover, decoders; storage keys `tarmac.career`, `tarmac.driver`, `tarmac.helmet` | `src/career.js` |
| Ghost, medals, standings | Pure ghost encode/decode (`GHOST_RATE = 20`), interpolation (`poseAtTime`, `timeAtDistance`, `deltaAtDistance`), medal thresholds and formatting, `rankStandings()`, `ghostStorageKey()` | `src/lap-data.js` |
| Seeded challenges | Pure deterministic daily/weekly challenge derivation (`hashString`, `mulberry32`, `challengeFor`, `dailyChallenge`, `weeklyChallenge`, `challengeFromSearch`, `shareUrlFor`, `challengeStorageKey`) | `src/challenge.js` |
| Replay buffer | Pure 10 Hz pose ring buffer (`createReplayBuffer`, `REPLAY_LIMIT = 240` s) with sampling and interpolation | `src/replay.js` |
| Result share card | Canvas 2D 1200×630 result card (`drawResultCard`) and `shareCanvas()` PNG download / Web Share fallback | `src/share-card.js` |
| Verification harness | Node physics suite, headless Edge Playwright flows, feature sweep, phone/controls suite, production bundle check, page-error diagnostic | `scripts/smoke.mjs`, `scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`, `scripts/prod-check.mjs`, `scripts/diag.mjs` |
| Build config | Vite config + `phoneControllerPlugin` starting the controller server on dev (`5173`) and preview (`4173`) | `vite.config.js` |

## Pattern Overview

- Single-page static app: no router, no server-side rendering, no backend. All persistence is `window.localStorage` (plus `localStorage` in `src/input.js`, `src/remote.js`, `src/customization.js` and `public/controller.html`).
- `src/main.js` is the single integration point: every feature module is imported there (lines 1–125), its state variables are declared at module scope (lines 526–685), wired into DOM event listeners at module scope (lines 4046–4985), and consumed inside `frame()` (line 5605) and `simulate()` (line 3413).
- Factory closures own subsystem state and expose plain object APIs with getters and methods, never classes: `createTrack()`, `createCarModel()`, `createInput()`, `createRemoteControls()`, `createEngineAudio()`, `createRivalField()`, `createReplayBuffer()`, `createWeatherFx()`, `createImpactEffects()`, `createCarMesh()`, `createRivalMesh()`.
- Pure domain modules contain data tables, deterministic maths and serialisation decoders; they do not import `three`, touch the DOM or call `localStorage`, and are imported directly by Node test scripts (`scripts/features-check.mjs`, `scripts/smoke.mjs`).
- Deterministic seeding: `hashString()` + `mulberry32()` in `src/challenge.js` drive challenge selection, rival form order, engineer/rival radio copy and career calendar weather/tyre packages.
- Fixed-timestep simulation with a display-paced renderer: physics runs at 120 Hz (`FIXED_STEP = 1 / 120`, `src/main.js:127`); rendering is rate-limited to integer multiples of display refresh ticks (60 fps driving/replay/photo, 30 fps garage, 15 fps paused/results) with immediate redraws on steering/pedal changes.
- Three.js objects are created outside the pure layer and attached to `scene` (or a track/rival `THREE.Group`) in the owning module; `src/main.js` passes `scene`, `track`, `renderer` into adapters via explicit arguments.

## Layers

- Purpose: Static DOM surface and CSS for the garage studio, HUD, pause/results cards, modals, replay/photo overlays and the phone controller page.
- Location: `index.html`, `src/style.css`, `public/controller.html`
- Contains: HUD (`#hud`), garage overlay (`#overlay` → `#menu-view` with car/layout/tune/tyres/driver tabs), `#challenge-modal`, `#career-modal`, `#pause-view`, `#results`, `#replay-ui`, `#photo-ui`, `#share-modal`, body-level `#controls-modal`, `#credits-modal`.
- Depends on: DOM IDs referenced through the `$` helper in `src/main.js:133` and `data-*` attributes (`data-car`, `data-layout`, `data-livery`, `data-finish`, `data-tab`, `data-mode`, `data-difficulty`, `data-weather`, `data-tyre`, `data-medal`).
- Used by: Users directly (browser) and headless tests that click/assert against DOM IDs.
- Purpose: Own the simulation/render loop, global state, mode/session transitions, DOM syncing, event wiring and dev test hook.
- Location: `src/main.js` (sections marked with banner comments: game modes at 626, medals/ghosts at 869, challenges at 1035, modes UI at 1223, weather/tyres at 1261, characters & career at 1507, AI field at 2059, results at 2121, share card at 2486, replay/photo at 2601, minimap at 3839, input at 3926, retention UI at 4119, controls wiring at 4887, loop at 5527, render pacing at 5541).
- Contains: module-level `let`/`const` state, ~170 DOM element references, all `start*/finish*/update*/apply*/sync*/build*/open*/close*` functions, the `window.__tarmac` dev hook (5014–5525 at `import.meta.env.DEV`), and `frame()`.
- Depends on: every module in `src/`; Three.js; browser APIs.
- Used by: `index.html` only (`<script type="module" src="/src/main.js"></script>`).
- Purpose: Create and animate Three.js/Web Audio/Canvas objects and expose imperative handles.
- Location: `src/track.js`, `src/car-model.js`, `src/car-mesh.js`, `src/rival-mesh.js`, `src/weather-fx.js`, `src/impact-fx.js`, `src/audio.js`, `src/share-card.js`
- Contains: `createTrack()`, `createCarModel()`, `createWeatherFx()`, `createImpactEffects()`, `createEngineAudio()`, `createRivalMesh()`, `createCarMesh()`, `drawResultCard()`, `shareCanvas()`.
- Depends on: `three` (and `three/addons/*` in `car-model.js`/`car-mesh.js`), Canvas 2D, Web Audio, pure modules (`characters.js` for helmets, `track-math.js`, `weather.js`).
- Used by: `src/main.js`, `src/rivals.js` (calls `createCarModel`/`preloadCarModel`).
- Purpose: Own stateful subsystems that bridge platform APIs and pure rules.
- Location: `src/input.js`, `src/remote.js`, `src/rivals.js`, `src/customization.js`
- Contains: merged input polling and mapping (`createInput`), phone WebSocket pairing (`createRemoteControls`), AI rival field construction/update/results (`createRivalField`), garage setup defaults/validation/persistence (`loadCustom`, `saveCustom`, `effectiveStats`, etc.).
- Depends on: browser APIs (`localStorage`, `fetch`, `WebSocket`, `Gamepad API`), `three` (`rivals.js` only), pure modules.
- Used by: `src/main.js`.
- Purpose: Deterministic rules, data tables, serialisation and geometry maths testable in plain Node.
- Location: `src/car-physics.js`, `src/track-math.js`, `src/weather.js`, `src/collision.js`, `src/lap-data.js`, `src/challenge.js`, `src/characters.js`, `src/career.js`, `src/replay.js`
- Contains: constants (`CAR`, `SURFACES`, `WEATHERS`, `TYRES`, `CAR_COLLIDER`, `POINTS_TABLE`, `CALENDAR`, `TEAMS`, `RIVAL_DRIVERS`, `MEDAL_FACTORS`, `GHOST_RATE`, `REPLAY_RATE`, …), step functions, formatters, decoders.
- Depends on: only each other (`src/characters.js` → `src/challenge.js` for `hashString`/`mulberry32`; `src/career.js` → `src/challenge.js`, `src/characters.js`, `src/weather.js`); `src/car-physics.js`, `src/track-math.js`, `src/weather.js`, `src/collision.js`, `src/lap-data.js`, `src/challenge.js` and `src/replay.js` have no imports.
- Used by: `src/main.js`, `src/track.js` (`src/track.js` itself imports `three`, so it is a scene builder, not pure), `src/rivals.js`, `src/car-model.js`, `src/car-mesh.js`, `src/share-card.js`, and Node scripts.
- Purpose: Relay phone pad input/commands to the game tab and telemetry/events back; serve the controller page and optionally built `dist/`.
- Location: `scripts/controller-server.mjs`, wired into Vite dev/preview by `phoneControllerPlugin()` in `vite.config.js`; standalone via `npm run controller` (`if (enteredDirectly)` block at line 517).
- Contains: `createControllerServer({ port, httpsPort, host, root, logger })` → `listen()`, `close()`; rooms `Map` of `{ game, pads:Set, lastStatus }`; endpoints `/api/info`, `/health`, `/controller`, `/`; WS `/ws?role=game|pad&room=CODE`.
- Depends on: Node `http`, `https`, `ws`, `selfsigned`, `os`/`fs`/`path`.
- Used by: Vite dev/preview plugin, `npm run controller`, `scripts/controls-check.mjs`.
- Purpose: Node-level and headless-browser regression checks; build/deploy gates.
- Location: `scripts/smoke.mjs`, `scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`, `scripts/prod-check.mjs`, `scripts/diag.mjs`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`
- Contains: custom `check()` assertions, Playwright-core launch of local Edge/Chromium with SwiftShader flags, production subpath server, GitHub Pages build + upload.
- Depends on: `playwright-core`, Vite dev server (`npm run dev`) for browser scripts, built output for `prod-check.mjs`.
- Used by: npm scripts in `package.json` and CI/deploy workflows.

## Data Flow

### Boot & Initialization

### Frame Loop (`src/main.js:5605–5857`)

### Fixed Physics Step (`simulate(input)`, `src/main.js:3413–3530`)

### Session Lifecycle

### Mode & Condition Transitions

- **Modes:** `garageMode` is `"hotlap" | "race"` (persisted in `tarmac.mode`); `gameMode` is the live mode `"hotlap" | "race" | "challenge" | "career"`. `modeLabel()` (`main.js:771`) and `updateModeUi()` derive HUD badges, pickers and difficulty locking from `gameMode`. `isRaceLike()` (`main.js:778`) gates rival spawning, damage, retirement, grid start and position HUD.
- **Challenges:** `startChallenge(challenge)` (`main.js:1178–1202`) snapshots `{ carId, layoutId, weatherId, tyreId }` into `challengeReturn`, selects the challenge circuit/car (`selectLayout` `main.js:3044`, `selectCar` `main.js:3070`), applies fixed weather/tyre with `{ persist: false }`, sets `gameMode = "challenge"`, `raceTotalLaps = challenge.laps`, refreshes ghost and starts. Weather/tyre/layout/car/difficulty pickers are disabled while `gameMode === "challenge" || "career"` (`syncConditionControls`, `main.js:1354–1376`).
- **Career:** the career hub modal (`#career-modal`, built/updated around `main.js:1507–1999`) reads/writes `career` via pure functions in `src/career.js` (`createCareer`, `careerRounds`, `recordRound`, `acceptContract`, `contractOffers`, `rankedStandings`, `decodeCareer`). `startCareerRound()` snapshots garage state into `careerReturn`, applies the round's fixed weather/tyre with `persist: false`, selects the round circuit and starts a 3-lap (`CAREER_LAPS`) race-like session. `finishCareer()` records the round, renders points/standings and share card.
- **Weather/tyre:** `applyWeather(id, { persist })` (`main.js:1396–1408`) disposes any existing `rivalField`, calls `applyWeatherScene()` (`main.js:1271–1293`, updates sky shader uniforms, hemisphere/sun/fill lights, fog, exposure, `track.setWetness()`, `weatherFx.setWeather()`), `applyHandling()` (`main.js:1378–1394`, recomputes `handling = baseStats × damage loss × conditionFactors()`, refreshes damage/tyre/weather UI) and `syncConditionControls()`. `applyTyre(id, { persist, fresh })` (`main.js:1410–1419`) resets `tyreWear = 0` when fresh and calls `applyHandling()`. Both persist to `tarmac.weather` / `tarmac.tyre` only when `persist` is true.
- **Rival field invalidation:** `ensureRivals()` (`main.js:2061–2089`) rebuilds `rivalField` when track id, player car id, difficulty, weather or player identity key changes; `applyWeather()` disposes it eagerly. `warmRivals()` (`main.js:1231`) preloads the 11 other official models.

### Input & Phone Controller Pipeline

### Persistence Map (all `localStorage`)

| Key | Written by | Purpose |
|-----|------------|---------|
| `tarmac.car` | `src/main.js:3073` | Selected car id |
| `tarmac.custom.<carId>` | `src/customization.js:83,118,126` | Per-car colours, finish, tint, rims, calipers, wheel scale, stance, tune, preset |
| `tarmac.layout` | `src/main.js:3047` | Selected circuit id |
| `tarmac.mode` | `src/main.js:4165,5413` | Garage mode `hotlap` / `race` |
| `tarmac.difficulty` | `src/main.js:1450` | `easy` / `moderate` / `hard` |
| `tarmac.weather`, `tarmac.tyre` | `src/main.js:1399,1413` | Selected weather / compound |
| `tarmac.volume`, `tarmac.muted` | `src/main.js:4739,4746` | Audio volume (0–100) and mute |
| `tarmac.livery` | `src/main.js:3112` | Last chosen livery preset id (written by `selectLivery()` alongside `tarmac.custom.<carId>`) |
| `tarmac.bestLap.<layoutId>` | `src/main.js:846,856` | Best lap per circuit |
| `tarmac.medals.<layoutId>` | `src/main.js:876,888` | Best medal per circuit |
| `tarmac.ghost.<scope>.<carId>` | `src/lap-data.js:25` (`ghostStorageKey`) | Encoded best-lap ghost trace (`scope` = `hotlap` or `challenge`) |
| `tarmac.challenge.<id>` | `src/challenge.js:120` | Challenge best time record |
| `tarmac.driver`, `tarmac.helmet`, `tarmac.career` | `src/career.js:27–29` (via `src/main.js:517–524`) | Driver profile, helmet, career save |
| `tarmac.controls`, `tarmac.controls.rest` | `src/input.js:13–14` | Wheel/gamepad mapping and pedal rest points |
| `tarmac.phone.room`, `tarmac.phone.url` | `src/remote.js:3–4` | Saved phone pairing |
| `tarmac.phone.layout`, `tarmac.phone.gyroSens` | `public/controller.html` | Phone layout preference and gyro sensitivity |

### Rendering, Weather & World Pacing

- World animation (`track.animate(renderDt, sceneryClock)`) and weather FX (`weatherFx.update(renderDt, focus)`) advance only on rendered ticks, using the accumulated `renderDt`; HUD/minimap DOM work runs only during a live unpaused session.
- Camera modes: `cameraMode` cycles `chase → cockpit → bumper` (`cycleCamera`, `main.js:4026`); `updateCamera()` (`main.js:3571`) blends chase near/far anchors from `carModel.chase` (fallback `SAFE_CAMERAS`), or uses `carModel.cockpit` / `carModel.bumper` anchors extracted from GLB `extras.cameras`.
- Menu/turntable: while not running, `updateCarVisual()` rotates `carModel.group` around `menuAngle` and `placeMenuStage()` positions the ring at the start line; `placeMenuCamera()` sets the establishing shot.
- Replay and photo: `openReplay()` (`main.js:2626`) switches the frame loop to `updateReplay(dt)` driven by the `createReplayBuffer` samples; `openPhoto()` (`main.js:2739`) switches to `updatePhotoCamera(dt)` and captures the WebGL canvas synchronously in the same task (`capturePhoto()` around `main.js:2779`) because the renderer does not keep `preserveDrawingBuffer`.
- Share card: `drawResultCard(canvas, data)` (`src/share-card.js:25`) draws a 1200×630 PNG on `#share-canvas`; `shareCanvas()` (`src/share-card.js:178`) uses Web Share when available or triggers a download.

## Key Abstractions

- Purpose: One object combining layout data, Three.js world (`group`), spatial queries and world animation.
- Examples: `src/track.js`, consumed in `src/main.js:527–529`, `simulate()` (`main.js:3432–3450`), `rivals.js`.
- Shape: `{ group, layout, id, name, label, spec, abbr, surface, pitSide, fogFar, points, tangents, cum, length, segments, halfWidth, kerbWidth, barrierOffset, wetness (getter), animate(dt, elapsed), wallLimit(index, side), nearest(x, z), terrainHeight(x, z), heightAt(index, t), setStartLights(n), setWetness(w, cloudTint, cloudOpacity), startHeading, start }`.
- Pattern: factory closure over a shared `group`; topology built once by `loopLayout()` (`src/track.js:21`) and rescaled so `cum[N] === layout.length` exactly; `nearest()` is a global nearest-segment scan over 560–760 segments.
- Purpose: Uniform facade over 12 unrelated GLB bodies + procedural fallback; owns appearance setters, camera anchors and the cockpit helmet.
- Examples: `src/car-model.js`; instantiated in `src/main.js:582` and for each rival in `src/rivals.js` (via `createCarModel(..., { castShadows: false })`), preloaded by `preloadRivalModels()` (`src/rivals.js:114`) / `preloadCarModel()` (`src/car-model.js:1182`).
- State: `status` (`"loading" | "ready" | "fallback" | "disposed"`), `ready` Promise resolving `"ready"` or `"fallback"`, `info`, `appearance`, `cockpit`, `bumper`, `chase { near, far }`, `group`.
- Methods: `setColors`, `setRimColor`, `setCaliperColor`, `setWindowTint`, `setFinish`, `setWheelScale`, `setStance`, `setSteer`, `spin`, `setDriverHelmet`, `setDriverHidden`, `dispose`.
- Pattern: facade + cache — module-level `loader`, `ktx2Loader`, prepared-model cache keyed by car id; procedural `createCarMesh()` (`src/car-mesh.js:40`) is added immediately and hidden/replaced when the GLB resolves.
- Purpose: Pure 2D arcade vehicle state at 120 Hz.
- Shape: `{ x, z, heading, vx, vz, vF, vR, speed, steer, wheelSpin }`; `stepCar(state, input, dt, surface, handling)` mutates and returns the state using `CAR` and `SURFACES` constants and the caller's `handling` multipliers (`power`, `grip`, `brakes`, `steering`). `steerAnalog` input sets steering directly; binary keyboard input uses the `CAR.steerRate` ramp.
- Used by: `simulate()` (`main.js:3435`) and `scripts/smoke.mjs` + `scripts/features-check.mjs` in Node.
- Purpose: Owns the 11 rival `THREE.Group`s, kinematic pace/lane updates, contact/damage state and race classification.
- Shape: `{ group, rivals, place(), reset(), update(dt, raceClock), entries(), positionOf(playerDistance, playerFinishTime, playerRetired), results(...), setVisible(visible), dispose(), trackId, playerCarId, difficulty, weather, player, visible (getter) }`.
- Pattern: one group added to `scene` by `main.js`; models built from `createCarModel` with official assets, excluding the player's car; `update()` steps each rival along the reference pace profile (`paceFor(track)` from `src/track-math.js:136`) scaled by difficulty and weather `rivalPace`.
- Purpose: Single source of truth for driving inputs and action buttons.
- API: `poll()`, `diagnostics()`, `getSettings()`, `updateSettings(patch)`, `resetSettings()`, `recalibrate()`, `setRemoteState(state)`, `clearRemoteState()`.
- Poll result: `{ steer, throttle, brake, handbrake, steerAnalog }` plus keyboard/pad/remote diagnostics inside `diagnostics()`.
- Pattern: module-level persisted settings + per-call sampling; handlers are callbacks passed from `main.js:4046`.
- Purpose: Pairing/discovery/socket state machine for the phone controller.
- API: `connect()`, `disconnect()`, `regenerate()`, `newRoom` (alias), `sendStatus(payload)`, `sendEvent(name, payload)`, getters `connected`, `state` (`{ status, room, url, error, pads, server }`).
- Pattern: generation counter guards async races; socket is dropped/zeroed before close.
- Purpose: Single pure function supplying multipliers (`power`, `grip`, `brakes`, `steering`, `gripRatio`, `wearPerLap`, …) applied in `applyHandling()`.
- Used by: `src/main.js:1297,1380`, `src/rivals.js` (weather pace), `scripts/features-check.mjs`.
- `hashString(text)` + `mulberry32(seed)` (`src/challenge.js:48,57`) are the single deterministic RNG pattern; `challengeFor()`, `dailyChallenge()`, `weeklyChallenge()`, `challengeFromSearch()`, `engineerLine()` (`src/characters.js:768`), `rivalLine()` (`src/characters.js:843`), `careerRounds()` (`src/career.js:70`) and `formOrder()` (`src/career.js:341`) are pure functions of their inputs.
- `challengeFromSearch(search, pools, now)` parses `?daily[=YYYY-MM-DD]` / `?weekly[=YYYY-Www]`; `shareUrlFor(location, challenge)` rebuilds the link; seeded event fields include layout, car, tune, weather, tyre, laps and dates.

## Entry Points

- Location: `index.html` → `<script type="module" src="/src/main.js"></script>` (line 780)
- Triggers: Vite dev server (`npm run dev`, port 5173), preview (`npm run preview`, port 4173), or static deployment (`dist/` on GitHub Pages under `/TRAMAC/`).
- Responsibilities: Provides the complete static DOM that `src/main.js` binds to; nothing renders via a framework.
- Location: `src/main.js:1–5859`; module top-level init `main.js:1–4985`; init calls `4987–5012`; dev hook `5014–5525`; loop `frame()` `5605–5857`; start `requestAnimationFrame(frame)` `5859`.
- Triggers: Module import by `index.html`; frames from `requestAnimationFrame`; input events from DOM/keyboard/gamepad/phone; deep link `?daily=`/`?weekly=` handled at `5009–5012`.
- Responsibilities: Boot the renderer/scene and all subsystems, own state and lifecycle, run simulation and render loops.
- Location: `export function createControllerServer(...)` at line 146; direct-run block at line 517; `DEFAULT_PORT = 4174` (line 11).
- Triggers: `phoneControllerPlugin()` in `vite.config.js:7–40` calls `createControllerServer({ root: process.cwd(), logger: console }).listen()` in `configureServer` and `configurePreviewServer`; standalone via `npm run controller` (`node scripts/controller-server.mjs`); tests call `createControllerServer({ port: 4399, ... })` (`scripts/controls-check.mjs`).
- Responsibilities: HTTP/HTTPS servers, `/api/info`, `/health`, `/controller`, static `dist/` under `/`, WebSocket rooms and message relay.
- Location: `public/controller.html`, served by the controller server at `/controller` (and copied to `dist/controller.html` by Vite).
- Triggers: QR code / pairing link opened on the phone; `?room=CODE` prefill.
- Responsibilities: Standalone touch/gyro controller, room join gate, telemetry and command bar.
- Location: `src/main.js:5014–5525`, gated by `import.meta.env.DEV`.
- Triggers: Headless scripts (`scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`) call `snapshot()`, `skipCountdown()`, `armLap()`, `parkAt()`, `selectCar()`, `selectLivery()`, `selectLayout()`, `selectTab()`, `setMode()`, `setDifficulty()`, `startChallenge()`, `openChallenges()`, `startCareerRound()`, `openCareer()`, `closeCareer()`, `acceptContract()`, `finishCareer()`, `finishSession()`, `setWeather()`, `setTyre()`, `setTyreWear()`, `setDamage()`, `armRivalClash()`, `setDriver()`, `setHelmet()`, `startEngine()`, `quitToMenu()`, `finishRace()`, `openReplay()`, `seekReplay()`, `openPhoto()`, `closePhoto()`, `daily()`, `weekly()`.
- Responsibilities: Deterministic test control/observation; absent in production (`scripts/prod-check.mjs` asserts this).
- `scripts/smoke.mjs` — pure Node physics assertions, no browser.
- `scripts/capture.mjs` — headless Edge Playwright flow and screenshots against the dev server.
- `scripts/features-check.mjs` — pure Node module checks + static markup/CSS checks + full headless Edge feature sweep.
- `scripts/controls-check.mjs` — isolated relay (`:4399`) + dev server phone pairing, controller page landscape/portrait/gyro checks.
- `scripts/prod-check.mjs` — builds with `--base=/TRAMAC/` (or `--dist`), serves under `/TRAMAC/`, verifies production bundle without `__tarmac`.
- `scripts/diag.mjs` — loads dev page, waits 5 s, reports console/page errors and checks hook/overlay presence.

## Architectural Constraints

- **Threading:** Everything in the browser is single-threaded on the main thread (no Web Workers, no SharedArrayBuffer, no offscreen canvas). Physics runs in the rAF callback through a fixed-step accumulator (`FIXED_STEP = 1 / 120`, max 10 steps per frame, `main.js:5634–5642`); the Node relay server runs in its own process/event loop.
- **Global state:** `src/main.js` carries all mutable session state as module-level `let` bindings — e.g. `running`, `paused`, `countdown`, `goTimer`, `raceClock`, `lapStart`, `lap`, `bestLap`, `progress`, `lastIndex`, `tyreWear`, `handling`, `playerDamage`, `playerRetired`, `gameMode`, `garageMode`, `raceTotalLaps`, `raceFinished`, `activeChallenge`, `challengeReturn`, `careerReturn`, `rivalField`, `replayActive`, `photoActive`, `ghostData`, `ghostSamples` (`main.js:526–685`) — plus the `renderer`, `scene`, `camera`, `track`, `carModel`, `audio`, `weatherFx`, `impactFx`, `ghostCar`, `replay`, `inputApi`, `remote` handles. `src/input.js` holds module-level `settings`, `restAxes`, `remoteState`, `previousButtons` (`src/input.js:95–101`); `src/car-model.js` holds module-level `loader`/`ktx2Loader` and the prepared-model cache (`src/car-model.js:8–24`); `src/challenge.js`/`characters.js` hold no mutable state; `src/track.js` `shapeCache`-style caches live in `main.js` (`shapeCache`, `targetCache`, `main.js:689–690`).
- **Module dependency direction:** pure modules → feature/adapters → `src/main.js`. No circular imports observed. Notable coupling exceptions: `src/customization.js` imports `src/car-model.js` (pulls `three`), and `src/rivals.js` imports both `three` and `car-model.js`.
- **No backend:** static hosting only. The phone controller server is optional and local-network scoped; the hosted build cannot depend on it.
- **Persistence:** `localStorage` only. Every game-side key uses the `tarmac.<domain>` prefix; phone-specific keys live in `public/controller.html`. Numeric reads must use `readNumber` rather than `Number(raw)` because `Number(null) === 0` (handled in `main.js:484–496`).
- **Renderer/canvas capture:** `new THREE.WebGLRenderer({ antialias: (devicePixelRatio || 1) <= 1.5, powerPreference: "high-performance" })` does not set `preserveDrawingBuffer`; photo capture must run in the same task after rendering (`openPhoto`/`capturePhoto`, `main.js:2739–2829`).
- **Asset base path:** All public asset URLs go through `assetUrl()` in `src/car-model.js:15` (`${import.meta.env.BASE_URL}...`) so `/TRAMAC/` Pages builds resolve `models/<id>/<id>.glb` and `basis/basis_transcoder.js|.wasm`.
- **Dev/prod split:** `window.__tarmac` is gated on `import.meta.env.DEV` (`main.js:5014`) and stripped from production; tests depend on its shape and `prod-check.mjs` asserts its absence in production.
- **Determinism contract:** pure modules must stay free of DOM/WebGL/`localStorage` and use `mulberry32` seeded by `hashString` so daily/weekly challenges, radio lines and career form are reproducible across devices (verified in `scripts/features-check.mjs`).
- **Render-pacing contract:** `track.animate()` and `weatherFx.update()` are called only inside `if (shouldRender)`; simulation, input, replay recording and ghost sampling run every tick. Input changes force an early render (`inputNeedsFrame`, `main.js:5558`).
- **Game mode gating:** fixed conditions and locked pickers apply when `gameMode === "challenge" || "career"` (`main.js:1356,1422,1428`); race-only systems (rivals, damage, retirement, grid start, position HUD) are gated by `isRaceLike()` (`main.js:778`).
- **Browser requirements:** WebGL2/WebGL, Web Audio (requires a user gesture; `audio.start()` is called from `startEngine()`), Canvas 2D, ES modules, `localStorage` (optional/degraded gracefully), Gamepad API (optional), secure context for phone gyro (`DeviceOrientationEvent` only over HTTPS).

## Anti-Patterns

### Rendering dependency leaked into the setup/data module

### Three.js ownership mixed into race simulation

### Import-time side effects and wiring

### Monolithic orchestrator

### Duplicated helpers and logic

## Error Handling

- **Storage guards:** `readStored`/`store`/`readNumber`/`readRaw` in `src/main.js:467–504`, `readStored`/`storeValue` in `src/remote.js:21–36`, `readJson`/`storeJson` in `src/input.js:40–55`, `loadCustom`/`saveCustom`/`clearCustom` in `src/customization.js:79–130` all wrap `localStorage` in `try/catch` and fall back to defaults; missing numeric keys use `readNumber` to avoid `Number(null) === 0`.
- **Model loading fallback:** `createCarModel()` (`src/car-model.js:1382`) immediately adds a procedural fallback (`createCarMesh()`), catches GLB failures, logs `console.warn("[tarmac] ... body unavailable, using procedural car", error)` (`src/car-model.js:1478`), sets `status = "fallback"` and resolves `ready("fallback")`.
- **Pure data validation:** `decodeGhost()` (`src/lap-data.js:38`) rejects malformed payloads; `decodeCareer`/`decodeDriver`/`decodeHelmet`/`normaliseCareer`/`normaliseDriver`/`normaliseHelmet` repair/clamp; `sanitizeSettings()` (`src/input.js:74`) clamps deadzone and axis/button indices; `loadCustom` clamps colours/tune ranges.
- **Physics/collision guards:** `resolveWallCollision()` (`main.js:3242`) two-pass push-back; progress delta clamp (`main.js:3471–3480`); wear quantization; `stepCar` clamps reverse and speed; `isFinite` guards in pure modules.
- **Phone link errors:** `src/remote.js` catches fetch/WebSocket failures and surfaces an actionable message via `state.error` (`connectError`, `src/remote.js:134–145`); generation counters discard stale async results; `controller-server.mjs` catches TLS generation/listen failures and falls back to HTTP (Vite plugin warns and keeps the existing server if `EADDRINUSE`, `vite.config.js:18–25`).
- **Async race safety:** `disposed` checks in `createCarModel` before resolving/attaching (`car-model.js` catch/load path); generation checks in `remote.connect()`; replay/photo exit functions guard state.
- **Verification as safety net:** No runtime error-reporting pipeline; regressions are caught by `scripts/smoke.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`, `scripts/capture.mjs`, `scripts/diag.mjs` (collects console/page errors) and `scripts/prod-check.mjs` (asserts zero console/page/network/off-base errors), plus CI (`smoke` + `build`) and deploy (`check:prod` on `dist`).
- **Not handled:** WebGL context creation/loss (no `webglcontextlost` handler found, renderer construction at `main.js:373` is unguarded), audio context creation failures, and out-of-memory for large scene builds are not explicitly recovered.

## Cross-Cutting Concerns

<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.agents/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-fast` for a trivial task inline, with no subagents and no PLAN.md
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
