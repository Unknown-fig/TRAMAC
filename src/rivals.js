import * as THREE from "three";
import { createRivalMesh } from "./rival-mesh.js";
import { indexAtDistance, pointAt, wrapDistance } from "./track-math.js";
import { rankStandings } from "./lap-data.js";

// Five AI rivals. Their pace still follows the reference profile, but each car
// carries a small dynamic layer (lateral displacement, yaw kick, damage) so
// the player can actually trade paint with them. The field is stepped inside
// the fixed 120 Hz simulation rather than the render loop, which keeps
// contacts deterministic regardless of frame rate.

export const RIVAL_COUNT = 5;
export const PLAYER_GRID_SLOT = 2;

const NAMES = ["V. KOVAC", "R. TANAKA", "M. DUVAL", "A. SANTOS", "L. FERRAND"];
const TEAMS = ["AURORA", "KESTREL", "MERIDIAN", "VOLT", "HALO"];
const CARS = ["LC25", "GTR-8", "OMNI R", "COUPE S", "GT-4"];
const COLORS = [0x38bdf8, 0xf5c518, 0x39d98a, 0xff7a1a, 0xa78bfa];
const PACES = [1.0, 0.978, 0.955, 0.932, 0.91];

// Grid slots: P1 and P2 ahead of the player, P4 to P6 behind.
const GRID_OFFSET = [6, 3, 0, -4, -8, -12];
const GRID_LANE = [-2.6, 2.6, -2.6, 2.6, -2.6, 2.6];
const AI_SLOTS = [0, 1, 3, 4, 5];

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

export function createRivalField({ scene, track, pace, laps = 3 }) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const rivals = AI_SLOTS.map((slot, index) => {
    const mesh = createRivalMesh(COLORS[index], { ghost: false });
    group.add(mesh.group);
    const totalDistance = laps * track.length + GRID_OFFSET[slot];
    return {
      index,
      slot,
      name: NAMES[index],
      team: TEAMS[index],
      car: CARS[index],
      color: COLORS[index],
      pace: PACES[index],
      offset: GRID_OFFSET[slot],
      baseLane: GRID_LANE[slot],
      lane: GRID_LANE[slot],
      phase: index * 1.7,
      mesh,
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

  // Sync the mesh and cached world pose from the rival's track-space state
  // (s, lane, dynamic offset, yaw kick). Exposed so collisions and tests can
  // move a rival and immediately update its box.
  function place(rival) {
    const point = pointAt(track, rival.s);
    const wobble = Math.sin(rival.distance * 0.021 + rival.phase) * 0.22;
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
    rival.mesh.group.position.set(x, point.y, z);
    rival.mesh.group.rotation.set(
      0,
      heading,
      clamp(-rival.laneVel * 0.006, -0.07, 0.07)
    );
    rival.mesh.setSpin(rival.spin % (Math.PI * 2));
    rival.mesh.setSteer(
      clamp(rival.yawKick * 0.9 - rival.laneVel * 0.018, -0.28, 0.28)
    );
    rival.mesh.setDamage(rival.damage);
    rival.mesh.setHitFlash(rival.hitFlash);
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
      rival.s = rival.offset;
      rival.distance = rival.offset;
      rival.speed = 0;
      rival.spin = 0;
      rival.delay = 0.1 + rival.index * 0.045;
      rival.finished = false;
      rival.finishTime = null;
      rival.lap = 1;
      rival.totalDistance = rival.baseTotalDistance;
      place(rival);
      rival.mesh.setSteer(0);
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
      const target = pace.speeds[index] * rival.pace * damageScale;
      const rate = rival.speed < target ? 9.5 : 26;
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

  function entries() {
    return rivals.map((rival) => ({
      name: rival.name,
      team: rival.team,
      car: rival.car,
      color: rival.color,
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

  function positionOf(playerDistance, playerFinishTime = null) {
    const board = rankStandings([
      { name: "YOU", player: true, distance: playerDistance, finishTime: playerFinishTime },
      ...entries(),
    ]);
    return board.findIndex((entry) => entry.player) + 1;
  }

  // Race results. Rivals that have not crossed the line get a projected time
  // from their remaining distance so the gap column still makes sense.
  function results(elapsed, playerTime, playerDistance) {
    const list = [
      {
        name: "YOU",
        team: "TARMAC",
        car: "",
        color: 0xe10600,
        player: true,
        distance: playerDistance,
        time: playerTime,
        finished: true,
      },
      ...rivals.map((rival) => {
        const finished = rival.finished;
        const remaining = Math.max(0, rival.totalDistance - rival.distance);
        const projected = finished
          ? rival.finishTime
          : elapsed + remaining / Math.max(rival.speed, 20);
        return {
          name: rival.name,
          team: rival.team,
          car: rival.car,
          color: rival.color,
          player: false,
          distance: rival.distance,
          time: projected,
          finished,
        };
      }),
    ];
    list.sort((a, b) => a.time - b.time);
    return list.map((entry, index) => ({ ...entry, position: index + 1 }));
  }

  function setVisible(visible) {
    group.visible = visible;
  }

  function dispose() {
    scene.remove(group);
    for (const rival of rivals) rival.mesh.dispose();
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
    get visible() {
      return group.visible;
    },
  };
}
