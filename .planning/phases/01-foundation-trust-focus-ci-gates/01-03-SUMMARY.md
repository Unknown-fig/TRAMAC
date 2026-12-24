---
phase: 01-foundation-trust-focus-ci-gates
plan: 03
status: complete
requirements:
  - QUAL-04
---

# Plan 01-03 Summary: Boot Seam, Static WebGL Fallback & Context-Loss Recovery

## Completed
- Added pure `src/boot-guard.js` (no Three.js import, no top-level DOM access, never throws):
  - `probeWebGL2({ createCanvas, windowObject, document })` tries `webgl2` then `webgl`, returns `{ ok, contextType, reason }`, and releases any probe context via `WEBGL_lose_context`; missing/throwing document, canvas or `getContext` all resolve to a failure result.
  - `webglUnavailableMessage(reason)` builds plain-language guidance; `wireReloadButton(button, reload)` installs one listener per button, fires reload at most once, and uses the latest callback; `showFallback({ document, error, reload, windowObject })` reveals `#webgl-fallback` (hidden attribute + attribute removal), keeps `#webgl-recovery` hidden, writes safe `textContent` into `#webgl-fallback-detail`, wires `#webgl-fallback-reload`, and returns `{ shown, reloadWired, message }`.
  - Recovery state helpers: `createRecoveryState()` (`{ lost: false, awaitingRender: false, overlayVisible: false }`), `markContextLost`, `markContextRestored` (keeps overlay visible until a render succeeds), `markRenderedOk` (clears awaitingRender and hides overlay only if not lost), `markRenderFailed` (keeps awaitingRender/overlay), `shouldAdvanceSimulation` (`!lost && !awaitingRender`).
- Added `src/boot.js` as the module entry: wires `#webgl-recovery-reload` immediately so the recovery reload works even if the game module never loads, probes WebGL2, calls `showFallback` without importing `main.js` when unavailable, otherwise `await import("./main.js")`; catches synchronous/asynchronous startup failures, reports them with `console.warn` only (never `console.error`/rethrow), and routes to the fallback.
- Updated `index.html`: inline critical `<style>` in the head for both panels; static hidden `#webgl-fallback` (`role="alert"`, `#webgl-fallback-title`, `#webgl-fallback-detail`, `#webgl-fallback-reload` with exhaustive troubleshooting tips) and static hidden `#webgl-recovery` (`role="status"`, `aria-live="polite"`, `#webgl-recovery-reload`); module script swapped from `/src/main.js` to `/src/boot.js`. No existing ids/markup removed.
- Appended non-critical `.webgl-*` styling to `src/style.css` aligned with existing overlay visuals (hidden attribute remains the visibility switch).
- Wired `src/main.js`: `webglRecoveryEl` + `webglRecovery` state, `syncWebglRecoveryOverlay()` (`hidden` plus `dataset.state` `lost`/`restoring`/`ok`), `frame()` holds clocks/simulation/render while lost (pins `last`/`lastRafMs`, resets `renderDt`) and, when waiting for a post-restore render, attempts one guarded render per frame and only advances once `markRenderedOk` succeeds. `onWebglContextLost` calls `preventDefault()`, marks lost and resets accumulator/renderDt/clocks; `onWebglContextRestored` marks restored/awaitingRender without resetting race state; listeners attach before the first `requestAnimationFrame`. `capturePhoto()` refuses with `CAPTURE FAILED` while recovering and wraps `renderer.render` in try/catch. Added additive DEV-only `window.__tarmac.webglState` getter (`lost`, `awaitingRender`, `overlayVisible`, `contextLost`, `shouldAdvance`).
- Added `tests/boot-guard.test.mjs` (13 tests covering probe variants/throws, release, message, reload wiring, fallback reveal, recovery transitions and simulation gating).

## Verification
- `node --test tests/boot-guard.test.mjs` -> 13 pass, 0 fail.
- `npm run test:features` -> exit 0, all results true, zero `failures`/`errors` after 01-03.
- Browser probe on ephemeral Vite:
  - Healthy boot: `webglState` healthy, both panels hidden, one canvas, zero page/console errors.
  - Forced `HTMLCanvasElement.prototype.getContext` null for WebGL types: `#webgl-fallback` visible (`display:flex`, `role=alert`), `#webgl-recovery` hidden, no `window.__tarmac`, zero canvases, zero errors.
  - `WEBGL_lose_context.loseContext()`: event `defaultPrevented:true`, `lost:true`, `#webgl-recovery` visible (`role=status`, `aria-live=polite`), race clock frozen across ~350 ms; `restoreContext()` resumed the same race/lap/car/layout and clock continued from the held value with no catch-up jump, zero errors.
- `npm run build -- --base=/TRAMAC/` -> boot entry emitted as its own small `index-*.js` chunk dynamically importing the main game chunk (only the existing chunk-size warning).
- `npm run check:prod -- --dist dist` -> exit 0, `ok: true`, all 12 cars and 24 layouts verified, `failures`/`consoleErrors`/`pageErrors`/`errors` empty.

## Deviations
- Under headless SwiftShader, rendering after `restoreContext()` is very slow (~1-3 rAF frames/sec), so the race clock advances slowly from the held value (existing 0.1 s dt clamp). Recovery correctness is asserted on resumed-from-held-value/no-jump/same-state and the unit tests cover restored -> awaitingRender -> renderedOk transitions; later browser checks should wait generously.
- Note for CI/live triage: the Vite dev-server terminal occasionally prints `THREE.GLTFLoader: Couldn't load texture blob:` lines from pre-existing loader code, while the in-page error collector summary stayed clean (`errors: []`).
