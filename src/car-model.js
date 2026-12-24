import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createCarMesh } from "./car-mesh.js";
import { createBoundedCache } from "./car-cache.js";
import { DEFAULT_HELMET, HELMET_VISORS, normaliseHelmet } from "./characters.js";

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

// Public assets are served from the deploy base, not the domain root: a project
// Pages site lives at /<repo>/, so "/models/x.glb" would 404 in production.
// BASE_URL is "/" in dev and "/TRAMAC/" for the Pages build, and always ends
// with a slash.
const assetUrl = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, "")}`;

const ktx2Loader = new KTX2Loader().setTranscoderPath(assetUrl("basis/"));
loader.setKTX2Loader(ktx2Loader);

// KTX2 textures need the renderer to choose a transcode target. The loader is
// shared by every body, so main calls this once after creating the renderer.
export function configureCarTextures(renderer) {
  ktx2Loader.detectSupport(renderer);
}

const CAMERA_DEFAULTS = {
  cockpit: { pos: [0, 0.86, 0.16], pitchDeg: -2, fov: 58 },
  bumper: { pos: [0, 0.52, 2.75], pitchDeg: -1, fov: 60 },
  nearChase: { pos: [0, 1.8, -5.1], pitchDeg: -5, fov: 55 },
  farChase: { pos: [0, 2.5, -6.4], pitchDeg: -5, fov: 55 },
};

const WHEEL_SIDES = ["LF", "RF", "LR", "RR"];

export const FINISH_PRESETS = {
  gloss: { roughness: 0.24, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 },
  satin: { roughness: 0.46, metalness: 0.4, clearcoat: 0.45, clearcoatRoughness: 0.3 },
  matte: { roughness: 0.78, metalness: 0.18, clearcoat: 0, clearcoatRoughness: 0.6 },
  chrome: { roughness: 0.06, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.03 },
};

const DARK_GLASS = new THREE.Color(0x05070a);

// Material names are the only reliable role marker across twelve imported
// bodies (LibreCorsa, BMW, AMG, Porsche, Ferrari, WillItBlender, tevy.dev and
// the baked PSX van). Classify by word, not substring: "primary" contains
// "rim", and mirror glass must not be treated as a window.
function materialRole(name) {
  const lower = (name ?? "").toLowerCase();
  if (!lower) return null;
  const tokens = lower.split(/[^a-z0-9]+/).filter(Boolean);
  const has = (token) => tokens.some((entry) => entry === token);
  const starts = (prefix) => tokens.some((entry) => entry.startsWith(prefix));

  if (starts("caliper")) return "caliper";
  const glass = starts("glass") || starts("glazing") || starts("window");
  const lightGlass = starts("light") || starts("lamp") || starts("mirror") || starts("screen");
  if (glass && !lightGlass) return "glass";
  if (starts("brake") || has("disc") || has("disk") || starts("rotor")) return null;
  if (starts("mirror") || starts("trim") || starts("grille") || starts("radiator")) return null;
  // Rim checks come before the tire check because some hubs are named
  // "BMWMAT_Tire_Hub1": the tire word is a category prefix, not the part.
  if (starts("rim") || starts("alloy") || starts("spoke") || starts("hub") || starts("dish")) {
    return "rim";
  }
  if (has("aluminum") || has("aluminium")) return "rim";
  if (starts("tire") || starts("tyre") || starts("rubber")) return null;
  return null;
}

const clampNumber = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

// The first five bodies are adapted from LibreCorsa's published cars. Three are
// CC BY 4.0 and the two GT3 bodies are CC BY-NC-SA 4.0. The last four are CC0
// models from WillItBlender.dev and psx-retro-assets.itch.io. See CREDITS.md.
export const CARS = {
  f26: {
    id: "f26",
    name: "LC26",
    fullName: "LC26 Prototype",
    className: "Formula Open-Wheel",
    year: "2026",
    spec: "Formula Open-Wheel · 2026 · 257 km/h",
    file: "/models/f26/f26.glb",
    colors: { primary: 0xd0122b, secondary: 0xf2f1ec, accent: 0x17191d },
    fallbackCameras: CAMERA_DEFAULTS,
    credit:
      "“F1 2026 concept (polygon model)” by Qvist Designs, CC BY 4.0. Recoloured and re-rigged for TARMAC.",
    sourceUrl: "https://qvistdesigns.framer.website/",
  },
  f25: {
    id: "f25",
    name: "LC25",
    fullName: "LC25 Prototype",
    className: "Formula Open-Wheel",
    year: "2025",
    spec: "Formula Open-Wheel · 2025 · 257 km/h",
    file: "/models/f25/f25.glb",
    colors: { primary: 0xf2f1ec, secondary: 0xd0122b, accent: 0x17191d },
    fallbackCameras: CAMERA_DEFAULTS,
    credit:
      "“F1 2025 McLaren MCL39” by shunqi, CC BY 4.0. Recoloured and re-rigged for TARMAC.",
    sourceUrl:
      "https://sketchfab.com/3d-models/f1-2025-mclaren-mcl39-c6194270002b401bb25be7e35ab56e34",
  },
  lmdh: {
    id: "lmdh",
    name: "LC-LMDH",
    fullName: "LC-LMDH Hypercar",
    className: "Endurance Prototype",
    year: "2026",
    spec: "Endurance prototype · 2026 · 257 km/h",
    file: "/models/lmdh/lmdh.glb",
    colors: { primary: 0xd0122b, secondary: 0x14161a, accent: 0xf2f1ec },
    fallbackCameras: {
      cockpit: { pos: [0.17, 0.88, 0.3], pitchDeg: -3, fov: 60 },
      bumper: { pos: [0, 0.55, 1.92], pitchDeg: -3, fov: 60 },
      nearChase: { pos: [0, 1.55, -5.5], pitchDeg: -10, fov: 60 },
      farChase: { pos: [0, 2.05, -7.5], pitchDeg: -10, fov: 60 },
    },
    credit:
      "Porsche 963 LMDH hypercar by kilianhoffmann13, CC BY 4.0. Recoloured and re-rigged for TARMAC.",
    sourceUrl:
      "https://sketchfab.com/3d-models/porsche-963-lmdh-hypercar-d786aa263a804254aa92543dda11dba0",
  },
  bmw: {
    id: "bmw",
    name: "M4 GT3",
    fullName: "BMW M4 GT3 Evo",
    className: "GT3",
    year: "2025",
    spec: "GT3 · 2025 · 257 km/h",
    file: "/models/bmw/bmw.glb",
    colors: { primary: 0x1c4f9c, secondary: 0xf2f1ec, accent: 0xd0122b },
    fallbackCameras: {
      cockpit: { pos: [0.31, 0.96, -0.39], pitchDeg: -4.17, fov: 60 },
      bumper: { pos: [0, 0.95, 1.15], pitchDeg: -3, fov: 60 },
      nearChase: { pos: [0, 1.9, -5.4], pitchDeg: -10, fov: 60 },
      farChase: { pos: [0, 2.4, -7.4], pitchDeg: -10, fov: 60 },
    },
    credit:
      "“2025 BMW M4 GT3 EVO G82” by Ddiaz Design, CC BY-NC-SA 4.0. Recoloured and re-rigged for TARMAC.",
    sourceUrl:
      "https://sketchfab.com/3d-models/2025-bmw-m4-gt3-evo-g82-113f83dd87064697a5ec2511d280b9d5",
  },
  amg: {
    id: "amg",
    name: "AMG GT3",
    fullName: "Mercedes-AMG GT3 Evo",
    className: "GT3",
    year: "2020",
    spec: "GT3 · 2020 · 257 km/h · Factory livery",
    file: "/models/amg/amg.glb",
    colors: { primary: 0x2b2f35, secondary: 0xf2f1ec, accent: 0xd0122b },
    fallbackCameras: {
      cockpit: { pos: [0.4, 0.94, -0.58], pitchDeg: -4.17, fov: 60 },
      bumper: { pos: [0, 0.92, 0.9], pitchDeg: -3, fov: 60 },
      nearChase: { pos: [0, 1.85, -5.2], pitchDeg: -10, fov: 60 },
      farChase: { pos: [0, 2.35, -7.2], pitchDeg: -10, fov: 60 },
    },
    // The supplied body carries a baked racing livery, so the paint swatches
    // are disabled in the menu for this car.
    factoryLivery: true,
    credit:
      "Mercedes-AMG GT3 by Vecarz with the Red Bull Racing livery by VTX, CC BY-NC-SA 4.0. Re-rigged for TARMAC.",
    sourceUrl:
      "https://sketchfab.com/3d-models/mercedes-amg-gt3-red-bull-racing-035f061cb6624effbc483d5f9b5ecaba",
  },
  porsche: {
    id: "porsche",
    name: "911 GT3 RS",
    fullName: "Porsche 911 GT3 RS (992)",
    className: "Track Car",
    year: "2023",
    spec: "Track car · 992 · 257 km/h",
    file: "/models/porsche/porsche.glb",
    colors: { primary: 0xf0b400, secondary: 0x16181d, accent: 0xd0122b },
    paintMaterials: { primary: ["racing yellow clearcoat"] },
    fallbackCameras: {
      cockpit: { pos: [-0.36, 1.03, 0.2], pitchDeg: -3, fov: 62 },
      bumper: { pos: [0, 0.72, 2.3], pitchDeg: -4, fov: 62 },
      nearChase: { pos: [0, 1.78, -5.4], pitchDeg: -7, fov: 58 },
      farChase: { pos: [0, 2.24, -7.3], pitchDeg: -7, fov: 58 },
    },
    credit:
      "“Porsche 911 GT3 RS (992)” generated with WillItBlender, CC0. Recoloured and re-rigged for TARMAC.",
    sourceUrl:
      "https://willitblender.dev/assets/631920c3-eed7-415e-a7b6-c936a14dd682",
  },
  ferrari: {
    id: "ferrari",
    name: "296 GT3",
    fullName: "Ferrari 296 GT3",
    className: "GT3",
    year: "2023",
    spec: "GT3 · 2023 · 257 km/h",
    file: "/models/ferrari/ferrari.glb",
    rotationY: -Math.PI / 2,
    colors: { primary: 0xc8101e, secondary: 0xf2f1ec, accent: 0x0f7a3d },
    paintMaterials: {
      primary: ["rossocorsa"],
      secondary: ["stripewhite"],
      accent: ["verde"],
    },
    fallbackCameras: {
      cockpit: { pos: [-0.35, 1.0, 0.16], pitchDeg: -3, fov: 62 },
      bumper: { pos: [0, 0.74, 2.35], pitchDeg: -4, fov: 62 },
      nearChase: { pos: [0, 1.72, -5.6], pitchDeg: -7, fov: 58 },
      farChase: { pos: [0, 2.16, -7.4], pitchDeg: -7, fov: 58 },
    },
    credit:
      "“Ferrari 296 GT3” generated with WillItBlender, CC0. Recoloured and re-rigged for TARMAC.",
    sourceUrl:
      "https://willitblender.dev/assets/ce56c392-78e3-4572-b3ab-f5b9e50d1f0c",
  },
  omni: {
    id: "omni",
    name: "OMNI",
    fullName: "Maruti Omni (Suzuki Every)",
    className: "Kei Van",
    year: "1990",
    spec: "Kei van · 1990 · 257 km/h",
    file: "/models/omni/omni.glb",
    rotationY: -Math.PI / 2,
    scale: 0.92,
    splitWheels: true,
    fixedPaint: true,
    liveryNote: "MODEL PAINT",
    colors: { primary: 0xe8e6dc, secondary: 0x2c3138, accent: 0xd0122b },
    fallbackCameras: {
      cockpit: { pos: [-0.36, 1.4, 0.95], pitchDeg: -4, fov: 64 },
      bumper: { pos: [0, 0.62, 1.76], pitchDeg: -3, fov: 64 },
      nearChase: { pos: [0, 2.05, -4.7], pitchDeg: -8, fov: 60 },
      farChase: { pos: [0, 2.65, -6.7], pitchDeg: -8, fov: 60 },
    },
    credit:
      "“PSX Japanese Car” (Suzuki Every wagon) by PSX Retro Assets, CC0. The Suzuki Every was sold in India as the Maruti Omni; presented here as the Maruti Omni. Re-rigged for TARMAC.",
    sourceUrl: "https://psx-retro-assets.itch.io/psx-japanese-car",
  },
  coupe: {
    id: "coupe",
    name: "TARMAC GT",
    fullName: "TARMAC Sport Coupe",
    className: "Sports Car",
    year: "2026",
    spec: "Sports coupe · 2026 · 257 km/h",
    file: "/models/coupe/coupe.glb",
    colors: { primary: 0xc8101e, secondary: 0x15171b, accent: 0xd9a441 },
    paintMaterials: { primary: ["paint_red"], accent: ["caliper"] },
    fallbackCameras: {
      cockpit: { pos: [-0.38, 0.93, 0.06], pitchDeg: -3, fov: 62 },
      bumper: { pos: [0, 0.62, 2.2], pitchDeg: -4, fov: 62 },
      nearChase: { pos: [0, 1.58, -5.2], pitchDeg: -7, fov: 58 },
      farChase: { pos: [0, 2.02, -7.1], pitchDeg: -7, fov: 58 },
    },
    credit:
      "“Sports Coupe (red)” generated with WillItBlender, CC0. Recoloured and re-rigged for TARMAC.",
    sourceUrl:
      "https://willitblender.dev/assets/fdfb85f7-0b50-43f7-a1a4-4e38ffccedce",
  },
  supercar: {
    id: "supercar",
    name: "VXR-12",
    fullName: "TARMAC VXR-12",
    className: "Mid-Engine Supercar",
    year: "2026",
    spec: "Mid-engine V12 · 2026 · 257 km/h",
    file: "/models/supercar/supercar.glb",
    colors: { primary: 0xe2661f, secondary: 0x16181d, accent: 0xd92b2b },
    paintMaterials: { primary: ["paint"], accent: ["caliper"] },
    fallbackCameras: {
      cockpit: { pos: [-0.36, 0.76, 0.12], pitchDeg: -3, fov: 62 },
      bumper: { pos: [0, 0.52, 2.42], pitchDeg: -4, fov: 62 },
      nearChase: { pos: [0, 1.28, -5.25], pitchDeg: -7, fov: 58 },
      farChase: { pos: [0, 1.74, -6.9], pitchDeg: -7, fov: 58 },
    },
    audio: "v12",
    credit:
      "“Mid-Engine Supercar” by tevy.dev, CC0. Recoloured and re-rigged for TARMAC.",
    sourceUrl: "https://tevy.dev/models/supercar",
  },
  electricgt: {
    id: "electricgt",
    name: "E-GT",
    fullName: "TARMAC E-GT",
    className: "Electric Grand Tourer",
    year: "2026",
    spec: "Electric grand tourer · 2026 · 257 km/h",
    file: "/models/electricgt/electricgt.glb",
    colors: { primary: 0x2a6fb0, secondary: 0x101318, accent: 0x3ad0c6 },
    paintMaterials: {
      primary: ["paint", "paint_body"],
      accent: ["caliper"],
    },
    fallbackCameras: {
      cockpit: { pos: [-0.36, 0.88, 0.05], pitchDeg: -3, fov: 62 },
      bumper: { pos: [0, 0.58, 2.48], pitchDeg: -4, fov: 62 },
      nearChase: { pos: [0, 1.38, -5.3], pitchDeg: -7, fov: 58 },
      farChase: { pos: [0, 1.84, -6.95], pitchDeg: -7, fov: 58 },
    },
    audio: "ev",
    credit:
      "“Electric Grand Tourer” by tevy.dev, CC0. Recoloured and re-rigged for TARMAC.",
    sourceUrl: "https://tevy.dev/models/electric-gt",
  },
  muscle: {
    id: "muscle",
    name: "V8 '69",
    fullName: "TARMAC V8 Fastback",
    className: "Muscle Car",
    year: "1969",
    spec: "V8 muscle car · 1969 · 257 km/h",
    file: "/models/muscle/muscle.glb",
    colors: { primary: 0x8f1418, secondary: 0xf2f1ec, accent: 0xd92b2b },
    paintMaterials: {
      primary: ["paint", "paint_body"],
      secondary: ["stripe_body"],
      accent: ["caliper"],
    },
    fallbackCameras: {
      cockpit: { pos: [-0.36, 0.94, -0.16], pitchDeg: -3, fov: 62 },
      bumper: { pos: [0, 0.6, 2.55], pitchDeg: -4, fov: 62 },
      nearChase: { pos: [0, 1.48, -5.45], pitchDeg: -7, fov: 58 },
      farChase: { pos: [0, 1.96, -7.1], pitchDeg: -7, fov: 58 },
    },
    audio: "v8",
    credit:
      "“Muscle Car” by tevy.dev, CC0. Recoloured and re-rigged for TARMAC.",
    sourceUrl: "https://tevy.dev/models/muscle-car",
  },
};

export const CAR_ORDER = [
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
export const DEFAULT_CAR = "f26";

// Paint-zone combinations. Each one recolours the bodies that expose a
// body-paint material, giving more visual choice without pretending unlicensed
// meshes exist.
export const LIVERIES = {
  works: {
    id: "works",
    name: "Works",
    colors: { primary: 0xb9bfc6, secondary: 0xd0122b, accent: 0x17191d },
  },
  tarmac: {
    id: "tarmac",
    name: "Tarmac",
    colors: { primary: 0xd0122b, secondary: 0xf2f1ec, accent: 0x17191d },
  },
  azzurro: {
    id: "azzurro",
    name: "Azzurro",
    colors: { primary: 0x1d5fbf, secondary: 0xf2f1ec, accent: 0x101318 },
  },
  verde: {
    id: "verde",
    name: "Verde",
    colors: { primary: 0x137a4b, secondary: 0xe8e6dc, accent: 0x14171a },
  },
  notte: {
    id: "notte",
    name: "Notte",
    colors: { primary: 0x22262d, secondary: 0xd0122b, accent: 0xf2f1ec },
  },
};

export const LIVERY_ORDER = ["works", "tarmac", "azzurro", "verde", "notte"];
export const DEFAULT_LIVERY = "works";

const preparedLoads = new Map();
const preparedCache = createBoundedCache({
  maxUnpinned: 3,
  onEvict: disposePreparedResources,
});
const tmpVec = new THREE.Vector3();

export function getCarCacheStats() {
  return preparedCache.stats();
}

function cameraFrom(cameras, name, fallbackSet) {
  const raw = cameras?.[name] ?? fallbackSet?.[name] ?? CAMERA_DEFAULTS[name];
  const pos = raw?.pos ?? [0, 0, 0];
  return {
    x: pos[0] ?? 0,
    y: pos[1] ?? 0,
    z: pos[2] ?? 0,
    pitch: ((raw?.pitchDeg ?? 0) * Math.PI) / 180,
    fov: raw?.fov ?? 58,
  };
}

function findExtras(gltf) {
  const nodes = gltf.parser?.json?.nodes ?? [];
  return nodes.find((node) => node.extras?.cameras)?.extras ?? null;
}

function explicitZone(name, spec) {
  const zones = spec.paintMaterials;
  if (!zones) return null;
  for (const zone of ["primary", "secondary", "accent"]) {
    for (const entry of zones[zone] ?? []) {
      if (name === entry.toLowerCase()) return zone;
    }
  }
  return null;
}

function paintZoneFor(name, spec) {
  const lower = (name ?? "").toLowerCase();
  const explicit = explicitZone(lower, spec);
  if (explicit) return explicit;
  if (lower.includes("paint_primary")) return "primary";
  if (lower.includes("paint_secondary")) return "secondary";
  if (lower.includes("paint_accent")) return "accent";
  // Some converted bodies use one textureless body material instead of the
  // three-zone convention.
  if (lower.includes("car_paint") || lower === "paint_red") return "primary";
  return null;
}

// Box3.setFromObject works in world space. The car root is the holder group, so
// every measurement we need for the rig is converted back into that space.
function boxInSpace(object, space) {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return box;
  // A world-space AABB cannot be converted by mapping only its min and max
  // corners: a 90 degree rotation swaps axes and can invert the interval. Map
  // all eight corners and rebuild the box in the target space.
  const result = new THREE.Box3();
  const corner = new THREE.Vector3();
  for (let i = 0; i < 8; i += 1) {
    corner.set(
      i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z
    );
    result.expandByPoint(space.worldToLocal(corner));
  }
  return result;
}

function axleFromSize(size) {
  if (size.x <= size.y && size.x <= size.z) return "x";
  if (size.z <= size.x && size.z <= size.y) return "z";
  return "y";
}

// The game's forward axis is world +Z and its left axis is world +X. A model
// holder may be rotated to point its nose at +Z, so wheel classification has
// to use these directions transformed into holder-local space.
function axleDirections(holder) {
  const inverse = holder.quaternion.clone().invert();
  return {
    forward: new THREE.Vector3(0, 0, 1).applyQuaternion(inverse),
    left: new THREE.Vector3(1, 0, 0).applyQuaternion(inverse),
  };
}

// Positive wheelSpin means the car is moving forward. In game space that is a
// positive rotation about world +X, which can be negative on the axis chosen
// inside a rotated holder.
function spinSignFor(holder, axis) {
  const axle = new THREE.Vector3(1, 0, 0).applyQuaternion(holder.quaternion.clone().invert());
  return axle[axis] < 0 ? -1 : 1;
}

function pairSide(token) {
  switch (token) {
    case "fl":
    case "lf":
      return "LF";
    case "fr":
    case "rf":
      return "RF";
    case "rl":
    case "lr":
      return "LR";
    case "rr":
      return "RR";
    default:
      return null;
  }
}

function wheelSideFromName(name) {
  const tokens = (name ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!tokens.includes("wheel")) return null;
  if (
    tokens.some((token) =>
      ["assembly", "tyre", "tire", "rim", "spoke", "caliper", "disc", "barrel", "hubcap", "nut"].includes(
        token
      )
    )
  ) {
    return null;
  }
  for (const token of tokens) {
    const pair = pairSide(token);
    if (pair) return pair;
  }
  let axle = null;
  let side = null;
  if (tokens.includes("front")) axle = "F";
  else if (tokens.includes("rear") || tokens.includes("back")) axle = "R";
  if (tokens.includes("left") || tokens.includes("l")) side = "L";
  if (tokens.includes("right") || tokens.includes("r")) side = "R";
  return axle && side ? `${side}${axle}` : null;
}

function parentToHolder(holder, object) {
  const world = object.getWorldPosition(new THREE.Vector3());
  return holder.worldToLocal(world);
}

/**
 * Third-party wheel rigs are not consistent. This adapter looks for, in order:
 *   1. the LibreCorsa WHEEL_LF/RF/LR/RR convention,
 *   2. descriptive hub nodes such as wheel_front_L (Porsche),
 *   3. four tire meshes with no hub parent (Ferrari, house coupe),
 *   4. one baked low-poly mesh whose wheels are separate geometry islands
 *      (Maruti Omni).
 * Every discovered wheel is reparented to a pivot at the hub, so the game can
 * steer and spin it with one code path.
 */
function attachNamedHubs(holder, hubs) {
  const wheels = {};
  for (const side of WHEEL_SIDES) {
    const node = hubs[side];
    if (!node) continue;
    const box = boxInSpace(node, holder);
    const center = box.isEmpty()
      ? parentToHolder(holder, node)
      : box.getCenter(new THREE.Vector3());
    const size = box.isEmpty() ? new THREE.Vector3(0.6, 0.6, 0.3) : box.getSize(new THREE.Vector3());
    const pivot = new THREE.Group();
    pivot.name = `TARMAC_WHEEL_${side}`;
    pivot.position.copy(center);
    pivot.rotation.order = "YXZ";
    holder.add(pivot);
    holder.updateMatrixWorld(true);
    pivot.attach(node);
    const spinAxis = axleFromSize(size);
    wheels[side] = {
      pivot,
      radius: Math.max(0.15, Math.max(size.x, size.y, size.z) / 2),
      spinAxis,
      spinSign: spinSignFor(holder, spinAxis),
      parts: 1,
    };
  }
  if (Object.keys(wheels).length === 4) return wheels;
  return null;
}

function findNamedHubs(holder) {
  const found = new Map();
  holder.traverse((object) => {
    if (object.isMesh || !object.name) return;
    const side = wheelSideFromName(object.name);
    if (!side) return;
    const previous = found.get(side);
    if (!previous || object.name.length < previous.name.length) {
      found.set(side, object);
    }
  });
  return found.size === 4 ? Object.fromEntries(found) : null;
}

function findTireWheels(holder) {
  const modelBox = boxInSpace(holder, holder);
  const modelCenter = modelBox.getCenter(new THREE.Vector3());
  const { forward, left } = axleDirections(holder);
  const tires = [];
  holder.traverse((object) => {
    if (!object.isMesh) return;
    const name = (object.name ?? "").toLowerCase();
    if (!/(tire|tyre)/.test(name)) return;
    if (/(spare|idle)/.test(name)) return;
    const box = boxInSpace(object, holder);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) / 2;
    if (radius < 0.12 || radius > 1.2) return;
    tires.push({
      object,
      center: box.getCenter(new THREE.Vector3()),
      radius,
      spinAxis: axleFromSize(size),
    });
  });
  if (tires.length < 4) return null;
  tires.sort((a, b) => b.radius - a.radius);
  const chosen = tires.slice(0, 4);
  const used = new Set();
  const wheels = [];
  for (const tire of chosen) {
    const offset = tire.center.clone().sub(modelCenter);
    const front = offset.dot(forward) >= 0;
    const onLeft = offset.dot(left) >= 0;
    const key = `${onLeft ? "L" : "R"}${front ? "F" : "R"}`;
    if (used.has(key)) return null;
    used.add(key);
    wheels.push({ key, ...tire });
  }
  return wheels;
}

function attachMeshWheels(holder, wheelData) {
  const candidates = [];
  holder.traverse((object) => {
    if (object.isMesh) candidates.push(object);
  });
  const claimed = new Set();
  for (const wheel of wheelData) {
    wheel.parts = [];
    const limit = wheel.radius * 1.22 + 0.02;
    for (const object of candidates) {
      if (claimed.has(object)) continue;
      const box = boxInSpace(object, holder);
      if (box.isEmpty()) continue;
      if (
        box.min.x >= wheel.center.x - limit &&
        box.max.x <= wheel.center.x + limit &&
        box.min.z >= wheel.center.z - limit &&
        box.max.z <= wheel.center.z + limit &&
        box.min.y >= wheel.center.y - limit - 0.03 &&
        box.max.y <= wheel.center.y + limit
      ) {
        wheel.parts.push(object);
        claimed.add(object);
      }
    }
    if (wheel.parts.length === 0) return null;
  }

  const wheels = {};
  for (const wheel of wheelData) {
    const pivot = new THREE.Group();
    pivot.name = `TARMAC_WHEEL_${wheel.key}`;
    pivot.position.copy(wheel.center);
    pivot.rotation.order = "YXZ";
    holder.add(pivot);
    wheels[wheel.key] = {
      pivot,
      radius: wheel.radius,
      spinAxis: wheel.spinAxis ?? "x",
      spinSign: spinSignFor(holder, wheel.spinAxis ?? "x"),
      parts: 0,
    };
  }
  holder.updateMatrixWorld(true);

  const depth = (object) => {
    let d = 0;
    let node = object;
    while ((node = node.parent)) d += 1;
    return d;
  };
  const inside = (object, pivot) => {
    let node = object.parent;
    while (node) {
      if (node === pivot) return true;
      node = node.parent;
    }
    return false;
  };

  for (const wheel of wheelData) {
    const rig = wheels[wheel.key];
    const parts = wheel.parts.slice().sort((a, b) => depth(a) - depth(b));
    for (const part of parts) {
      if (inside(part, rig.pivot)) continue;
      rig.pivot.attach(part);
      rig.parts += 1;
    }
  }
  holder.updateMatrixWorld(true);
  return wheels;
}

function findLargestMesh(holder) {
  let best = null;
  let bestCount = 0;
  holder.traverse((object) => {
    if (!object.isMesh) return;
    const geometry = object.geometry;
    const count = geometry.index
      ? geometry.index.count
      : geometry.getAttribute("position")?.count ?? 0;
    if (count > bestCount) {
      best = object;
      bestCount = count;
    }
  });
  return bestCount >= 240 ? best : null;
}

/**
 * The Maruti Omni is a single baked mesh. Its wheels are separate geometry
 * islands, so we cut those triangles out, bake them into car space and mount
 * each island cluster on its own pivot. The body keeps every other triangle.
 */
function splitBakedWheels(holder, mesh) {
  const geometry = mesh.geometry;
  const index = geometry.getIndex();
  const position = geometry.getAttribute("position");
  if (!index || !position) return null;

  const vertexCount = position.count;
  const parents = new Int32Array(vertexCount).fill(-1);
  const find = (x) => {
    while (parents[x] >= 0) {
      if (parents[parents[x]] >= 0) parents[x] = parents[parents[x]];
      x = parents[x];
    }
    return x;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parents[b] = a;
  };
  for (let i = 0; i < index.count; i += 3) {
    union(index.getX(i), index.getX(i + 1));
    union(index.getX(i + 1), index.getX(i + 2));
  }

  const toHolder = new THREE.Matrix4()
    .copy(holder.matrixWorld)
    .invert()
    .multiply(mesh.matrixWorld);
  const local = new Float32Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v += 1) {
    tmpVec.fromBufferAttribute(position, v).applyMatrix4(toHolder);
    local[v * 3] = tmpVec.x;
    local[v * 3 + 1] = tmpVec.y;
    local[v * 3 + 2] = tmpVec.z;
  }

  const islands = new Map();
  for (let v = 0; v < vertexCount; v += 1) {
    const root = find(v);
    let island = islands.get(root);
    if (!island) {
      island = {
        triangles: [],
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      };
      islands.set(root, island);
    }
    for (let k = 0; k < 3; k += 1) {
      const value = local[v * 3 + k];
      island.min[k] = Math.min(island.min[k], value);
      island.max[k] = Math.max(island.max[k], value);
    }
  }
  for (let i = 0; i < index.count; i += 3) {
    const root = find(index.getX(i));
    islands.get(root)?.triangles.push(i / 3);
  }

  // Wheel faces are flat, roughly round islands. Keep only the size/height
  // cluster that matches a set of four wheels so decorative round details
  // elsewhere on the body do not get split off.
  const discs = [];
  for (const island of islands.values()) {
    const size = island.max.map((value, k) => value - island.min[k]);
    const flat = size.filter((value) => value < 0.06).length;
    const round = size.filter((value) => value >= 0.32 && value <= 0.98);
    if (flat !== 1 || round.length !== 2) continue;
    if (Math.abs(round[0] - round[1]) / Math.max(round[0], round[1]) > 0.22) continue;
    const center = new THREE.Vector3(
      (island.min[0] + island.max[0]) / 2,
      (island.min[1] + island.max[1]) / 2,
      (island.min[2] + island.max[2]) / 2
    );
    if (center.y < 0.05 || center.y > 1.1) continue;
    discs.push({ island, center, radius: (round[0] + round[1]) / 4 });
  }
  if (discs.length < 4) return null;

  const maxRadius = Math.max(...discs.map((disc) => disc.radius));
  const sized = discs.filter((disc) => disc.radius >= Math.max(0.12, maxRadius * 0.72));
  const buckets = new Map();
  for (const disc of sized) {
    const bucket = Math.round(disc.center.y / 0.1);
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
  }
  let bestBucket = 0;
  let bestCount = 0;
  for (const [bucket, count] of buckets) {
    if (count > bestCount) {
      bestCount = count;
      bestBucket = bucket;
    }
  }
  const wheelDiscs = sized.filter(
    (disc) => Math.abs(disc.center.y - bestBucket * 0.1) <= 0.12
  );
  if (wheelDiscs.length < 4) return null;

  const modelBox = boxInSpace(holder, holder);
  const modelCenter = modelBox.getCenter(new THREE.Vector3());
  const { forward, left } = axleDirections(holder);
  const wheelTriangles = { LF: [], RF: [], LR: [], RR: [] };
  const wheelKeys = new Set();
  for (const disc of wheelDiscs) {
    const offset = disc.center.clone().sub(modelCenter);
    const key = `${offset.dot(left) >= 0 ? "L" : "R"}${
      offset.dot(forward) >= 0 ? "F" : "R"
    }`;
    wheelKeys.add(key);
    wheelTriangles[key].push(...disc.island.triangles);
    disc.island.wheel = true;
  }
  if (wheelKeys.size !== 4) return null;

  const bodyTriangles = [];
  for (const island of islands.values()) {
    if (!island.wheel) bodyTriangles.push(...island.triangles);
  }
  if (!bodyTriangles.length) return null;
  for (const key of WHEEL_SIDES) {
    if (!wheelTriangles[key].length) return null;
  }

  const triangleIndex = (triangles) => {
    const result = new Uint32Array(triangles.length * 3);
    triangles.forEach((triangle, i) => {
      result[i * 3] = index.getX(triangle * 3);
      result[i * 3 + 1] = index.getX(triangle * 3 + 1);
      result[i * 3 + 2] = index.getX(triangle * 3 + 2);
    });
    return result;
  };

  // Validate and build everything before touching the body geometry.
  const wheelGeometry = {};
  const wheelCenters = {};
  const wheelBounds = {};
  for (const key of WHEEL_SIDES) {
    const wheelIndex = triangleIndex(wheelTriangles[key]);
    const wheelGeo = geometry.clone();
    wheelGeo.setIndex(new THREE.BufferAttribute(wheelIndex, 1));
    wheelGeo.applyMatrix4(toHolder);
    wheelGeo.clearGroups();

    // Bounds must come from the vertices this wheel actually uses: the clone
    // still owns the whole body's position buffer. The box centre also makes
    // a better spin pivot than the average wheel-disc centre.
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const triangle of wheelTriangles[key]) {
      for (let corner = 0; corner < 3; corner += 1) {
        const vertex = index.getX(triangle * 3 + corner);
        tmpVec.set(local[vertex * 3], local[vertex * 3 + 1], local[vertex * 3 + 2]);
        min.min(tmpVec);
        max.max(tmpVec);
      }
    }
    const center = min.clone().add(max).multiplyScalar(0.5);
    wheelGeo.translate(-center.x, -center.y, -center.z);
    const box = new THREE.Box3(min.clone().sub(center), max.clone().sub(center));
    wheelGeo.boundingBox = box;
    wheelGeo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    wheelCenters[key] = center;
    wheelBounds[key] = box;
    wheelGeometry[key] = wheelGeo;
  }

  const bodyIndex = triangleIndex(bodyTriangles);
  geometry.setIndex(new THREE.BufferAttribute(bodyIndex, 1));
  geometry.clearGroups();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const wheels = {};
  for (const key of WHEEL_SIDES) {
    const center = wheelCenters[key];
    const size = wheelBounds[key].getSize(new THREE.Vector3());
    const pivot = new THREE.Group();
    pivot.name = `TARMAC_WHEEL_${key}`;
    pivot.position.copy(center);
    pivot.rotation.order = "YXZ";
    holder.add(pivot);

    const wheelMesh = new THREE.Mesh(wheelGeometry[key], mesh.material);
    wheelMesh.name = `TARMAC_WHEEL_MESH_${key}`;
    wheelMesh.castShadow = true;
    wheelMesh.receiveShadow = true;
    pivot.add(wheelMesh);
    const spinAxis = axleFromSize(size);
    wheels[key] = {
      pivot,
      radius: Math.max(size.x, size.y, size.z) / 2,
      spinAxis,
      spinSign: spinSignFor(holder, spinAxis),
      parts: 1,
    };
  }
  holder.updateMatrixWorld(true);
  return wheels;
}

function rigWheels(holder, spec) {
  const exact = {};
  for (const side of WHEEL_SIDES) {
    const node = holder.getObjectByName(`WHEEL_${side}`);
    if (node) exact[side] = node;
  }
  if (Object.keys(exact).length === 4) {
    const rig = attachNamedHubs(holder, exact);
    if (rig) return rig;
  }

  const named = findNamedHubs(holder);
  if (named) {
    const rig = attachNamedHubs(holder, named);
    if (rig) return rig;
  }

  if (spec.splitWheels) {
    const mesh = findLargestMesh(holder);
    const rig = mesh ? splitBakedWheels(holder, mesh) : null;
    if (rig) return rig;
    console.warn(`[tarmac] ${spec.id} baked wheels were not separable`);
  }

  const tires = findTireWheels(holder);
  if (tires) {
    const rig = attachMeshWheels(holder, tires);
    if (rig) return rig;
  }

  console.warn(`[tarmac] ${spec.id} has no detectable wheel rig`);
  return {};
}

function buildPrepared(gltf, spec) {
  const scene = gltf.scene;
  const holder = new THREE.Group();
  holder.name = `${spec.id}_holder`;
  holder.add(scene);
  if (spec.rotationY) holder.rotation.y = spec.rotationY;
  if (spec.scale) holder.scale.setScalar(spec.scale);
  holder.updateMatrixWorld(true);

  // Normalise in the holder's parent space, where the car already faces +Z.
  // Measuring inside the holder would undo `rotationY` and read the model's
  // original axes instead of the game's.
  let bounds = new THREE.Box3().setFromObject(holder);
  if (!bounds.isEmpty()) {
    const length = bounds.max.z - bounds.min.z;
    if (!spec.scale && length > 0 && (length < 2.6 || length > 6.6)) {
      holder.scale.multiplyScalar(4.4 / length);
      holder.updateMatrixWorld(true);
      bounds = new THREE.Box3().setFromObject(holder);
    }
    if (Math.abs(bounds.min.y) > 0.005) {
      holder.position.y -= bounds.min.y;
      holder.updateMatrixWorld(true);
      bounds = new THREE.Box3().setFromObject(holder);
    }
    const centerX = (bounds.min.x + bounds.max.x) / 2;
    if (Math.abs(centerX) > 0.02) {
      holder.position.x -= centerX;
      holder.updateMatrixWorld(true);
    }
  }

  const paint = {
    primary: new Set(),
    secondary: new Set(),
    accent: new Set(),
  };
  const roles = {
    rim: new Set(),
    caliper: new Set(),
    glass: new Set(),
  };

  function tuneMaterial(material) {
    if (!material) return material;
    const role = materialRole(material.name);

    if (role === "rim") roles.rim.add(material);
    if (role === "caliper") roles.caliper.add(material);
    if (role === "glass") {
      if (!material.userData.tarmacGlass) {
        material.userData.tarmacGlass = {
          color: material.color ? material.color.clone() : new THREE.Color(0xffffff),
          opacity: material.opacity ?? 1,
        };
      }
      roles.glass.add(material);
    }

    const zone = paintZoneFor(material.name, spec);
    if (!zone) return material;

    paint[zone].add(material);
    material.color.setHex(spec.colors[zone]);
    material.metalness = zone === "accent" ? 0.45 : 0.38;
    material.roughness = 0.3;
    if ("clearcoat" in material) {
      material.clearcoat = 1;
      material.clearcoatRoughness = 0.13;
    }
    material.needsUpdate = true;
    return material;
  }

  holder.traverse((object) => {
    if (!object.isMesh) return;
    const source = Array.isArray(object.material) ? object.material : [object.material];
    const tuned = source.map(tuneMaterial);
    object.material = Array.isArray(object.material) ? tuned : tuned[0];
    object.receiveShadow = true;
    object.castShadow = !tuned.some((mat) => mat?.transparent);
    object.userData.tarmacCastShadow = object.castShadow;
  });

  const wheels = rigWheels(holder, spec);
  const wheelBaseY = new Map();
  for (const [key, wheel] of Object.entries(wheels)) {
    wheelBaseY.set(key, wheel.pivot.position.y);
  }
  const sceneBaseY = scene.position.y;
  const steerBase =
    holder.getObjectByName("STEER_BASE") ?? holder.getObjectByName("STEER") ?? null;

  const extras = findExtras(gltf);
  const cameras = extras?.cameras ?? {};
  const fallbackSet = spec.fallbackCameras;
  const cockpit = cameraFrom(cameras, "cockpit", fallbackSet);
  const bumper = cameraFrom(cameras, "bumper", fallbackSet);
  const nearChase = cameraFrom(cameras, "nearChase", fallbackSet);
  const farChase = cameraFrom(cameras, "farChase", fallbackSet);

  holder.updateMatrixWorld(true);
  const finalBox = new THREE.Box3().setFromObject(holder);
  const finalSize = finalBox.getSize(new THREE.Vector3());
  const info = {
    wheels: Object.keys(wheels).length,
    length: Number(finalSize.z.toFixed(2)),
    width: Number(finalSize.x.toFixed(2)),
    height: Number(finalSize.y.toFixed(2)),
    splitWheels: Boolean(spec.splitWheels),
    paintZones: {
      primary: paint.primary.size,
      secondary: paint.secondary.size,
      accent: paint.accent.size,
    },
    roles: {
      rim: roles.rim.size,
      caliper: roles.caliper.size,
      glass: roles.glass.size,
    },
  };

  return {
    scene: holder,
    wheels,
    steerBase,
    cockpit,
    bumper,
    chase: { near: nearChase, far: farChase },
    source: extras?.source ?? null,
    info,
    setColors(colors) {
      if (!colors || spec.fixedPaint) return;
      for (const zone of ["primary", "secondary", "accent"]) {
        if (colors[zone] === undefined) continue;
        for (const material of paint[zone]) material.color.setHex(colors[zone]);
      }
    },
    setRimColor(hex) {
      if (hex === null || hex === undefined) return;
      for (const material of roles.rim) {
        material.color.setHex(hex);
        material.needsUpdate = true;
      }
    },
    setCaliperColor(hex) {
      if (hex === null || hex === undefined) return;
      for (const material of roles.caliper) {
        material.color.setHex(hex);
        material.needsUpdate = true;
      }
    },
    setWindowTint(value) {
      const tint = clampNumber(value ?? 0, 0, 1);
      for (const material of roles.glass) {
        const base = material.userData.tarmacGlass;
        if (!base) continue;
        material.color.copy(base.color).lerp(DARK_GLASS, tint * 0.9);
        material.opacity = Math.max(0.16, base.opacity * (1 - tint * 0.58));
        material.transparent = tint > 0.01 || base.opacity < 1;
        material.depthWrite = tint < 0.55;
        material.needsUpdate = true;
      }
    },
    setFinish(finish) {
      const preset = FINISH_PRESETS[finish] ?? FINISH_PRESETS.gloss;
      for (const zone of ["primary", "secondary", "accent"]) {
        for (const material of paint[zone]) {
          material.roughness = preset.roughness;
          material.metalness = preset.metalness;
          if ("clearcoat" in material) {
            material.clearcoat = preset.clearcoat;
            material.clearcoatRoughness = preset.clearcoatRoughness;
          }
          material.needsUpdate = true;
        }
      }
    },
    setWheelScale(scale) {
      const value = clampNumber(scale ?? 1, 0.82, 1.2);
      for (const [key, wheel] of Object.entries(wheels)) {
        wheel.pivot.scale.setScalar(value);
        const baseY = wheelBaseY.get(key) ?? wheel.pivot.position.y;
        // Raise the hub as the tyre grows so the contact patch stays on the road.
        wheel.pivot.position.y = baseY + wheel.radius * (value - 1);
      }
    },
    setStance(offset) {
      scene.position.y = sceneBaseY + clampNumber(offset ?? 0, -0.12, 0.08);
    },
    setSteer(angle) {
      for (const side of ["LF", "RF"]) {
        const wheel = wheels[side];
        if (wheel) wheel.pivot.rotation.y = angle;
      }
      if (steerBase) steerBase.rotation.z = angle * 2.6;
    },
    spin(value) {
      for (const wheel of Object.values(wheels)) {
        wheel.pivot.rotation[wheel.spinAxis ?? "x"] = value * (wheel.spinSign ?? 1);
      }
    },
    setDriverHidden() {
      // The source bodies ship without a driver figure. Kept for the procedural
      // fallback and for future helmet meshes.
    },
  };
}

// Dispose every GPU resource owned by a decoded car scene once. Shared
// materials or textures across meshes collapse into Sets, and one failing
// dispose call cannot strand the rest.
function disposePreparedResources(prepared) {
  if (!prepared) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  function addTexture(value) {
    if (!value) return;
    if (Array.isArray(value)) {
      for (const item of value) addTexture(item);
      return;
    }
    if (value.isTexture) textures.add(value);
  }

  function addMaterial(material) {
    if (!material) return;
    if (Array.isArray(material)) {
      for (const item of material) addMaterial(item);
      return;
    }
    if (materials.has(material)) return;
    materials.add(material);
    for (const value of Object.values(material)) addTexture(value);
    for (const uniform of Object.values(material.uniforms ?? {})) {
      addTexture(uniform?.value);
    }
    for (const value of Object.values(material.userData ?? {})) {
      addTexture(value);
    }
  }

  const root = prepared.scene ?? prepared;
  root?.traverse?.((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) addMaterial(object.material);
  });

  const settle = (resources) => {
    for (const resource of resources) {
      try {
        resource.dispose?.();
      } catch {
        // Keep disposing the remaining resources.
      }
    }
  };
  settle(geometries);
  settle(materials);
  settle(textures);
}

function loadPrepared(spec) {
  const cached = preparedCache.get(spec.id);
  if (cached) return Promise.resolve(cached);

  const pending = preparedLoads.get(spec.id);
  if (pending) return pending;

  let tracked;
  const request = new Promise((resolve, reject) => {
    loader.load(
      assetUrl(spec.file),
      (gltf) => {
        try {
          const prepared = buildPrepared(gltf, spec);
          preparedCache.put(spec.id, prepared);
          resolve(prepared);
        } catch (error) {
          preparedCache.delete(spec.id);
          reject(error);
        }
      },
      undefined,
      (error) => {
        // Release a pinned load reservation so a retry can start fresh.
        preparedCache.delete(spec.id);
        reject(error);
      }
    );
  });
  tracked = request.finally(() => {
    if (preparedLoads.get(spec.id) === tracked) preparedLoads.delete(spec.id);
  });
  preparedLoads.set(spec.id, tracked);
  return tracked;
}

// Optional explicit warm-up for the shared GLB cache. Nothing calls this
// eagerly: rivals decode on demand when their field mounts.
export function preloadCarModel(carId) {
  const spec = CARS[carId];
  if (!spec) return Promise.resolve(null);
  return loadPrepared(spec).catch(() => null);
}

function disposeFallback(group) {
  group.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.geometry?.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const material of materials) material?.dispose?.();
  });
}

// Helmet worn by the driver figure that sits in the GLB cockpit. The exported
// bodies ship without a driver, so every mounted model gets its own small
// assembly (own materials and geometries) in the wrapper group. The decoded
// GLB scene itself is cached and shared across the garage and rivals and is
// never mutated here.
function createHelmetAssembly() {
  const root = new THREE.Group();
  root.name = "TARMAC_DRIVER_HELMET";
  root.visible = false;

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: DEFAULT_HELMET.paint,
    metalness: 0.32,
    roughness: 0.26,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
  });
  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: DEFAULT_HELMET.secondary,
    metalness: 0.25,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.16,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: DEFAULT_HELMET.accent,
    metalness: 0.4,
    roughness: 0.36,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: HELMET_VISORS.smoke.color,
    metalness: 0.68,
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });
  const materials = [paintMat, secondaryMat, accentMat, visorMat];
  const geometries = [];

  function track(geometry) {
    geometries.push(geometry);
    return geometry;
  }

  function add(geometry, material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }

  // Neck collar in the accent colour.
  add(track(new THREE.CylinderGeometry(0.09, 0.112, 0.075, 18)), accentMat, 0, -0.13, 0);

  // Dome shell.
  const dome = add(track(new THREE.SphereGeometry(0.15, 28, 22)), paintMat);
  dome.scale.set(0.92, 1, 1.02);

  // Front visor patch (slightly proud of the dome so it never z-fights).
  const visor = add(
    track(
      new THREE.SphereGeometry(
        0.1535,
        22,
        10,
        Math.PI / 2 - 0.82,
        1.64,
        1.06,
        0.54
      )
    ),
    visorMat
  );
  visor.scale.set(0.92, 1, 1.02);

  // Stripes: three meridian bands running over the crown.
  const stripes = new THREE.Group();
  for (const offset of [-0.27, 0, 0.27]) {
    const bandMesh = new THREE.Mesh(
      track(
        new THREE.SphereGeometry(
          0.1525,
          6,
          24,
          Math.PI / 2 + offset - 0.05,
          0.1,
          0.16,
          Math.PI - 0.32
        )
      ),
      secondaryMat
    );
    bandMesh.scale.set(0.92, 1, 1.02);
    stripes.add(bandMesh);
  }
  root.add(stripes);

  // Split: one half of the shell in the secondary colour.
  const split = new THREE.Group();
  const half = new THREE.Mesh(
    track(
      new THREE.SphereGeometry(
        0.1515,
        20,
        18,
        Math.PI / 2,
        Math.PI,
        0.06,
        Math.PI - 0.12
      )
    ),
    secondaryMat
  );
  half.scale.set(0.92, 1, 1.02);
  split.add(half);
  root.add(split);

  // Chevron: stacked V bars on the forehead above the visor.
  const chevron = new THREE.Group();
  function chevronV(material, y, spread, width, thickness) {
    const theta = Math.acos(clampNumber(y / 0.15, -1, 1));
    const z = 1.02 * 0.15 * Math.sin(theta);
    const tilt = -Math.atan2(y, z);
    for (const side of [-1, 1]) {
      const bar = new THREE.Mesh(
        track(new THREE.BoxGeometry(width, thickness, 0.018)),
        material
      );
      bar.position.set(side * spread, y, z + 0.008);
      bar.rotation.z = side * 0.62;
      bar.rotation.x = tilt;
      bar.castShadow = true;
      chevron.add(bar);
    }
  }
  chevronV(secondaryMat, 0.112, 0.026, 0.075, 0.03);
  chevronV(accentMat, 0.088, 0.018, 0.052, 0.02);
  root.add(chevron);

  // Band: wide ring around the upper shell with an accent pinstripe.
  const band = new THREE.Group();
  const wideBand = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.152, 24, 6, 0, Math.PI * 2, 0.74, 0.24)),
    secondaryMat
  );
  wideBand.scale.set(0.92, 1, 1.02);
  band.add(wideBand);
  const pinBand = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.1535, 24, 3, 0, Math.PI * 2, 0.64, 0.06)),
    accentMat
  );
  pinBand.scale.set(0.92, 1, 1.02);
  band.add(pinBand);
  root.add(band);

  const groups = { stripes, split, chevron, band };

  function setHelmet(helmet) {
    const spec = normaliseHelmet(helmet);
    paintMat.color.setHex(spec.paint);
    secondaryMat.color.setHex(spec.secondary);
    accentMat.color.setHex(spec.accent);
    const visorSpec = HELMET_VISORS[spec.visor] ?? HELMET_VISORS.smoke;
    visorMat.color.setHex(visorSpec.color);
    for (const [pattern, patternGroup] of Object.entries(groups)) {
      patternGroup.visible = spec.pattern === pattern;
    }
    return spec;
  }

  function dispose() {
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }

  return { group: root, setHelmet, dispose };
}

/**
 * Returns the real GLB car when it has decoded, with the procedural car visible
 * until then so the menu is never empty. Switching models re-uses the decoded
 * scene from cache.
 */
export function createCarModel(carId = DEFAULT_CAR, { castShadows = true } = {}) {
  const spec = CARS[carId] ?? CARS[DEFAULT_CAR];
  const fixedPaint = Boolean(spec.factoryLivery || spec.fixedPaint);
  const appearance = {
    colors: { ...spec.colors },
    rims: null,
    calipers: null,
    tint: 0,
    finish: "gloss",
    wheelScale: 1,
    stance: 0,
  };
  const group = new THREE.Group();
  group.rotation.order = "YXZ";

  const fallback = createCarMesh();
  group.add(fallback.group);

  const helmet = createHelmetAssembly();
  helmet.setHelmet(DEFAULT_HELMET);
  group.add(helmet.group);
  let driverHelmet = normaliseHelmet(DEFAULT_HELMET);
  let driverHidden = false;

  // Always normalise the fallback camera specs to the { x, y, z, pitch, fov }
  // shape the prepared GLB cameras use. Before the GLB decodes (or if it fails)
  // the frame loop reads these every tick; raw { pos, pitchDeg } objects used
  // to yield undefined coordinates and a permanently NaN camera.
  const cockpit = cameraFrom(null, "cockpit", spec.fallbackCameras);
  const bumper = cameraFrom(null, "bumper", spec.fallbackCameras);
  const chase = {
    near: cameraFrom(null, "nearChase", spec.fallbackCameras),
    far: cameraFrom(null, "farChase", spec.fallbackCameras),
  };

  let active = null;
  let status = "loading";
  let disposed = false;
  let pinReleased = false;
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });

  function releasePreparedPin() {
    if (pinReleased) return;
    pinReleased = true;
    preparedCache.unpin(spec.id);
  }

  function applyAppearance(target) {
    target.setColors(appearance.colors);
    target.setRimColor(appearance.rims);
    target.setCaliperColor(appearance.calipers);
    target.setWindowTint(appearance.tint);
    target.setFinish(appearance.finish);
    target.setWheelScale(appearance.wheelScale);
    target.setStance(appearance.stance);
  }

  // Pin before starting the async load so the reserved entry cannot be
  // evicted between this mount and the prepared scene arriving.
  preparedCache.pin(spec.id);
  loadPrepared(spec)
    .then((prepared) => {
      if (disposed) return;
      fallback.group.visible = false;
      if (prepared.scene.parent) prepared.scene.parent.remove(prepared.scene);
      group.add(prepared.scene);
      // Rivals reuse the same cached scene as the garage, so shadow casting
      // is applied per mount rather than baked once.
      prepared.scene.traverse((object) => {
        if (!object.isMesh) return;
        object.castShadow =
          castShadows && object.userData.tarmacCastShadow !== false;
      });
      active = prepared;
      applyAppearance(prepared);

      Object.assign(cockpit, {
        x: prepared.cockpit.x,
        y: prepared.cockpit.y,
        z: prepared.cockpit.z,
        pitch: prepared.cockpit.pitch,
        fov: prepared.cockpit.fov,
      });
      Object.assign(bumper, {
        x: prepared.bumper.x,
        y: prepared.bumper.y,
        z: prepared.bumper.z,
        pitch: prepared.bumper.pitch,
        fov: prepared.bumper.fov,
      });
      Object.assign(chase.near, prepared.chase.near);
      Object.assign(chase.far, prepared.chase.far);

      helmet.setHelmet(driverHelmet);
      helmet.group.position.set(cockpit.x, cockpit.y - 0.12, cockpit.z - 0.12);
      helmet.group.visible = !driverHidden;

      status = "ready";
      resolveReady("ready");
    })
    .catch((error) => {
      releasePreparedPin();
      if (disposed) return;
      status = "fallback";
      console.warn(`[tarmac] ${spec.id} body unavailable, using procedural car`, error);
      resolveReady("fallback");
    });

  return {
    id: spec.id,
    spec,
    group,
    cockpit,
    bumper,
    chase,
    ready,
    get status() {
      return status;
    },
    get info() {
      return active?.info ?? null;
    },
    get appearance() {
      return appearance;
    },
    setColors(colors) {
      if (!colors) return;
      appearance.colors = { ...colors };
      if (active) active.setColors(appearance.colors);
    },
    setRimColor(hex) {
      appearance.rims = hex;
      if (active) active.setRimColor(hex);
    },
    setCaliperColor(hex) {
      appearance.calipers = hex;
      if (active) active.setCaliperColor(hex);
    },
    setWindowTint(value) {
      appearance.tint = value;
      if (active) active.setWindowTint(value);
    },
    setFinish(finish) {
      appearance.finish = finish;
      if (active) active.setFinish(finish);
    },
    setWheelScale(scale) {
      appearance.wheelScale = scale;
      if (active) active.setWheelScale(scale);
    },
    setStance(offset) {
      appearance.stance = offset;
      if (active) active.setStance(offset);
    },
    setSteer(angle) {
      if (active) active.setSteer(angle);
      else fallback.setSteer(angle);
    },
    spin(value) {
      if (active) active.spin(value);
      else fallback.spin(value);
    },
    get driverHelmet() {
      return { ...driverHelmet };
    },
    setDriverHelmet(next) {
      driverHelmet = helmet.setHelmet(next);
      fallback.setDriverHelmet(driverHelmet);
      return { ...driverHelmet };
    },
    setDriverHidden(hidden) {
      driverHidden = Boolean(hidden);
      if (active) {
        active.setDriverHidden(driverHidden);
        helmet.group.visible = !driverHidden;
      } else {
        fallback.setDriverHidden(driverHidden);
        helmet.group.visible = false;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      status = "disposed";
      if (active?.scene.parent === group) group.remove(active.scene);
      // Unpin only after the scene is detached so a deferred eviction cannot
      // dispose geometry that is still mounted.
      releasePreparedPin();
      group.remove(fallback.group);
      disposeFallback(fallback.group);
      group.remove(helmet.group);
      helmet.dispose();
      group.clear();
    },
  };
}
