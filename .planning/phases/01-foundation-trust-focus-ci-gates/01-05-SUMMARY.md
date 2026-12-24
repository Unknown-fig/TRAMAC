---
phase: 01-foundation-trust-focus-ci-gates
plan: 05
status: complete
requirements:
  - QUAL-06
---

# Plan 01-05 Summary: Bounded Caches, Local-Window Lookup & Benchmark Baseline

## Completed
- Added pure `src/car-cache.js` (`createBoundedCache`): pinned LRU of decoded prepared entries with `maxUnpinned` cap (default 3), API `get/has/put/pin/unpin/delete/clear/stats`. Placeholders from `pin()` reserve in-flight loads so a preparing promise cannot be evicted; `unpin()` touches the released entry to MRU before enforcing the cap; only unpinned entries evict; `onEvict(value, key)` is invoked at most once per live value and its exceptions are caught; `delete` returns whether a value was removed; stats `{ size, pinned, unpinned, maxUnpinned, evictions, disposals }` count live values only.
- Added `tests/car-cache.test.mjs` (9 tests): bounds, recency, pin protection, deferred eviction, placeholder reservations/failure cleanup, single-dispose on evict/delete/clear, stats, throwing disposers.
- Bounded car-model prepared cache in `src/car-model.js`:
  - Module `preparedLoads` dedupe map plus a shared bounded cache (`maxUnpinned: 3`, `onEvict: disposePreparedResources`).
  - `disposePreparedResources(prepared)` collects geometries, materials, material maps/arrays/uniforms/userData textures via Sets and disposes each resource exactly once with per-resource try/catch.
  - `loadPrepared` stores on success, removes its reservation on failure and cleans the dedupe map in `.finally`.
  - `preloadCarModel` kept as an explicit on-demand helper; `createCarModel` pins `spec.id` before load, releases the pin on failure and in idempotent `dispose()` after removing the scene from its group; evicted entries dispose resources once; `getCarCacheStats()` exported.
- Removed eager rival preloading: deleted `preloadRivalModels`/`preloadCarModel` import from `src/rivals.js`; removed `warmRivals`, `rivalWarmKey` and all five call sites from `src/main.js`; rivals now load on demand via `createCarModel`. `quitToMenu()` now disposes and nulls `rivalField` instead of only hiding it, releasing pinned rival models (cache cap then evicts/disposes the oldest unpinned scenes).
- Added pure `src/track-query.js` (no Three/DOM): `fullNearest(points, x, z)` reproduces the exact former `track.nearest` arithmetic, return shape `{ index, t, distance, lateral, nx, nz, centerX, centerZ, height }` and strict-less lowest-index tie-break; `createSegmentLocator(points, { window = 32, fallbackDistance })` keeps a per-caller hint, scans a wrapped ±window, falls back to full scan on no hint, boundary winner, wrapped window covering all segments, or distance beyond `fallbackDistance`, and reports `stats()` `{ calls, localScans, fullScans, fallbackScans, coldFallbacks, boundaryFallbacks, distanceFallbacks, fullWindowScans, hint }` plus `reset()`.
- Added pure `src/track-cache.js` (`createTrackCache({ maxCached = 2, dispose })`): pinned LRU of built layout tracks with placeholders, LRU touch on get/unpin, stats `{ size, pinned, unpinned, maxCached, evictions, disposals }`, single `dispose` per evicted unpinned track.
- Integrated track cache/locators in `src/track.js` and `src/main.js`:
  - `src/track.js` `nearest` delegates to `fullNearest`.
  - `main.js` module `trackCache` (max 2, disposer `disposeTrack(track.group)`); initial layout put+pinned; `selectLayout` removes previous root, unpins previous, reuses cached track or creates+puts, pins next, re-adds root, applies weather, rebuilds `playerLocator`/`visualLocator`.
  - Hot nearest sites use `playerLocator`; visual ahead/behind uses `visualLocator` so it never clobbers the player hint; both reset in `placeOnGrid`, `resetCar`, `armLap`, `parkAt`, `armRivalClash` (the only discontinuous `carState.x/z` writers).
  - Additive DEV getters `carCache`, `trackCache`, `trackQueryStats`, `nearestStats` on `window.__tarmac`.
- Added `tests/track-query.test.mjs` (9 tests): full-scan equivalence/tie-break/shape, wrapped window matches full scan, fallback on cold/boundary/distance, reset, and track-cache bounds/recency/pin/deferred eviction/placeholders/throwing disposers/single dispose.
- Added pure-Node `scripts/bench.mjs` + `npm run bench`:
  - Deterministic 256-segment fixture; 2 warmup + 9 measured batches per metric; physics 4800 steps/batch (`physicsStepMs`), nearest 1024 queries/batch (`nearestFullMs`, `nearestLocalMs` with warmed window-32 locator, `nearestFallbackMs` with per-query reset to exercise cold full-scan fallback), plus `nearestLocalSpeedup` and counts in JSON.
  - Checksum/index-sum/mismatch validation in every batch; fallback/local stats asserted.
  - Flags `--json` (only JSON on stdout), `--write-baseline`, `--check`, `--factor N` (default 5), `--baseline path`; invalid factor/missing/malformed baseline exit 1.
  - `--check` ceiling = `max(baseline * factor, floor)` with floors 0.05 ms physics, 0.25 ms nearest metrics to avoid sub-ms flapping across machines.
  - Committed `benchmarks/baseline.json` (`version: 1`, metadata date/Node/platform/arch/osRelease/cpuModel/gitCommit `80d5780`, metrics physicsStepMs 0.000144, nearestFullMs 0.001543, nearestLocalMs 0.000949, nearestFallbackMs 0.001117).

## Verification
- `npm run test:unit` -> 71 pass, 0 fail (includes 18 new cache/track-query tests).
- `npm run test:controls` -> 152/152 checks passed (gyro contract intact).
- `npm run test:features` -> `ok: true`, `failures: []`, `errors: []` (rivals ready on demand; `quitToMenu` disposal does not regress scenarios).
- `npm run smoke` -> all checks pass.
- `npm run build -- --base=/TRAMAC/` -> built.
- `npm run check:prod -- --dist dist` -> `ok: true`, failures/errors empty, 12 cars, 24 layouts verified.
- `npm run bench -- --check` -> PASS (baseline `benchmarks/baseline.json`).
- `--json` output parsed via `execFileSync` (version/metadata/metrics/nearestLocalSpeedup/counts present).
- `--factor nope` exits 1; missing baseline via `--baseline` exits 1.

## Deviations
- `quitToMenu()` now disposes and nulls `rivalField` rather than hiding it so rival cache pins are released on quit; verified by the full feature suite.
- Benchmark fallback batch resets the locator before every query so each measured call takes the cold full-scan fallback path (warm hints on the irregular fixture otherwise yielded local scans without hitting boundary fallback).
- `benchmarks/baseline.json` `gitCommit` metadata records the parent commit `80d5780` because it was generated before the 01-05 commit; `--write-baseline` refreshes it.
