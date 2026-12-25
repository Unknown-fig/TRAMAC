// Pure per-car physics profiles. Kept free of rendering engine, asset-model and
// DOM imports so Node tests, the physics step and the garage UI can share data.

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

export const CAR_PROFILE_IDS = Object.freeze([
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
]);

const DRIVETRAIN_TRACTION = Object.freeze({
  RWD: 1,
  AWD: 1.18,
  FWD: 0.92,
});

const NUMERIC_FIELDS = Object.freeze([
  "mass",
  "power",
  "grip",
  "drag",
  "downforce",
  "brakes",
  "steering",
  "aero",
]);

function makeProfile(id, name, className, values) {
  return Object.freeze({
    id,
    name,
    className,
    mass: values.mass,
    power: values.power,
    drivetrain: values.drivetrain,
    grip: values.grip,
    drag: values.drag,
    downforce: values.downforce,
    brakes: values.brakes,
    steering: values.steering,
    aero: values.aero,
  });
}

export const CAR_PROFILES = Object.freeze({
  f26: makeProfile("f26", "LC26", "Formula Open-Wheel", {
    mass: 798,
    power: 1.12,
    drivetrain: "RWD",
    grip: 1.18,
    drag: 0.86,
    downforce: 1.0,
    brakes: 1.15,
    steering: 1.12,
    aero: 1.0,
  }),
  f25: makeProfile("f25", "LC25", "Formula Open-Wheel", {
    mass: 745,
    power: 1.1,
    drivetrain: "RWD",
    grip: 1.15,
    drag: 0.9,
    downforce: 0.96,
    brakes: 1.12,
    steering: 1.08,
    aero: 0.98,
  }),
  lmdh: makeProfile("lmdh", "LC-LMDH", "Endurance Prototype", {
    mass: 1030,
    power: 1.15,
    drivetrain: "AWD",
    grip: 1.1,
    drag: 0.76,
    downforce: 1.25,
    brakes: 1.1,
    steering: 1.02,
    aero: 1.12,
  }),
  bmw: makeProfile("bmw", "M4 GT3", "GT3", {
    mass: 1320,
    power: 1.03,
    drivetrain: "RWD",
    grip: 1.05,
    drag: 0.93,
    downforce: 1.1,
    brakes: 1.05,
    steering: 1.07,
    aero: 1.04,
  }),
  amg: makeProfile("amg", "AMG GT3", "GT3", {
    mass: 1345,
    power: 0.99,
    drivetrain: "RWD",
    grip: 1.06,
    drag: 0.96,
    downforce: 1.08,
    brakes: 1.04,
    steering: 0.98,
    aero: 1.02,
  }),
  porsche: makeProfile("porsche", "911 GT3 RS", "Track Car", {
    mass: 1450,
    power: 1.0,
    drivetrain: "RWD",
    grip: 1.1,
    drag: 0.97,
    downforce: 1.16,
    brakes: 1.08,
    steering: 1.05,
    aero: 1.08,
  }),
  ferrari: makeProfile("ferrari", "296 GT3", "GT3", {
    mass: 1290,
    power: 1.06,
    drivetrain: "RWD",
    grip: 1.04,
    drag: 1.06,
    downforce: 1.12,
    brakes: 1.06,
    steering: 1.0,
    aero: 1.06,
  }),
  supercar: makeProfile("supercar", "VXR-12", "Mid-Engine Supercar", {
    mass: 1420,
    power: 1.16,
    drivetrain: "RWD",
    grip: 1.06,
    drag: 0.92,
    downforce: 1.15,
    brakes: 1.03,
    steering: 0.96,
    aero: 1.05,
  }),
  electricgt: makeProfile("electricgt", "E-GT", "Electric Grand Tourer", {
    mass: 1850,
    power: 1.1,
    drivetrain: "AWD",
    grip: 0.98,
    drag: 1.11,
    downforce: 0.88,
    brakes: 1.0,
    steering: 0.92,
    aero: 0.94,
  }),
  muscle: makeProfile("muscle", "V8 '69", "Muscle Car", {
    mass: 1620,
    power: 1.05,
    drivetrain: "RWD",
    grip: 0.84,
    drag: 1.18,
    downforce: 0.72,
    brakes: 0.9,
    steering: 0.82,
    aero: 0.88,
  }),
  omni: makeProfile("omni", "OMNI", "Kei Van", {
    mass: 940,
    power: 0.62,
    drivetrain: "FWD",
    grip: 0.62,
    drag: 1.24,
    downforce: 0.45,
    brakes: 0.7,
    steering: 0.8,
    aero: 0.72,
  }),
  coupe: makeProfile("coupe", "TARMAC GT", "Sports Car", {
    mass: 1240,
    power: 0.92,
    drivetrain: "RWD",
    grip: 0.92,
    drag: 1.12,
    downforce: 0.9,
    brakes: 0.92,
    steering: 0.94,
    aero: 0.92,
  }),
});

export const PROCEDURAL_PROFILE = Object.freeze({
  id: "procedural",
  name: "PROCEDURAL",
  className: "Procedural",
  procedural: true,
  mass: 1180,
  power: 0.98,
  drivetrain: "RWD",
  grip: 0.95,
  drag: 1.02,
  downforce: 0.9,
  brakes: 0.96,
  steering: 0.95,
  aero: 0.9,
});

const KNOWN_PROFILE_VALUES = new Set([
  ...Object.values(CAR_PROFILES),
  PROCEDURAL_PROFILE,
]);

function pickNumber(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function pickText(value, fallback) {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function buildProfile(source, base) {
  const profile = {
    id: pickText(source.id, base.id),
    name: pickText(source.name, base.name),
    className: pickText(source.className, base.className),
  };
  if (source.procedural === true || (base.procedural === true && source.procedural !== false)) {
    profile.procedural = true;
  }
  for (const field of NUMERIC_FIELDS) {
    profile[field] = pickNumber(source[field], base[field]);
  }
  profile.drivetrain =
    typeof source.drivetrain === "string" &&
    Object.prototype.hasOwnProperty.call(DRIVETRAIN_TRACTION, source.drivetrain)
      ? source.drivetrain
      : base.drivetrain;
  return profile;
}

export function profileFor(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(CAR_PROFILES, id)
    ? CAR_PROFILES[id]
    : PROCEDURAL_PROFILE;
}

export function sanitizeProfile(input, fallback = CAR_PROFILES.f26) {
  let base = CAR_PROFILES.f26;
  if (KNOWN_PROFILE_VALUES.has(fallback)) base = fallback;
  else if (typeof fallback === "string" && Object.prototype.hasOwnProperty.call(CAR_PROFILES, fallback)) {
    base = CAR_PROFILES[fallback];
  }
  const source =
    input && typeof input === "object" && !Array.isArray(input) ? input : {};
  return buildProfile(source, base);
}

export function resolveProfile(input) {
  if (input === null || input === undefined || input === false) return CAR_PROFILES.f26;
  if (typeof input === "string") {
    return Object.prototype.hasOwnProperty.call(CAR_PROFILES, input)
      ? CAR_PROFILES[input]
      : CAR_PROFILES.f26;
  }
  if (typeof input !== "object" || Array.isArray(input)) return CAR_PROFILES.f26;
  if (KNOWN_PROFILE_VALUES.has(input)) return input;
  return sanitizeProfile(input, CAR_PROFILES.f26);
}

export function aeroGripFactor(profile, speed = 0) {
  const resolved = resolveProfile(profile);
  const absSpeed = Math.abs(
    typeof speed === "number" && Number.isFinite(speed) ? speed : 0
  );
  const ramp = clamp((absSpeed - 12) / (60 - 12), 0, 1);
  return (
    1 +
    (resolved.downforce - 1) * 0.18 * ramp +
    (resolved.aero - 1) * 0.12 * ramp
  );
}

export function profileFactors(profile, speed = 0) {
  const resolved = resolveProfile(profile);
  const massAccel = Math.pow(798 / resolved.mass, 0.3);
  const powerFactor = Math.pow(resolved.power / 1.12, 0.35);
  const gripFactor = Math.pow(resolved.grip / 1.18, 0.35);
  const steeringFactor = Math.pow(resolved.steering / 1.12, 0.5);
  const dragFactor = resolved.drag / 0.86;
  const brakeFactor = massAccel * Math.pow(resolved.brakes / 1.15, 0.35);
  const drivetrainTraction = DRIVETRAIN_TRACTION[resolved.drivetrain] ?? 1;
  const accel = massAccel * powerFactor;
  const aeroGrip = aeroGripFactor(resolved, speed);
  return {
    massAccel,
    powerFactor,
    gripFactor,
    steeringFactor,
    dragFactor,
    brakeFactor,
    drivetrainTraction,
    accel,
    aeroGripFactor: aeroGrip,
  };
}
