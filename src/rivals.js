import * as THREE from "three";
import { createRivalMesh } from "./rival-mesh.js";
import { indexAtDistance, pointAt } from "./track-math.js";
import { rankStandings } from "./lap-data.js";

// Five simple rivals. They are kinematic: they follow the reference pace
// profile at slightly different commitments and never touch the player's
// physics, which keeps a 6-car grid cheap and predictable on a laptop.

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
    return {
      index,
      slot,
      name: NAMES[index],
      team: TEAMS[index],
      car: CARS[index],
      color: COLORS[index],
      pace: PACES[index],
      offset: GRID_OFFSET[slot],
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
      totalDistance: laps * track.length + GRID_OFFSET[slot],
    };
  });

  function place(rival) {
    const lateral = rival.lane + Math.sin(rival.distance * 0.021 + rival.phase) * 0.22;
    const point = pointAt(track, rival.s);
    rival.mesh.group.position.set(
      point.x + point.tangentZ * lateral,
      point.y,
      point.z - point.tangentX * lateral
    );
    rival.mesh.group.rotation.set(0, point.heading, 0);
    rival.mesh.setSpin(rival.spin % (Math.PI * 2));
  }

  function reset() {
    for (const rival of rivals) {
      rival.s = rival.offset;
      rival.distance = rival.offset;
      rival.speed = 0;
      rival.spin = 0;
      rival.delay = 0.1 + rival.index * 0.045;
      rival.finished = false;
      rival.finishTime = null;
      rival.lap = 1;
      place(rival);
      rival.mesh.setSteer(0);
    }
    group.visible = true;
  }

  function update(dt, elapsed) {
    if (!group.visible) return;
    for (const rival of rivals) {
      if (rival.finished) continue;
      if (elapsed < rival.delay) {
        place(rival);
        continue;
      }
      const index = indexAtDistance(track, rival.s);
      const target = pace.speeds[index] * rival.pace;
      const rate = rival.speed < target ? 9.5 : 26;
      const change = target - rival.speed;
      rival.speed += clamp(change, -rate * dt, rate * dt);
      const step = rival.speed * dt;
      rival.s = (rival.s + step) % track.length;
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
