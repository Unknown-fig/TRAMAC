// Lap traces and medal targets. A ghost is a list of samples recorded at a
// fixed rate: [time, distance, x, z, heading]. Samples are stored quantised so
// a 90 second lap fits comfortably in localStorage without a backend.

export const GHOST_VERSION = 1;
export const GHOST_RATE = 20; // Hz
export const GHOST_MAX_SAMPLES = 6000;

const round = (value, places) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

function quantize(sample) {
  return [
    round(sample[0], 3),
    round(sample[1], 1),
    round(sample[2], 2),
    round(sample[3], 2),
    round(sample[4], 3),
  ];
}

export function ghostStorageKey(scope, carId) {
  return `tarmac.ghost.${scope}.${carId}`;
}

export function encodeGhost({ time, carId, layoutId, samples }) {
  return JSON.stringify({
    v: GHOST_VERSION,
    time: round(time, 3),
    car: carId ?? "",
    layout: layoutId ?? "",
    samples: samples.map(quantize),
  });
}

export function decodeGhost(raw) {
  if (!raw) return null;
  let data;
  try {
    data = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!data || data.v !== GHOST_VERSION) return null;
  if (!Array.isArray(data.samples) || data.samples.length < 4) return null;
  if (!Number.isFinite(data.time) || data.time <= 0) return null;

  const samples = [];
  for (const entry of data.samples) {
    if (!Array.isArray(entry) || entry.length < 5) continue;
    const sample = entry.map(Number);
    if (sample.some((value) => !Number.isFinite(value))) continue;
    samples.push(sample);
  }
  if (samples.length < 4) return null;
  return {
    time: data.time,
    carId: String(data.car ?? ""),
    layoutId: String(data.layout ?? ""),
    samples,
  };
}

// Binary search on a sample column. `column` is 0 for time and 1 for distance.
function bracket(samples, value, column) {
  if (!samples.length) return -1;
  if (value <= samples[0][column]) return 0;
  const last = samples.length - 1;
  if (value >= samples[last][column]) return last;
  let lo = 0;
  let hi = last;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][column] <= value) lo = mid;
    else hi = mid;
  }
  return lo;
}

const lerp = (a, b, t) => a + (b - a) * t;

function lerpAngle(a, b, t) {
  let delta = (b - a) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

// Pose of the ghost at `time` seconds into its lap. Returns null once the
// ghost has finished so it disappears instead of parking on the line.
export function poseAtTime(samples, time) {
  if (!samples?.length) return null;
  if (time < samples[0][0] || time > samples[samples.length - 1][0]) return null;
  const i = bracket(samples, time, 0);
  const a = samples[i];
  const b = samples[Math.min(i + 1, samples.length - 1)];
  const span = b[0] - a[0];
  const t = span > 1e-6 ? (time - a[0]) / span : 0;
  return {
    t: time,
    d: lerp(a[1], b[1], t),
    x: lerp(a[2], b[2], t),
    z: lerp(a[3], b[3], t),
    heading: lerpAngle(a[4], b[4], t),
  };
}

// Time the ghost needed to reach `distance` metres into the lap. Used for the
// live delta: compare the player's elapsed lap time with the ghost's time at
// the same point on the track.
export function timeAtDistance(samples, distance) {
  if (!samples?.length) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (distance <= first[1]) return first[0];
  if (distance >= last[1]) return last[0];
  const i = bracket(samples, distance, 1);
  const a = samples[i];
  const b = samples[Math.min(i + 1, samples.length - 1)];
  const span = b[1] - a[1];
  const t = span > 1e-6 ? (distance - a[1]) / span : 0;
  return lerp(a[0], b[0], t);
}

export function deltaAtDistance(samples, distance, currentTime) {
  const ghostTime = timeAtDistance(samples, distance);
  if (ghostTime === null) return null;
  return currentTime - ghostTime;
}

export const MEDAL_LABELS = {
  gold: "GOLD",
  silver: "SILVER",
  bronze: "BRONZE",
};

export const MEDAL_FACTORS = { gold: 1.03, silver: 1.11, bronze: 1.21 };

// Targets are derived from the reference pace lap: gold is a touch slower than
// the fastest AI rival, silver and bronze leave room for a clean club driver.
export function medalTargets(referenceTime, factors = MEDAL_FACTORS) {
  const base = Number(referenceTime);
  if (!Number.isFinite(base) || base <= 0) return null;
  return {
    gold: base * factors.gold,
    silver: base * factors.silver,
    bronze: base * factors.bronze,
  };
}

export function medalFor(time, targets) {
  if (!targets || !Number.isFinite(time) || time <= 0) return null;
  if (time <= targets.gold) return "gold";
  if (time <= targets.silver) return "silver";
  if (time <= targets.bronze) return "bronze";
  return null;
}

export function nextMedalFor(time, targets) {
  if (!targets) return null;
  if (!Number.isFinite(time) || time <= 0) return "gold";
  if (time > targets.bronze) return "bronze";
  if (time > targets.silver) return "silver";
  if (time > targets.gold) return "gold";
  return null;
}

export function formatDelta(value) {
  if (!Number.isFinite(value)) return "--.---";
  const sign = value >= 0 ? "+" : "-";
  return `${sign}${Math.abs(value).toFixed(3)}`;
}

// Rank race entries. Finished cars sort by finish time, then everyone else by
// how far they have travelled. Used for the live position readout.
export function rankStandings(entries) {
  return [...entries].sort((a, b) => {
    const aFinished = Number.isFinite(a.finishTime);
    const bFinished = Number.isFinite(b.finishTime);
    if (aFinished && bFinished) return a.finishTime - b.finishTime;
    if (aFinished !== bFinished) return aFinished ? -1 : 1;
    return b.distance - a.distance;
  });
}
