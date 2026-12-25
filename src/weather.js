// F1-style weather and tyre model. Pure data and pure functions so the same
// code drives the garage UI, the physics multipliers and the Node checks.

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

export const WEATHER_ORDER = ["clear", "overcast", "light_rain", "heavy_rain"];
export const DEFAULT_WEATHER = "clear";

// `wetness` runs from 0 (bone dry) to 1 (standing water). `gripScale` is the
// overall loss of mechanical grip in the conditions even on the right tyre;
// `powerScale` / `brakeScale` / `steerScale` scale the other handling inputs,
// and `rivalPace` slows the AI field by roughly the same amount a well-tyred
// player loses. The palette values are consumed by main.js for the sky dome,
// fog and lights, and `wetness` / `cloudTint` drive the wet-track materials.
export const WEATHERS = {
  clear: {
    id: "clear",
    label: "CLEAR",
    blurb: "Dry track · full grip",
    detail: "Sunny and dry. Slicks work at full effect and lap times are at their fastest.",
    wetness: 0,
    rain: 0,
    gripScale: 1,
    powerScale: 1,
    brakeScale: 1,
    steerScale: 1,
    rivalPace: 1,
    palette: {
      skyTop: 0x2f6fb5,
      skyMid: 0x83b3dc,
      skyHorizon: 0xdcebf5,
      sunColor: 0xfff3d6,
      sunStrength: 1,
      hemiSky: 0xdcecff,
      hemiGround: 0x3c5036,
      hemiIntensity: 1,
      sunLight: 0xfff1da,
      sunIntensity: 2.9,
      fillColor: 0x9fc4e8,
      fillIntensity: 0.55,
      fogColor: 0xc2d5e5,
      fogNear: 1,
      fogFar: 1,
      exposure: 1,
      cloudTint: 0xe7eef7,
      cloudOpacity: 1,
    },
  },
  overcast: {
    id: "overcast",
    label: "OVERCAST",
    blurb: "Cool and cloudy · dry track",
    detail: "Grey skies cool the track. Slicks still rule, with slightly less bite than under full sun.",
    wetness: 0.08,
    rain: 0,
    gripScale: 0.985,
    powerScale: 1,
    brakeScale: 0.99,
    steerScale: 1,
    rivalPace: 0.992,
    palette: {
      skyTop: 0x4a5d73,
      skyMid: 0x7c8b9b,
      skyHorizon: 0xc3ccd4,
      sunColor: 0xe6edf4,
      sunStrength: 0.35,
      hemiSky: 0xc9d5e2,
      hemiGround: 0x3a4a3c,
      hemiIntensity: 1.12,
      sunLight: 0xe8eef4,
      sunIntensity: 1.45,
      fillColor: 0x9db1c4,
      fillIntensity: 0.5,
      fogColor: 0xb2bcc6,
      fogNear: 0.85,
      fogFar: 0.84,
      exposure: 0.98,
      cloudTint: 0xa7b0ba,
      cloudOpacity: 1.25,
    },
  },
  light_rain: {
    id: "light_rain",
    label: "LIGHT RAIN",
    blurb: "Wet track · intermediates ideal",
    detail: "Rain slicks the asphalt. Intermediates are the tyre to have; slicks slide and wets give up a little pace.",
    wetness: 0.55,
    rain: 0.45,
    gripScale: 0.9,
    powerScale: 0.93,
    brakeScale: 0.86,
    steerScale: 0.97,
    rivalPace: 0.945,
    palette: {
      skyTop: 0x3f4c5c,
      skyMid: 0x64717f,
      skyHorizon: 0x99a3ad,
      sunColor: 0xd6dee7,
      sunStrength: 0.08,
      hemiSky: 0xa9b8c6,
      hemiGround: 0x334139,
      hemiIntensity: 1,
      sunLight: 0xc9d4de,
      sunIntensity: 0.85,
      fillColor: 0x8398ad,
      fillIntensity: 0.42,
      fogColor: 0x8f9ba6,
      fogNear: 0.55,
      fogFar: 0.62,
      exposure: 0.9,
      cloudTint: 0x76808a,
      cloudOpacity: 1.55,
    },
  },
  heavy_rain: {
    id: "heavy_rain",
    label: "HEAVY RAIN",
    blurb: "Standing water · wets required",
    detail: "A downpour with standing water. Full wets find grip; slicks aquaplane and intermediates struggle.",
    wetness: 0.95,
    rain: 1,
    gripScale: 0.8,
    powerScale: 0.85,
    brakeScale: 0.74,
    steerScale: 0.93,
    rivalPace: 0.88,
    palette: {
      skyTop: 0x2b333d,
      skyMid: 0x454f5a,
      skyHorizon: 0x6d7781,
      sunColor: 0x98a3ae,
      sunStrength: 0,
      hemiSky: 0x8b9aa9,
      hemiGround: 0x2a352f,
      hemiIntensity: 0.9,
      sunLight: 0x9aa6b2,
      sunIntensity: 0.45,
      fillColor: 0x6e8398,
      fillIntensity: 0.32,
      fogColor: 0x6b7580,
      fogNear: 0.38,
      fogFar: 0.48,
      exposure: 0.82,
      cloudTint: 0x555e68,
      cloudOpacity: 1.85,
    },
  },
};

export const TYRE_ORDER = ["soft", "medium", "hard", "intermediate", "wet"];
export const DEFAULT_TYRE = "medium";

// Slicks lose grip smoothly as `wetness` rises (`wetGrip` is their grip at
// wetness 1). Wet-weather tyres use a peaked curve: `dryGrip` at wetness 0,
// `peakGrip` at `peakWetness`, and `wetGrip` at wetness 1. That makes
// intermediates best in light rain, wets best in heavy rain, and both a poor
// choice on a dry track. `wearLaps` is the number of laps to reach 100% wear
// in conditions the compound is designed for; `wearDrop` is the grip fraction
// lost at 100% wear.
export const TYRES = {
  soft: {
    id: "soft",
    name: "SOFT",
    code: "S",
    color: "#ff3b30",
    kind: "slick",
    dryGrip: 1.06,
    wetGrip: 0.46,
    powerScale: 1.02,
    wearLaps: 1.8,
    wearDrop: 0.2,
    blurb: "Maximum grip · short life",
    detail: "The fastest slick over one lap in the dry. It gives peak grip but wears quickly and aquaplanes in the wet.",
  },
  medium: {
    id: "medium",
    name: "MEDIUM",
    code: "M",
    color: "#ffd12e",
    kind: "slick",
    dryGrip: 1,
    wetGrip: 0.44,
    powerScale: 1,
    wearLaps: 3,
    wearDrop: 0.16,
    blurb: "Balanced pace · race default",
    detail: "The all-round dry tyre. A touch slower than the soft over one lap, but it holds its pace far longer.",
  },
  hard: {
    id: "hard",
    name: "HARD",
    code: "H",
    color: "#f2f2f2",
    kind: "slick",
    dryGrip: 0.965,
    wetGrip: 0.42,
    powerScale: 0.995,
    wearLaps: 4.8,
    wearDrop: 0.1,
    blurb: "Most durable · longer stints",
    detail: "The hardest slick: a little less peak grip, but it lasts almost the whole race distance.",
  },
  intermediate: {
    id: "intermediate",
    name: "INTERMEDIATE",
    code: "I",
    color: "#3fd16a",
    kind: "wet",
    dryGrip: 0.8,
    peakWetness: 0.55,
    peakGrip: 1.04,
    wetGrip: 0.88,
    powerScale: 0.97,
    wearLaps: 2.4,
    wearDrop: 0.15,
    blurb: "Light rain · wet track",
    detail: "Built for a damp track and light rain. Overheats and wears fast on a dry circuit, and gives up grip in standing water.",
  },
  wet: {
    id: "wet",
    name: "WET",
    code: "W",
    color: "#2e8bff",
    kind: "wet",
    dryGrip: 0.64,
    peakWetness: 0.9,
    peakGrip: 1.07,
    wetGrip: 1.05,
    powerScale: 0.96,
    wearLaps: 2.6,
    wearDrop: 0.14,
    blurb: "Heavy rain · standing water",
    detail: "Full wet tyres for a soaked track. They clear standing water and find grip in a downpour, but overheat on a dry lap.",
  },
};

export function weatherFor(id) {
  return WEATHERS[id] ?? WEATHERS[DEFAULT_WEATHER];
}

export function tyreFor(id) {
  return TYRES[id] ?? TYRES[DEFAULT_TYRE];
}

export function tyreGripAtWetness(tyreId, wetness) {
  const tyre = tyreFor(tyreId);
  const w = clamp(Number(wetness) || 0, 0, 1);
  if (tyre.kind === "wet") {
    const peak = tyre.peakWetness;
    if (w <= peak) {
      const t = (peak - w) / peak;
      return tyre.peakGrip - (tyre.peakGrip - tyre.dryGrip) * t * t;
    }
    const t = (w - peak) / (1 - peak);
    return tyre.peakGrip + (tyre.wetGrip - tyre.peakGrip) * t * t;
  }
  return (
    tyre.dryGrip *
    (1 - (1 - tyre.wetGrip / tyre.dryGrip) * Math.pow(w, 1.1))
  );
}

export function bestTyreGripAtWetness(wetness) {
  let best = 0;
  for (const id of TYRE_ORDER) {
    best = Math.max(best, tyreGripAtWetness(id, wetness));
  }
  return best;
}

// How quickly a compound degrades in the current conditions, as a multiple of
// its design-condition wear rate.
export function weatherWearFactor(tyreId, weatherId) {
  const wetness = weatherFor(weatherId).wetness;
  const tyre = tyreFor(tyreId);
  if (tyre.kind === "slick") {
    return wetness < 0.25 ? 1 : wetness < 0.75 ? 1.5 : 1.7;
  }
  if (tyre.id === "intermediate") {
    return wetness < 0.25 ? 2.3 : wetness < 0.75 ? 1 : 1.15;
  }
  return wetness < 0.25 ? 3 : wetness < 0.75 ? 1.15 : 0.9;
}

export function wearGripFactor(tyreId, wear) {
  const tyre = tyreFor(tyreId);
  const u = clamp(Number(wear) || 0, 0, 1);
  return 1 - tyre.wearDrop * u * (1 + 0.8 * Math.max(0, u - 0.6));
}

// Multipliers applied on top of the car's tuned base stats, plus the wear
// accrued per lap in the current conditions. `severity` scales how much the
// weather moves the four handling factors: 1 is the unchanged forecast, lower
// values soften it (Casual), higher values sharpen it (Full). Tyre grip,
// grip ratio and wear per lap stay tied to the actual conditions so the tyre
// readouts still describe the track honestly.
export function conditionFactors(weatherId, tyreId, wear = 0, severity = 1) {
  const weather = weatherFor(weatherId);
  const tyre = tyreFor(tyreId);
  const wetness = weather.wetness;
  const rawGrip = tyreGripAtWetness(tyre.id, wetness);
  const best = bestTyreGripAtWetness(wetness);
  const ratio = clamp(rawGrip / best, 0, 1);
  const grip = weather.gripScale * rawGrip * wearGripFactor(tyre.id, wear);
  // Wrong tyres for the conditions also spin up under throttle and lock up
  // under braking because the contact patch has far less grip to work with.
  const shortfall = Math.max(0, 0.9 - ratio);
  const power = weather.powerScale * tyre.powerScale * (1 - shortfall * 1.1);
  const brakes = weather.brakeScale * (1 - shortfall * 0.9);
  const steering = weather.steerScale;
  const base = {
    grip,
    power,
    brakes,
    steering,
    tyreGrip: rawGrip,
    gripRatio: ratio,
    wearPerLap: weatherWearFactor(tyre.id, weather.id) / tyre.wearLaps,
  };
  if (severity === 1) return base;
  const scale =
    typeof severity === "number" && Number.isFinite(severity)
      ? clamp(severity, 0, 2)
      : 1;
  if (scale === 1) return base;
  const soften = (value) => 1 - (1 - value) * scale;
  return {
    ...base,
    grip: soften(grip),
    power: soften(power),
    brakes: soften(brakes),
    steering: soften(steering),
  };
}

export function tyreStatus(tyreId, weatherId) {
  const ratio = conditionFactors(weatherId, tyreId, 0).gripRatio;
  if (ratio >= 0.98) return { label: "OPTIMAL", tone: "optimal" };
  if (ratio >= 0.9) return { label: "MATCHED", tone: "matched" };
  if (ratio >= 0.72) return { label: "OFF PACE", tone: "warn" };
  return { label: "WRONG TYRE", tone: "bad" };
}

export function formatWeatherGrip(value) {
  return `${Math.round(value * 100)}%`;
}
