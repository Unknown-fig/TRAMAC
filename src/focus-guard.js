// Pure focus/context predicates shared by the keyboard sink and main.js.
// No DOM access at import time so Node unit tests can exercise every branch.

export const RACE_HOTKEYS = Object.freeze([
  "Enter",
  "KeyR",
  "KeyC",
  "KeyM",
  "KeyV",
  "KeyP",
  "KeyQ",
]);

const RACE_HOTKEY_SET = new Set(RACE_HOTKEYS);
const CONTENT_EDITABLE_VALUES = new Set(["", "true", "plaintext-only"]);

function isNodeLike(target) {
  return (
    target !== null &&
    target !== undefined &&
    (typeof target === "object" || typeof target === "function")
  );
}

function anchorHasHref(target) {
  if (typeof target.hasAttribute === "function") return Boolean(target.hasAttribute("href"));
  if (typeof target.getAttribute === "function") {
    const value = target.getAttribute("href");
    return value !== null && value !== undefined;
  }
  return typeof target.href === "string" && target.href.length > 0;
}

function readRole(target) {
  if (typeof target.getAttribute === "function") {
    const role = target.getAttribute("role");
    if (typeof role === "string" && role) return role;
  }
  return typeof target.role === "string" ? target.role : "";
}

function readContentEditable(target) {
  if (target.isContentEditable === true) return true;
  let value = target.contentEditable;
  if ((value === undefined || value === null) && typeof target.getAttribute === "function") {
    value = target.getAttribute("contenteditable");
  }
  return typeof value === "string" && CONTENT_EDITABLE_VALUES.has(value.toLowerCase());
}

/**
 * True when keyboard input aimed at `target` belongs to the focused control
 * (typing, range/select/checkbox interaction, button activation) rather than
 * to driving or global hotkeys. Unknown/throwing shapes fail closed.
 */
export function isGuardedTarget(target) {
  if (!isNodeLike(target)) return false;
  try {
    const tag = typeof target.tagName === "string" ? target.tagName.toUpperCase() : "";
    if (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      tag === "BUTTON"
    ) {
      return true;
    }
    if (tag === "A" && anchorHasHref(target)) return true;
    if (String(readRole(target)).toLowerCase() === "button") return true;
    if (readContentEditable(target)) return true;
    return false;
  } catch {
    // A throwing property getter means we cannot prove the focus is safe.
    return true;
  }
}

/** Convenience classifier for fields that accept typed/editable input. */
export function isEditableTarget(target) {
  if (!isNodeLike(target)) return false;
  try {
    const tag = typeof target.tagName === "string" ? target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return readContentEditable(target);
  } catch {
    return true;
  }
}

/**
 * Race hotkeys (Enter, R, C, M, V, P, Q) are only valid in an active driving
 * context. Escape is always routed by the app-level escape handler instead of
 * being blocked here. Unknown non-race codes are rejected.
 */
export function hotkeyAllowed({
  code,
  running = false,
  paused = false,
  modalOpen = false,
  guardedFocus = false,
} = {}) {
  if (code === "Escape") return true;
  if (code !== undefined && code !== null && !RACE_HOTKEY_SET.has(code)) return false;
  return Boolean(running) && !paused && !modalOpen && !guardedFocus;
}

/**
 * Pure decision table for the single app-level Escape router. Returns the
 * action to perform, or "none" when Escape should be ignored.
 */
export function resolveEscapeAction({
  controlsOpen = false,
  creditsOpen = false,
  shareOpen = false,
  challengeOpen = false,
  careerOpen = false,
  replayActive = false,
  photoActive = false,
  resultsOpen = false,
  running = false,
  raceFinished = false,
} = {}) {
  if (controlsOpen) return "close-controls";
  if (creditsOpen) return "close-credits";
  if (shareOpen) return "close-share";
  if (challengeOpen) return "close-challenge";
  if (careerOpen) return "close-career";
  if (replayActive) return "exit-replay";
  if (photoActive) return "exit-photo";
  if (resultsOpen) return "results-garage";
  if (running && !raceFinished) return "toggle-pause";
  return "none";
}
