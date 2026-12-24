import test from "node:test";
import assert from "node:assert/strict";
import {
  createSegmentLocator,
  fullNearest,
} from "../src/track-query.js";
import { createTrackCache } from "../src/track-cache.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Verbatim copy of the original track.nearest() arithmetic, used as ground
// truth for fullNearest and the local-window locator.
function referenceNearest(points, x, z) {
  const N = points.length;
  let bestDistSq = Infinity;
  let bestIndex = 0;
  let bestT = 0;
  for (let i = 0; i < N; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % N];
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
  const i = bestIndex;
  const a = points[i];
  const b = points[(i + 1) % N];
  const sx = b.x - a.x;
  const sz = b.z - a.z;
  const sl = Math.hypot(sx, sz) || 1;
  const nx = sz / sl;
  const nz = -sx / sl;
  const px = x - (a.x + sx * bestT);
  const pz = z - (a.z + sz * bestT);
  return {
    index: i,
    t: bestT,
    distance: Math.sqrt(bestDistSq),
    lateral: px * nx + pz * nz,
    nx,
    nz,
    centerX: a.x + sx * bestT,
    centerZ: a.z + sz * bestT,
    height: a.y + (b.y - a.y) * bestT,
  };
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeLoop(count = 128, seed = 0x51a7c0de) {
  const rand = seededRandom(seed);
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    const radius = 130 + 32 * Math.sin(3 * a + 0.4) + 11 * Math.sin(7 * a);
    points.push({
      x: Math.cos(a) * radius + (rand() - 0.5) * 0.6,
      y: 8 + 5 * Math.sin(2 * a + 0.3) + 1.5 * Math.cos(5 * a),
      z: Math.sin(a) * radius * 0.72 + (rand() - 0.5) * 0.6,
    });
  }
  return points;
}

function midpoint(points, index, lateral = 0) {
  const count = points.length;
  const a = points[index];
  const b = points[(index + 1) % count];
  const cx = (a.x + b.x) / 2;
  const cz = (a.z + b.z) / 2;
  const sx = b.x - a.x;
  const sz = b.z - a.z;
  const sl = Math.hypot(sx, sz) || 1;
  return { x: cx + (sz / sl) * lateral, z: cz - (sx / sl) * lateral };
}

test("fullNearest matches the original arithmetic for 100+ seeded queries", () => {
  const points = makeLoop(128);
  const rand = seededRandom(0xdecafbad);
  for (let q = 0; q < 160; q += 1) {
    // Mix on-track, near-track, vertex and fully random outside queries.
    const index = Math.floor(rand() * points.length);
    let x;
    let z;
    if (q % 4 === 0) {
      const point = midpoint(points, index, (rand() - 0.5) * 14);
      x = point.x;
      z = point.z;
    } else if (q % 4 === 1) {
      const vertex = points[index];
      x = vertex.x;
      z = vertex.z;
    } else if (q % 4 === 2) {
      const point = midpoint(points, index, (rand() - 0.5) * 0.5);
      x = point.x;
      z = point.z;
    } else {
      x = (rand() - 0.5) * 520;
      z = (rand() - 0.5) * 420;
    }
    assert.deepEqual(fullNearest(points, x, z), referenceNearest(points, x, z));
  }
});

test("fullNearest returns the exact documented shape and breaks ties by lowest index", () => {
  const square = [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 2, z: 0 },
    { x: 10, y: 4, z: 10 },
    { x: 0, y: 6, z: 10 },
  ];
  const hit = fullNearest(square, 5, 5);
  assert.deepEqual(hit, referenceNearest(square, 5, 5));
  assert.deepEqual(Object.keys(hit).sort(), [
    "centerX",
    "centerZ",
    "distance",
    "height",
    "index",
    "lateral",
    "nx",
    "nz",
    "t",
  ]);
  assert.equal(hit.index, 0);
  assert.equal(hit.distance, 5);
  assert.equal(hit.t, 0.5);
  assert.equal(hit.centerX, 5);
  assert.equal(hit.centerZ, 0);
  assert.equal(hit.height, 1);
  assert.equal(hit.nx, 0);
  assert.equal(hit.nz, -1);
  assert.equal(hit.lateral, -5);

  // Two collinear segments meet at (10, 0): the shared endpoint is closest
  // for both, and the lower index wins the strict-less tie.
  const collinear = [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 1, z: 0 },
    { x: 20, y: 2, z: 0 },
    { x: 20, y: 3, z: -50 },
    { x: 0, y: 4, z: -50 },
  ];
  const tied = fullNearest(collinear, 10, 5);
  assert.equal(tied.index, 0);
  assert.equal(tied.distance, 5);
  assert.equal(tied.height, 1);
  assert.deepEqual(tied, referenceNearest(collinear, 10, 5));
  assert.equal(fullNearest([], 0, 0), null);
});

test("locator warm hits match fullNearest while walking the whole loop", () => {
  const points = makeLoop(128);
  const locator = createSegmentLocator(points, { window: 24 });

  // Cold call always falls back and seeds the hint.
  const coldPoint = midpoint(points, 0, 1.5);
  const cold = locator.nearest(coldPoint.x, coldPoint.z);
  assert.deepEqual(cold, fullNearest(points, coldPoint.x, coldPoint.z));
  assert.equal(locator.hint, cold.index);
  assert.equal(locator.stats().coldFallbacks, 1);

  let localHits = 0;
  const before = locator.stats();
  for (let step = 1; step <= points.length + 24; step += 1) {
    const index = (cold.index + step) % points.length;
    const point = midpoint(points, index, ((step % 5) - 2) * 1.4);
    const expected = fullNearest(points, point.x, point.z);
    const actual = locator.nearest(point.x, point.z);
    assert.deepEqual(actual, expected);
    assert.equal(locator.hint, actual.index);
    if (actual.index === index) localHits += 1;
  }
  const after = locator.stats();
  assert.ok(localHits >= points.length - 4);
  assert.equal(after.calls - before.calls, points.length + 24);
  assert.equal(after.calls, after.localScans + after.fallbackScans);
  assert.equal(after.localScans - before.localScans, localHits);
  assert.ok(after.localScans >= points.length - 4);
  assert.equal(
    after.calls,
    after.localScans + after.fallbackScans,
    "every call is either local or fallback"
  );
});

test("locator uses lowest-index tie-break inside a wrapped window", () => {
  const points = [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 1, z: 0 },
    { x: 14, y: 2, z: 12 },
    { x: 4, y: 3, z: 18 },
    { x: -8, y: 4, z: 12 },
    { x: -6, y: 5, z: 0 },
    { x: -2, y: 6, z: -8 },
    { x: 0, y: 7, z: 8 },
  ];
  // Query the shared vertex points[0]: segment 7 (ending at points[0]) and
  // segment 0 (starting at points[0]) both have distance 0. The window visits
  // segment 7 before segment 0, but full scan order gives the tie to index 0.
  const locator = createSegmentLocator(points, { window: 2 });
  locator.nearest(points[3].x, points[3].z); // cold fallback, hint 3
  // Walk around toward the seam so the hint is near index 1 before querying p0.
  locator.nearest(points[2].x, points[2].z);
  locator.nearest(points[1].x, points[1].z);
  assert.equal(locator.hint, 0);

  const fresh = createSegmentLocator(points, { window: 2 });
  fresh.nearest(points[1].x, points[1].z); // hint 1 or 0
  // Force hint to 1 via a point on segment 1 interior.
  fresh.reset();
  fresh.nearest(midpoint(points, 1, 0).x, midpoint(points, 1, 0).z);
  assert.equal(fresh.hint, 1);
  const hit = fresh.nearest(points[0].x, points[0].z);
  assert.equal(hit.index, 0);
  assert.equal(hit.distance, 0);
  assert.deepEqual(hit, fullNearest(points, points[0].x, points[0].z));
  assert.equal(fresh.stats().localScans, 1);
  assert.equal(fresh.stats().boundaryFallbacks, 0);
});

test("locator falls back on cold hint, boundary hit, distance cap and full window", () => {
  const points = makeLoop(96);
  const nearZero = midpoint(points, 0, 0.4);

  // 1. Cold hint.
  const coldLocator = createSegmentLocator(points, { window: 4 });
  assert.equal(coldLocator.hint, null);
  const cold = coldLocator.nearest(nearZero.x, nearZero.z);
  assert.deepEqual(cold, fullNearest(points, nearZero.x, nearZero.z));
  assert.deepEqual(coldLocator.stats(), {
    calls: 1,
    localScans: 0,
    fullScans: 1,
    fallbackScans: 1,
    coldFallbacks: 1,
    boundaryFallbacks: 0,
    distanceFallbacks: 0,
    fullWindowScans: 0,
    hint: cold.index,
  });

  // 2. Boundary hit: jump far beyond the window.
  const boundaryLocator = createSegmentLocator(points, { window: 3 });
  const seeded = boundaryLocator.nearest(nearZero.x, nearZero.z);
  const farAway = midpoint(points, 40, 0.2);
  const jumped = boundaryLocator.nearest(farAway.x, farAway.z);
  assert.deepEqual(jumped, fullNearest(points, farAway.x, farAway.z));
  assert.equal(jumped.index, 40);
  assert.notEqual(seeded.index, jumped.index);
  assert.equal(boundaryLocator.hint, jumped.index);
  assert.ok(boundaryLocator.stats().boundaryFallbacks >= 1);
  assert.equal(boundaryLocator.stats().coldFallbacks, 1);

  // 3. Distance cap: local winner is interior but farther than allowed.
  const distanceLocator = createSegmentLocator(points, {
    window: 8,
    fallbackDistance: 2,
  });
  const onTrack = midpoint(points, 0, 0.5);
  distanceLocator.nearest(onTrack.x, onTrack.z);
  const offTrack = midpoint(points, 3, 6);
  const distanceHit = distanceLocator.nearest(offTrack.x, offTrack.z);
  assert.deepEqual(distanceHit, fullNearest(points, offTrack.x, offTrack.z));
  assert.equal(distanceHit.index, 3);
  assert.ok(distanceLocator.stats().distanceFallbacks >= 1);
  assert.ok(distanceLocator.stats().fullScans >= 2);

  // A nearby point within the cap still takes the local path.
  const close = midpoint(points, 3, 0.5);
  const before = distanceLocator.stats();
  const local = distanceLocator.nearest(close.x, close.z);
  const after = distanceLocator.stats();
  assert.deepEqual(local, fullNearest(points, close.x, close.z));
  assert.equal(after.localScans, before.localScans + 1);
  assert.equal(after.fullScans, before.fullScans);

  // 4. Window covering the entire loop always uses full scan.
  const wideLocator = createSegmentLocator(points, { window: 60 });
  wideLocator.nearest(nearZero.x, nearZero.z);
  const wide = wideLocator.nearest(nearZero.x, nearZero.z);
  assert.deepEqual(wide, fullNearest(points, nearZero.x, nearZero.z));
  assert.equal(wideLocator.stats().fullWindowScans, 1);
  assert.equal(wideLocator.stats().localScans, 0);
  assert.equal(wideLocator.stats().fullScans, 2);
});

test("locator searches across the wrap seam and reset() clears the hint", () => {
  const points = makeLoop(64);
  const locator = createSegmentLocator(points, { window: 4 });
  const seeded = locator.nearest(midpoint(points, 2, 0.3).x, midpoint(points, 2, 0.3).z);
  assert.equal(seeded.index, 2);
  assert.equal(locator.hint, 2);

  // Index 63 is two segments behind index 2 across the seam: interior window.
  const wrapPoint = midpoint(points, 63, 0.3);
  const wrapped = locator.nearest(wrapPoint.x, wrapPoint.z);
  assert.deepEqual(wrapped, fullNearest(points, wrapPoint.x, wrapPoint.z));
  assert.equal(wrapped.index, 63);
  assert.equal(locator.hint, 63);
  assert.equal(locator.stats().localScans, 1);
  assert.equal(locator.stats().fullScans, 1);
  assert.equal(locator.stats().boundaryFallbacks, 0);

  locator.reset();
  assert.equal(locator.hint, null);
  assert.equal(locator.stats().hint, null);
  const afterReset = locator.nearest(wrapPoint.x, wrapPoint.z);
  assert.deepEqual(afterReset, wrapped);
  assert.equal(locator.stats().coldFallbacks, 2);
  assert.equal(locator.stats().localScans, 1);
  assert.equal(locator.hint, afterReset.index);
});

test("track cache bounds total entries to 2, protects pins and disposes once", () => {
  const disposed = [];
  const cache = createTrackCache({
    maxCached: 2,
    dispose: (track, key) => disposed.push([key, track]),
  });
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };
  const d = { id: "d" };

  cache.put("a", a);
  cache.put("b", b);
  assert.deepEqual(cache.stats(), {
    size: 2,
    pinned: 0,
    unpinned: 2,
    maxCached: 2,
    evictions: 0,
    disposals: 0,
  });
  assert.equal(cache.has("a"), true);
  assert.equal(cache.get("a"), a);

  // Pin the active a, then insert c: unpinned b is the LRU victim.
  cache.pin("a");
  cache.put("c", c);
  assert.deepEqual(disposed, [["b", b]]);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), false);
  assert.equal(cache.get("c"), c);
  assert.deepEqual(cache.stats(), {
    size: 2,
    pinned: 1,
    unpinned: 1,
    maxCached: 2,
    evictions: 1,
    disposals: 1,
  });

  // A pinned track is never evicted even under pressure: d is inserted, so
  // unpinned c is evicted, not a.
  cache.put("d", d);
  assert.deepEqual(disposed, [
    ["b", b],
    ["c", c],
  ]);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("d"), true);
  assert.equal(cache.stats().evictions, 2);

  // Re-put of a live key disposes the old track exactly once.
  const a2 = { id: "a2" };
  cache.put("a", a2);
  assert.deepEqual(disposed, [
    ["b", b],
    ["c", c],
    ["a", a],
  ]);
  assert.equal(cache.get("a"), a2);

  // Deleting unpinned d then clearing only disposes live values once.
  cache.delete("d");
  cache.delete("d");
  cache.clear();
  assert.deepEqual(disposed, [
    ["b", b],
    ["c", c],
    ["a", a],
    ["d", d],
    ["a", a2],
  ]);
  assert.deepEqual(cache.stats(), {
    size: 0,
    pinned: 0,
    unpinned: 0,
    maxCached: 2,
    evictions: 2,
    disposals: 5,
  });
  cache.clear();
  assert.equal(disposed.length, 5);
});

test("track cache get refreshes recency and unpin releases deferred eviction", () => {
  const disposed = [];
  const cache = createTrackCache({
    maxCached: 2,
    dispose: (track, key) => disposed.push(key),
  });
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };
  cache.put("a", a);
  cache.put("b", b);
  assert.equal(cache.get("a"), a); // b is now the oldest unpinned
  cache.put("c", c);
  assert.deepEqual(disposed, ["b"]);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("c"), true);

  // Three pinned entries may temporarily exceed the cap; the oldest unpinned
  // entry has to wait until unpin() before the deferred eviction can run.
  const pinned = createTrackCache({ maxCached: 2, dispose: (track, key) => disposed.push(key) });
  const p1 = { id: "p1" };
  const p2 = { id: "p2" };
  const p3 = { id: "p3" };
  pinned.pin("p1");
  pinned.put("p1", p1);
  pinned.pin("p2");
  pinned.put("p2", p2);
  pinned.pin("p3");
  pinned.put("p3", p3);
  assert.deepEqual(pinned.stats(), {
    size: 3,
    pinned: 3,
    unpinned: 0,
    maxCached: 2,
    evictions: 0,
    disposals: 0,
  });
  assert.deepEqual(disposed, ["b"]);

  pinned.unpin("p1");
  assert.deepEqual(disposed, ["b", "p1"]);
  assert.equal(pinned.has("p1"), false);
  assert.equal(pinned.has("p2"), true);
  assert.equal(pinned.has("p3"), true);
  assert.deepEqual(pinned.stats(), {
    size: 2,
    pinned: 2,
    unpinned: 0,
    maxCached: 2,
    evictions: 1,
    disposals: 1,
  });

  // Unpin returns the remaining pin count and clamps an already-zero count.
  pinned.pin("p2"); // pins p2 to 2
  assert.equal(pinned.unpin("p2"), 1);
  assert.equal(pinned.unpin("p2"), 0);
  assert.equal(pinned.unpin("p2"), 0);
  assert.equal(pinned.has("p2"), true);
});

test("track cache handles placeholders, missing keys and throwing disposers", () => {
  const disposed = [];
  const cache = createTrackCache({
    dispose: (track, key) => disposed.push(key),
  });
  assert.equal(cache.stats().maxCached, 2);
  cache.pin("pending");
  assert.equal(cache.has("pending"), false);
  assert.equal(cache.get("pending"), undefined);
  assert.equal(cache.stats().size, 0);

  // Filling a placeholder preserves the pin count.
  const track = { id: "pending" };
  cache.put("pending", track);
  assert.equal(cache.get("pending"), track);
  assert.equal(cache.pin("pending"), 2);
  cache.put("other", { id: "other" });
  cache.put("third", { id: "third" });
  assert.equal(cache.has("pending"), true);
  assert.equal(cache.has("other"), false);
  assert.equal(cache.has("third"), true);
  assert.deepEqual(disposed, ["other"]);

  // Failed-load style removal of a placeholder skips dispose.
  cache.pin("never");
  const before = disposed.length;
  assert.equal(cache.delete("never"), true);
  assert.equal(disposed.length, before);
  assert.equal(cache.delete("missing"), false);
  assert.equal(cache.unpin("missing"), 0);
  cache.pin("abandoned");
  assert.equal(cache.unpin("abandoned"), 0);
  assert.equal(cache.has("abandoned"), false);

  const throwing = createTrackCache({
    maxCached: 1,
    dispose: () => {
      throw new Error("dispose failed");
    },
  });
  throwing.put("a", { id: "a" });
  assert.doesNotThrow(() => throwing.put("b", { id: "b" }));
  assert.equal(throwing.has("a"), false);
  assert.equal(throwing.has("b"), true);
  assert.equal(throwing.stats().evictions, 1);
  assert.equal(throwing.stats().disposals, 1);
  assert.doesNotThrow(() => throwing.clear());
  assert.equal(throwing.stats().size, 0);
  assert.equal(throwing.stats().disposals, 2);
});
