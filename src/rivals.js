import * as THREE from "three";
import {
  createCarModel,
  preloadCarModel,
  CARS,
  CAR_ORDER,
} from "./car-model.js";
import { indexAtDistance, pointAt, wrapDistance } from "./track-math.js";
import { rankStandings } from "./lap-data.js";
import { WEATHERS } from "./weather.js";
import {
  DEFAULT_DRIVER,
  DEFAULT_HELMET,
  RIVAL_DRIVERS,
  normaliseHelmet,
} from "./characters.js";

// Eleven AI rivals make a twelve-car grid. Every rival drives the official GLB
// body of one of the other eleven garage cars, so the field is built from the
// same real models the player can pick. Pace follows the reference profile
// scaled by the selected difficulty, with a small dynamic layer (lateral
// displacement, yaw kick, damage) so the player can trade paint. The field is
// stepped inside the fixed 120 Hz simulation rather than the render loop,
// which keeps contacts deterministic regardless of frame rate.

export const RIVAL_COUNT = 11;
export const PLAYER_GRID_SLOT = 6;

export const DIFFICULTIES = {
  easy: {
    id: "easy",
    label: "EASY",
    blurb: "Relaxed pace · lighter contact damage",
    paceBase: 0.88,
    paceStep: 0.009,
    accel: 7.5,
    brake: 22,
    launchBase: 0.55,
    launchStep: 0.05,
    wobble: 0.4,
    contactScale: 0.7,
    rivalDamageScale: 0.8,
  },
  moderate: {
    id: "moderate",
    label: "MODERATE",
    blurb: "Balanced pace · standard contact damage",
    paceBase: 0.97,
    paceStep: 0.008,
    accel: 9.5,
    brake: 26,
    launchBase: 0.1,
    launchStep: 0.045,
    wobble: 0.22,
    contactScale: 1,
    rivalDamageScale: 1,
  },
  hard: {
    id: "hard",
    label: "HARD",
    blurb: "Fast, aggressive pace · heavier contact damage",
    paceBase: 1.035,
    paceStep: 0.006,
    accel: 11.2,
    brake: 28,
    launchBase: 0.03,
    launchStep: 0.03,
    wobble: 0.12,
    contactScale: 1.2,
    rivalDamageScale: 1.2,
  },
};

export const DEFAULT_DIFFICULTY = "moderate";

const NAMES = RIVAL_DRIVERS.map((driver) => driver.name);
const TEAMS = RIVAL_DRIVERS.map((driver) => driver.team);
const COLORS = RIVAL_DRIVERS.map((driver) => driver.teamColor);

const DEFAULT_PLAYER_IDENTITY = {
  name: DEFAULT_DRIVER.name,
  team: "TARMAC",
  color: 0xe10600,
  number: DEFAULT_DRIVER.number,
  helmet: normaliseHelmet(DEFAULT_HELMET),
};

// 12-slot grid, P1 at the front. The player starts P7 (slot index 6) on the
// flat of the grid; lanes alternate left/right of the centreline.
const GRID_OFFSET = [24, 20, 16, 12, 8, 4, 0, -4, -8, -12, -16, -20];
const GRID_LANE = [-2.6, 2.6, -2.6, 2.6, -2.6, 2.6, -2.6, 2.6, -2.6, 2.6, -2.6, 2.6];
const AI_SLOTS = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11];

// Spring constants are tuned for a 120 Hz step: a side impact slides a rival
// sideways and then settles it back onto its lane in about a second, while a
// yaw kick snaps the nose and recovers quickly so cars straighten out.
const LATERAL_SPRING = 34;
const LATERAL_DAMP = 9.5;
const YAW_SPRING = 42;
const YAW_DAMP = 11;
const MAX_LANE_OFFSET = 3.2;
const MAX_YAW_KICK = 0.38;
const DAMAGE_PACE_LOSS = 0.38;

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

export const PLAYER_GRID = {
  offset: GRID_OFFSET[PLAYER_GRID_SLOT],
  lane: GRID_LANE[PLAYER_GRID_SLOT],
};

// Warm every rival body's GLB while the player is still in the garage. The
// createCarModel calls later reuse the decoded scenes from the shared cache.
export function preloadRivalModels(playerCarId) {
  return Promise.all(
    CAR_ORDER.filter((id) => id !== playerCarId).map((id) =>
      preloadCarModel(id)
    )
  );
}

function fixedLivery(car) {
  return Boolean(car?.factoryLivery || car?.fixedPaint);
}

export function createRivalField({
  scene,
  track,
  pace,
  laps = 3,
  playerCarId = null,
  difficulty = DEFAULT_DIFFICULTY,
  weather = "clear",
  player = null,
}) {
  const diff = DIFFICULTIES[difficulty] ?? DIFFICULTIES[DEFAULT_DIFFICULTY];
  const playerSource = player && typeof player === "object" ? player : {};
  const playerIdentity = {
    name:
      String(playerSource.name ?? DEFAULT_PLAYER_IDENTITY.name)
        .trim()
        .toUpperCase()
        .slice(0, 14) || DEFAULT_PLAYER_IDENTITY.name,
    team:
      String(playerSource.team ?? DEFAULT_PLAYER_IDENTITY.team)
        .trim()
        .toUpperCase()
        .slice(0, 14) || DEFAULT_PLAYER_IDENTITY.team,
    color:
      playerSource.color === undefined
        ? DEFAULT_PLAYER_IDENTITY.color
        : playerSource.color,
    number:
      Number.isFinite(Number(playerSource.number))
        ? clamp(Math.round(Number(playerSource.number)), 1, 99)
        : DEFAULT_PLAYER_IDENTITY.number,
    helmet: normaliseHelmet(playerSource.helmet ?? DEFAULT_HELMET),
  };
  // AI rivals slow down in poor conditions by the same kind of margin a
  // well-tyred player loses, so wet races stay competitive.
  const conditions = WEATHERS[weather] ?? WEATHERS.clear;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const otherCars = CAR_ORDER.filter((id) => id !== playerCarId);
  const carPool = otherCars.length ? otherCars : CAR_ORDER.slice();

  const rivals = AI_SLOTS.map((slot, index) => {
    const carId = carPool[index % carPool.length];
    const spec = CARS[carId] ?? CARS[CAR_ORDER[0]];
    const driver = RIVAL_DRIVERS[index];
    const color = COLORS[index];
    const model = createCarModel(carId, { castShadows: false });
    if (!fixedLivery(spec)) {
      model.setColors({
        primary: color,
        secondary: spec.colors.secondary,
        accent: spec.colors.accent,
      });
    }
    model.setDriverHelmet(driver.helmet);
    group.add(model.group);

    const totalDistance = laps * track.length + GRID_OFFSET[slot];
    return {
      index,
      slot,
      name: NAMES[index],
      team: TEAMS[index],
      driver,
      driverId: driver.id,
      number: driver.number,
      country: driver.country,
      personality: driver.personality,
      helmet: driver.helmet,
      teamId: driver.teamId,
      car: spec.name,
      carId,
      model,
      color,
      pace: diff.paceBase - diff.paceStep * index,
      offset: GRID_OFFSET[slot],
      baseLane: GRID_LANE[slot],
      lane: GRID_LANE[slot],
      phase: index * 1.13 + 0.4,
      s: 0,
      distance: 0,
      speed: 0,
      spin: 0,
      delay: 0,
      finished: false,
      finishTime: null,
      totalDistance,
      baseTotalDistance: totalDistance,
      // Dynamic contact state.
      laneOffset: 0,
      laneVel: 0,
      yawKick: 0,
      yawVel: 0,
      hitFlash: 0,
      hitCooldown: 0,
      damage: 0,
      // Cached world pose for collision tests and effects.
      x: 0,
      y: 0,
      z: 0,
      heading: 0,
      tx: 0,
      tz: 1,
      vx: 0,
      vz: 0,
    };
  });

  // Sync the official car model and cached world pose from the rival's
  // track-space state (s, lane, dynamic offset, yaw kick). Exposed so
  // collisions and tests can move a rival and immediately update its box.
  function place(rival) {
    const point = pointAt(track, rival.s);
    const wobble =
      Math.sin(rival.distance * 0.021 + rival.phase) * diff.wobble;
    const lateral = rival.lane + wobble + rival.laneOffset;
    const x = point.x + point.tangentZ * lateral;
    const z = point.z - point.tangentX * lateral;
    const heading = point.heading + rival.yawKick;
    rival.tx = point.tangentX;
    rival.tz = point.tangentZ;
    rival.x = x;
    rival.y = point.y;
    rival.z = z;
    rival.heading = heading;
    // Velocity in the local tangent/lateral basis so contact resolution can
    // compare relative closing speeds.
    rival.vx = point.tangentX * rival.speed + point.tangentZ * rival.laneVel;
    rival.vz = point.tangentZ * rival.speed - point.tangentX * rival.laneVel;

    const flash =
      rival.hitFlash > 0
        ? Math.sin(rival.hitFlash * Math.PI * 5) * 0.035 * rival.hitFlash
        : 0;
    const roll = clamp(
      -rival.laneVel * 0.006 + rival.yawKick * 0.22 + flash,
      -0.11,
      0.11
    );
    const pitch = clamp(-Math.abs(rival.yawKick) * 0.18 + rival.damage * 0.015, -0.08, 0.03);
    rival.model.group.position.set(x, point.y, z);
    rival.model.group.rotation.set(pitch, heading, roll);
    rival.model.setSteer(
      clamp(rival.yawKick * 0.9 - rival.laneVel * 0.018, -0.28, 0.28)
    );
    rival.model.spin(rival.spin % (Math.PI * 2));
  }

  function reset() {
    for (const rival of rivals) {
      rival.lane = rival.baseLane;
      rival.laneOffset = 0;
      rival.laneVel = 0;
      rival.yawKick = 0;
      rival.yawVel = 0;
      rival.hitFlash = 0;
      rival.hitCooldown = 0;
      rival.damage = 0;
      rival.s = wrapDistance(rival.offset, track.length);
      rival.distance = rival.offset;
      rival.speed = 0;
      rival.spin = 0;
      rival.delay = diff.launchBase + rival.index * diff.launchStep;
      rival.finished = false;
      rival.finishTime = null;
      rival.lap = 1;
      rival.totalDistance = rival.baseTotalDistance;
      place(rival);
      rival.model.setSteer(0);
      rival.model.spin(0);
    }
    group.visible = true;
  }

  function update(dt, elapsed) {
    if (!group.visible) return;
    for (const rival of rivals) {
      if (rival.hitCooldown > 0) rival.hitCooldown = Math.max(0, rival.hitCooldown - dt);
      if (rival.hitFlash > 0) rival.hitFlash = Math.max(0, rival.hitFlash - dt * 3.4);

      // Lateral spring back to the racing lane and yaw spring back to straight.
      rival.laneVel +=
        (-LATERAL_SPRING * rival.laneOffset - LATERAL_DAMP * rival.laneVel) * dt;
      rival.laneOffset += rival.laneVel * dt;
      if (Math.abs(rival.laneOffset) > MAX_LANE_OFFSET) {
        rival.laneOffset = Math.sign(rival.laneOffset) * MAX_LANE_OFFSET;
        if (rival.laneVel * rival.laneOffset > 0) rival.laneVel = 0;
      }
      rival.yawVel += (-YAW_SPRING * rival.yawKick - YAW_DAMP * rival.yawVel) * dt;
      rival.yawKick += rival.yawVel * dt;
      if (Math.abs(rival.yawKick) > MAX_YAW_KICK) {
        rival.yawKick = Math.sign(rival.yawKick) * MAX_YAW_KICK;
        if (rival.yawVel * rival.yawKick > 0) rival.yawVel = 0;
      }

      if (rival.finished) {
        place(rival);
        continue;
      }
      if (elapsed < rival.delay) {
        place(rival);
        continue;
      }
      const index = indexAtDistance(track, rival.s);
      const damageScale = 1 - DAMAGE_PACE_LOSS * clamp(rival.damage, 0, 1);
      const target =
        pace.speeds[index] * rival.pace * damageScale * conditions.rivalPace;
      const rate = rival.speed < target ? diff.accel : diff.brake;
      const change = target - rival.speed;
      rival.speed += clamp(change, -rate * dt, rate * dt);
      const step = rival.speed * dt;
      rival.s = wrapDistance(rival.s + step, track.length);
      rival.distance += step;
      rival.spin += step / 0.32;
      if (rival.distance >= rival.totalDistance) {
        rival.finished = true;
        rival.finishTime = elapsed;
        rival.distance = rival.totalDistance;
      }
      place(rival);
    }
  }

  function identityOf(rival) {
    return {
      driver: rival.driver,
      driverId: rival.driverId,
      number: rival.number,
      country: rival.country,
      personality: rival.personality,
      helmet: rival.helmet,
      teamId: rival.teamId,
    };
  }

  function entries() {
    return rivals.map((rival) => ({
      name: rival.name,
      team: rival.team,
      ...identityOf(rival),
      car: rival.car,
      carId: rival.carId,
      color: rival.color,
      pace: rival.pace,
      difficulty: diff.id,
      modelStatus: rival.model.status,
      distance: rival.distance,
      finished: rival.finished,
      finishTime: rival.finished ? rival.finishTime : null,
      speed: rival.speed,
      damage: rival.damage,
      x: rival.x,
      z: rival.z,
      heading: rival.heading,
    }));
  }

  function positionOf(playerDistance, playerFinishTime = null, playerRetired = false) {
    const playerEntry = {
      name: playerIdentity.name,
      player: true,
      distance: playerDistance,
      finishTime: playerRetired ? null : playerFinishTime,
      retired: playerRetired,
    };
    const others = entries();
    if (playerRetired) {
      // A retired car is classified behind every rival still in the race.
      const board = [...rankStandings(others), playerEntry];
      return board.findIndex((entry) => entry.player) + 1;
    }
    const board = rankStandings([playerEntry, ...others]);
    return board.findIndex((entry) => entry.player) + 1;
  }

  // Race results. Rivals that have not crossed the line get a projected time
  // from their remaining distance so the gap column still makes sense. A
  // retired player is classified last with `retired: true`.
  function results(elapsed, playerTime, playerDistance, { retired = false } = {}) {
    const rivalEntries = rivals.map((rival) => {
      const finished = rival.finished;
      const remaining = Math.max(0, rival.totalDistance - rival.distance);
      const projected = finished
        ? rival.finishTime
        : elapsed + remaining / Math.max(rival.speed, 20);
      return {
        name: rival.name,
        team: rival.team,
        ...identityOf(rival),
        car: rival.car,
        carId: rival.carId,
        color: rival.color,
        player: false,
        retired: false,
        distance: rival.distance,
        time: projected,
        finished,
      };
    });
    const playerEntry = {
      name: playerIdentity.name,
      team: playerIdentity.team,
      driverId: "player",
      number: playerIdentity.number,
      country: "",
      personality: "Player",
      helmet: playerIdentity.helmet,
      teamId: null,
      car: "",
      color: playerIdentity.color,
      player: true,
      retired,
      distance: playerDistance,
      time: retired ? Number.POSITIVE_INFINITY : playerTime,
      finished: !retired,
    };
    let list;
    if (retired) {
      rivalEntries.sort((a, b) => a.time - b.time);
      list = [...rivalEntries, playerEntry];
    } else {
      list = [...rivalEntries, playerEntry].sort((a, b) => a.time - b.time);
    }
    return list.map((entry, index) => ({ ...entry, position: index + 1 }));
  }

  function setVisible(visible) {
    group.visible = visible;
  }

  function dispose() {
    scene.remove(group);
    for (const rival of rivals) rival.model.dispose();
    group.clear();
  }

  return {
    group,
    rivals,
    place,
    reset,
    update,
    entries,
    positionOf,
    results,
    setVisible,
    dispose,
    trackId: track.id,
    playerCarId,
    difficulty: diff.id,
    weather: conditions.id,
    player: playerIdentity,
    get visible() {
      return group.visible;
    },
  };
}
