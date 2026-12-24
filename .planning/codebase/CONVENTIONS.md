---
last_mapped_commit: 460fd6d87cb1ff493d4cf5daa77509eb95224017
last_mapped_at: 2026-12-24
---
# Coding Conventions

**Analysis Date:** 2026-12-24

## Overview

Vanilla JavaScript ES modules (`"type": "module"` in `package.json`), no TypeScript, no UI framework, and no lint/format configuration. Style is maintained by consistency. The codebase deliberately separates pure, testable logic (no DOM/WebGL) from Three.js/DOM rendering, so pure modules can be imported directly by the Node test scripts.

- Pure/data modules: `src/car-physics.js`, `src/track-math.js`, `src/weather.js`, `src/lap-data.js`, `src/challenge.js`, `src/characters.js`, `src/career.js`, `src/collision.js`, `src/replay.js`, `src/customization.js`
- Three.js/DOM modules: `src/main.js`, `src/track.js`, `src/car-model.js`, `src/rivals.js`, `src/car-mesh.js`, `src/rival-mesh.js`, `src/input.js`, `src/remote.js`, `src/audio.js`, `src/weather-fx.js`, `src/impact-fx.js`, `src/share-card.js`

## Naming Patterns

**Files:**
- kebab-case for every JavaScript source and script: `src/car-physics.js`, `src/track-math.js`, `src/share-card.js`, `src/weather-fx.js`, `scripts/controls-check.mjs`, `scripts/controller-server.mjs`.
- Test/support scripts in `scripts/` are `*.mjs` ESM files.
- Asset folders and files follow lowercase ids: `public/models/<cardId>/<carId>.glb`, `src/fonts/chakra-normal-700.woff2`.

**Functions:**
- camelCase, verb-first: `stepCar`, `buildPaceProfile`, `pointAtOffset`, `applyHandling`, `syncConditionControls`, `selectWeather`, `updateHud`.
- Factory functions are `create*` and return an object/API (often a closure over mutable state): `createCarState`, `createTrack`, `createCarModel`, `createInput`, `createRemoteControls`, `createEngineAudio`, `createRivalField`, `createReplayBuffer`, `createImpactEffects`, `createWeatherFx`.
- Sanitisation functions use British spelling `normalise*`: `normaliseHelmet`, `normaliseDriver`, `normaliseCareer`, `normaliseKey`. They always accept arbitrary input and return a valid shape with defaults.
- Persisted payload codecs are `encode*` / `decode*`: `encodeGhost`, `decodeGhost`, `decodeCareer`, `decodeDriver`, `decodeHelmet`. `decode*` returns `null` for invalid input.
- Storage helpers are `load*` / `save*` / `clear*`: `loadCustom`, `saveCustom`, `clearCustom`.
- DOM sync/state application in `src/main.js` uses `sync*`, `apply*`, `update*`, `render*`, `refresh*`.

**Variables:**
- camelCase for locals, state fields, and function parameters: `tyreWear`, `wearPerLap`, `playerRetired`, `steerAnalog`, `weatherId`, `tyreId`.
- Module-level constants are UPPER_SNAKE_CASE: `FIXED_STEP`, `MAX_SPEED`, `COUNTDOWN_TIME`, `DAMAGE_LOSS` (`src/main.js`), `GHOST_VERSION`, `GHOST_RATE`, `GHOST_MAX_SAMPLES` (`src/lap-data.js`), `REPLAY_RATE`, `REPLAY_LIMIT` (`src/replay.js`), `CAR_COLLIDER` (`src/collision.js`), `MAX_STREAKS` (`src/weather-fx.js`).
- Exported data tables are UPPER_SNAKE_CASE keyed by lowercase ids: `WEATHERS`, `WEATHER_ORDER`, `TYRES`, `TYRE_ORDER`, `LAYOUTS`, `CARS`, `LIVERIES`, `TEAMS`, `RIVAL_DRIVERS`, `DIFFICULTIES`, `HELMET_PATTERNS`, `CALENDAR`, `POINTS_TABLE`.
- Lookup ids are lowercase, with snake_case for multi-word weather ids: `light_rain`, `heavy_rain`, `f26`, `electricgt`, `abudhabi`, `zandvoort`.
- Every `localStorage` key is namespaced `tarmac.<feature>` or `tarmac.<feature>.<id>`: `tarmac.car`, `tarmac.custom.<carId>`, `tarmac.layout`, `tarmac.mode`, `tarmac.difficulty`, `tarmac.weather`, `tarmac.tyre`, `tarmac.volume`, `tarmac.muted`, `tarmac.controls`, `tarmac.controls.rest`, `tarmac.driver`, `tarmac.helmet`, `tarmac.career`, `tarmac.bestLap.<layoutId>`, `tarmac.medals.<layoutId>`, `tarmac.ghost.<scope>.<carId>`, `tarmac.challenge.<id>`, `tarmac.phone.room`, `tarmac.phone.url`, `tarmac.phone.layout`, `tarmac.phone.gyroSens`.
- DOM ids and CSS classes are kebab-case: `#start-button`, `#difficulty-toggle`, `.race-panel`, `.pause-tools`, `data-layout`, `data-tyre`, `data-difficulty`, `data-panel`, `data-medal`.

**Types:**
- No TypeScript or runtime type system. Shapes are plain objects (often plain data + methods returned from factories), with defaults expressed through destructuring parameters and explicit coercion/validation helpers.
- Complex algorithms get JSDoc-style block comments in `src/car-model.js` (`attachNamedHubs`, `splitBakedWheels`, `createCarModel`). Elsewhere use `//` comments.
- Callbacks and handlers use optional chaining: `handlers.onStart?.()`, `onInput?.(message)`.

## Code Style

**Formatting:**
- Tool: none configured (no `.eslintrc*`, `.prettierrc*`, `biome.json`, `.editorconfig`, or `tsconfig.json`).
- 2-space indentation; no tabs.
- Double-quoted strings in JS. Single quotes appear only inside embedded HTML/SVG strings or CSS font stacks (e.g. `g.font = "italic 700 34px 'Chakra Petch', ..."` in `src/share-card.js`).
- Semicolons are always present.
- Trailing commas in multiline object/array literals and many multiline calls; function parameter lists generally omit a trailing comma.
- `for` loops increment with `+= 1` / `-= 1` (no `++`/`--` anywhere in `src/` or `scripts/`):

  ```js
  for (let i = 0; i < steps; i += 1) stepCar(state, input, DT, surface);
  ```

- Arrow functions for tiny pure helpers (`const clamp = (value, lo, hi) => ...`); `function` declarations for named logic, closures inside factories, and hoisted helpers.
- Strict equality (`===` / `!==`), explicit numeric coercion (`Number(...)`, `Math.round`, `Math.trunc`), `Number.isFinite` guards, optional chaining (`?.`), and nullish coalescing (`??`) are used consistently.
- Early-return guard clauses are preferred over nested conditionals.
- Multi-line object literals use one key per line; long ternaries are nested and parenthesised, e.g. `weatherId` roll mapping in `src/challenge.js` and `src/career.js`.

## Import Organization

**Order:**
1. External packages (`three`, `three/addons/...`, `playwright-core`, `ws`), with Node built-ins in scripts prefixed `node:` and placed first.
2. Side-effect CSS import (`import "./style.css";` in `src/main.js`).
3. Relative project imports with explicit `./` and `.js` extensions.

- No path aliases, no barrel/index files, no default exports from `src/` (all named exports).
- `src/main.js` is the composition root and pulls in nearly every module; keep new logic in the owning module and import it there.
- Pure modules must not import `three` or touch `document`/`window` if they are meant to be Node-testable (`src/car-physics.js`, `src/weather.js`, `src/lap-data.js`, `src/challenge.js`, `src/characters.js`, `src/career.js`, `src/collision.js`, `src/replay.js`, `src/track-math.js`). `src/track.js` imports `three` for meshes but its layout data is still imported by Node checks.
- Scripts import production modules directly from `../src/<module>.js` (e.g. `scripts/smoke.mjs`, `scripts/features-check.mjs`).

## Error Handling

**Patterns:**
- Storage and parsing are best-effort and never throw into gameplay. `localStorage` reads/writes are wrapped in `try/catch` and return defaults/ignore failure:
  ```js
  // src/customization.js
  export function loadCustom(carId) {
    const defaults = defaultCustomFor(carId);
    let raw = null;
    try {
      const stored = window.localStorage.getItem(`tarmac.custom.${carId}`);
      if (stored) raw = JSON.parse(stored);
    } catch {
      raw = null;
    }
    if (!raw || typeof raw !== "object") return defaults;
    ...
  }
  ```
  Empty catch blocks carry an explanatory comment when intentional: `/* storage can be unavailable; the setup still lasts this session */` (`src/customization.js`, `src/input.js`, `src/remote.js`, `src/main.js`), `/* ignore */`, `/* socket already gone */`.
- Boundary sanitisation, not exceptions: `clamp` (`src/car-physics.js`, `src/customization.js`, `src/weather.js`, `src/input.js`, `src/remote.js`, `src/career.js`, `src/rivals.js`), `pickColor`/`pickNumber` (`src/customization.js`), `normalise*` (`src/characters.js`, `src/career.js`), `sanitizeSettings` (`src/input.js`). Invalid/missing values fall back to documented defaults.
- `decode*` functions return `null` on malformed JSON, wrong version, or missing required fields (`src/lap-data.js`, `src/career.js`).
- Non-fatal external failures degrade gracefully:
  - GLB decode failure falls back to the procedural car, logged with `console.warn("[tarmac] ...", error)` (`src/car-model.js`).
  - Controller HTTPS/self-signed cert failure falls back to HTTP (`scripts/controller-server.mjs`, `src/remote.js`).
  - Web Share refusal falls through to PNG download (`src/share-card.js`).
  - Vite controller port collision logs `[controller] ... using the existing controller server` (`vite.config.js`).
- User-facing failures are state strings, not exceptions or alerts: `src/remote.js` keeps `state.error` and maps causes in `connectError(error)`; UI renders the message.
- Async/UI flows use `.catch(() => {})` only for optional waits or best-effort operations (e.g. test settle waits, `page.waitForFunction(...).catch(() => {})`).
- CLI scripts decide success with an accumulator (`failures`, `results`, `summary.failures`) and `process.exit(ok ? 0 : 1)` or `process.exitCode = 1`.

## Logging

**Framework:** none; `console.*` only.

**Patterns:**
- Browser code avoids logging except non-fatal model warnings in `src/car-model.js`, prefixed `[tarmac]`:
  `console.warn(\`[tarmac] ${spec.id} has no detectable wheel rig\`);`
- `vite.config.js` logs controller startup problems with a `[controller]` prefix.
- Test/CLI scripts print human-readable results (`PASS`/`FAIL`, `ok`, counts) and a final JSON summary to stdout; fatal environment errors go to stderr (`console.error("edge not found")`).
- `scripts/controller-server.mjs` accepts an injected `logger` so tests can pass `logger: null` for silence (`createControllerServer({ port: 4399, logger: null })`).

## Comments

**When to Comment:**
- Each pure/DOM module opens with a short header explaining its responsibility and why it is pure/testable (e.g. `src/track-math.js`, `src/weather.js`, `src/characters.js`, `src/career.js`, `src/replay.js`, `src/collision.js`).
- Comments explain invariants, coordinate/sign conventions, and past bugs rather than restating code (e.g. arc-length binary search invariant and `pitSide` winding in `src/track.js`; heading convention in `src/collision.js`; `Number(null) === 0` volume fallback in `src/main.js`; material-name token matching in `src/car-model.js`).
- Large files use section banners:
  `// ---------------------------------------------------------------- browser` (`scripts/features-check.mjs`),
  `// ------------------------------------------------------------ game modes` (`src/main.js`),
  `// --- terrain -------------------------------------------------------------` (`src/track.js`).
- `TODO`/`FIXME`/`HACK` comments: none present in `src/` or `scripts/`.

**JSDoc/TSDoc:**
- Rare. Block comments are reserved for intricate geometry/model code in `src/car-model.js`; all other modules use `//`. No `@param`/`@returns` tags.

## Function Design

**Size:** Small focused helpers plus some long orchestration functions in `src/main.js` (181 top-level `function` declarations). New features should put rules in pure modules and keep `main.js` for DOM wiring and state glue.

**Parameters:**
- Options object for multi-option APIs with defaults:
  `createReplayBuffer({ hz = REPLAY_RATE, limit = REPLAY_LIMIT } = {})`,
  `createRivalField({ scene, track, pace, laps = 3, playerCarId = null, difficulty = DEFAULT_DIFFICULTY, weather = "clear", player = null })`,
  `createRemoteControls({ onInput, onCommand, onChange } = {})`.
- Positional arguments for hot-path math/simulation: `stepCar(state, input, dt, surface = SURFACES.road, tuning = null)`, `obbContact(a, b, halfWidth, halfLength)`.
- Callbacks are option fields and invoked with optional chaining.

**Return Values:**
- Pure rules return new objects rather than mutating inputs: `recordRound`/`acceptContract` in `src/career.js`, `normaliseCareer`, `conditionFactors`, `medalTargets`, `pointAt`.
- Hot-path simulation mutates state in place and returns it for chaining: `stepCar` mutates `state` and returns `state` (`src/car-physics.js`).
- Query helpers return `null` when not applicable (`obbContact` apart, `medalFor` no medal, `poseAtTime` outside ghost range, `weatherFor`/`tyreFor` never return null — they fall back to defaults).

**Performance patterns:**
- Module-level scratch objects/arrays avoid per-tick allocation in hot paths (`AXES`, `boxA`, `boxB` in `src/collision.js`; pooled sparks/smoke in `src/impact-fx.js`; typed arrays in `src/weather-fx.js`; `paceCache` Map in `src/track-math.js`).
- Classic indexed `for` loops inside 120 Hz/physics/geometry loops; `.map`/`.filter`/`.reduce` for data shaping and UI lists.
- `clamp` is intentionally re-declared locally in each module instead of shared through a `utils.js`; follow that pattern.

## Module Design

**Exports:**
- Named exports only; no `export default` in `src/` and no barrel files. Import only the symbols needed from the owning module.
- Each module is single-purpose: physics (`car-physics.js`), track math (`track-math.js`), weather/tyres (`weather.js`), ghosts/medals (`lap-data.js`), challenges (`challenge.js`), characters/teams/radio (`characters.js`), career (`career.js`), collisions (`collision.js`), replay (`replay.js`), customisation (`customization.js`), persistence/phone link (`remote.js`).
- Stateful subsystems are factory closures returning an API object with named methods and getters (e.g. `createRivalField` returns `{ group, rivals, place, reset, update, entries, positionOf, results, setVisible, dispose, get visible() }`; `createReplayBuffer` returns getters `frames`, `duration`, `empty`; `createRemoteControls` returns `get state()` returning a copy).
- Shared caches live at module scope (`paceCache` in `src/track-math.js`; decoded GLB scene cache in `src/car-model.js`).

**DOM & CSS conventions (`src/main.js`, `index.html`, `src/style.css`):**
- Element lookup uses `const $ = (id) => document.getElementById(id);` and `document.querySelector(...)` for compound selectors. Optional nodes are guarded with `if (node)`.
- Repeated interactive lists are built with template-string `innerHTML` skeletons then populated via `querySelectorAll` (`car-picker`, `tyre-picker`, `weather-picker`, `challenge-grid`); dynamic user/state text uses `textContent`.
- Visibility uses the `hidden` property/attribute (`node.hidden = ...`, `[hidden] { display: none !important; }`); state uses class toggles (`classList.toggle("active", active)`) and `data-*` attributes (`dataset.layout`, `dataset.tyre`, `dataset.weather`, `dataset.difficulty`, `dataset.tone`, `dataset.medal`).
- Event wiring is direct `addEventListener`; click delegation reads `event.target.closest("[data-...]")` / `button.dataset` and ignores disabled buttons.
- Styling is plain CSS with custom properties in `:root` (`--bg`, `--ink`, `--red`, `--panel`, `--font`, `--mono`) and kebab-case state classes (`.damage-row.warn`, `.hud-phone i.online`, `body.racing`).

**Development test hook:**
- `src/main.js` assigns `window.__tarmac` only inside `if (import.meta.env.DEV)` (`src/main.js:5014`). Add new deterministic test affordances (getters/setters/hooks such as `snapshot`, `armLap`, `setDamage`, `setWeather`, `startChallenge`, `openCareer`) inside that block and nowhere else; production builds must keep it absent (asserted by `scripts/prod-check.mjs`).

**Prescriptive rules for new code:**
1. Put pure rules in a new or existing pure module under `src/` with named exports; do not add them to `src/main.js` unless they are DOM/UI glue.
2. Guard every persisted read with `try/catch`, validate with `normalise*`/clamp, and default to a documented constant.
3. Add new storage keys under the `tarmac.` namespace and document the key where the module defines its storage constants.
4. Use 2-space indent, double quotes, semicolons, `i += 1` loop increments, trailing commas in multiline literals, and kebab-case file names.
5. Return early on invalid/empty input; never throw across module boundaries or into the frame loop.
6. Log only actionable non-fatal issues with a bracketed subsystem tag (`[tarmac]`, `[controller]`).

---

*Convention analysis: 2026-12-24*
