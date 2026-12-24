---
phase: 01-foundation-trust-focus-ci-gates
plan: 06
status: complete
requirements:
  - QUAL-01
  - QUAL-02
  - QUAL-03
  - QUAL-04
  - QUAL-05
  - QUAL-06
---

# Plan 01-06 Summary: Browser Foundation Suite, CI Contract Test & Workflow Gates

## Completed
- Added `scripts/foundation-check.mjs`, a self-hosted Phase 1 browser regression suite on isolated ephemeral ports:
  - Bootstraps one Vite dev server (`startViteDevServer({ root })`, `configFile: false`, port 0), one loopback relay (`startRelay({ root, allowedOrigins, lan: "127.0.0.1" })`, ephemeral HTTP/HTTPS), and Chromium via `launchChromium` from `scripts/browser.mjs`.
  - Uses a fresh browser context (`1440x900`) per scenario, `applyPageConfig` injected before page scripts, and `attachErrorCollector` with strict zero-unexpected-error enforcement (only the negative import-failure scenario adds a narrowly scoped allowance for the aborted `/src/main.js` request and its resource console line).
  - Logs `PASS`/`FAIL` per check, ends with the JSON summary `{ ok, total, passed, results, failures }`, closes contexts/browser/relay/Vite in `finally`, and exits 1 on failures.
  - **Focus/hotkey isolation (QUAL-01)**: garage boots idle with clean input and hidden modals; typing `wasd`, `Space`, `rpv`, `Enter` in `#driver-name` edits only the driver profile and leaves driving/hotkey state identical; range (`#controls-deadzone` ArrowRight), checkbox (`#steer-invert` Space) and select (`#steer-axis` ArrowDown) receive native keyboard input inside the controls modal; Escape from a focused range/close control closes controls/credits/challenge/career modals without pausing; Enter activates the focused close button; body-focus start + W accelerates; focusing `#hud-phone` while holding W clears held drive keys without pausing; blur restores body focus and releases throttle; C cycles camera, M toggles mute, V opens replay and Escape from the replay scrub returns to pause, P opens photo and Escape returns to pause, Q is ignored while driving, Escape pauses, Enter resumes, Q from pause quits to garage.
  - **Persistence resilience (QUAL-03)**: `Storage.prototype.setItem`/`removeItem` throwing QuotaExceededError/SecurityError for `tarmac.*` keys keeps live mute/difficulty UI updates working, records failures in `persistenceHealth`, shows the single non-blocking `#storage-warning` banner (`role=status`, `aria-live=polite`, `aria-atomic=true`), hides it on dismiss, keeps it hidden on later failures while health counts them, and counts failed removes; a throwing `localStorage` getter at boot keeps defaults, records read failures without a banner, and shows the banner on the first failed write; normal `tarmac.difficulty`, `tarmac.muted`, `tarmac.driver` and `tarmac.helmet` round-trip unchanged through a reload.
  - **WebGL boot fallback (QUAL-04)**: overriding `HTMLCanvasElement.prototype.getContext` to return null for WebGL reveals `#webgl-fallback` (`role=alert`, readable message + tips, visible RELOAD button that re-navigates), with no canvas, no dev hook and no recovery overlay; aborting `/src/main.js` routes through the same readable fallback with the scoped error allowance and zero unexpected errors.
  - **Context loss/restore recovery (QUAL-04)**: real `WEBGL_lose_context` `loseContext()` marks `webglState { lost: true, overlayVisible: true, contextLost: true, shouldAdvance: false }`, prevents the lost event, shows `#webgl-recovery` (`role=status`, `aria-live=polite`, `aria-atomic=true`, state `lost`), and pins race clock/progress/pose for 450ms; `restoreContext()` resumes the same race/lap/car without a clock jump (delta < 5s, pose move <= 80), hides the overlay only after a post-restore render succeeds, and settles to `ok`.
  - **Bounded caches/lookup stats (QUAL-06)**: fresh boot stats are one pinned car (`maxUnpinned: 3`) and one pinned track (`maxCached: 2`); four car switches stay bounded with exact stats on the fourth (`evictions: 1, disposals: 1`) and a revisit (`evictions: 2, disposals: 2`); three layout switches stay bounded with exact stats on the third (`evictions: 2, disposals: 2`) and a revisit (`evictions: 3, disposals: 3`); `trackQueryStats` mirrors `nearestStats` with the full counter key set, and driving advances player/visual nearest counters.
- Added `"test:foundation": "node scripts/foundation-check.mjs"` to `package.json` after `test:features`; all existing scripts unchanged.
- Added `tests/ci-contract.test.mjs` (pure Node built-ins only, 7 tests):
  - Pins `test:unit` (`node --test "tests/*.test.mjs"`), `bench` (`node scripts/bench.mjs`), `test:foundation` (`node scripts/foundation-check.mjs`) and presence of dev/build/preview/smoke/capture/diag/test:controls/test:features/controller/check:prod.
  - Pins runtime dependencies to exactly `qrcode-generator`, `selfsigned`, `three`, `ws`; devDependencies keep `playwright-core` and `vite`.
  - Parses `ci.yml` as text (indent-aware block extraction, no YAML dependency) and asserts push/pull_request triggers on main, concurrency group + `cancel-in-progress: true`, all required install/build/gate run steps (npm ci, `npx playwright-core install --with-deps chromium`, test:unit, smoke, `build -- --base=/TRAMAC/`, test:controls, test:features, test:foundation, `check:prod -- --dist dist`, `bench -- --check`) with Chromium install after npm ci and before tests, `/TRAMAC/` build before check:prod, ubuntu-latest/checkout@v4/setup-node@v4/Node 22/npm cache, and no fixed 5173/4174/4175 ports.
  - Asserts `deploy.yml` still builds `/TRAMAC/`, runs `check:prod -- --dist dist` before `upload-pages-artifact@v3` (`path: dist`), uses `deploy-pages@v4`, and contains no dev server/relay/fixed-port bindings.
  - Asserts the Phase 1 test suites (`browser-resolver`, `harness`, `focus-guard`, `persistence`, `boot-guard`, `controller-protocol`, `car-cache`, `track-query`, `ci-contract`), helper scripts (`browser.mjs`, `test-harness.mjs`, `foundation-check.mjs`, `bench.mjs`) and `benchmarks/baseline.json` exist, and that `foundation-check.mjs` uses the shared harness helpers with no fixed ports.
- Extended `.github/workflows/ci.yml` while keeping `name: CI`, push/pull_request triggers on main, the `ci-${{ github.ref }}` concurrency block, the single `build` job on `ubuntu-latest`, checkout/setup-node v4 with Node 22 and npm cache; added the Playwright Chromium install step and ordered gate steps: unit, smoke, `/TRAMAC/` production build, controls, features, foundation, `check:prod -- --dist dist`, `bench -- --check`. `.github/workflows/deploy.yml` was not modified.

## Verification
- `npm run test:unit` -> 78 pass, 0 fail (71 existing + 7 new `ci-contract` tests).
- `node --test tests/ci-contract.test.mjs` -> 7 pass, 0 fail (failed before the `ci.yml` update on the missing gates, passed after).
- `npm run test:foundation` -> `ok: true`, 74/74 checks passed, `failures: []`, all 5 scenarios and zero unexpected browser errors.
- `npm run smoke` -> all checks passed.
- `npm run build -- --base=/TRAMAC/` -> built.
- `npm run test:controls` -> 152/152 checks passed (gyro contract intact).
- `npm run test:features` -> `ok: true`, `failures: []`, `errors: []`.
- `npm run check:prod -- --dist dist` -> `ok: true`, 12 cars, 24 layouts, no errors.
- `npm run bench -- --check` -> PASS against `benchmarks/baseline.json`.

## Deviations
- `test:unit` was initially added as `node --test tests`. CI on Node 22 rejected the directory argument (Node 26 accepts it), so after CI run #20 failed at Unit tests the script became `node --test "tests/*.test.mjs"`, the contract test was updated to pin it, and both Node 22.24 and Node 26 runs were verified at 78/78.
- Local browser runs resolve the installed Edge/Chrome fallback through `scripts/browser.mjs` because managed Playwright Chromium is not installed on this machine; CI installs Chromium explicitly with `npx playwright-core install --with-deps chromium` before the gates.
- The import-failure scenario intentionally aborts `/src/main.js` and allows only that blocked request plus its matching console line, failing on every other unexpected browser error.
- The contract test additionally asserts relative ordering (Chromium install before tests, `/TRAMAC/` build before `check:prod`, prod check before Pages upload) and absence of fixed 5173/4174/4175 ports so the workflow cannot silently drift back to developer-bound ports.
