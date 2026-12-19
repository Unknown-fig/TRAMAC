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
import {
  DEFAULT_TYRE,
  DEFAULT_WEATHER,
  TYRES,
  TYRE_ORDER,
  WEATHERS,
  WEATHER_ORDER,
  bestTyreGripAtWetness,
  conditionFactors,
  formatWeatherGrip,
  tyreFor,
  tyreGripAtWetness,
  tyreStatus,
  weatherFor,
  weatherWearFactor,
  wearGripFactor,
} from "../src/weather.js";
import {
  DEFAULT_DRIVER,
  DEFAULT_HELMET,
  ENGINEER,
  HELMET_PATTERNS,
  HELMET_PATTERN_ORDER,
  HELMET_VISORS,
  HELMET_VISOR_ORDER,
  RIVAL_BY_ID,
  RIVAL_DRIVERS,
  TEAMS,
  TEAM_ORDER,
  drawHelmetCanvas,
  engineerLine,
  helmetHex,
  helmetSvg,
  hexToCss,
  normaliseDriver,
  normaliseHelmet,
  rivalLine,
} from "../src/characters.js";
import {
  CALENDAR,
  CAREER_LAPS,
  CAREER_ROUND_COUNT,
  CAREER_STORAGE_KEY,
  DRIVER_STORAGE_KEY,
  HELMET_STORAGE_KEY,
  POINTS_TABLE,
  acceptContract,
  careerRounds,
  contractOffers,
  contractScore,
  createCareer,
  decodeCareer,
  decodeDriver,
  decodeHelmet,
  formOrder,
  normaliseCareer,
  pointsForPosition,
  rankedStandings,
  recordRound,
  teamObjective,
} from "../src/career.js";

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
  monza: { length: 5793, surface: "ROAD", spec: "5.793 km · 11 turns · Road" },
  monaco: { length: 3337, surface: "STREET", spec: "3.337 km · 19 turns · Street" },
  silverstone: { length: 5891, surface: "ROAD", spec: "5.891 km · 18 turns · Road" },
  spa: { length: 7004, surface: "ROAD", spec: "7.004 km · 19 turns · Road" },
  interlagos: { length: 4309, surface: "ROAD", spec: "4.309 km · 15 turns · Road" },
  melbourne: { length: 5278, surface: "PARK", spec: "5.278 km · 14 turns · Park" },
  shanghai: { length: 5451, surface: "ROAD", spec: "5.451 km · 16 turns · Road" },
  suzuka: { length: 5807, surface: "ROAD", spec: "5.807 km · 18 turns · Road" },
  bahrain: { length: 5412, surface: "ROAD", spec: "5.412 km · 15 turns · Road" },
  jeddah: { length: 6174, surface: "STREET", spec: "6.174 km · 27 turns · Street" },
  miami: { length: 5412, surface: "ROAD", spec: "5.412 km · 19 turns · Road" },
  montreal: { length: 4361, surface: "PARK", spec: "4.361 km · 14 turns · Park" },
  barcelona: { length: 4657, surface: "ROAD", spec: "4.657 km · 14 turns · Road" },
  austria: { length: 4318, surface: "ROAD", spec: "4.318 km · 10 turns · Road" },
  hungaroring: { length: 4381, surface: "ROAD", spec: "4.381 km · 14 turns · Road" },
  zandvoort: { length: 4259, surface: "ROAD", spec: "4.259 km · 14 turns · Road" },
  madrid: { length: 5474, surface: "ROAD", spec: "5.474 km · 22 turns · Road" },
  baku: { length: 6003, surface: "STREET", spec: "6.003 km · 20 turns · Street" },
  singapore: { length: 4940, surface: "STREET", spec: "4.940 km · 19 turns · Street" },
  austin: { length: 5513, surface: "ROAD", spec: "5.513 km · 20 turns · Road" },
  mexico: { length: 4304, surface: "ROAD", spec: "4.304 km · 17 turns · Road" },
  vegas: { length: 6201, surface: "STREET", spec: "6.201 km · 17 turns · Street" },
  qatar: { length: 5419, surface: "ROAD", spec: "5.419 km · 16 turns · Road" },
  abudhabi: { length: 5281, surface: "ROAD", spec: "5.281 km · 16 turns · Road" },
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
        layout.spec === spec.spec &&
        layout.spec.includes(`${(spec.length / 1000).toFixed(3)} km`) &&
        layout.spec.toLowerCase().includes(spec.surface.toLowerCase()) &&
        layout.name.length >= 3 &&
        layout.label.length >= 6 &&
        /^[A-Z]{3,6}$/.test(layout.abbr) &&
        [1, -1].includes(layout.pitSide)
      );
    }) &&
    layoutEntries.filter(([, layout]) => layout.surface === "ROAD").length === 17 &&
    layoutEntries.filter(([, layout]) => layout.surface === "STREET").length === 5 &&
    layoutEntries.filter(([, layout]) => layout.surface === "PARK").length === 2 &&
    new Set(layoutEntries.map(([, layout]) => layout.abbr)).size === 24 &&
    new Set(layoutEntries.map(([, layout]) => layout.name)).size === 24 &&
    layoutGeometry.every(
      (g) =>
        // The raw sketch chords sit at most 0.04% under the official length
        // (they are straight segments sampled off the smooth curve);
        // createTrack() rescales them to the exact official distance, which
        // the browser sweep asserts.
        Math.abs(g.length - CIRCUIT_SPECS[g.id].length) / CIRCUIT_SPECS[g.id].length < 0.0005 &&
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

// ------------------------------------------------------ weather and tyres
// Clear + medium on fresh tyres is the neutral baseline: every multiplier is
// exactly 1 so a fresh profile handles identically to its tuned stats.
const clearMedium = conditionFactors("clear", "medium", 0);
check(
  "weatherDefaults",
  DEFAULT_WEATHER === "clear" &&
    DEFAULT_TYRE === "medium" &&
    WEATHER_ORDER.join(",") === "clear,overcast,light_rain,heavy_rain" &&
    TYRE_ORDER.join(",") === "soft,medium,hard,intermediate,wet" &&
    WEATHER_ORDER.every(
      (id) =>
        WEATHERS[id].id === id &&
        WEATHERS[id].label === WEATHERS[id].label.toUpperCase() &&
        WEATHERS[id].detail.length > 20
    ) &&
    TYRE_ORDER.every(
      (id) =>
        TYRES[id].id === id &&
        TYRES[id].name === TYRES[id].name.toUpperCase() &&
        /^#[0-9a-f]{6}$/i.test(TYRES[id].color) &&
        TYRES[id].detail.length > 20
    ) &&
    weatherFor("nope").id === "clear" &&
    tyreFor("nope").id === "medium" &&
    clearMedium.grip === 1 &&
    clearMedium.power === 1 &&
    clearMedium.brakes === 1 &&
    clearMedium.steering === 1 &&
    Math.abs(clearMedium.gripRatio - 1 / 1.06) < 1e-12 &&
    Math.abs(clearMedium.wearPerLap - 1 / 3) < 1e-12 &&
    formatWeatherGrip(clearMedium.grip) === "100%" &&
    formatWeatherGrip(0.852) === "85%" &&
    formatWeatherGrip(0.936) === "94%"
);
const WEATHER_STEPS = [
  { id: "clear", wetness: 0, rain: 0, gripScale: 1, rivalPace: 1 },
  { id: "overcast", wetness: 0.08, rain: 0, gripScale: 0.985, rivalPace: 0.992 },
  { id: "light_rain", wetness: 0.55, rain: 0.45, gripScale: 0.9, rivalPace: 0.945 },
  { id: "heavy_rain", wetness: 0.95, rain: 1, gripScale: 0.8, rivalPace: 0.88 },
];
check(
  "weatherModel",
  WEATHER_STEPS.every((step, i) => {
    const w = WEATHERS[step.id];
    if (
      w.wetness !== step.wetness ||
      w.rain !== step.rain ||
      w.gripScale !== step.gripScale ||
      w.rivalPace !== step.rivalPace
    ) {
      return false;
    }
    if (i === 0) return true;
    const prev = WEATHERS[WEATHER_STEPS[i - 1].id];
    return (
      w.powerScale <= prev.powerScale &&
      w.brakeScale <= prev.brakeScale &&
      w.steerScale <= prev.steerScale &&
      w.palette.sunIntensity < prev.palette.sunIntensity &&
      w.palette.exposure <= prev.palette.exposure &&
      w.palette.fogNear < prev.palette.fogNear &&
      w.palette.fogFar < prev.palette.fogFar
    );
  }) &&
    WEATHERS.light_rain.powerScale < WEATHERS.clear.powerScale &&
    WEATHERS.heavy_rain.brakeScale < WEATHERS.light_rain.brakeScale
);
// Wet-weather tyres peak at their design wetness; slicks fade smoothly.
const bestTyreAt = (wetness) =>
  TYRE_ORDER.slice().sort(
    (a, b) => tyreGripAtWetness(b, wetness) - tyreGripAtWetness(a, wetness)
  )[0];
check(
  "tyreWetCurves",
  bestTyreAt(WEATHERS.clear.wetness) === "soft" &&
    bestTyreAt(WEATHERS.overcast.wetness) === "soft" &&
    bestTyreAt(WEATHERS.light_rain.wetness) === "intermediate" &&
    bestTyreAt(WEATHERS.heavy_rain.wetness) === "wet" &&
    Math.abs(tyreGripAtWetness("intermediate", 0.55) - TYRES.intermediate.peakGrip) < 1e-12 &&
    Math.abs(tyreGripAtWetness("wet", 0.9) - TYRES.wet.peakGrip) < 1e-12 &&
    Math.abs(bestTyreGripAtWetness(0.55) - 1.04) < 1e-12 &&
    Math.abs(bestTyreGripAtWetness(0.95) - 1.065) < 1e-12 &&
    tyreGripAtWetness("soft", 0) > tyreGripAtWetness("medium", 0) &&
    tyreGripAtWetness("medium", 0) > tyreGripAtWetness("hard", 0) &&
    tyreGripAtWetness("soft", 0.95) < 0.5 &&
    tyreGripAtWetness("intermediate", 0.95) < tyreGripAtWetness("wet", 0.95) &&
    tyreGripAtWetness("intermediate", 0) < tyreGripAtWetness("hard", 0)
);
check(
  "tyreStatus",
  tyreStatus("soft", "clear").label === "OPTIMAL" &&
    tyreStatus("soft", "clear").tone === "optimal" &&
    tyreStatus("medium", "clear").label === "MATCHED" &&
    tyreStatus("medium", "clear").tone === "matched" &&
    tyreStatus("hard", "clear").label === "MATCHED" &&
    tyreStatus("intermediate", "clear").label === "OFF PACE" &&
    tyreStatus("intermediate", "clear").tone === "warn" &&
    tyreStatus("wet", "clear").label === "WRONG TYRE" &&
    tyreStatus("wet", "clear").tone === "bad" &&
    tyreStatus("intermediate", "overcast").label === "OFF PACE" &&
    tyreStatus("wet", "overcast").label === "WRONG TYRE" &&
    tyreStatus("soft", "light_rain").label === "OFF PACE" &&
    tyreStatus("medium", "light_rain").label === "WRONG TYRE" &&
    tyreStatus("hard", "light_rain").label === "WRONG TYRE" &&
    tyreStatus("intermediate", "light_rain").label === "OPTIMAL" &&
    tyreStatus("wet", "light_rain").label === "MATCHED" &&
    tyreStatus("soft", "heavy_rain").label === "WRONG TYRE" &&
    tyreStatus("medium", "heavy_rain").label === "WRONG TYRE" &&
    tyreStatus("hard", "heavy_rain").label === "WRONG TYRE" &&
    tyreStatus("intermediate", "heavy_rain").label === "OFF PACE" &&
    tyreStatus("wet", "heavy_rain").label === "OPTIMAL"
);
const heavyWet = conditionFactors("heavy_rain", "wet", 0);
const lightInter = conditionFactors("light_rain", "intermediate", 0);
const heavySoft = conditionFactors("heavy_rain", "soft", 0);
const clearSoft = conditionFactors("clear", "soft", 0);
const clearHard = conditionFactors("clear", "hard", 0);
check(
  "conditionFactors",
  Math.abs(heavyWet.grip - 0.852) < 1e-12 &&
    Math.abs(heavyWet.power - 0.816) < 1e-12 &&
    Math.abs(heavyWet.brakes - 0.74) < 1e-12 &&
    Math.abs(heavyWet.steering - 0.93) < 1e-12 &&
    heavyWet.gripRatio === 1 &&
    Math.abs(heavyWet.wearPerLap - 0.9 / 2.6) < 1e-12 &&
    Math.abs(lightInter.grip - 0.936) < 1e-12 &&
    Math.abs(lightInter.power - 0.9021) < 1e-12 &&
    Math.abs(lightInter.brakes - 0.86) < 1e-12 &&
    Math.abs(lightInter.steering - 0.97) < 1e-12 &&
    lightInter.gripRatio === 1 &&
    Math.abs(lightInter.wearPerLap - 1 / 2.4) < 1e-12 &&
    // A slick in standing water loses most of its grip and spins up / locks up.
    Math.abs(heavySoft.gripRatio - 0.462832) < 1e-5 &&
    Math.abs(heavySoft.grip - 0.394333) < 1e-5 &&
    Math.abs(heavySoft.power - 0.450073) < 1e-5 &&
    Math.abs(heavySoft.brakes - 0.448846) < 1e-5 &&
    Math.abs(clearSoft.grip - 1.06) < 1e-12 &&
    Math.abs(clearSoft.power - 1.02) < 1e-12 &&
    clearSoft.gripRatio === 1 &&
    Math.abs(clearSoft.wearPerLap - 1 / 1.8) < 1e-12 &&
    Math.abs(clearHard.grip - 0.965) < 1e-12 &&
    Math.abs(clearHard.power - 0.995) < 1e-12 &&
    Math.abs(clearHard.wearPerLap - 1 / 4.8) < 1e-12 &&
    // Wear trims grip only, in a curve that steepens past 60%.
    Math.abs(conditionFactors("clear", "medium", 0.5).grip - 0.92) < 1e-12 &&
    conditionFactors("clear", "medium", 0.5).power === 1 &&
    Math.abs(conditionFactors("clear", "medium", 0.9).grip - 0.82144) < 1e-12
);
check(
  "tyreWearModel",
  wearGripFactor("medium", 0) === 1 &&
    Math.abs(wearGripFactor("soft", 1) - 0.736) < 1e-12 &&
    Math.abs(wearGripFactor("medium", 1) - 0.7888) < 1e-12 &&
    Math.abs(wearGripFactor("hard", 1) - 0.868) < 1e-12 &&
    Math.abs(wearGripFactor("medium", 0.5) - 0.92) < 1e-12 &&
    wearGripFactor("soft", 1) < wearGripFactor("medium", 1) &&
    wearGripFactor("medium", 1) < wearGripFactor("hard", 1) &&
    weatherWearFactor("soft", "clear") === 1 &&
    weatherWearFactor("soft", "overcast") === 1 &&
    weatherWearFactor("soft", "light_rain") === 1.5 &&
    weatherWearFactor("soft", "heavy_rain") === 1.7 &&
    weatherWearFactor("intermediate", "clear") === 2.3 &&
    weatherWearFactor("intermediate", "light_rain") === 1 &&
    weatherWearFactor("intermediate", "heavy_rain") === 1.15 &&
    weatherWearFactor("wet", "clear") === 3 &&
    weatherWearFactor("wet", "light_rain") === 1.15 &&
    weatherWearFactor("wet", "heavy_rain") === 0.9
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
// Conditions are drawn after the tune so the original layout/car/setup picks
// are unchanged. Wet events fit the matching tyre; dry events rotate slicks.
const weatherChallenges = [];
for (let i = 0; i < 60; i += 1) {
  weatherChallenges.push(challengeFor("daily", new Date(2026, 0, 1 + i)));
}
check(
  "challengeWeather",
  weatherChallenges.every(
    (c) =>
      WEATHER_ORDER.includes(c.weatherId) &&
      TYRE_ORDER.includes(c.tyreId) &&
      (c.weatherId === "light_rain"
        ? c.tyreId === "intermediate"
        : c.weatherId === "heavy_rain"
          ? c.tyreId === "wet"
          : ["soft", "medium", "hard"].includes(c.tyreId))
  ) &&
    new Set(weatherChallenges.map((c) => c.weatherId)).size === 4 &&
    new Set(weatherChallenges.map((c) => c.tyreId)).size === 5 &&
    dailyA.layoutId === "monza" &&
    dailyA.carId === "f26" &&
    dailyA.tune.power === 0.92 &&
    dailyA.tune.grip === 1.06 &&
    dailyA.tune.brakes === 0.98 &&
    dailyA.tune.steering === 0.98 &&
    dailyA.weatherId === "clear" &&
    dailyA.tyreId === "soft"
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

// ----------------------------------------------------- characters and career
const normalisedDefault = normaliseHelmet(DEFAULT_HELMET);
check(
  "characterHelmetModel",
  hexToCss(0xe10600) === "#e10600" &&
    hexToCss(0x00aaff) === "#00aaff" &&
    helmetHex("#abc") === 0xaabbcc &&
    helmetHex("#00AAFF") === 0x00aaff &&
    helmetHex("0x123456") === 0x123456 &&
    helmetHex("nope") === 0x111317 &&
    HELMET_PATTERN_ORDER.join(",") === "stripes,split,chevron,band,solid" &&
    HELMET_PATTERN_ORDER.every(
      (id) =>
        HELMET_PATTERNS[id]?.id === id &&
        HELMET_PATTERNS[id].label === id.toUpperCase() &&
        HELMET_PATTERNS[id].blurb.length > 10
    ) &&
    HELMET_VISOR_ORDER.join(",") === "smoke,gold,mirror,blue,red" &&
    HELMET_VISOR_ORDER.every(
      (id) =>
        HELMET_VISORS[id]?.id === id &&
        /^#[0-9a-f]{6}$/i.test(HELMET_VISORS[id].css) &&
        Number.isInteger(HELMET_VISORS[id].color)
    ) &&
    JSON.stringify(normalisedDefault) === JSON.stringify(DEFAULT_HELMET) &&
    DEFAULT_HELMET.pattern === "stripes" &&
    DEFAULT_HELMET.visor === "smoke" &&
    JSON.stringify(
      normaliseHelmet({
        paint: "#00aaff",
        secondary: "bogus",
        accent: 0x111111,
        pattern: "nope",
        visor: "nope",
      })
    ) ===
      JSON.stringify({
        paint: 0x00aaff,
        secondary: DEFAULT_HELMET.secondary,
        accent: 0x111111,
        pattern: "stripes",
        visor: "smoke",
      }) &&
    JSON.stringify(normaliseDriver({})) ===
      JSON.stringify({ name: "YOU", number: 7, helmet: DEFAULT_HELMET }) &&
    DEFAULT_DRIVER.name === "YOU" &&
    DEFAULT_DRIVER.number === 7 &&
    normaliseDriver(" bob ").name === "BOB" &&
    normaliseDriver({ name: "  ace  ", number: 44 }).name === "ACE" &&
    normaliseDriver({ name: "abcdefghijklmnop", number: 44 }).name ===
      "ABCDEFGHIJKLMN" &&
    normaliseDriver({ name: "x", number: 0 }).number === 1 &&
    normaliseDriver({ name: "x", number: 150 }).number === 99 &&
    normaliseDriver({ name: "x", number: "abc" }).number === 7 &&
    normaliseDriver({ name: "x", number: "44" }).number === 44
);
const helmetSvgs = [];
let helmetSvgOk = true;
for (const pattern of HELMET_PATTERN_ORDER) {
  for (const visor of HELMET_VISOR_ORDER) {
    const helmet = { ...DEFAULT_HELMET, pattern, visor };
    const svg = helmetSvg(helmet, { size: 40 });
    helmetSvgs.push(svg);
    const h = normaliseHelmet(helmet);
    if (
      !svg.startsWith("<svg ") ||
      !svg.endsWith("</svg>") ||
      !svg.includes('viewBox="0 0 64 64"') ||
      !svg.includes('width="40"') ||
      !svg.includes(`fill="${hexToCss(h.paint)}"`) ||
      !svg.includes(`fill="${HELMET_VISORS[visor].css}"`) ||
      svg.includes("id=") ||
      svg.includes("<clipPath") ||
      !svg.includes('role="img"') ||
      !svg.includes('aria-label="Driver helmet"')
    ) {
      helmetSvgOk = false;
    }
  }
}
const patternSvgs = HELMET_PATTERN_ORDER.map((pattern) =>
  helmetSvg({ ...DEFAULT_HELMET, pattern })
);
check(
  "characterHelmetSvg",
  helmetSvgOk &&
    new Set(patternSvgs).size === HELMET_PATTERN_ORDER.length &&
    new Set(helmetSvgs).size === HELMET_PATTERN_ORDER.length * HELMET_VISOR_ORDER.length &&
    helmetSvg(DEFAULT_HELMET, { decorative: true }).includes('aria-hidden="true"') &&
    !helmetSvg(DEFAULT_HELMET, { decorative: true }).includes('role="img"') &&
    helmetSvg(DEFAULT_HELMET, { label: 'A "quote" <x>', size: 8 }).includes(
      'aria-label="A &quot;quote&quot; &lt;x&gt;"'
    ) &&
    helmetSvg(DEFAULT_HELMET, { size: 8 }).includes('width="12"') &&
    RIVAL_DRIVERS.every((driver) => {
      const svg = helmetSvg(driver.helmet, { decorative: true });
      return (
        svg.includes('aria-hidden="true"') &&
        svg.includes(`fill="${hexToCss(driver.helmet.paint)}"`) &&
        svg.includes(`fill="${HELMET_VISORS[driver.helmet.visor].css}"`)
      );
    })
);
const canvasCalls = [];
const canvasStub = {
  fillStyle: "",
  strokeStyle: "",
  lineWidth: 0,
  lineCap: "",
  save() {
    canvasCalls.push("save");
  },
  restore() {
    canvasCalls.push("restore");
  },
  translate(x, y) {
    canvasCalls.push(["translate", x, y]);
  },
  scale(x, y) {
    canvasCalls.push(["scale", x, y]);
  },
  beginPath() {},
  closePath() {},
  ellipse() {},
  fill() {
    canvasCalls.push(["fill", this.fillStyle]);
  },
  stroke() {},
  fillRect(...args) {
    canvasCalls.push(["fillRect", ...args, this.fillStyle]);
  },
  moveTo() {},
  lineTo() {},
  quadraticCurveTo() {},
  bezierCurveTo() {},
};
drawHelmetCanvas(
  canvasStub,
  { ...DEFAULT_HELMET, pattern: "chevron", visor: "gold" },
  100,
  80,
  64
);
let drawNullOk = true;
try {
  drawHelmetCanvas(null, DEFAULT_HELMET, 0, 0, 64);
} catch {
  drawNullOk = false;
}
const canvasFills = canvasCalls.filter((call) => Array.isArray(call) && call[0] === "fill");
check(
  "characterHelmetCanvas",
  drawNullOk &&
    canvasCalls.filter((call) => call === "save").length === 1 &&
    canvasCalls.filter((call) => call === "restore").length === 1 &&
    canvasCalls.some(
      (call) =>
        Array.isArray(call) &&
        call[0] === "translate" &&
        call[1] === 100 - 32 &&
        call[2] === 80 - 32
    ) &&
    canvasCalls.some(
      (call) => Array.isArray(call) && call[0] === "scale" && call[1] === 1 && call[2] === 1
    ) &&
    canvasFills.some((call) => call[1] === hexToCss(DEFAULT_HELMET.paint)) &&
    canvasFills.some((call) => call[1] === hexToCss(DEFAULT_HELMET.secondary)) &&
    canvasFills.some((call) => call[1] === hexToCss(DEFAULT_HELMET.accent)) &&
    canvasFills.some((call) => call[1] === HELMET_VISORS.gold.css)
);
check(
  "characterTeamsRivals",
  TEAM_ORDER.length === 11 &&
    TEAM_ORDER.every(
      (id, index) =>
        TEAMS[id]?.id === id &&
        TEAMS[id].name === id.toUpperCase() &&
        /^#[0-9a-f]{6}$/i.test(TEAMS[id].css) &&
        Number.isInteger(TEAMS[id].color) &&
        TEAMS[id].blurb.length > 20 &&
        TEAMS[id].objective.points > 0 &&
        TEAMS[id].objective.label.includes(String(TEAMS[id].objective.points)) &&
        (index === 0 ||
          TEAM_ORDER[index - 1] === id ||
          TEAMS[TEAM_ORDER[index - 1]].requiredScore > TEAMS[id].requiredScore)
    ) &&
    TEAMS.arrow.requiredScore === 0 &&
    RIVAL_DRIVERS.length === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.id)).size === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.name)).size === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.number)).size === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.teamId)).size === 11 &&
    RIVAL_DRIVERS.every(
      (driver) =>
        driver.team === TEAMS[driver.teamId].name &&
        driver.teamColor === TEAMS[driver.teamId].color &&
        driver.tier === TEAMS[driver.teamId].tier &&
        driver.country.length === 3 &&
        driver.bio.length > 20 &&
        driver.personality.length > 2 &&
        driver.rivalry >= 0 &&
        driver.rivalry <= 100 &&
        Array.isArray(driver.taunt) &&
        driver.taunt.length >= 2 &&
        Array.isArray(driver.radio) &&
        driver.radio.length >= 2 &&
        HELMET_PATTERNS[driver.helmet.pattern]?.id === driver.helmet.pattern &&
        HELMET_VISORS[driver.helmet.visor]?.id === driver.helmet.visor &&
        RIVAL_BY_ID[driver.id] === driver
    ) &&
    Object.keys(RIVAL_BY_ID).length === 11 &&
    RIVAL_DRIVERS.map((driver) => driver.teamId).sort().join(",") ===
      [...TEAM_ORDER].sort().join(",")
);
const ENGINEER_EVENTS = [
  "lights",
  "go",
  "contact",
  "wall",
  "offtrack",
  "lap",
  "finalLap",
  "position",
  "wear",
  "weather",
  "finish",
  "retire",
];
const RIVAL_EVENTS = [
  "go",
  "contact",
  "pass",
  "win",
  "lose",
  "finish",
  "retire",
  "taunt",
  "radio",
  "general",
  "unknown",
];
const cleanLine = (line) =>
  typeof line === "string" &&
  line.length > 8 &&
  !/[{}]/.test(line) &&
  !/undefined|NaN/.test(line) &&
  line === line.replace(/\s+/g, " ").trim();
check(
  "characterRadioLines",
  ENGINEER.id === "engineer" &&
    ENGINEER.name === "MAYA CHEN" &&
    ENGINEER.role === "RACE ENGINEER" &&
    ENGINEER_EVENTS.every((event) =>
      cleanLine(
        engineerLine(event, {
          name: "ACE TURBO",
          lap: 2,
          total: 3,
          time: "1:02.345",
          position: 4,
          gap: "+0.8S",
          wear: "62%",
          weather: "LIGHT RAIN",
          count: 3,
        })
      )
    ) &&
    engineerLine("lights", { name: "ACE TURBO", lap: 1, total: 3 }) ===
      "ACE TURBO, all systems green. Lights out shortly, target a clean launch." &&
    engineerLine("go", { name: "ACE TURBO", lap: 1, total: 3 }) ===
      "Go go go! Good launch, keep your nose clean into turn one." &&
    engineerLine("wear", { wear: 37 }) ===
      "Tyres are at 37% life. Grip is dropping, bring it home smoothly." &&
    engineerLine("position", { position: 2, gap: "+1.2S" }) ===
      "Position gained, now P2. Heads down, gap is +1.2S." &&
    engineerLine("lights", { name: "ACE TURBO", lap: 1, total: 3 }) ===
      engineerLine("lights", { name: "ACE TURBO", lap: 1, total: 3 }) &&
    engineerLine("nonsense", { name: "ACE" }) === engineerLine("lap", { name: "ACE" }) &&
    cleanLine(engineerLine("lap", { lap: 2, total: 3, time: "1:02.345", count: 2 })) &&
    engineerLine("lap", { lap: 2, total: 3, time: "1:02.345", count: 2 }).includes(
      "Lap 2 of 3"
    ) &&
    RIVAL_DRIVERS.every((driver) =>
      RIVAL_EVENTS.every((event) =>
        cleanLine(
          rivalLine(event, driver, {
            player: "ACE TURBO",
            lap: 2,
            position: 3,
            count: 5,
          })
        )
      )
    ) &&
    RIVAL_DRIVERS.every((driver) =>
      driver.taunt.includes(rivalLine("taunt", driver, { player: "ACE", lap: 1 })) &&
      driver.radio.includes(rivalLine("radio", driver, { player: "ACE", lap: 1 }))
    ) &&
    rivalLine("taunt", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }) ===
      "The title stays with AURORA. Enjoy second place." &&
    rivalLine("taunt", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }) ===
      rivalLine("taunt", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }) &&
    rivalLine("pass", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }).length > 8
);

const freshCareer = createCareer({ name: "ace turbo", number: 44 });
check(
  "careerDefaults",
  CAREER_STORAGE_KEY === "tarmac.career" &&
    DRIVER_STORAGE_KEY === "tarmac.driver" &&
    HELMET_STORAGE_KEY === "tarmac.helmet" &&
    CAREER_LAPS === 3 &&
    CAREER_ROUND_COUNT === 24 &&
    CALENDAR.length === 24 &&
    CALENDAR.map((event) => event.layoutId).join(",") ===
      Object.keys(LAYOUTS).join(",") &&
    new Set(CALENDAR.map((event) => event.gp)).size === 24 &&
    CALENDAR.every(
      (event) => event.gp.endsWith("GP") && event.country.length > 2 && event.city.length > 2
    ) &&
    POINTS_TABLE.join(",") === "25,18,15,12,10,8,6,4,2,1" &&
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(pointsForPosition).join(",") ===
      "25,18,15,12,10,8,6,4,2,1,0,0" &&
    pointsForPosition(0) === 0 &&
    pointsForPosition(13) === 0 &&
    careerRounds(1).length === 24 &&
    JSON.stringify(careerRounds(3)) === JSON.stringify(careerRounds(3)) &&
    JSON.stringify(careerRounds(1)) !== JSON.stringify(careerRounds(2)) &&
    careerRounds(1).every(
      (round, index) =>
        round.season === 1 &&
        round.round === index &&
        round.number === index + 1 &&
        round.laps === CAREER_LAPS &&
        round.layoutId === CALENDAR[index].layoutId &&
        round.gp === CALENDAR[index].gp &&
        Boolean(WEATHERS[round.weatherId]) &&
        Boolean(TYRES[round.tyreId])
    ) &&
    careerRounds(1)[0].layoutId === "monza" &&
    careerRounds(1)[0].weatherId === "clear" &&
    careerRounds(1)[0].tyreId === "medium" &&
    freshCareer.driverName === "ACE TURBO" &&
    freshCareer.teamId === "arrow" &&
    freshCareer.season === 1 &&
    freshCareer.round === 0 &&
    freshCareer.points === 0 &&
    freshCareer.wins === 0 &&
    freshCareer.podiums === 0 &&
    freshCareer.championships === 0 &&
    freshCareer.seasonComplete === false &&
    freshCareer.offers.length === 0 &&
    freshCareer.lastSeasonSummary === null &&
    freshCareer.history.length === 0 &&
    freshCareer.seasons.length === 0 &&
    Object.keys(freshCareer.standings).length === 12 &&
    Object.values(freshCareer.standings).every(
      (entry) => entry.points === 0 && entry.wins === 0 && entry.podiums === 0 && entry.starts === 0
    ) &&
    RIVAL_DRIVERS.every((driver) => freshCareer.rivalries[driver.id] === driver.rivalry) &&
    createCareer({ name: "x" }, "aurora").teamId === "aurora" &&
    createCareer({ name: "x" }, "not-a-team").teamId === "arrow" &&
    normaliseCareer({}).teamId === "arrow" &&
    normaliseCareer({ season: -3, round: 99 }).season === 1 &&
    normaliseCareer({ season: -3, round: 99 }).round === 24 &&
    decodeCareer("not json") === null &&
    decodeCareer("[]") === null &&
    decodeCareer(JSON.stringify({ v: 99 })) === null &&
    decodeCareer(null) === null &&
    decodeDriver("not json") === null &&
    decodeDriver("[]") === null &&
    decodeHelmet("not json") === null &&
    decodeHelmet("[1]") === null &&
    JSON.stringify(decodeDriver(JSON.stringify(freshCareerDriver()))) ===
      JSON.stringify(freshCareerDriver()) &&
    decodeDriver(JSON.stringify({ name: "ace", number: 44 })).name === "ACE" &&
    decodeDriver(JSON.stringify({ name: "ace", number: 44 })).number === 44 &&
    decodeHelmet(JSON.stringify({ pattern: "band", visor: "red", paint: "#00aaff" })).pattern ===
      "band" &&
    decodeHelmet(JSON.stringify({ pattern: "band", visor: "red", paint: "#00aaff" })).visor ===
      "red" &&
    decodeHelmet(JSON.stringify({ pattern: "band", visor: "red", paint: "#00aaff" })).paint ===
      0x00aaff &&
    decodeCareer(JSON.stringify(freshCareer))?.driverName === "ACE TURBO"
);
function freshCareerDriver() {
  return {
    name: "ACE",
    number: 44,
    helmet: { ...DEFAULT_HELMET, pattern: "chevron", visor: "gold" },
  };
}

const careerRound1 = recordRound(freshCareer, {
  position: 1,
  contacts: [],
  cleanPasses: [],
  bestLap: 80.5,
  time: 245.1,
  weatherId: "clear",
  tyreId: "medium",
});
const formOne = formOrder(1, 0);
const bumpOut = recordRound(careerRound1, {
  position: 5,
  contacts: [2, 2, 99, -1, "x"],
  cleanPasses: [3],
  bestLap: 0,
  time: 0,
  weatherId: "bogus",
  tyreId: "bogus",
});
const retiredRound = recordRound(careerRound1, {
  position: 12,
  retired: true,
  contacts: [],
  cleanPasses: [],
});
const lastPlace = recordRound(freshCareer, { position: 12 });
let clampedRivalry = createCareer({ name: "x" });
for (let i = 0; i < 8; i += 1) {
  clampedRivalry = recordRound(clampedRivalry, { position: 12, contacts: [0] });
}
check(
  "careerRecordRound",
  careerRound1.round === 1 &&
    careerRound1.points === 25 &&
    careerRound1.wins === 1 &&
    careerRound1.podiums === 1 &&
    careerRound1.starts === 1 &&
    careerRound1.championships === 0 &&
    careerRound1.seasonComplete === false &&
    careerRound1.offers.length === 0 &&
    careerRound1.history.length === 1 &&
    JSON.stringify(careerRound1.history[0]) ===
      JSON.stringify({
        season: 1,
        round: 0,
        layoutId: "monza",
        position: 1,
        points: 25,
        weatherId: "clear",
        tyreId: "medium",
        retired: false,
        bestLap: 80.5,
        time: 245.1,
        teamId: "arrow",
      }) &&
    JSON.stringify(careerRound1.standings.player) ===
      JSON.stringify({ points: 25, wins: 1, podiums: 1, starts: 1 }) &&
    Object.values(careerRound1.standings).reduce((sum, entry) => sum + entry.points, 0) ===
      POINTS_TABLE.reduce((sum, value) => sum + value, 0) &&
    formOne.length === 11 &&
    new Set(formOne).size === 11 &&
    formOne.every((id) => Boolean(RIVAL_BY_ID[id])) &&
    formOne.forEach((id, index) => {
      const expected = pointsForPosition(index + 2);
      if (careerRound1.standings[id].points !== expected) return false;
      if (index === 0 && careerRound1.standings[id].wins !== 0) return false;
      return true;
    }) !== false &&
    formOne.every(
      (id, index) =>
        careerRound1.standings[id].points === pointsForPosition(index + 2) &&
        careerRound1.standings[id].starts === 1
    ) &&
    freshCareer.round === 0 &&
    freshCareer.points === 0 &&
    freshCareer.history.length === 0 &&
    freshCareer.standings.player.points === 0 &&
    careerRound1 !== freshCareer &&
    bumpOut.round === 2 &&
    bumpOut.points === 35 &&
    bumpOut.wins === 1 &&
    bumpOut.podiums === 1 &&
    bumpOut.starts === 2 &&
    bumpOut.history.length === 2 &&
    bumpOut.history[1].weatherId === "overcast" &&
    bumpOut.history[1].tyreId === "medium" &&
    bumpOut.history[1].bestLap === null &&
    bumpOut.history[1].time === null &&
    bumpOut.history[1].points === 10 &&
    bumpOut.rivalries[RIVAL_DRIVERS[2].id] === 60 &&
    bumpOut.rivalries[RIVAL_DRIVERS[3].id] === 34 &&
    clampedRivalry.rivalries[RIVAL_DRIVERS[0].id] === 100 &&
    retiredRound.round === 2 &&
    retiredRound.points === 25 &&
    retiredRound.wins === 1 &&
    retiredRound.podiums === 1 &&
    retiredRound.starts === 2 &&
    retiredRound.history[1].position === 12 &&
    retiredRound.history[1].points === 0 &&
    retiredRound.history[1].retired === true &&
    lastPlace.round === 1 &&
    lastPlace.points === 0 &&
    lastPlace.wins === 0 &&
    lastPlace.podiums === 0 &&
    lastPlace.starts === 1 &&
    lastPlace.standings.player.points === 0 &&
    recordRound(freshCareer, {}).round === 1 &&
    formOrder(1, 0).join(",") === formOne.join(",") &&
    formOrder(1, 1).join(",") !== formOne.join(",") &&
    formOrder(2, 0).join(",") !== formOne.join(",")
);

let seasonRun = createCareer({ name: "ace turbo", number: 44 });
for (let i = 0; i < 23; i += 1) {
  seasonRun = recordRound(seasonRun, { position: 1, contacts: [], cleanPasses: [] });
}
const after23 = {
  round: seasonRun.round,
  points: seasonRun.points,
  seasonComplete: seasonRun.seasonComplete,
  offers: seasonRun.offers.length,
  history: seasonRun.history.length,
};
const seasonDone = recordRound(seasonRun, { position: 1, contacts: [], cleanPasses: [] });
const acceptedAurora = acceptContract(seasonDone, "aurora");
let lowSeason = createCareer({ name: "backmarker" });
for (let i = 0; i < 24; i += 1) {
  lowSeason = recordRound(lowSeason, { position: 12 });
}
const rankedOne = rankedStandings(careerRound1, "ACE TURBO");
const globalOrder = rankedOne.map((entry) => entry.points);
check(
  "careerSeasonAndContracts",
  after23.round === 23 &&
    after23.points === 575 &&
    after23.seasonComplete === false &&
    after23.offers === 0 &&
    after23.history === 23 &&
    seasonDone.round === 24 &&
    seasonDone.points === 600 &&
    seasonDone.wins === 24 &&
    seasonDone.podiums === 24 &&
    seasonDone.starts === 24 &&
    seasonDone.seasonComplete === true &&
    seasonDone.championships === 1 &&
    seasonDone.seasons.length === 1 &&
    seasonDone.lastSeasonSummary !== null &&
    seasonDone.lastSeasonSummary.season === 1 &&
    seasonDone.lastSeasonSummary.teamId === "arrow" &&
    seasonDone.lastSeasonSummary.driverName === "ACE TURBO" &&
    seasonDone.lastSeasonSummary.points === 600 &&
    seasonDone.lastSeasonSummary.position === 1 &&
    seasonDone.lastSeasonSummary.champion === "player" &&
    seasonDone.lastSeasonSummary.championName === "ACE TURBO" &&
    seasonDone.lastSeasonSummary.championship === true &&
    seasonDone.lastSeasonSummary.objectiveMet === true &&
    seasonDone.lastSeasonSummary.rounds === 24 &&
    seasonDone.offers.join(",") === TEAM_ORDER.join(",") &&
    seasonDone.lastSeasonSummary.offers.join(",") === TEAM_ORDER.join(",") &&
    contractOffers(seasonDone).join(",") === TEAM_ORDER.join(",") &&
    contractOffers(freshCareer).length === 0 &&
    contractOffers(careerRound1).length === 0 &&
    contractScore(seasonDone) > contractScore(careerRound1) &&
    contractScore(careerRound1) > contractScore(freshCareer) &&
    recordRound(seasonDone, { position: 1 }) === seasonDone &&
    acceptContract(seasonDone, "nope") === seasonDone &&
    acceptContract(freshCareer, "arrow") === freshCareer &&
    lowSeason.points === 0 &&
    lowSeason.seasonComplete === true &&
    lowSeason.championships === 0 &&
    lowSeason.offers.join(",") === "arrow" &&
    lowSeason.lastSeasonSummary.champion !== "player" &&
    lowSeason.lastSeasonSummary.championship === false &&
    lowSeason.lastSeasonSummary.objectiveMet === false &&
    acceptContract(lowSeason, "aurora") === lowSeason &&
    acceptContract(lowSeason, "arrow").season === 2 &&
    acceptedAurora.season === 2 &&
    acceptedAurora.round === 0 &&
    acceptedAurora.teamId === "aurora" &&
    acceptedAurora.points === 0 &&
    acceptedAurora.wins === 0 &&
    acceptedAurora.podiums === 0 &&
    acceptedAurora.starts === 0 &&
    acceptedAurora.championships === 1 &&
    acceptedAurora.seasons.length === 1 &&
    acceptedAurora.history.length === 24 &&
    acceptedAurora.driverName === "ACE TURBO" &&
    acceptedAurora.seasonComplete === false &&
    acceptedAurora.offers.length === 0 &&
    acceptedAurora.lastSeasonSummary === null &&
    JSON.stringify(acceptedAurora.rivalries) === JSON.stringify(seasonDone.rivalries) &&
    Object.values(acceptedAurora.standings).every(
      (entry) => entry.points === 0 && entry.starts === 0
    ) &&
    teamObjective(freshCareer).met === false &&
    teamObjective(freshCareer).target === 18 &&
    teamObjective(freshCareer).points === 0 &&
    teamObjective(careerRound1).met === true &&
    teamObjective({ teamId: "aurora", points: 164 }).met === false &&
    teamObjective({ teamId: "aurora", points: 165 }).met === true &&
    teamObjective({ teamId: "aurora", points: 165 }).label === "Score 165 points" &&
    rankedOne.length === 12 &&
    rankedOne[0].player === true &&
    rankedOne[0].name === "ACE TURBO" &&
    rankedOne[0].points === 25 &&
    rankedOne[0].team === "ARROW" &&
    rankedOne.findIndex((entry) => entry.player) === 0 &&
    rankedOne.every(
      (entry, index) =>
        entry.position === index + 1 &&
        (index === 0 || globalOrder[index - 1] >= entry.points)
    ) &&
    rankedStandings(careerRound1)[0].name === "ACE TURBO" &&
    acceptedAurora.teamId !== freshCareer.teamId
);
const nextSeason = recordRound(acceptedAurora, { position: 2 });
check(
  "careerNextSeason",
  nextSeason.season === 2 &&
    nextSeason.round === 1 &&
    nextSeason.points === 18 &&
    nextSeason.wins === 0 &&
    nextSeason.podiums === 1 &&
    nextSeason.starts === 1 &&
    nextSeason.championships === 1 &&
    nextSeason.seasons.length === 1 &&
    nextSeason.history.length === 25 &&
    nextSeason.history[24].season === 2 &&
    nextSeason.history[24].round === 0 &&
    nextSeason.history[24].layoutId === "monza" &&
    nextSeason.history[24].teamId === "aurora" &&
    nextSeason.history[24].points === 18 &&
    careerRounds(2)[0].season === 2 &&
    nextSeason.seasonComplete === false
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
  "weather-badge",
  "weather-label",
  "weather-grip",
  "tyre-row",
  "tyre-dot",
  "tyre-name",
  "tyre-fill",
  "tyre-life",
  "tyre-picker",
  "tyre-note",
  "tyre-dry-fill",
  "tyre-dry-val",
  "tyre-wet-fill",
  "tyre-wet-val",
  "tyre-life-fill",
  "tyre-life-val",
  "weather-picker",
  "weather-note",
  "driver-chip",
  "driver-chip-helmet",
  "driver-chip-name",
  "driver-chip-meta",
  "radio-feed",
  "stage-driver-helmet",
  "stage-driver-name",
  "stage-driver-meta",
  "helmet-preview",
  "helmet-preview-name",
  "helmet-preview-meta",
  "helmet-pattern-picker",
  "helmet-visor-picker",
  "helmet-primary",
  "helmet-secondary",
  "helmet-accent",
  "hex-helmet-primary",
  "hex-helmet-secondary",
  "hex-helmet-accent",
  "driver-name",
  "driver-number",
  "career-button",
  "career-modal",
  "career-close",
  "career-profile",
  "career-objective",
  "career-offers",
  "career-standings",
  "career-rivalries",
  "career-calendar",
  "career-start",
  "career-start-label",
  "results-podium",
  "results-again-label",
  "results-garage-label",
];
const radioFeedIndex = html.indexOf('id="radio-feed"');
const helpBarIndex = html.indexOf('<div class="help-bar"');
const resultsPodiumIndex = html.indexOf('id="results-podium"');
const resultsStatsIndex = html.indexOf('id="results-stats"');
check(
  "markup",
  requiredIds.every((id) => html.includes(`id="${id}"`)) &&
    html.includes('data-medal="gold"') &&
    html.includes('data-mode="race"') &&
    ["easy", "moderate", "hard"].every((id) =>
      html.includes(`data-difficulty="${id}"`)
    ) &&
    html.includes('data-tab="tyres"') &&
    html.includes('data-panel="tyres"') &&
    html.includes('data-tab="driver"') &&
    html.includes('data-panel="driver"') &&
    radioFeedIndex !== -1 &&
    helpBarIndex !== -1 &&
    radioFeedIndex < helpBarIndex &&
    html.includes('class="map-meta"') &&
    resultsPodiumIndex !== -1 &&
    resultsStatsIndex !== -1 &&
    resultsPodiumIndex < resultsStatsIndex &&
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
    ".tyre-row",
    ".tyre-row.worn",
    ".tyre-dot",
    ".tyre-track",
    ".tyre-life.low",
    ".tyre-option",
    ".tyre-badge",
    ".tyre-note[data-tone=\"optimal\"]",
    ".tyre-note[data-tone=\"matched\"]",
    ".tyre-note[data-tone=\"warn\"]",
    ".tyre-note[data-tone=\"bad\"]",
    ".weather-chip[data-weather=\"heavy_rain\"]",
    ".weather-option[data-weather=\"heavy_rain\"] .weather-swatch",
    ".weather-option[data-weather=\"clear\"] .weather-swatch",
    ".map-meta",
    ".driver-chip",
    ".driver-chip-helmet",
    ".radio-feed",
    ".radio-msg.engineer",
    ".radio-msg.rival",
    ".stage-driver",
    ".helmet-preview",
    ".helmet-pattern-grid",
    ".helmet-visor-grid",
    ".helmet-pattern.active",
    ".driver-field",
    ".career-modal",
    ".career-profile",
    ".career-objective-card",
    ".career-offer",
    ".career-standings",
    ".career-standing.player",
    ".career-rivalries",
    ".career-calendar",
    ".career-round.done",
    ".career-round.next",
    ".career-round.upcoming",
    ".results-podium",
    ".podium-card.p1",
    ".podium-card.p2",
    ".podium-card.p3",
    ".podium-card.player",
    ".result-av",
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
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
    tyreWear: window.__tarmac.tyreWear,
    snapshotWeather: window.__tarmac.snapshot().weather,
    snapshotTyre: window.__tarmac.snapshot().tyre,
    snapshotWear: window.__tarmac.snapshot().tyreWear,
    handling: window.__tarmac.handling,
    stats: window.__tarmac.stats,
    weatherInfo: window.__tarmac.weatherInfo,
    storedWeather: window.localStorage.getItem("tarmac.weather"),
    storedTyre: window.localStorage.getItem("tarmac.tyre"),
    weathers: window.__tarmac.weathers,
    tyres: window.__tarmac.tyres,
    chip: document.getElementById("weather-badge").dataset.weather,
    chipTitle: document.getElementById("weather-badge").title,
    weatherLabel: document.getElementById("weather-label").textContent,
    weatherGrip: document.getElementById("weather-grip").textContent,
    tyreRow: document.getElementById("tyre-row").dataset.tyre,
    tyreDot: document.getElementById("tyre-dot").textContent,
    tyreName: document.getElementById("tyre-name").textContent,
    tyreLife: document.getElementById("tyre-life").textContent,
    tyreFill: document.getElementById("tyre-fill").style.width,
    tyreNote: document.getElementById("tyre-note").textContent,
    tyreTone: document.getElementById("tyre-note").dataset.tone,
    tyreOptions: Array.from(
      document.querySelectorAll("#tyre-picker [data-tyre]")
    ).map((button) => button.dataset.tyre),
    weatherOptions: Array.from(
      document.querySelectorAll("#weather-picker [data-weather]")
    ).map((button) => button.dataset.weather),
    weatherSwatches: document.querySelectorAll("#weather-picker .weather-swatch").length,
    tyreBadges: Array.from(document.querySelectorAll("#tyre-picker .tyre-badge")).map(
      (badge) => badge.textContent
    ),
    activeTyre: document.querySelector("#tyre-picker .active")?.dataset.tyre,
    activeWeather: document.querySelector("#weather-picker .active")?.dataset.weather,
    tabs: Array.from(document.querySelectorAll(".config-tabs [data-tab]")).map(
      (button) => button.dataset.tab
    ),
    tyresPanel: Boolean(document.querySelector('.tab-panel[data-panel="tyres"]')),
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
      boot.circuitSpec === "5.793 km · 11 turns · Road" &&
      boot.circuitSpec === CIRCUIT_SPECS.monza.spec &&
      boot.trackLabel === "MONZA · ROAD"
  );
  check(
    "bootConditions",
    boot.weather === "clear" &&
      boot.tyre === "medium" &&
      boot.tyreWear === 0 &&
      boot.snapshotWeather === "clear" &&
      boot.snapshotTyre === "medium" &&
      boot.snapshotWear === 0 &&
      boot.storedWeather === null &&
      boot.storedTyre === null &&
      boot.weathers.join(",") === "clear,overcast,light_rain,heavy_rain" &&
      boot.tyres.join(",") === "soft,medium,hard,intermediate,wet" &&
      boot.chip === "clear" &&
      boot.chipTitle === WEATHERS.clear.detail &&
      boot.weatherLabel === "CLEAR" &&
      boot.weatherGrip === "100% GRIP" &&
      boot.tyreRow === "medium" &&
      boot.tyreDot === "M" &&
      boot.tyreName === "MEDIUM" &&
      boot.tyreLife === "100%" &&
      boot.tyreFill === "100%" &&
      boot.tyreNote === "MEDIUM · MATCHED · Balanced pace · race default" &&
      boot.tyreTone === "matched" &&
      boot.tyreOptions.join(",") === "soft,medium,hard,intermediate,wet" &&
      boot.weatherOptions.join(",") === "clear,overcast,light_rain,heavy_rain" &&
      boot.weatherSwatches === 4 &&
      boot.tyreBadges.join("") === "SMHIW" &&
      boot.activeTyre === "medium" &&
      boot.activeWeather === "clear" &&
      boot.tabs.join(",") === "paint,wheels,tune,tyres,driver" &&
      boot.tyresPanel &&
      JSON.stringify(boot.handling) === JSON.stringify(boot.stats) &&
      boot.weatherInfo.weather === "clear" &&
      boot.weatherInfo.tyre === "medium" &&
      boot.weatherInfo.gripFactor === 1 &&
      Math.abs(boot.weatherInfo.gripRatio - 1 / 1.06) < 1e-12 &&
      boot.weatherInfo.grip === boot.stats.grip &&
      boot.weatherInfo.baseGrip === boot.stats.grip &&
      boot.weatherInfo.wear === 0 &&
      boot.weatherInfo.wetness === 0 &&
      boot.weatherInfo.rain === 0 &&
      boot.weatherInfo.rainVisible === false &&
      boot.weatherInfo.rainCount === 0 &&
      boot.weatherInfo.appliedWetness === 0 &&
      boot.weatherInfo.exposure === 1 &&
      boot.weatherInfo.sunIntensity === WEATHERS.clear.palette.sunIntensity &&
      boot.weatherInfo.skyTop === WEATHERS.clear.palette.skyTop &&
      boot.weatherInfo.fogColor === WEATHERS.clear.palette.fogColor &&
      boot.weatherInfo.fogNear === 520 &&
      Math.abs(boot.weatherInfo.wearPerLap - 1 / 3) < 1e-12,
    `bootConditions: ${JSON.stringify(boot)}`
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
        let polyLength = 0;
        for (let i = 0; i < t.segments; i += 1) {
          const a = t.points[i];
          const b = t.points[(i + 1) % t.segments];
          const segment = Math.hypot(b.x - a.x, b.z - a.z);
          minSegment = Math.min(minSegment, segment);
          polyLength += segment;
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
          polyLength: Math.round(polyLength * 1000) / 1000,
          cumEnd: Math.round(t.cum[t.segments] * 1000) / 1000,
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
          // The driven lap, the sampled polyline and the distance table all
          // equal the real official length to the metre (not rounded).
          entry.length === spec.length &&
          Math.abs(entry.polyLength - spec.length) < 0.01 &&
          entry.cumEnd === spec.length &&
          entry.surface === spec.surface &&
          entry.spec === spec.spec &&
          entry.spec.toLowerCase().includes(spec.surface.toLowerCase()) &&
          entry.nameText === LAYOUTS[entry.id].label &&
          entry.specText === spec.spec &&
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
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
  }));

  await page.click("#challenges-button");
  await page.waitForSelector("#challenge-modal:not([hidden])");
  const challengeSheet = await page.evaluate(() => ({
    tiles: document.querySelectorAll(".challenge-tile").length,
    dailyKind: document.querySelector(".challenge-tile.daily .challenge-kind")?.textContent,
    meta: document.querySelector(".challenge-tile.daily .challenge-meta")?.textContent,
    daily: window.__tarmac.daily(),
    tune: document.querySelector(".challenge-tile.daily .challenge-tune")?.textContent,
    targets: document.querySelectorAll(".challenge-tile.daily .tier").length,
    startButtons: document.querySelectorAll(".challenge-tile .challenge-start").length,
  }));
  check(
    "challengeSheet",
    challengeSheet.tiles >= 2 &&
      challengeSheet.dailyKind === "daily" &&
      challengeSheet.meta.includes(weatherFor(challengeSheet.daily.weatherId).label) &&
      challengeSheet.meta.includes(`${tyreFor(challengeSheet.daily.tyreId).name} TYRES`) &&
      challengeSheet.meta.includes("3 LAPS") &&
      challengeSheet.targets === 3 &&
      challengeSheet.startButtons >= 2 &&
      challengeSheet.tune.includes("PWR"),
    `challengeSheet: ${JSON.stringify(challengeSheet)}`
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
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
    tyreWear: window.__tarmac.tyreWear,
    conditionsDisabled: Array.from(
      document.querySelectorAll("#tyre-picker [data-tyre], #weather-picker [data-weather]")
    ).every((button) => button.disabled),
    conditionButtons: document.querySelectorAll(
      "#tyre-picker [data-tyre], #weather-picker [data-weather]"
    ).length,
  }));
  check(
    "challengeStart",
    challengeState.challenge &&
      challengeState.snapshot.mode === "challenge" &&
      challengeState.snapshot.layout === challengeState.challenge.layoutId &&
      challengeState.snapshot.car === challengeState.challenge.carId &&
      challengeState.snapshot.weather === challengeState.challenge.weatherId &&
      challengeState.snapshot.tyre === challengeState.challenge.tyreId &&
      challengeState.weather === challengeState.challenge.weatherId &&
      challengeState.tyre === challengeState.challenge.tyreId &&
      challengeState.tyreWear === 0 &&
      challengeState.conditionButtons === 9 &&
      challengeState.conditionsDisabled &&
      challengeState.modalHidden &&
      challengeState.badge === "DAILY" &&
      challengeState.label === "START CHALLENGE" &&
      challengeState.storedMode === "hotlap" &&
      challengeState.difficulty === "moderate" &&
      challengeState.difficultyDisabled &&
      challengeState.difficultyBadgeHidden,
    `challengeStart: ${JSON.stringify(challengeState)}`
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
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
    tyreWear: window.__tarmac.tyreWear,
    chip: document.getElementById("weather-badge").dataset.weather,
    tyreRow: document.getElementById("tyre-row").dataset.tyre,
    badge: document.getElementById("mode-badge").textContent,
    conditionsEnabled: Array.from(
      document.querySelectorAll("#tyre-picker [data-tyre], #weather-picker [data-weather]")
    ).every((button) => !button.disabled),
  }));
  check(
    "challengeExit",
    challengeExit.mode === "hotlap" &&
      challengeExit.layout === beforeChallenge.layout &&
      challengeExit.car === beforeChallenge.car &&
      challengeExit.weather === beforeChallenge.weather &&
      challengeExit.tyre === beforeChallenge.tyre &&
      challengeExit.tyreWear === 0 &&
      challengeExit.chip === beforeChallenge.weather &&
      challengeExit.tyreRow === beforeChallenge.tyre &&
      challengeExit.conditionsEnabled &&
      challengeExit.badge === "PRACTICE",
    `challengeExit: ${JSON.stringify({ challengeExit, beforeChallenge })}`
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

  // Weather reaches the AI field: switching the garage to heavy rain and wets
  // rebuilds the cached rival grid under the wet pace profile, and the race
  // HUD shows the conditions.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("heavy_rain");
    t.setTyre("wet");
  });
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
  const wetRace = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      weather: t.weather,
      tyre: t.tyre,
      rivalWeather: t.rivalWeather,
      info: t.weatherInfo,
      handling: t.handling,
      stats: t.stats,
      rivals: t.rivalEntries.length,
      paces: t.rivalEntries.map((entry) => entry.pace),
      chip: document.getElementById("weather-badge").dataset.weather,
      weatherLabel: document.getElementById("weather-label").textContent,
      weatherGrip: document.getElementById("weather-grip").textContent,
      tyreRow: document.getElementById("tyre-row").dataset.tyre,
      tyreDot: document.getElementById("tyre-dot").textContent,
      tyreName: document.getElementById("tyre-name").textContent,
      tyreLife: document.getElementById("tyre-life").textContent,
    };
  });
  check(
    "raceWeather",
    wetRace.weather === "heavy_rain" &&
      wetRace.tyre === "wet" &&
      wetRace.rivalWeather === "heavy_rain" &&
      wetRace.rivals === 11 &&
      wetRace.paces.every((pace, i) => Math.abs(pace - (0.97 - 0.008 * i)) < 1e-9) &&
      wetRace.info.wetness === 0.95 &&
      wetRace.info.appliedWetness === 0.95 &&
      wetRace.info.rainVisible === true &&
      wetRace.info.rainCount === 1100 &&
      Math.abs(wetRace.info.gripFactor - 0.852) < 1e-12 &&
      Math.abs(wetRace.handling.grip - wetRace.stats.grip * 0.852) < 1e-9 &&
      Math.abs(wetRace.handling.power - wetRace.stats.power * 0.816) < 1e-9 &&
      Math.abs(wetRace.handling.brakes - wetRace.stats.brakes * 0.74) < 1e-9 &&
      Math.abs(wetRace.handling.steering - wetRace.stats.steering * 0.93) < 1e-9 &&
      wetRace.chip === "heavy_rain" &&
      wetRace.weatherLabel === "HEAVY RAIN" &&
      wetRace.weatherGrip === "85% GRIP" &&
      wetRace.tyreRow === "wet" &&
      wetRace.tyreDot === "W" &&
      wetRace.tyreName === "WET" &&
      wetRace.tyreLife === "100%",
    `raceWeather: ${JSON.stringify(wetRace)}`
  );
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.quitToMenu();
    t.setWeather("clear");
    t.setTyre("medium");
  });
  await page.waitForFunction(
    () =>
      !window.__tarmac.snapshot().running &&
      window.__tarmac.weather === "clear" &&
      window.__tarmac.tyre === "medium",
    null,
    { timeout: 15000 }
  );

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

  // ----------------------------------------------- weather and tyres (UI)
  // The shared challenge just ran on a clean profile, so clear the two stored
  // condition keys and reload to prove a fresh profile opens on clear/medium.
  function readConditions() {
    const t = window.__tarmac;
    const chip = document.getElementById("weather-badge");
    const row = document.getElementById("tyre-row");
    const note = document.getElementById("tyre-note");
    const life = document.getElementById("tyre-life");
    const dot = document.getElementById("tyre-dot");
    const fill = document.getElementById("tyre-fill");
    const lifeFill = document.getElementById("tyre-life-fill");
    const weatherNote = document.getElementById("weather-note");
    const buttons = Array.from(
      document.querySelectorAll(
        "#tyre-picker [data-tyre], #weather-picker [data-weather]"
      )
    );
    const snapshot = t.snapshot();
    return {
      mode: snapshot.mode,
      running: snapshot.running,
      paused: snapshot.paused,
      layout: snapshot.layout,
      car: snapshot.car,
      weather: t.weather,
      tyre: t.tyre,
      tyreWear: t.tyreWear,
      storedWeather: window.localStorage.getItem("tarmac.weather"),
      storedTyre: window.localStorage.getItem("tarmac.tyre"),
      snapshot: {
        weather: snapshot.weather,
        tyre: snapshot.tyre,
        tyreWear: snapshot.tyreWear,
      },
      handling: t.handling,
      stats: t.stats,
      info: t.weatherInfo,
      trackFogFar: t.track.fogFar,
      trackLength: t.track.length,
      chip: chip.dataset.weather,
      chipTitle: chip.title,
      weatherLabel: document.getElementById("weather-label").textContent,
      weatherGrip: document.getElementById("weather-grip").textContent,
      weatherNote: weatherNote.textContent,
      tyreRow: row.dataset.tyre,
      tyreWorn: row.classList.contains("worn"),
      tyreDot: dot.textContent,
      tyreDotColor: dot.style.getPropertyValue("--tyre"),
      tyreName: document.getElementById("tyre-name").textContent,
      tyreLife: life.textContent,
      tyreLifeLow: life.classList.contains("low"),
      tyreLifeColor: getComputedStyle(life).color,
      keyColor: getComputedStyle(row.querySelector(".tyre-head .key")).color,
      tyreFill: fill.style.width,
      tyreFillColor: fill.style.backgroundColor,
      tyreNote: note.textContent,
      tyreTone: note.dataset.tone,
      tyreNoteTitle: note.title,
      dryVal: document.getElementById("tyre-dry-val").textContent,
      wetVal: document.getElementById("tyre-wet-val").textContent,
      lifeVal: document.getElementById("tyre-life-val").textContent,
      lifeFill: lifeFill.style.width,
      lifeFillColor: lifeFill.style.backgroundColor,
      activeTyre: document.querySelector("#tyre-picker .active")?.dataset.tyre ?? null,
      activeWeather:
        document.querySelector("#weather-picker .active")?.dataset.weather ?? null,
      pressedTyres: Array.from(document.querySelectorAll("#tyre-picker [data-tyre]"))
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.dataset.tyre),
      pressedWeather: Array.from(
        document.querySelectorAll("#weather-picker [data-weather]")
      )
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.dataset.weather),
      enabledConditions: buttons.every((button) => !button.disabled),
      disabledConditions: buttons.filter((button) => button.disabled).length,
      conditionButtons: buttons.length,
    };
  }
  const hexToRgb = (hex) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  // Handling multipliers must sit exactly on top of the tuned base stats, and
  // the HUD/garage readouts must agree with the pure model for the same wear.
  function matchesFactors(state, weatherId, tyreId, wear) {
    const f = conditionFactors(weatherId, tyreId, wear);
    return (
      state.weather === weatherId &&
      state.tyre === tyreId &&
      Math.abs(state.handling.grip - state.stats.grip * f.grip) < 1e-9 &&
      Math.abs(state.handling.power - state.stats.power * f.power) < 1e-9 &&
      Math.abs(state.handling.brakes - state.stats.brakes * f.brakes) < 1e-9 &&
      Math.abs(state.handling.steering - state.stats.steering * f.steering) < 1e-9 &&
      Math.abs(state.info.gripFactor - f.grip) < 1e-12 &&
      Math.abs(state.info.gripRatio - f.gripRatio) < 1e-12 &&
      Math.abs(state.info.wearPerLap - f.wearPerLap) < 1e-12 &&
      Math.abs(state.info.grip - state.stats.grip * f.grip) < 1e-9 &&
      Math.abs(state.info.baseGrip - state.stats.grip) < 1e-12 &&
      state.weatherGrip === `${formatWeatherGrip(f.grip)} GRIP`
    );
  }
  function matchesConditionUi(state, weatherId, tyreId, wear = 0) {
    const weather = WEATHERS[weatherId];
    const tyre = TYRES[tyreId];
    const status = tyreStatus(tyreId, weatherId);
    const factors = conditionFactors(weatherId, tyreId, wear);
    const life = Math.max(0, Math.min(100, Math.round((1 - wear) * 100)));
    const worn = wear >= 0.85;
    const rgb = hexToRgb(tyre.color);
    return (
      state.snapshot.weather === weatherId &&
      state.snapshot.tyre === tyreId &&
      state.chip === weatherId &&
      state.chipTitle === weather.detail &&
      state.weatherLabel === weather.label &&
      state.weatherGrip === `${formatWeatherGrip(factors.grip)} GRIP` &&
      state.weatherNote === weather.detail &&
      state.tyreRow === tyreId &&
      state.tyreWorn === worn &&
      state.tyreDot === tyre.code &&
      state.tyreDotColor === tyre.color &&
      state.tyreName === tyre.name &&
      state.tyreLife === `${life}%` &&
      state.tyreLifeLow === worn &&
      state.tyreFill === `${life}%` &&
      state.tyreFillColor === rgb &&
      state.tyreNote === `${tyre.name} · ${status.label} · ${tyre.blurb}` &&
      state.tyreTone === status.tone &&
      state.tyreNoteTitle === tyre.detail &&
      state.dryVal === formatWeatherGrip(tyreGripAtWetness(tyreId, 0)) &&
      state.wetVal === formatWeatherGrip(tyreGripAtWetness(tyreId, 1)) &&
      state.lifeVal === `${life}%` &&
      state.lifeFill === `${life}%` &&
      state.lifeFillColor === rgb &&
      state.activeTyre === tyreId &&
      state.activeWeather === weatherId &&
      state.pressedTyres.join(",") === tyreId &&
      state.pressedWeather.join(",") === weatherId &&
      state.tyreLifeColor === (worn ? "rgb(255, 140, 132)" : "rgb(217, 221, 226)") &&
      (!worn || state.keyColor === "rgb(255, 140, 132)")
    );
  }
  function matchesScene(state, weatherId) {
    const p = WEATHERS[weatherId].palette;
    return (
      state.info.sunStrength === p.sunStrength &&
      state.info.skyTop === p.skyTop &&
      state.info.sunIntensity === p.sunIntensity &&
      state.info.fogColor === p.fogColor &&
      Math.abs(state.info.fogNear - 520 * p.fogNear) < 1e-9 &&
      Math.abs(state.info.fogFar - state.trackFogFar * p.fogFar) < 1e-9 &&
      state.info.exposure === p.exposure
    );
  }
  function matchesWeatherBody(state, weatherId) {
    const w = WEATHERS[weatherId];
    return (
      state.info.weather === weatherId &&
      state.info.weatherLabel === w.label &&
      state.info.wetness === w.wetness &&
      state.info.rain === w.rain &&
      state.info.rainVisible === w.rain > 0 &&
      state.info.rainCount === Math.round(1100 * w.rain) &&
      Math.abs(state.info.appliedWetness - w.wetness) < 1e-9
    );
  }
  function matchesTyreBody(state, tyreId, wear) {
    const tyre = TYRES[tyreId];
    return (
      state.info.tyre === tyreId &&
      state.info.tyreName === tyre.name &&
      state.info.tyreCode === tyre.code &&
      state.info.wear === wear &&
      state.tyreWear === wear &&
      state.snapshot.tyreWear === wear
    );
  }

  await page.evaluate(() => {
    window.localStorage.removeItem("tarmac.weather");
    window.localStorage.removeItem("tarmac.tyre");
  });
  await page.goto("http://localhost:5173/", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page
    .waitForFunction(
      () => {
        const status = window.__tarmac?.modelStatus;
        return status && status !== "loading";
      },
      null,
      { timeout: 60000 }
    )
    .catch(() => {});
  await page.waitForTimeout(700);

  const wxSetup = await page.evaluate(() => ({
    tyreOptions: Array.from(document.querySelectorAll("#tyre-picker [data-tyre]")).map(
      (button) => button.dataset.tyre
    ),
    weatherOptions: Array.from(
      document.querySelectorAll("#weather-picker [data-weather]")
    ).map((button) => button.dataset.weather),
    swatches: document.querySelectorAll("#weather-picker .weather-swatch").length,
    badges: Array.from(document.querySelectorAll("#tyre-picker .tyre-badge")).map(
      (badge) => badge.textContent
    ),
    tabs: Array.from(document.querySelectorAll(".config-tabs [data-tab]")).map(
      (button) => button.dataset.tab
    ),
    tabLabels: Array.from(document.querySelectorAll(".config-tabs [data-tab]")).map(
      (button) => button.textContent.trim()
    ),
    panels: Array.from(document.querySelectorAll(".tab-panel")).map(
      (panel) => panel.dataset.panel
    ),
    weatherBlurbs: Array.from(
      document.querySelectorAll("#weather-picker [data-weather] em")
    ).map((node) => node.textContent),
    tyreBlurbs: Array.from(document.querySelectorAll("#tyre-picker [data-tyre] em")).map(
      (node) => node.textContent
    ),
  }));
  const wxBoot = await page.evaluate(readConditions);
  check(
    "wxBoot",
    wxSetup.tyreOptions.join(",") === TYRE_ORDER.join(",") &&
      wxSetup.weatherOptions.join(",") === WEATHER_ORDER.join(",") &&
      wxSetup.swatches === 4 &&
      wxSetup.badges.join("") === "SMHIW" &&
      wxSetup.tabs.join(",") === "paint,wheels,tune,tyres,driver" &&
      wxSetup.tabLabels.join(",") === "PAINT,WHEELS,TUNE,TYRES,DRIVER" &&
      wxSetup.panels.join(",") === "paint,wheels,tune,tyres,driver" &&
      wxSetup.weatherBlurbs.join("|") ===
        WEATHER_ORDER.map((id) => WEATHERS[id].blurb).join("|") &&
      wxSetup.tyreBlurbs.join("|") === TYRE_ORDER.map((id) => TYRES[id].blurb).join("|") &&
      wxBoot.mode === "hotlap" &&
      wxBoot.running === false &&
      wxBoot.storedWeather === null &&
      wxBoot.storedTyre === null &&
      wxBoot.tyreWear === 0 &&
      JSON.stringify(wxBoot.handling) === JSON.stringify(wxBoot.stats) &&
      wxBoot.enabledConditions &&
      wxBoot.conditionButtons === 9 &&
      matchesFactors(wxBoot, "clear", "medium", 0) &&
      matchesConditionUi(wxBoot, "clear", "medium", 0) &&
      matchesScene(wxBoot, "clear") &&
      matchesWeatherBody(wxBoot, "clear") &&
      matchesTyreBody(wxBoot, "medium", 0) &&
      wxBoot.info.gripFactor === 1 &&
      Math.abs(wxBoot.info.gripRatio - 1 / 1.06) < 1e-12 &&
      wxBoot.weatherGrip === "100% GRIP" &&
      wxBoot.tyreNote === "MEDIUM · MATCHED · Balanced pace · race default" &&
      wxBoot.tyreTone === "matched",
    `wxBoot: ${JSON.stringify({ wxSetup, wxBoot })}`
  );

  // The TYRES tab reveals both condition pickers; its panel animates in.
  await page.click('.config-tabs [data-tab="tyres"]');
  await page.waitForFunction(
    () => {
      const panel = document.querySelector('.tab-panel[data-panel="tyres"]');
      return panel && !panel.hidden && Number(getComputedStyle(panel).opacity) > 0.99;
    },
    null,
    { timeout: 15000 }
  );
  const tyresTab = await page.evaluate(() => ({
    panelsVisible: Array.from(document.querySelectorAll(".tab-panel"))
      .filter((node) => !node.hidden)
      .map((node) => node.dataset.panel),
    opacity: Number(
      getComputedStyle(document.querySelector('.tab-panel[data-panel="tyres"]')).opacity
    ),
    tab: document.querySelector(".config-tabs .active")?.dataset.tab,
    selected: Array.from(document.querySelectorAll(".config-tabs [data-tab]"))
      .filter((button) => button.getAttribute("aria-selected") === "true")
      .map((button) => button.dataset.tab),
  }));
  check(
    "tyresTab",
    tyresTab.panelsVisible.join(",") === "tyres" &&
      tyresTab.opacity > 0.99 &&
      tyresTab.tab === "tyres" &&
      tyresTab.selected.join(",") === "tyres",
    `tyresTab: ${JSON.stringify(tyresTab)}`
  );

  // Real clicks on the pickers: heavy rain + full wets, visibly stored.
  await page.click('#weather-picker [data-weather="heavy_rain"]');
  await page.click('#tyre-picker [data-tyre="wet"]');
  const heavy = await page.evaluate(readConditions);
  check(
    "wxHeavyUI",
    heavy.storedWeather === "heavy_rain" &&
      heavy.storedTyre === "wet" &&
      heavy.tyreWear === 0 &&
      heavy.enabledConditions &&
      matchesFactors(heavy, "heavy_rain", "wet", 0) &&
      matchesConditionUi(heavy, "heavy_rain", "wet", 0) &&
      matchesScene(heavy, "heavy_rain") &&
      matchesWeatherBody(heavy, "heavy_rain") &&
      matchesTyreBody(heavy, "wet", 0) &&
      heavy.info.wetness === 0.95 &&
      heavy.info.rain === 1 &&
      heavy.info.rainVisible === true &&
      heavy.info.rainCount === 1100 &&
      heavy.info.appliedWetness === 0.95 &&
      heavy.info.sunStrength === 0 &&
      heavy.info.skyTop === 0x2b333d &&
      heavy.info.sunIntensity === 0.45 &&
      heavy.info.fogColor === 0x6b7580 &&
      Math.abs(heavy.info.fogNear - 520 * 0.38) < 1e-9 &&
      Math.abs(heavy.info.fogFar - heavy.trackFogFar * 0.48) < 1e-9 &&
      heavy.info.exposure === 0.82 &&
      Math.abs(heavy.info.gripFactor - 0.852) < 1e-12 &&
      heavy.weatherLabel === "HEAVY RAIN" &&
      heavy.weatherGrip === "85% GRIP" &&
      heavy.tyreName === "WET" &&
      heavy.tyreNote === "WET · OPTIMAL · Heavy rain · standing water" &&
      heavy.tyreTone === "optimal" &&
      heavy.dryVal === "64%" &&
      heavy.wetVal === "105%" &&
      heavy.lifeVal === "100%" &&
      Math.abs(heavy.handling.power - heavy.stats.power * 0.816) < 1e-9 &&
      Math.abs(heavy.handling.brakes - heavy.stats.brakes * 0.74) < 1e-9 &&
      Math.abs(heavy.handling.steering - heavy.stats.steering * 0.93) < 1e-9 &&
      Math.abs(heavy.info.wearPerLap - 0.9 / 2.6) < 1e-12,
    `wxHeavyUI: ${JSON.stringify(heavy)}`
  );

  // Light rain + intermediates through the dev hooks: the middle compound
  // peaks in exactly these conditions.
  const lightSet = await page.evaluate(() => {
    const t = window.__tarmac;
    return { weather: t.setWeather("light_rain"), tyre: t.setTyre("intermediate") };
  });
  const light = await page.evaluate(readConditions);
  check(
    "wxLightRain",
    lightSet.weather === true &&
      lightSet.tyre === true &&
      light.storedWeather === "light_rain" &&
      light.storedTyre === "intermediate" &&
      light.tyreWear === 0 &&
      matchesFactors(light, "light_rain", "intermediate", 0) &&
      matchesConditionUi(light, "light_rain", "intermediate", 0) &&
      matchesScene(light, "light_rain") &&
      matchesWeatherBody(light, "light_rain") &&
      matchesTyreBody(light, "intermediate", 0) &&
      light.info.wetness === 0.55 &&
      light.info.rain === 0.45 &&
      light.info.rainVisible === true &&
      light.info.rainCount === 495 &&
      light.info.appliedWetness === 0.55 &&
      Math.abs(light.info.gripFactor - 0.936) < 1e-12 &&
      Math.abs(light.handling.power - light.stats.power * 0.9021) < 1e-9 &&
      Math.abs(light.handling.brakes - light.stats.brakes * 0.86) < 1e-9 &&
      Math.abs(light.handling.steering - light.stats.steering * 0.97) < 1e-9 &&
      light.weatherGrip === "94% GRIP" &&
      light.weatherLabel === "LIGHT RAIN" &&
      light.tyreDot === "I" &&
      light.tyreName === "INTERMEDIATE" &&
      light.tyreNote === "INTERMEDIATE · OPTIMAL · Light rain · wet track" &&
      light.tyreTone === "optimal" &&
      light.dryVal === "80%" &&
      light.wetVal === "88%" &&
      Math.abs(light.info.wearPerLap - 1 / 2.4) < 1e-12,
    `wxLightRain: ${JSON.stringify({ lightSet, light })}`
  );

  // Every weather x tyre pairing drives the scene, handling, HUD and garage
  // metres from the same pure model. Ends on heavy rain + wets.
  const badCombos = [];
  for (const w of WEATHER_ORDER) {
    for (const k of TYRE_ORDER) {
      const flags = await page.evaluate(
        ([weatherId, tyreId]) => {
          const t = window.__tarmac;
          return { weather: t.setWeather(weatherId), tyre: t.setTyre(tyreId) };
        },
        [w, k]
      );
      const state = await page.evaluate(readConditions);
      const comboOk =
        flags.weather === true &&
        flags.tyre === true &&
        state.mode === "hotlap" &&
        state.running === false &&
        state.tyreWear === 0 &&
        state.storedWeather === w &&
        state.storedTyre === k &&
        state.enabledConditions &&
        matchesFactors(state, w, k, 0) &&
        matchesConditionUi(state, w, k, 0) &&
        matchesScene(state, w) &&
        matchesWeatherBody(state, w) &&
        matchesTyreBody(state, k, 0);
      if (!comboOk) badCombos.push({ w, k, flags, state });
    }
  }
  check(
    "wxCombos",
    WEATHER_ORDER.length * TYRE_ORDER.length === 20 && badCombos.length === 0,
    `wxCombos: ${JSON.stringify(badCombos)}`
  );

  // Wear steps handling only once the 0.5% quantum moves: the default setup
  // stays byte-identical to its tuned stats below that, then loses grip
  // smoothly while keeping power and brakes untouched.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("clear");
    t.setTyre("medium");
  });
  const setWear = (value) =>
    page.evaluate((next) => {
      const t = window.__tarmac;
      const returned = t.setTyreWear(next);
      return { returned, wear: t.tyreWear };
    }, value);

  const wearLowSet = await setWear(0.004);
  const wearLow = await page.evaluate(readConditions);
  check(
    "wxWearLow",
    wearLowSet.returned === 0.004 &&
      wearLowSet.wear === 0.004 &&
      wearLow.tyreWear === 0.004 &&
      wearLow.info.wear === 0.004 &&
      wearLow.info.gripFactor === 1 &&
      JSON.stringify(wearLow.handling) === JSON.stringify(wearLow.stats) &&
      matchesFactors(wearLow, "clear", "medium", 0) &&
      matchesConditionUi(wearLow, "clear", "medium", 0) &&
      wearLow.tyreLife === "100%" &&
      wearLow.tyreFill === "100%" &&
      wearLow.tyreWorn === false &&
      wearLow.tyreLifeLow === false &&
      wearLow.weatherGrip === "100% GRIP",
    `wxWearLow: ${JSON.stringify({ wearLowSet, wearLow })}`
  );

  const wearHalfSet = await setWear(0.5);
  const wearHalf = await page.evaluate(readConditions);
  const halfQ = Math.floor(0.5 * 200) / 200;
  check(
    "wxWearHalf",
    wearHalfSet.returned === 0.5 &&
      wearHalf.tyreWear === 0.5 &&
      wearHalf.info.wear === 0.5 &&
      Math.abs(conditionFactors("clear", "medium", halfQ).grip - 0.92) < 1e-12 &&
      matchesFactors(wearHalf, "clear", "medium", halfQ) &&
      matchesConditionUi(wearHalf, "clear", "medium", halfQ) &&
      Math.abs(wearHalf.handling.grip - wearHalf.stats.grip * 0.92) < 1e-9 &&
      wearHalf.handling.power === wearHalf.stats.power &&
      wearHalf.handling.brakes === wearHalf.stats.brakes &&
      wearHalf.handling.steering === wearHalf.stats.steering &&
      wearHalf.tyreLife === "50%" &&
      wearHalf.tyreFill === "50%" &&
      wearHalf.lifeVal === "50%" &&
      wearHalf.lifeFill === "50%" &&
      wearHalf.weatherGrip === "92% GRIP" &&
      wearHalf.tyreWorn === false &&
      wearHalf.tyreLifeLow === false &&
      wearHalf.tyreTone === "matched" &&
      wearHalf.tyreLifeColor === "rgb(217, 221, 226)",
    `wxWearHalf: ${JSON.stringify({ wearHalfSet, wearHalf })}`
  );

  const wearHighSet = await setWear(0.9);
  const wearHigh = await page.evaluate(readConditions);
  const highQ = Math.floor(0.9 * 200) / 200;
  check(
    "wxWearHigh",
    wearHighSet.returned === 0.9 &&
      wearHigh.tyreWear === 0.9 &&
      wearHigh.info.wear === 0.9 &&
      Math.abs(conditionFactors("clear", "medium", highQ).grip - 0.82144) < 1e-12 &&
      matchesFactors(wearHigh, "clear", "medium", highQ) &&
      matchesConditionUi(wearHigh, "clear", "medium", highQ) &&
      wearHigh.tyreLife === "10%" &&
      wearHigh.tyreFill === "10%" &&
      wearHigh.lifeVal === "10%" &&
      wearHigh.lifeFill === "10%" &&
      wearHigh.weatherGrip === "82% GRIP" &&
      wearHigh.tyreWorn === true &&
      wearHigh.tyreLifeLow === true &&
      wearHigh.tyreLifeColor === "rgb(255, 140, 132)" &&
      wearHigh.keyColor === "rgb(255, 140, 132)",
    `wxWearHigh: ${JSON.stringify({ wearHighSet, wearHigh })}`
  );

  const wearFullSet = await setWear(2);
  const wearFull = await page.evaluate(readConditions);
  check(
    "wxWearClamp",
    wearFullSet.returned === 1 &&
      wearFullSet.wear === 1 &&
      wearFull.tyreWear === 1 &&
      wearFull.info.wear === 1 &&
      matchesFactors(wearFull, "clear", "medium", 1) &&
      matchesConditionUi(wearFull, "clear", "medium", 1) &&
      Math.abs(wearFull.info.gripFactor - 0.7888) < 1e-12 &&
      wearFull.tyreLife === "0%" &&
      wearFull.tyreFill === "0%" &&
      wearFull.lifeVal === "0%" &&
      wearFull.lifeFill === "0%" &&
      wearFull.weatherGrip === "79% GRIP" &&
      wearFull.tyreWorn === true &&
      wearFull.tyreLifeLow === true,
    `wxWearClamp: ${JSON.stringify({ wearFullSet, wearFull })}`
  );

  const wearZeroSet = await setWear(-1);
  const wearZero = await page.evaluate(readConditions);
  check(
    "wxWearZero",
    wearZeroSet.returned === 0 &&
      wearZero.tyreWear === 0 &&
      JSON.stringify(wearZero.handling) === JSON.stringify(wearZero.stats) &&
      matchesFactors(wearZero, "clear", "medium", 0) &&
      matchesConditionUi(wearZero, "clear", "medium", 0) &&
      wearZero.tyreWorn === false &&
      wearZero.tyreLifeLow === false &&
      wearZero.tyreLife === "100%" &&
      wearZero.weatherGrip === "100% GRIP",
    `wxWearZero: ${JSON.stringify({ wearZeroSet, wearZero })}`
  );

  const wearIgnored = await page.evaluate(() => {
    const t = window.__tarmac;
    const set = t.setTyreWear(0.4);
    const ignored = t.setTyreWear("abc");
    return { set, ignored, wear: t.tyreWear };
  });
  const wearMid = await page.evaluate(readConditions);
  const midQ = Math.floor(0.4 * 200) / 200;
  check(
    "wxWearIgnoreInvalid",
    wearIgnored.set === 0.4 &&
      wearIgnored.ignored === 0.4 &&
      wearIgnored.wear === 0.4 &&
      wearMid.tyreWear === 0.4 &&
      matchesFactors(wearMid, "clear", "medium", midQ) &&
      matchesConditionUi(wearMid, "clear", "medium", midQ),
    `wxWearIgnoreInvalid: ${JSON.stringify({ wearIgnored, wearMid })}`
  );

  // Fitting a new set of tyres always starts on fresh rubber.
  const refit = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      result: t.setTyre("medium"),
      wear: t.tyreWear,
      infoWear: t.weatherInfo.wear,
      handling: t.handling,
      stats: t.stats,
      storedTyre: window.localStorage.getItem("tarmac.tyre"),
      life: document.getElementById("tyre-life").textContent,
      note: document.getElementById("tyre-note").textContent,
    };
  });
  check(
    "wxFreshTyre",
    refit.result === true &&
      refit.wear === 0 &&
      refit.infoWear === 0 &&
      refit.storedTyre === "medium" &&
      JSON.stringify(refit.handling) === JSON.stringify(refit.stats) &&
      refit.life === "100%" &&
      refit.note === "MEDIUM · MATCHED · Balanced pace · race default",
    `wxFreshTyre: ${JSON.stringify(refit)}`
  );

  // Driving on softs accrues wear per metre: the HUD life bar and the
  // quantised handling both track the live number, and quitting resets it.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("clear");
    t.setTyre("soft");
    t.startEngine();
    t.skipCountdown();
  });
  await page.waitForFunction(() => window.__tarmac.snapshot().running, null, {
    timeout: 15000,
  });
  await page.keyboard.down("w");
  try {
    await page.waitForFunction(() => window.__tarmac.tyreWear > 0.0002, null, {
      timeout: 30000,
    });
  } finally {
    await page.keyboard.up("w");
  }
  // Pause right away so the snapshot is not racing a still-rolling car.
  await page.keyboard.press("Escape");
  await page
    .waitForFunction(() => window.__tarmac.snapshot().paused, null, { timeout: 5000 })
    .catch(() => {});
  await page.waitForTimeout(150);
  const driveWear = await page.evaluate(readConditions);
  const driveQ = Math.floor(driveWear.tyreWear * 200) / 200;
  const driveLife = Math.max(
    0,
    Math.min(100, Math.round((1 - driveWear.tyreWear) * 100))
  );
  const driveFactors = conditionFactors("clear", "soft", driveQ);
  check(
    "wxDriveWear",
    driveWear.mode === "hotlap" &&
      driveWear.running === true &&
      driveWear.weather === "clear" &&
      driveWear.tyre === "soft" &&
      driveWear.tyreWear > 0.0002 &&
      driveWear.tyreWear < 0.05 &&
      driveWear.info.wear === driveWear.tyreWear &&
      driveWear.snapshot.tyreWear === driveWear.tyreWear &&
      Math.abs(driveWear.info.wearPerLap - 1 / 1.8) < 1e-12 &&
      driveQ === Math.floor(driveWear.info.wear * 200) / 200 &&
      matchesFactors(driveWear, "clear", "soft", driveQ) &&
      driveWear.tyreLife === `${driveLife}%` &&
      driveWear.tyreFill === `${driveLife}%` &&
      driveWear.lifeVal === `${driveLife}%` &&
      driveWear.lifeFill === `${driveLife}%` &&
      driveWear.weatherGrip === `${formatWeatherGrip(driveFactors.grip)} GRIP` &&
      driveWear.tyreNote === "SOFT · OPTIMAL · Maximum grip · short life" &&
      driveWear.tyreTone === "optimal" &&
      driveWear.tyreRow === "soft" &&
      driveWear.tyreDot === "S" &&
      driveWear.enabledConditions,
    `wxDriveWear: ${JSON.stringify(driveWear)}`
  );

  await page.evaluate(() => window.__tarmac.quitToMenu());
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.mode === "hotlap" && !snap.running;
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(180);
  const afterQuit = await page.evaluate(readConditions);
  check(
    "wxQuitResetsWear",
    afterQuit.mode === "hotlap" &&
      afterQuit.running === false &&
      afterQuit.weather === "clear" &&
      afterQuit.tyre === "soft" &&
      afterQuit.tyreWear === 0 &&
      afterQuit.info.wear === 0 &&
      matchesFactors(afterQuit, "clear", "soft", 0) &&
      matchesConditionUi(afterQuit, "clear", "soft", 0) &&
      afterQuit.tyreLife === "100%" &&
      afterQuit.tyreFill === "100%",
    `wxQuitResetsWear: ${JSON.stringify(afterQuit)}`
  );

  // Challenge events lock the conditions to the seeded weather and tyre,
  // refuse edits without touching stored garage preferences, and restore the
  // player's own setup (fresh tyres) on exit.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("overcast");
    t.setTyre("hard");
    t.setTyreWear(0.25);
  });
  const beforeLock = await page.evaluate(readConditions);
  await page.evaluate(() => window.__tarmac.openChallenges());
  await page.waitForFunction(
    () => !document.getElementById("challenge-modal").hidden,
    null,
    { timeout: 10000 }
  );
  const dailyTile = await page.evaluate(() => {
    const daily = window.__tarmac.daily();
    return {
      daily,
      meta:
        document.querySelector(".challenge-tile.daily .challenge-meta")?.textContent ?? null,
      tiles: document.querySelectorAll(".challenge-tile").length,
    };
  });
  const dailyWeatherLabel = WEATHERS[dailyTile.daily.weatherId].label;
  const dailyTyreName = TYRES[dailyTile.daily.tyreId].name;
  check(
    "wxChallengeTile",
    dailyTile.tiles >= 2 &&
      typeof dailyTile.meta === "string" &&
      dailyTile.meta.includes(`${dailyTile.daily.laps} LAPS`) &&
      dailyTile.meta.includes(` · ${dailyWeatherLabel} · ${dailyTyreName} TYRES`) &&
      dailyTile.daily.weatherId === dailyWeatherLabel.toLowerCase().replace(" ", "_") &&
      dailyTile.daily.tyreId === dailyTyreName.toLowerCase() &&
      beforeLock.weather === "overcast" &&
      beforeLock.tyre === "hard" &&
      beforeLock.tyreWear === 0.25 &&
      beforeLock.storedWeather === "overcast" &&
      beforeLock.storedTyre === "hard" &&
      beforeLock.tyreNote === "HARD · MATCHED · Most durable · longer stints" &&
      beforeLock.tyreTone === "matched",
    `wxChallengeTile: ${JSON.stringify(dailyTile)}`
  );

  await page.evaluate(() => window.__tarmac.startChallenge(window.__tarmac.daily()));
  await page.waitForFunction(() => window.__tarmac.snapshot().mode === "challenge", null, {
    timeout: 15000,
  });
  await page.waitForTimeout(250);
  const locked = await page.evaluate(() => {
    const t = window.__tarmac;
    const challenge = t.challenge;
    const before = {
      weather: t.weather,
      tyre: t.tyre,
      wear: t.tyreWear,
      storedWeather: window.localStorage.getItem("tarmac.weather"),
      storedTyre: window.localStorage.getItem("tarmac.tyre"),
    };
    const refusedWeather = t.setWeather("clear");
    const refusedTyre = t.setTyre("soft");
    const buttons = Array.from(
      document.querySelectorAll(
        "#tyre-picker [data-tyre], #weather-picker [data-weather]"
      )
    );
    return {
      mode: t.snapshot().mode,
      running: t.snapshot().running,
      challenge: challenge
        ? {
            id: challenge.id,
            weatherId: challenge.weatherId,
            tyreId: challenge.tyreId,
            layoutId: challenge.layoutId,
            carId: challenge.carId,
            tune: challenge.tune,
          }
        : null,
      layout: t.track.id,
      car: t.carId,
      before,
      after: {
        weather: t.weather,
        tyre: t.tyre,
        wear: t.tyreWear,
        storedWeather: window.localStorage.getItem("tarmac.weather"),
        storedTyre: window.localStorage.getItem("tarmac.tyre"),
      },
      refusedWeather,
      refusedTyre,
      buttonCount: buttons.length,
      disabledCount: buttons.filter((button) => button.disabled).length,
      chip: document.getElementById("weather-badge").dataset.weather,
      tyreRow: document.getElementById("tyre-row").dataset.tyre,
      weatherLabel: document.getElementById("weather-label").textContent,
      weatherGrip: document.getElementById("weather-grip").textContent,
      tyreName: document.getElementById("tyre-name").textContent,
      tyreNote: document.getElementById("tyre-note").textContent,
      tyreTone: document.getElementById("tyre-note").dataset.tone,
      tyreLife: document.getElementById("tyre-life").textContent,
      tyreDot: document.getElementById("tyre-dot").textContent,
      info: t.weatherInfo,
      stats: t.stats,
      handling: t.handling,
    };
  });
  const lockedW = locked.challenge?.weatherId;
  const lockedT = locked.challenge?.tyreId;
  const lockedFactors = conditionFactors(lockedW, lockedT, 0);
  const lockedStatus = tyreStatus(lockedT, lockedW);
  check(
    "wxChallengeLock",
    locked.mode === "challenge" &&
      locked.running === true &&
      Boolean(locked.challenge) &&
      locked.before.weather === lockedW &&
      locked.before.tyre === lockedT &&
      locked.before.wear === 0 &&
      locked.before.storedWeather === "overcast" &&
      locked.before.storedTyre === "hard" &&
      locked.refusedWeather === false &&
      locked.refusedTyre === false &&
      locked.after.weather === lockedW &&
      locked.after.tyre === lockedT &&
      locked.after.wear === 0 &&
      locked.after.storedWeather === "overcast" &&
      locked.after.storedTyre === "hard" &&
      locked.buttonCount === 9 &&
      locked.disabledCount === 9 &&
      locked.chip === lockedW &&
      locked.tyreRow === lockedT &&
      locked.weatherLabel === WEATHERS[lockedW].label &&
      locked.weatherGrip === `${formatWeatherGrip(lockedFactors.grip)} GRIP` &&
      locked.tyreName === TYRES[lockedT].name &&
      locked.tyreNote ===
        `${TYRES[lockedT].name} · ${lockedStatus.label} · ${TYRES[lockedT].blurb}` &&
      locked.tyreTone === lockedStatus.tone &&
      locked.tyreLife === "100%" &&
      locked.tyreDot === TYRES[lockedT].code &&
      locked.info.weather === lockedW &&
      locked.info.tyre === lockedT &&
      locked.info.wetness === WEATHERS[lockedW].wetness &&
      locked.info.rainVisible === WEATHERS[lockedW].rain > 0 &&
      Math.abs(locked.info.gripFactor - lockedFactors.grip) < 1e-12 &&
      Math.abs(locked.info.wearPerLap - lockedFactors.wearPerLap) < 1e-12 &&
      // A challenge applies its own fixed tune, so handling scales the
      // event's tuned base stats, not the plain garage `stats` (default tune).
      Math.abs(locked.handling.grip - locked.info.baseGrip * lockedFactors.grip) < 1e-9 &&
      Math.abs(
        locked.handling.grip - locked.stats.grip * locked.challenge.tune.grip * lockedFactors.grip
      ) < 1e-9 &&
      Math.abs(
        locked.handling.power - locked.stats.power * locked.challenge.tune.power * lockedFactors.power
      ) < 1e-9 &&
      Math.abs(
        locked.handling.brakes - locked.stats.brakes * locked.challenge.tune.brakes * lockedFactors.brakes
      ) < 1e-9 &&
      Math.abs(
        locked.handling.steering -
          locked.stats.steering * locked.challenge.tune.steering * lockedFactors.steering
      ) < 1e-9,
    `wxChallengeLock: ${JSON.stringify(locked)}`
  );

  await page.evaluate(() => window.__tarmac.quitToMenu());
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.mode === "hotlap" && !snap.running;
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(180);
  const restored = await page.evaluate(readConditions);
  check(
    "wxChallengeRestore",
    restored.mode === "hotlap" &&
      restored.running === false &&
      restored.layout === beforeLock.layout &&
      restored.car === beforeLock.car &&
      restored.weather === "overcast" &&
      restored.tyre === "hard" &&
      restored.tyreWear === 0 &&
      restored.storedWeather === "overcast" &&
      restored.storedTyre === "hard" &&
      restored.enabledConditions &&
      restored.info.wetness === 0.08 &&
      matchesFactors(restored, "overcast", "hard", 0) &&
      matchesConditionUi(restored, "overcast", "hard", 0) &&
      matchesScene(restored, "overcast") &&
      matchesWeatherBody(restored, "overcast") &&
      matchesTyreBody(restored, "hard", 0),
    `wxChallengeRestore: ${JSON.stringify({ beforeLock, restored })}`
  );

  // Persistence: the stored overcast/hard garage setup survives a reload.
  await page.goto("http://localhost:5173/", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page
    .waitForFunction(
      () => {
        const status = window.__tarmac?.modelStatus;
        return status && status !== "loading";
      },
      null,
      { timeout: 60000 }
    )
    .catch(() => {});
  await page.waitForTimeout(700);
  const reloaded = await page.evaluate(readConditions);
  const overcastHard = conditionFactors("overcast", "hard", 0);
  check(
    "wxPersist",
    reloaded.mode === "hotlap" &&
      reloaded.running === false &&
      reloaded.weather === "overcast" &&
      reloaded.tyre === "hard" &&
      reloaded.tyreWear === 0 &&
      reloaded.storedWeather === "overcast" &&
      reloaded.storedTyre === "hard" &&
      reloaded.enabledConditions &&
      matchesFactors(reloaded, "overcast", "hard", 0) &&
      matchesConditionUi(reloaded, "overcast", "hard", 0) &&
      matchesScene(reloaded, "overcast") &&
      matchesWeatherBody(reloaded, "overcast") &&
      matchesTyreBody(reloaded, "hard", 0) &&
      reloaded.weatherLabel === "OVERCAST" &&
      reloaded.weatherGrip === `${formatWeatherGrip(overcastHard.grip)} GRIP` &&
      reloaded.weatherGrip === "92% GRIP" &&
      reloaded.info.wetness === 0.08 &&
      reloaded.info.rain === 0 &&
      reloaded.info.rainVisible === false &&
      reloaded.info.rainCount === 0 &&
      reloaded.info.sunStrength === 0.35 &&
      reloaded.info.sunIntensity === 1.45 &&
      reloaded.info.exposure === 0.98 &&
      reloaded.info.skyTop === 0x4a5d73 &&
      reloaded.info.fogColor === 0xb2bcc6 &&
      Math.abs(reloaded.info.fogNear - 520 * 0.85) < 1e-9 &&
      Math.abs(reloaded.info.fogFar - reloaded.trackFogFar * 0.84) < 1e-9 &&
      reloaded.tyreNote === "HARD · MATCHED · Most durable · longer stints" &&
      reloaded.tyreTone === "matched",
    `wxPersist: ${JSON.stringify(reloaded)}`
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
