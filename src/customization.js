import { CARS, LIVERIES, DEFAULT_LIVERY, DEFAULT_CAR } from "./car-model.js";

// Handling multipliers. These sit on top of the shared arcade model so each
// class feels different before the player touches the tune sliders.
const CLASS_STATS = {
  "Formula Open-Wheel": { power: 1.12, grip: 1.18, brakes: 1.15, steering: 1.12 },
  "Endurance Prototype": { power: 1.15, grip: 1.1, brakes: 1.1, steering: 1.04 },
  GT3: { power: 1.0, grip: 1.05, brakes: 1.05, steering: 1.0 },
  "Track Car": { power: 1.0, grip: 1.1, brakes: 1.08, steering: 1.05 },
  "Sports Car": { power: 0.94, grip: 0.92, brakes: 0.92, steering: 0.95 },
  "Mid-Engine Supercar": { power: 1.14, grip: 1.06, brakes: 1.03, steering: 0.96 },
  "Electric Grand Tourer": { power: 1.08, grip: 0.98, brakes: 1.0, steering: 0.94 },
  "Muscle Car": { power: 1.05, grip: 0.84, brakes: 0.9, steering: 0.82 },
  "Kei Van": { power: 0.62, grip: 0.62, brakes: 0.7, steering: 0.82 },
};

const DEFAULT_STATS = { power: 1, grip: 1, brakes: 1, steering: 1 };

export const FINISH_OPTIONS = [
  { id: "gloss", label: "GLOSS" },
  { id: "satin", label: "SATIN" },
  { id: "matte", label: "MATTE" },
  { id: "chrome", label: "CHROME" },
];

export const TUNE_RANGES = {
  power: { min: 80, max: 130, step: 1 },
  grip: { min: 80, max: 130, step: 1 },
  brakes: { min: 80, max: 130, step: 1 },
  steering: { min: 80, max: 125, step: 1 },
};

const PAINT_PALETTE = [
  0xd0122b, 0xff4d1f, 0xf0b400, 0x2ecc71, 0x1d5fbf, 0x7a3cff, 0xff2a8a, 0x00c2c7,
  0xf2f1ec, 0x22262d, 0xb9bfc6, 0x6b1d2a,
];
const RIM_PALETTE = [0xc9ced6, 0x17191d, 0xd9a441, 0xb87333, 0xf2f1ec, 0x6b7280];
const CALIPER_PALETTE = [0xd0122b, 0xf0b400, 0x1d5fbf, 0x2ecc71, 0xff2a8a, 0xf2f1ec];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clampInt = (v, lo, hi) => Math.round(clamp(v, lo, hi));

function pickColor(value, fallback) {
  return Number.isFinite(value) && value >= 0 && value <= 0xffffff
    ? Math.round(value)
    : fallback;
}

function pickNumber(value, fallback, lo, hi) {
  const number = Number(value);
  return Number.isFinite(number) ? clamp(number, lo, hi) : fallback;
}

export function hexToCss(value) {
  return `#${(value >>> 0).toString(16).padStart(6, "0").slice(-6)}`;
}

export function cssToHex(value) {
  const parsed = Number.parseInt(String(value).replace("#", ""), 16);
  return Number.isFinite(parsed) ? parsed & 0xffffff : 0xffffff;
}

export function defaultCustomFor(carId) {
  const car = CARS[carId] ?? CARS[DEFAULT_CAR];
  const colors = { ...car.colors };
  return {
    colors: { ...colors },
    rims: 0xc9ced6,
    calipers: colors.accent ?? 0xd0122b,
    tint: 0.12,
    finish: "gloss",
    wheelScale: 1,
    stance: 0,
    tune: { ...DEFAULT_STATS },
    preset: null,
  };
}

export function loadCustom(carId) {
  const defaults = defaultCustomFor(carId);
  let raw = null;
  try {
    const stored = window.localStorage.getItem(`tarmac.custom.${carId}`);
    if (stored) raw = JSON.parse(stored);
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return defaults;

  const preset = LIVERIES[raw.preset] ? raw.preset : null;
  const tune = raw.tune && typeof raw.tune === "object" ? raw.tune : {};
  return {
    colors: {
      primary: pickColor(raw.colors?.primary, defaults.colors.primary),
      secondary: pickColor(raw.colors?.secondary, defaults.colors.secondary),
      accent: pickColor(raw.colors?.accent, defaults.colors.accent),
    },
    rims: pickColor(raw.rims, defaults.rims),
    calipers: pickColor(raw.calipers, defaults.calipers),
    tint: pickNumber(raw.tint, defaults.tint, 0, 1),
    finish: FINISH_OPTIONS.some((option) => option.id === raw.finish)
      ? raw.finish
      : defaults.finish,
    wheelScale: pickNumber(raw.wheelScale, defaults.wheelScale, 0.82, 1.2),
    stance: pickNumber(raw.stance, defaults.stance, -0.12, 0.08),
    tune: {
      power: pickNumber(tune.power, 1, 0.8, 1.3),
      grip: pickNumber(tune.grip, 1, 0.8, 1.3),
      brakes: pickNumber(tune.brakes, 1, 0.8, 1.3),
      steering: pickNumber(tune.steering, 1, 0.8, 1.25),
    },
    preset,
  };
}

export function saveCustom(carId, custom) {
  try {
    window.localStorage.setItem(`tarmac.custom.${carId}`, JSON.stringify(custom));
  } catch {
    /* storage can be unavailable; the setup still lasts this session */
  }
}

export function clearCustom(carId) {
  try {
    window.localStorage.removeItem(`tarmac.custom.${carId}`);
  } catch {
    /* ignore */
  }
}

export function baseStatsFor(carId) {
  const car = CARS[carId];
  return CLASS_STATS[car?.className] ?? DEFAULT_STATS;
}

export function effectiveStats(carId, custom) {
  const base = baseStatsFor(carId);
  const tune = custom?.tune ?? DEFAULT_STATS;
  return {
    power: base.power * (tune.power ?? 1),
    grip: base.grip * (tune.grip ?? 1),
    brakes: base.brakes * (tune.brakes ?? 1),
    steering: base.steering * (tune.steering ?? 1),
  };
}

export function statReadout(stats) {
  return {
    power: {
      value: `${Math.round(stats.power * 520)} HP`,
      fill: clamp((stats.power - 0.5) / 1.0, 0.05, 1) * 100,
    },
    grip: {
      value: `${(stats.grip * 1.2).toFixed(2)} G`,
      fill: clamp((stats.grip - 0.5) / 0.9, 0.05, 1) * 100,
    },
    brakes: {
      value: `${Math.round(36 / stats.brakes)} M`,
      fill: clamp((stats.brakes - 0.5) / 0.9, 0.05, 1) * 100,
    },
    steering: {
      value: `${Math.round(stats.steering * 100)}`,
      fill: clamp((stats.steering - 0.5) / 0.8, 0.05, 1) * 100,
    },
  };
}

export function applyPreset(custom, presetId) {
  const livery = LIVERIES[presetId];
  if (!livery) return false;
  custom.colors = { ...livery.colors };
  custom.preset = presetId;
  return true;
}

export function applyDefaultPreset(custom) {
  const livery = LIVERIES[DEFAULT_LIVERY];
  if (!livery) return;
  custom.colors = { ...livery.colors };
  custom.preset = DEFAULT_LIVERY;
}

export function randomizeCustom(carId) {
  const defaults = defaultCustomFor(carId);
  const primary = PAINT_PALETTE[Math.floor(Math.random() * PAINT_PALETTE.length)];
  let secondary = PAINT_PALETTE[Math.floor(Math.random() * PAINT_PALETTE.length)];
  if (secondary === primary) secondary = primary > 0x777777 ? 0x17191d : 0xf2f1ec;
  const accent = CALIPER_PALETTE[Math.floor(Math.random() * CALIPER_PALETTE.length)];
  return {
    ...defaults,
    colors: { primary, secondary, accent },
    rims: RIM_PALETTE[Math.floor(Math.random() * RIM_PALETTE.length)],
    calipers: accent,
    tint: clamp(Math.round(Math.random() * 55) / 100, 0, 0.6),
    finish: ["gloss", "gloss", "satin", "matte", "chrome"][
      Math.floor(Math.random() * 5)
    ],
    wheelScale: Math.round((0.95 + Math.random() * 0.13) * 100) / 100,
    stance: Math.round((-0.06 + Math.random() * 0.08) * 1000) / 1000,
    tune: {
      power: Math.round((0.9 + Math.random() * 0.3) * 100) / 100,
      grip: Math.round((0.9 + Math.random() * 0.3) * 100) / 100,
      brakes: Math.round((0.9 + Math.random() * 0.3) * 100) / 100,
      steering: Math.round((0.9 + Math.random() * 0.25) * 100) / 100,
    },
    preset: null,
  };
}

export function tunePercent(value) {
  return `${Math.round(value * 100)}%`;
}

export function formatStance(offset) {
  const mm = Math.round(offset * 1000);
  return mm === 0 ? "STOCK" : `${mm > 0 ? "+" : ""}${mm} MM`;
}

export function formatWheelScale(scale) {
  return `${Math.round(scale * 100)}%`;
}

export function clampTune(name, percent) {
  const range = TUNE_RANGES[name];
  if (!range) return 1;
  return clampInt(percent, range.min, range.max) / 100;
}

export { DEFAULT_LIVERY };
