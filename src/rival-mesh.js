import * as THREE from "three";

// Lightweight stand-in car for AI rivals and the ghost. The player's GLB is
// detailed and cached; five extra copies would be heavy, so rivals share a
// handful of boxes and one set of geometries.

const geo = {
  body: new THREE.BoxGeometry(1.5, 0.34, 3.2),
  nose: new THREE.BoxGeometry(0.86, 0.2, 1.2),
  cockpit: new THREE.BoxGeometry(0.62, 0.3, 0.9),
  pod: new THREE.BoxGeometry(0.28, 0.24, 1.25),
  wing: new THREE.BoxGeometry(1.5, 0.06, 0.4),
  frontWing: new THREE.BoxGeometry(1.66, 0.05, 0.38),
  plate: new THREE.BoxGeometry(0.05, 0.26, 0.4),
  wheel: new THREE.CylinderGeometry(0.32, 0.32, 0.26, 16),
  hub: new THREE.CylinderGeometry(0.15, 0.15, 0.27, 10),
};

const GRID = [
  { x: -0.82, z: 1.15, front: true },
  { x: 0.82, z: 1.15, front: true },
  { x: -0.82, z: -1.12, front: false },
  { x: 0.82, z: -1.12, front: false },
];

export function createRivalMesh(color = 0xe10600, { ghost = false } = {}) {
  const group = new THREE.Group();
  group.rotation.order = "YXZ";

  const bodyMat = ghost
    ? new THREE.MeshBasicMaterial({
        color: 0x62dcff,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        toneMapped: false,
      })
    : new THREE.MeshStandardMaterial({
        color,
        metalness: 0.45,
        roughness: 0.38,
      });
  const accentMat = ghost
    ? bodyMat
    : new THREE.MeshStandardMaterial({ color: 0xf1f0ea, metalness: 0.3, roughness: 0.4 });
  const darkMat = ghost
    ? bodyMat
    : new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.5, roughness: 0.55 });
  const tireMat = ghost
    ? bodyMat
    : new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.95 });

  const materials = [bodyMat, accentMat, darkMat, tireMat];
  const baseBodyColor = new THREE.Color(color);
  const baseAccentColor = new THREE.Color(0xf1f0ea);
  const scorchColor = new THREE.Color(0x1c1d20);
  const accentScorch = new THREE.Color(0x505153);
  let lastDamage = -1;
  let lastFlash = -1;

  function mesh(geometry, material, x, y, z) {
    const item = new THREE.Mesh(geometry, material);
    item.position.set(x, y, z);
    if (!ghost) {
      item.castShadow = true;
      item.receiveShadow = true;
    }
    group.add(item);
    return item;
  }

  mesh(geo.body, bodyMat, 0, 0.42, 0);
  mesh(geo.nose, bodyMat, 0, 0.35, 1.95);
  mesh(geo.cockpit, darkMat, 0, 0.64, -0.18);
  mesh(geo.pod, bodyMat, -0.73, 0.42, -0.28);
  mesh(geo.pod, bodyMat, 0.73, 0.42, -0.28);
  mesh(geo.wing, bodyMat, 0, 0.94, -1.68);
  mesh(geo.plate, accentMat, -0.75, 0.82, -1.68);
  mesh(geo.plate, accentMat, 0.75, 0.82, -1.68);
  mesh(geo.frontWing, darkMat, 0, 0.23, 2.42);
  mesh(geo.plate, accentMat, -0.83, 0.3, 2.42);
  mesh(geo.plate, accentMat, 0.83, 0.3, 2.42);

  const wheels = [];
  for (const slot of GRID) {
    const pivot = new THREE.Group();
    pivot.position.set(slot.x, 0.32, slot.z);
    const spin = new THREE.Group();
    pivot.add(spin);
    const tire = new THREE.Mesh(geo.wheel, tireMat);
    tire.rotation.z = Math.PI / 2;
    spin.add(tire);
    const hub = new THREE.Mesh(geo.hub, ghost ? bodyMat : accentMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.x = slot.x < 0 ? -0.01 : 0.01;
    spin.add(hub);
    group.add(pivot);
    wheels.push({ pivot, spin, front: slot.front });
  }

  return {
    group,
    setSpin(angle) {
      for (const wheel of wheels) wheel.spin.rotation.x = angle;
    },
    setSteer(angle) {
      for (const wheel of wheels) {
        if (wheel.front) wheel.pivot.rotation.y = angle;
      }
    },
    setOpacity(value) {
      if (!ghost) return;
      bodyMat.opacity = Math.max(0.08, Math.min(0.6, value));
    },
    // Mechanical wear: dented panels read as darkened, matte paint and scuffed
    // accent plates. Kept cheap because the field calls it every physics step.
    setDamage(amount) {
      if (ghost) return;
      const value = Math.max(0, Math.min(1, Number(amount) || 0));
      if (Math.abs(value - lastDamage) < 0.002) return;
      lastDamage = value;
      const wear = value * 0.78;
      bodyMat.color.copy(baseBodyColor).lerp(scorchColor, wear);
      accentMat.color.copy(baseAccentColor).lerp(accentScorch, wear);
      bodyMat.roughness = 0.38 + value * 0.44;
      bodyMat.metalness = 0.45 - value * 0.28;
      accentMat.roughness = 0.4 + value * 0.4;
      accentMat.metalness = 0.3 - value * 0.2;
    },
    setHitFlash(amount) {
      if (ghost) return;
      const value = Math.max(0, Math.min(1, Number(amount) || 0));
      if (Math.abs(value - lastFlash) < 0.01) return;
      lastFlash = value;
      const glow = value * value * 0.9;
      bodyMat.emissive.setRGB(glow, glow * 0.26, glow * 0.05);
      accentMat.emissive.setRGB(glow * 0.65, glow * 0.17, glow * 0.04);
    },
    dispose() {
      for (const material of materials) material.dispose();
    },
  };
}
