import * as THREE from "three";

// Pooled, allocation-free impact effects: welding sparks, dark smoke puffs and
// a brief orange flash at the contact point. Everything is plain geometry so
// the scene stays cheap enough to run alongside five rival cars.

const SPARK_COUNT = 110;
const SPARK_GRAVITY = 17;
const SMOKE_COUNT = 34;

const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);

export function createImpactEffects(scene) {
  // ---------------------------------------------------------------- sparks
  const sparkPositions = new Float32Array(SPARK_COUNT * 3);
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    sparkPositions[i * 3 + 1] = -1000;
  }
  const sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(sparkPositions, 3)
  );
  const sparkMaterial = new THREE.PointsMaterial({
    color: 0xffc24a,
    size: 0.24,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const sparkPoints = new THREE.Points(sparkGeometry, sparkMaterial);
  sparkPoints.frustumCulled = false;
  sparkPoints.renderOrder = 5;
  scene.add(sparkPoints);

  const sparks = Array.from({ length: SPARK_COUNT }, () => ({
    life: 0,
    maxLife: 1,
    x: 0,
    y: -1000,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  }));
  let sparkCursor = 0;

  // ----------------------------------------------------------------- smoke
  const smokeGeometry = new THREE.IcosahedronGeometry(0.5, 1);
  const smoke = Array.from({ length: SMOKE_COUNT }, () => {
    const material = new THREE.MeshBasicMaterial({
      color: 0x2f3136,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(smokeGeometry, material);
    mesh.visible = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
    return {
      mesh,
      material,
      life: 0,
      maxLife: 1,
      size: 0.6,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      roll: 0,
    };
  });
  let smokeCursor = 0;

  // ----------------------------------------------------------------- flash
  const flash = new THREE.PointLight(0xffaa55, 0, 16, 2);
  flash.position.set(0, -100, 0);
  scene.add(flash);
  let flashPower = 0;

  function spawnSpark(x, y, z, nx, nz, intensity) {
    const burst = 0.55 + intensity;
    for (let i = 0; i < Math.round(8 + 22 * intensity); i += 1) {
      const index = sparkCursor;
      sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
      const p = sparks[index];
      const spread = (Math.random() - 0.5) * 2;
      const lift = 0.6 + Math.random() * 1.7;
      const push = (2.5 + Math.random() * 9) * burst;
      p.x = x + (Math.random() - 0.5) * 0.5;
      p.y = y + Math.random() * 0.35;
      p.z = z + (Math.random() - 0.5) * 0.5;
      p.vx = (nx + spread * 0.8) * push;
      p.vz = (nz + spread * 0.8) * push;
      p.vy = lift * (2.2 + intensity * 4.5) + Math.random() * 3;
      p.maxLife = 0.28 + Math.random() * 0.45;
      p.life = p.maxLife;
    }
  }

  function spawnSmokePuff(x, y, z, { size = 0.6, life = 1.1, rise = 1.2, vx = 0, vz = 0, shade = 0x383a40 } = {}) {
    const index = smokeCursor;
    smokeCursor = (smokeCursor + 1) % SMOKE_COUNT;
    const puff = smoke[index];
    puff.life = life;
    puff.maxLife = life;
    puff.size = size;
    puff.vx = vx + (Math.random() - 0.5) * 0.8;
    puff.vz = vz + (Math.random() - 0.5) * 0.8;
    puff.vy = rise * (0.7 + Math.random() * 0.6);
    puff.spin = (Math.random() - 0.5) * 2.4;
    puff.roll = Math.random() * Math.PI * 2;
    puff.material.color.setHex(shade);
    puff.mesh.position.set(
      x + (Math.random() - 0.5) * 0.45,
      y + Math.random() * 0.25,
      z + (Math.random() - 0.5) * 0.45
    );
    puff.mesh.scale.setScalar(size * 0.55);
    puff.material.opacity = 0.55;
    puff.mesh.visible = true;
  }

  function clash({ x, y, z, nx = 0, nz = 0, intensity = 0.6 }) {
    const amount = clamp01(intensity);
    spawnSpark(x, y, z, nx, nz, amount);
    const puffs = 2 + Math.round(amount * 4);
    for (let i = 0; i < puffs; i += 1) {
      spawnSmokePuff(x, y - 0.15, z, {
        size: 0.45 + amount * 0.45,
        life: 0.8 + Math.random() * 0.6,
        rise: 1.4 + amount,
        vx: nx * 2.8,
        vz: nz * 2.8,
        shade: 0x2a2c30,
      });
    }
    flash.position.set(x, y + 0.25, z);
    flashPower = Math.max(flashPower, 3 + amount * 15);
  }

  function damageSmoke(x, y, z, severity = 0.4) {
    const amount = clamp01(severity);
    spawnSmokePuff(x, y, z, {
      size: 0.34 + amount * 0.42,
      life: 0.7 + amount * 0.55,
      rise: 1.1 + amount * 0.9,
      shade: amount > 0.65 ? 0x17181b : 0x34363c,
    });
  }

  let liveSparks = 0;
  let liveSmoke = 0;

  function step(dt) {
    liveSparks = 0;
    for (let i = 0; i < SPARK_COUNT; i += 1) {
      const p = sparks[i];
      if (p.life > 0) {
        p.life -= dt;
        if (p.life > 0) {
          liveSparks += 1;
          p.vy -= SPARK_GRAVITY * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          if (p.y < 0.04) {
            p.y = 0.04;
            p.vy *= -0.32;
            p.vx *= 0.62;
            p.vz *= 0.62;
          }
        } else {
          p.y = -1000;
        }
      }
      sparkPositions[i * 3] = p.life > 0 ? p.x : 0;
      sparkPositions[i * 3 + 1] = p.life > 0 ? p.y : -1000;
      sparkPositions[i * 3 + 2] = p.life > 0 ? p.z : 0;
    }
    sparkGeometry.attributes.position.needsUpdate = true;

    liveSmoke = 0;
    for (const puff of smoke) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      if (puff.life <= 0) {
        puff.mesh.visible = false;
        continue;
      }
      liveSmoke += 1;
      const t = 1 - puff.life / puff.maxLife;
      const drag = Math.exp(-1.9 * dt);
      puff.vx *= drag;
      puff.vz *= drag;
      puff.vy *= Math.exp(-0.5 * dt);
      puff.mesh.position.x += puff.vx * dt;
      puff.mesh.position.y += puff.vy * dt;
      puff.mesh.position.z += puff.vz * dt;
      puff.mesh.scale.setScalar(puff.size * (0.55 + t * 2.15));
      puff.roll += puff.spin * dt;
      puff.mesh.rotation.set(puff.roll, puff.roll * 0.7, 0);
      puff.material.opacity = 0.5 * (1 - t) * (1 - t);
    }

    if (flashPower > 0.05) {
      flash.intensity = flashPower;
      flashPower *= Math.exp(-17 * dt);
    } else {
      flashPower = 0;
      flash.intensity = 0;
    }
    return { sparks: liveSparks, smoke: liveSmoke };
  }

  function reset() {
    for (let i = 0; i < sparks.length; i += 1) {
      const p = sparks[i];
      p.life = 0;
      p.y = -1000;
      sparkPositions[i * 3] = 0;
      sparkPositions[i * 3 + 1] = -1000;
      sparkPositions[i * 3 + 2] = 0;
    }
    for (const puff of smoke) {
      puff.life = 0;
      puff.mesh.visible = false;
      puff.material.opacity = 0;
    }
    flashPower = 0;
    flash.intensity = 0;
    liveSparks = 0;
    liveSmoke = 0;
    sparkGeometry.attributes.position.needsUpdate = true;
  }

  return {
    clash,
    damageSmoke,
    update(dt) {
      step(dt);
      return { sparks: liveSparks, smoke: liveSmoke };
    },
    reset,
    get activeSparks() {
      return liveSparks;
    },
    get activeSmoke() {
      return liveSmoke;
    },
  };
}
