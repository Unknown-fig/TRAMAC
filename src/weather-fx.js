import * as THREE from "three";

// Rain streaks that follow the camera. A single LineSegments draw call keeps
// the cost tiny even under software rendering; only the active drops are
// submitted via drawRange, and the whole effect hides itself when it is dry.

const MAX_STREAKS = 1100;
const BOX_X = 34;
const BOX_Z = 34;
const BOX_Y = 40;

export function createWeatherFx(scene) {
  const positions = new Float32Array(MAX_STREAKS * 6);
  const drops = [];
  for (let i = 0; i < MAX_STREAKS; i += 1) {
    drops.push({
      x: (Math.random() * 2 - 1) * BOX_X,
      y: Math.random() * BOX_Y,
      z: (Math.random() * 2 - 1) * BOX_Z,
      speed: 30 + Math.random() * 22,
      len: 1.15 + Math.random() * 1.5,
    });
  }

  const geometry = new THREE.BufferGeometry();
  const positionAttr = new THREE.BufferAttribute(positions, 3);
  positionAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", positionAttr);
  geometry.setDrawRange(0, 0);

  const material = new THREE.LineBasicMaterial({
    color: 0xcfe2f4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: true,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.visible = false;
  lines.renderOrder = 4;
  scene.add(lines);

  let intensity = 0;
  let activeCount = 0;

  function setWeather(weatherId) {
    // Accept either a weather id or a full weather object.
    const weather =
      typeof weatherId === "string"
        ? { rain: weatherId === "heavy_rain" ? 1 : weatherId === "light_rain" ? 0.45 : 0 }
        : weatherId;
    intensity = Math.max(0, Math.min(1, weather?.rain ?? 0));
    activeCount = Math.round(MAX_STREAKS * intensity);
    const visible = activeCount > 0;
    lines.visible = visible;
    if (visible) {
      material.opacity = 0.3 + intensity * 0.26;
      geometry.setDrawRange(0, activeCount * 2);
    } else {
      material.opacity = 0;
      geometry.setDrawRange(0, 0);
    }
  }

  function update(dt, focus) {
    if (!lines.visible || !focus) return;
    const step = Math.min(dt, 0.05);
    const windX = 5.5 + intensity * 3.5;
    const windZ = 1.4;
    const slantX = windX * 0.03 * (0.7 + intensity * 0.5);
    const slantZ = windZ * 0.03;
    const speedFactor = 0.65 + intensity * 0.55;
    const lenFactor = 0.7 + intensity * 0.6;
    const fx = focus.x;
    const fy = focus.y;
    const fz = focus.z;
    for (let i = 0; i < activeCount; i += 1) {
      const d = drops[i];
      d.y -= d.speed * speedFactor * step;
      d.x += windX * step;
      d.z += windZ * step;
      if (d.y < -2) {
        d.y += BOX_Y + 4;
        d.x = (Math.random() * 2 - 1) * BOX_X;
        d.z = (Math.random() * 2 - 1) * BOX_Z;
      }
      if (d.x > BOX_X) d.x -= BOX_X * 2;
      if (d.z > BOX_Z) d.z -= BOX_Z * 2;
      const o = i * 6;
      const x = fx + d.x;
      const y = fy + d.y;
      const z = fz + d.z;
      const len = d.len * lenFactor;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z;
      positions[o + 3] = x - slantX * len;
      positions[o + 4] = y + len;
      positions[o + 5] = z - slantZ * len;
    }
    positionAttr.needsUpdate = true;
  }

  function dispose() {
    scene.remove(lines);
    geometry.dispose();
    material.dispose();
  }

  return {
    lines,
    setWeather,
    update,
    dispose,
    get intensity() {
      return intensity;
    },
    get count() {
      return activeCount;
    },
    get visible() {
      return lines.visible;
    },
  };
}
