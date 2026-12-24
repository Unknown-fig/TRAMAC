# Phase 1: Foundation — Trust, Focus & CI Gates - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-24
**Phase:** 1-Foundation — Trust, Focus & CI Gates
**Areas discussed:** Input focus guard, Relay trust model, Storage failure UX, WebGL fallback, CI browser gates, Caches & benchmark

> **Mode:** `--auto` (YOLO). All gray areas were auto-selected; recommended option chosen for each. No user questions were asked.

---

## Input focus guard

| Option | Description | Selected |
|--------|-------------|----------|
| Shared context-aware guard | Classify editable/control targets first, gate race hotkeys on active driving context, clear held keys on focus entry, central Escape handling | ✓ |
| Input-only check | Only ignore `input`/`textarea` keydown; leave modal hotkeys and stuck-key issues | |
| Remap keys now | Add keyboard remapping in this phase | |

**User's choice:** Auto-selected: shared context-aware guard.
**Notes:** Remapping explicitly deferred to Phase 8 (CTRL-01). Modal controls (selects, ranges, checkboxes, buttons) must keep native keyboard behavior.

---

## Relay trust model

| Option | Description | Selected |
|--------|-------------|----------|
| Hardened local pairing | Shared protocol module, four-char rooms, crash-safe URLs, safe containment, per-run token + Origin allowlist for both roles, trimmed `/api/info`, rate limits/caps, HTTPS QR pairing preserved | ✓ |
| Room code only | Keep unauthenticated relay, just fix parsing crashes | |
| Move pairing to backend/accounts | Central server with login | |

**User's choice:** Auto-selected: hardened local pairing.
**Notes:** Existing gyro contract and QR/HTTPS pairing must keep passing; token is embedded in QR. Tests updated only for intentional protocol changes and must send allowed Origin + token.

---

## Storage failure UX

| Option | Description | Selected |
|--------|-------------|----------|
| Central adapter + non-blocking banner | All `tarmac.*` access via `persistence.js`, writes never throw, deduped accessible warning banner, game keeps running, keys unchanged | ✓ |
| Blocking modal on failure | Pop a modal and pause play when saving fails | |
| Silent best-effort only | Keep current silent catch behavior | |

**User's choice:** Auto-selected: central adapter + non-blocking banner.
**Notes:** No key/format migration in this phase; read failures fall back to defaults; banner dismissible and non-focus-trapping.

---

## WebGL fallback

| Option | Description | Selected |
|--------|-------------|----------|
| Boot guard + context overlay | Probe/catch startup, readable accessible WebGL-unavailable fallback with reload tips, pause/hold on context lost, restore from same state when context returns | ✓ |
| Alert only | `alert()` on startup failure; no context-loss handling | |
| Auto-reload loop | Force page reload when context drops | |

**User's choice:** Auto-selected: boot guard + context overlay.
**Notes:** Never reset an in-progress race; fallback explains remediation and offers Reload; context-loss state should not leave a blank canvas.

---

## CI browser gates

| Option | Description | Selected |
|--------|-------------|----------|
| Self-hosted isolated suites + CI Chromium | Shared harness starts Vite + relay on ephemeral ports, injects relay port for tests, Playwright Chromium installed in CI, zero console/page errors, all suites in CI | ✓ |
| Rely on runner browser + local dev server | Keep Edge discovery and 5173/4174 assumptions | |
| Smoke + build only | Leave browser suites manual | |

**User's choice:** Auto-selected: self-hosted isolated suites + CI Chromium.
**Notes:** Keep existing `npm run` names, no new runtime deps (`playwright-core` already present), tests must coexist with a running local dev server at 5173/4174/4175, `check:prod -- --dist dist` keeps `/TRAMAC/` base verification.

---

## Caches & benchmark

| Option | Description | Selected |
|--------|-------------|----------|
| Bounded LRU + local-window lookup + baseline bench | Refcounted GLB LRU with pinning, drop eager 11-rival preload, 2-layout track LRU with dispose, per-caller nearest window with full-scan fallback, Node benchmark + committed baseline before physics work | ✓ |
| Shrink caches only | Lower cache sizes without eviction ownership or benchmark | |
| Defer benchmark to Phase 3 | Start physics-rate work before recording baseline | |

**User's choice:** Auto-selected: bounded LRU + local-window lookup + baseline bench.
**Notes:** Cache eviction must never dispose mounted/shared scenes; nearest results must match full scan; benchmark ceilings in CI must be generous/non-brittle.

---

## the agent's Discretion

Exact numeric thresholds (local-window size, cache capacity, rate-limit buckets, pad/room caps, recovery timeout), failure copy, internal file names within the stated seams, and test fixture details.

## Deferred Ideas

- Keyboard remapping (CTRL-01, Phase 8)
- HUD editor layouts/focus (HUD-01, Phase 7)
- Versioned storage migrations/IndexedDB (Phase 6+)
- Physics-rate kernel, tyres, validation/physicsVersion (Phase 3)
- PWA/service worker and graphics presets (PLAT-01/PLAT-03, Phase 8)
- CSP tightening / extracting remaining controller inline assets
- Cache instrumentation UI, adaptive render quality, low-FPS hints
