---
last_mapped_commit: 460fd6d87cb1ff493d4cf5daa77509eb95224017
last_mapped_at: 2026-12-24
---
# Testing Patterns

**Analysis Date:** 2026-12-24

## Test Framework

**Runner:**
- No unit-test framework (no Jest/Vitest/Mocha/`node:test`). Tests are standalone Node ESM scripts (`*.mjs`) under `scripts/`, each with a top-level flow and a custom `check()` collector.
- Browser automation: `playwright-core` `^1.66.0` driving a locally installed Microsoft Edge/Chrome executable (`chromium.launch({ executablePath, headless: true })`), not bundled Playwright browsers.
- CI runs Node 22 on `ubuntu-latest` (`.github/workflows/ci.yml`, `.github/workflows/deploy.yml`).

**Assertion Library:**
- None. Hand-written checks: `check(name, ok, detail)` logs and records pass/fail; `scripts/features-check.mjs` adds `checkDeep(name, expected, actual)` using `isDeepStrictEqual` from `node:util` plus a custom `deepMismatches()` pretty-diff (up to 8 mismatches, numeric tolerance `1e-9` relative).

**Run Commands:**
```bash
npm run smoke             # node scripts/smoke.mjs - pure Node physics, no browser
npm run capture           # node scripts/capture.mjs - headless Edge studio/race/career flow (needs dev server on :5173)
npm run test:controls     # node scripts/controls-check.mjs - relay on :4399 + browser phone/wheel checks (needs dev server on :5173)
npm run test:features     # node scripts/features-check.mjs - Node model checks + headless Edge UI/feature checks (needs dev server on :5173)
npm run diag              # node scripts/diag.mjs - console/page error probe against :5173
npm run check:prod        # node scripts/prod-check.mjs - self-contained production-build check
npm run build             # vite build
```

- `npm run dev` must be running on `http://localhost:5173/` for `capture`, `test:controls`, `test:features`, and `diag` (they navigate directly to `http://localhost:5173/` and read the dev-only `window.__tarmac` hook). `smoke` and `check:prod` are self-contained.
- `npm run check:prod -- --dist <dir>` checks an existing production build; `--shots <dir>` saves screenshots; `--help` prints usage. Without `--dist` it runs `vite build --base=/TRAMAC/` into a temp directory, serves it strictly under `/TRAMAC/`, and cleans up.
- CI (`.github/workflows/ci.yml`) runs only `npm run smoke` and `npm run build`. The deploy workflow runs `npm run build -- --base=/TRAMAC/` then `npm run check:prod -- --dist dist` as the deploy gate (`.github/workflows/deploy.yml`).

## Test File Organization

**Location:**
- All test and test-support scripts live flat in `scripts/`; there are no `*.test.js` / `*.spec.js` files and no co-located test files.
- Pure modules are imported directly from `../src/*.js` by test scripts (e.g. `scripts/features-check.mjs` imports `../src/weather.js`, `../src/career.js`, `../src/characters.js`, `../src/collision.js`, `../src/replay.js`, `../src/lap-data.js`, `../src/challenge.js`, `../src/track.js`).

**Naming:**
- `scripts/smoke.mjs` - physics model checks in plain Node.
- `scripts/capture.mjs` - end-to-end browser flow + screenshots + structured JSON summary.
- `scripts/features-check.mjs` - pure model checks, static markup/CSS checks, and browser feature checks.
- `scripts/controls-check.mjs` - controller relay/WebSocket checks and browser phone/wheel checks.
- `scripts/prod-check.mjs` - production build/base-path/browser checks.
- `scripts/diag.mjs` - quick browser diagnostics probe.
- `scripts/controller-server.mjs` - production server module imported by tests and Vite (not a test itself).

**Structure:**
```
scripts/
├── smoke.mjs              (71 lines, ~3 KB)    pure physics
├── diag.mjs               (25 lines, ~1 KB)    console/pageerror dump
├── capture.mjs            (689 lines, ~27 KB)  browser E2E + screenshots
├── prod-check.mjs         (1271 lines, ~49 KB) production build check
├── controls-check.mjs     (2665 lines, ~108 KB) relay + phone + wheel checks
├── features-check.mjs     (6445 lines, ~233 KB) pure + browser feature checks
└── controller-server.mjs  (494 lines, ~16 KB)  shared server
```
- Large scripts are divided by banner comments such as `// ---------------------------------------------------------------- pure data`, `// ---------------------------------------------------------------- browser`, `// ------------------------------------------------------- wheel/gamepad test` (`scripts/features-check.mjs`, `scripts/controls-check.mjs`).

## Test Structure

**Suite Organization (pure Node, `scripts/smoke.mjs`):**
```js
import { createCarState, stepCar, SURFACES, CAR } from "../src/car-physics.js";

const DT = 1 / 120;
const run = (state, input, surface, seconds) => {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i += 1) stepCar(state, input, DT, surface);
  return state;
};

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  if (!ok) failures += 1;
}

let car = createCarState();
run(car, { throttle: 1, steer: 0 }, SURFACES.road, 5);
const kmh5 = car.speed * 3.6;
check("5 s full throttle above 130 km/h", kmh5 > 130, `${kmh5.toFixed(1)} km/h`);
// ...
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
```

**Collector pattern (`scripts/features-check.mjs`):**
```js
const failures = [];
const results = {};
function check(name, value, detail) {
  results[name] = Boolean(value);
  if (!value) failures.push(detail ?? name);
}

function checkDeep(name, expected, actual) {
  let ok = false;
  try {
    ok = isDeepStrictEqual(expected, actual);
  } catch {
    ok = false;
  }
  if (!ok) {
    const mismatches = deepMismatches(expected, actual);
    ok = mismatches.length === 0;
    results[name] = ok;
    if (!ok) failures.push(`${name}: ${mismatches.join(" | ")}`);
  } else {
    results[name] = true;
  }
  return ok;
}
```
- `features-check.mjs` ends with a JSON summary `{ ok, results, failures, errors }` and `process.exit(ok ? 0 : 1)`.
- `controls-check.mjs` records `{ name, passed, detail }` objects, logs `ok`/`FAIL`, prints `N/M controls checks passed`, and sets `process.exitCode = 1` if any failed.
- `capture.mjs` computes one `ok` boolean from named checks and prints a JSON object; exits `ok ? 0 : 1`.
- `prod-check.mjs` collects into `summary.failures` / `summary.errors`, prints the summary, exits `summary.ok ? 0 : 1`.

**Browser setup pattern (`scripts/capture.mjs`, `scripts/features-check.mjs`, `scripts/controls-check.mjs`):**
```js
const executablePath = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].find((p) => existsSync(p));
if (!executablePath) {
  console.error("edge not found");
  process.exit(1);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
});
page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));

await page.goto("http://localhost:5173/", { waitUntil: "load" });
await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
await page.waitForFunction(
  () => {
    const status = window.__tarmac?.modelStatus;
    return status && status !== "loading";
  },
  null,
  { timeout: 60000 }
).catch(() => {});
```
- `scripts/prod-check.mjs` discovers the browser host-aware via `findBrowser()` (env `EDGE_PATH`, `CHROME_PATH`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, then platform paths including Linux/macOS/Windows), and accepts `--dist`/`--shots`/`--help` arguments through `parseArgs()`.

**Patterns:**
- Read state via `page.evaluate(() => window.__tarmac...)` and DOM reads (`document.getElementById(...).textContent`, `dataset`, `hidden`, `classList.contains`), then assert plain boolean expressions in `check(...)`.
- Drive real interactions with `page.click(...)`, `page.keyboard.press/down/up(...)`, `page.waitForSelector(...)`, `page.waitForFunction(...)`, `page.waitForEvent("download")`.
- Use explicit timeouts on waits (`{ timeout: 5000..240000 }`) and short settle waits (`page.waitForTimeout(...)`) around transitions; some expected waits are wrapped in `.catch(() => {})` when GLB decode is best effort.
- Persistence is tested with `reloadPage()` (`scripts/features-check.mjs:787`) or a reload followed by re-reading DOM + `localStorage`.
- Browser tests share a `try { ... } catch (error) { failures.push(\`script: ${error.stack ?? error.message}\`); } finally { ... }` shape so unexpected exceptions still produce a failure report and cleanup (browser/sockets closed).
- `scripts/prod-check.mjs` wraps `main()` in `try/finally` to close browser/server and `rm(workRoot, { recursive: true, force: true })`; runtime logs are collected by `wirePageDiagnostics(page)` (console errors, pageerrors, request failures, HTTP errors, off-base requests) and folded into `summary.errors`.

## Mocking

**Framework:** none (no Sinon/Jest/Vitest mocking). Tests use the real modules in Node and a real headless browser against the real dev/production build; deterministic hooks replace internal test seams.

**Patterns:**
- **Dev test hook:** `src/main.js` exposes `window.__tarmac` only under `if (import.meta.env.DEV)` (`src/main.js:5014`). It provides state getters (`snapshot`, `track`, `modelStatus`, `stats`, `handling`, `weatherInfo`, `ghostInfo`, `replayInfo`, `career`, `remoteState`, ...) and deterministic actions (`skipCountdown`, `armLap`, `parkAt`, `finishRace`, `finishSession`, `setDamage`, `setDifficulty`, `setWeather`, `setTyre`, `setTyreWear`, `startChallenge`, `startCareerRound`, `openCareer`, `acceptContract`, `openReplay`, `seekReplay`, `openPhoto`, `closePhoto`, `selectCar`, `selectLayout`, `selectTab`, ...). `scripts/prod-check.mjs` asserts `typeof window.__tarmac === "undefined"` in the production bundle.
- **Fake racing wheel / gamepad:** injected before page scripts with `page.addInitScript()` in `scripts/controls-check.mjs:2598`:
  ```js
  await wheelPage.addInitScript(() => {
    const pad = {
      id: "Logitech G923 Racing Wheel",
      index: 0,
      connected: true,
      mapping: "",
      axes: [0, 1, 1, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
      timestamp: 0,
    };
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => [pad],
    });
    window.__fakeWheel = pad;
  });
  ```
  Tests then mutate `window.__fakeWheel.axes` / `.buttons[...]` inside `page.evaluate(...)` and wait for the next input poll (e.g. 250 ms) before reading `window.__tarmac.controls`.
- **Real WebSocket phone/relay:** `scripts/controls-check.mjs` imports `createControllerServer` and `WebSocket` from `ws`, starts an isolated relay on port `4399` (`logger: null`), opens real `ws://127.0.0.1:4399/ws?role=game|pad&room=...` clients, and uses a buffered `waitFor(socket, predicate, timeout = 4000)` helper (`socket.seen` array) to avoid handshake races. The browser half pairs a real phone WebSocket to the dev server's controller on `:4174` and opens the HTTPS phone page with `ignoreHTTPSErrors: true` in the browser context.
- **Synthetic device orientation/motion:** `scripts/controls-check.mjs` dispatches `new Event("deviceorientation")` / `new Event("devicemotion")` with `alpha`/`beta`/`gamma` and `rotationRate` values to exercise gyro steering, calibration, sensitivity and screen-orientation mapping through the real page code.
- **Local static server:** `scripts/prod-check.mjs` implements `startStaticServer(rootDir)` with an explicit MIME map, returns 404 for paths outside `/TRAMAC/`, and tracks model response sizes; tests verify no off-base requests and all asset loads.

**What to Mock:**
- External devices/inputs (gamepads/wheels, phone orientation, phone sockets) through `addInitScript` or real local WebSocket clients.
- Nothing inside `src/` modules: import the real pure functions in Node (`weather.js`, `career.js`, `lap-data.js`, etc.) and drive the real DOM in the browser.

**What NOT to Mock:**
- The game logic, physics, weather/tyre model, career transitions, track layouts, or render loop. The browser tests must wait for real GLB decode and inspect real canvas screenshots / real downloads.
- The production bundle in `prod-check.mjs` must be exercised without `window.__tarmac`.

## Fixtures and Factories

**Test Data:**
- No fixture files. Expected data is inline constants duplicated in the scripts that need it:
  - `CIRCUIT_EXPECTED` in `scripts/capture.mjs:62` and `EXPECTED_LAYOUT_IDS` + `CIRCUIT_SPECS` in `scripts/features-check.mjs:883` (official circuit lengths, surfaces, abbreviations, specs).
  - `CAR_IDS` (`scripts/features-check.mjs:866`), `OFFICIAL_CARS` + `KTX2_CARS` (`scripts/prod-check.mjs:23`).
  - `FINAL_HELMET` / `FINAL_DRIVER` (`scripts/features-check.mjs:91`), `freshCareerDriver()` (`scripts/features-check.mjs:2067`).
- Pure-data factories in sourced modules create valid states for tests: `createCarState()` (`src/car-physics.js`), `createCareer()` (`src/career.js`), `createReplayBuffer()` (`src/replay.js`), `createControllerServer({ root, logger })` (`scripts/controller-server.mjs`).
- Expected-state builders in `scripts/features-check.mjs` rebuild DOM/state snapshots from the same pure model functions and compare them against browser reads with `checkDeep`:
  - `engineerEntry`, `rivalEntry`, `publicRadio`, `expectedFeed`
  - `playerIdentityFor`, `boardFrom`, `expectedRows`, `expectedPodium`, `expectedResults`
  - `expectedDriverPanel`, `expectedHub`
  - DOM readers: `readDriverPanel`, `readChrome`, `readCareerHub`, `readResults`, `readShareCard`
  - Flow helper: `runShareCheck(name, expectedFilename)`
- Screenshots:
  - `scripts/capture.mjs` writes screenshots to `C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-*.png` (kept outside the repo).
  - `scripts/prod-check.mjs` only saves shots when `--shots <dir>` is passed (use a directory outside the repo or ignored build dir).
  - `docs/screenshots/` contains committed README images (not generated by tests on demand).

**Location:**
- Inline in each script; no shared test-helper directory. Duplication across `capture.mjs` and `features-check.mjs` is intentional so each script is runnable independently.

## Coverage

**Requirements:** None enforced. No coverage tool (`c8`, `nyc`, `istanbul`, Vitest coverage) is installed or configured; there is no coverage script or threshold.

**View Coverage:**
- Not applicable. Functional coverage is tracked instead through named assertion results:
  - `scripts/features-check.mjs` prints a `results` object keyed by check names (e.g. `bootHotlap`, `weatherFactors`, `charCareerHub`) and a `failures` array.
  - `scripts/controls-check.mjs` prints `N/M controls checks passed`.
  - `scripts/prod-check.mjs` prints the full `summary` JSON including `failures`, `errors`, `consoleErrors`, `pageErrors`, `requestFailures`, `httpErrors`, `offBaseRequests`.

## Test Types

**Unit Tests (pure Node):**
- `scripts/smoke.mjs`: car physics (`createCarState`, `stepCar`) — acceleration, top speed bounds, braking, steering sign, analog vs keyboard steering ramp, lateral slip bound, grass penalty, reverse cap, 100 km/h turn radius.
- `scripts/features-check.mjs` "pure data", "weather and tyres", "characters and career" sections run in Node against production modules: challenge seeding/determinism and share links, ghost encode/decode/delta, medal thresholds, standings, replay interpolation, oriented-box collision separation/normals/rotation, weather/tyre grip curves and wear, character normalisation, helmet SVG, radio lines, career state transitions and decoding, 24-layout geometry and trackside-furniture clearance audit, plus static markup/CSS assertions (`readFileSync` on `index.html` and `src/style.css`).
- `scripts/controls-check.mjs` relay section runs against `createControllerServer` over real HTTP/WebSocket before any browser starts.

**Integration Tests (browser + pure model):**
- `scripts/features-check.mjs` browser section boots the dev app in headless Edge and walks all 24 circuits, mode/difficulty toggles, challenge sheet, replay/photo, twelve-car race grid, rival contact/damage/retirement, weather/tyre UI, character/helmet studio, career hub, results/share card/download, and persistence; expected DOM snapshots are computed from the pure modules.
- `scripts/controls-check.mjs` browser section verifies the controls sheet, remote input merge, real phone pairing/reconnect, landscape/portrait layout, gyro mapping/calibration, and the synthetic wheel mapping path in a separate browser context.
- `scripts/capture.mjs` drives a broad studio + hotlap + race + career flow and writes screenshots plus a JSON state dump.

**End-to-End Tests (production bundle):**
- `scripts/prod-check.mjs` builds/serves the `/TRAMAC/` production bundle, verifies all 12 official GLBs and KTX2 basis assets load from the subpath, checks boot DOM/state, canvas/WebGL non-black pixel analysis (menu, driver/career panels, hotlap and race start/drive frames), driver/career UI and persistence, hotlap + race runs, and collects console/page/request/HTTP/off-base errors. It asserts the dev hook is absent in production.

**Diagnostics (no assertions):**
- `scripts/diag.mjs` loads `http://localhost:5173/`, waits 5 s, and prints console events, page errors, test-hook type, and `#overlay` presence as JSON.

## Common Patterns

**Async Testing:**
```js
await page.waitForFunction(
  () => window.__tarmac?.modelStatus && window.__tarmac.modelStatus !== "loading",
  null,
  { timeout: 60000 }
).catch(() => {});
await page.waitForTimeout(1400);

const value = await page.evaluate(async () => {
  window.__tarmac.input.setRemoteState({ steer: 0.8, throttle: 1, brake: 0, handbrake: true });
  await new Promise((resolve) => setTimeout(resolve, 120));
  const info = window.__tarmac.controls;
  window.__tarmac.input.clearRemoteState();
  return info;
});
```
- WebSocket waits use a predicate + buffered `socket.seen` queue and a timeout rejecting with `new Error("timed out waiting for a message")` (`scripts/controls-check.mjs:15`).
- File downloads are captured with `page.waitForEvent("download", { timeout: 15000 }).catch(() => null)` alongside the click that triggers the download (`scripts/features-check.mjs` `runShareCheck`).

**Error Testing:**
```js
check(
  "ghostRejectsBadPayload",
  decodeGhost("not json") === null && decodeGhost("{\"v\":1}") === null
);
```
- Page/console errors are treated as failures: every browser script registers `page.on("console", ...)` for `msg.type() === "error"` and `page.on("pageerror", ...)`, then asserts the collected error array is empty at the end.
- Negative paths are tested by observing absence or rejection: unknown controller commands are filtered (send `"eject"`, wait 600 ms, assert no `command` event), malformed ghosts/careers return `null`/normalised state, invalid ranges clamp.
- Runtime failures inside a script are caught and appended as `script: <stack>` to the failure list so the summary still prints and the process exits non-zero.

---

*Testing analysis: 2026-12-24*
