import * as THREE from "three";

export const TRACK = {
  halfWidth: 7,
  kerbWidth: 1.15,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const TAU = Math.PI * 2;

// Closed-loop circuit builder. Control points are traced in lap order on a
// normalised sketch, smoothed with Chaikin corner cutting, centred on the
// origin and uniformly scaled so the racing line matches the real circuit
// length. pathAt(t) is arc-length parameterised, so `t` advances at constant
// speed around the lap regardless of how dense the sketch was.
function loopLayout(def) {
  const { control, smooth = 3, ...meta } = def;
  let pts = control.map(([x, z]) => ({ x, z }));
  for (let k = 0; k < smooth; k += 1) {
    const next = [];
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      next.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    pts = next;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  for (const p of pts) {
    p.x -= cx;
    p.z -= cz;
  }

  // Shoelace winding: a loop whose interior lies on the +offset side has a
  // negative signed area. The pit lane is always cut on the infield side, so
  // `pitSide` flips with the winding instead of being hardcoded to -1.
  let doubleArea = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    doubleArea += a.x * b.z - b.x * a.z;
  }

  const cum = [0];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = cum[pts.length];
  const scale = meta.length / total;
  for (const p of pts) {
    p.x *= scale;
    p.z *= scale;
  }
  for (let i = 0; i < cum.length; i += 1) cum[i] *= scale;

  const count = pts.length;
  return {
    ...meta,
    pitSide: doubleArea > 0 ? -1 : 1,
    pathAt(t) {
      const frac = ((t % 1) + 1) % 1;
      const d = frac * meta.length;
      // Invariant: cum[lo] <= d < cum[hi]. Decrementing hi to mid - 1 skipped
      // the correct interval and left runs of consecutive samples on the same
      // point (zero-length segments with a zero tangent, which collapsed
      // trackside structures onto the racing line).
      let lo = 0;
      let hi = count;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= d) lo = mid;
        else hi = mid;
      }
      const a = pts[lo];
      const b = pts[(lo + 1) % count];
      const span = cum[lo + 1] - cum[lo] || 1;
      const f = clamp((d - cum[lo]) / span, 0, 1);
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f };
    },
  };
}

// The complete 24-round calendar of the 2026 FIA Formula One World
// Championship. Each control-point sketch follows the character of its venue
// (chicanes, hairpins, esses, long straights) and is normalised to the
// circuit's official lap length; elevation profiles follow the terrain of each
// venue (flat street circuits, climbing Spa and Austria, rolling Suzuka).
export const LAYOUTS = {
  // Autodromo Nazionale Monza — the Temple of Speed. Long pit straight into
  // the Rettifilo chicane, Curva Grande, Roggia, the two Lesmos, the Serraglio
  // back straight, Ascari and the long Parabolica sweep onto the straight.
  monza: loopLayout({
    id: "monza",
    name: "MONZA",
    label: "Autodromo Nazionale Monza",
    abbr: "MONZA",
    spec: "5.793 km · 11 turns · Road",
    surface: "ROAD",
    length: 5793,
    segments: 800,
    terrainSize: 4800,
    treeMax: 1500,
    bushMax: 800,
    ridgeScale: 1.75,
    fogFar: 3600,
    smooth: 3,
    control: [
      [-0.20, 0.585], [0.10, 0.585], [0.36, 0.57], [0.50, 0.53],
      [0.585, 0.455], [0.605, 0.39], [0.56, 0.35], [0.585, 0.30],
      [0.655, 0.245], [0.71, 0.14], [0.71, 0.02], [0.655, -0.065],
      [0.585, -0.12], [0.63, -0.16], [0.60, -0.225],
      [0.52, -0.27], [0.47, -0.34], [0.46, -0.42], [0.39, -0.47], [0.30, -0.48],
      [0.02, -0.50], [-0.24, -0.52],
      [-0.30, -0.47], [-0.345, -0.545], [-0.41, -0.53], [-0.45, -0.58], [-0.50, -0.53],
      [-0.60, -0.44], [-0.70, -0.32], [-0.77, -0.18], [-0.80, -0.02],
      [-0.79, 0.14], [-0.74, 0.29], [-0.65, 0.42], [-0.53, 0.52], [-0.38, 0.58], [-0.29, 0.585],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        2.4 * Math.sin(a + 0.4) +
        1.3 * Math.sin(2 * a + 1.6) +
        0.6 * Math.sin(3 * a + 0.2)
      );
    },
  }),

  // Circuit de Monaco — a tight street loop: Sainte Devote climbs past Beau
  // Rivage and Massenet to Casino Square, drops through Mirabeau into the
  // Grand Hotel hairpin, then Portier, the tunnel, the harbour chicane,
  // swimming pool, Rascasse and Antony Noghes.
  monaco: loopLayout({
    id: "monaco",
    name: "MONACO",
    label: "Circuit de Monaco",
    abbr: "MONACO",
    spec: "3.337 km · 19 turns · Street",
    surface: "STREET",
    length: 3337,
    segments: 700,
    terrainSize: 3200,
    treeMax: 950,
    bushMax: 500,
    ridgeScale: 1.15,
    fogFar: 2400,
    smooth: 3,
    control: [
      [-0.14, 0.50], [0.06, 0.50], [0.22, 0.495], [0.34, 0.47],
      [0.425, 0.405], [0.455, 0.315], [0.475, 0.22], [0.535, 0.135],
      [0.54, 0.045], [0.47, -0.03], [0.36, -0.065], [0.24, -0.075],
      [0.13, -0.06], [0.075, -0.02], [0.025, 0.02], [0.02, 0.07], [0.065, 0.095],
      [0.14, 0.105], [0.185, 0.175], [0.13, 0.215], [0.02, 0.225],
      [-0.16, 0.23], [-0.32, 0.245], [-0.42, 0.27], [-0.475, 0.31], [-0.46, 0.37],
      [-0.51, 0.42], [-0.50, 0.475], [-0.44, 0.49], [-0.45, 0.535],
      [-0.42, 0.55], [-0.36, 0.57], [-0.30, 0.545], [-0.27, 0.51],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        3.6 * Math.sin(a - 0.2) +
        2.2 * Math.sin(2 * a + 0.8) +
        0.8 * Math.sin(3 * a + 2.1)
      );
    },
  }),

  // Silverstone Circuit — fast and flowing: Abbey and Farm sweep into the
  // Village/Loop/Aintree complex, the Wellington straight runs to
  // Brooklands and Luffield, then Copse, the Maggotts-Becketts-Chapel esses,
  // the Hangar straight, Stowe, Vale and Club back onto the Wing straight.
  silverstone: loopLayout({
    id: "silverstone",
    name: "SILVERSTONE",
    label: "Silverstone Circuit",
    abbr: "SILVER",
    spec: "5.891 km · 18 turns · Road",
    surface: "ROAD",
    length: 5891,
    segments: 820,
    terrainSize: 5000,
    treeMax: 1550,
    bushMax: 780,
    ridgeScale: 1.75,
    fogFar: 3600,
    smooth: 3,
    control: [
      [-0.22, 0.56], [0.04, 0.56], [0.28, 0.555], [0.42, 0.53],
      [0.54, 0.47], [0.60, 0.38], [0.61, 0.29],
      [0.59, 0.205], [0.53, 0.155], [0.53, 0.085], [0.465, 0.06],
      [0.405, 0.10], [0.425, 0.165], [0.37, 0.20], [0.30, 0.16],
      [0.14, 0.08], [-0.06, 0.00], [-0.24, -0.06],
      [-0.38, -0.10], [-0.50, -0.09], [-0.60, -0.02], [-0.64, 0.08],
      [-0.63, 0.19], [-0.56, 0.25], [-0.615, 0.31], [-0.545, 0.37],
      [-0.60, 0.43], [-0.575, 0.49], [-0.53, 0.55], [-0.45, 0.575],
      [-0.34, 0.575],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        2.2 * Math.sin(a + 0.7) +
        1.4 * Math.sin(2 * a + 2.4) +
        0.5 * Math.sin(3 * a + 0.9)
      );
    },
  }),

  // Circuit de Spa-Francorchamps — La Source hairpin, the Eau Rouge/Raidillon
  // climb onto the Kemmel straight, Les Combes, the long descent through
  // Rivage and Pouhon, Stavelot, Blanchimont and the Bus Stop chicane. The
  // elevation profile climbs to a plateau after Raidillon and drops ~30 m
  // through the middle sector before rising back to the start line.
  spa: loopLayout({
    id: "spa",
    name: "SPA",
    label: "Circuit de Spa-Francorchamps",
    abbr: "SPA",
    spec: "7.004 km · 19 turns · Road",
    surface: "ROAD",
    length: 7004,
    segments: 860,
    terrainSize: 5600,
    treeMax: 1750,
    bushMax: 860,
    ridgeScale: 1.85,
    fogFar: 3700,
    smooth: 3,
    control: [
      [-0.14, 0.58], [-0.30, 0.58], [-0.44, 0.555], [-0.53, 0.51],
      [-0.575, 0.44], [-0.55, 0.375], [-0.49, 0.35], [-0.45, 0.30],
      [-0.41, 0.23], [-0.33, 0.15], [-0.22, 0.075], [-0.06, -0.005],
      [0.11, -0.095], [0.28, -0.19], [0.40, -0.275], [0.46, -0.40],
      [0.50, -0.52], [0.58, -0.635], [0.67, -0.60], [0.665, -0.46],
      [0.645, -0.34], [0.665, -0.22], [0.60, -0.12], [0.63, -0.005],
      [0.655, 0.10], [0.58, 0.21], [0.595, 0.34], [0.50, 0.43],
      [0.38, 0.50], [0.24, 0.54], [0.12, 0.60], [0.04, 0.55], [-0.02, 0.58],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        17.5 -
        15.5 * Math.cos(a - 1.15) +
        3.2 * Math.sin(2 * a + 0.7) +
        1.6 * Math.sin(3 * a + 2.5)
      );
    },
  }),

  // Autódromo José Carlos Pace (Interlagos) — run anti-clockwise: the Senna
  // S descends off the start straight, Curva do Sol feeds the Reta Oposta,
  // then Descida do Lago, the Ferradura hairpin, Laranjinha, Pinheirinho,
  // Bico de Pato, Mergulho and Junção climb back onto the main straight.
  interlagos: loopLayout({
    id: "interlagos",
    name: "INTERLAGOS",
    label: "Autódromo José Carlos Pace",
    abbr: "INTER",
    spec: "4.309 km · 15 turns · Road",
    surface: "ROAD",
    length: 4309,
    segments: 760,
    terrainSize: 4200,
    treeMax: 1300,
    bushMax: 660,
    ridgeScale: 1.55,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.20, 0.55], [0.05, 0.55], [0.28, 0.545], [0.42, 0.52],
      [0.48, 0.45], [0.44, 0.39], [0.48, 0.33], [0.56, 0.25],
      [0.62, 0.14], [0.60, 0.02], [0.50, -0.08], [0.34, -0.14],
      [0.10, -0.20], [-0.12, -0.225], [-0.32, -0.245], [-0.485, -0.22],
      [-0.58, -0.13], [-0.60, -0.015], [-0.55, 0.085], [-0.44, 0.12],
      [-0.31, 0.13], [-0.22, 0.19], [-0.10, 0.16], [-0.05, 0.24],
      [-0.14, 0.33], [-0.25, 0.34], [-0.33, 0.42], [-0.30, 0.50],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        4.2 * Math.sin(a + 0.6) +
        2.6 * Math.sin(2 * a + 2.0) +
        1.1 * Math.sin(3 * a + 0.5)
      );
    },
  }),

  // Albert Park Circuit — Melbourne. A parkland loop around the lake: long
  // start straight into the fast Turns 1-3, the lakeside sweep, the chicane
  // at Turns 9-10 and the tight final complex onto the main straight.
  melbourne: loopLayout({
    id: "melbourne",
    name: "MELBOURNE",
    label: "Albert Park Circuit",
    abbr: "AUS",
    spec: "5.278 km · 14 turns · Park",
    surface: "PARK",
    length: 5278,
    segments: 780,
    terrainSize: 4600,
    treeMax: 1450,
    bushMax: 760,
    ridgeScale: 1.5,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.55, 0.44], [-0.25, 0.44], [0.05, 0.445], [0.32, 0.44],
      [0.48, 0.41], [0.56, 0.34], [0.57, 0.25], [0.51, 0.19],
      [0.56, 0.12], [0.51, 0.05], [0.55, -0.03], [0.50, -0.12],
      [0.53, -0.22], [0.46, -0.31], [0.47, -0.40], [0.38, -0.47],
      [0.25, -0.48], [0.15, -0.43], [0.08, -0.50], [-0.03, -0.52],
      [-0.17, -0.48], [-0.31, -0.42], [-0.43, -0.34], [-0.51, -0.22],
      [-0.54, -0.08], [-0.56, 0.08], [-0.57, 0.24], [-0.58, 0.36],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        2.2 * Math.sin(a + 0.5) +
        1.4 * Math.sin(2 * a + 1.3) +
        0.5 * Math.sin(3 * a + 0.4)
      );
    },
  }),

  // Shanghai International Circuit — the "Shang" snail: a long start straight
  // into the tightening Turns 1-4 spiral, the back section, the multi-apex
  // complex and the long hairpin point onto the main straight.
  shanghai: loopLayout({
    id: "shanghai",
    name: "SHANGHAI",
    label: "Shanghai International Circuit",
    abbr: "CHN",
    spec: "5.451 km · 16 turns · Road",
    surface: "ROAD",
    length: 5451,
    segments: 800,
    terrainSize: 4800,
    treeMax: 1400,
    bushMax: 720,
    ridgeScale: 1.55,
    fogFar: 3400,
    smooth: 3,
    control: [
      [-0.45, -0.45], [-0.15, -0.45], [0.15, -0.45], [0.38, -0.43],
      [0.52, -0.38], [0.58, -0.29], [0.55, -0.20], [0.59, -0.11],
      [0.53, -0.02], [0.56, 0.08], [0.51, 0.16], [0.54, 0.25],
      [0.47, 0.33], [0.36, 0.39], [0.18, 0.43], [-0.02, 0.45],
      [-0.22, 0.44], [-0.40, 0.41], [-0.52, 0.35], [-0.58, 0.25],
      [-0.60, 0.13], [-0.56, 0.03], [-0.58, -0.07], [-0.54, -0.16],
      [-0.40, -0.18], [-0.20, -0.18], [0.02, -0.18], [0.20, -0.19],
      [0.30, -0.24], [0.28, -0.31], [0.18, -0.33], [0.00, -0.32],
      [-0.20, -0.31], [-0.38, -0.31], [-0.52, -0.32], [-0.58, -0.38],
      [-0.55, -0.44],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        3.0 * Math.sin(a + 0.3) +
        1.6 * Math.sin(2 * a + 1.9) +
        0.6 * Math.sin(3 * a + 0.8)
      );
    },
  }),

  // Suzuka International Racing Course — the only figure-eight on the
  // calendar, traced here as a flowing loop with the first-curve sweep, the
  // climbing esses, the Degner curves, the hairpin and the 130R sweep.
  suzuka: loopLayout({
    id: "suzuka",
    name: "SUZUKA",
    label: "Suzuka International Racing Course",
    abbr: "JPN",
    spec: "5.807 km · 18 turns · Road",
    surface: "ROAD",
    length: 5807,
    segments: 810,
    terrainSize: 5000,
    treeMax: 1600,
    bushMax: 800,
    ridgeScale: 1.7,
    fogFar: 3500,
    smooth: 3,
    control: [
      [-0.46, -0.42], [-0.18, -0.41], [0.10, -0.40], [0.35, -0.40],
      [0.50, -0.36], [0.58, -0.27], [0.56, -0.17], [0.61, -0.08],
      [0.56, 0.02], [0.61, 0.12], [0.56, 0.22], [0.58, 0.32],
      [0.48, 0.40], [0.34, 0.44], [0.18, 0.42], [0.04, 0.46],
      [-0.12, 0.48], [-0.26, 0.46], [-0.38, 0.42], [-0.46, 0.34],
      [-0.42, 0.26], [-0.48, 0.18], [-0.44, 0.10], [-0.50, 0.02],
      [-0.46, -0.06], [-0.52, -0.14], [-0.48, -0.22], [-0.54, -0.30],
      [-0.60, -0.38], [-0.54, -0.45],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        11.0 * Math.sin(a + 0.8) +
        5.0 * Math.sin(2 * a + 2.2) +
        2.2 * Math.sin(3 * a + 0.4)
      );
    },
  }),

  // Bahrain International Circuit — a stop-and-go desert loop built around a
  // long start straight, the Turn 1 braking zone, the Turn 8 hairpin and the
  // floodlit final sector.
  bahrain: loopLayout({
    id: "bahrain",
    name: "BAHRAIN",
    label: "Bahrain International Circuit",
    abbr: "BHR",
    spec: "5.412 km · 15 turns · Road",
    surface: "ROAD",
    length: 5412,
    segments: 790,
    terrainSize: 5000,
    treeMax: 1000,
    bushMax: 520,
    ridgeScale: 1.65,
    fogFar: 3500,
    smooth: 3,
    control: [
      [-0.55, 0.35], [-0.20, 0.36], [0.15, 0.37], [0.45, 0.36],
      [0.57, 0.29], [0.61, 0.18], [0.55, 0.10], [0.60, 0.00],
      [0.55, -0.10], [0.60, -0.22], [0.55, -0.33], [0.45, -0.42],
      [0.30, -0.46], [0.14, -0.44], [0.02, -0.48], [-0.14, -0.50],
      [-0.32, -0.48], [-0.46, -0.42], [-0.56, -0.32], [-0.60, -0.20],
      [-0.56, -0.10], [-0.62, 0.00], [-0.57, 0.10], [-0.62, 0.20],
      [-0.56, 0.29],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        3.5 * Math.sin(a + 0.2) +
        1.8 * Math.sin(2 * a + 1.1) +
        0.7 * Math.sin(3 * a + 2.4)
      );
    },
  }),

  // Jeddah Corniche Circuit — the fastest street circuit in F1: a long,
  // narrow ribbon of high-speed sweeps along the Red Sea corniche ending in
  // the tight final corners and the short run to the line.
  jeddah: loopLayout({
    id: "jeddah",
    name: "JEDDAH",
    label: "Jeddah Corniche Circuit",
    abbr: "JED",
    spec: "6.174 km · 27 turns · Street",
    surface: "STREET",
    length: 6174,
    segments: 840,
    terrainSize: 4600,
    treeMax: 850,
    bushMax: 460,
    ridgeScale: 1.35,
    fogFar: 3000,
    smooth: 3,
    control: [
      [-0.55, 0.22], [-0.25, 0.24], [0.05, 0.26], [0.30, 0.27],
      [0.48, 0.24], [0.58, 0.17], [0.56, 0.08], [0.62, 0.00],
      [0.58, -0.09], [0.62, -0.18], [0.55, -0.27], [0.45, -0.34],
      [0.30, -0.36], [0.15, -0.34], [0.02, -0.38], [-0.12, -0.42],
      [-0.26, -0.40], [-0.36, -0.42], [-0.34, -0.34], [-0.42, -0.28],
      [-0.50, -0.30], [-0.58, -0.24], [-0.56, -0.15], [-0.62, -0.07],
      [-0.57, 0.03], [-0.61, 0.12], [-0.58, 0.19],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        2.0 * Math.sin(a + 0.6) +
        1.2 * Math.sin(2 * a + 1.5) +
        0.5 * Math.sin(3 * a + 2.2)
      );
    },
  }),

  // Miami International Autodrome — a purpose-built circuit around the Hard
  // Rock Stadium: a long start straight, a tight stadium infield section and
  // the sweeping 180-degree final complex onto the main straight.
  miami: loopLayout({
    id: "miami",
    name: "MIAMI",
    label: "Miami International Autodrome",
    abbr: "MIA",
    spec: "5.412 km · 19 turns · Road",
    surface: "ROAD",
    length: 5412,
    segments: 790,
    terrainSize: 4800,
    treeMax: 1250,
    bushMax: 680,
    ridgeScale: 1.45,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.55, 0.25], [-0.25, 0.26], [0.05, 0.27], [0.32, 0.28],
      [0.50, 0.24], [0.60, 0.15], [0.58, 0.04], [0.50, -0.02],
      [0.38, -0.04], [0.30, -0.10], [0.34, -0.18], [0.44, -0.20],
      [0.54, -0.25], [0.56, -0.35], [0.46, -0.43], [0.30, -0.45],
      [0.14, -0.42], [0.00, -0.46], [-0.16, -0.48], [-0.32, -0.45],
      [-0.46, -0.38], [-0.56, -0.28], [-0.60, -0.15], [-0.56, -0.03],
      [-0.62, 0.08], [-0.57, 0.18],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        1.2 * Math.sin(a + 0.4) +
        0.8 * Math.sin(2 * a + 1.7) +
        0.4 * Math.sin(3 * a + 0.9)
      );
    },
  }),

  // Circuit Gilles Villeneuve — Montreal's island park circuit: the long
  // Casino straight, the Turn 6 hairpin at the far end, the Pont de la
  // Concorde back straight and the tight final chicane.
  montreal: loopLayout({
    id: "montreal",
    name: "MONTREAL",
    label: "Circuit Gilles Villeneuve",
    abbr: "CAN",
    spec: "4.361 km · 14 turns · Park",
    surface: "PARK",
    length: 4361,
    segments: 750,
    terrainSize: 4400,
    treeMax: 1400,
    bushMax: 740,
    ridgeScale: 1.45,
    fogFar: 3200,
    smooth: 3,
    control: [
      [-0.55, 0.30], [-0.25, 0.31], [0.05, 0.32], [0.35, 0.32],
      [0.50, 0.28], [0.58, 0.20], [0.60, 0.10], [0.55, 0.02],
      [0.47, -0.03], [0.50, -0.11], [0.58, -0.16], [0.56, -0.26],
      [0.46, -0.34], [0.32, -0.38], [0.16, -0.36], [0.04, -0.40],
      [-0.10, -0.44], [-0.26, -0.42], [-0.36, -0.46], [-0.48, -0.40],
      [-0.57, -0.31], [-0.61, -0.20], [-0.55, -0.12], [-0.60, -0.03],
      [-0.56, 0.06], [-0.61, 0.15], [-0.58, 0.24],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        3.5 * Math.sin(a + 0.5) +
        1.8 * Math.sin(2 * a + 1.8) +
        0.8 * Math.sin(3 * a + 0.7)
      );
    },
  }),

  // Circuit de Barcelona-Catalunya — the long main straight uphill to Turn 1,
  // the Turn 3 sweep, the back section and the final sector around the
  // stadium section onto the start/finish line.
  barcelona: loopLayout({
    id: "barcelona",
    name: "BARCELONA",
    label: "Circuit de Barcelona-Catalunya",
    abbr: "BCN",
    spec: "4.657 km · 14 turns · Road",
    surface: "ROAD",
    length: 4657,
    segments: 770,
    terrainSize: 4600,
    treeMax: 1350,
    bushMax: 700,
    ridgeScale: 1.55,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.55, 0.30], [-0.25, 0.31], [0.05, 0.32], [0.32, 0.32],
      [0.48, 0.29], [0.58, 0.22], [0.57, 0.12], [0.50, 0.06],
      [0.40, 0.04], [0.34, -0.02], [0.38, -0.09], [0.48, -0.13],
      [0.57, -0.19], [0.56, -0.28], [0.46, -0.35], [0.32, -0.38],
      [0.16, -0.35], [0.00, -0.36], [-0.14, -0.36], [-0.22, -0.41],
      [-0.30, -0.46], [-0.42, -0.47], [-0.52, -0.42], [-0.58, -0.33],
      [-0.60, -0.22], [-0.56, -0.13], [-0.62, -0.04], [-0.58, 0.06],
      [-0.60, 0.16], [-0.58, 0.24],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        7.0 * Math.sin(a + 0.7) +
        3.2 * Math.sin(2 * a + 2.0) +
        1.3 * Math.sin(3 * a + 0.5)
      );
    },
  }),

  // Red Bull Ring — Austria's short alpine circuit: a steep uphill run to
  // Turn 1, the fast downhill sweep through Turns 3-4, and the tight final
  // two corners back onto the start straight.
  austria: loopLayout({
    id: "austria",
    name: "AUSTRIA",
    label: "Red Bull Ring",
    abbr: "AUT",
    spec: "4.318 km · 10 turns · Road",
    surface: "ROAD",
    length: 4318,
    segments: 750,
    terrainSize: 4800,
    treeMax: 1550,
    bushMax: 800,
    ridgeScale: 1.8,
    fogFar: 3500,
    smooth: 3,
    control: [
      [-0.30, 0.50], [-0.05, 0.51], [0.18, 0.48], [0.34, 0.40],
      [0.44, 0.28], [0.48, 0.14], [0.42, 0.04], [0.48, -0.06],
      [0.44, -0.18], [0.50, -0.30], [0.42, -0.42], [0.28, -0.50],
      [0.10, -0.52], [-0.08, -0.48], [-0.24, -0.48], [-0.38, -0.40],
      [-0.46, -0.28], [-0.50, -0.14], [-0.44, -0.02], [-0.50, 0.10],
      [-0.46, 0.24], [-0.42, 0.38], [-0.36, 0.46],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        22.0 * Math.sin(a + 0.3) +
        8.5 * Math.sin(2 * a + 1.2) +
        2.5 * Math.sin(3 * a + 2.3)
      );
    },
  }),

  // Hungaroring — a tight, dusty bowl outside Budapest with a long start
  // straight, the Turn 1 downhill sweep and a constant sequence of medium-
  // speed corners with almost no rest.
  hungaroring: loopLayout({
    id: "hungaroring",
    name: "HUNGARORING",
    label: "Hungaroring",
    abbr: "HUN",
    spec: "4.381 km · 14 turns · Road",
    surface: "ROAD",
    length: 4381,
    segments: 755,
    terrainSize: 4600,
    treeMax: 1350,
    bushMax: 700,
    ridgeScale: 1.55,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.50, 0.28], [-0.20, 0.30], [0.08, 0.32], [0.30, 0.32],
      [0.42, 0.28], [0.46, 0.18], [0.40, 0.10], [0.44, 0.01],
      [0.52, -0.04], [0.58, -0.13], [0.54, -0.24], [0.44, -0.31],
      [0.30, -0.34], [0.18, -0.30], [0.08, -0.36], [-0.02, -0.43],
      [-0.16, -0.46], [-0.30, -0.43], [-0.42, -0.37], [-0.53, -0.29],
      [-0.59, -0.18], [-0.55, -0.07], [-0.61, 0.04], [-0.56, 0.15],
      [-0.59, 0.23],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        9.0 * Math.sin(a + 0.6) +
        4.0 * Math.sin(2 * a + 1.7) +
        1.5 * Math.sin(3 * a + 0.2)
      );
    },
  }),

  // Circuit Zandvoort — the Dutch dune circuit: a fast, banked sweep through
  // the opening corners, the technical middle sector and the flat-out final
  // banked corner onto the main straight.
  zandvoort: loopLayout({
    id: "zandvoort",
    name: "ZANDVOORT",
    label: "Circuit Zandvoort",
    abbr: "NED",
    spec: "4.259 km · 14 turns · Road",
    surface: "ROAD",
    length: 4259,
    segments: 745,
    terrainSize: 4400,
    treeMax: 1200,
    bushMax: 640,
    ridgeScale: 1.45,
    fogFar: 3100,
    smooth: 3,
    control: [
      [-0.50, 0.30], [-0.25, 0.38], [0.02, 0.42], [0.26, 0.40],
      [0.44, 0.32], [0.56, 0.20], [0.58, 0.08], [0.52, -0.02],
      [0.58, -0.12], [0.52, -0.24], [0.42, -0.34], [0.28, -0.40],
      [0.12, -0.38], [-0.02, -0.30], [-0.14, -0.20], [-0.28, -0.14],
      [-0.42, -0.14], [-0.54, -0.08], [-0.60, 0.03], [-0.57, 0.14],
      [-0.60, 0.23],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        5.0 * Math.sin(a + 0.4) +
        2.5 * Math.sin(2 * a + 1.6) +
        1.2 * Math.sin(3 * a + 0.8)
      );
    },
  }),

  // Madring — Madrid's modern street circuit around the IFEMA exhibition
  // centre: a long straight, a tight opening complex, sweeping mid-sector
  // curves and a final technical loop onto the start/finish line.
  madrid: loopLayout({
    id: "madrid",
    name: "MADRID",
    label: "Madring",
    abbr: "MAD",
    spec: "5.474 km · 22 turns · Road",
    surface: "ROAD",
    length: 5474,
    segments: 790,
    terrainSize: 4800,
    treeMax: 1150,
    bushMax: 620,
    ridgeScale: 1.5,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.52, 0.32], [-0.25, 0.33], [0.03, 0.34], [0.30, 0.34],
      [0.47, 0.30], [0.57, 0.22], [0.56, 0.12], [0.50, 0.05],
      [0.52, -0.03], [0.58, -0.10], [0.55, -0.20], [0.48, -0.27],
      [0.38, -0.30], [0.30, -0.36], [0.32, -0.44], [0.24, -0.49],
      [0.10, -0.48], [0.00, -0.42], [-0.12, -0.44], [-0.26, -0.46],
      [-0.40, -0.42], [-0.52, -0.35], [-0.59, -0.24], [-0.57, -0.12],
      [-0.62, 0.00], [-0.57, 0.12], [-0.60, 0.24],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        7.0 * Math.sin(a + 0.5) +
        3.5 * Math.sin(2 * a + 1.9) +
        1.5 * Math.sin(3 * a + 0.6)
      );
    },
  }),

  // Baku City Circuit — the Caspian street circuit: the huge flat-out run
  // past the old city walls, the tight castle section, the 2.2 km main
  // straight and the fast sweep back towards the waterfront.
  baku: loopLayout({
    id: "baku",
    name: "BAKU",
    label: "Baku City Circuit",
    abbr: "AZE",
    spec: "6.003 km · 20 turns · Street",
    surface: "STREET",
    length: 6003,
    segments: 830,
    terrainSize: 4600,
    treeMax: 850,
    bushMax: 460,
    ridgeScale: 1.35,
    fogFar: 3000,
    smooth: 3,
    control: [
      [-0.62, 0.20], [-0.35, 0.21], [-0.08, 0.22], [0.18, 0.23],
      [0.42, 0.23], [0.56, 0.20], [0.64, 0.12], [0.62, 0.02],
      [0.56, -0.06], [0.50, -0.12], [0.42, -0.14], [0.34, -0.10],
      [0.28, -0.18], [0.22, -0.24], [0.10, -0.25], [-0.04, -0.22],
      [-0.18, -0.23], [-0.30, -0.26], [-0.42, -0.27], [-0.54, -0.24],
      [-0.62, -0.16], [-0.58, -0.06], [-0.64, 0.04], [-0.60, 0.13],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        5.0 * Math.sin(a + 0.3) +
        2.5 * Math.sin(2 * a + 1.4) +
        1.0 * Math.sin(3 * a + 2.1)
      );
    },
  }),

  // Marina Bay Street Circuit — Singapore's floodlit street loop: a dense
  // sequence of 90-degree corners, the Anderson Bridge section and the long
  // final straight between the grandstands.
  singapore: loopLayout({
    id: "singapore",
    name: "SINGAPORE",
    label: "Marina Bay Street Circuit",
    abbr: "SGP",
    spec: "4.940 km · 19 turns · Street",
    surface: "STREET",
    length: 4940,
    segments: 760,
    terrainSize: 4200,
    treeMax: 900,
    bushMax: 500,
    ridgeScale: 1.25,
    fogFar: 2700,
    smooth: 3,
    control: [
      [-0.48, 0.36], [-0.18, 0.37], [0.10, 0.36], [0.34, 0.36],
      [0.48, 0.32], [0.56, 0.23], [0.54, 0.12], [0.46, 0.08],
      [0.36, 0.09], [0.30, 0.02], [0.36, -0.05], [0.46, -0.09],
      [0.54, -0.16], [0.52, -0.27], [0.42, -0.34], [0.28, -0.36],
      [0.16, -0.31], [0.06, -0.36], [-0.06, -0.41], [-0.22, -0.42],
      [-0.38, -0.39], [-0.50, -0.32], [-0.57, -0.21], [-0.52, -0.10],
      [-0.58, -0.01], [-0.54, 0.10], [-0.59, 0.20], [-0.56, 0.30],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        1.2 * Math.sin(a + 0.2) +
        0.7 * Math.sin(2 * a + 1.5) +
        0.3 * Math.sin(3 * a + 0.6)
      );
    },
  }),

  // Circuit of the Americas — Austin's signature uphill Turn 1 hairpin, the
  // fast esses through the middle, the long back straight and the stadium
  // section onto the main straight.
  austin: loopLayout({
    id: "austin",
    name: "AUSTIN",
    label: "Circuit of the Americas",
    abbr: "USA",
    spec: "5.513 km · 20 turns · Road",
    surface: "ROAD",
    length: 5513,
    segments: 800,
    terrainSize: 4900,
    treeMax: 1300,
    bushMax: 680,
    ridgeScale: 1.6,
    fogFar: 3400,
    smooth: 3,
    control: [
      [-0.36, -0.44], [-0.10, -0.43], [0.14, -0.42], [0.34, -0.41],
      [0.46, -0.37], [0.55, -0.29], [0.58, -0.18], [0.54, -0.07],
      [0.58, 0.03], [0.54, 0.13], [0.50, 0.23], [0.42, 0.32],
      [0.32, 0.38], [0.24, 0.44], [0.14, 0.47], [0.02, 0.46],
      [-0.10, 0.42], [-0.22, 0.38], [-0.34, 0.40], [-0.46, 0.44],
      [-0.56, 0.40], [-0.60, 0.31], [-0.54, 0.24], [-0.44, 0.22],
      [-0.36, 0.24], [-0.30, 0.18], [-0.34, 0.10], [-0.42, 0.04],
      [-0.48, -0.04], [-0.42, -0.12], [-0.34, -0.18], [-0.36, -0.26],
      [-0.44, -0.32], [-0.55, -0.36], [-0.60, -0.44], [-0.52, -0.50],
      [-0.42, -0.48],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        12.0 * Math.sin(a + 0.9) +
        5.0 * Math.sin(2 * a + 2.1) +
        2.0 * Math.sin(3 * a + 0.5)
      );
    },
  }),

  // Autódromo Hermanos Rodríguez — Mexico City's high-altitude circuit: the
  // long start straight, the fast esses, the stadium hairpin section and the
  // flat-out Peraltada onto the main straight.
  mexico: loopLayout({
    id: "mexico",
    name: "MEXICO",
    label: "Autódromo Hermanos Rodríguez",
    abbr: "MEX",
    spec: "4.304 km · 17 turns · Road",
    surface: "ROAD",
    length: 4304,
    segments: 750,
    terrainSize: 4600,
    treeMax: 1150,
    bushMax: 600,
    ridgeScale: 1.5,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.58, 0.20], [-0.30, 0.21], [0.00, 0.22], [0.28, 0.23],
      [0.48, 0.22], [0.60, 0.16], [0.62, 0.06], [0.56, -0.02],
      [0.46, -0.06], [0.36, -0.04], [0.30, -0.10], [0.34, -0.17],
      [0.42, -0.20], [0.36, -0.26], [0.24, -0.27], [0.10, -0.25],
      [-0.06, -0.24], [-0.22, -0.25], [-0.38, -0.26], [-0.50, -0.24],
      [-0.60, -0.20], [-0.58, -0.10], [-0.64, 0.00], [-0.60, 0.12],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        3.5 * Math.sin(a + 0.4) +
        1.8 * Math.sin(2 * a + 1.5) +
        0.8 * Math.sin(3 * a + 0.9)
      );
    },
  }),

  // Las Vegas Strip Circuit — a flat-out dash down the Strip and back, with
  // the tight Koval Lane chicane and the sweeping final corner onto the
  // start/finish straight.
  vegas: loopLayout({
    id: "vegas",
    name: "LAS VEGAS",
    label: "Las Vegas Strip Circuit",
    abbr: "LAS",
    spec: "6.201 km · 17 turns · Street",
    surface: "STREET",
    length: 6201,
    segments: 840,
    terrainSize: 4600,
    treeMax: 850,
    bushMax: 460,
    ridgeScale: 1.35,
    fogFar: 3000,
    smooth: 3,
    control: [
      [-0.64, 0.14], [-0.36, 0.155], [-0.08, 0.17], [0.20, 0.185],
      [0.44, 0.195], [0.60, 0.18], [0.68, 0.11], [0.66, 0.01],
      [0.58, -0.03], [0.48, -0.02], [0.40, -0.05], [0.46, -0.10],
      [0.56, -0.12], [0.64, -0.16], [0.60, -0.24], [0.48, -0.27],
      [0.30, -0.25], [0.10, -0.24], [-0.12, -0.25], [-0.34, -0.26],
      [-0.54, -0.25], [-0.64, -0.20], [-0.60, -0.10], [-0.66, 0.00],
      [-0.62, 0.08],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        1.0 * Math.sin(a + 0.3) +
        0.6 * Math.sin(2 * a + 1.2) +
        0.3 * Math.sin(3 * a + 0.7)
      );
    },
  }),

  // Lusail International Circuit — Qatar's flowing desert circuit built for
  // high-speed sweeps: the long start straight, the Turn 1 complex, the
  // medium-speed esses and the fast final corner onto the main straight.
  qatar: loopLayout({
    id: "qatar",
    name: "QATAR",
    label: "Lusail International Circuit",
    abbr: "QAT",
    spec: "5.419 km · 16 turns · Road",
    surface: "ROAD",
    length: 5419,
    segments: 790,
    terrainSize: 4900,
    treeMax: 950,
    bushMax: 500,
    ridgeScale: 1.6,
    fogFar: 3400,
    smooth: 3,
    control: [
      [-0.55, 0.24], [-0.25, 0.25], [0.05, 0.26], [0.32, 0.26],
      [0.50, 0.22], [0.61, 0.13], [0.60, 0.02], [0.52, -0.06],
      [0.44, -0.08], [0.40, -0.16], [0.46, -0.24], [0.54, -0.31],
      [0.48, -0.40], [0.36, -0.44], [0.22, -0.42], [0.10, -0.36],
      [-0.06, -0.34], [-0.22, -0.36], [-0.38, -0.38], [-0.50, -0.34],
      [-0.60, -0.26], [-0.61, -0.15], [-0.56, -0.05], [-0.62, 0.05],
      [-0.58, 0.15],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        2.0 * Math.sin(a + 0.5) +
        1.0 * Math.sin(2 * a + 1.6) +
        0.5 * Math.sin(3 * a + 0.3)
      );
    },
  }),

  // Yas Marina Circuit — Abu Dhabi's marina loop: the long start straight,
  // the tight marina hairpin section, the floodlit hotel section and the
  // fast final sweep onto the main straight.
  abudhabi: loopLayout({
    id: "abudhabi",
    name: "ABU DHABI",
    label: "Yas Marina Circuit",
    abbr: "UAE",
    spec: "5.281 km · 16 turns · Road",
    surface: "ROAD",
    length: 5281,
    segments: 780,
    terrainSize: 4800,
    treeMax: 1050,
    bushMax: 560,
    ridgeScale: 1.55,
    fogFar: 3300,
    smooth: 3,
    control: [
      [-0.55, 0.26], [-0.25, 0.27], [0.05, 0.28], [0.32, 0.28],
      [0.48, 0.25], [0.59, 0.18], [0.58, 0.08], [0.50, 0.03],
      [0.40, 0.04], [0.32, 0.00], [0.36, -0.07], [0.46, -0.10],
      [0.57, -0.15], [0.55, -0.25], [0.45, -0.32], [0.32, -0.34],
      [0.18, -0.31], [0.06, -0.35], [-0.08, -0.40], [-0.22, -0.42],
      [-0.36, -0.40], [-0.50, -0.42], [-0.60, -0.36], [-0.62, -0.26],
      [-0.54, -0.21], [-0.44, -0.22], [-0.40, -0.16], [-0.48, -0.12],
      [-0.58, -0.10], [-0.60, 0.00], [-0.55, 0.08], [-0.61, 0.17],
    ],
    elevationAt(t) {
      const a = t * TAU;
      return (
        1.5 * Math.sin(a + 0.4) +
        0.9 * Math.sin(2 * a + 1.4) +
        0.4 * Math.sin(3 * a + 0.5)
      );
    },
  }),
};

export const DEFAULT_LAYOUT = "monza";

function makeAsphaltTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#3a3d41";
  g.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 26000; i += 1) {
    const v = 42 + Math.floor(Math.random() * 54);
    g.fillStyle = `rgba(${v},${v + 1},${v + 3},${0.18 + Math.random() * 0.45})`;
    const s = Math.random() < 0.85 ? 1 : 2;
    g.fillRect(Math.random() * 512, Math.random() * 512, s, s);
  }

  // Rubbered-in bands and a faint centre seam.
  const grad = g.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, "rgba(20,21,23,0)");
  grad.addColorStop(0.22, "rgba(20,21,23,0.28)");
  grad.addColorStop(0.34, "rgba(20,21,23,0.05)");
  grad.addColorStop(0.5, "rgba(20,21,23,0.18)");
  grad.addColorStop(0.68, "rgba(20,21,23,0.05)");
  grad.addColorStop(0.78, "rgba(20,21,23,0.28)");
  grad.addColorStop(1, "rgba(20,21,23,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 40; i += 1) {
    g.strokeStyle = `rgba(22,23,25,${0.08 + Math.random() * 0.12})`;
    g.lineWidth = 0.8;
    g.beginPath();
    let x = Math.random() * 512;
    let y = 0;
    g.moveTo(x, y);
    while (y < 512) {
      y += 20 + Math.random() * 40;
      x += (Math.random() - 0.5) * 6;
      g.lineTo(x, y);
    }
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeGrassTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#3c6440";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16000; i += 1) {
    const v = Math.random();
    g.fillStyle =
      v > 0.55 ? "rgba(92,132,80,0.4)" : v > 0.2 ? "rgba(52,92,54,0.4)" : "rgba(30,58,36,0.45)";
    g.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeGravelTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#9a8f78";
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 7000; i += 1) {
    const v = 100 + Math.floor(Math.random() * 70);
    g.fillStyle = `rgba(${v},${v - 6},${v - 20},0.75)`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBumpTexture() {
  const small = document.createElement("canvas");
  small.width = small.height = 64;
  const sg = small.getContext("2d");
  sg.fillStyle = "#808080";
  sg.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 2600; i += 1) {
    const v = 70 + Math.floor(Math.random() * 96);
    sg.fillStyle = `rgb(${v},${v},${v})`;
    sg.fillRect(Math.random() * 64, Math.random() * 64, 1.5, 1.5);
  }

  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = true;
  g.drawImage(small, 0, 0, 256, 256);
  g.globalAlpha = 0.28;
  for (let i = 0; i < 9000; i += 1) {
    const v = 60 + Math.floor(Math.random() * 130);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeCheckerTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const g = c.getContext("2d");
  const cell = 16;
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 32; x += 1) {
      g.fillStyle = (x + y) % 2 === 0 ? "#f4f4f0" : "#121314";
      g.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCrowdTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#23252a";
  g.fillRect(0, 0, 512, 128);
  const palette = ["#e8e6df", "#d84a3f", "#3f6fd8", "#e2c14a", "#4e9e58", "#c88ad6", "#d8d8d8"];
  // Thousands of tiny marks read as a packed crowd at racing distance instead
  // of a handful of oversized colour blocks.
  for (let i = 0; i < 9000; i += 1) {
    const row = Math.floor(Math.random() * 32);
    g.fillStyle = palette[Math.floor(Math.random() * palette.length)];
    g.globalAlpha = 0.32 + Math.random() * 0.55;
    g.fillRect(
      Math.random() * 512,
      row * 4 + Math.random() * 1.6,
      1 + Math.random() * 1.4,
      1.8 + Math.random() * 1.8
    );
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAdTexture(label, fg, bg) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 96;
  const g = c.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = fg;
  g.font = "italic 700 54px 'Chakra Petch', 'Arial Black', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, 256, 52);
  g.fillRect(0, 86, 512, 10);
  g.fillStyle = "rgba(255,255,255,0.24)";
  g.fillRect(0, 0, 512, 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeTyreWallTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#151619";
  g.fillRect(0, 0, 256, 128);
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const x = col * 64 + 32;
      const y = row * 64 + 32;
      g.fillStyle = "#202227";
      g.beginPath();
      g.arc(x, y, 27, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#3a3d43";
      g.lineWidth = 4;
      g.stroke();
      g.fillStyle = "#0d0e10";
      g.beginPath();
      g.arc(x, y, 13, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(255,255,255,0.10)";
      g.fillRect(x - 22, y - 20, 18, 4);
    }
  }
  g.fillStyle = "#d21f2c";
  g.fillRect(0, 0, 256, 11);
  g.fillStyle = "#e9e9e4";
  for (let x = 0; x < 256; x += 32) g.fillRect(x, 0, 16, 11);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBannerTexture() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 192;
  const g = c.getContext("2d");
  g.fillStyle = "#0c0d0f";
  g.fillRect(0, 0, 1024, 192);
  g.fillStyle = "#e10600";
  g.fillRect(0, 0, 1024, 14);
  g.fillRect(0, 178, 1024, 14);
  g.fillStyle = "#f4f4ef";
  g.font = "italic 700 108px 'Chakra Petch', 'Arial Black', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("TARMAC", 512, 100);
  g.fillStyle = "#e10600";
  g.fillRect(300, 158, 424, 5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCloudTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 512, 256);

  function puff(x, y, r, peak, warm) {
    const grad = g.createRadialGradient(x, y - r * 0.18, r * 0.06, x, y, r);
    grad.addColorStop(0, `rgba(255,255,255,${peak})`);
    grad.addColorStop(0.42, `rgba(${warm},${Math.min(warm + 2, 255)},255,${peak * 0.62})`);
    grad.addColorStop(0.72, `rgba(244,249,255,${peak * 0.22})`);
    grad.addColorStop(1, "rgba(240,246,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  // Broad base, then brighter cauliflower tops; all puffs stay clear of the
  // canvas edge so sprite silhouettes never show a hard cut.
  for (let i = 0; i < 16; i += 1) {
    const x = 120 + Math.random() * 272;
    const y = 128 + Math.random() * 44;
    puff(x, y, 34 + Math.random() * 38, 0.2, 246);
  }
  for (let i = 0; i < 22; i += 1) {
    const x = 112 + Math.random() * 288;
    const y = 92 + Math.random() * 62;
    puff(x, y, 22 + Math.random() * 34, 0.34, 250);
  }
  for (let i = 0; i < 10; i += 1) {
    const x = 168 + Math.random() * 176;
    const y = 86 + Math.random() * 34;
    puff(x, y, 16 + Math.random() * 22, 0.44, 255);
  }

  // Elliptical alpha falloff: no straight sprite-quad edges in the sky.
  g.globalCompositeOperation = "destination-in";
  g.save();
  g.translate(256, 128);
  g.scale(1, 0.56);
  const mask = g.createRadialGradient(0, 0, 70, 0, 0, 250);
  mask.addColorStop(0, "rgba(0,0,0,1)");
  mask.addColorStop(0.66, "rgba(0,0,0,1)");
  mask.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = mask;
  g.beginPath();
  g.arc(0, 0, 250, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.globalCompositeOperation = "source-over";

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// A small clump of grass blades for verge detail. Alpha-tested quads keep the
// verge from reading as a flat green carpet at cockpit height.
function makeTuftTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 128, 128);
  const palette = [96, 122, 68, 78, 104, 54, 128, 148, 78, 142, 158, 92];
  for (let i = 0; i < 26; i += 1) {
    const baseX = 18 + Math.random() * 92;
    const lean = (Math.random() - 0.5) * 44;
    const height = 44 + Math.random() * 76;
    const shade = Math.floor(Math.random() * 4) * 3;
    g.strokeStyle = `rgb(${palette[shade]}, ${palette[shade + 1]}, ${palette[shade + 2]})`;
    g.lineWidth = 1.4 + Math.random() * 1.8;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(baseX, 128);
    g.quadraticCurveTo(baseX + lean * 0.35, 128 - height * 0.55, baseX + lean, 128 - height);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNumberTexture(number) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = "#f4f3ef";
  g.beginPath();
  g.arc(64, 64, 56, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#121315";
  g.font = "bold 82px 'Chakra Petch', Arial";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(number, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTrack(layoutId = DEFAULT_LAYOUT) {
  const layout = LAYOUTS[layoutId] ?? LAYOUTS[DEFAULT_LAYOUT];
  const N = layout.segments;
  const points = [];
  const tangents = [];

  for (let i = 0; i < N; i += 1) {
    const t = i / N;
    const a = t * Math.PI * 2;
    const path = layout.pathAt
      ? layout.pathAt(t)
      : {
          x: Math.cos(a) * layout.radiusAt(t),
          z: Math.sin(a) * layout.radiusAt(t),
        };
    points.push({
      x: path.x,
      y: layout.elevationAt(t),
      z: path.z,
    });
  }

  for (let i = 0; i < N; i += 1) {
    const prev = points[(i - 1 + N) % N];
    const next = points[(i + 1) % N];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    tangents.push({ x: dx / len, z: dz / len });
  }

  // Accumulate the raw chord lengths in double precision. Summing into the
  // Float32Array directly drifted up to 4 cm over a long lap, which made the
  // rescaled polyline miss the official length by that much.
  const rawCum = new Float64Array(N + 1);
  for (let i = 0; i < N; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % N];
    rawCum[i + 1] = rawCum[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  // The sampled chords fall a fraction of a percent short of the smooth
  // racing line, so the raw loop measures a metre or so under the official
  // lap distance. Scale the whole loop (and its distance table) uniformly
  // until the driven lap equals the circuit's real length exactly. Tangents
  // and elevation are unchanged because the scaling is uniform in x/z.
  const lengthScale = layout.length / rawCum[N];
  for (const p of points) {
    p.x *= lengthScale;
    p.z *= lengthScale;
  }
  const cum = new Float32Array(N + 1);
  for (let i = 0; i <= N; i += 1) cum[i] = rawCum[i] * lengthScale;
  const length = layout.length;
  cum[N] = length;
  // +1 or -1: the side of the racing line (along ringPoint's normal) that
  // carries the pit lane, pit wall and garages. The infield side flips with
  // the circuit winding, so every pit-side feature below is keyed off this.
  const pitSide = layout.pitSide ?? -1;
  // Grandstands sit opposite the pits so they never clash with the pit lane.
  const standsSide = -pitSide;

  function ringPoint(i, offset) {
    const idx = ((i % N) + N) % N;
    const p = points[idx];
    const t = tangents[idx];
    return {
      x: p.x + t.z * offset,
      y: p.y,
      z: p.z - t.x * offset,
    };
  }

  function nearest(x, z) {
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

  // Terrain: mountain meadow that flattens into the circuit corridor.
  function terrainHeight(x, z) {
    const hit = nearest(x, z);
    // Keep a wide flat verge around the circuit so the coarse terrain mesh can
    // never rise through the road, kerbs or gravel on elevation changes.
    const blend = smoothstep(TRACK.halfWidth + 33, TRACK.halfWidth + 90, hit.distance);
    const hills =
      11 * Math.sin(x * 0.0042 + 1.7) * Math.cos(z * 0.0048 + 0.6) +
      5.5 * Math.sin(x * 0.0105 + z * 0.009 + 0.9) +
      2.5 * Math.cos(x * 0.021 - z * 0.017);
    return hit.height - 0.18 * (1 - blend) + hills * blend;
  }

  function buildRibbon(inner, outer, opts = {}) {
    const {
      yOffset = 0,
      uRepeat = 1,
      vScale = 8,
      colorFor = null,
      material = null,
    } = opts;
    const pos = [];
    const uv = [];
    const col = [];
    for (let i = 0; i <= N; i += 1) {
      const a = ringPoint(i, inner);
      const b = ringPoint(i, outer);
      pos.push(a.x, a.y + yOffset, a.z, b.x, b.y + yOffset, b.z);
      uv.push(0, cum[i] / vScale, uRepeat, cum[i] / vScale);
      if (colorFor) {
        const [r, g, bl] = colorFor(i);
        col.push(r, g, bl, r, g, bl);
      }
    }

    const idx = [];
    for (let i = 0; i < N; i += 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, c, b, b, c, d);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    if (colorFor) {
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    }
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }

  // Vertical wall following the track, in an index range.
  function buildWall(i0, i1, offset, height, material, baseOffset = 0, vRepeat = 4) {
    const pos = [];
    const uv = [];
    for (let i = i0; i <= i1; i += 1) {
      const p = ringPoint(i, offset);
      const along = cum[((i % N) + N) % N];
      pos.push(p.x, p.y + baseOffset, p.z, p.x, p.y + baseOffset + height, p.z);
      uv.push(along / vRepeat, 0, along / vRepeat, 1);
    }
    const idx = [];
    const rows = i1 - i0;
    for (let i = 0; i < rows; i += 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }

  const group = new THREE.Group();
  const Y = (i) => points[((i % N) + N) % N].y;

  const circularDistance = (a, b) => {
    const d = Math.abs(a - b) % N;
    return Math.min(d, N - d);
  };
  const grandstands = [
    { index: Math.round(N * 0.0214), rows: 6, lengthZ: 74, seed: 0, offset: 9 },
    { index: Math.round(N * 0.3821), rows: 4, lengthZ: 46, seed: 2, offset: 9 },
    { index: Math.round(N * 0.9018), rows: 5, lengthZ: 56, seed: 1, offset: 10 },
  ];
  const nearGrandstand = (i, radius) =>
    grandstands.some((stand) => circularDistance(i, stand.index) < radius);

  // Scenery (trees, bushes, grass) is placed by offsetting from one segment,
  // but on a winding lap that point can land on a different straight. `nearest`
  // scans the whole centreline, so this rejects any spot inside the road,
  // kerbs, gravel, barriers, grandstands or pit complex rather than only the
  // segment it was measured from. `clearance` is measured from the centreline.
  function scenerySpot(x, z, clearance) {
    const hit = nearest(x, z);
    if (hit.distance < clearance) return null;
    const side = hit.lateral < 0 ? -1 : 1;
    if (
      side === standsSide &&
      hit.distance < TRACK.halfWidth + 34 &&
      nearGrandstand(hit.index, Math.round(N * 0.032))
    ) {
      return null;
    }
    if (
      side === pitSide &&
      hit.distance < TRACK.halfWidth + 36 &&
      circularDistance(hit.index, 0) < Math.max(4, Math.round(pitSegments * 0.22))
    ) {
      return null;
    }
    return hit;
  }

  // --- terrain -------------------------------------------------------------
  const grassTex = makeGrassTexture();
  const grassRepeat = Math.round(260 * (layout.terrainSize / 3200));
  grassTex.repeat.set(grassRepeat, grassRepeat);
  const grassBump = makeBumpTexture();
  grassBump.repeat.set(grassRepeat, grassRepeat);
  const terrainGeo = new THREE.PlaneGeometry(
    layout.terrainSize,
    layout.terrainSize,
    224,
    224
  );
  terrainGeo.rotateX(-Math.PI / 2);
  const tpos = terrainGeo.attributes.position;
  const colors = new Float32Array(tpos.count * 3);
  for (let i = 0; i < tpos.count; i += 1) {
    const x = tpos.getX(i);
    const z = tpos.getZ(i);
    const h = terrainHeight(x, z);
    tpos.setY(i, h);
    const shade =
      0.78 +
      0.16 * Math.sin(x * 0.031 + 1.1) * Math.cos(z * 0.027 + 2.3) +
      0.08 * Math.sin(x * 0.11 + z * 0.09);
    colors[i * 3] = 0.86 * shade;
    colors[i * 3 + 1] = 1.0 * shade;
    colors[i * 3 + 2] = 0.8 * shade;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      map: grassTex,
      bumpMap: grassBump,
      bumpScale: 0.14,
      vertexColors: true,
      roughness: 1,
      metalness: 0,
    })
  );
  terrain.receiveShadow = true;
  group.add(terrain);

  // --- run-off apron, asphalt, kerbs, lines --------------------------------
  const asphaltTex = makeAsphaltTexture();
  const asphaltBump = makeBumpTexture();
  const road = buildRibbon(-TRACK.halfWidth, TRACK.halfWidth, {
    uRepeat: 2,
    vScale: 9,
    material: new THREE.MeshStandardMaterial({
      map: asphaltTex,
      bumpMap: asphaltBump,
      bumpScale: 0.045,
      roughness: 0.94,
      metalness: 0.02,
    }),
  });
  road.receiveShadow = true;
  group.add(road);

  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x70736f,
    roughness: 1,
  });
  const apronL = buildRibbon(-TRACK.halfWidth - 4.8, -TRACK.halfWidth - TRACK.kerbWidth, {
    yOffset: -0.035,
    material: apronMat,
  });
  const apronR = buildRibbon(TRACK.halfWidth + TRACK.kerbWidth, TRACK.halfWidth + 4.8, {
    yOffset: -0.035,
    material: apronMat,
  });
  apronL.receiveShadow = apronR.receiveShadow = true;
  group.add(apronL, apronR);

  const gravelTex = makeGravelTexture();
  gravelTex.repeat.set(30, 3);
  const gravelBump = makeBumpTexture();
  gravelBump.repeat.set(30, 3);
  const gravelMat = new THREE.MeshStandardMaterial({
    map: gravelTex,
    bumpMap: gravelBump,
    bumpScale: 0.1,
    roughness: 1,
  });
  const gravelL = buildRibbon(-TRACK.halfWidth - 13, -TRACK.halfWidth - 5, {
    yOffset: -0.04,
    vScale: 6,
    uRepeat: 2,
    material: gravelMat,
  });
  const gravelR = buildRibbon(TRACK.halfWidth + 5, TRACK.halfWidth + 13, {
    yOffset: -0.04,
    vScale: 6,
    uRepeat: 2,
    material: gravelMat,
  });
  gravelL.receiveShadow = gravelR.receiveShadow = true;
  group.add(gravelL, gravelR);

  const kerbColor = (i) => {
    const phase = Math.floor(cum[Math.min(i, N)] / 3.4) % 2;
    return phase === 0 ? [0.78, 0.06, 0.07] : [0.93, 0.93, 0.9];
  };
  const kerbMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
  });
  const kerbL = buildRibbon(
    -TRACK.halfWidth - TRACK.kerbWidth,
    -TRACK.halfWidth,
    { yOffset: 0.012, colorFor: kerbColor, vScale: 3.4, material: kerbMat }
  );
  const kerbR = buildRibbon(
    TRACK.halfWidth,
    TRACK.halfWidth + TRACK.kerbWidth,
    { yOffset: 0.012, colorFor: kerbColor, vScale: 3.4, material: kerbMat }
  );
  kerbL.receiveShadow = kerbR.receiveShadow = true;
  group.add(kerbL, kerbR);

  const lineMat = new THREE.MeshStandardMaterial({ color: 0xefefe8, roughness: 0.7 });
  const lineInset = 0.26;
  group.add(
    buildRibbon(-TRACK.halfWidth + lineInset, -TRACK.halfWidth + lineInset + 0.16, {
      yOffset: 0.02,
      material: lineMat,
    }),
    buildRibbon(TRACK.halfWidth - lineInset - 0.16, TRACK.halfWidth - lineInset, {
      yOffset: 0.02,
      material: lineMat,
    })
  );

  // Start / finish line.
  const start = points[0];
  const startTangent = tangents[0];
  const startHeading = Math.atan2(startTangent.x, startTangent.z);
  const slope = Math.atan2(points[2].y - points[N - 2].y, 4 * (length / N));
  const startLineGroup = new THREE.Group();
  const startLine = new THREE.Mesh(
    new THREE.PlaneGeometry(TRACK.halfWidth * 2, 1.9),
    new THREE.MeshStandardMaterial({ map: makeCheckerTexture(), roughness: 0.8 })
  );
  startLine.rotation.x = -Math.PI / 2;
  startLine.position.y = 0.03;
  startLineGroup.add(startLine);
  startLineGroup.position.set(start.x, start.y, start.z);
  startLineGroup.rotation.order = "YXZ";
  startLineGroup.rotation.y = startHeading;
  startLineGroup.rotation.x = -slope;
  group.add(startLineGroup);

  // --- barriers ------------------------------------------------------------
  const barrierMat = new THREE.MeshStandardMaterial({
    color: 0xb6bcc2,
    metalness: 0.32,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });
  const barrierOffset = TRACK.halfWidth + 4.4;
  // Keep the pit lane about 200 m long regardless of layout scale.
  const pitSegments = 200 / (length / N);
  const pitI1 = Math.round(pitSegments * 0.47);
  const pitI0 = -Math.round(pitSegments * 0.53);
  // True on the start/finish stretch where the pit lane, pit wall and garages
  // sit on pitSide (the index range wraps around 0).
  const inPitRange = (i) => i < pitI1 || i > N + pitI0;
  for (const side of [-1, 1]) {
    if (side !== pitSide) {
      group.add(buildWall(0, N, side * barrierOffset, 0.95, barrierMat, 0.02, 6));
      group.add(
        buildWall(
          0,
          N,
          side * barrierOffset,
          0.14,
          new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.6, side: THREE.DoubleSide }),
          0.84,
          4
        )
      );
    } else {
      // Leave the pit entry / exit open on the pit side.
      group.add(buildWall(pitI1, N + pitI0, side * barrierOffset, 0.95, barrierMat, 0.02, 6));
      group.add(
        buildWall(
          pitI1,
          N + pitI0,
          side * barrierOffset,
          0.14,
          new THREE.MeshStandardMaterial({ color: 0xd21f2c, roughness: 0.6, side: THREE.DoubleSide }),
          0.84,
          4
        )
      );
    }
  }

  // Barrier posts.
  const postStep = 4;
  const postCount = Math.ceil(N / postStep) * 2;
  const posts = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, 1.15, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x6f767d, roughness: 0.6, metalness: 0.3 }),
    postCount
  );
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const v3 = new THREE.Vector3();
  let pi = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < N; i += postStep) {
      if (side === pitSide && (i < pitI1 || i > N + pitI0)) continue;
      const p = ringPoint(i, side * barrierOffset);
      v3.set(p.x, p.y + 0.6, p.z);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(tangents[i].x, tangents[i].z));
      m4.compose(v3, quat, one);
      posts.setMatrixAt(pi, m4);
      pi += 1;
    }
  }
  posts.count = pi;
  posts.castShadow = true;
  group.add(posts);

  // Tyre walls at the heavier braking zones.
  const tyreTex = makeTyreWallTexture();
  tyreTex.repeat.set(1, 1);
  const tyreMat = new THREE.MeshStandardMaterial({
    map: tyreTex,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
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
    const wall = buildWall(
      a,
      b,
      side * (TRACK.halfWidth + 2.6),
      0.9,
      tyreMat,
      0.02,
      7.2
    );
    wall.receiveShadow = true;
    group.add(wall);
  }

  // --- advertising boards --------------------------------------------------
  const adLabels = [
    ["APEX", "#0c0d0f", "#f1c40f"],
    ["VELOCITY", "#f4f4ef", "#c0202d"],
    ["KINETIC", "#0c0d0f", "#4ea8de"],
    ["TARMAC", "#f4f4ef", "#101113"],
    ["TORQUE", "#0c0d0f", "#e8e6df"],
    ["GRID", "#f4f4ef", "#22684a"],
  ];
  const adMats = adLabels.map(
    ([label, fg, bg]) =>
      new THREE.MeshStandardMaterial({
        map: makeAdTexture(label, fg, bg),
        roughness: 0.7,
        metalness: 0.05,
        side: THREE.DoubleSide,
      })
  );
  let adIndex = 0;
  const adStep = Math.max(18, Math.round(N * 0.0464));
  for (let i = 3; i < N; i += adStep) {
    for (const side of [-1, 1]) {
      if (side === pitSide && (i < pitI1 || i > N + pitI0)) continue;
      const p = ringPoint(i, side * (barrierOffset + 0.3));
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(5.8, 1.0, 0.14),
        adMats[adIndex % adMats.length]
      );
      board.position.set(p.x, p.y + 1.46, p.z);
      board.rotation.y =
        Math.atan2(tangents[i].x, tangents[i].z) + (side === 1 ? -Math.PI / 2 : Math.PI / 2);
      board.castShadow = true;
      board.receiveShadow = true;
      group.add(board);
      adIndex += 1;
    }
  }

  // --- pit lane and pit wall ----------------------------------------------
  const pitMat = new THREE.MeshStandardMaterial({
    color: 0x4a4d50,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const pitGeo = (() => {
    const pos = [];
    const uv = [];
    for (let i = pitI0; i <= pitI1; i += 1) {
      const a = ringPoint(i, pitSide * (TRACK.halfWidth + 3.4));
      const b = ringPoint(i, pitSide * (TRACK.halfWidth + 11.5));
      const along = i * (length / N);
      pos.push(a.x, a.y - 0.02, a.z, b.x, b.y - 0.02, b.z);
      uv.push(0, along / 9, 2, along / 9);
    }
    const idx = [];
    for (let i = 0; i < pitI1 - pitI0; i += 1) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  })();
  const pitLane = new THREE.Mesh(pitGeo, pitMat);
  pitLane.receiveShadow = true;
  group.add(pitLane);

  // Pit wall: a continuous instanced barrier with a red cap rail.
  const pitWallMat = new THREE.MeshStandardMaterial({ color: 0xcfd2ce, roughness: 0.55 });
  const pitCapMat = new THREE.MeshStandardMaterial({ color: 0xc01824, roughness: 0.5 });
  const pitWallCount = pitI1 - pitI0;
  const pitWall = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.0, 0.9, 3.12),
    pitWallMat,
    pitWallCount
  );
  const pitCap = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.04, 0.12, 3.14),
    pitCapMat,
    pitWallCount
  );
  let pitPlaced = 0;
  for (let i = pitI0; i < pitI1; i += 1) {
    const p = ringPoint(i, pitSide * (TRACK.halfWidth + 2.7));
    const ti = ((i % N) + N) % N;
    quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(tangents[ti].x, tangents[ti].z));

    v3.set(p.x, p.y + 0.45, p.z);
    m4.compose(v3, quat, one);
    pitWall.setMatrixAt(pitPlaced, m4);

    v3.set(p.x, p.y + 0.96, p.z);
    m4.compose(v3, quat, one);
    pitCap.setMatrixAt(pitPlaced, m4);
    pitPlaced += 1;
  }
  pitWall.count = pitCap.count = pitPlaced;
  pitWall.castShadow = pitCap.castShadow = true;
  pitWall.receiveShadow = true;
  group.add(pitWall, pitCap);

  // Pit building, garages and roof.
  {
    const i = 0;
    const p = ringPoint(i, pitSide * (TRACK.halfWidth + 20));
    const baseY = terrainHeight(p.x, p.z);
    const building = new THREE.Group();
    building.position.set(p.x, baseY, p.z);
    // Local +x points toward the track edge on the pit side: for the default
    // negative side that is the plain start heading, and for a positive pit
    // side the building is rotated a half-turn so the garages still face out.
    building.rotation.y = startHeading + (pitSide === 1 ? Math.PI : 0);

    const shellMat = new THREE.MeshStandardMaterial({ color: 0xb7b9b5, roughness: 0.72 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc01824, roughness: 0.55 });

    const shell = new THREE.Mesh(new THREE.BoxGeometry(10, 6.4, 74), shellMat);
    shell.position.set(-5, 3.2, 0);
    shell.castShadow = true;
    shell.receiveShadow = true;
    building.add(shell);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.5, 76), darkMat);
    roof.position.set(-5.4, 6.55, 0);
    roof.castShadow = true;
    building.add(roof);

    const redBand = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.55, 74.4), redMat);
    redBand.position.set(-5, 5.4, 0);
    building.add(redBand);

    for (let g = 0; g < 11; g += 1) {
      const z = -33 + g * 6.6;
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.2, 5.3), darkMat);
      door.position.set(0.1, 2.1, z);
      building.add(door);
      const doorTop = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.5, 5.6), redMat);
      doorTop.position.set(0.15, 4.4, z);
      building.add(doorTop);
      const number = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 1.2),
        new THREE.MeshBasicMaterial({
          map: makeNumberTexture(String(g + 1)),
          transparent: true,
        })
      );
      number.position.set(0.23, 5.0, z);
      number.rotation.y = Math.PI / 2;
      building.add(number);
    }

    // Timing tower above the pit building.
    const tower = new THREE.Mesh(new THREE.BoxGeometry(7, 5.5, 11), shellMat);
    tower.position.set(-6, 9.4, 24);
    tower.castShadow = true;
    building.add(tower);
    const towerGlass = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 1.8, 11.2),
      new THREE.MeshStandardMaterial({
        color: 0x2c3e4c,
        metalness: 0.6,
        roughness: 0.2,
      })
    );
    towerGlass.position.set(-6, 10.6, 24);
    building.add(towerGlass);

    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 1.5),
      new THREE.MeshBasicMaterial({ map: makeBannerTexture() })
    );
    banner.position.set(0.25, 6.85, 0);
    banner.rotation.y = Math.PI / 2;
    building.add(banner);

    group.add(building);
  }

  // --- grandstands ---------------------------------------------------------
  function buildGrandstand(index, side, offset, rows, lengthZ, seed) {
    const p = ringPoint(index, side * (TRACK.halfWidth + offset));
    const baseY = terrainHeight(p.x, p.z);
    const stand = new THREE.Group();
    stand.position.set(p.x, baseY, p.z);
    // Tiers step up and away from the track. On the negative side the stand is
    // rotated a half-turn so its local +x still points away from the racing
    // line instead of poking into it.
    stand.rotation.y =
      Math.atan2(tangents[index].x, tangents[index].z) + (side === 1 ? 0 : Math.PI);

    const concrete = new THREE.MeshStandardMaterial({ color: 0xa9a9a2, roughness: 0.9 });
    const steel = new THREE.MeshStandardMaterial({
      color: 0x626a73,
      metalness: 0.35,
      roughness: 0.55,
    });
    const fasciaMat = new THREE.MeshStandardMaterial({
      color: 0xd9dbd5,
      roughness: 0.6,
    });
    const crowdTex = makeCrowdTexture();
    crowdTex.center.set(0.5, 0.5);
    crowdTex.rotation = Math.PI / 2;

    for (let r = 0; r < rows; r += 1) {
      const tier = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.9 + r * 0.62, lengthZ),
        concrete
      );
      tier.position.set(1.5 + r * 2.6, (0.9 + r * 0.62) / 2, 0);
      tier.castShadow = true;
      tier.receiveShadow = true;
      stand.add(tier);

      const seats = new THREE.Mesh(
        new THREE.PlaneGeometry(2.4, lengthZ),
        new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.95 })
      );
      seats.rotation.x = -Math.PI / 2;
      seats.position.set(tier.position.x, 0.91 + r * 0.62, 0);
      seats.receiveShadow = true;
      stand.add(seats);
    }

    // Roof and supports.
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(rows * 2.6 + 3, 0.4, lengthZ + 2),
      steel
    );
    roof.position.set(1.5 + (rows * 2.6) / 2, 9.1, 0);
    roof.castShadow = true;
    stand.add(roof);

    // Light underside so the roof reads as a canopy, not a black slab.
    const underside = new THREE.Mesh(
      new THREE.PlaneGeometry(rows * 2.6 + 3, lengthZ + 2),
      new THREE.MeshBasicMaterial({ color: 0xcbd1d6 })
    );
    underside.rotation.x = Math.PI / 2;
    underside.position.set(1.5 + (rows * 2.6) / 2, 8.88, 0);
    stand.add(underside);

    // Bright leading fascia keeps the roof from reading as a black slab.
    const fascia = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.62, lengthZ + 2),
      fasciaMat
    );
    fascia.position.set(0.2, 8.78, 0);
    fascia.castShadow = true;
    stand.add(fascia);

    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.12, lengthZ + 2),
      new THREE.MeshStandardMaterial({
        color: seed % 2 === 0 ? 0xc01824 : 0x181a1d,
        roughness: 0.55,
      })
    );
    accent.position.set(0.21, 8.4, 0);
    stand.add(accent);

    for (const z of [-lengthZ / 2 + 2, 0, lengthZ / 2 - 2]) {
      const column = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8.7, 0.5), steel);
      column.position.set(2.5 + rows * 2.6, 4.35, z);
      column.castShadow = true;
      stand.add(column);
    }

    // Spectators: small coloured blocks on the tiers.
    const spectatorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.8,
      vertexColors: false,
    });
    const count = 230;
    const spectators = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.26, 0.6, 0.26),
      spectatorMat,
      count
    );
    const palette = [
      0xe8e6df, 0xd84a3f, 0x3f6fd8, 0xe2c14a, 0x4e9e58, 0xc88ad6, 0x2c2e33,
    ];
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    let placed = 0;
    let guard = 0;
    while (placed < count && guard < 2000) {
      guard += 1;
      const r = Math.floor(Math.random() * rows);
      const z = (Math.random() - 0.5) * (lengthZ - 2);
      const x = 1.5 + r * 2.6 + (Math.random() - 0.5) * 1.4;
      pos.set(x, 0.91 + r * 0.62 + 0.3, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI);
      matrix.compose(pos, q, s);
      spectators.setMatrixAt(placed, matrix);
      spectators.setColorAt(placed, new THREE.Color(palette[Math.floor(Math.random() * palette.length)]));
      placed += 1;
    }
    spectators.count = placed;
    spectators.castShadow = false;
    stand.add(spectators);

    // Red / white front banner.
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.8, lengthZ),
      new THREE.MeshStandardMaterial({ color: seed % 2 === 0 ? 0xc01824 : 0x1b1d20, roughness: 0.6 })
    );
    banner.position.set(0.15, 0.55, 0);
    stand.add(banner);

    group.add(stand);
  }

  for (const stand of grandstands) {
    buildGrandstand(
      stand.index,
      standsSide,
      stand.offset,
      stand.rows,
      stand.lengthZ,
      stand.seed
    );
  }

  // --- marshal posts -------------------------------------------------------
  const hutMat = new THREE.MeshStandardMaterial({ color: 0xdeded7, roughness: 0.85 });
  const hutRoofMat = new THREE.MeshStandardMaterial({ color: 0x2f7ab5, roughness: 0.6 });
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0xcfd2d4,
    metalness: 0.5,
    roughness: 0.4,
  });
  const flagPalette = [0xf2c200, 0xd21f2c, 0xf4f4ef].map(
    (color) =>
      new THREE.MeshStandardMaterial({
        color,
        side: THREE.DoubleSide,
        roughness: 0.85,
      })
  );
  let flagIndex = 0;
  const marshalStart = Math.round(N * 0.079);
  const marshalStep = Math.max(30, Math.round(N * 0.093));
  for (let i = marshalStart; i < N; i += marshalStep) {
    for (const side of [-1, 1]) {
      if (side === pitSide && (i < pitI1 + 8 || i > N + pitI0 - 8)) continue;
      if (side === standsSide && nearGrandstand(i, Math.round(N * 0.045))) continue;
      const p = ringPoint(i, side * (barrierOffset + 3.2));
      const base = terrainHeight(p.x, p.z);
      const heading = Math.atan2(tangents[i].x, tangents[i].z);

      const hut = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.1, 2.2), hutMat);
      hut.position.set(p.x, base + 1.05, p.z);
      hut.rotation.y = heading;
      hut.castShadow = true;
      hut.receiveShadow = true;
      group.add(hut);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 2.5), hutRoofMat);
      roof.position.set(p.x, base + 2.18, p.z);
      roof.rotation.y = heading;
      roof.castShadow = true;
      group.add(roof);

      const fp = ringPoint(i, side * (barrierOffset + 1.2));
      const poleBase = terrainHeight(fp.x, fp.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 4.4, 6), poleMat);
      pole.position.set(fp.x, poleBase + 2.2, fp.z);
      group.add(pole);

      const cloth = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 0.65),
        flagPalette[flagIndex % flagPalette.length]
      );
      cloth.position.set(fp.x, poleBase + 3.9, fp.z);
      cloth.rotation.y = heading + Math.PI / 2;
      group.add(cloth);
      flagIndex += 1;
    }
  }

  // --- trees, bushes, hills ------------------------------------------------
  const matrix = new THREE.Matrix4();
  const treeQuat = new THREE.Quaternion();
  const scaleVec = new THREE.Vector3();
  const posVec = new THREE.Vector3();
  const treeColor = new THREE.Color();
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x5a4130, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    flatShading: true,
  });

  // Conifers: two stacked crowns for a fuller silhouette.
  const treeCount = 430;
  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.38, 2.4, 6),
    barkMat,
    treeCount
  );
  const crownLow = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.5, 5.2, 8),
    leafMat,
    treeCount
  );
  const crownHigh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1.7, 4.0, 7),
    leafMat,
    treeCount
  );
  trunk.name = "veg:conifer";

  let placed = 0;
  let guard = 0;
  while (placed < treeCount && guard < 9000) {
    guard += 1;
    const angle = Math.random() * Math.PI * 2;
    const radius = 90 + Math.random() * (layout.treeMax - 90);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (!scenerySpot(x, z, TRACK.halfWidth + 30)) continue;

    const s = 0.7 + Math.random() * 0.95;
    const baseY = terrainHeight(x, z);
    const rot = Math.random() * Math.PI * 2;
    treeQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
    scaleVec.set(s, s, s);

    posVec.set(x, baseY + 1.2 * s, z);
    matrix.compose(posVec, treeQuat, scaleVec);
    trunk.setMatrixAt(placed, matrix);

    posVec.set(x, baseY + 3.6 * s, z);
    matrix.compose(posVec, treeQuat, scaleVec);
    crownLow.setMatrixAt(placed, matrix);
    treeColor.setHSL(
      0.28 + Math.random() * 0.04,
      0.35 + Math.random() * 0.15,
      0.18 + Math.random() * 0.1
    );
    crownLow.setColorAt(placed, treeColor);

    posVec.set(x, baseY + 6.1 * s, z);
    matrix.compose(posVec, treeQuat, scaleVec);
    crownHigh.setMatrixAt(placed, matrix);
    treeColor.setHSL(0.27 + Math.random() * 0.05, 0.38, 0.22 + Math.random() * 0.12);
    crownHigh.setColorAt(placed, treeColor);

    placed += 1;
  }
  trunk.count = crownLow.count = crownHigh.count = placed;
  for (const mesh of [trunk, crownLow, crownHigh]) {
    mesh.instanceMatrix.needsUpdate = true;
    // The forest bodies span the whole valley. Casting from an instanced mesh
    // renders every distant tree into the shadow map even though the sun's
    // shadow frustum only covers the car, so keep shadows for the near belt.
    mesh.castShadow = false;
    group.add(mesh);
  }

  // Broadleaf trees: rounded canopies break up the conifer repetition.
  const broadCount = 280;
  const broadTrunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.26, 0.46, 3.2, 6),
    barkMat,
    broadCount
  );
  const broadCrownA = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(3.0, 1),
    leafMat,
    broadCount
  );
  const broadCrownB = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(2.1, 1),
    leafMat,
    broadCount
  );
  broadTrunk.name = "veg:broadleaf";
  placed = 0;
  guard = 0;
  while (placed < broadCount && guard < 7000) {
    guard += 1;
    const angle = Math.random() * Math.PI * 2;
    const radius = 95 + Math.random() * (layout.treeMax - 95);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (!scenerySpot(x, z, TRACK.halfWidth + 28)) continue;

    const s = 0.7 + Math.random() * 0.85;
    const baseY = terrainHeight(x, z);
    const rot = Math.random() * Math.PI * 2;
    treeQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);

    scaleVec.set(s, s, s);
    posVec.set(x, baseY + 1.6 * s, z);
    matrix.compose(posVec, treeQuat, scaleVec);
    broadTrunk.setMatrixAt(placed, matrix);

    scaleVec.set(s * 1.12, s * 0.88, s * 1.12);
    posVec.set(x, baseY + 4.4 * s, z);
    matrix.compose(posVec, treeQuat, scaleVec);
    broadCrownA.setMatrixAt(placed, matrix);
    treeColor.setHSL(0.24 + Math.random() * 0.08, 0.34 + Math.random() * 0.14, 0.24 + Math.random() * 0.12);
    broadCrownA.setColorAt(placed, treeColor);

    scaleVec.set(s * 0.8, s * 0.7, s * 0.8);
    posVec.set(x + Math.cos(rot) * 1.7 * s, baseY + 5.6 * s, z + Math.sin(rot) * 1.7 * s);
    matrix.compose(posVec, treeQuat, scaleVec);
    broadCrownB.setMatrixAt(placed, matrix);
    treeColor.offsetHSL(0.01, 0.02, 0.03);
    broadCrownB.setColorAt(placed, treeColor);

    placed += 1;
  }
  broadTrunk.count = broadCrownA.count = broadCrownB.count = placed;
  for (const mesh of [broadTrunk, broadCrownA, broadCrownB]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    group.add(mesh);
  }

  // Near-track tree belt: fills the mid-ground so straights do not read as
  // empty fields between the barriers and the distant forest.
  const beltCount = 320;
  const beltTrunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.24, 0.42, 2.8, 6),
    barkMat,
    beltCount
  );
  const beltCrownA = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(2.5, 1),
    leafMat,
    beltCount
  );
  const beltCrownB = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1.7, 1),
    leafMat,
    beltCount
  );
  beltTrunk.name = "veg:belt";
  placed = 0;
  guard = 0;
  while (placed < beltCount && guard < 9000) {
    guard += 1;
    const i = Math.floor(Math.random() * N);
    const side = Math.random() < 0.5 ? -1 : 1;
    // Keep the belt off the pit straight's pit side: the lane, wall and garages
    // occupy that strip.
    if (side === pitSide && inPitRange(i)) continue;
    if (side === standsSide && nearGrandstand(i, Math.round(N * 0.032))) continue;
    const off = TRACK.halfWidth + 24 + Math.random() * 44;
    const p = ringPoint(i, side * off);
    if (!scenerySpot(p.x, p.z, TRACK.halfWidth + 22)) continue;
    const baseY = terrainHeight(p.x, p.z);
    const s = 0.65 + Math.random() * 0.7;
    const rot = Math.random() * Math.PI * 2;
    treeQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);

    scaleVec.set(s, s, s);
    posVec.set(p.x, baseY + 1.4 * s, p.z);
    matrix.compose(posVec, treeQuat, scaleVec);
    beltTrunk.setMatrixAt(placed, matrix);

    scaleVec.set(s * 1.05, s * 0.95, s * 1.05);
    posVec.set(p.x, baseY + 3.9 * s, p.z);
    matrix.compose(posVec, treeQuat, scaleVec);
    beltCrownA.setMatrixAt(placed, matrix);
    treeColor.setHSL(
      0.25 + Math.random() * 0.07,
      0.32 + Math.random() * 0.16,
      0.22 + Math.random() * 0.12
    );
    beltCrownA.setColorAt(placed, treeColor);

    scaleVec.set(s * 0.76, s * 0.7, s * 0.76);
    posVec.set(
      p.x + Math.cos(rot) * 1.4 * s,
      baseY + 5.0 * s,
      p.z + Math.sin(rot) * 1.4 * s
    );
    matrix.compose(posVec, treeQuat, scaleVec);
    beltCrownB.setMatrixAt(placed, matrix);
    treeColor.offsetHSL(0.01, 0.02, 0.04);
    beltCrownB.setColorAt(placed, treeColor);
    placed += 1;
  }
  beltTrunk.count = beltCrownA.count = beltCrownB.count = placed;
  for (const mesh of [beltTrunk, beltCrownA, beltCrownB]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    group.add(mesh);
  }

  const bushCount = 300;
  const bushes = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      flatShading: true,
    }),
    bushCount
  );
  bushes.name = "veg:bush";
  placed = 0;
  guard = 0;
  while (placed < bushCount && guard < 5000) {
    guard += 1;
    const angle = Math.random() * Math.PI * 2;
    const radius = 62 + Math.random() * (layout.bushMax - 62);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (!scenerySpot(x, z, TRACK.halfWidth + 22)) continue;
    const s = 0.55 + Math.random() * 1.25;
    posVec.set(x, terrainHeight(x, z) + 0.34 * s, z);
    treeQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
    scaleVec.set(s * 1.35, s * 0.85, s * 1.35);
    matrix.compose(posVec, treeQuat, scaleVec);
    bushes.setMatrixAt(placed, matrix);
    treeColor.setHSL(0.23 + Math.random() * 0.08, 0.3 + Math.random() * 0.16, 0.2 + Math.random() * 0.12);
    bushes.setColorAt(placed, treeColor);
    placed += 1;
  }
  bushes.count = placed;
  bushes.instanceMatrix.needsUpdate = true;
  bushes.castShadow = false;
  group.add(bushes);

  // Grass tufts along the verge. One alpha-tested instanced mesh adds close-up
  // detail without another draw call per clump.
  const tuftCount = layout.tuftMax ?? 1100;
  const tuftTex = makeTuftTexture();
  const tuftGeo = new THREE.PlaneGeometry(1.9, 0.95);
  tuftGeo.translate(0, 0.44, 0);
  const tufts = new THREE.InstancedMesh(
    tuftGeo,
    new THREE.MeshStandardMaterial({
      map: tuftTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 1,
      color: 0xd7e4c4,
    }),
    tuftCount
  );
  // A single instanced mesh's bounding sphere covers the whole circuit, which
  // is always partly on screen. Culling it as a unit would pop clumps in and
  // out, so leave it visible.
  tufts.frustumCulled = false;
  tufts.name = "veg:tuft";
  placed = 0;
  guard = 0;
  while (placed < tuftCount && guard < tuftCount * 6) {
    guard += 1;
    const i = Math.floor(Math.random() * N);
    const side = Math.random() < 0.5 ? -1 : 1;
    if (side === pitSide && inPitRange(i)) continue;
    if (side === standsSide && nearGrandstand(i, Math.round(N * 0.032))) continue;
    const off = TRACK.halfWidth + 16 + Math.random() * 44;
    const p = ringPoint(i, side * off);
    if (!scenerySpot(p.x, p.z, TRACK.halfWidth + 15)) continue;
    const s = 0.55 + Math.random() * 0.95;
    posVec.set(p.x, terrainHeight(p.x, p.z) - 0.05, p.z);
    treeQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
    scaleVec.set(s, s, s);
    matrix.compose(posVec, treeQuat, scaleVec);
    tufts.setMatrixAt(placed, matrix);
    placed += 1;
  }
  tufts.count = placed;
  tufts.instanceMatrix.needsUpdate = true;
  group.add(tufts);

  // Distant mountain rings: three layers with height-graded colour so the
  // horizon reads as hazy ranges rather than flat cut-out walls.
  function addRidge(radius, baseH, amp, lowColor, highColor, seed, snow = 0) {
    const seg = 120;
    const pos = [];
    const col = [];
    const low = new THREE.Color(lowColor);
    const high = new THREE.Color(highColor);
    const snowColor = new THREE.Color(0xf2f7fb);
    const tmpColor = new THREE.Color();

    function heightAt(a) {
      return (
        baseH +
        amp * (0.5 + 0.5 * Math.sin(3 * a + seed)) +
        amp * 0.34 * Math.sin(7 * a + seed * 2.1) +
        amp * 0.2 * Math.sin(13 * a + seed * 0.7) +
        amp * 0.09 * Math.cos(23 * a + seed * 1.7)
      );
    }

    function push(x, y, z, top) {
      pos.push(x, y, z);
      const f = clamp((y + 40) / (top + 40), 0, 1);
      tmpColor.copy(low).lerp(high, Math.pow(f, 1.3));
      if (snow > 0 && f > 0.8) {
        tmpColor.lerp(snowColor, ((f - 0.8) / 0.2) * snow);
      }
      col.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }

    for (let i = 0; i < seg; i += 1) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const h0 = heightAt(a0);
      const h1 = heightAt(a1);
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;

      push(x0, -40, z0, h0);
      push(x1, -40, z1, h1);
      push(x0, h0, z0, h0);
      push(x1, -40, z1, h1);
      push(x1, h1, z1, h1);
      push(x0, h0, z0, h0);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        fog: true,
      })
    );
    mesh.name = "ridge";
    group.add(mesh);
  }

  // The ridge rings must enclose the whole circuit: a fixed multiplier of
  // ridgeScale put the inner ring on top of long layouts (Spa, Jeddah, Baku,
  // Las Vegas), leaving a wall across the middle of the lap. Derive the inner
  // radius from the furthest centreline point plus a wide margin, and space
  // the outer rings beyond it.
  let trackReach = 0;
  for (const p of points) {
    trackReach = Math.max(trackReach, Math.hypot(p.x, p.z));
  }
  const ridgeScale = layout.ridgeScale;
  const ridgeInner = Math.max(760 * ridgeScale, trackReach + 420);
  const ridgeMid = Math.max(1120 * ridgeScale, ridgeInner + 520);
  const ridgeOuter = Math.max(1620 * ridgeScale, ridgeMid + 700);
  addRidge(ridgeInner, 26 * ridgeScale, 58 * ridgeScale, 0x4f6658, 0x879ba7, 1.3);
  addRidge(
    ridgeMid,
    60 * ridgeScale,
    100 * ridgeScale,
    0x7f98ac,
    0xc3d2df,
    4.1,
    0.25
  );
  addRidge(
    ridgeOuter,
    118 * ridgeScale,
    142 * ridgeScale,
    0x9db3c4,
    0xe4eef6,
    2.7,
    0.55
  );

  // --- start gantry and lights --------------------------------------------
  const gantry = new THREE.Group();
  const gantryPostMat = new THREE.MeshStandardMaterial({
    color: 0x2a2e33,
    metalness: 0.5,
    roughness: 0.4,
  });
  const postGeo = new THREE.BoxGeometry(0.38, 6.6, 0.38);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, gantryPostMat);
    post.position.set(side * (TRACK.halfWidth + 1.3), 3.3, 0);
    post.castShadow = true;
    gantry.add(post);
  }
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry((TRACK.halfWidth + 1.3) * 2 + 0.4, 0.55, 0.7),
    gantryPostMat
  );
  beam.position.y = 6.4;
  beam.castShadow = true;
  gantry.add(beam);

  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(9.5, 1.8),
    new THREE.MeshBasicMaterial({ map: makeBannerTexture(), side: THREE.DoubleSide })
  );
  banner.position.set(0, 7.6, 0.1);
  banner.rotation.y = Math.PI;
  gantry.add(banner);

  const lightPanel = new THREE.Group();
  lightPanel.position.set(0, 5.55, -0.45);
  const panelBox = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.78, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x101214, roughness: 0.5 })
  );
  lightPanel.add(panelBox);

  const lightMats = [];
  for (let i = 0; i < 5; i += 1) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2a0b0b,
      emissive: 0x000000,
      emissiveIntensity: 2.4,
      roughness: 0.35,
    });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.1, 18), mat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(-1.6 + i * 0.8, 0, -0.18);
    lightPanel.add(lamp);
    lightMats.push(mat);
  }
  gantry.add(lightPanel);
  gantry.position.set(start.x, start.y, start.z);
  gantry.rotation.y = startHeading;
  group.add(gantry);

  function setStartLights(count, mode = "red") {
    for (let i = 0; i < lightMats.length; i += 1) {
      const on = mode === "red" ? i < count : mode === "green";
      const color = mode === "green" ? 0x33ff66 : 0xff1a1a;
      lightMats[i].emissive.setHex(on ? color : 0x000000);
      lightMats[i].color.setHex(on ? color : 0x2a0b0b);
    }
  }

  // Flags near the start line.
  const flags = [];
  for (const side of [-1, 1]) {
    const p = ringPoint(6, side * (TRACK.halfWidth + 6.2));
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 7.5, 6),
      new THREE.MeshStandardMaterial({ color: 0xcfd2d4, metalness: 0.5, roughness: 0.4 })
    );
    pole.position.set(p.x, p.y + 3.75, p.z);
    group.add(pole);
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.9),
      new THREE.MeshStandardMaterial({
        color: side === 1 ? 0xe10600 : 0xf0f0ea,
        side: THREE.DoubleSide,
        roughness: 0.8,
      })
    );
    cloth.position.set(p.x + (side === 1 ? 0.78 : -0.78), p.y + 6.9, p.z);
    cloth.rotation.y = startHeading + Math.PI / 2;
    group.add(cloth);
    flags.push({
      cloth,
      baseYaw: cloth.rotation.y,
      phase: Math.random() * Math.PI * 2,
    });
  }

  // --- sponsor bridge ------------------------------------------------------
  {
    const bridgeIndex = Math.round(N * 0.414);
    const bp = ringPoint(bridgeIndex, 0);
    const bt = tangents[bridgeIndex];
    const bridge = new THREE.Group();
    bridge.position.set(bp.x, bp.y, bp.z);
    bridge.rotation.y = Math.atan2(bt.x, bt.z);

    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0x30353b,
      metalness: 0.45,
      roughness: 0.48,
    });
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.2, 0.55), bridgeMat);
      post.position.set(side * (TRACK.halfWidth + 4.9), 3.1, 0);
      post.castShadow = true;
      bridge.add(post);
    }
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry((TRACK.halfWidth + 4.9) * 2 + 0.5, 0.6, 0.8),
      bridgeMat
    );
    beam.position.y = 6.15;
    beam.castShadow = true;
    bridge.add(beam);

    const bridgeBannerMat = new THREE.MeshBasicMaterial({
      map: makeAdTexture("VELOCITY", "#f4f4ef", "#c0202d"),
      side: THREE.DoubleSide,
    });
    for (const dir of [0, Math.PI]) {
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 1.8), bridgeBannerMat);
      banner.position.set(0, 7.2, dir === 0 ? 0.06 : -0.06);
      banner.rotation.y = dir;
      bridge.add(banner);
    }
    group.add(bridge);
  }

  // --- clouds --------------------------------------------------------------
  const cloudTex = makeCloudTexture();
  const clouds = [];
  for (let i = 0; i < 24; i += 1) {
    const baseOpacity = 0.38 + Math.random() * 0.26;
    const mat = new THREE.SpriteMaterial({
      map: cloudTex,
      transparent: true,
      depthWrite: false,
      opacity: baseOpacity,
      fog: false,
      color: 0xe7eef7,
    });
    const sprite = new THREE.Sprite(mat);
    const angle = Math.random() * Math.PI * 2;
    const radius = 480 + Math.random() * 1150;
    const height = 165 + Math.random() * 205;
    sprite.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
    sprite.scale.set(210 + Math.random() * 300, 74 + Math.random() * 96, 1);
    group.add(sprite);
    clouds.push({
      sprite,
      baseOpacity,
      angle,
      radius,
      height,
      speed: (0.0035 + Math.random() * 0.005) * (Math.random() < 0.5 ? -1 : 1),
    });
  }

  // --- birds ---------------------------------------------------------------
  // A distant circling flock is cheap (one instanced draw) and makes the sky
  // feel alive between cloud banks.
  const birdPositions = new Float32Array([
    0.62, 0, 0, -0.36, 0, 0.86, -0.14, 0, 0.16,
    0.62, 0, 0, -0.14, 0, -0.16, -0.36, 0, -0.86,
  ]);
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute("position", new THREE.BufferAttribute(birdPositions, 3));
  birdGeo.computeVertexNormals();
  const birdCount = 16;
  const birds = new THREE.InstancedMesh(
    birdGeo,
    new THREE.MeshBasicMaterial({
      color: 0x2f353b,
      side: THREE.DoubleSide,
      fog: true,
    }),
    birdCount
  );
  birds.frustumCulled = false;
  const birdData = [];
  for (let i = 0; i < birdCount; i += 1) {
    birdData.push({
      radius: 170 + Math.random() * 300,
      height: 92 + Math.random() * 78,
      angle: Math.random() * Math.PI * 2,
      speed: (0.035 + Math.random() * 0.03) * (Math.random() < 0.5 ? -1 : 1),
      phase: Math.random() * Math.PI * 2,
      size: 1.1 + Math.random() * 0.9,
    });
  }
  group.add(birds);
  const birdMatrix = new THREE.Matrix4();
  const birdQuat = new THREE.Quaternion();
  const birdPos = new THREE.Vector3();
  const birdScale = new THREE.Vector3();
  const birdAxis = new THREE.Vector3(0, 1, 0);

  // --- wet-track treatment -------------------------------------------------
  // `wetness` runs 0 (bone dry) to 1 (standing water). Rain darkens and
  // polishes the asphalt and kerbs, dims the painted lines and cools the
  // grass, while the cloud bank takes the current weather's tint/opacity.
  const DRY_LOOK = {
    roadColor: new THREE.Color(0xffffff),
    apronColor: new THREE.Color(0x70736f),
    kerbColor: new THREE.Color(0xffffff),
    lineColor: new THREE.Color(0xefefe8),
    gravelColor: new THREE.Color(0xffffff),
    terrainColor: new THREE.Color(0xffffff),
  };
  const WET_LOOK = {
    roadColor: new THREE.Color(0x7b8591),
    apronColor: new THREE.Color(0x3d444c),
    kerbColor: new THREE.Color(0xc2cad3),
    lineColor: new THREE.Color(0xb9c2cb),
    gravelColor: new THREE.Color(0x8c949c),
    terrainColor: new THREE.Color(0x8fa38c),
  };
  let currentWetness = 0;
  function setWetness(wetness = 0, cloudTint = 0xe7eef7, cloudOpacity = 1) {
    const w = clamp(Number(wetness) || 0, 0, 1);
    currentWetness = w;
    const roadMat = road.material;
    roadMat.color.copy(DRY_LOOK.roadColor).lerp(WET_LOOK.roadColor, w);
    roadMat.roughness = 0.94 + (0.34 - 0.94) * w;
    roadMat.metalness = 0.02 + (0.16 - 0.02) * w;
    apronMat.color.copy(DRY_LOOK.apronColor).lerp(WET_LOOK.apronColor, w);
    apronMat.roughness = 1 - 0.52 * w;
    kerbMat.color.copy(DRY_LOOK.kerbColor).lerp(WET_LOOK.kerbColor, w);
    kerbMat.roughness = 0.82 - 0.4 * w;
    lineMat.color.copy(DRY_LOOK.lineColor).lerp(WET_LOOK.lineColor, w);
    lineMat.roughness = 0.7 - 0.35 * w;
    gravelMat.color.copy(DRY_LOOK.gravelColor).lerp(WET_LOOK.gravelColor, w);
    terrain.material.color.copy(DRY_LOOK.terrainColor).lerp(WET_LOOK.terrainColor, w);
    terrain.material.roughness = 1 - 0.25 * w;
    birds.visible = w < 0.5;
    for (const cloud of clouds) {
      cloud.sprite.material.color.setHex(cloudTint);
      cloud.sprite.material.opacity = Math.min(1, cloud.baseOpacity * cloudOpacity);
    }
  }

  return {
    group,
    layout,
    id: layout.id,
    name: layout.name,
    label: layout.label,
    spec: layout.spec,
    abbr: layout.abbr,
    surface: layout.surface ?? "ROAD",
    pitSide,
    fogFar: layout.fogFar,
    points,
    tangents,
    cum,
    length,
    segments: N,
    halfWidth: TRACK.halfWidth,
    kerbWidth: TRACK.kerbWidth,
    barrierOffset,
    get wetness() {
      return currentWetness;
    },
    animate(dt, elapsed) {
      for (const cloud of clouds) {
        cloud.angle += cloud.speed * dt;
        cloud.sprite.position.set(
          Math.cos(cloud.angle) * cloud.radius,
          cloud.height,
          Math.sin(cloud.angle) * cloud.radius
        );
      }
      for (const flag of flags) {
        flag.cloth.rotation.y =
          flag.baseYaw + Math.sin(elapsed * 2.6 + flag.phase) * 0.22;
        flag.cloth.rotation.z = Math.sin(elapsed * 3.7 + flag.phase * 1.7) * 0.055;
      }
      if (birds.visible) {
        for (let i = 0; i < birdData.length; i += 1) {
          const bird = birdData[i];
          bird.angle += bird.speed * dt;
          const flap = 0.78 + Math.sin(elapsed * 8.5 + bird.phase) * 0.22;
          birdPos.set(
            Math.cos(bird.angle) * bird.radius,
            bird.height + Math.sin(elapsed * 0.4 + bird.phase) * 5,
            Math.sin(bird.angle) * bird.radius
          );
          birdQuat.setFromAxisAngle(
            birdAxis,
            Math.atan2(
              -Math.cos(bird.angle) * Math.sign(bird.speed),
              -Math.sin(bird.angle) * Math.sign(bird.speed)
            )
          );
          birdScale.set(bird.size, bird.size, bird.size * flap);
          birdMatrix.compose(birdPos, birdQuat, birdScale);
          birds.setMatrixAt(i, birdMatrix);
        }
        birds.instanceMatrix.needsUpdate = true;
      }
    },
    // Outer limit for a car corner. The pit wall sits closer to the track than
    // the barrier on the start straight, so the inner limit tightens there.
    wallLimit(index, side) {
      if (side === pitSide) {
        const rel = (((index - pitI0) % N) + N) % N;
        if (rel <= pitI1 - pitI0) return TRACK.halfWidth + 2.2 - 0.2;
      }
      return barrierOffset - 0.2;
    },
    nearest,
    terrainHeight,
    heightAt(index, t) {
      const a = points[((index % N) + N) % N];
      const b = points[(((index + 1) % N) + N) % N];
      return a.y + (b.y - a.y) * clamp(t ?? 0, 0, 1);
    },
    setStartLights,
    setWetness,
    startHeading,
    start: { x: points[0].x, y: points[0].y, z: points[0].z },
  };
}
