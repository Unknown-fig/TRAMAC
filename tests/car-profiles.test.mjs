import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CAR_PROFILES,
  CAR_PROFILE_IDS,
  PROCEDURAL_PROFILE,
  aeroGripFactor,
  profileFactors,
  profileFor,
  resolveProfile,
  sanitizeProfile,
} from "../src/car-profiles.js";
import { createCarState, stepCar, SURFACES } from "../src/car-physics.js";

const DT = 1 / 120;
const ZERO_ASSISTS = { tc: 0, abs: 0, steering: 0, pedals: 0 };
const BASE_TUNING = { power: 1, grip: 1, brakes: 1, steering: 1 };
const CLASS_STATS = {
  "Formula Open-Wheel": { power: 1.12, grip: 1.18, brakes: 1.15, steering: 1.12 },
  "Endurance Prototype": { power: 1.15, grip: 1.1, brakes: 1.1, steering: 1.04 },
  GT3: { power: 1.0, grip: 1.05, brakes: 1.05, steering: 1.0 },
  "Track Car": { power: 1.0, grip: 1.1, brakes: 1.08, steering: 1.05 },
  "Sports Car": { power: 0.94, grip: 0.92, brakes: 0.92, steering: 0.95 },
  "Mid-Engine Supercar": { power: 1.14, grip: 1.06, brakes: 1.03, steering: 0.96 },
  "Electric Grand Tourer": { power: 1.08, grip: 0.98, brakes: 1.0, steering: 0.94 },
  "Muscle Car": { power: 1.05, grip: 0.84, brakes: 0.9, steering: 0.82 },
  "Kei Van": { power: 0.62, grip: 0.62, brakes: 0.7, steering: 0.82 },
};

const EXPECTED_PROFILES = {
  f26: {
    id: "f26",
    name: "LC26",
    className: "Formula Open-Wheel",
    mass: 798,
    power: 1.12,
    drivetrain: "RWD",
    grip: 1.18,
    drag: 0.86,
    downforce: 1.0,
    brakes: 1.15,
    steering: 1.12,
    aero: 1.0,
  },
  f25: {
    id: "f25",
    name: "LC25",
    className: "Formula Open-Wheel",
    mass: 745,
    power: 1.1,
    drivetrain: "RWD",
    grip: 1.15,
    drag: 0.9,
    downforce: 0.96,
    brakes: 1.12,
    steering: 1.08,
    aero: 0.98,
  },
  lmdh: {
    id: "lmdh",
    name: "LC-LMDH",
    className: "Endurance Prototype",
    mass: 1030,
    power: 1.15,
    drivetrain: "AWD",
    grip: 1.1,
    drag: 0.76,
    downforce: 1.25,
    brakes: 1.1,
    steering: 1.02,
    aero: 1.12,
  },
  bmw: {
    id: "bmw",
    name: "M4 GT3",
    className: "GT3",
    mass: 1320,
    power: 1.03,
    drivetrain: "RWD",
    grip: 1.05,
    drag: 0.93,
    downforce: 1.1,
    brakes: 1.05,
    steering: 1.07,
    aero: 1.04,
  },
  amg: {
    id: "amg",
    name: "AMG GT3",
    className: "GT3",
    mass: 1345,
    power: 0.99,
    drivetrain: "RWD",
    grip: 1.06,
    drag: 0.96,
    downforce: 1.08,
    brakes: 1.04,
    steering: 0.98,
    aero: 1.02,
  },
  porsche: {
    id: "porsche",
    name: "911 GT3 RS",
    className: "Track Car",
    mass: 1450,
    power: 1.0,
    drivetrain: "RWD",
    grip: 1.1,
    drag: 0.97,
    downforce: 1.16,
    brakes: 1.08,
    steering: 1.05,
    aero: 1.08,
  },
  ferrari: {
    id: "ferrari",
    name: "296 GT3",
    className: "GT3",
    mass: 1290,
    power: 1.06,
    drivetrain: "RWD",
    grip: 1.04,
    drag: 1.06,
    downforce: 1.12,
    brakes: 1.06,
    steering: 1.0,
    aero: 1.06,
  },
  supercar: {
    id: "supercar",
    name: "VXR-12",
    className: "Mid-Engine Supercar",
    mass: 1420,
    power: 1.16,
    drivetrain: "RWD",
    grip: 1.06,
    drag: 0.92,
    downforce: 1.15,
    brakes: 1.03,
    steering: 0.96,
    aero: 1.05,
  },
  electricgt: {
    id: "electricgt",
    name: "E-GT",
    className: "Electric Grand Tourer",
    mass: 1850,
    power: 1.1,
    drivetrain: "AWD",
    grip: 0.98,
    drag: 1.11,
    downforce: 0.88,
    brakes: 1.0,
    steering: 0.92,
    aero: 0.94,
  },
  muscle: {
    id: "muscle",
    name: "V8 '69",
    className: "Muscle Car",
    mass: 1620,
    power: 1.05,
    drivetrain: "RWD",
    grip: 0.84,
    drag: 1.18,
    downforce: 0.72,
    brakes: 0.9,
    steering: 0.82,
    aero: 0.88,
  },
  omni: {
    id: "omni",
    name: "OMNI",
    className: "Kei Van",
    mass: 940,
    power: 0.62,
    drivetrain: "FWD",
    grip: 0.62,
    drag: 1.24,
    downforce: 0.45,
    brakes: 0.7,
    steering: 0.8,
    aero: 0.72,
  },
  coupe: {
    id: "coupe",
    name: "TARMAC GT",
    className: "Sports Car",
    mass: 1240,
    power: 0.92,
    drivetrain: "RWD",
    grip: 0.92,
    drag: 1.12,
    downforce: 0.9,
    brakes: 0.92,
    steering: 0.94,
    aero: 0.92,
  },
};

const close = (actual, expected, epsilon = 1e-12) =>
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} != ${expected}`);

function simulateMetrics(carId, tuning, useOptions = true) {
  const profile = profileFor(carId);
  const options = useOptions ? { profile, assists: ZERO_ASSISTS } : null;
  const step = (state, input) =>
    stepCar(state, input, DT, SURFACES.road, tuning, options);
  const run = (state, input, seconds) => {
    const steps = Math.round(seconds / DT);
    for (let i = 0; i < steps; i += 1) step(state, input);
    return state;
  };

  let state = createCarState();
  run(state, { throttle: 1 }, 5);
  const kmh5 = state.speed * 3.6;

  state = createCarState();
  run(state, { throttle: 1 }, 40);
  const top = state.speed * 3.6;

  state = createCarState();
  run(state, { throttle: 1 }, 8);
  const before = state.speed;
  run(state, { brake: 1 }, 4);
  const brakeRatio = state.speed / before;

  state = createCarState();
  let guard = 0;
  while (state.speed * 3.6 < 100 && guard < 1200) {
    step(state, { throttle: 1 });
    guard += 1;
  }
  const speedAtEntry = state.speed;
  const heading0 = state.heading;
  run(state, { throttle: 1, steer: 1 }, 0.7);
  const yawRate = (state.heading - heading0) / 0.7;
  const radius = Math.abs(speedAtEntry / yawRate);
  return { id: carId, kmh5, top, brakeRatio, radius };
}

function minPairDelta(values, pick) {
  let min = Infinity;
  let pair = "";
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      const delta = Math.abs(pick(values[i]) - pick(values[j]));
      if (delta < min) {
        min = delta;
        pair = `${values[i].id}/${values[j].id}`;
      }
    }
  }
  return { min, pair };
}

test("profile module is pure and has no DOM, Three.js or model imports", () => {
  const source = readFileSync(new URL("../src/car-profiles.js", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(source), false);
  assert.equal(/require\(/.test(source), false);
  assert.equal(/car-model|three|document\.|window\.|localStorage|process\./.test(source), false);
});

test("all 12 cars have frozen, complete, distinct profiles in CAR_ORDER", () => {
  assert.deepEqual(CAR_PROFILE_IDS, [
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
  assert.equal(Object.isFrozen(CAR_PROFILE_IDS), true);
  assert.equal(Object.isFrozen(CAR_PROFILES), true);
  assert.deepEqual(Object.keys(CAR_PROFILES), [...CAR_PROFILE_IDS]);
  assert.equal(new Set(CAR_PROFILE_IDS).size, 12);

  const signatures = new Set();
  for (const id of CAR_PROFILE_IDS) {
    const profile = CAR_PROFILES[id];
    assert.equal(Object.isFrozen(profile), true, `${id} frozen`);
    assert.deepEqual(profile, EXPECTED_PROFILES[id], id);
    assert.equal(profile.id, id);
    assert.ok(typeof profile.name === "string" && profile.name.length > 0);
    assert.ok(typeof profile.className === "string" && profile.className.length > 0);
    assert.ok(CLASS_STATS[profile.className], `${id} class ${profile.className}`);
    assert.ok(["RWD", "AWD", "FWD"].includes(profile.drivetrain));
    for (const field of [
      "mass",
      "power",
      "grip",
      "drag",
      "downforce",
      "brakes",
      "steering",
      "aero",
    ]) {
      assert.ok(
        typeof profile[field] === "number" &&
          Number.isFinite(profile[field]) &&
          profile[field] > 0,
        `${id}.${field}`
      );
    }
    assert.equal(profile.procedural, undefined);
    signatures.add(JSON.stringify(profile));
  }
  assert.equal(signatures.size, 12);

  const factorSignatures = new Set(
    [
      ...CAR_PROFILE_IDS.map((id) => profileFactors(id, 60)),
      profileFactors(PROCEDURAL_PROFILE, 60),
    ].map((factors) => JSON.stringify(factors))
  );
  assert.equal(factorSignatures.size, 13);
  for (const id of CAR_PROFILE_IDS) {
    for (const key of Object.keys(profileFactors(id, 60))) {
      assert.ok(Number.isFinite(profileFactors(id, 60)[key]), `${id}.${key}`);
      assert.ok(profileFactors(id, 60)[key] > 0, `${id}.${key}`);
    }
  }
});

test("profileFor resolves known cars and falls back to a frozen procedural profile", () => {
  for (const id of CAR_PROFILE_IDS) {
    assert.equal(profileFor(id), CAR_PROFILES[id]);
  }
  assert.equal(Object.isFrozen(PROCEDURAL_PROFILE), true);
  assert.deepEqual(PROCEDURAL_PROFILE, {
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
  for (const value of [
    undefined,
    null,
    false,
    true,
    0,
    42,
    "",
    "unknown",
    "f26 ",
    "__proto__",
    "constructor",
    "toString",
    [],
    ["f26"],
    {},
  ]) {
    assert.equal(profileFor(value), PROCEDURAL_PROFILE, `fallback for ${String(value)}`);
  }
});

test("resolveProfile validates ids, partial objects and per-field fallbacks to f26", () => {
  for (const value of [null, undefined, false, true, 0, 42, "unknown", "__proto__", "constructor", "toString", [], ["f26"]]) {
    assert.equal(resolveProfile(value), CAR_PROFILES.f26, `f26 for ${String(value)}`);
  }
  for (const id of CAR_PROFILE_IDS) {
    assert.equal(resolveProfile(id), CAR_PROFILES[id]);
    assert.equal(resolveProfile(CAR_PROFILES[id]), CAR_PROFILES[id]);
  }

  const partial = resolveProfile({ mass: 1200, power: 1.2, drivetrain: "AWD" });
  assert.deepEqual(partial, { ...CAR_PROFILES.f26, mass: 1200, power: 1.2, drivetrain: "AWD" });
  assert.notEqual(partial, CAR_PROFILES.f26);

  const custom = {
    id: "custom",
    name: "Custom",
    className: "Custom Class",
    procedural: true,
    mass: 1200,
    power: -1,
    drivetrain: "FWD",
    grip: "1.2",
    drag: NaN,
    downforce: Infinity,
    brakes: null,
    steering: 0,
    aero: -0.5,
  };
  const snapshot = { ...custom };
  const sanitized = resolveProfile(custom);
  assert.deepEqual(custom, snapshot, "input must not be mutated");
  assert.deepEqual(sanitized, {
    id: "custom",
    name: "Custom",
    className: "Custom Class",
    procedural: true,
    mass: 1200,
    power: CAR_PROFILES.f26.power,
    drivetrain: "FWD",
    grip: CAR_PROFILES.f26.grip,
    drag: CAR_PROFILES.f26.drag,
    downforce: CAR_PROFILES.f26.downforce,
    brakes: CAR_PROFILES.f26.brakes,
    steering: CAR_PROFILES.f26.steering,
    aero: CAR_PROFILES.f26.aero,
  });

  const badMeta = resolveProfile({
    id: "",
    name: 4,
    className: null,
    drivetrain: "awd",
    mass: 1e6,
    procedural: "yes",
  });
  assert.equal(badMeta.id, "f26");
  assert.equal(badMeta.name, "LC26");
  assert.equal(badMeta.className, "Formula Open-Wheel");
  assert.equal(badMeta.drivetrain, "RWD");
  assert.equal(badMeta.mass, 1e6);
  assert.equal(badMeta.procedural, undefined);

  for (const drivetrain of ["RWD", "AWD", "FWD"]) {
    assert.equal(resolveProfile({ drivetrain }).drivetrain, drivetrain);
  }
  for (const drivetrain of ["4WD", "AWD ", "rwd", "", null, 1]) {
    assert.equal(resolveProfile({ drivetrain }).drivetrain, "RWD");
  }
});

test("sanitizeProfile applies an explicit valid fallback base", () => {
  const fromBmw = sanitizeProfile({ mass: 1300, grip: 1.2 }, CAR_PROFILES.bmw);
  assert.deepEqual(fromBmw, { ...CAR_PROFILES.bmw, mass: 1300, grip: 1.2 });
  const fromPorsche = sanitizeProfile({ mass: -5 }, "porsche");
  assert.equal(fromPorsche.name, "911 GT3 RS");
  assert.equal(fromPorsche.mass, CAR_PROFILES.porsche.mass);
  const fromUnknown = sanitizeProfile({ mass: 1100 }, "not-a-profile");
  assert.deepEqual(fromUnknown, { ...CAR_PROFILES.f26, mass: 1100 });
  assert.deepEqual(sanitizeProfile(null, CAR_PROFILES.porsche), { ...CAR_PROFILES.porsche });
  const procedural = sanitizeProfile({ mass: 1210 }, PROCEDURAL_PROFILE);
  assert.equal(procedural.procedural, true);
  assert.equal(procedural.name, "PROCEDURAL");
  assert.deepEqual(procedural, { ...PROCEDURAL_PROFILE, mass: 1210 });
});

test("aeroGripFactor ramps downforce and aero grip between 12 and 60 m/s", () => {
  assert.equal(aeroGripFactor("f26", 0), 1);
  assert.equal(aeroGripFactor("f26", 30), 1);
  assert.equal(aeroGripFactor("f26", 60), 1);
  assert.equal(aeroGripFactor("f26", 120), 1);

  const bmw = CAR_PROFILES.bmw;
  close(aeroGripFactor(bmw, 0), 1, 1e-15);
  close(aeroGripFactor(bmw, 11.9), 1, 1e-15);
  close(aeroGripFactor(bmw, 12), 1, 1e-15);
  close(aeroGripFactor(bmw, 36), 1 + 0.1 * 0.18 * 0.5 + 0.04 * 0.12 * 0.5, 1e-15);
  const full = 1 + 0.1 * 0.18 + 0.04 * 0.12;
  close(aeroGripFactor(bmw, 60), full, 1e-15);
  close(aeroGripFactor(bmw, 200), full, 1e-15);
  close(aeroGripFactor(bmw, -60), full, 1e-15);
  close(aeroGripFactor(bmw, NaN), 1, 1e-15);
  close(aeroGripFactor(bmw, undefined), 1, 1e-15);

  close(aeroGripFactor(PROCEDURAL_PROFILE, 60), 1 - 0.1 * 0.18 - 0.1 * 0.12, 1e-15);
  close(aeroGripFactor("omni", 60), 1 + (0.45 - 1) * 0.18 + (0.72 - 1) * 0.12, 1e-15);
  assert.ok(aeroGripFactor("ferrari", 60) > 1);
  assert.ok(aeroGripFactor("omni", 60) < 1);
});

test("profileFactors normalizes f26 to exact ones and exposes drivetrain traction", () => {
  const f26 = profileFactors("f26", 60);
  assert.deepEqual(Object.keys(f26), [
    "massAccel",
    "powerFactor",
    "gripFactor",
    "steeringFactor",
    "dragFactor",
    "brakeFactor",
    "drivetrainTraction",
    "accel",
    "aeroGripFactor",
  ]);
  for (const key of Object.keys(f26)) {
    assert.equal(f26[key], 1, `${key} ${f26[key]}`);
  }
  assert.deepEqual(profileFactors("f26", 0), f26);
  assert.deepEqual(profileFactors(CAR_PROFILES.f26, 120), f26);

  const procedural = profileFactors(PROCEDURAL_PROFILE, 60);
  const massAccel = Math.pow(798 / 1180, 0.3);
  const powerFactor = Math.pow(0.98 / 1.12, 0.35);
  close(procedural.massAccel, massAccel);
  close(procedural.powerFactor, powerFactor);
  close(procedural.gripFactor, Math.pow(0.95 / 1.18, 0.35));
  close(procedural.steeringFactor, Math.pow(0.95 / 1.12, 0.5));
  close(procedural.dragFactor, 1.02 / 0.86);
  close(procedural.brakeFactor, massAccel * Math.pow(0.96 / 1.15, 0.35));
  assert.equal(procedural.drivetrainTraction, 1);
  close(procedural.accel, massAccel * powerFactor);
  close(procedural.aeroGripFactor, 0.97);
  close(profileFactors(PROCEDURAL_PROFILE, 0).aeroGripFactor, 1, 1e-15);

  assert.equal(profileFactors("lmdh", 0).drivetrainTraction, 1.18);
  assert.equal(profileFactors("electricgt", 0).drivetrainTraction, 1.18);
  assert.equal(profileFactors("omni", 0).drivetrainTraction, 0.92);
  assert.equal(profileFactors("f26", 0).drivetrainTraction, 1);
  assert.equal(profileFactors("bmw", 0).drivetrainTraction, 1);

  for (const id of CAR_PROFILE_IDS) {
    const factors = profileFactors(id, 45);
    close(factors.accel, factors.massAccel * factors.powerFactor);
    close(
      factors.brakeFactor,
      factors.massAccel * Math.pow(CAR_PROFILES[id].brakes / 1.15, 0.35)
    );
    close(factors.dragFactor, CAR_PROFILES[id].drag / 0.86);
    close(factors.steeringFactor, Math.sqrt(CAR_PROFILES[id].steering / 1.12));
    close(factors.gripFactor, Math.pow(CAR_PROFILES[id].grip / 1.18, 0.35));
    assert.equal(factors.aeroGripFactor, aeroGripFactor(CAR_PROFILES[id], 45));
  }
  assert.ok(profileFactors("omni").accel < profileFactors("coupe").accel);
  assert.ok(profileFactors("coupe").accel < profileFactors("f26").accel);
  assert.ok(profileFactors("omni", 0).aeroGripFactor === 1);
  assert.ok(profileFactors("lmdh", 60).aeroGripFactor > 1);
});

test("deterministic simulation gives all 12 profiles distinct acceleration, top speed and cornering", () => {
  for (const mode of ["class", "base"]) {
    const rows = CAR_PROFILE_IDS.map((id) => {
      const profile = CAR_PROFILES[id];
      const tuning = mode === "class" ? CLASS_STATS[profile.className] : BASE_TUNING;
      const metrics = simulateMetrics(id, tuning);
      assert.ok(Number.isFinite(metrics.kmh5) && metrics.kmh5 > 80 && metrics.kmh5 < 220, `${mode} ${id} kmh5 ${metrics.kmh5}`);
      assert.ok(Number.isFinite(metrics.top) && metrics.top > 190 && metrics.top < 275, `${mode} ${id} top ${metrics.top}`);
      assert.ok(
        Number.isFinite(metrics.radius) && metrics.radius > 45 && metrics.radius < 130,
        `${mode} ${id} radius ${metrics.radius}`
      );
      assert.ok(metrics.brakeRatio < 0.35, `${mode} ${id} brakes ${metrics.brakeRatio}`);
      return metrics;
    });

    const thresholds =
      mode === "class"
        ? { kmh5: 0.9, top: 0.9, radius: 0.5 }
        : { kmh5: 0.6, top: 0.9, radius: 0.4 };

    for (const key of ["kmh5", "top", "radius"]) {
      const rounded = rows.map((row) => Math.round(row[key] * 10));
      assert.equal(new Set(rounded).size, 12, `${mode} ${key} rounded distinct`);
      const { min, pair } = minPairDelta(rows, (row) => row[key]);
      assert.ok(
        min > thresholds[key],
        `${mode} ${key} separation ${min.toFixed(4)} (${pair}) must exceed ${thresholds[key]}`
      );
    }
  }
});

test("f26 with Standard preset and assists off reproduces legacy feel within smoke tolerances", () => {
  const tuning = CLASS_STATS["Formula Open-Wheel"];
  const legacy = simulateMetrics("f26", tuning, false);
  const current = simulateMetrics("f26", tuning, true);

  assert.ok(Math.abs(current.kmh5 - legacy.kmh5) / legacy.kmh5 < 0.005);
  assert.ok(Math.abs(current.top - legacy.top) / legacy.top < 0.001);
  assert.ok(Math.abs(current.brakeRatio - legacy.brakeRatio) / legacy.brakeRatio < 0.005);
  assert.ok(Math.abs(current.radius - legacy.radius) / legacy.radius < 0.005);

  // Documented smoke tolerances, both with class handling and neutral tuning.
  for (const metrics of [current, simulateMetrics("f26", BASE_TUNING, true)]) {
    assert.ok(metrics.kmh5 > 130, `5 s ${metrics.kmh5}`);
    assert.ok(metrics.top > 240 && metrics.top < 275, `top ${metrics.top}`);
    assert.ok(metrics.brakeRatio < 0.35, `brakes ${metrics.brakeRatio}`);
    assert.ok(metrics.radius > 45 && metrics.radius < 130, `radius ${metrics.radius}`);
  }
});

test("drivetrain traction and per-profile drag/brake factors reach the physics step", () => {
  const awd = createCarState();
  stepCar(awd, { throttle: 1 }, DT, SURFACES.road, null, {
    profile: "lmdh",
    assists: ZERO_ASSISTS,
  });
  const rwd = createCarState();
  stepCar(rwd, { throttle: 1 }, DT, SURFACES.road, null, {
    profile: { ...CAR_PROFILES.lmdh, drivetrain: "RWD" },
    assists: ZERO_ASSISTS,
  });
  assert.equal(awd.wheelSlip, 0);
  assert.ok(rwd.wheelSlip > 0);
  assert.equal(awd.tcCut, 0);
  assert.equal(rwd.tcCut, 0);
  assert.ok(awd.speed > rwd.speed);

  const fwd = createCarState();
  stepCar(fwd, { throttle: 1 }, DT, SURFACES.road, null, {
    profile: "omni",
    assists: ZERO_ASSISTS,
  });
  assert.ok(fwd.wheelSlip > 0, "low-grip FWD van should spin its tyres off the line");
});

test("profiles differ in top-speed drag and cornering grip as well as straight-line power", () => {
  // High-drag coupe vs lower-drag f26 at speed: the coupe loses more speed.
  const f26 = createCarState();
  f26.vz = 65;
  f26.vF = 65;
  f26.speed = 65;
  stepCar(f26, { throttle: 0 }, DT, SURFACES.road, null, {
    profile: "f26",
    assists: ZERO_ASSISTS,
  });
  const coupe = createCarState();
  coupe.vz = 65;
  coupe.vF = 65;
  coupe.speed = 65;
  stepCar(coupe, { throttle: 0 }, DT, SURFACES.road, null, {
    profile: "coupe",
    assists: ZERO_ASSISTS,
  });
  assert.ok(coupe.vF < f26.vF);

  // Higher grip + aero grip yields more lateral deceleration on road.
  const lowGrip = createCarState();
  lowGrip.vx = 10;
  lowGrip.vF = 30;
  lowGrip.vR = 10;
  lowGrip.vz = 30;
  stepCar(lowGrip, { steer: 0 }, DT, SURFACES.road, null, {
    profile: "omni",
    assists: ZERO_ASSISTS,
  });
  const highGrip = createCarState();
  highGrip.vx = 10;
  highGrip.vF = 30;
  highGrip.vR = 10;
  highGrip.vz = 30;
  stepCar(highGrip, { steer: 0 }, DT, SURFACES.road, null, {
    profile: "porsche",
    assists: ZERO_ASSISTS,
  });
  assert.ok(Math.abs(highGrip.vR) < Math.abs(lowGrip.vR));
});
