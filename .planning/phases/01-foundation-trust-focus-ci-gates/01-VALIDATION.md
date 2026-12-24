---
phase: "1"
slug: "foundation-trust-focus-ci-gates"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-24"
---

# Phase 1 — Validation Strategy: Foundation — Trust, Focus & CI Gates

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Node 22 built-in `node:test` + `node:assert/strict` for pure modules; Playwright-core (existing devDependency, headless Chromium via `scripts/browser.mjs`) for browser suites |
| **Config file** | none — `node --test tests/*.test.mjs` runs pure tests; browser suites are self-contained Node scripts under `scripts/` |
| **Quick run command** | `node --test tests/*.test.mjs` |
| **Full suite command** | `npm run test:unit && npm run smoke && npm run build -- --base=/TRAMAC/ && npm run test:controls && npm run test:features && npm run test:foundation && npm run check:prod -- --dist dist && npm run bench -- --check` |
| **Estimated runtime** | ~3–5 minutes on CI (browser suites dominate; physics `smoke` and `bench` are a few seconds) |

---

## Sampling Rate

- **After every task commit:** Run `node --test tests/*.test.mjs` plus the task-specific script from the map below
- **After every plan wave:** Run the full suite command above
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** 180 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|
| 01-01-01 | 01 | 1 | QUAL-05 | T-01-01 | Resolver picks installed managed Chromium via `existsSync`, falls back to local Chrome/Edge, never trusts a missing path; tests never hardcode Edge | unit | `node --test tests/browser-resolver.test.mjs` | ✅ |
| 01-01-02 | 01 | 1 | QUAL-05 | T-01-01 | Harness starts Vite with `configFile:false` on port 0 and relay on ephemeral HTTP/HTTPS ports, injects `window.__TARMAC_CONFIG__`, collects errors, closes everything in `finally` | unit/integration | `node --test tests/harness.test.mjs` | ✅ |
| 01-01-03 | 01 | 1 | QUAL-05 | T-01-01 | Existing `test:features` and `check:prod` run without a pre-running dev server or fixed ports, with all assertions preserved | e2e | `npm run test:features` | ✅ |
| 01-02-01 | 01 | 1 | QUAL-01 | T-01-03 | Guarded focus targets never preventDefault/steer/add keys or fire race hotkeys; focusin clears held keys; hotkeys require active driving context; Escape closes any modal | unit + source | `node --test tests/focus-guard.test.mjs` | ✅ |
| 01-02-02 | 01 | 1 | QUAL-03 | T-01-04 | Persistence adapter never throws on blocked/quota storage, preserves byte-compatible `tarmac.*` values, records health, queues one deduplicated failure notification | unit | `node --test tests/persistence.test.mjs` | ✅ |
| 01-02-03 | 01 | 1 | QUAL-03 | T-01-04 | All `src/*` storage reads/writes/removes route through `src/persistence.js`; `#storage-warning` is non-blocking, accessible and dismissible; dev hook exposes health | source + unit | `node --test tests/persistence.test.mjs` | ✅ |
| 01-03-01 | 01 | 2 | QUAL-04 | T-01-05 | `probeWebGL2` detects missing/throwing WebGL without importing Three; boot failure reveals `#webgl-fallback` with actionable text and reload | unit | `node --test tests/boot-guard.test.mjs` | ✅ |
| 01-03-02 | 01 | 2 | QUAL-04 | T-01-06 | `index.html` boots via `src/boot.js`; context loss holds simulation without reset, restore resumes same race or keeps recovery overlay with Reload | source + unit | `node --test tests/boot-guard.test.mjs` | ✅ |
| 01-04-01 | 01 | 2 | QUAL-02 | T-01-07 | Shared protocol module defines ports, exact 4-char room rule, alphabet, token param and limits; relay serves it `no-store` | unit | `node --test tests/controller-protocol.test.mjs` | ✅ |
| 01-04-02 | 01 | 2 | QUAL-02 | T-01-08, T-01-09, T-01-10 | Relay returns 400 on malformed URL/decode, rejects traversal/prefix escapes, trims `/api/info` to allowlisted origins, enforces Origin+token before WS room mutation, rate-limits and caps rooms/pads, cleans up | unit/integration | `node scripts/controls-check.mjs` | ✅ |
| 01-04-03 | 01 | 2 | QUAL-02 | T-01-08 | Pairing URL is rebuilt from `lan` + room + fresh token each connect/regenerate with HTTPS when available; controller page consumes shared protocol and preserves token; negative tests cover wrong token/Origin | e2e | `npm run test:controls` | ✅ |
| 01-05-01 | 01 | 3 | QUAL-06 | T-01-11 | Prepared car-model cache is bounded LRU, never evicts pinned scenes, disposes evicted resources once, removes eager 11-rival preload, exposes stats | unit + source | `node --test tests/car-cache.test.mjs` | ✅ |
| 01-05-02 | 01 | 3 | QUAL-06 | T-01-12 | Track cache holds at most 2 layouts with active pinned and evicts/disposes unpinned LRU; pure local-window nearest matches full scan within tolerance with safe fallback and per-caller hints | unit | `node --test tests/track-query.test.mjs` | ✅ |
| 01-05-03 | 01 | 3 | QUAL-06 | T-01-13 | `scripts/bench.mjs` runs pure Node deterministic fixed-step physics + nearest full/local/fallback benchmarks, records `benchmarks/baseline.json`, `--check` fails only above generous ceilings | cli | `node scripts/bench.mjs --check` | ✅ |
| 01-06-01 | 01 | 4 | QUAL-01, QUAL-03, QUAL-04, QUAL-06 | T-01-03, T-01-04, T-01-05, T-01-06, T-01-11, T-01-12 | Browser regressions prove typing/modal isolation, storage-failure banner, forced-unavailable WebGL fallback, context lose/restore state hold, cache bounds/stats with zero unexpected errors | e2e | `npm run test:foundation` | ✅ |
| 01-06-02 | 01 | 4 | QUAL-05 | T-01-14 | `test:unit` runs all pure tests; existing controls/features/prod suites run on isolated servers and fail on unexpected errors | e2e | `node --test tests/ci-contract.test.mjs` | ✅ |
| 01-06-03 | 01 | 4 | QUAL-05 | T-01-14, T-01-15 | CI workflow runs install, Chromium install, smoke, `/TRAMAC/` build, controls, features, foundation, check:prod and bench `--check` on every PR; deploy workflow untouched | config contract | `node --test tests/ci-contract.test.mjs` | ✅ |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `tests/browser-resolver.test.mjs` — resolver precedence, missing-path rejection, platform candidates (QUAL-05)
- [x] `tests/harness.test.mjs` — ephemeral Vite/relay lifecycle, injected config, error collector filtering (QUAL-05)
- [x] `tests/focus-guard.test.mjs` — guarded targets, active-context gate, Escape/router helpers, held-key clear (QUAL-01)
- [x] `tests/persistence.test.mjs` — throwing getters, quota/security errors, JSON safety, dedupe queue, health (QUAL-03)
- [x] `tests/boot-guard.test.mjs` — WebGL probe variants, boot-failure routing, recovery state transitions (QUAL-04)
- [x] `tests/controller-protocol.test.mjs` — shared constants, room/token validation (QUAL-02)
- [x] `tests/car-cache.test.mjs` — bounded LRU policy, pin protection, single disposal, stats (QUAL-06)
- [x] `tests/track-query.test.mjs` — full/local nearest equivalence, tie-break, boundary/large-distance fallback, locator reset (QUAL-06)
- [x] `tests/ci-contract.test.mjs` — package scripts and workflow step contract (QUAL-05)
- [x] `benchmarks/baseline.json` — generated after `scripts/bench.mjs` exists (QUAL-06)

Existing Playwright-core and Vite installations cover browser/suite execution; Node built-ins cover unit tests. No test framework install is required.

---

## Manual-Only Verifications

All Phase 1 behaviors have automated verification. Post-deploy verification of GitHub Pages (`https://unknown-fig.github.io/TRAMAC/`) and a physical-phone gyro pairing check are release smoke checks outside the gated requirement set; `check:prod` and `test:controls` automation cover their contracts.

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 180s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** 2026-12-25 — Phase 1 validated; every gate green locally (`test:unit` 78/78, `smoke`, `/TRAMAC/` build, `test:controls` 152/152, `test:features`, `test:foundation` 74/74, `check:prod`, `bench -- --check`).
