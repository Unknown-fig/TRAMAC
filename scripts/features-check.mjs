import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import {
  challengeFor,
  challengeFromSearch,
  describeTune,
  shareUrlFor,
} from "../src/challenge.js";
import {
  decodeGhost,
  deltaAtDistance,
  encodeGhost,
  formatDelta,
  medalFor,
  medalTargets,
  nextMedalFor,
  rankStandings,
} from "../src/lap-data.js";
import { createReplayBuffer } from "../src/replay.js";
import { CAR_COLLIDER, obbContact } from "../src/collision.js";
import { DEFAULT_LAYOUT, LAYOUTS } from "../src/track.js";

const failures = [];
const results = {};
function check(name, value, detail) {
  results[name] = Boolean(value);
  if (!value) failures.push(detail ?? name);
}

// ---------------------------------------------------------------- pure data

const CAR_IDS = [
  "f26",
  "f25",
  "lmdh",
  "bmw",
  "amg",
  "porsche",
  "ferrari",
  "supercar",
  "electricgt",
  "muscle",
  "omni",
  "coupe",
];
// The complete 24-round 2026 calendar in calendar order: the five original
// venues first, then the nineteen added circuits, each normalised to its
// official lap length.
const EXPECTED_LAYOUT_IDS = [
  "monza",
  "monaco",
  "silverstone",
  "spa",
  "interlagos",
  "melbourne",
  "shanghai",
  "suzuka",
  "bahrain",
  "jeddah",
  "miami",
  "montreal",
  "barcelona",
  "austria",
  "hungaroring",
  "zandvoort",
  "madrid",
  "baku",
  "singapore",
  "austin",
  "mexico",
  "vegas",
  "qatar",
  "abudhabi",
];
const CIRCUIT_SPECS = {
  monza: { length: 5793, surface: "DRY" },
  monaco: { length: 3337, surface: "STREET" },
  silverstone: { length: 5891, surface: "DRY" },
  spa: { length: 7004, surface: "DRY" },
  interlagos: { length: 4309, surface: "DRY" },
  melbourne: { length: 5278, surface: "PARK" },
  shanghai: { length: 5451, surface: "DRY" },
  suzuka: { length: 5807, surface: "DRY" },
  bahrain: { length: 5412, surface: "DRY" },
  jeddah: { length: 6174, surface: "STREET" },
  miami: { length: 5412, surface: "DRY" },
  montreal: { length: 4361, surface: "PARK" },
  barcelona: { length: 4657, surface: "DRY" },
  austria: { length: 4318, surface: "DRY" },
  hungaroring: { length: 4381, surface: "DRY" },
  zandvoort: { length: 4259, surface: "DRY" },
  madrid: { length: 5474, surface: "DRY" },
  baku: { length: 6003, surface: "STREET" },
  singapore: { length: 4940, surface: "STREET" },
  austin: { length: 5513, surface: "DRY" },
  mexico: { length: 4304, surface: "DRY" },
  vegas: { length: 6201, surface: "STREET" },
  qatar: { length: 5419, surface: "DRY" },
  abudhabi: { length: 5281, surface: "DRY" },
};
const layoutEntries = Object.entries(LAYOUTS);
const layoutIds = layoutEntries.map(([id]) => id);
const expectedOrder = EXPECTED_LAYOUT_IDS.join(",");
const layoutGeometry = layoutEntries.map(([id, layout]) => {
  const N = layout.segments;
  const pts = [];
  for (let i = 0; i < N; i += 1) pts.push(layout.pathAt(i / N));
  let length = 0;
  let minSegment = Infinity;
  let maxSegment = 0;
  for (let i = 0; i < N; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % N];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    length += d;
    minSegment = Math.min(minSegment, d);
    maxSegment = Math.max(maxSegment, d);
  }
  // createTrack() derives each tangent from the two neighbouring samples, so a
  // run of duplicate samples (zero-length segments) yields a zero tangent and
  // collapses anything offset from that normal onto the racing line.
  let minTangent = Infinity;
  for (let i = 0; i < N; i += 1) {
    const prev = pts[(i - 1 + N) % N];
    const next = pts[(i + 1) % N];
    minTangent = Math.min(minTangent, Math.hypot(next.x - prev.x, next.z - prev.z));
  }
  const gap = Math.ceil(N * 0.12);
  let minSep = Infinity;
  for (let i = 0; i < N; i += 1) {
    for (let j = i + gap; j < N; j += 1) {
      if (N - (j - i) < gap) continue;
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
      if (d < minSep) minSep = d;
    }
  }
  let minRadius = Infinity;
  for (let i = 0; i < N; i += 1) {
    const a = pts[(i - 3 + N) % N];
    const b = pts[i];
    const c = pts[(i + 3) % N];
    const ab = Math.hypot(b.x - a.x, b.z - a.z);
    const bc = Math.hypot(c.x - b.x, c.z - b.z);
    const ca = Math.hypot(a.x - c.x, a.z - c.z);
    const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    const radius = cross > 1e-9 ? (ab * bc * ca) / (2 * cross) : Infinity;
    if (radius < minRadius) minRadius = radius;
  }
  const p0 = layout.pathAt(0);
  const p1 = layout.pathAt(1);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 64; i += 1) {
    const y = layout.elevationAt(i / 64);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return {
    id,
    length,
    closed: Math.hypot(p1.x - p0.x, p1.z - p0.z),
    minSep,
    minRadius,
    elevationRange: maxY - minY,
    minSegment,
    maxSegment,
    minTangent,
  };
});

// Trackside furniture (barriers, pit wall, tyre walls, ad boards, gantry and
// bridge posts, flags, marshal huts, pit building, timing tower, grandstands,
// pit lane) is placed by offsetting from one segment's normal. On a winding
// lap that point can land on another part of the road, so audit every
// structure against the whole centreline. Mirrors createTrack()'s geometry
// math in pure Node; before the arc-length fix collapsed grandstands sat on
// the racing line at the start of several circuits.
function tracksideIssues(layout) {
  const HALF = 7;
  const BARRIER = HALF + 4.4;
  const N = layout.segments;
  const points = [];
  const tangents = [];
  for (let i = 0; i < N; i += 1) {
    const path = layout.pathAt(i / N);
    points.push({ x: path.x, z: path.z });
  }
  for (let i = 0; i < N; i += 1) {
    const prev = points[(i - 1 + N) % N];
    const next = points[(i + 1) % N];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    tangents.push({ x: dx / len, z: dz / len });
  }
  const cum = new Float32Array(N + 1);
  for (let i = 0; i < N; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % N];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const length = cum[N];
  const pitSide = layout.pitSide ?? -1;
  const standsSide = -pitSide;
  const ringPoint = (i, offset) => {
    const idx = ((i % N) + N) % N;
    const p = points[idx];
    const t = tangents[idx];
    return { x: p.x + t.z * offset, z: p.z - t.x * offset };
  };
  const nearest = (x, z) => {
    let best = Infinity;
    let bi = 0;
    let bt = 0;
    for (let i = 0; i < N; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % N];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const t = Math.max(
        0,
        Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz || 1))
      );
      const dx = x - (a.x + abx * t);
      const dz = z - (a.z + abz * t);
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        bi = i;
        bt = t;
      }
    }
    return { index: bi, distance: Math.sqrt(best), s: cum[bi] + bt * (cum[bi + 1] - cum[bi]) };
  };
  const sdist = (s1, s2) => {
    const d = Math.abs(s1 - s2) % length;
    return Math.min(d, length - d);
  };
  // Nearest road point that is not the stretch that owns the structure.
  const roadHit = (x, z, ownerS, exclude) => {
    const hit = nearest(x, z);
    return sdist(hit.s, ownerS) < exclude ? null : hit;
  };
  const circularDistance = (a, b) => {
    const d = Math.abs(a - b) % N;
    return Math.min(d, N - d);
  };
  const issues = [];
  const pitSegments = 200 / (length / N);
  const pitI1 = Math.round(pitSegments * 0.47);
  const pitI0 = -Math.round(pitSegments * 0.53);

  // Offset ring walls: sample four extra points along every segment.
  const checkWall = (label, i0, i1, off) => {
    let worst = null;
    for (let i = i0; i <= i1; i += 1) {
      const a = ringPoint(i, off);
      const b = ringPoint(i + 1, off);
      const ownerS = cum[((i % N) + N) % N];
      for (let k = 0; k <= 4; k += 1) {
        const f = k / 4;
        const hit = roadHit(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, ownerS, 25);
        if (hit && hit.distance < HALF + 0.5 && (!worst || hit.distance < worst.distance)) {
          worst = { i, distance: hit.distance, index: hit.index };
        }
      }
    }
    if (worst) {
      issues.push(
        `${label}: road hit at seg ${worst.i} (${worst.distance.toFixed(1)} m, idx ${worst.index})`
      );
    }
  };
  for (const side of [-1, 1]) {
    if (side !== pitSide) checkWall(`barrier side ${side}`, 0, N, side * BARRIER);
    else checkWall(`barrier pit gap ${side}`, pitI1, N + pitI0, side * BARRIER);
  }
  checkWall("pitWall", pitI0, pitI1, pitSide * (HALF + 2.7));
  const zone = (from, to) => [Math.round(N * from), Math.round(N * to)];
  const tyreZones = [
    [...zone(0.061, 0.096), 1],
    [...zone(0.271, 0.307), -1],
    [...zone(0.425, 0.457), 1],
    [...zone(0.589, 0.621), -1],
    [...zone(0.768, 0.798), 1],
    [...zone(0.902, 0.93), -1],
  ];
  for (const [a, b, side] of tyreZones) {
    checkWall(`tyreWall ${a}-${b} side ${side}`, a, b, side * (HALF + 2.6));
  }

  // Ad boards: 5.8 m wide x 0.14 m thick, centred on the barrier top.
  const adStep = Math.max(18, Math.round(N * 0.0464));
  for (let i = 3; i < N; i += adStep) {
    for (const side of [-1, 1]) {
      if (side === pitSide && (i < pitI1 || i > N + pitI0)) continue;
      const p = ringPoint(i, side * (BARRIER + 0.3));
      const nx = tangents[i].z;
      const nz = -tangents[i].x;
      let hitWorst = null;
      for (const along of [-2.9, 0, 2.9]) {
        for (const thick of [-0.07, 0.07]) {
          const hit = roadHit(
            p.x + tangents[i].x * along + nx * thick,
            p.z + tangents[i].z * along + nz * thick,
            cum[i],
            15
          );
          if (hit && hit.distance < HALF + 0.2 && (!hitWorst || hit.distance < hitWorst.distance)) {
            hitWorst = hit;
          }
        }
      }
      if (hitWorst) {
        issues.push(
          `adBoard seg ${i} side ${side}: ${hitWorst.distance.toFixed(1)} m from road (idx ${hitWorst.index})`
        );
      }
    }
  }

  // Start gantry posts, sponsor bridge posts and start-line flag poles.
  const postHit = (label, x, z, ownerS, radius) => {
    const hit = roadHit(x, z, ownerS, 15);
    if (hit && hit.distance < HALF - radius) {
      issues.push(`${label}: ${hit.distance.toFixed(1)} m from road (idx ${hit.index})`);
    }
  };
  const bridgeIndex = Math.round(N * 0.414);
  for (const side of [-1, 1]) {
    const gantry = ringPoint(0, side * (HALF + 1.3));
    postHit(`gantry post side ${side}`, gantry.x, gantry.z, cum[0], 0);
    const bridge = ringPoint(bridgeIndex, side * (HALF + 4.9));
    postHit(`bridge post side ${side}`, bridge.x, bridge.z, cum[bridgeIndex], 0);
    const flag = ringPoint(6, side * (HALF + 6.2));
    postHit(`start flag side ${side}`, flag.x, flag.z, cum[6], 0);
  }

  // Marshal huts (2.0 x 2.2 m) placed just outside the barrier.
  const grandstandDefs = [
    { index: Math.round(N * 0.0214), rows: 6, lengthZ: 74, offset: 9 },
    { index: Math.round(N * 0.3821), rows: 4, lengthZ: 46, offset: 9 },
    { index: Math.round(N * 0.9018), rows: 5, lengthZ: 56, offset: 10 },
  ];
  const nearGrandstand = (i, radius) =>
    grandstandDefs.some((stand) => circularDistance(i, stand.index) < radius);
  const marshalStart = Math.round(N * 0.079);
  const marshalStep = Math.max(30, Math.round(N * 0.093));
  for (let i = marshalStart; i < N; i += marshalStep) {
    for (const side of [-1, 1]) {
      if (side === pitSide && (i < pitI1 + 8 || i > N + pitI0 - 8)) continue;
      if (side === standsSide && nearGrandstand(i, Math.round(N * 0.045))) continue;
      const p = ringPoint(i, side * (BARRIER + 3.2));
      const hit = roadHit(p.x, p.z, cum[i], 15);
      if (hit && hit.distance < HALF + 1.2) {
        issues.push(`marshal hut seg ${i} side ${side}: ${hit.distance.toFixed(1)} m (idx ${hit.index})`);
      }
    }
  }

  // Pit lane ribbon edges must not run across another stretch of road.
  let pitWorst = null;
  for (let i = pitI0; i <= pitI1; i += 1) {
    for (const off of [HALF + 3.4, HALF + 11.5]) {
      const p = ringPoint(i, pitSide * off);
      const hit = roadHit(p.x, p.z, cum[((i % N) + N) % N], 25);
      if (hit && hit.distance < HALF && (!pitWorst || hit.distance < pitWorst.distance)) {
        pitWorst = { i, off, ...hit };
      }
    }
  }
  if (pitWorst) {
    issues.push(
      `pit lane ribbon seg ${pitWorst.i} off ${pitWorst.off}: ${pitWorst.distance.toFixed(1)} m from road (idx ${pitWorst.index})`
    );
  }

  // Rotated rectangle footprint: sample a grid and return the closest point to
  // a non-owner stretch of road.
  const footprintWorst = (cx, cz, ry, x0, x1, z0, z1, ownerS, exclude) => {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    let worst = null;
    for (let a = 0; a <= 12; a += 1) {
      for (let b = 0; b <= 16; b += 1) {
        const lx = x0 + ((x1 - x0) * a) / 12;
        const lz = z0 + ((z1 - z0) * b) / 16;
        const hit = roadHit(cx + lx * c + lz * s, cz - lx * s + lz * c, ownerS, exclude);
        if (hit && (!worst || hit.distance < worst.distance)) {
          worst = { distance: hit.distance, index: hit.index };
        }
      }
    }
    return worst;
  };

  // Pit building (74 x 10 m shell), roof overhang and timing tower.
  const startHeading = Math.atan2(tangents[0].x, tangents[0].z);
  const pitCentre = ringPoint(0, pitSide * (HALF + 20));
  const pitRy = startHeading + (pitSide === 1 ? Math.PI : 0);
  const shell = footprintWorst(pitCentre.x, pitCentre.z, pitRy, -10.8, 0.8, -38, 38, 0, 0);
  if (shell && shell.distance < HALF + 1) {
    issues.push(`pit building: ${shell.distance.toFixed(1)} m from road (idx ${shell.index})`);
  }
  const tower = footprintWorst(pitCentre.x, pitCentre.z, pitRy, -9.5, -2.5, 18.5, 29.5, 0, 0);
  if (tower && tower.distance < HALF + 1) {
    issues.push(`timing tower: ${tower.distance.toFixed(1)} m from road (idx ${tower.index})`);
  }

  // Grandstands: tiers plus roof, checked against every non-owner stretch.
  for (const st of grandstandDefs) {
    const sp = ringPoint(st.index, standsSide * (HALF + st.offset));
    const sry = Math.atan2(tangents[st.index].x, tangents[st.index].z) + (standsSide === 1 ? 0 : Math.PI);
    const c = Math.cos(sry);
    const s = Math.sin(sry);
    const x0 = -1.3;
    const x1 = 1.5 + st.rows * 2.6 + 1.3;
    const z0 = -(st.lengthZ + 2) / 2;
    const z1 = (st.lengthZ + 2) / 2;
    let worst = null;
    for (let a = 0; a <= 16; a += 1) {
      for (let b = 0; b <= 24; b += 1) {
        const lx = x0 + ((x1 - x0) * a) / 16;
        const lz = z0 + ((z1 - z0) * b) / 24;
        const hit = nearest(sp.x + lx * c + lz * s, sp.z - lx * s + lz * c);
        if (hit.distance < HALF + 1 && sdist(hit.s, cum[st.index]) > 20) {
          if (!worst || hit.distance < worst.distance) worst = hit;
        }
      }
    }
    if (worst) {
      issues.push(
        `grandstand seg ${st.index}: ${worst.distance.toFixed(1)} m from road at idx ${worst.index}`
      );
    }
  }

  return issues;
}
const layoutTrackside = layoutEntries.map(([id, layout]) => ({
  id,
  issues: tracksideIssues(layout),
}));
check(
  "circuits",
  DEFAULT_LAYOUT === "monza" &&
    layoutIds.join(",") === expectedOrder &&
    layoutEntries.length === 24 &&
    Object.keys(CIRCUIT_SPECS).length === 24 &&
    layoutEntries.every(([id, layout]) => {
      const spec = CIRCUIT_SPECS[id];
      return (
        Boolean(spec) &&
        layout.id === id &&
        layout.length === spec.length &&
        layout.surface === spec.surface &&
        layout.spec.includes(`${(spec.length / 1000).toFixed(2)} km`) &&
        layout.spec.toLowerCase().includes(spec.surface.toLowerCase()) &&
        layout.name.length >= 3 &&
        layout.label.length >= 6 &&
        /^[A-Z]{3,6}$/.test(layout.abbr) &&
        [1, -1].includes(layout.pitSide)
      );
    }) &&
    new Set(layoutEntries.map(([, layout]) => layout.abbr)).size === 24 &&
    new Set(layoutEntries.map(([, layout]) => layout.name)).size === 24 &&
    layoutGeometry.every(
      (g) =>
        Math.abs(g.length - CIRCUIT_SPECS[g.id].length) / CIRCUIT_SPECS[g.id].length < 0.002 &&
        g.closed < 0.01 &&
        // Arc-length sampling must be uniform: no duplicate samples, no
        // collapsed tangents (both were zero on runs of up to ~190 segments).
        g.minSegment > 0.5 * (g.length / LAYOUTS[g.id].segments) &&
        g.maxSegment / g.minSegment < 1.5 &&
        g.minTangent > 1 &&
        // Shanghai's inner spiral brings two sections to ~125 m, still eight
        // times the road + gravel + barrier envelope.
        g.minSep > 110 &&
        g.minRadius > 20
    ) &&
    layoutGeometry.find((g) => g.id === "spa").elevationRange > 25 &&
    layoutGeometry.find((g) => g.id === "monza").elevationRange < 10 &&
    layoutGeometry.find((g) => g.id === "austria").elevationRange > 25
);
check(
  "tracksideClearance",
  layoutTrackside.every((entry) => entry.issues.length === 0),
  `tracksideClearance: ${JSON.stringify(layoutTrackside.filter((entry) => entry.issues.length))}`
);

const pools = { layouts: ["monza", "monaco"], cars: ["f26", "lmdh"] };
const defaultLayouts = new Set();
// 400 consecutive days is enough for every seeded circuit to come up at least
// once, so a circuit missing from the daily pool fails this check.
for (let i = 0; i < 400; i += 1) {
  defaultLayouts.add(challengeFor("daily", new Date(2026, 0, 1 + i)).layoutId);
}
check(
  "challengeCircuits",
  [...defaultLayouts].sort().join(",") === layoutIds.slice().sort().join(",") &&
    !defaultLayouts.has("oval")
);
const dailyA = challengeFor("daily", "2026-12-14", pools);
const dailyB = challengeFor("daily", "2026-12-14", pools);
check(
  "challengeDeterministic",
  JSON.stringify(dailyA) === JSON.stringify(dailyB) &&
    dailyA.id === "daily-2026-12-14" &&
    dailyA.laps === 3 &&
    dailyA.layoutId &&
    dailyA.carId
);
check(
  "challengeSeeded",
  challengeFor("daily", "2026-12-15", pools).id !== dailyA.id &&
    challengeFor("weekly", "2026-W51", pools).kind === "weekly"
);
check(
  "challengeTune",
  describeTune(dailyA.tune).includes("PWR") &&
    dailyA.tune.power >= 0.8 &&
    dailyA.tune.power <= 1.3
);
const shareUrl = shareUrlFor(
  { href: "https://example.com/tarmac/?daily=2026-12-01#card" },
  dailyA
);
check(
  "challengeShareUrl",
  shareUrl.includes("daily=2026-12-14") &&
    !shareUrl.includes("2026-12-01") &&
    !shareUrl.includes("#card")
);
check(
  "challengeSearch",
  challengeFromSearch("?daily=2026-12-14", pools)?.id === dailyA.id &&
    challengeFromSearch("?weekly=2026-W51", pools)?.id === "weekly-2026-W51" &&
    challengeFromSearch("", pools) === null
);

const targets = medalTargets(80);
check(
  "medalTargets",
  targets.gold < targets.silver &&
    targets.silver < targets.bronze &&
    medalFor(80, targets) === "gold" &&
    medalFor(85, targets) === "silver" &&
    medalFor(95, targets) === "bronze" &&
    medalFor(120, targets) === null &&
    nextMedalFor(null, targets) === "gold" &&
    nextMedalFor(85, targets) === "gold" &&
    nextMedalFor(95, targets) === "silver" &&
    formatDelta(-1.234) === "-1.234"
);

const ghostSamples = [
  [0, 0, 1, 2, 0],
  [1, 20, 3, 4, 0.1],
  [2, 40, 5, 6, 0.2],
  [3, 60, 7, 8, 0.3],
];
const ghost = decodeGhost(encodeGhost({ time: 3, carId: "f26", layoutId: "monza", samples: ghostSamples }));
check(
  "ghostRoundTrip",
  ghost?.time === 3 &&
    ghost.samples.length === 4 &&
    Math.abs(deltaAtDistance(ghost.samples, 20, 1.5) - 0.5) < 1e-6 &&
    deltaAtDistance(ghost.samples, 999, 1.5) === 1.5 - 3
);
check("ghostRejectsBadPayload", decodeGhost("not json") === null && decodeGhost("{\"v\":1}") === null);

const replay = createReplayBuffer({ hz: 10, limit: 5 });
for (let i = 0; i < 6; i += 1) {
  replay.record(0.1, { x: i, y: 0, z: 0, heading: 0, speed: 30 });
}
const pose = replay.poseAt(0.25);
check(
  "replayInterpolation",
  replay.frames.length >= 5 &&
    replay.duration > 0.4 &&
    pose &&
    pose.x > 1 &&
    pose.x < 3 &&
    replay.poseAt(999).x === replay.frames.at(-1).x
);

const standings = rankStandings([
  { name: "B", distance: 90, finishTime: null },
  { name: "A", distance: 80, finishTime: null },
  { name: "C", distance: 100, finishTime: 12.5 },
  { name: "D", distance: 100, finishTime: 11.9 },
]);
check(
  "standings",
  standings.map((entry) => entry.name).join(",") === "D,C,B,A"
);

// Oriented-box car contact: separated boxes return null, overlapping boxes
// return the shortest push (normal from b towards a) plus a finite contact point.
const boxAt = (x, z, heading = 0) => ({ x, z, heading });
const center = boxAt(0, 0);
check(
  "obbContactSeparated",
  obbContact(center, boxAt(0, 6)) === null &&
    obbContact(center, boxAt(2.2, 0)) === null &&
    obbContact(center, boxAt(0, -CAR_COLLIDER.halfLength * 2 - 0.05)) === null
);
const rearEnd = obbContact(center, boxAt(0, 4.4));
const sideRub = obbContact(center, boxAt(1.7, 0));
const flipped = obbContact(boxAt(0, 4.4), center);
check(
  "obbContactNormals",
  rearEnd &&
    Math.abs(rearEnd.depth - (CAR_COLLIDER.halfLength * 2 - 4.4)) < 1e-6 &&
    Math.abs(rearEnd.nx) < 1e-6 &&
    Math.abs(rearEnd.nz + 1) < 1e-6 &&
    sideRub &&
    Math.abs(sideRub.depth - (CAR_COLLIDER.halfWidth * 2 - 1.7)) < 1e-6 &&
    Math.abs(sideRub.nx + 1) < 1e-6 &&
    Math.abs(sideRub.nz) < 1e-6 &&
    flipped &&
    Math.abs(flipped.depth - rearEnd.depth) < 1e-6 &&
    Math.abs(flipped.nx + rearEnd.nx) < 1e-6 &&
    Math.abs(flipped.nz + rearEnd.nz) < 1e-6
);
// A 90-degree-rotated car (length along x) touching a sideways car at x=3.2
// overlaps 2.42 + 1.0 - 3.2 = 0.22 m and must be pushed towards -x.
const rotated = obbContact(boxAt(0, 0, Math.PI / 2), boxAt(3.2, 0, 0));
check(
  "obbContactRotated",
  rotated &&
    Math.abs(rotated.depth - 0.22) < 1e-6 &&
    Math.abs(rotated.nx + 1) < 1e-6 &&
    Math.abs(rotated.nz) < 1e-6 &&
    Number.isFinite(rotated.cx) &&
    Number.isFinite(rotated.cz) &&
    rotated.cx > -CAR_COLLIDER.halfLength &&
    rotated.cx < 3.2
);

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
const requiredIds = [
  "mode-badge",
  "difficulty-badge",
  "difficulty-toggle",
  "track-label",
  "circuit-name",
  "circuit-spec",
  "lap-total",
  "position",
  "delta-label",
  "medals",
  "mode-toggle",
  "challenges-button",
  "challenge-modal",
  "challenge-grid",
  "pause-replay",
  "pause-photo",
  "results",
  "results-stats",
  "results-list",
  "results-again",
  "results-garage",
  "results-card-button",
  "results-copy-button",
  "replay-ui",
  "replay-scrub",
  "photo-ui",
  "photo-shot",
  "share-modal",
  "share-canvas",
  "damage",
  "damage-fill",
  "damage-value",
  "damage-vignette",
  "hud-phone",
  "hud-phone-dot",
  "hud-phone-label",
  "pause-phone",
  "phone-connect-label",
  "phone-new-code",
];
check(
  "markup",
  requiredIds.every((id) => html.includes(`id="${id}"`)) &&
    html.includes('data-medal="gold"') &&
    html.includes('data-mode="race"') &&
    ["easy", "moderate", "hard"].every((id) =>
      html.includes(`data-difficulty="${id}"`)
    ) &&
    html.includes("Autodromo Nazionale Monza") &&
    !html.includes("Tarmadrome") &&
    !html.includes("TARMADROME")
);
check(
  "styles",
  [
    ".medals",
    ".challenge-grid",
    ".results-card",
    ".replay-bar",
    ".photo-toolbar",
    ".share-card",
    ".damage-row",
    ".damage-row.retired",
    ".damage-track",
    ".damage-value",
    ".result-row.retired",
    ".difficulty-toggle",
    ".badge.difficulty",
    ".hud-phone",
    ".phone-start:disabled",
  ].every((selector) => css.includes(selector))
);

// The damage HUD, phone pill and 3-up pause tools are part of the collision /
// phone-controller feature set. The controls modal must sit at body level so
// it can open over the pause screen without inheriting overlay styles.
const pauseToolsMarkup = html.slice(
  html.indexOf('<div class="pause-tools">'),
  html.indexOf('class="pause-actions"')
);
const modalIndex = html.indexOf('id="controls-modal"');
const modalTagStart = modalIndex === -1 ? -1 : html.lastIndexOf("<div", modalIndex);
const markupBeforeModal = modalTagStart === -1 ? "" : html.slice(0, modalTagStart);
const openDivsBeforeModal = (markupBeforeModal.match(/<div\b/gi) ?? []).length;
const closeDivsBeforeModal = (markupBeforeModal.match(/<\/div>/gi) ?? []).length;
check(
  "collisionUiMarkup",
  ["pause-replay", "pause-photo", "pause-phone"].every((id) =>
    pauseToolsMarkup.includes(`id="${id}"`)
  ) &&
    (pauseToolsMarkup.match(/<button/g) ?? []).length === 3 &&
    modalIndex !== -1 &&
    openDivsBeforeModal === closeDivsBeforeModal &&
    modalIndex < html.indexOf('<script type="module"')
);
check(
  "damageStyles",
  css.includes("#damage-vignette") &&
    css.includes(".damage-row.warn") &&
    css.includes(".damage-row.critical") &&
    css.includes(".hud-phone i.online") &&
    css.includes("body.racing .hud-phone") &&
    /\.pause-tools\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(css)
);

// ---------------------------------------------------------------- browser

const executablePath = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].find((path) => existsSync(path));
if (!executablePath) {
  console.error("edge not found");
  process.exit(1);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
});
page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));

try {
  await page.goto("http://localhost:5173/", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page.waitForTimeout(700);

  const boot = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    garageMode: window.__tarmac.garageMode,
    targets: window.__tarmac.medals.targets,
    medals: Array.from(document.querySelectorAll("#medals [data-medal]")).map((row) => ({
      medal: row.dataset.medal,
      time: row.querySelector("b")?.textContent,
    })),
    badge: document.getElementById("mode-badge").textContent,
    label: document.getElementById("start-label").textContent,
    daily: window.__tarmac.daily(),
    weekly: window.__tarmac.weekly(),
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
    difficulty: window.__tarmac.difficulty,
    difficulties: window.__tarmac.difficulties,
    difficultyBadge: document.getElementById("difficulty-badge").textContent,
    difficultyHidden: document.getElementById("difficulty-badge").hidden,
    difficultyButtons: Array.from(
      document.querySelectorAll("#difficulty-toggle [data-difficulty]")
    ).map((button) => ({
      id: button.dataset.difficulty,
      active: button.classList.contains("active"),
      pressed: button.getAttribute("aria-pressed"),
      disabled: button.disabled,
    })),
    circuitName: document.getElementById("circuit-name").textContent,
    circuitSpec: document.getElementById("circuit-spec").textContent,
    trackLabel: document.getElementById("track-label").textContent,
    layoutButtons: Array.from(
      document.querySelectorAll("#layout-picker [data-layout]")
    ).map((button) => button.dataset.layout),
    storedDifficulty: window.localStorage.getItem("tarmac.difficulty"),
  }));
  check(
    "bootHotlap",
    boot.mode === "hotlap" &&
      boot.garageMode === "hotlap" &&
      boot.badge === "PRACTICE" &&
      boot.label === "START ENGINE" &&
      boot.medals.length === 3 &&
      boot.medals.every((row) => /^\d:\d{2}\.\d{3}$/.test(row.time ?? ""))
  );
  check(
    "bootTargets",
    boot.targets.gold < boot.targets.silver &&
      boot.targets.silver < boot.targets.bronze &&
      boot.daily.id.startsWith("daily-") &&
      boot.weekly.id.startsWith("weekly-")
  );
  check(
    "bootCircuits",
    boot.layout === "monza" &&
      boot.layoutButtons.length === 24 &&
      boot.layoutButtons.join(",") === expectedOrder &&
      boot.circuitName === "Autodromo Nazionale Monza" &&
      boot.circuitSpec === "5.79 km · 11 turns · Dry" &&
      boot.trackLabel === "MONZA · DRY"
  );

  // Every circuit is playable from the picker, and no instanced tree, bush or
  // grass tuft sits inside the track / gravel / barrier / pit envelope. The
  // vegetation generators tag their base meshes `veg:*`; reading each instance
  // matrix's translation and measuring it against the whole centreline catches
  // scenery that lands on another section of a winding lap.
  const circuitSweep = [];
  for (const id of EXPECTED_LAYOUT_IDS) {
    await page.click(`#layout-picker [data-layout="${id}"]`);
    await page.waitForFunction((layoutId) => window.__tarmac.track.id === layoutId, id, {
      timeout: 30000,
    });
    circuitSweep.push(
      await page.evaluate(() => {
        const t = window.__tarmac.track;
        let minDistance = Infinity;
        let worst = null;
        const counts = {};
        t.group.traverse((obj) => {
          if (!obj.isInstancedMesh || !obj.name.startsWith("veg:")) return;
          const arr = obj.instanceMatrix.array;
          counts[obj.name] = (counts[obj.name] ?? 0) + obj.count;
          for (let i = 0; i < obj.count; i += 1) {
            const x = arr[i * 16 + 12];
            const z = arr[i * 16 + 14];
            const d = t.nearest(x, z).distance;
            if (d < minDistance) {
              minDistance = d;
              worst = { mesh: obj.name, x: Math.round(x), z: Math.round(z), d: Math.round(d * 10) / 10 };
            }
          }
        });
        // Built-track sanity: every tangent is a unit vector and the mountain
        // ridge rings enclose the whole centreline instead of cutting across it.
        let minSegment = Infinity;
        for (let i = 0; i < t.segments; i += 1) {
          const a = t.points[i];
          const b = t.points[(i + 1) % t.segments];
          minSegment = Math.min(minSegment, Math.hypot(b.x - a.x, b.z - a.z));
        }
        const unitTangents = t.tangents.every(
          (v) => Math.abs(Math.hypot(v.x, v.z) - 1) < 1e-6
        );
        let trackReach = 0;
        for (const p of t.points) trackReach = Math.max(trackReach, Math.hypot(p.x, p.z));
        const ridges = [];
        t.group.traverse((obj) => {
          if (!obj.isMesh || obj.name !== "ridge") return;
          const pos = obj.geometry.getAttribute("position");
          ridges.push(Math.round(Math.hypot(pos.getX(0), pos.getZ(0)) * 10) / 10);
        });
        ridges.sort((a, b) => a - b);
        return {
          id: t.id,
          length: t.length,
          spec: t.spec,
          abbr: t.abbr,
          name: t.name,
          label: t.label,
          surface: t.surface,
          halfWidth: t.halfWidth,
          minDistance: Math.round(minDistance * 100) / 100,
          worst,
          minSegment: Math.round(minSegment * 100) / 100,
          unitTangents,
          trackReach: Math.round(trackReach),
          ridges,
          counts,
          title: document.querySelector(`#layout-picker [data-layout="${t.id}"]`)?.title ?? "",
          nameText: document.getElementById("circuit-name").textContent,
          specText: document.getElementById("circuit-spec").textContent,
          trackLabel: document.getElementById("track-label").textContent,
        };
      })
    );
  }
  check(
    "circuitSweep",
    circuitSweep.length === 24 &&
      circuitSweep.every((entry, index) => {
        const spec = CIRCUIT_SPECS[entry.id];
        return (
          entry.id === EXPECTED_LAYOUT_IDS[index] &&
          spec &&
          Math.abs(entry.length - spec.length) <= spec.length * 0.002 &&
          entry.surface === spec.surface &&
          entry.spec.toLowerCase().includes(spec.surface.toLowerCase()) &&
          entry.nameText === LAYOUTS[entry.id].label &&
          entry.specText === entry.spec &&
          entry.trackLabel === `${entry.name} · ${entry.surface}` &&
          entry.title.includes(entry.label) &&
          entry.abbr.length >= 3 &&
          // Tufts keep the tightest clearance (halfWidth + 15); assert a
          // 14 m margin beyond the road edge for every vegetation instance.
          entry.minDistance >= entry.halfWidth + 14 &&
          entry.unitTangents &&
          entry.minSegment > 2 &&
          // Three ridge rings, each at least 400 m outside the furthest
          // centreline point and spaced 400 m apart (the pre-fix inner ring sat
          // 0-2 m from the track on Spa, Jeddah, Baku and Las Vegas).
          entry.ridges.length === 3 &&
          entry.ridges[0] >= entry.trackReach + 400 &&
          entry.ridges[1] >= entry.ridges[0] + 400 &&
          entry.ridges[2] >= entry.ridges[1] + 400 &&
          ["veg:conifer", "veg:broadleaf", "veg:belt", "veg:bush", "veg:tuft"].every(
            (mesh) => entry.counts[mesh] > 0
          )
        );
      }),
    `circuitSweep: ${JSON.stringify(
      circuitSweep.map(({ counts, ...rest }) => rest)
    )}`
  );
  await page.click('#layout-picker [data-layout="monza"]');
  await page.waitForFunction(() => window.__tarmac.track.id === "monza", null, { timeout: 30000 });
  check(
    "difficultyDefault",
    boot.difficulty === "moderate" &&
      boot.difficulties.join(",") === "easy,moderate,hard" &&
      boot.storedDifficulty === null &&
      boot.difficultyBadge === "MODERATE" &&
      boot.difficultyHidden &&
      boot.difficultyButtons.length === 3 &&
      boot.difficultyButtons.every((button) => button.disabled === false) &&
      boot.difficultyButtons.filter((button) => button.active).map((button) => button.id).join(",") ===
        "moderate" &&
      boot.difficultyButtons.find((button) => button.id === "moderate").pressed === "true"
  );

  await page.click('#mode-toggle [data-mode="race"]');
  const raceMode = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    label: document.getElementById("start-label").textContent,
    stored: window.localStorage.getItem("tarmac.mode"),
    active: document.querySelector('#mode-toggle [data-mode="race"]').classList.contains("active"),
  }));
  check(
    "modeToggle",
    raceMode.mode === "race" &&
      raceMode.label === "START RACE" &&
      raceMode.stored === "race" &&
      raceMode.active
  );
  await page.click('#mode-toggle [data-mode="hotlap"]');

  await page.click('#difficulty-toggle [data-difficulty="easy"]');
  const diffEasy = await page.evaluate(() => ({
    value: window.__tarmac.difficulty,
    snapshot: window.__tarmac.snapshot().difficulty,
    stored: window.localStorage.getItem("tarmac.difficulty"),
    badge: document.getElementById("difficulty-badge").textContent,
    badgeHidden: document.getElementById("difficulty-badge").hidden,
    active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
    pressed: document.querySelector('#difficulty-toggle [data-difficulty="easy"]').getAttribute("aria-pressed"),
    otherPressed: document.querySelector('#difficulty-toggle [data-difficulty="moderate"]').getAttribute("aria-pressed"),
    pressedCount: document.querySelectorAll('#difficulty-toggle [aria-pressed="true"]').length,
  }));
  await page.click('#difficulty-toggle [data-difficulty="moderate"]');
  const diffBack = await page.evaluate(() => ({
    value: window.__tarmac.difficulty,
    stored: window.localStorage.getItem("tarmac.difficulty"),
    badge: document.getElementById("difficulty-badge").textContent,
    active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
  }));
  check(
    "difficultyToggle",
    diffEasy.value === "easy" &&
      diffEasy.snapshot === "easy" &&
      diffEasy.stored === "easy" &&
      diffEasy.badge === "EASY" &&
      diffEasy.badgeHidden &&
      diffEasy.active === "easy" &&
      diffEasy.pressed === "true" &&
      diffEasy.otherPressed === "false" &&
      diffEasy.pressedCount === 1 &&
      diffBack.value === "moderate" &&
      diffBack.stored === "moderate" &&
      diffBack.badge === "MODERATE" &&
      diffBack.active === "moderate"
  );

  const beforeChallenge = await page.evaluate(() => ({
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
  }));

  await page.click("#challenges-button");
  await page.waitForSelector("#challenge-modal:not([hidden])");
  const challengeSheet = await page.evaluate(() => ({
    tiles: document.querySelectorAll(".challenge-tile").length,
    dailyKind: document.querySelector(".challenge-tile.daily .challenge-kind")?.textContent,
    tune: document.querySelector(".challenge-tile.daily .challenge-tune")?.textContent,
    targets: document.querySelectorAll(".challenge-tile.daily .tier").length,
    startButtons: document.querySelectorAll(".challenge-tile .challenge-start").length,
  }));
  check(
    "challengeSheet",
    challengeSheet.tiles >= 2 &&
      challengeSheet.dailyKind === "daily" &&
      challengeSheet.targets === 3 &&
      challengeSheet.startButtons >= 2 &&
      challengeSheet.tune.includes("PWR")
  );

  await page.click(".challenge-tile.daily .challenge-start");
  await page.waitForFunction(() => window.__tarmac.snapshot().mode === "challenge", null, {
    timeout: 15000,
  });
  const challengeState = await page.evaluate(() => ({
    snapshot: window.__tarmac.snapshot(),
    challenge: window.__tarmac.challenge,
    modalHidden: document.getElementById("challenge-modal").hidden,
    badge: document.getElementById("mode-badge").textContent,
    label: document.getElementById("start-label").textContent,
    storedMode: window.localStorage.getItem("tarmac.mode"),
    difficulty: window.__tarmac.difficulty,
    difficultyDisabled: Array.from(
      document.querySelectorAll("#difficulty-toggle button")
    ).every((button) => button.disabled),
    difficultyBadgeHidden: document.getElementById("difficulty-badge").hidden,
  }));
  check(
    "challengeStart",
    challengeState.challenge &&
      challengeState.snapshot.mode === "challenge" &&
      challengeState.snapshot.layout === challengeState.challenge.layoutId &&
      challengeState.snapshot.car === challengeState.challenge.carId &&
      challengeState.modalHidden &&
      challengeState.badge === "DAILY" &&
      challengeState.label === "START CHALLENGE" &&
      challengeState.storedMode === "hotlap" &&
      challengeState.difficulty === "moderate" &&
      challengeState.difficultyDisabled &&
      challengeState.difficultyBadgeHidden
  );

  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.keyboard.down("w");
  await page.waitForTimeout(1800);
  await page.keyboard.up("w");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__tarmac.snapshot().paused, null, { timeout: 15000 });

  await page.click("#pause-replay");
  await page.waitForFunction(() => window.__tarmac.replayActive, null, { timeout: 10000 });
  const replayOpen = await page.evaluate(() => ({
    info: window.__tarmac.replayInfo,
    visible: !document.getElementById("replay-ui").hidden,
    camera: document.getElementById("replay-camera").textContent,
  }));
  check(
    "replayOpen",
    replayOpen.info.frames >= 2 &&
      replayOpen.info.duration > 0 &&
      replayOpen.visible &&
      replayOpen.camera === "CHASE"
  );

  await page.click("#replay-camera");
  const replayCamera = await page.evaluate(() => ({
    button: document.getElementById("replay-camera").textContent,
  }));
  await page.evaluate(() => {
    const scrub = document.getElementById("replay-scrub");
    scrub.value = String(Number(scrub.max) / 2);
    scrub.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const replaySeek = await page.evaluate(() => window.__tarmac.replayInfo);
  check(
    "replayControls",
    replayCamera.button === "TV" &&
      replaySeek.clock > 0 &&
      replaySeek.clock < replaySeek.duration
  );
  await page.click("#replay-exit");
  const replayClosed = await page.evaluate(() => ({
    active: window.__tarmac.replayActive,
    pause: !document.getElementById("pause-view").hidden,
    hidden: document.getElementById("replay-ui").hidden,
  }));
  check("replayExit", !replayClosed.active && replayClosed.pause && replayClosed.hidden);

  await page.click("#pause-photo");
  await page.waitForFunction(() => window.__tarmac.photoActive, null, { timeout: 10000 });
  const photoOpen = await page.evaluate(() => ({
    visible: !document.getElementById("photo-ui").hidden,
    note: document.getElementById("photo-note").textContent,
  }));
  const photoDownload = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.click("#photo-shot");
  const photoFile = await photoDownload;
  const photoDone = await page.evaluate(() => ({
    active: window.__tarmac.photoActive,
    note: document.getElementById("photo-note").textContent,
  }));
  check(
    "photoMode",
    photoOpen.visible &&
      photoOpen.note.includes("ORBIT") &&
      photoDone.active &&
      photoDone.note === "PHOTO SAVED" &&
      photoFile?.suggestedFilename().startsWith("tarmac-")
  );
  await page.click("#photo-exit");
  await page.click("#quit-button");
  await page.waitForFunction(
    () => !window.__tarmac.snapshot().running && !document.getElementById("menu-view").hidden,
    null,
    { timeout: 15000 }
  );
  const challengeExit = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
    badge: document.getElementById("mode-badge").textContent,
  }));
  check(
    "challengeExit",
    challengeExit.mode === "hotlap" &&
      challengeExit.layout === beforeChallenge.layout &&
      challengeExit.car === beforeChallenge.car &&
      challengeExit.badge === "PRACTICE"
  );

  await page.click('#mode-toggle [data-mode="race"]');
  await page.click("#start-button");
  await page.waitForFunction(
    () => window.__tarmac.snapshot().running && window.__tarmac.snapshot().mode === "race",
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.waitForFunction(
    () =>
      window.__tarmac.rivalEntries.length === 11 &&
      window.__tarmac.rivalEntries.every((entry) => entry.modelStatus === "ready"),
    null,
    { timeout: 120000 }
  );
  await page.waitForTimeout(250);
  const raceHud = await page.evaluate(() => ({
    rivals: window.__tarmac.rivalEntries.length,
    entries: window.__tarmac.rivalEntries.map((entry) => ({
      carId: entry.carId,
      car: entry.car,
      name: entry.name,
      team: entry.team,
      modelStatus: entry.modelStatus,
      pace: entry.pace,
      difficulty: entry.difficulty,
    })),
    playerCar: window.__tarmac.snapshot().car,
    position: document.getElementById("position").textContent,
    hidden: document.getElementById("position").hidden,
    lapTotal: document.getElementById("lap-total").textContent,
    badge: document.getElementById("mode-badge").textContent,
    difficultyBadge: document.getElementById("difficulty-badge").textContent,
    difficultyHidden: document.getElementById("difficulty-badge").hidden,
    difficultyClass: document.getElementById("difficulty-badge").className,
    difficultyActive: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
    difficultyDisabled: Array.from(
      document.querySelectorAll("#difficulty-toggle button")
    ).every((button) => button.disabled),
  }));
  check(
    "raceGrid",
    raceHud.rivals === 11 &&
      raceHud.entries.every((entry) => entry.modelStatus === "ready") &&
      /^P\d+ \/ 12$/.test(raceHud.position) &&
      !raceHud.hidden &&
      raceHud.badge === "RACE" &&
      raceHud.lapTotal.includes("3") &&
      raceHud.difficultyBadge === "MODERATE" &&
      !raceHud.difficultyHidden &&
      /difficulty moderate/.test(raceHud.difficultyClass) &&
      raceHud.difficultyActive === "moderate" &&
      raceHud.difficultyDisabled
  );
  const rivalCarIds = raceHud.entries.map((entry) => entry.carId);
  check(
    "raceRivalsOfficial",
    raceHud.rivals === 11 &&
      rivalCarIds.length === 11 &&
      new Set(rivalCarIds).size === 11 &&
      rivalCarIds.every((id) => CAR_IDS.includes(id) && id !== raceHud.playerCar) &&
      !rivalCarIds.includes(raceHud.playerCar) &&
      raceHud.entries.every(
        (entry) =>
          entry.difficulty === "moderate" &&
          entry.modelStatus === "ready" &&
          typeof entry.car === "string" &&
          entry.car.length > 0 &&
          entry.name.length > 0 &&
          entry.team.length > 0 &&
          Number.isFinite(entry.pace)
      ) &&
      raceHud.entries.every(
        (entry, index, list) => index === 0 || list[index - 1].pace > entry.pace
      ) &&
      raceHud.entries[0].pace === 0.97
  );

  // Car-to-car clash: armRivalClash puts a faster player right behind a slower
  // rival. Poll every animation frame inside the page so the transient FX and
  // damage HUD are captured on the first frame the hit lands.
  const clash = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const t = window.__tarmac;
        const pre = t.armRivalClash();
        const baseStats = { ...t.stats };
        let frames = 0;
        let maxSparks = 0;
        let maxSmoke = 0;
        const started = performance.now();

        function readHud() {
          const row = document.getElementById("damage");
          const fill = document.getElementById("damage-fill");
          const value = document.getElementById("damage-value");
          const vignette = document.getElementById("damage-vignette");
          return {
            rowHidden: row.hidden,
            value: value.textContent,
            fillWidth: fill.style.width,
            fillColor: getComputedStyle(fill).backgroundColor,
            vignette: Number(vignette.style.opacity),
            warn: row.classList.contains("warn"),
            critical: row.classList.contains("critical"),
          };
        }

        function poll() {
          frames += 1;
          const fx = t.fx;
          maxSparks = Math.max(maxSparks, fx.sparks);
          maxSmoke = Math.max(maxSmoke, fx.smoke);
          const damage = t.damage;
          if (damage > 0) {
            const entries = t.rivalEntries;
            const rival = entries[0];
            const snap = t.snapshot();
            resolve({
              pre,
              baseStats,
              frames,
              maxSparks,
              maxSmoke,
              captured: {
                damage,
                rivalDamage: rival?.damage ?? 0,
                entriesDamage: entries.map((entry) => entry.damage),
                rival: {
                  x: rival?.x,
                  z: rival?.z,
                  speed: rival?.speed,
                  heading: rival?.heading,
                },
                handling: t.handling,
                snapshot: { damage: snap.damage, handling: snap.handling },
                player: { x: t.carState.x, z: t.carState.z, speed: t.carState.speed },
                hud: readHud(),
                fx: { sparks: fx.sparks, smoke: fx.smoke },
              },
            });
            return;
          }
          if (performance.now() - started > 5000) {
            reject(new Error("rival clash did not register damage within 5s"));
            return;
          }
          requestAnimationFrame(poll);
        }
        requestAnimationFrame(poll);
      })
  );

  const clashDamage = clash.captured.damage;
  const clashRounded = Math.round(clashDamage);
  const clashWear = Math.min(1, Math.max(0, clashDamage / 100));
  const damageLoss = { power: 0.24, grip: 0.22, brakes: 0.2, steering: 0.18 };
  const handlingFormula = Object.entries(damageLoss).every(
    ([key, loss]) =>
      Math.abs(clash.captured.handling[key] - clash.baseStats[key] * (1 - loss * clashWear)) < 1e-9
  );
  const handlingLower = Object.keys(damageLoss).every(
    (key) => clash.captured.handling[key] < clash.baseStats[key]
  );
  const separation = Math.hypot(
    clash.captured.player.x - clash.captured.rival.x,
    clash.captured.player.z - clash.captured.rival.z
  );
  const expectedDamageColor =
    clashRounded >= 65
      ? "rgb(255, 74, 66)"
      : clashRounded >= 30
        ? "rgb(255, 179, 71)"
        : "rgb(61, 220, 132)";
  const expectedVignette =
    clashRounded <= 0 ? 0 : Math.min(0.9, 0.16 + (clashRounded / 100) * 0.74);

  check(
    "raceClashPreState",
    clash.pre &&
      clash.pre.damage === 0 &&
      clash.pre.rivalDamage === 0 &&
      clash.pre.damages.player === 0 &&
      clash.pre.damages.rival === 0 &&
      clash.pre.playerSpeed === 30 &&
      clash.pre.rivalSpeed === 12 &&
      clash.pre.speeds.player === 30 &&
      clash.pre.speeds.rival === 12 &&
      clash.pre.gap > 4 &&
      Number.isFinite(clash.pre.positions.player.x) &&
      Number.isFinite(clash.pre.positions.rival.x)
  );
  check(
    "raceClashDamage",
    clashDamage > 5 &&
      clashDamage < 100 &&
      clash.captured.rivalDamage > 0.05 &&
      clash.captured.rivalDamage < 1 &&
      clash.captured.entriesDamage.length === 11 &&
      clash.captured.entriesDamage[0] === clash.captured.rivalDamage &&
      clash.captured.entriesDamage.slice(1).every((value) => value === 0) &&
      Number.isFinite(clash.captured.rival.x) &&
      Number.isFinite(clash.captured.rival.z)
  );
  check(
    "raceClashReaction",
    separation >= 4.4 &&
      clash.captured.player.speed < clash.pre.playerSpeed - 2 &&
      clash.captured.rival.speed > clash.pre.rivalSpeed + 3 &&
      Math.abs(clash.captured.rival.heading - clash.pre.positions.rival.heading) > 1e-4
  );
  check(
    "raceClashHandling",
    handlingFormula &&
      handlingLower &&
      clash.captured.snapshot.damage === clashDamage &&
      JSON.stringify(clash.captured.snapshot.handling) ===
        JSON.stringify(clash.captured.handling)
  );
  check(
    "raceClashHud",
    !clash.captured.hud.rowHidden &&
      clash.captured.hud.value === `${clashRounded}%` &&
      clash.captured.hud.fillWidth === `${clashRounded}%` &&
      clash.captured.hud.fillColor === expectedDamageColor &&
      Math.abs(clash.captured.hud.vignette - expectedVignette) < 0.011 &&
      clash.captured.hud.warn === (clashRounded >= 30 && clashRounded < 65) &&
      clash.captured.hud.critical === (clashRounded >= 65)
  );
  check(
    "raceClashFx",
    clash.captured.fx.sparks > 0 &&
      clash.captured.fx.smoke > 0 &&
      clash.maxSparks > 0 &&
      clash.maxSmoke > 0
  );

  const clashReset = await page.evaluate(() => {
    const t = window.__tarmac;
    t.startEngine();
    const mode = t.snapshot().mode;
    const running = t.snapshot().running;
    const reset = {
      damage: t.damage,
      handling: t.handling,
      stats: t.stats,
      fx: t.fx,
      rivalDamages: t.rivalEntries.map((entry) => entry.damage),
      snapshot: t.snapshot(),
      hud: {
        value: document.getElementById("damage-value").textContent,
        fillWidth: document.getElementById("damage-fill").style.width,
        vignette: document.getElementById("damage-vignette").style.opacity,
      },
    };
    t.skipCountdown();
    return { mode, running, reset };
  });
  check(
    "raceClashReset",
    clashReset.mode === "race" &&
      clashReset.running &&
      clashReset.reset.damage === 0 &&
      clashReset.reset.snapshot.damage === 0 &&
      clashReset.reset.rivalDamages.length === 11 &&
      clashReset.reset.rivalDamages.every((value) => value === 0) &&
      JSON.stringify(clashReset.reset.handling) === JSON.stringify(clashReset.reset.stats) &&
      JSON.stringify(clashReset.reset.snapshot.handling) === JSON.stringify(clashReset.reset.stats) &&
      clashReset.reset.fx.sparks === 0 &&
      clashReset.reset.fx.smoke === 0 &&
      clashReset.reset.hud.value === "0%" &&
      clashReset.reset.hud.fillWidth === "0%" &&
      clashReset.reset.hud.vignette === "0"
  );

  // 100% damage retires the car: throttle is ignored, brakes bring it to a stop
  // without reversing, and the race ends with a DNF classification.
  await page.keyboard.down("w");
  const retire = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const t = window.__tarmac;
        const index = 6;
        t.parkAt(index);
        const tan = t.track.tangents[index];
        const heading = Math.atan2(tan.x, tan.z);
        const speed = 38;
        t.carState.heading = heading;
        t.carState.vx = tan.x * speed;
        t.carState.vz = tan.z * speed;
        t.carState.speed = speed;
        t.carState.vF = speed;
        t.carState.vR = 0;
        const damage = t.setDamage(100);
        const immediate = {
          damage,
          retired: t.retired,
          snapshot: t.snapshot(),
          damageValue: document.getElementById("damage-value").textContent,
          damageClasses: document.getElementById("damage").className,
          fillColor: getComputedStyle(document.getElementById("damage-fill")).backgroundColor,
          fillInline: document.getElementById("damage-fill").style.backgroundColor,
        };
        const samples = [];
        const started = performance.now();
        function poll() {
          const snap = t.snapshot();
          samples.push({
            speed: snap.speed,
            vF: t.carState.vF,
            retired: snap.retired,
            raceFinished: snap.raceFinished,
            damage: snap.damage,
            position: snap.position,
            raceClock: snap.raceClock,
          });
          if (t.resultsVisible) {
            const rows = Array.from(document.querySelectorAll("#results-list .result-row"));
            const lastRow = rows.at(-1);
            resolve({
              immediate,
              samples,
              final: {
                speed: snap.speed,
                vF: t.carState.vF,
                retired: snap.retired,
                raceFinished: snap.raceFinished,
                position: snap.position,
                running: snap.running,
                paused: snap.paused,
                damage: snap.damage,
              },
              results: {
                eyebrow: document.getElementById("results-eyebrow").textContent,
                title: document.getElementById("results-title").textContent,
                subtitle: document.getElementById("results-subtitle").textContent,
                rows: rows.length,
                playerRows: document.querySelectorAll("#results-list .result-row.player").length,
                retiredRows: document.querySelectorAll("#results-list .result-row.retired").length,
                lastRowText: lastRow?.textContent ?? "",
                lastRowClass: lastRow?.className ?? "",
                stats: Array.from(document.querySelectorAll("#results-stats .result-stat")).map(
                  (item) => item.textContent
                ),
                shareHidden: document.getElementById("results-share-row").hidden,
              },
            });
            return;
          }
          if (performance.now() - started > 20000) {
            reject(new Error("retired car did not finish within 20s"));
            return;
          }
          requestAnimationFrame(poll);
        }
        requestAnimationFrame(poll);
      })
  );
  await page.keyboard.up("w");
  check(
    "retireTrigger",
    retire.immediate.damage === 100 &&
      retire.immediate.retired &&
      retire.immediate.snapshot.retired &&
      retire.immediate.snapshot.damage === 100 &&
      retire.immediate.damageValue === "RETIRED" &&
      retire.immediate.damageClasses.includes("critical") &&
      retire.immediate.damageClasses.includes("retired") &&
      retire.immediate.fillInline === "rgb(255, 74, 66)",
    `retireTrigger: ${JSON.stringify(retire.immediate)}`
  );
  const retireSpeeds = retire.samples.map((sample) => sample.speed);
  check(
    "retireStopsCar",
    retire.samples.length >= 2 &&
      retire.samples[0].speed > 20 &&
      retire.samples[0].retired === true &&
      retireSpeeds.every((speed, i) => i === 0 || speed <= retireSpeeds[i - 1] + 0.05) &&
      retireSpeeds.some((speed) => speed < 12) &&
      retireSpeeds.at(-1) < 0.45 &&
      retire.samples.every((sample) => sample.vF > -0.75 && sample.raceClock >= 0) &&
      retire.final.speed < 0.45 &&
      retire.final.vF > -0.6 &&
      retire.final.retired &&
      retire.final.raceFinished &&
      retire.final.paused &&
      retire.final.position === 12
  );
  check(
    "retireResults",
    retire.results.eyebrow === "RETIRED · RACE OVER" &&
      retire.results.title === "DNF" &&
      retire.results.subtitle.includes("DAMAGE 100%") &&
      retire.results.subtitle.includes("MODERATE") &&
      retire.results.rows === 12 &&
      retire.results.playerRows === 1 &&
      retire.results.retiredRows === 1 &&
      retire.results.lastRowClass.includes("player") &&
      retire.results.lastRowClass.includes("retired") &&
      retire.results.lastRowText.includes("P12") &&
      retire.results.lastRowText.includes("DNF") &&
      retire.results.lastRowText.includes("TARMAC · RETIRED") &&
      retire.results.stats.length === 4 &&
      retire.results.stats.some((text) => text.includes("YOUR TIME") && text.includes("DNF")) &&
      retire.results.stats.some(
        (text) =>
          text.includes("FIELD") && text.includes("12 CARS") && text.includes("MODERATE")
      ) &&
      retire.results.stats.some((text) => text.includes("MEDAL") && text.includes("—")) &&
      !retire.results.shareHidden
  );

  await page.click("#results-garage");
  await page.waitForFunction(
    () => !window.__tarmac.snapshot().running && !document.getElementById("menu-view").hidden,
    null,
    { timeout: 15000 }
  );

  // Three difficulty modes: selecting one persists, locks once the race starts,
  // and scales every rival's target pace from easy through moderate to hard.
  const difficultyRuns = [];
  for (const id of ["easy", "moderate", "hard"]) {
    await page.click(`#difficulty-toggle [data-difficulty="${id}"]`);
    const garage = await page.evaluate(() => ({
      value: window.__tarmac.difficulty,
      snapshot: window.__tarmac.snapshot().difficulty,
      stored: window.localStorage.getItem("tarmac.difficulty"),
      active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
      pressed: Array.from(
        document.querySelectorAll("#difficulty-toggle [data-difficulty]")
      )
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.dataset.difficulty),
      disabled: Array.from(
        document.querySelectorAll("#difficulty-toggle button")
      ).some((button) => button.disabled),
      badge: document.getElementById("difficulty-badge").textContent,
    }));
    await page.click("#start-button");
    await page.waitForFunction(
      () =>
        window.__tarmac.snapshot().running && window.__tarmac.snapshot().mode === "race",
      null,
      { timeout: 15000 }
    );
    const running = await page.evaluate(() => {
      const t = window.__tarmac;
      const other = t.difficulty === "hard" ? "easy" : "hard";
      const before = t.difficulty;
      const locked = t.setDifficulty(other);
      const entries = t.rivalEntries;
      return {
        value: t.difficulty,
        snapshot: t.snapshot().difficulty,
        badge: document.getElementById("difficulty-badge").textContent,
        badgeHidden: document.getElementById("difficulty-badge").hidden,
        badgeClass: document.getElementById("difficulty-badge").className,
        disabled: Array.from(
          document.querySelectorAll("#difficulty-toggle button")
        ).every((button) => button.disabled),
        active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
        locked: locked === false && t.difficulty === before,
        count: entries.length,
        entriesDifficulty: entries.every((entry) => entry.difficulty === before),
        paces: entries.map((entry) => entry.pace),
      };
    });
    await page.evaluate(() => window.__tarmac.quitToMenu());
    await page.waitForFunction(() => !window.__tarmac.snapshot().running, null, {
      timeout: 15000,
    });
    difficultyRuns.push({ id, garage, running });
  }
  await page.click('#difficulty-toggle [data-difficulty="moderate"]');
  const DIFFICULTY_SPECS = [
    ["easy", 0.88, 0.009],
    ["moderate", 0.97, 0.008],
    ["hard", 1.035, 0.006],
  ];
  check(
    "difficultyScaling",
    difficultyRuns.length === 3 &&
      difficultyRuns.every((run, index) => {
        const [id, base, step] = DIFFICULTY_SPECS[index];
        const paces = run.running.paces;
        return (
          run.id === id &&
          run.garage.value === id &&
          run.garage.snapshot === id &&
          run.garage.stored === id &&
          run.garage.active === id &&
          run.garage.pressed.join(",") === id &&
          run.garage.disabled === false &&
          run.garage.badge === id.toUpperCase() &&
          run.running.value === id &&
          run.running.snapshot === id &&
          run.running.badge === id.toUpperCase() &&
          !run.running.badgeHidden &&
          run.running.badgeClass.includes(`difficulty ${id}`) &&
          run.running.disabled &&
          run.running.active === id &&
          run.running.locked &&
          run.running.count === 11 &&
          run.running.entriesDifficulty &&
          paces.length === 11 &&
          Math.abs(paces[0] - base) < 1e-9 &&
          paces.every((pace, i) => Math.abs(pace - (base - step * i)) < 1e-9)
        );
      }) &&
      difficultyRuns[0].running.paces.every(
        (pace, i) =>
          pace < difficultyRuns[1].running.paces[i] &&
          difficultyRuns[1].running.paces[i] < difficultyRuns[2].running.paces[i]
      )
  );

  // Switching the player's car in race mode rebuilds the field from the other
  // eleven official bodies, so the new player car is excluded and the old one
  // joins the grid.
  const beforeCar = await page.evaluate(() => window.__tarmac.snapshot().car);
  await page.click('[data-car="bmw"]');
  await page.waitForFunction(
    (prev) =>
      window.__tarmac.snapshot().car === "bmw" &&
      window.__tarmac.snapshot().car !== prev &&
      window.__tarmac.modelStatus !== "loading",
    beforeCar,
    { timeout: 90000 }
  );
  await page.click("#start-button");
  await page.waitForFunction(() => window.__tarmac.snapshot().running, null, {
    timeout: 15000,
  });
  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.waitForFunction(
    () =>
      window.__tarmac.rivalEntries.length === 11 &&
      window.__tarmac.rivalEntries.every((entry) => entry.modelStatus === "ready"),
    null,
    { timeout: 120000 }
  );
  const swapField = await page.evaluate(() => ({
    car: window.__tarmac.snapshot().car,
    modelStatus: window.__tarmac.modelStatus,
    carIds: window.__tarmac.rivalEntries.map((entry) => entry.carId),
    statuses: window.__tarmac.rivalEntries.map((entry) => entry.modelStatus),
    difficulty: window.__tarmac.difficulty,
    badge: document.getElementById("difficulty-badge").textContent,
  }));
  check(
    "raceCarSwap",
    beforeCar === "f26" &&
      swapField.car === "bmw" &&
      swapField.modelStatus === "ready" &&
      swapField.carIds.length === 11 &&
      new Set(swapField.carIds).size === 11 &&
      !swapField.carIds.includes("bmw") &&
      swapField.carIds.includes(beforeCar) &&
      swapField.statuses.every((status) => status === "ready") &&
      swapField.difficulty === "moderate" &&
      swapField.badge === "MODERATE"
  );

  await page.evaluate(() => window.__tarmac.finishRace());
  await page.waitForFunction(() => window.__tarmac.resultsVisible, null, { timeout: 15000 });
  const raceResult = await page.evaluate(() => ({
    eyebrow: document.getElementById("results-eyebrow").textContent,
    title: document.getElementById("results-title").textContent,
    rows: document.querySelectorAll("#results-list .result-row").length,
    playerRows: document.querySelectorAll("#results-list .result-row.player").length,
    retiredRows: document.querySelectorAll("#results-list .result-row.retired").length,
    stats: document.querySelectorAll("#results-stats .result-stat").length,
    shareHidden: document.getElementById("results-share-row").hidden,
    retired: window.__tarmac.snapshot().retired,
  }));
  check(
    "raceResults",
    raceResult.eyebrow === "RACE COMPLETE" &&
      /^P(?:[1-9]|1[0-2])$/.test(raceResult.title) &&
      raceResult.rows === 12 &&
      raceResult.playerRows === 1 &&
      raceResult.retiredRows === 0 &&
      raceResult.stats === 4 &&
      !raceResult.shareHidden &&
      raceResult.retired === false
  );

  await page.click("#results-card-button");
  await page.waitForSelector("#share-modal:not([hidden])");
  const card = await page.evaluate(() => {
    const canvas = document.getElementById("share-canvas");
    const pixel = canvas.getContext("2d").getImageData(2, 2, 1, 1).data;
    return {
      width: canvas.width,
      height: canvas.height,
      alpha: pixel[3],
      data: canvas.toDataURL("image/png").length,
    };
  });
  const shareDownload = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.click("#share-download");
  const shareFile = await shareDownload;
  check(
    "shareCard",
    card.width === 1200 &&
      card.height === 630 &&
      card.alpha === 255 &&
      card.data > 5000 &&
      shareFile?.suggestedFilename().endsWith(".png")
  );
  await page.click("#share-close");
  await page.click("#results-garage");
  await page.waitForFunction(() => !document.getElementById("menu-view").hidden, null, {
    timeout: 15000,
  });

  // Ghost + medal round trip in hotlap.
  await page.click('#mode-toggle [data-mode="hotlap"]');
  const syntheticTime = await page.evaluate(() => {
    const t = window.__tarmac.track;
    const car = window.__tarmac.snapshot().car;
    const n = 120;
    const samples = [];
    for (let i = 0; i <= n; i += 1) {
      const index = Math.min(t.segments - 1, Math.round((t.segments * i) / n));
      const point = t.points[index];
      const tangent = t.tangents[index];
      samples.push([
        Number((i * 0.7).toFixed(3)),
        Number(((t.length * i) / n).toFixed(1)),
        point.x,
        point.z,
        Math.atan2(tangent.x, tangent.z),
      ]);
    }
    window.localStorage.setItem(
      `tarmac.ghost.hotlap.${t.id}.${car}`,
      JSON.stringify({ v: 1, time: n * 0.7, car, layout: t.id, samples })
    );
    return n * 0.7;
  });
  await page.click("#start-button");
  await page.waitForFunction(() => window.__tarmac.snapshot().running, null, { timeout: 15000 });
  const ghostLoaded = await page.evaluate(() => window.__tarmac.ghostInfo);
  check(
    "ghostLoaded",
    ghostLoaded &&
      Math.abs(ghostLoaded.time - syntheticTime) < 0.01 &&
      ghostLoaded.samples === 121
  );

  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.__tarmac.snapshot().progress > 12, null, {
    timeout: 90000,
  });
  const ghostLive = await page.evaluate(() => ({
    visible: window.__tarmac.ghostVisible,
    label: document.getElementById("delta-label").textContent,
    delta: document.getElementById("delta").textContent,
  }));
  await page.keyboard.up("w");
  check(
    "liveDelta",
    ghostLive.visible && ghostLive.label === "LIVE" && /^[+-]\d+\.\d{3}$/.test(ghostLive.delta)
  );

  await page.evaluate(() => window.__tarmac.armLap());
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.__tarmac.snapshot().lap === 2, null, { timeout: 60000 });
  await page.keyboard.up("w");
  const medalState = await page.evaluate(() => ({
    earned: window.__tarmac.medals.earned,
    row: document.querySelector('#medals [data-medal="gold"]').classList.contains("earned"),
    stored: window.localStorage.getItem(`tarmac.medals.${window.__tarmac.track.id}`),
  }));
  check(
    "medalSaved",
    medalState.earned === "gold" && medalState.row && medalState.stored === "gold"
  );

  // Shared challenge link boots straight into the fixed event.
  const sharedDailyKey = await page.evaluate(() => window.__tarmac.daily().key);
  await page.goto(`http://localhost:5173/?daily=${sharedDailyKey}`, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__tarmac?.snapshot().mode === "challenge",
    null,
    { timeout: 30000 }
  );
  const shared = await page.evaluate(() => {
    const daily = window.__tarmac.daily();
    return {
      id: window.__tarmac.challenge?.id,
      layout: window.__tarmac.snapshot().layout,
      car: window.__tarmac.snapshot().car,
      expectedId: daily.id,
      expectedLayout: daily.layoutId,
      expectedCar: daily.carId,
      storedMode: window.localStorage.getItem("tarmac.mode"),
    };
  });
  check(
    "sharedChallenge",
    shared.id === `daily-${sharedDailyKey}` &&
      shared.id === shared.expectedId &&
      shared.layout === shared.expectedLayout &&
      shared.car === shared.expectedCar &&
      shared.storedMode === "hotlap"
  );
} catch (error) {
  failures.push(`script: ${error.stack ?? error.message}`);
}

const ok = failures.length === 0 && errors.length === 0;
console.log(
  JSON.stringify(
    {
      ok,
      results,
      failures,
      errors,
    },
    null,
    2
  )
);
await browser.close();
process.exit(ok ? 0 : 1);
