// Arcade vehicle model. One rigid body on a flat plane:
// longitudinal force along the heading, lateral grip that decays slip,
// and a bicycle-model yaw rate from the steering angle.
// Runs at a fixed 120 Hz in the browser and in plain Node for tests.

import { sanitizeAssists } from "./assists.js";
import { profileFactors, resolveProfile } from "./car-profiles.js";

export const CAR = {
  wheelbase: 2.85,
  maxSteer: 0.3, // radians at standstill
  steerFalloff: 0.16, // steering tightens as speed rises
  steerRate: 3.4, // input smoothing, rad/s
  engineAccel: 15.0, // m/s^2 at zero speed
  maxSpeed: 90, // m/s engine fade reference; drag caps the car near 71 m/s
  brakeDecel: 26,
  reverseAccel: 8,
  reverseMax: 10,
  drag: 0.00052, // quadratic drag, applied to vF * |vF|
  rolling: 0.45,
  gripRoad: 7.5,
  maxLatRoad: 27, // m/s^2 lateral force cap on asphalt
  handbrakeGripScale: 0.32,
};

export const SURFACES = {
  road: { grip: 7.5, maxLat: 27, drag: 1.0, engine: 1.0 },
  kerb: { grip: 6.0, maxLat: 22, drag: 1.05, engine: 1.0 },
  grass: { grip: 2.6, maxLat: 8, drag: 3.2, engine: 0.55 },
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createCarState({ x = 0, z = 0, heading = 0 } = {}) {
  return {
    x,
    z,
    heading,
    vx: 0,
    vz: 0,
    steer: 0,
    wheelSpin: 0,
    speed: 0,
    vF: 0,
    vR: 0,
    wheelSlip: 0,
    lockup: 0,
    tcCut: 0,
    absCut: 0,
    steerAssist: 0,
    steerAssistActive: false,
    pedalThrottle: 0,
    pedalBrake: 0,
    pedalThrottleKey: false,
    pedalBrakeKey: false,
  };
}

export function resetAssistTelemetry(state) {
  if (!state || typeof state !== "object") return state;
  state.wheelSlip = 0;
  state.lockup = 0;
  state.tcCut = 0;
  state.absCut = 0;
  state.steerAssist = 0;
  state.steerAssistActive = false;
  state.pedalThrottle = 0;
  state.pedalBrake = 0;
  state.pedalThrottleKey = false;
  state.pedalBrakeKey = false;
  return state;
}

function approach(current, target, maxDelta) {
  const d = target - current;
  if (d > maxDelta) return current + maxDelta;
  if (d < -maxDelta) return current - maxDelta;
  return target;
}

function modulatePedal(state, raw, keyValue, keyField, valueField, rate, dt) {
  if (keyValue > 0) {
    state[valueField] = approach(state[valueField], raw, rate * dt);
    state[keyField] = true;
  } else if (raw > 0) {
    state[valueField] = raw;
    state[keyField] = false;
  } else if (state[keyField]) {
    state[valueField] = approach(state[valueField], 0, rate * dt);
    if (state[valueField] === 0) state[keyField] = false;
  } else {
    state[valueField] = raw;
  }
  return state[valueField];
}

export function stepCar(
  state,
  input,
  dt,
  surface = SURFACES.road,
  tuning = null,
  options = null
) {
  const throttle = clamp(input.throttle ?? 0, 0, 1);
  const brake = clamp(input.brake ?? 0, 0, 1);
  const handbrake = Boolean(input.handbrake);
  const steerTarget = clamp(input.steer ?? 0, -1, 1);
  // Wide clamps: the base tune stays inside 0.8-1.3, while weather and tyre
  // mismatches push the combined multipliers well below it (slicks in heavy
  // rain) or slightly above it (softs on a dry track).
  const power = clamp(tuning?.power ?? 1, 0.3, 1.5);
  const gripScale = clamp(tuning?.grip ?? 1, 0.18, 1.6);
  const brakes = clamp(tuning?.brakes ?? 1, 0.3, 1.6);
  const steering = clamp(tuning?.steering ?? 1, 0.6, 1.6);

  // Without an options object the original arcade model runs unchanged so
  // legacy smoke/benchmark expectations stay bit-identical.
  if (!options || typeof options !== "object") {
    if (input.steerAnalog) {
      state.steer = steerTarget;
    } else {
      const steerRate =
        (steerTarget === 0 ? CAR.steerRate * 1.8 : CAR.steerRate) * steering;
      state.steer = approach(state.steer, steerTarget, steerRate * dt);
    }

    const sin = Math.sin(state.heading);
    const cos = Math.cos(state.heading);
    let vF = state.vx * sin + state.vz * cos;
    let vR = state.vx * cos - state.vz * sin;

    if (throttle > 0) {
      const fade = clamp(1 - Math.max(vF, 0) / CAR.maxSpeed, 0, 1);
      vF += throttle * CAR.engineAccel * power * surface.engine * fade * dt;
    }

    if (brake > 0) {
      if (vF > 0.5) {
        vF = Math.max(0, vF - brake * CAR.brakeDecel * brakes * dt);
      } else {
        vF = Math.max(-CAR.reverseMax, vF - brake * CAR.reverseAccel * brakes * dt);
      }
    }

    if (handbrake) {
      const decel = CAR.brakeDecel * 0.4 * brakes * dt;
      vF = vF > 0 ? Math.max(0, vF - decel) : Math.min(0, vF + decel);
    }

    const resist =
      (CAR.rolling + CAR.drag * vF * vF) * surface.drag * dt;
    if (vF > 0) vF = Math.max(0, vF - resist);
    else if (vF < 0) vF = Math.min(0, vF + resist);

    vF = clamp(vF, -CAR.reverseMax, CAR.maxSpeed);

    const grip =
      surface.grip * gripScale * (handbrake ? CAR.handbrakeGripScale : 1);
    let dvR = vR * (1 - Math.exp(-grip * dt));
    const cap = surface.maxLat * gripScale * (handbrake ? 0.5 : 1) * dt;
    dvR = clamp(dvR, -cap, cap);
    vR -= dvR;

    const steerAngle =
      (state.steer * CAR.maxSteer * Math.sqrt(steering)) /
      (1 + CAR.steerFalloff * Math.abs(vF));
    state.heading -= (vF * Math.tan(steerAngle)) / CAR.wheelbase * dt;

    state.vx = sin * vF + cos * vR;
    state.vz = cos * vF - sin * vR;

    state.x += state.vx * dt;
    state.z += state.vz * dt;
    state.wheelSpin += (vF / 0.34) * dt;

    state.speed = Math.hypot(state.vx, state.vz);
    state.vF = vF;
    state.vR = vR;
    resetAssistTelemetry(state);
    state.pedalThrottle = throttle;
    state.pedalBrake = brake;
    return state;
  }

  const profile = resolveProfile(options.profile);
  const assists = sanitizeAssists(options.assists);
  const speedBefore = Math.hypot(state.vx, state.vz);
  const factors = profileFactors(profile, speedBefore);
  const gripMul = factors.gripFactor * factors.aeroGripFactor;

  // Pedal modulation smooths binary keyboard throttle/brake into a repeatable
  // ramp so full lock is not an instant on/off switch. Analog and legacy
  // input stay direct.
  let appliedThrottle = throttle;
  let appliedBrake = brake;
  state.wheelSlip = 0;
  state.lockup = 0;
  state.tcCut = 0;
  state.absCut = 0;
  state.steerAssist = 0;
  state.steerAssistActive = false;
  const keyboard =
    input.keyboard && typeof input.keyboard === "object" ? input.keyboard : null;
  if (assists.pedals > 0 && keyboard) {
    const keyThrottle =
      typeof keyboard.throttle === "number" && Number.isFinite(keyboard.throttle)
        ? keyboard.throttle
        : 0;
    const keyBrake =
      typeof keyboard.brake === "number" && Number.isFinite(keyboard.brake)
        ? keyboard.brake
        : 0;
    const pedalRate = 2.5 + 3.5 * assists.pedals;
    appliedThrottle = modulatePedal(
      state,
      throttle,
      keyThrottle,
      "pedalThrottleKey",
      "pedalThrottle",
      pedalRate,
      dt
    );
    appliedBrake = modulatePedal(
      state,
      brake,
      keyBrake,
      "pedalBrakeKey",
      "pedalBrake",
      pedalRate,
      dt
    );
  } else {
    state.pedalThrottle = throttle;
    state.pedalBrake = brake;
    state.pedalThrottleKey = false;
    state.pedalBrakeKey = false;
  }

  if (input.steerAnalog) {
    state.steer = steerTarget;
  } else {
    const steerRate =
      (steerTarget === 0 ? CAR.steerRate * 1.8 : CAR.steerRate) * steering;
    state.steer = approach(state.steer, steerTarget, steerRate * dt);
  }

  const sin = Math.sin(state.heading);
  const cos = Math.cos(state.heading);
  let vF = state.vx * sin + state.vz * cos;
  let vR = state.vx * cos - state.vz * sin;

  // Longitudinal: engine fade near top speed plus the car profile's
  // power/mass factor. Exceeding the traction limit spins the tyres; TC cuts
  // a tuned share of the excess and the remaining excess reduces drive.
  if (appliedThrottle > 0) {
    const fade = clamp(1 - Math.max(vF, 0) / CAR.maxSpeed, 0, 1);
    const demand =
      appliedThrottle * CAR.engineAccel * power * surface.engine * fade * factors.accel;
    const tractionLimit =
      surface.maxLat * 0.5 * gripScale * factors.gripFactor * factors.aeroGripFactor * factors.drivetrainTraction;
    let applied = demand;
    if (demand > tractionLimit) {
      const excess = demand - tractionLimit;
      const cut = excess * assists.tc;
      const remaining = excess - cut;
      applied = tractionLimit - remaining * 0.45;
      state.wheelSlip = remaining / Math.max(demand, 1e-6);
      state.tcCut = cut;
    }
    vF += applied * dt;
  }

  if (appliedBrake > 0) {
    if (vF > 0.5) {
      const demand = appliedBrake * CAR.brakeDecel * brakes * factors.brakeFactor;
      const limit =
        surface.maxLat * 0.9 * gripScale * factors.gripFactor * factors.aeroGripFactor;
      let applied = demand;
      if (demand > limit) {
        const excess = demand - limit;
        const cut = excess * assists.abs;
        const remaining = excess - cut;
        applied = limit - remaining * 0.35;
        state.lockup = remaining / Math.max(demand, 1e-6);
        state.absCut = cut;
      }
      vF = Math.max(0, vF - applied * dt);
    } else {
      vF = Math.max(
        -CAR.reverseMax,
        vF - appliedBrake * CAR.reverseAccel * brakes * factors.brakeFactor * dt
      );
      state.lockup = 0;
      state.absCut = 0;
    }
  }

  if (handbrake) {
    const decel = CAR.brakeDecel * 0.4 * brakes * factors.brakeFactor * dt;
    vF = vF > 0 ? Math.max(0, vF - decel) : Math.min(0, vF + decel);
  }

  const resist =
    (CAR.rolling + CAR.drag * vF * vF * factors.dragFactor) * surface.drag * dt;
  if (vF > 0) vF = Math.max(0, vF - resist);
  else if (vF < 0) vF = Math.min(0, vF + resist);

  vF = clamp(vF, -CAR.reverseMax, CAR.maxSpeed);

  // Lateral grip scaled by the profile's grip and speed-ramped aero factor.
  const grip =
    surface.grip * gripScale * gripMul * (handbrake ? CAR.handbrakeGripScale : 1);
  let dvR = vR * (1 - Math.exp(-grip * dt));
  const cap = surface.maxLat * gripScale * gripMul * (handbrake ? 0.5 : 1) * dt;
  dvR = clamp(dvR, -cap, cap);
  vR -= dvR;

  // Steering assist: bounds lock to what the tyres can support and adds a
  // slip-based correction. Analog steering is already proportioned by the
  // player and bypasses both.
  const steerUnit =
    (CAR.maxSteer * Math.sqrt(steering) * factors.steeringFactor) /
    (1 + CAR.steerFalloff * Math.abs(vF));
  let effectiveSteer = state.steer;
  if (assists.steering > 0 && !input.steerAnalog) {
    const gripLimitLat =
      surface.maxLat * gripScale * factors.gripFactor * factors.aeroGripFactor;
    const maxAngle = Math.atan(
      (gripLimitLat * 0.92 * CAR.wheelbase) / Math.max(vF * vF, 1)
    );
    const maxSteer = Math.min(1, maxAngle / steerUnit);
    const limited = clamp(state.steer, -maxSteer, maxSteer);
    const slip = vR / Math.max(Math.abs(vF), 6);
    const slipRamp = clamp((Math.abs(slip) - 0.01) / 0.18, 0, 1);
    const correction =
      -clamp(slip * 1.8, -1, 1) * assists.steering * 0.4 * slipRamp;
    effectiveSteer = clamp(limited + correction, -1, 1);
    state.steerAssist = Math.abs(effectiveSteer - state.steer);
    state.steerAssistActive = state.steerAssist > 1e-9;
  }

  const steerAngle = effectiveSteer * steerUnit;
  state.heading -= (vF * Math.tan(steerAngle)) / CAR.wheelbase * dt;

  state.vx = sin * vF + cos * vR;
  state.vz = cos * vF - sin * vR;

  state.x += state.vx * dt;
  state.z += state.vz * dt;
  state.wheelSpin += (vF / 0.34) * dt;

  state.speed = Math.hypot(state.vx, state.vz);
  state.vF = vF;
  state.vR = vR;
  return state;
}
