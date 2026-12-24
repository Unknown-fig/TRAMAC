---
phase: 01-foundation-trust-focus-ci-gates
verified: 2026-12-24T20:42:00Z
status: passed
score: 20/20 must-haves verified
behavior_unverified: 0
covered_files:
  - .github/workflows/ci.yml
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-01-PLAN.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-01-SUMMARY.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-02-PLAN.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-02-SUMMARY.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-03-PLAN.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-03-SUMMARY.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-04-PLAN.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-04-SUMMARY.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-05-PLAN.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-05-SUMMARY.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-06-PLAN.md
  - .planning/phases/01-foundation-trust-focus-ci-gates/01-06-SUMMARY.md
  - benchmarks/baseline.json
  - index.html
  - package.json
  - public/controller.html
  - scripts/bench.mjs
  - scripts/browser.mjs
  - scripts/controller-server.mjs
  - scripts/controls-check.mjs
  - scripts/features-check.mjs
  - scripts/foundation-check.mjs
  - scripts/prod-check.mjs
  - scripts/test-harness.mjs
  - src/boot-guard.js
  - src/boot.js
  - src/car-cache.js
  - src/car-model.js
  - src/controller-protocol.js
  - src/customization.js
  - src/focus-guard.js
  - src/input.js
  - src/main.js
  - src/persistence.js
  - src/remote.js
  - src/rivals.js
  - src/style.css
  - src/track-cache.js
  - src/track-query.js
  - src/track.js
  - tests/boot-guard.test.mjs
  - tests/browser-resolver.test.mjs
  - tests/car-cache.test.mjs
  - tests/ci-contract.test.mjs
  - tests/controller-protocol.test.mjs
  - tests/focus-guard.test.mjs
  - tests/harness.test.mjs
  - tests/persistence.test.mjs
  - tests/track-query.test.mjs
covered_digest: "v4:sha256:105d4b33d91c0c0d987bc5b1c95c009c3e435d65485cd1acd5d836b1dcf7cb88"
---

# Phase 1: Foundation — Trust, Focus & CI Gates Verification Report

**Phase Goal:** Make TARMAC's baseline trustworthy before feature work: typing and modals never trigger driving or race hotkeys, the phone relay rejects hostile requests without crashing, storage and WebGL failures surface clearly instead of failing silently, and browser suites, bounded caches and a recorded benchmark gate every later phase.
**Verified:** 2026-12-24T20:42:00Z
**Status:** passed

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Browser suites resolve an existing Chromium executable (env override, managed `playwright-core`, then local Chrome/Edge fallback) and throw a clear install message when nothing exists (01-01 / D-16) | ✓ VERIFIED | `tests/browser-resolver.test.mjs` in `npm run test:unit` (78/78 pass); `scripts/browser.mjs` shared by features, prod and foundation suites |
| 2 | Browser suites start their own Vite dev server and relay on ephemeral ports, inject relay ports before page scripts, use fresh contexts, close servers in `finally`, and never touch 5173/4174/4175 (01-01 / D-17, D-18) | ✓ VERIFIED | `tests/harness.test.mjs` and `tests/ci-contract.test.mjs` pass; `test:features`, `check:prod`, `test:foundation` all ran without a pre-existing dev server; contract test asserts no fixed ports in suites/workflows |
| 3 | Unexpected pageerror, console.error, failed requests and failed navigations fail suites; scoped allowances limited to explicit negative scenarios (01-01 / D-18) | ✓ VERIFIED | `tests/harness.test.mjs`; `npm run test:foundation` enforces strict error collector (`failures: []`, allowed only for the blocked `/src/main.js` import-failure check) |
| 4 | Focused editable/interactive controls are never driving input or hotkey triggers; keydown/keyup return before preventDefault/tracking/hotkeys and focusing a guarded target clears held keys (01-02 / D-01, D-02) | ✓ VERIFIED | `tests/focus-guard.test.mjs`; foundation focus/hotkey scenario verified typing `wasd`/`Space`/`rpv`/`Enter` in `#driver-name`, native input in `#controls-deadzone`, `#steer-invert`, `#steer-axis`, and focus clearing on `#hud-phone` |
| 5 | Race hotkeys fire only in active driving context; Escape closes any open modal from one app-level router even from modal inputs, pauses/resumes only while driving (01-02 / D-03) | ✓ VERIFIED | `tests/focus-guard.test.mjs`; foundation scenario verified Escape from controls/credits/challenge/career/replay/photo modals, Enter on focused close button, C/M/V/P hotkeys, Q ignored while driving, Escape pause, Enter resume, Q quit to garage |
| 6 | All source storage routes through `src/persistence.js`, never throws on blocked/quota storage, keeps `tarmac.*` keys/formats compatible, records health and queues one deduplicated non-blocking banner (01-02 / D-11, D-12) | ✓ VERIFIED | `tests/persistence.test.mjs`; foundation storage scenario verified thrown `setItem`/`removeItem`, throwing `localStorage` getter, single dismissible `#storage-warning` (`role=status`, `aria-live=polite`, `aria-atomic=true`), hidden-while-dismissed accounting, and normal `tarmac.difficulty`/`muted`/`driver`/`helmet` round-trip across reload |
| 7 | WebGL unavailable or startup failure before the game is usable reveals static readable `#webgl-fallback` with explanation, tips and reload button (01-03 / D-14) | ✓ VERIFIED | `tests/boot-guard.test.mjs`; foundation suite forced `getContext` null and aborted `/src/main.js`, both routed to readable fallback with working reload and no canvas/dev hook/recovery overlay |
| 8 | Normal startup through `src/boot.js` dynamically imports `src/main.js` and stays unchanged when WebGL works (01-03 / D-14) | ✓ VERIFIED | `tests/boot-guard.test.mjs`; `check:prod` boots the `/TRAMAC/` build (`ok: true`, 12 cars, 24 layouts), foundation suite boots normal scenario and still exposes `window.__tarmac` |
| 9 | Lost WebGL context calls `preventDefault`, holds simulation without resetting race state or catching up, shows recovery overlay with reload fallback, resumes same session only after post-restore render succeeds; overlay stays if recovery never completes (01-03 / D-15) | ✓ VERIFIED | `tests/boot-guard.test.mjs` recovery state tests; foundation suite real `WEBGL_lose_context`: `webglState { lost: true, overlayVisible: true, contextLost: true, shouldAdvance: false }`, race clock/pins held 450ms, `restoreContext()` resumed same race with clock delta < 5s and pose move <= 80, overlay hidden only after render success |
| 10 | Server, game remote client and controller page consume one shared protocol module defining ports 4174/4175, the 4-character room rule and alphabet, token query param and message limits (01-04 / D-05) | ✓ VERIFIED | `tests/controller-protocol.test.mjs`; `npm run test:controls` 152/152 checks pass, including relay serving `/controller-protocol.js` `no-store` and controller page consuming it |
| 11 | Relay returns 400 on malformed URLs/escapes without crashing, serves only regular files contained in `distDir`, trims `/api/info` to allowlisted origins, enforces Origin + pairing token on `/ws` before room/pad mutation (01-04 / D-06..D-08) | ✓ VERIFIED | `npm run test:controls` 152/152: malformed/escaping path 400/403 responses, containment checks, refused disallowed origins, token-gated WS pairing, trimmed live pairing info |
| 12 | Pairing URLs rebuilt from `lan`, room and per-run token each connect/regenerate, old links fail readably, HTTP/WS abuse rate-limited and capped, existing input/status/event/gyro behavior unchanged (01-04 / D-07, D-09, D-10) | ✓ VERIFIED | `npm run test:controls` 152/152 including gyro contract (0.583/0.479, 30° lock, 0.04 deadzone, 0.5–2.0 sensitivity); `src/remote.js` runtime config/token construction, server token never logged |
| 13 | Decoded car-model cache is a bounded LRU pinning every mounted scene, never evicts pinned scenes, disposes evicted geometry/material/texture once, reports stats through the dev hook (01-05 / D-20) | ✓ VERIFIED | `tests/car-cache.test.mjs`; foundation suite cache scenario: fresh boot 1 pinned `maxUnpinned: 3`, four switches then revisit stay bounded with exact `evictions`/`disposals` increments |
| 14 | Eager 11-rival preload removed; rivals load on demand, still become ready in race grid flow, release cache pins when models/fields dispose (01-05 / D-20, D-24) | ✓ VERIFIED | `src/rivals.js` on-demand creation; `npm run test:features` passes (`ok: true`, `failures: []`, `errors: []`) covering race grid/career flows; foundation suite confirms rival loading does not blow cache bounds |
| 15 | Built tracks cached in bounded LRU of at most 2 layouts with active pinned; layout switch reuses cached tracks by remove/re-add root, evicts/disposes only unpinned overflow via `disposeTrack`, exposes stats (01-05 / D-21) | ✓ VERIFIED | `tests/track-query.test.mjs`; foundation suite cache scenario: fresh `maxCached: 2`, three layout switches bounded with exact `evictions: 2, disposals: 2`, revisit increments to 3 |
| 16 | Pure nearest-segment module keeps exact full-scan return shape/tie-break; per-caller local-window locator searches wrapped window around hint, falls back on missing/boundary/large-distance, matches full scan within tolerance (01-05 / D-22) | ✓ VERIFIED | `tests/track-query.test.mjs`; foundation suite verifies `trackQueryStats` mirrors `nearestStats` key set and driving advances player/visual nearest counters; `npm run test:features` still green |
| 17 | `scripts/bench.mjs` runs deterministic fixed-step `stepCar` and nearest-lookup benchmarks in pure Node, emits readable/JSON with environment metadata, writes `benchmarks/baseline.json`, `--check` fails only above generous ceilings (01-05 / D-23) | ✓ VERIFIED | `npm run bench -- --check`: PASS (physics 0.000131ms, nearestFull 0.001289ms, nearestLocal 0.000990ms, fallback 0.000955ms, speedup 1.30x) against committed `benchmarks/baseline.json` |
| 18 | `npm run test:foundation` runs a self-hosted browser regression suite on isolated Vite/relay ports proving focus/hotkey isolation, Escape modal routing from inputs, storage-failure resilience with one dismissible non-blocking banner, forced-unavailable WebGL fallback, context-loss hold/restore, and bounded cache stats with zero unexpected console/page errors (01-06 / D-04, D-13..D-15, D-18, D-20..D-22) | ✓ VERIFIED | `npm run test:foundation`: `ok: true`, 74/74 checks passed, `failures: []`, all 5 scenarios + strict zero-unexpected-errors checks |
| 19 | `tests/ci-contract.test.mjs` pins package scripts and CI workflow gates, asserts `deploy.yml` intact with `/TRAMAC/` base and `check:prod -- --dist dist`, and no new runtime dependency added (01-06 / D-19, D-24) | ✓ VERIFIED | `node --test tests/ci-contract.test.mjs`: 7/7 pass; runtime dependencies exactly `qrcode-generator`, `selfsigned`, `three`, `ws`; `deploy.yml` unchanged in git |
| 20 | `.github/workflows/ci.yml` runs `npm ci`, Playwright Chromium install, `test:unit`, `smoke`, `/TRAMAC/` build, `test:controls`, `test:features`, `test:foundation`, `check:prod -- --dist dist` and `bench --check` on `pull_request` and push to `main`, preserving concurrency and `deploy.yml` (01-06 / D-19) | ✓ VERIFIED | `tests/ci-contract.test.mjs` parses `ci.yml` and asserts triggers, concurrency (`cancel-in-progress: true`), ordered gates, Node 22/npm cache, no fixed ports; local full gate run green |

**Score:** 20/20 truths verified (0 present, behavior-unverified)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `scripts/browser.mjs` | Cross-platform Playwright Chromium resolver/launcher | ✓ EXISTS + SUBSTANTIVE | Used by features, prod and foundation suites; unit-tested |
| `scripts/test-harness.mjs` | Isolated Vite/relay servers, config injection, error collector | ✓ EXISTS + SUBSTANTIVE | Used by features, prod and foundation suites; unit-tested |
| `tests/browser-resolver.test.mjs`, `tests/harness.test.mjs` | Resolver/harness unit coverage | ✓ EXISTS + SUBSTANTIVE | In `test:unit` (78/78) |
| `src/focus-guard.js`, `tests/focus-guard.test.mjs` | Guarded target/context/Escape predicates | ✓ EXISTS + SUBSTANTIVE | Wired into `src/input.js`/`src/main.js`; foundation scenario green |
| `src/persistence.js`, `tests/persistence.test.mjs` | Safe storage adapter with health/notification queue | ✓ EXISTS + SUBSTANTIVE | Used across `src/*`; foundation storage scenario green |
| `src/boot-guard.js`, `src/boot.js`, `tests/boot-guard.test.mjs` | WebGL probe, boot entry seam, recovery state | ✓ EXISTS + SUBSTANTIVE | `index.html` boots `src/boot.js`; foundation fallback/recovery scenarios green |
| `src/controller-protocol.js`, `tests/controller-protocol.test.mjs` | Shared relay/controller protocol | ✓ EXISTS + SUBSTANTIVE | Consumed by relay, remote client, controller page; `test:controls` 152/152 |
| `src/car-cache.js`, `src/car-model.js`, `src/rivals.js`, `tests/car-cache.test.mjs` | Bounded pinned car cache + on-demand rivals | ✓ EXISTS + SUBSTANTIVE | Unit-tested; foundation cache scenario green |
| `src/track-cache.js`, `src/track-query.js`, `src/track.js`, `tests/track-query.test.mjs` | Bounded track cache + local-window nearest lookup | ✓ EXISTS + SUBSTANTIVE | Wired into `src/main.js`; foundation cache/lookup scenario green |
| `scripts/bench.mjs`, `benchmarks/baseline.json` | Reproducible benchmark + committed baseline | ✓ EXISTS + SUBSTANTIVE | `npm run bench -- --check` PASS |
| `scripts/foundation-check.mjs` | Self-hosted Phase 1 browser regression suite | ✓ EXISTS + SUBSTANTIVE | 74/74 checks, `ok: true` |
| `tests/ci-contract.test.mjs` | Pure Node workflow/scripts/deploy contract | ✓ EXISTS + SUBSTANTIVE | 7/7 tests pass |
| `.github/workflows/ci.yml` | PR + main push CI gates | ✓ EXISTS + SUBSTANTIVE | Ordered gates, Chromium install, concurrency preserved |
| `package.json` | `test:unit`, `test:foundation`, `bench` etc. | ✓ EXISTS + SUBSTANTIVE | Runtime deps unchanged (four packages) |

**Artifacts:** 14/14 verified

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|----|--------|---------|
| `scripts/features-check.mjs`, `scripts/prod-check.mjs`, `scripts/foundation-check.mjs` | `scripts/test-harness.mjs` | `startViteDevServer`, `startRelay`, `applyPageConfig`, `attachErrorCollector`, `launchChromium` | ✓ WIRED | Suites self-host and pass without dev server on 5173 or relay on 4174/4175 |
| `src/input.js` | `src/focus-guard.js` | guarded-target check at top of key handlers + focusin clear | ✓ WIRED | Foundation typing/modal/hotkey scenario green |
| `src/input.js`, `src/customization.js`, `src/remote.js`, `src/main.js` | `src/persistence.js` | `getItem`/`setItem`/`removeItem`/read helpers | ✓ WIRED | Foundation storage-failure and reload round-trip scenario green |
| `index.html` | `src/boot.js` | module script entry replacing direct `src/main.js` | ✓ WIRED | Normal boot fixtures, `check:prod`, fallback scenarios green |
| `src/main.js` | `#webgl-recovery` / `#webgl-fallback` | contextlost/restored listeners + guarded loop | ✓ WIRED | Real context loss/restore scenario green |
| `scripts/controller-server.mjs`, `src/remote.js`, `public/controller.html` | `src/controller-protocol.js` | shared constants/validators, runtime config ports | ✓ WIRED | `test:controls` 152/152, gyro contract green |
| `src/car-model.js` | `src/car-cache.js` | pin on mount, unpin/dispose on release | ✓ WIRED | `tests/car-cache.test.mjs` + foundation cache stats |
| `src/main.js` | `src/track-cache.js`, `src/track-query.js` | selectLayout acquire/release + per-caller locators | ✓ WIRED | `tests/track-query.test.mjs` + foundation cache/lookup stats |
| `scripts/bench.mjs` | `benchmarks/baseline.json` | `--write-baseline` / `--check` | ✓ WIRED | `bench --check` PASS locally |
| `tests/ci-contract.test.mjs` | `package.json`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` | text contract assertions | ✓ WIRED | 7/7 pass |

**Wiring:** 10/10 connections verified

## Requirements Coverage

| Requirement | Status | Blocking Issue |
|-------------|--------|----------------|
| QUAL-01: Typing/modals never steer or fire race hotkeys; hotkeys only active driving | ✓ SATISFIED | — |
| QUAL-02: Relay hardening, containment, protocol match, token/Origin pairing, trimmed info, rate limits | ✓ SATISFIED | — |
| QUAL-03: Storage failures keep game running with non-blocking warning banner | ✓ SATISFIED | — |
| QUAL-04: WebGL-unavailable fallback and lost-context recovery | ✓ SATISFIED | — |
| QUAL-05: CI gates on PRs with deterministic headless Chromium and isolation | ✓ SATISFIED | — |
| QUAL-06: Bounded caches, local-window lookup, committed benchmark baseline | ✓ SATISFIED | — |

**Coverage:** 6/6 requirements satisfied

## Full Gate Verification Run (local, 2026-12-25)

- `npm run test:unit` → 78 pass, 0 fail (also re-run under Node 22: 78 pass, 0 fail)
- `npm run smoke` → all 9 checks passed (also re-run under Node 22)
- `npm run build -- --base=/TRAMAC/` → built
- `npm run test:controls` → 152/152 checks passed
- `npm run test:features` → `ok: true`, `failures: []`, `errors: []`
- `npm run test:foundation` → `ok: true`, 74/74 checks, `failures: []`
- `npm run check:prod -- --dist dist` → `ok: true` (12 cars, 24 layouts, no errors)
- `npm run bench -- --check` → PASS (also re-run under Node 22)

**Post-push CI correction:** CI run #20 on `fec408e` failed at `Unit tests` because the original `test:unit` script (`node --test tests`) passes a directory argument that Node 22 rejects (`Cannot find module .../tests`; Node 26 accepts it). `test:unit` now runs `node --test "tests/*.test.mjs"` (explicit Node-supported glob, verified cross-platform on Windows and Node 22.24), `tests/ci-contract.test.mjs` pins the new command, and 01-01/01-06 summaries record the deviation. No runtime dependencies or existing scripts were changed beyond this command form.

## Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| — | — | None found | — | — |

**Anti-patterns:** 0 found (0 blockers, 0 warnings)

## Human Verification Required

None — all verifiable items checked programmatically. (Post-deploy live Pages and physical-phone gyro pairing remain release smoke checks outside the gated requirement set.)

## Gaps Summary

**No gaps found.** Phase goal achieved. Ready to proceed to Phase 2.
