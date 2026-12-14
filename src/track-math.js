// Track-space maths shared by the ghost, the AI field and the medal targets.
// Everything here is pure: no DOM, no WebGL, so the Node test suite can import
// it directly and check the numbers without a browser.

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
const TAU = Math.PI * 2;

function wrapDistance(distance, length) {
  if (!Number.isFinite(distance) || length <= 0) return 0;
  const wrapped = distance % length;
  return wrapped < 0 ? wrapped + length : wrapped;
}

// Index of the point at or before `distance`. `track.cum` holds the travelled
// distance at every point and is monotonic, so a binary search is enough.
export function indexAtDistance(track, distance) {
  const length = track.length;
  const d = clamp(wrapDistance(distance, length), 0, length - 1e-6);
  const cum = track.cum;
  let lo = 0;
  let hi = track.segments - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// Position and tangent at a distance around the lap. Returns the height of the
// road so a rival or a ghost can sit on an elevation change without sampling
// the terrain.
export function pointAt(track, distance) {
  const length = track.length;
  const d = wrapDistance(distance, length);
  const i = indexAtDistance(track, d);
  const a = track.points[i];
  const b = track.points[(i + 1) % track.segments];
  const span = (track.cum[i + 1] ?? length) - track.cum[i] || 1;
  const t = clamp((d - track.cum[i]) / span, 0, 1);
  const tangent = track.tangents[i];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    index: i,
    t,
    tangentX: tangent.x,
    tangentZ: tangent.z,
    heading: Math.atan2(tangent.x, tangent.z),
  };
}

// Racing-line lateral offset: positive is the left-hand side of the tangent.
export function pointAtOffset(track, distance, lateral = 0) {
  const point = pointAt(track, distance);
  return {
    ...point,
    x: point.x + point.tangentZ * lateral,
    z: point.z - point.tangentX * lateral,
  };
}

export const PACE_DEFAULTS = {
  lateral: 19, // m/s^2 the reference driver is willing to pull in a corner
  brake: 21, // m/s^2 braking
  accel: 8.5, // m/s^2 out of a corner
  maxSpeed: 64, // m/s (230 km/h) reference top speed
  minSpeed: 13, // m/s never stop dead in a hairpin
  minRadius: 15, // m clamps numerical noise on near-straight segments
};

// A simple racing pace model: corner speed from curvature, then a backwards
// braking pass and a forwards acceleration pass. The result is the speed a
// tidy reference lap would carry at each point; the AI follows it and the
// medal targets are derived from its lap time.
export function buildPaceProfile(track, options = {}) {
  const opts = { ...PACE_DEFAULTS, ...options };
  const N = track.segments;
  const cum = track.cum;
  const ds = new Float32Array(N);
  const speeds = new Float32Array(N);

  for (let i = 0; i < N; i += 1) {
    ds[i] = Math.max((cum[i + 1] ?? track.length) - cum[i], 0.001);
    const a = track.tangents[i];
    const b = track.tangents[(i + 1) % N];
    const dot = clamp(a.x * b.x + a.z * b.z, -1, 1);
    const cross = a.x * b.z - a.z * b.x;
    const turn = Math.abs(Math.atan2(cross, dot));
    const curvature = turn / ds[i];
    const radius = curvature > 1e-6 ? 1 / curvature : 1e6;
    const cornerSpeed = Math.sqrt(opts.lateral * Math.max(radius, opts.minRadius));
    speeds[i] = clamp(Math.min(opts.maxSpeed, cornerSpeed), opts.minSpeed, opts.maxSpeed);
  }

  // Two passes around the closed loop let braking zones straddle the line.
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = N - 1; i >= 0; i -= 1) {
      const next = speeds[(i + 1) % N];
      const allowed = Math.sqrt(next * next + 2 * opts.brake * ds[i]);
      if (allowed < speeds[i]) speeds[i] = allowed;
    }
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < N; i += 1) {
      const prevIndex = (i - 1 + N) % N;
      const prev = speeds[prevIndex];
      const allowed = Math.sqrt(prev * prev + 2 * opts.accel * ds[prevIndex]);
      if (allowed < speeds[i]) speeds[i] = allowed;
    }
  }

  let time = 0;
  let min = Infinity;
  let max = 0;
  for (let i = 0; i < N; i += 1) {
    time += ds[i] / speeds[i];
    min = Math.min(min, speeds[i]);
    max = Math.max(max, speeds[i]);
  }

  return {
    speeds,
    ds,
    time,
    minSpeed: min,
    maxSpeed: max,
    averageSpeed: track.length / time,
  };
}

const paceCache = new Map();

// Cache per layout id. The profile is deterministic for a given track.
export function paceFor(track) {
  const key = track.id ?? track.name ?? "track";
  const cached = paceCache.get(key);
  if (cached) return cached;
  const pace = buildPaceProfile(track);
  paceCache.set(key, pace);
  return pace;
}

export function speedAtDistance(track, pace, distance) {
  const i = indexAtDistance(track, distance);
  return pace.speeds[i];
}

export { wrapDistance, TAU };
