// Arcade vehicle model. One rigid body on a flat plane:
// longitudinal force along the heading, lateral grip that decays slip,
// and a bicycle-model yaw rate from the steering angle.
// Runs at a fixed 120 Hz in the browser and in plain Node for tests.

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
  };
}

function approach(current, target, maxDelta) {
  const d = target - current;
  if (d > maxDelta) return current + maxDelta;
  if (d < -maxDelta) return current - maxDelta;
  return target;
}

export function stepCar(
  state,
  input,
  dt,
  surface = SURFACES.road,
  tuning = null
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

  // Analog steering (phone gyro/touch, wheel, stick) is already proportioned
  // by the player, so it sets the wheels directly. Binary keys keep the input
  // ramp: quick to centre, slower to apply lock.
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

  // Longitudinal: engine fades out near top speed.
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

  // Rolling resistance plus quadratic drag. Never flip the sign at rest.
  const resist =
    (CAR.rolling + CAR.drag * vF * vF) * surface.drag * dt;
  if (vF > 0) vF = Math.max(0, vF - resist);
  else if (vF < 0) vF = Math.min(0, vF + resist);

  vF = clamp(vF, -CAR.reverseMax, CAR.maxSpeed);

  // Lateral grip: scrubs slip, but only up to the surface force limit,
  // so sharp high-speed inputs slide instead of snapping to the heading.
  const grip =
    surface.grip * gripScale * (handbrake ? CAR.handbrakeGripScale : 1);
  let dvR = vR * (1 - Math.exp(-grip * dt));
  const cap = surface.maxLat * gripScale * (handbrake ? 0.5 : 1) * dt;
  dvR = clamp(dvR, -cap, cap);
  vR -= dvR;

  // Bicycle model yaw. Sign: input.steer +1 turns right on screen.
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
  return state;
}
