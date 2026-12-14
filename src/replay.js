// Session replay buffer. Records a light pose sample at a fixed rate while the
// car is moving and interpolates between samples during playback. Pure data so
// the Node suite can exercise it without a renderer.

export const REPLAY_RATE = 10; // Hz
export const REPLAY_LIMIT = 240; // seconds

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  let delta = (b - a) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

export function createReplayBuffer({ hz = REPLAY_RATE, limit = REPLAY_LIMIT } = {}) {
  const step = 1 / hz;
  let frames = [];
  let clock = 0;
  let lastSample = -Infinity;

  function reset() {
    frames = [];
    clock = 0;
    lastSample = -Infinity;
  }

  function record(dt, pose) {
    clock += Math.max(0, dt);
    if (clock > limit) return false;
    if (clock - lastSample < step - 1e-9) return false;
    lastSample = clock;
    frames.push({
      t: clock,
      x: pose.x,
      y: pose.y,
      z: pose.z,
      heading: pose.heading,
      pitch: pose.pitch ?? 0,
      steer: pose.steer ?? 0,
      speed: pose.speed ?? 0,
    });
    return true;
  }

  function poseAt(time) {
    if (!frames.length) return null;
    if (time <= frames[0].t) return { ...frames[0] };
    const last = frames[frames.length - 1];
    if (time >= last.t) return { ...last };

    let lo = 0;
    let hi = frames.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= time) lo = mid;
      else hi = mid;
    }
    const a = frames[lo];
    const b = frames[hi];
    const span = b.t - a.t;
    const t = span > 1e-6 ? (time - a.t) / span : 0;
    return {
      t: time,
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      z: lerp(a.z, b.z, t),
      heading: lerpAngle(a.heading, b.heading, t),
      pitch: lerp(a.pitch, b.pitch, t),
      steer: lerp(a.steer, b.steer, t),
      speed: lerp(a.speed, b.speed, t),
    };
  }

  return {
    reset,
    record,
    poseAt,
    get frames() {
      return frames;
    },
    get duration() {
      return frames.length ? frames[frames.length - 1].t : 0;
    },
    get empty() {
      return frames.length < 2;
    },
  };
}
