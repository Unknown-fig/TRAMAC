// Pure nearest-segment queries over a closed polyline. No Three/DOM imports so
// Node tests, the benchmark and the game all share the exact same arithmetic.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function hitFrom(points, index, t, distSq, x, z) {
  const count = points.length;
  const a = points[index];
  const b = points[(index + 1) % count];
  const sx = b.x - a.x;
  const sz = b.z - a.z;
  const sl = Math.hypot(sx, sz) || 1;
  const nx = sz / sl;
  const nz = -sx / sl;
  const centerX = a.x + sx * t;
  const centerZ = a.z + sz * t;
  const px = x - centerX;
  const pz = z - centerZ;
  return {
    index,
    t,
    distance: Math.sqrt(distSq),
    lateral: px * nx + pz * nz,
    nx,
    nz,
    centerX,
    centerZ,
    height: a.y + (b.y - a.y) * t,
  };
}

// Full scan matching the original track.nearest() arithmetic and return shape
// bit for bit: lowest segment index wins equal distances (strict `<`).
export function fullNearest(points, x, z) {
  const count = points.length;
  if (count === 0) return null;

  let bestDistSq = Infinity;
  let bestIndex = 0;
  let bestT = 0;
  for (let i = 0; i < count; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % count];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const apx = x - a.x;
    const apz = z - a.z;
    const lenSq = abx * abx + abz * abz || 1;
    const t = clamp((apx * abx + apz * abz) / lenSq, 0, 1);
    const cx = a.x + abx * t;
    const cz = a.z + abz * t;
    const dx = x - cx;
    const dz = z - cz;
    const d = dx * dx + dz * dz;
    if (d < bestDistSq) {
      bestDistSq = d;
      bestIndex = i;
      bestT = t;
    }
  }
  return hitFrom(points, bestIndex, bestT, bestDistSq, x, z);
}

// Per-caller locator: searches a wrapped window of `window` segments on each
// side of the last hit and falls back to fullNearest whenever the hint is
// cold, the window covers the whole loop, the winner sits on the window
// boundary, or the winner is farther than fallbackDistance.
export function createSegmentLocator(
  points,
  { window: windowSize = 32, fallbackDistance } = {}
) {
  const count = points.length;
  const half = Number.isFinite(windowSize)
    ? Math.max(0, Math.floor(windowSize))
    : 32;
  const span = half * 2 + 1;
  const distanceLimit = Number.isFinite(fallbackDistance)
    ? fallbackDistance
    : null;

  let hint = null;
  const counters = {
    calls: 0,
    localScans: 0,
    fullScans: 0,
    fallbackScans: 0,
    coldFallbacks: 0,
    boundaryFallbacks: 0,
    distanceFallbacks: 0,
    fullWindowScans: 0,
  };

  function fullHit(x, z) {
    const hit = fullNearest(points, x, z);
    if (hit) hint = hit.index;
    return hit;
  }

  function nearest(x, z) {
    counters.calls += 1;
    if (count === 0) return null;

    if (hint === null) {
      counters.coldFallbacks += 1;
      counters.fallbackScans += 1;
      counters.fullScans += 1;
      return fullHit(x, z);
    }

    if (span >= count) {
      counters.fullWindowScans += 1;
      counters.fallbackScans += 1;
      counters.fullScans += 1;
      return fullHit(x, z);
    }

    let bestDistSq = Infinity;
    let bestIndex = hint;
    let bestT = 0;
    let bestOffset = 0;
    for (let offset = -half; offset <= half; offset += 1) {
      const i = (((hint + offset) % count) + count) % count;
      const a = points[i];
      const b = points[(i + 1) % count];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const apx = x - a.x;
      const apz = z - a.z;
      const lenSq = abx * abx + abz * abz || 1;
      const t = clamp((apx * abx + apz * abz) / lenSq, 0, 1);
      const cx = a.x + abx * t;
      const cz = a.z + abz * t;
      const dx = x - cx;
      const dz = z - cz;
      const d = dx * dx + dz * dz;
      // Match the full scan's lowest-index tie-break even though the wrapped
      // window visits indices out of ascending order.
      if (d < bestDistSq || (d === bestDistSq && i < bestIndex)) {
        bestDistSq = d;
        bestIndex = i;
        bestT = t;
        bestOffset = offset;
      }
    }

    const onBoundary = bestOffset === -half || bestOffset === half;
    const tooFar =
      distanceLimit !== null && Math.sqrt(bestDistSq) > distanceLimit;

    if (onBoundary || tooFar) {
      if (onBoundary) counters.boundaryFallbacks += 1;
      if (tooFar) counters.distanceFallbacks += 1;
      counters.fallbackScans += 1;
      counters.fullScans += 1;
      return fullHit(x, z);
    }

    hint = bestIndex;
    counters.localScans += 1;
    return hitFrom(points, bestIndex, bestT, bestDistSq, x, z);
  }

  function reset() {
    hint = null;
  }

  function stats() {
    return { ...counters, hint };
  }

  return {
    nearest,
    reset,
    stats,
    get hint() {
      return hint;
    },
  };
}
