import { isGuardedTarget } from "./focus-guard.js";
import { persistence } from "./persistence.js";

const DRIVE_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "Space",
]);

const SETTINGS_KEY = "tarmac.controls";
const REST_KEY = "tarmac.controls.rest";
const AXIS_COUNT = 8;
const BUTTON_COUNT = 32;

const DEFAULT_SETTINGS = {
  padId: "",
  steerAxis: "auto",
  throttleAxis: "auto",
  brakeAxis: "auto",
  steerInvert: false,
  throttleInvert: false,
  brakeInvert: false,
  deadzone: 0.06,
  handbrakeButton: "auto",
  cameraButton: "auto",
  startButton: "auto",
  pauseButton: "auto",
};

// Wheel names are not standardised. Match the common sim-racing families and
// fall back to the browser's mapping flag for everything else.
const WHEEL_RE =
  /(wheel|racing|g25|g27|g29|g920|g923|t300|t500|tx racing|ts-pc|fanatec|simucube|moza|thrustmaster|clubport|clubsport|direct drive|drivehub|accuforce)/i;

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

function readJson(key, fallback) {
  return persistence.readJson(key, fallback);
}

function storeJson(key, value) {
  persistence.writeJson(key, value);
}

function sanitizeAxis(value, allowTrigger = false) {
  if (value === "auto") return "auto";
  if (allowTrigger && value === "trigger") return "trigger";
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 && index < AXIS_COUNT
    ? String(index)
    : "auto";
}

function sanitizeButton(value) {
  if (value === "auto") return "auto";
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 && index < BUTTON_COUNT
    ? String(index)
    : "auto";
}

function sanitizeSettings(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const deadzone = Number(source.deadzone);
  return {
    padId: typeof source.padId === "string" ? source.padId : "",
    steerAxis: sanitizeAxis(source.steerAxis),
    throttleAxis: sanitizeAxis(source.throttleAxis, true),
    brakeAxis: sanitizeAxis(source.brakeAxis, true),
    steerInvert: Boolean(source.steerInvert),
    throttleInvert: Boolean(source.throttleInvert),
    brakeInvert: Boolean(source.brakeInvert),
    deadzone: Number.isFinite(deadzone)
      ? clamp(deadzone, 0, 0.3)
      : DEFAULT_SETTINGS.deadzone,
    handbrakeButton: sanitizeButton(source.handbrakeButton),
    cameraButton: sanitizeButton(source.cameraButton),
    startButton: sanitizeButton(source.startButton),
    pauseButton: sanitizeButton(source.pauseButton),
  };
}

let settings = sanitizeSettings(readJson(SETTINGS_KEY, DEFAULT_SETTINGS));
let restAxes = readJson(REST_KEY, {});
if (!restAxes || typeof restAxes !== "object") restAxes = {};

let remoteState = null;
let remoteAt = 0;
let previousButtons = new Map();

function saveSettings() {
  storeJson(SETTINGS_KEY, settings);
}

function saveRest() {
  storeJson(REST_KEY, restAxes);
}

function looksLikeWheel(pad) {
  if (!pad) return false;
  if (WHEEL_RE.test(pad.id || "")) return true;
  return (
    pad.mapping !== "standard" &&
    (pad.axes?.length ?? 0) >= 3 &&
    (pad.buttons?.length ?? 0) >= 6
  );
}

function readPads() {
  const pads = navigator.getGamepads?.() ?? [];
  const result = [];
  for (const pad of pads) {
    if (pad && pad.connected !== false) result.push(pad);
  }
  return result;
}

function pickPad(pads) {
  if (!pads.length) return null;
  if (settings.padId) {
    const chosen = pads.find((pad) => pad.id === settings.padId);
    if (chosen) return chosen;
  }
  return pads.find(looksLikeWheel) ?? pads[0];
}

function resolveMapping(pad) {
  const wheel = looksLikeWheel(pad);
  const axes = pad?.axes?.length ?? 0;
  return {
    wheel,
    steerAxis: settings.steerAxis === "auto" ? 0 : Number(settings.steerAxis),
    throttle:
      settings.throttleAxis === "auto"
        ? wheel && axes > 2
          ? 1
          : "trigger"
        : settings.throttleAxis === "trigger"
          ? "trigger"
          : Number(settings.throttleAxis),
    brake:
      settings.brakeAxis === "auto"
        ? wheel && axes > 2
          ? 2
          : "trigger"
        : settings.brakeAxis === "trigger"
          ? "trigger"
          : Number(settings.brakeAxis),
  };
}

function buttonIndex(value, fallback) {
  if (value === "auto") return fallback;
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 ? index : fallback;
}

function applyDeadzone(value, deadzone) {
  const magnitude = Math.abs(value);
  if (magnitude <= deadzone) return 0;
  return Math.sign(value) * ((magnitude - deadzone) / (1 - deadzone));
}

function restFor(pad, axis) {
  const key = `${pad.id}#${axis}`;
  if (!(key in restAxes)) {
    restAxes[key] = pad.axes?.[axis] ?? 0;
    saveRest();
  }
  return Number(restAxes[key]) || 0;
}

// Pedals usually rest at one end of their axis (-1 or +1), but some wheels
// report them centred. Normalise from the measured rest point so a released
// pedal is always zero and a fully pressed pedal is always one.
function readPedalAxis(pad, axis, invert) {
  const raw = pad.axes?.[axis];
  if (raw === undefined || !Number.isFinite(raw)) return 0;
  const base = restFor(pad, axis);
  let value;
  if (base > 0.35) value = (base - raw) / (base + 1);
  else if (base < -0.35) value = (raw - base) / (1 - base);
  else value = raw - base;
  if (invert) value = -value;
  return applyDeadzone(clamp(value, 0, 1), 0.015);
}

function readTrigger(pad, index) {
  const button = pad.buttons?.[index];
  if (!button) return 0;
  const value = button.value ?? (button.pressed ? 1 : 0);
  return clamp(Number(value) || 0, 0, 1);
}

function readButton(pad, index) {
  return Boolean(pad.buttons?.[index]?.pressed);
}

function edge(padId, key, pressed) {
  const previous = previousButtons.get(padId) ?? {};
  const wasPressed = Boolean(previous[key]);
  previous[key] = pressed;
  previousButtons.set(padId, previous);
  return pressed && !wasPressed;
}

function emptyPad() {
  return {
    connected: false,
    id: "",
    wheel: false,
    steer: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    start: false,
    pause: false,
    camera: false,
  };
}

function readPad(pad, withActions, handlers) {
  if (!pad) return emptyPad();
  const map = resolveMapping(pad);
  let steer = applyDeadzone(
    clamp(Number(pad.axes?.[map.steerAxis]) || 0, -1, 1),
    settings.deadzone
  );
  if (settings.steerInvert) steer = -steer;

  // A D-pad is a useful fallback for controllers with no usable stick axis.
  if (Math.abs(steer) < 0.01) {
    const left = readButton(pad, 14);
    const right = readButton(pad, 15);
    if (left || right) steer = (right ? 1 : 0) - (left ? 1 : 0);
  }

  const throttle =
    map.throttle === "trigger"
      ? readTrigger(pad, 7)
      : readPedalAxis(pad, map.throttle, settings.throttleInvert);
  const brake =
    map.brake === "trigger"
      ? readTrigger(pad, 6)
      : readPedalAxis(pad, map.brake, settings.brakeInvert);

  const handbrake = readButton(
    pad,
    buttonIndex(settings.handbrakeButton, 0)
  );
  const start = readButton(pad, buttonIndex(settings.startButton, 9));
  const pause = readButton(pad, buttonIndex(settings.pauseButton, 8));
  const camera = readButton(pad, buttonIndex(settings.cameraButton, 3));

  if (withActions) {
    if (edge(pad.id, "start", start)) handlers.onStart?.();
    if (edge(pad.id, "pause", pause)) handlers.onPause?.();
    if (edge(pad.id, "camera", camera)) handlers.onCamera?.();
  }

  return {
    connected: true,
    id: pad.id,
    wheel: map.wheel,
    steer,
    throttle,
    brake,
    handbrake,
    start,
    pause,
    camera,
  };
}

function keyboardState(keys) {
  const steer =
    (keys.has("KeyA") || keys.has("ArrowLeft") ? -1 : 0) +
    (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0);
  return {
    steer,
    throttle: keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0,
    brake: keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0,
    handbrake: keys.has("Space"),
  };
}

function freshRemote() {
  if (!remoteState || performance.now() - remoteAt > 700) {
    return { steer: 0, throttle: 0, brake: 0, handbrake: false, active: false };
  }
  return { ...remoteState, active: true };
}

// Analog sources (gamepad stick, wheel, phone gyro/touch) are already
// proportioned by the player, so the merged state flags them for direct
// steering; binary keyboard input keeps the physics ramp.
function mergeStates(keyboard, pad, remote) {
  let steer = keyboard.steer;
  let steerAnalog = false;
  const analogSteer =
    Math.abs(pad.steer) >= Math.abs(remote.steer) ? pad.steer : remote.steer;
  if (Math.abs(analogSteer) > Math.abs(steer)) {
    steer = analogSteer;
    steerAnalog = true;
  } else if ((pad.connected || remote.active) && steer === 0) {
    // A centred stick or recentred phone still steers straight to zero.
    steerAnalog = true;
  }
  return {
    throttle: Math.max(keyboard.throttle, pad.throttle, remote.throttle),
    brake: Math.max(keyboard.brake, pad.brake, remote.brake),
    steer,
    steerAnalog,
    handbrake: keyboard.handbrake || pad.handbrake || remote.handbrake,
    keyboard: {
      throttle: keyboard.throttle,
      brake: keyboard.brake,
      steer: keyboard.steer,
    },
  };
}

export function createInput(handlers = {}, options = {}) {
  const keys = new Set();
  const hotkeyAllowed = options.keyboardHotkeyAllowed;

  function guardedFocus() {
    return isGuardedTarget(document.activeElement);
  }

  function onKeyDown(event) {
    if (isGuardedTarget(event.target) || guardedFocus()) return;
    if (DRIVE_KEYS.has(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.repeat) return;
    if (typeof hotkeyAllowed === "function" && !hotkeyAllowed(event.code, event)) return;

    switch (event.code) {
      case "Enter":
        handlers.onStart?.();
        break;
      case "Escape":
        handlers.onPause?.();
        break;
      case "KeyR":
        handlers.onReset?.();
        break;
      case "KeyC":
        handlers.onCamera?.();
        break;
      case "KeyM":
        handlers.onMute?.();
        break;
      case "KeyV":
        handlers.onReplay?.();
        break;
      case "KeyP":
        handlers.onPhoto?.();
        break;
      case "KeyQ":
        handlers.onQuit?.();
        break;
      default:
        break;
    }
  }

  function onKeyUp(event) {
    if (isGuardedTarget(event.target) || guardedFocus()) return;
    if (DRIVE_KEYS.has(event.code)) event.preventDefault();
    keys.delete(event.code);
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("focusin", (event) => {
    if (isGuardedTarget(event.target) || guardedFocus()) keys.clear();
  });
  window.addEventListener("blur", () => keys.clear());

  window.addEventListener("gamepadconnected", (event) => {
    previousButtons.delete(event.gamepad.id);
    handlers.onDevicesChanged?.();
  });
  window.addEventListener("gamepaddisconnected", (event) => {
    previousButtons.delete(event.gamepad.id);
    handlers.onDevicesChanged?.();
  });

  function sample() {
    const pads = readPads();
    const active = pickPad(pads);
    const pad = readPad(active, false, handlers);
    const keyboard = keyboardState(keys);
    const remote = freshRemote();
    return {
      pads,
      active,
      pad,
      keyboard,
      remote,
      merged: mergeStates(keyboard, pad, remote),
    };
  }

  function poll() {
    const pads = readPads();
    const active = pickPad(pads);
    const pad = readPad(active, true, handlers);
    const keyboard = keyboardState(keys);
    const remote = freshRemote();
    return mergeStates(keyboard, pad, remote);
  }

  function diagnostics() {
    const current = sample();
    return {
      pads: current.pads.map((pad) => ({
        index: pad.index,
        id: pad.id,
        wheel: looksLikeWheel(pad),
        axes: pad.axes?.length ?? 0,
        buttons: pad.buttons?.length ?? 0,
        mapping: pad.mapping || "",
      })),
      active: current.active
        ? {
            index: current.active.index,
            id: current.active.id,
            wheel: looksLikeWheel(current.active),
          }
        : null,
      settings: { ...settings },
      keyboard: current.keyboard,
      pad: current.pad,
      remote: current.remote,
      merged: current.merged,
    };
  }

  function updateSettings(patch = {}) {
    const next = { ...settings };
    for (const [key, value] of Object.entries(patch)) {
      if (key in DEFAULT_SETTINGS) next[key] = value;
    }
    settings = sanitizeSettings(next);
    saveSettings();
    return { ...settings };
  }

  function resetSettings() {
    settings = { ...DEFAULT_SETTINGS };
    restAxes = {};
    previousButtons.clear();
    saveSettings();
    saveRest();
    return { ...settings };
  }

  function recalibrate() {
    const pad = pickPad(readPads());
    if (!pad) return false;
    for (let axis = 0; axis < AXIS_COUNT; axis += 1) {
      if (axis < (pad.axes?.length ?? 0)) {
        restAxes[`${pad.id}#${axis}`] = pad.axes[axis];
      }
    }
    saveRest();
    return true;
  }

  function setRemoteState(state = {}) {
    remoteState = {
      steer: clamp(Number(state.steer) || 0, -1, 1),
      throttle: clamp(Number(state.throttle) || 0, 0, 1),
      brake: clamp(Number(state.brake) || 0, 0, 1),
      handbrake: Boolean(state.handbrake),
    };
    remoteAt = performance.now();
  }

  function clearRemoteState() {
    remoteState = null;
    remoteAt = 0;
  }

  return {
    poll,
    diagnostics,
    getSettings: () => ({ ...settings }),
    updateSettings,
    resetSettings,
    recalibrate,
    setRemoteState,
    clearRemoteState,
  };
}
