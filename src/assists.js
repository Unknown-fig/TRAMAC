// Pure assist and realism preset model shared by the physics step, the garage
// UI and Node tests. No DOM, Three.js or storage access lives here.

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

export const ASSIST_KEYS = Object.freeze(["tc", "abs", "steering", "pedals"]);
export const ASSIST_LABELS = Object.freeze({
  tc: "TRACTION CONTROL",
  abs: "ABS",
  steering: "STEERING ASSIST",
  pedals: "PEDAL MODULATION",
});
export const REALISM_ORDER = Object.freeze(["casual", "standard", "full"]);
export const DEFAULT_REALISM = "standard";

function freezePreset(id, label, assists, wearScale, weatherSeverity, thermalScale) {
  return Object.freeze({
    id,
    label,
    assists: Object.freeze({
      tc: assists.tc,
      abs: assists.abs,
      steering: assists.steering,
      pedals: assists.pedals,
    }),
    wearScale,
    weatherSeverity,
    thermalScale,
  });
}

export const REALISM_PRESETS = Object.freeze({
  casual: freezePreset(
    "casual",
    "CASUAL",
    { tc: 0.82, abs: 0.82, steering: 0.65, pedals: 0.7 },
    0.65,
    0.7,
    0.65
  ),
  standard: freezePreset(
    "standard",
    "STANDARD",
    { tc: 0, abs: 0, steering: 0, pedals: 0 },
    1,
    1,
    1
  ),
  full: freezePreset(
    "full",
    "FULL",
    { tc: 0, abs: 0, steering: 0, pedals: 0 },
    1.25,
    1.2,
    1.25
  ),
});

const ZERO_ASSISTS = REALISM_PRESETS.standard.assists;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseFinite(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    if (value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function sanitizeAssistValue(value, fallback = 0) {
  const parsed = parseFinite(value);
  if (parsed !== null) return clamp(parsed, 0, 1);
  const fallbackValue = parseFinite(fallback);
  return fallbackValue === null ? 0 : clamp(fallbackValue, 0, 1);
}

export function decodeRealismPreset(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(REALISM_PRESETS, value)
    ? value
    : DEFAULT_REALISM;
}

export function encodeRealismPreset(id) {
  return decodeRealismPreset(id);
}

export function presetFor(id) {
  return REALISM_PRESETS[decodeRealismPreset(id)];
}

export function assistsForPreset(id) {
  const assists = presetFor(id).assists;
  return {
    tc: assists.tc,
    abs: assists.abs,
    steering: assists.steering,
    pedals: assists.pedals,
  };
}

export function sanitizeAssists(source, fallback = null) {
  const fallbackSource = isPlainObject(fallback) ? fallback : ZERO_ASSISTS;
  const input = isPlainObject(source) ? source : {};
  const result = {};
  for (const key of ASSIST_KEYS) {
    const fallbackValue = sanitizeAssistValue(fallbackSource[key], 0);
    result[key] = sanitizeAssistValue(input[key], fallbackValue);
  }
  return result;
}

export function decodeAssists(raw, fallback = null) {
  let parsed = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return sanitizeAssists({}, fallback);
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return sanitizeAssists({}, fallback);
    }
  }
  if (!isPlainObject(parsed)) return sanitizeAssists({}, fallback);
  return sanitizeAssists(parsed, fallback);
}

export function encodeAssists(assists, fallback = null) {
  return JSON.stringify(sanitizeAssists(assists, fallback));
}

export function assistsLockedForMode(mode) {
  return mode === "challenge" || mode === "career";
}
