import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ASSIST_KEYS,
  ASSIST_LABELS,
  DEFAULT_REALISM,
  REALISM_ORDER,
  REALISM_PRESETS,
  assistsForPreset,
  assistsLockedForMode,
  decodeAssists,
  decodeRealismPreset,
  encodeAssists,
  encodeRealismPreset,
  presetFor,
  sanitizeAssistValue,
  sanitizeAssists,
} from "../src/assists.js";
import {
  CAR,
  createCarState,
  resetAssistTelemetry,
  stepCar,
  SURFACES,
} from "../src/car-physics.js";
import { profileFor, profileFactors } from "../src/car-profiles.js";

const DT = 1 / 120;
const ZERO = { tc: 0, abs: 0, steering: 0, pedals: 0 };

function options(assists = {}, profile = "f26") {
  return { profile, assists: { ...ZERO, ...assists } };
}

function run(state, input, seconds, surface = SURFACES.road, tuning = null, opts = null) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i += 1) stepCar(state, input, DT, surface, tuning, opts);
  return state;
}

test("assist module is pure, frozen and defines the locked keys and presets", () => {
  const source = readFileSync(new URL("../src/assists.js", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(source), false);
  assert.equal(/require\(/.test(source), false);
  assert.equal(/document\.|window\.|localStorage|process\./.test(source), false);

  assert.deepEqual(ASSIST_KEYS, ["tc", "abs", "steering", "pedals"]);
  assert.equal(Object.isFrozen(ASSIST_KEYS), true);
  assert.deepEqual(ASSIST_LABELS, {
    tc: "TRACTION CONTROL",
    abs: "ABS",
    steering: "STEERING ASSIST",
    pedals: "PEDAL MODULATION",
  });
  assert.equal(Object.isFrozen(ASSIST_LABELS), true);
  assert.deepEqual(REALISM_ORDER, ["casual", "standard", "full"]);
  assert.equal(Object.isFrozen(REALISM_ORDER), true);
  assert.equal(DEFAULT_REALISM, "standard");
  assert.equal(Object.isFrozen(REALISM_PRESETS), true);
  assert.deepEqual(Object.keys(REALISM_PRESETS), ["casual", "standard", "full"]);

  const expected = {
    casual: {
      id: "casual",
      label: "CASUAL",
      assists: { tc: 0.82, abs: 0.82, steering: 0.65, pedals: 0.7 },
      wearScale: 0.65,
      weatherSeverity: 0.7,
      thermalScale: 0.65,
    },
    standard: {
      id: "standard",
      label: "STANDARD",
      assists: { tc: 0, abs: 0, steering: 0, pedals: 0 },
      wearScale: 1,
      weatherSeverity: 1,
      thermalScale: 1,
    },
    full: {
      id: "full",
      label: "FULL",
      assists: { tc: 0, abs: 0, steering: 0, pedals: 0 },
      wearScale: 1.25,
      weatherSeverity: 1.2,
      thermalScale: 1.25,
    },
  };
  for (const id of REALISM_ORDER) {
    assert.deepEqual(REALISM_PRESETS[id], expected[id]);
    assert.equal(Object.isFrozen(REALISM_PRESETS[id]), true);
    assert.equal(Object.isFrozen(REALISM_PRESETS[id].assists), true);
    assert.deepEqual(Object.keys(REALISM_PRESETS[id].assists), [
      "tc",
      "abs",
      "steering",
      "pedals",
    ]);
    assert.deepEqual(presetFor(id), expected[id]);
    assert.deepEqual(assistsForPreset(id), expected[id].assists);
  }
  assert.equal(assistsForPreset("bogus").tc, 0);
  assert.equal(presetFor(null).id, "standard");
});

test("assistsForPreset returns a defensive copy so UI edits cannot mutate preset data", () => {
  const assists = assistsForPreset("casual");
  assists.tc = 0;
  assists.extra = 1;
  assert.equal(REALISM_PRESETS.casual.assists.tc, 0.82);
  assert.deepEqual(assistsForPreset("casual"), {
    tc: 0.82,
    abs: 0.82,
    steering: 0.65,
    pedals: 0.7,
  });
});

test("realism preset codec only accepts plain known ids and falls back to standard", () => {
  for (const id of REALISM_ORDER) {
    assert.equal(decodeRealismPreset(id), id);
    assert.equal(encodeRealismPreset(id), id);
  }
  for (const value of [
    undefined,
    null,
    "",
    " Standard ",
    "STANDARD",
    "casual ",
    "Full",
    "full ",
    "hardcore",
    "toString",
    "constructor",
    "__proto__",
    0,
    2,
    true,
    false,
    [],
    ["casual"],
    {},
    { id: "casual" },
  ]) {
    assert.equal(decodeRealismPreset(value), "standard", `invalid ${String(value)}`);
    assert.equal(encodeRealismPreset(value), "standard", `invalid ${String(value)}`);
  }
});

test("sanitizeAssistValue clamps finite numbers, parses numeric strings and falls back safely", () => {
  assert.equal(sanitizeAssistValue(0.5), 0.5);
  assert.equal(sanitizeAssistValue(-1), 0);
  assert.equal(sanitizeAssistValue(2), 1);
  assert.equal(sanitizeAssistValue(1.5, 0.4), 1);
  assert.equal(sanitizeAssistValue(-0.5, 0.4), 0);
  assert.equal(sanitizeAssistValue(0, 0.9), 0);
  assert.equal(sanitizeAssistValue("0.25"), 0.25);
  assert.equal(sanitizeAssistValue(" 2 "), 1);
  assert.equal(sanitizeAssistValue("-3"), 0);

  for (const bad of [
    undefined,
    null,
    "",
    "   ",
    "abc",
    "Infinity",
    Infinity,
    -Infinity,
    NaN,
    true,
    false,
    [],
    {},
    ["0.5"],
    () => 0.5,
  ]) {
    assert.equal(sanitizeAssistValue(bad, 0.4), 0.4, `bad ${String(bad)}`);
    assert.equal(sanitizeAssistValue(bad, 2), 1, `clamped fallback ${String(bad)}`);
    assert.equal(sanitizeAssistValue(bad, -1), 0, `clamped fallback ${String(bad)}`);
    assert.equal(sanitizeAssistValue(bad, "junk"), 0, `invalid fallback ${String(bad)}`);
  }
});

test("sanitizeAssists keeps fixed key order, drops extras and applies per-field fallbacks", () => {
  const sanitized = sanitizeAssists(
    { pedals: 2, extra: 0.5, tc: -1, steering: "0.3", abs: "bad" },
    { tc: 0.4, abs: 0.6, steering: 0.2, pedals: 0.8 }
  );
  assert.deepEqual(Object.keys(sanitized), ["tc", "abs", "steering", "pedals"]);
  assert.deepEqual(sanitized, { tc: 0, abs: 0.6, steering: 0.3, pedals: 1 });

  assert.deepEqual(sanitizeAssists({}), ZERO);
  assert.deepEqual(sanitizeAssists(null), ZERO);
  assert.deepEqual(sanitizeAssists("not an object", { tc: 0.5 }), {
    tc: 0.5,
    abs: 0,
    steering: 0,
    pedals: 0,
  });
  assert.deepEqual(sanitizeAssists([0.5, 0.5, 0.5, 0.5]), ZERO);
  assert.deepEqual(sanitizeAssists({ tc: 0.2 }, null), {
    tc: 0.2,
    abs: 0,
    steering: 0,
    pedals: 0,
  });
});

test("decodeAssists handles storage strings, partial blobs and malformed input without throwing", () => {
  assert.deepEqual(decodeAssists(encodeAssists({ tc: 0.1, abs: 0.2, steering: 0.3, pedals: 0.4 })), {
    tc: 0.1,
    abs: 0.2,
    steering: 0.3,
    pedals: 0.4,
  });
  assert.equal(
    encodeAssists({ pedals: 0.4, steering: 0.3, abs: 0.2, tc: 0.1, extra: 9 }),
    '{"tc":0.1,"abs":0.2,"steering":0.3,"pedals":0.4}'
  );
  assert.equal(
    encodeAssists({ tc: 5, abs: -2, steering: "0.5", pedals: "bad" }, { pedals: 0.7 }),
    '{"tc":1,"abs":0,"steering":0.5,"pedals":0.7}'
  );
  assert.equal(encodeAssists(null), '{"tc":0,"abs":0,"steering":0,"pedals":0}');

  const casual = assistsForPreset("casual");
  assert.deepEqual(decodeAssists('{"tc":0.25,"abs":2,"pedals":-1}', casual), {
    tc: 0.25,
    abs: 1,
    steering: 0.65,
    pedals: 0,
  });
  assert.deepEqual(decodeAssists({ tc: 0.5, steering: "nope", bogus: 1 }, casual), {
    tc: 0.5,
    abs: 0.82,
    steering: 0.65,
    pedals: 0.7,
  });
  assert.deepEqual(decodeAssists(undefined, casual), casual);
  assert.deepEqual(decodeAssists({}, casual), casual);

  for (const malformed of [
    "",
    "   ",
    "{",
    "null",
    "true",
    "false",
    "123",
    '"text"',
    "[]",
    "[0.5,0.5,0.5,0.5]",
    "0.5",
    null,
    undefined,
    true,
    false,
    0,
    42,
    [0.5, 0.5, 0.5, 0.5],
    () => ({ tc: 1 }),
  ]) {
    assert.deepEqual(decodeAssists(malformed, casual), casual, `malformed ${String(malformed)}`);
    assert.deepEqual(decodeAssists(malformed), ZERO, `malformed ${String(malformed)}`);
  }

  const nullProto = Object.assign(Object.create(null), { tc: 0.4, pedals: 0.9 });
  assert.deepEqual(decodeAssists(nullProto), { tc: 0.4, abs: 0, steering: 0, pedals: 0.9 });
});

test("assists lock only for challenge and career modes", () => {
  assert.equal(assistsLockedForMode("challenge"), true);
  assert.equal(assistsLockedForMode("career"), true);
  for (const mode of ["hotlap", "race", "garage", "", null, undefined, "Challenge", "CAREER", 1, {}]) {
    assert.equal(assistsLockedForMode(mode), false, `mode ${String(mode)}`);
  }
});

test("createCarState includes zeroed telemetry and resetAssistTelemetry clears only telemetry", () => {
  const state = createCarState({ x: 3, z: -4, heading: 0.5 });
  for (const key of [
    "wheelSlip",
    "lockup",
    "tcCut",
    "absCut",
    "steerAssist",
  ]) {
    assert.equal(state[key], 0, key);
  }
  assert.equal(state.steerAssistActive, false);
  assert.equal(state.pedalThrottle, 0);
  assert.equal(state.pedalBrake, 0);
  assert.equal(state.pedalThrottleKey, false);
  assert.equal(state.pedalBrakeKey, false);

  state.x = 12;
  state.vx = 4;
  state.vz = 9;
  state.vF = 9;
  state.steer = 0.4;
  state.wheelSpin = 7;
  state.wheelSlip = 0.3;
  state.lockup = 0.4;
  state.tcCut = 5;
  state.absCut = 6;
  state.steerAssist = 0.2;
  state.steerAssistActive = true;
  state.pedalThrottle = 0.8;
  state.pedalBrake = 0.6;
  state.pedalThrottleKey = true;
  state.pedalBrakeKey = true;

  assert.equal(resetAssistTelemetry(state), state);
  assert.equal(state.wheelSlip, 0);
  assert.equal(state.lockup, 0);
  assert.equal(state.tcCut, 0);
  assert.equal(state.absCut, 0);
  assert.equal(state.steerAssist, 0);
  assert.equal(state.steerAssistActive, false);
  assert.equal(state.pedalThrottle, 0);
  assert.equal(state.pedalBrake, 0);
  assert.equal(state.pedalThrottleKey, false);
  assert.equal(state.pedalBrakeKey, false);
  assert.equal(state.x, 12);
  assert.equal(state.vx, 4);
  assert.equal(state.vz, 9);
  assert.equal(state.vF, 9);
  assert.equal(state.steer, 0.4);
  assert.equal(state.wheelSpin, 7);
  assert.equal(resetAssistTelemetry(null), null);
  assert.doesNotThrow(() => resetAssistTelemetry(undefined));
});

test("legacy no-options step keeps its arithmetic and clears telemetry to direct raw metrics", () => {
  const state = createCarState();
  state.wheelSlip = 0.7;
  state.lockup = 0.6;
  state.tcCut = 4;
  state.absCut = 5;
  state.steerAssist = 0.4;
  state.steerAssistActive = true;
  state.pedalThrottle = 0.2;
  state.pedalBrake = 0.1;
  state.pedalThrottleKey = true;
  state.pedalBrakeKey = true;

  stepCar(
    state,
    {
      throttle: 0.7,
      brake: 0,
      steer: 0.3,
      keyboard: { throttle: 1, brake: 1, steer: 1 },
    },
    DT,
    SURFACES.road
  );
  assert.equal(state.wheelSlip, 0);
  assert.equal(state.lockup, 0);
  assert.equal(state.tcCut, 0);
  assert.equal(state.absCut, 0);
  assert.equal(state.steerAssist, 0);
  assert.equal(state.steerAssistActive, false);
  assert.equal(state.pedalThrottle, 0.7);
  assert.equal(state.pedalBrake, 0);
  assert.equal(state.pedalThrottleKey, false);
  assert.equal(state.pedalBrakeKey, false);
  assert.ok(state.steer > 0 && state.steer < 0.1);

  // Same known smoke expectations as the original arcade model.
  const straight = run(createCarState(), { throttle: 1 }, 5);
  const top = run(createCarState(), { throttle: 1 }, 40);
  const kmh5 = straight.speed * 3.6;
  const kmhTop = top.speed * 3.6;
  assert.ok(kmh5 > 130 && Math.abs(kmh5 - 170.7) < 0.2, `${kmh5}`);
  assert.ok(kmhTop > 240 && kmhTop < 275 && Math.abs(kmhTop - 257.0) < 0.2, `${kmhTop}`);

  const analogCar = createCarState();
  const keyedCar = createCarState();
  stepCar(analogCar, { steer: 1, steerAnalog: true }, DT, SURFACES.road);
  stepCar(keyedCar, { steer: 1 }, DT, SURFACES.road);
  assert.equal(analogCar.steer, 1);
  assert.ok(keyedCar.steer > 0 && keyedCar.steer < 0.1);
  assert.equal(analogCar.steerAssist, 0);
  assert.equal(analogCar.steerAssistActive, false);
});

test("traction control cuts wheelspin demand and telemetry at launch", () => {
  const tcOff = createCarState();
  stepCar(tcOff, { throttle: 1 }, DT, SURFACES.road, null, options({ tc: 0 }));
  // 15 m/s^2 demand vs 27 * 0.5 * 1 grip/aero/RWD = 13.5 traction limit.
  const excess = CAR.engineAccel - 13.5;
  assert.ok(Math.abs(excess - 1.5) < 1e-12);
  assert.equal(tcOff.tcCut, 0);
  assert.ok(Math.abs(tcOff.wheelSlip - excess / CAR.engineAccel) < 1e-12);
  assert.ok(Math.abs(tcOff.speed - (13.5 - excess * 0.45 - CAR.rolling) * DT) < 1e-6);

  const tcFull = createCarState();
  stepCar(tcFull, { throttle: 1 }, DT, SURFACES.road, null, options({ tc: 1 }));
  assert.ok(Math.abs(tcFull.tcCut - excess) < 1e-12);
  assert.equal(tcFull.wheelSlip, 0);
  assert.ok(Math.abs(tcFull.speed - (13.5 - CAR.rolling) * DT) < 1e-6);
  assert.ok(tcFull.speed > tcOff.speed);

  const tcHalf = createCarState();
  stepCar(tcHalf, { throttle: 1 }, DT, SURFACES.road, null, options({ tc: 0.5 }));
  assert.ok(Math.abs(tcHalf.tcCut - excess * 0.5) < 1e-12);
  assert.ok(Math.abs(tcHalf.wheelSlip - (excess * 0.5) / CAR.engineAccel) < 1e-12);
  assert.ok(tcHalf.speed > tcOff.speed && tcHalf.speed < tcFull.speed);

  // Under the traction limit there is no cut and no wheelspin.
  const gentle = createCarState();
  stepCar(gentle, { throttle: 0.5 }, DT, SURFACES.road, null, options({ tc: 1 }));
  assert.equal(gentle.tcCut, 0);
  assert.equal(gentle.wheelSlip, 0);
  const gentleOff = createCarState();
  stepCar(gentleOff, { throttle: 0.5 }, DT, SURFACES.road, null, options({ tc: 0 }));
  assert.equal(gentleOff.tcCut, 0);
  assert.equal(gentleOff.wheelSlip, 0);
  assert.equal(gentleOff.speed, gentle.speed);

  // Coasting clears the telemetry.
  stepCar(tcOff, { throttle: 0 }, DT, SURFACES.road, null, options({ tc: 0 }));
  assert.equal(tcOff.tcCut, 0);
  assert.equal(tcOff.wheelSlip, 0);

  // Over a launch, TC keeps wheelspin bounded and loses no drive to slip.
  const offRun = run(createCarState(), { throttle: 1 }, 1, SURFACES.road, null, options({ tc: 0 }));
  const fullRun = run(createCarState(), { throttle: 1 }, 1, SURFACES.road, null, options({ tc: 1 }));
  assert.ok(offRun.speed > 8 && fullRun.speed > offRun.speed);
  assert.ok(Math.abs(fullRun.wheelSlip) < 0.02);
});

test("ABS bounds braking lockup while ABS off leaves excess lockup", () => {
  function brakingState() {
    const state = createCarState();
    state.vz = 50;
    state.vF = 50;
    state.speed = 50;
    return state;
  }
  // 26 m/s^2 brake demand vs 27 * 0.9 = 24.3 limit on road with medium grip.
  const excess = CAR.brakeDecel - 24.3;
  const off = brakingState();
  stepCar(off, { brake: 1 }, DT, SURFACES.road, null, options({ abs: 0 }));
  assert.equal(off.absCut, 0);
  assert.ok(Math.abs(off.lockup - excess / CAR.brakeDecel) < 1e-12);
  const offAfterBrake = 50 - (24.3 - excess * 0.35) * DT;
  const resistOff = (CAR.rolling + CAR.drag * offAfterBrake * offAfterBrake) * DT;
  assert.ok(Math.abs(off.speed - (offAfterBrake - resistOff)) < 1e-9);

  const full = brakingState();
  stepCar(full, { brake: 1 }, DT, SURFACES.road, null, options({ abs: 1 }));
  assert.ok(Math.abs(full.absCut - excess) < 1e-12);
  assert.equal(full.lockup, 0);
  const fullAfterBrake = 50 - 24.3 * DT;
  const resistFull = (CAR.rolling + CAR.drag * fullAfterBrake * fullAfterBrake) * DT;
  assert.ok(Math.abs(full.speed - (fullAfterBrake - resistFull)) < 1e-9);
  // ABS prevents lockup loss so it sheds slightly more speed than locked wheels.
  assert.ok(full.speed < off.speed);

  const half = brakingState();
  stepCar(half, { brake: 1 }, DT, SURFACES.road, null, options({ abs: 0.5 }));
  assert.ok(Math.abs(half.absCut - excess * 0.5) < 1e-12);
  assert.ok(Math.abs(half.lockup - (excess * 0.5) / CAR.brakeDecel) < 1e-12);
  assert.ok(half.speed < off.speed && half.speed > full.speed);

  // Light braking stays under the limit.
  const light = brakingState();
  stepCar(light, { brake: 0.5 }, DT, SURFACES.road, null, options({ abs: 1 }));
  assert.equal(light.lockup, 0);
  assert.equal(light.absCut, 0);

  // Brake at very low speed acts as reverse and never reports lockup.
  const reverse = createCarState();
  reverse.lockup = 0.9;
  reverse.absCut = 0.8;
  stepCar(reverse, { brake: 1 }, DT, SURFACES.road, null, options({ abs: 1 }));
  assert.ok(reverse.vF < 0);
  assert.equal(reverse.lockup, 0);
  assert.equal(reverse.absCut, 0);

  const reverseOff = createCarState();
  stepCar(reverseOff, { brake: 1 }, DT, SURFACES.road, null, options({ abs: 0 }));
  assert.ok(reverseOff.vF < 0);
  assert.equal(reverseOff.lockup, 0);

  // Reverse drive uses the profile's brakeFactor and differs between cars.
  const f26Reverse = run(createCarState(), { brake: 1 }, 1, SURFACES.road, null, options({}, "f26"));
  const coupeReverse = run(createCarState(), { brake: 1 }, 1, SURFACES.road, null, options({}, "coupe"));
  assert.ok(f26Reverse.vF < coupeReverse.vF);
  assert.ok(coupeReverse.vF < 0);
  assert.ok(
    Math.abs(coupeReverse.vF / f26Reverse.vF - profileFactors(profileFor("coupe")).brakeFactor) < 0.03
  );
});

test("digital steering assist bounds lock and counter-steers slip, while analog bypasses it", () => {
  // Direct lock limiting at ~198 km/h with steering already at full lock.
  function fastState(steer = 1) {
    const state = createCarState();
    state.vz = 55;
    state.vF = 55;
    state.speed = 55;
    state.steer = steer;
    return state;
  }
  const free = fastState();
  stepCar(free, { steer: 1 }, DT, SURFACES.road, null, options({ steering: 0 }));
  assert.equal(free.steerAssist, 0);
  assert.equal(free.steerAssistActive, false);

  const assisted = fastState();
  stepCar(assisted, { steer: 1 }, DT, SURFACES.road, null, options({ steering: 0.8 }));
  assert.equal(assisted.steer, 1);
  assert.ok(assisted.steerAssist > 0.1);
  assert.equal(assisted.steerAssistActive, true);
  assert.ok(assisted.heading > free.heading, "assist should reduce yaw at full lock");
  assert.ok(Math.abs(assisted.heading) < Math.abs(free.heading));

  // With no steering input, lateral slip still gets a counter-steer correction.
  const slipped = createCarState();
  slipped.vz = 30;
  slipped.vx = 5;
  slipped.vF = 30;
  slipped.vR = 5;
  slipped.speed = Math.hypot(5, 30);
  stepCar(slipped, { steer: 0 }, DT, SURFACES.road, null, options({ steering: 1 }));
  assert.equal(slipped.steer, 0);
  assert.ok(slipped.steerAssist > 0.05);
  assert.equal(slipped.steerAssistActive, true);
  assert.ok(slipped.heading > 0, "positive slip should yaw toward correction");

  const slippedOff = createCarState();
  slippedOff.vz = 30;
  slippedOff.vx = 5;
  slippedOff.vF = 30;
  slippedOff.vR = 5;
  slippedOff.speed = Math.hypot(5, 30);
  stepCar(slippedOff, { steer: 0 }, DT, SURFACES.road, null, options({ steering: 0 }));
  assert.equal(slippedOff.steerAssist, 0);
  assert.equal(slippedOff.steerAssistActive, false);
  assert.equal(slippedOff.heading, 0);

  // Analog input must be bit-identical with the steering assist enabled or off.
  const analogFree = fastState(0);
  const analogAssist = fastState(0);
  stepCar(analogFree, { steer: 1, steerAnalog: true }, DT, SURFACES.road, null, options({ steering: 0 }));
  stepCar(analogAssist, { steer: 1, steerAnalog: true }, DT, SURFACES.road, null, options({ steering: 1 }));
  assert.equal(analogFree.steer, 1);
  assert.equal(analogAssist.steer, 1);
  assert.equal(analogAssist.steerAssist, 0);
  assert.equal(analogAssist.steerAssistActive, false);
  assert.deepEqual(analogAssist, analogFree);

  // Over a sustained high-speed corner, assist reduces lateral slip and keeps
  // the telemetry active without changing raw steering state.
  function corner(assists, inputExtra = {}) {
    const state = createCarState();
    run(state, { throttle: 1 }, 8, SURFACES.road, null, options(assists));
    let maxLateral = 0;
    let maxAssist = 0;
    let activeSteps = 0;
    let rawSteer = 0;
    const steps = Math.round(1.2 / DT);
    for (let i = 0; i < steps; i += 1) {
      stepCar(
        state,
        { throttle: 1, steer: 1, ...inputExtra },
        DT,
        SURFACES.road,
        null,
        options(assists)
      );
      maxLateral = Math.max(maxLateral, Math.abs(state.vR));
      maxAssist = Math.max(maxAssist, state.steerAssist);
      if (state.steerAssistActive) activeSteps += 1;
      rawSteer = state.steer;
    }
    return { state, maxLateral, maxAssist, activeSteps, rawSteer };
  }
  const noAssist = corner({ steering: 0 });
  const withAssist = corner({ steering: 0.8 });
  assert.ok(noAssist.activeSteps === 0 && noAssist.maxAssist === 0);
  assert.ok(withAssist.activeSteps > 0);
  assert.ok(withAssist.maxAssist > 0.05);
  assert.ok(withAssist.maxLateral < noAssist.maxLateral * 0.9);
  assert.ok(Math.abs(withAssist.state.vR) < Math.abs(noAssist.state.vR));
  assert.equal(withAssist.rawSteer, noAssist.rawSteer);

  const analogNoAssist = corner({ steering: 0 }, { steerAnalog: true });
  const analogCorner = corner({ steering: 0.8 }, { steerAnalog: true });
  assert.equal(analogNoAssist.activeSteps, 0);
  assert.equal(analogNoAssist.maxAssist, 0);
  assert.equal(analogCorner.activeSteps, 0);
  assert.equal(analogCorner.maxAssist, 0);
  assert.equal(analogCorner.maxLateral, analogNoAssist.maxLateral);
  assert.equal(analogCorner.state.heading, analogNoAssist.state.heading);
  assert.equal(analogCorner.state.vR, analogNoAssist.state.vR);

  // Digitally ramped steering and direct analog steering start differently.
  assert.notEqual(analogNoAssist.state.heading, noAssist.state.heading);

  assert.ok(analogFree.heading < 0);
  assert.ok(analogAssist.heading === analogFree.heading);
});

test("keyboard pedal modulation ramps throttle and brake, releases smoothly and never affects analog input", () => {
  const rate = 2.5 + 3.5 * 0.7;
  const opts = options({ pedals: 0.7, tc: 1 });
  const state = createCarState();
  const throttleInput = { throttle: 1, keyboard: { throttle: 1, brake: 0, steer: 0 } };

  stepCar(state, throttleInput, DT, SURFACES.road, null, opts);
  assert.ok(Math.abs(state.pedalThrottle - rate * DT) < 1e-12);
  assert.equal(state.pedalThrottleKey, true);
  assert.ok(state.pedalThrottle < 1);

  for (let i = 0; i < 9; i += 1) {
    stepCar(state, throttleInput, DT, SURFACES.road, null, opts);
  }
  assert.ok(Math.abs(state.pedalThrottle - rate * DT * 10) < 1e-12);

  // Reach full throttle after about 1 / rate seconds.
  let attackSteps = 10;
  while (state.pedalThrottle < 1 && attackSteps < 200) {
    stepCar(state, throttleInput, DT, SURFACES.road, null, opts);
    attackSteps += 1;
  }
  assert.equal(attackSteps, Math.ceil(1 / (rate * DT)));
  assert.equal(state.pedalThrottle, 1);
  assert.equal(state.pedalThrottleKey, true);

  // Release: residual pedal ramps to zero then clears the key flag.
  const releaseInput = { throttle: 0, keyboard: { throttle: 0, brake: 0, steer: 0 } };
  stepCar(state, releaseInput, DT, SURFACES.road, null, opts);
  assert.ok(Math.abs(state.pedalThrottle - (1 - rate * DT)) < 1e-12);
  assert.equal(state.pedalThrottleKey, true);
  let releaseSteps = 1;
  while (state.pedalThrottle > 0 && releaseSteps < 300) {
    stepCar(state, releaseInput, DT, SURFACES.road, null, opts);
    releaseSteps += 1;
  }
  assert.equal(releaseSteps, Math.ceil(1 / (rate * DT)));
  assert.equal(state.pedalThrottle, 0);
  assert.equal(state.pedalThrottleKey, false);

  // Non-keyboard raw input bypasses the ramp and cancels a held key flag.
  const padState = createCarState();
  stepCar(padState, throttleInput, DT, SURFACES.road, null, opts);
  assert.equal(padState.pedalThrottleKey, true);
  stepCar(
    padState,
    { throttle: 0.6, keyboard: { throttle: 0, brake: 0, steer: 0 } },
    DT,
    SURFACES.road,
    null,
    opts
  );
  assert.equal(padState.pedalThrottle, 0.6);
  assert.equal(padState.pedalThrottleKey, false);

  // Assist off and missing keyboard metadata are direct.
  const direct = createCarState();
  stepCar(direct, throttleInput, DT, SURFACES.road, null, options({ pedals: 0 }));
  assert.equal(direct.pedalThrottle, 1);
  assert.equal(direct.pedalThrottleKey, false);
  const missingMeta = createCarState();
  stepCar(missingMeta, { throttle: 0.8 }, DT, SURFACES.road, null, options({ pedals: 1 }));
  assert.equal(missingMeta.pedalThrottle, 0.8);
  assert.equal(missingMeta.pedalThrottleKey, false);

  // A stronger pedal assist ramps faster.
  const faster = createCarState();
  stepCar(faster, throttleInput, DT, SURFACES.road, null, options({ pedals: 1 }));
  assert.ok(Math.abs(faster.pedalThrottle - 6 * DT) < 1e-12);
  assert.ok(faster.pedalThrottle > rate * DT);

  // Brake modulation follows the same ramp for keyboard braking.
  const braking = createCarState();
  braking.vz = 40;
  braking.vF = 40;
  braking.speed = 40;
  const brakeInput = { brake: 1, keyboard: { throttle: 0, brake: 1, steer: 0 } };
  stepCar(braking, brakeInput, DT, SURFACES.road, null, opts);
  assert.ok(Math.abs(braking.pedalBrake - rate * DT) < 1e-12);
  assert.equal(braking.pedalBrakeKey, true);
  assert.ok(braking.vF > 39, "ramped brake should not demand full instant deceleration");
  const rampedVf = braking.vF;
  braking.pedalBrake = 0.5;
  braking.pedalBrakeKey = true;
  let brakeReleaseSteps = 0;
  while (braking.pedalBrake > 0 && brakeReleaseSteps < 300) {
    stepCar(
      braking,
      { brake: 0, keyboard: { throttle: 0, brake: 0, steer: 0 } },
      DT,
      SURFACES.road,
      null,
      opts
    );
    brakeReleaseSteps += 1;
  }
  assert.equal(braking.pedalBrake, 0);
  assert.equal(braking.pedalBrakeKey, false);
  assert.ok(brakeReleaseSteps > 0 && brakeReleaseSteps < 30);
  const directBrake = createCarState();
  directBrake.vz = 40;
  directBrake.vF = 40;
  directBrake.speed = 40;
  stepCar(directBrake, brakeInput, DT, SURFACES.road, null, options({ pedals: 0 }));
  assert.equal(directBrake.pedalBrake, 1);
  assert.equal(directBrake.pedalBrakeKey, false);
  assert.ok(directBrake.vF < rampedVf);

  // Analog input (no keyboard metadata) is untouched even when pedals are on.
  const analog = createCarState();
  stepCar(analog, { throttle: 1, brake: 0, steer: 0 }, DT, SURFACES.road, null, options({ pedals: 1 }));
  const analogSame = createCarState();
  stepCar(
    analogSame,
    { throttle: 1, brake: 0, steer: 0 },
    DT,
    SURFACES.road,
    null,
    options({ pedals: 0 })
  );
  assert.equal(analog.speed, analogSame.speed);
  assert.equal(analog.vF, analogSame.vF);
  assert.equal(analog.pedalThrottle, 1);
  assert.equal(analog.pedalThrottleKey, false);
});

test("options path tolerates missing or malformed profile and assist settings", () => {
  const state = createCarState();
  assert.doesNotThrow(() => {
    stepCar(
      state,
      { throttle: 1, steer: 0.2 },
      DT,
      SURFACES.road,
      null,
      { profile: "not-a-car", assists: { tc: "x", abs: null, steering: [], pedals: undefined } }
    );
  });
  for (const key of [
    "x",
    "z",
    "heading",
    "vx",
    "vz",
    "steer",
    "speed",
    "vF",
    "vR",
    "wheelSlip",
    "lockup",
    "tcCut",
    "absCut",
    "steerAssist",
  ]) {
    assert.ok(Number.isFinite(state[key]), key);
  }
  assert.equal(state.tcCut, 0);
  assert.ok(state.wheelSlip > 0);
  assert.equal(state.absCut, 0);
  assert.equal(state.lockup, 0);
  assert.equal(state.steerAssist, 0);
  assert.equal(profileFor("not-a-car").procedural, true);
});
