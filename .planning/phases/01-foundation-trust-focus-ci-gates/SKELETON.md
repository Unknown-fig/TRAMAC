# Walking Skeleton — TARMAC

**Phase:** 1
**Generated:** 2026-12-24

## Capability Proven End-to-End

A player can open the static TARMAC game, drive and edit settings safely (typing and modals never steer, storage/WebGL failures show a readable non-blocking message instead of failing silently), pair a phone through the hardened local relay with HTTPS gyro steering, and every phase change is proven by deterministic, CI-gated browser tests with bounded caches and a committed benchmark baseline on `/TRAMAC/`.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Framework | Vanilla JavaScript ES modules + Three.js r187, Vite 8, no UI framework/TypeScript | Existing stack and static-first deployment; D-24 forbids new runtime dependencies or redesign in Phase 1. |
| Data layer | Browser `localStorage` behind a central `src/persistence.js` adapter (injectable backend, `tarmac.*` keys/formats byte-compatible, bounded in-memory caches) | No backend for core play; gives health/fallback and single ownership of storage failures without migrating data. |
| Input model | Single keyboard sink (`createInput`) guarded by a pure focus classifier + active-context hotkey gate + app-level Escape router | Centralizes context safety without changing existing input/pad/remote/gyro merging or callback APIs. |
| Phone relay | Local Node companion relay (`scripts/controller-server.mjs`) consuming shared `src/controller-protocol.js`, per-run pairing token + Origin allowlist, ephemeral-port safe | Keeps zero-config LAN pairing while making the HTTP/WS boundary crash-proof and abuse-limited. |
| Auth / trust | Per-relay-run ≥128-bit token in pairing URL, allowlisted/reflected Origin CORS, Origin+token WS admission, trimmed `/api/info` | No accounts/backend; pairs phone and game with minimum disclosure and no wildcard CORS. |
| Failure surfaces | Static `#webgl-fallback` + `#webgl-recovery` panels in `index.html` with inline critical CSS; `#storage-warning` live banner (`role=status`) | Must render before/without Three/main or game styles; non-blocking and accessible. |
| Testing | Playwright-core headless Chromium via `scripts/browser.mjs` + `scripts/test-harness.mjs` (isolated Vite/relay on ephemeral ports, injected runtime ports, error collector), Node built-in `node:test` for pure modules, `scripts/bench.mjs` for pure Node benchmarks | Deterministic CI on Linux without pre-installed Edge or a developer dev server; no new test dependencies. |
| Deployment target | Static GitHub Pages under `/TRAMAC/` (existing `deploy.yml`), local `vite` dev + optional `npm run controller` relay | Core game must remain offline/static-first; CI gates mirror deployment base. |
| Directory layout | Game modules flat in `src/`; Node tooling/relay/tests in `scripts/`; pure unit tests in `tests/`; benchmark baseline in `benchmarks/` | Matches existing repo conventions (`.agents/GEMINI.md`, `ARCHITECTURE.md`, `STRUCTURE.md`). |

## Stack Touched in Phase 1

- [x] Project scaffold (existing Vite 8 + vanilla ES modules + Three.js; npm scripts preserved, new `bench`, `test:unit`, `test:foundation` added)
- [x] Routing — static single-page game entry (`index.html` → `src/boot.js` → `src/main.js`) plus local relay routes (`/`, `/controller`, `/controller-protocol.js`, `/api/info`, `/health`, `/ws`)
- [x] Data layer — real reads/writes through `src/persistence.js` (driver, settings, best laps, medals, ghosts, customizations, phone pairing, controls); bounded car/track caches
- [x] UI — existing game UI preserved; new non-blocking storage banner, WebGL fallback panel, context-recovery overlay; focus/hotkey guard wired through existing controls
- [x] Deployment — existing `/TRAMAC/` GitHub Pages build path verified by `check:prod`; CI gates run on PRs/pushes via `.github/workflows/ci.yml`

## Out of Scope (Deferred to Later Slices)

- Physics rate increase, slip tyres, surfaces and validation traces (Phase 3)
- Assists, realism presets and per-car physics profiles (Phase 2)
- Dynamic weather, thermal tyres and track evolution (Phase 4)
- Race weekend (qualifying, starts, podium, AI skill, sector splits) (Phase 5)
- Telemetry, ghost export/import, long replay, setup sharing (Phase 6)
- HUD widget layouts and colour-blind palettes (Phase 7)
- Keyboard remapping, touch/tilt controls, PWA/offline, graphics presets (Phase 8)
- CSP tightening, externalising controller inline assets beyond shared protocol module, richer cache UI
- Any code, assets, sounds or branding from LibreCorsa; any new runtime npm dependency

## Subsequent Slice Plan

Each later phase adds one vertical slice on top of this skeleton without altering its architectural decisions:

- Phase 2: Assists, realism presets and distinct per-car physics profiles on the existing pure `car-physics.js` and persistence/cache seams.
- Phase 3: Higher-rate load-transfer physics kernel, slip tyres, surfaces and deterministic validation traces using the committed `benchmarks/baseline.json` and local-window nearest helper.
- Phase 4: Seeded evolving weather, thermal tyres and shared track-state pipeline on the same fixed-step loop and persistence adapter.
- Phase 5: Race weekend flow (qualifying, starts, cool-down, podium, AI skill slider, sector split gaps) on the existing race flow.
- Phase 6: Practice/telemetry traces, versioned ghost files, long replay and setup sharing on the existing storage/ghost seams.
- Phase 7: Widget-registry HUD layouts and opt-in colour-blind-safe palettes respecting the focus guard.
- Phase 8: Keyboard remapping, touch/tilt controls, PWA under `/TRAMAC/` and graphics presets on the guarded input and boot seams.
