import { createCarState, stepCar, SURFACES, CAR } from "../src/car-physics.js";

const DT = 1 / 120;
const run = (state, input, surface, seconds) => {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i += 1) stepCar(state, input, DT, surface);
  return state;
};

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  if (!ok) failures += 1;
}

// Straight-line acceleration.
let car = createCarState();
run(car, { throttle: 1, steer: 0 }, SURFACES.road, 5);
const kmh5 = car.speed * 3.6;
check("5 s full throttle above 130 km/h", kmh5 > 130, `${kmh5.toFixed(1)} km/h`);

// Top speed.
car = createCarState();
run(car, { throttle: 1 }, SURFACES.road, 40);
const kmhTop = car.speed * 3.6;
check("top speed between 240 and 275 km/h", kmhTop > 240 && kmhTop < 275, `${kmhTop.toFixed(1)} km/h`);

// Braking.
car = createCarState();
run(car, { throttle: 1 }, SURFACES.road, 8);
const before = car.speed;
run(car, { brake: 1 }, SURFACES.road, 4);
check("brakes shed speed", car.speed < before * 0.35, `${(before * 3.6).toFixed(0)} to ${(car.speed * 3.6).toFixed(0)} km/h`);

// Steering turns the car.
car = createCarState();
run(car, { throttle: 1, steer: 1 }, SURFACES.road, 3);
check("steer right rotates heading negative", car.heading < -0.2, `heading ${car.heading.toFixed(2)} rad`);

// Analog steering (gyro, stick, wheel) lands on the wheels at once; keyboard
// input keeps the input ramp.
const analogCar = createCarState();
stepCar(analogCar, { steer: 1, steerAnalog: true }, DT, SURFACES.road);
const keyedCar = createCarState();
stepCar(keyedCar, { steer: 1 }, DT, SURFACES.road);
check(
  "analog steering applies immediately and keys keep the ramp",
  analogCar.steer === 1 && keyedCar.steer > 0 && keyedCar.steer < 0.1,
  `analog ${analogCar.steer} key ${keyedCar.steer.toFixed(3)}`
);

// Lateral slip stays bounded at speed.
car = createCarState();
run(car, { throttle: 1 }, SURFACES.road, 12);
run(car, { throttle: 1, steer: 1 }, SURFACES.road, 2);
check("slip stays under 30 m/s at speed", Math.abs(car.vR) < 30, `vR ${car.vR.toFixed(2)} m/s`);

// Grass is slower than asphalt.
const road = run(createCarState(), { throttle: 1 }, SURFACES.road, 6);
const grass = run(createCarState(), { throttle: 1 }, SURFACES.grass, 6);
check("grass reduces speed", grass.speed < road.speed * 0.75, `${(grass.speed * 3.6).toFixed(0)} vs ${(road.speed * 3.6).toFixed(0)} km/h`);

// Reverse from standstill.
car = createCarState();
run(car, { brake: 1 }, SURFACES.road, 3);
check("reverse works and is capped", car.vF < -1 && car.vF >= -CAR.reverseMax, `${(car.vF * 3.6).toFixed(1)} km/h`);

// Turning radius near 100 km/h.
car = createCarState();
let guard = 0;
while (car.speed * 3.6 < 100 && guard < 1200) {
  stepCar(car, { throttle: 1 }, DT, SURFACES.road);
  guard += 1;
}
const v = car.speed;
const h0 = car.heading;
run(car, { throttle: 1, steer: 1 }, SURFACES.road, 0.7);
const yawRate = (car.heading - h0) / 0.7;
const radius = Math.abs(v / yawRate);
check("100 km/h turn radius between 45 and 130 m", radius > 45 && radius < 130, `${radius.toFixed(0)} m at ${(v * 3.6).toFixed(0)} km/h`);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
