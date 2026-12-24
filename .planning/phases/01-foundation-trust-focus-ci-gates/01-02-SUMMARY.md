---
phase: 01-foundation-trust-focus-ci-gates
plan: 02
status: complete
requirements:
  - QUAL-01
  - QUAL-03
---

# Plan 01-02 Summary: Focus Guard, Hotkey/Escape Routing & Persistent Storage Adapter

## Completed
- Added pure `src/focus-guard.js` (no DOM/global access at import time): `RACE_HOTKEYS` (`Enter`, `KeyR`, `KeyC`, `KeyM`, `KeyV`, `KeyP`, `KeyQ`), `isGuardedTarget` (all `input` types, `textarea`, `select`, `button`, `a[href]`, `[role=button]`, contenteditable/`isContentEditable`, null/duck-typed/throwing targets fail closed), `isEditableTarget`, `hotkeyAllowed` (race hotkeys only while running, not paused, no modal, no guarded focus; Escape always allowed), and `resolveEscapeAction` (priority: controls, credits, share, challenge, career, replay, photo, results, toggle-pause, none).
- Wired `src/input.js`: `createInput(handlers = {}, options = {})` with optional `options.keyboardHotkeyAllowed(code, event)` hook. `onKeyDown`/`onKeyUp` return at the very top when `event.target` or `document.activeElement` is guarded (before `preventDefault`, `keys.add/delete`, or hotkey dispatch). Added `focusin` listener that clears held keys, alongside the existing blur clear. Pad polling, remote merging, gyro state and existing callbacks are unchanged.
- Added `src/persistence.js`: `createPersistence({ storage, onFailure } = {})` plus singleton `persistence`/`getPersistence()`. Lazy `window.localStorage` resolution inside try/catch, `getItem` (`{ok, value}`), `setItem`/`removeItem` (`{ok}` or `{ok:false, error}`), safe `readJson`/`writeJson`, health tracking (`available`, `lastError`, `failedReads`, `failedWrites`, `failedRemoves`, `failures`, `notified`, `dismissed`, `pendingNotification`), deduplicated write/remove failure notification queued until a subscriber arrives, dismissal for the session, and exception-isolated listeners.
- Migrated every `src/*` localStorage use to persistence with unchanged `tarmac.*` keys and payload formats: `src/main.js` (`readStored`, `store`, `readNumber`, `readRaw`, audio mute, best lap, medals, ghost read/write, challenge best), `src/customization.js` (`loadCustom`/`saveCustom`/`clearCustom`), `src/input.js` (`readJson`/`storeJson`), `src/remote.js` (`tarmac.phone.room`, `tarmac.phone.url`). `finishGhostLap` only updates the in-memory ghost when the storage write reports success.
- Added `#storage-warning` banner markup in `index.html` (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`, hidden by default, plain-language text and `#storage-warning-dismiss`). Styled in `src/style.css` as a fixed, non-blocking banner (`pointer-events: none`, only the dismiss button interactive) with no backdrop or focus trap.
- Wired the banner in `src/main.js` before the first storage reads: subscribed to persistence failures, shows the banner on first failure (including queued early failures), dismiss button calls `persistence.dismiss()` and hides it for the session.
- Gated race hotkeys in `src/main.js` via `keyboardHotkeyAllowed`: requires `running`, not `raceFinished`, `!modalOpen()`, and no guarded `document.activeElement`/event target. `Enter` starts/resumes (resumes from pause, no-op while driving, nothing in garage/modals), `KeyQ` keeps pause-menu quit semantics (only while paused, never mid-lap), `KeyR/C/M/V/P` only in active driving, `Escape` always routed by the app-level handler. Pad and phone handlers keep their own modal-aware semantics.
- Replaced the old global Escape listener with one capture-phase `window` Escape router using `resolveEscapeAction`: closes controls, credits, share, challenge, career, exits replay/photo, sends results to garage, or toggles pause while driving; calls `preventDefault()` and `stopImmediatePropagation()` when handled so modal inputs still close and the keyboard sink does not double-toggle pause.
- Extended the DEV-only `window.__tarmac` hook with additive getters `persistenceHealth` and `persistenceFailures`; existing members untouched.
- Added `tests/focus-guard.test.mjs` and `tests/persistence.test.mjs`.

## Verification
- `node --test tests/focus-guard.test.mjs tests/persistence.test.mjs` -> 19 pass, 0 fail.
- `npm run test:features` -> exit 0, all results true, zero `failures`/`errors`.
- Browser probe on ephemeral Vite: guarded select input blocked W/Enter/R/P and allowed native ArrowDown; Escape closed the controls modal from inside the select; `focusin` on an editable target cleared held throttle mid-drive; Escape paused/resumed; Enter resumed from pause; Q quit only while paused; forced `QuotaExceededError` showed the banner with role/status/live attributes, dismiss hid it, and a second failing write kept it hidden while `persistenceHealth.failures` incremented; zero page/console errors.

## Deviations
- `hideOverlay()` now blurs the active element when entering/resuming driving. Without this, clicking a garage/pause button leaves focus on the fading overlay button for the 260ms transition, so an immediate `W` keydown was dropped as guarded focus (caught by `features-check` ghost lap). Releasing focus restores immediate drive input while preserving the guarded-focus rule.
- `KeyQ` is allowed only while paused (existing pause-menu "QUIT TO GARAGE [Q]" semantics; `onQuit` already required `paused`) and blocked mid-lap, matching the recorded decision note for D-03.
