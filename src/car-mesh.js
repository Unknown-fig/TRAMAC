import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { DEFAULT_HELMET, HELMET_VISORS, normaliseHelmet } from "./characters.js";

function numberTexture(number) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = "#f4f3ef";
  g.beginPath();
  g.arc(64, 64, 56, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#141518";
  g.font = "bold 80px 'Chakra Petch', Arial";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(number, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function stripeTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#f2f1ec";
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = "#d0122b";
  g.fillRect(0, 24, 256, 16);
  g.fillStyle = "#15171a";
  g.fillRect(0, 58, 256, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCarMesh() {
  const group = new THREE.Group();

  const body = new THREE.MeshPhysicalMaterial({
    color: 0xd0122b,
    metalness: 0.5,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  });
  const white = new THREE.MeshPhysicalMaterial({
    color: 0xf1f0ea,
    metalness: 0.25,
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.18,
  });
  const carbon = new THREE.MeshStandardMaterial({
    color: 0x15171a,
    metalness: 0.45,
    roughness: 0.52,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x0c0d0f,
    metalness: 0.2,
    roughness: 0.8,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0d0e10,
    roughness: 0.95,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xc3c8ce,
    metalness: 0.95,
    roughness: 0.22,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x3b3d41,
    metalness: 0.75,
    roughness: 0.38,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: DEFAULT_HELMET.paint,
    metalness: 0.3,
    roughness: 0.28,
    clearcoat: 1,
  });
  const helmetStripeMat = new THREE.MeshPhysicalMaterial({
    color: DEFAULT_HELMET.secondary,
    metalness: 0.25,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.16,
  });
  const helmetAccentMat = new THREE.MeshPhysicalMaterial({
    color: DEFAULT_HELMET.accent,
    metalness: 0.4,
    roughness: 0.38,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: HELMET_VISORS.smoke.color,
    metalness: 0.65,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });

  function rbox(w, h, d, radius, material, x, y, z, parent = group) {
    const mesh = new THREE.Mesh(
      new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, Math.min(w, h, d) / 2 - 0.001)),
      material
    );
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function box(w, h, d, material, x, y, z, parent = group) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function strut(ax, ay, az, bx, by, bz, radius = 0.018, material = carbon) {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, len, 6),
      material
    );
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    group.add(mesh);
    return mesh;
  }

  // Floor, plank and main tub.
  rbox(1.46, 0.05, 4.55, 0.02, carbon, 0, 0.115, 0.02);
  box(0.3, 0.03, 3.6, dark, 0, 0.085, 0.15);
  rbox(0.92, 0.32, 2.2, 0.11, body, 0, 0.38, -0.14);
  rbox(0.8, 0.2, 0.75, 0.08, body, 0, 0.47, 0.82);

  // Nose, tapering toward the front wing.
  rbox(0.5, 0.21, 0.9, 0.07, body, 0, 0.355, 1.38);
  rbox(0.34, 0.155, 0.85, 0.05, body, 0, 0.335, 2.08);
  rbox(0.2, 0.1, 0.5, 0.035, body, 0, 0.325, 2.66);

  // White nose stripe.
  box(0.11, 0.012, 0.95, white, 0, 0.466, 1.36);
  box(0.085, 0.012, 0.85, white, 0, 0.418, 2.08);
  box(0.055, 0.01, 0.5, white, 0, 0.378, 2.66);

  // Front wing: main plane, flap, endplates and pylons.
  const fw = box(1.98, 0.04, 0.52, carbon, 0, 0.115, 2.78);
  const fwFlap = box(1.9, 0.03, 0.3, body, 0, 0.2, 2.9);
  fwFlap.rotation.x = 0.16;
  box(0.055, 0.3, 0.68, white, -1.0, 0.24, 2.8);
  box(0.055, 0.3, 0.68, white, 1.0, 0.24, 2.8);
  box(0.06, 0.18, 0.36, carbon, -0.2, 0.19, 2.62);
  box(0.06, 0.18, 0.36, carbon, 0.2, 0.19, 2.62);
  fw.castShadow = true;

  // Cockpit opening, headrest and halo.
  rbox(0.54, 0.16, 0.85, 0.07, dark, 0, 0.575, 0.1);
  rbox(0.15, 0.22, 0.72, 0.05, body, -0.35, 0.6, 0.0);
  rbox(0.15, 0.22, 0.72, 0.05, body, 0.35, 0.6, 0.0);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.44, 0.032, 8, 40),
    carbon
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(0, 0.81, 0.08);
  group.add(halo);
  const haloPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.032, 0.4, 8),
    carbon
  );
  haloPillar.position.set(0, 0.68, 0.48);
  haloPillar.rotation.x = 0.32;
  group.add(haloPillar);

  // Driver: shoulders, helmet, visor. The head group is hidden from the
  // cockpit camera so it can sit at eye height without clipping.
  rbox(0.4, 0.2, 0.34, 0.06, carbon, 0, 0.66, -0.08);
  const driverHead = new THREE.Group();
  group.add(driverHead);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.155, 20, 16), helmetMat);
  helmet.position.set(0, 0.79, 0.02);
  helmet.scale.set(0.92, 1, 1.02);
  driverHead.add(helmet);
  rbox(0.25, 0.105, 0.06, 0.03, helmetAccentMat, 0, 0.8, 0.15, driverHead);
  rbox(0.21, 0.07, 0.02, 0.012, visorMat, 0, 0.8, 0.183, driverHead);
  const helmetStripe = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.014, 6, 20, Math.PI),
    helmetStripeMat
  );
  helmetStripe.rotation.y = Math.PI / 2;
  helmetStripe.rotation.z = Math.PI / 2;
  helmetStripe.position.set(0, 0.8, 0.02);
  driverHead.add(helmetStripe);

  function setDriverHelmet(helmet) {
    const spec = normaliseHelmet(helmet);
    helmetMat.color.setHex(spec.paint);
    helmetStripeMat.color.setHex(spec.secondary);
    helmetAccentMat.color.setHex(spec.accent);
    const visor = HELMET_VISORS[spec.visor] ?? HELMET_VISORS.smoke;
    visorMat.color.setHex(visor.color);
    helmetStripe.visible = spec.pattern !== "solid";
  }
  setDriverHelmet(DEFAULT_HELMET);

  // Steering wheel, angled toward the driver.
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 0.68, 0.42);
  wheelGroup.rotation.x = -0.38;
  const swBody = new THREE.Mesh(
    new RoundedBoxGeometry(0.3, 0.1, 0.06, 2, 0.02),
    carbon
  );
  wheelGroup.add(swBody);
  const swScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.11, 0.045),
    new THREE.MeshBasicMaterial({ color: 0x4cc2ff })
  );
  swScreen.position.set(0, 0.005, 0.033);
  wheelGroup.add(swScreen);
  for (const side of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.12, 8), dark);
    grip.rotation.z = Math.PI / 2;
    grip.position.set(side * 0.16, 0, 0);
    wheelGroup.add(grip);
  }
  group.add(wheelGroup);
  strut(-0.19, 0.66, 0.05, -0.12, 0.67, 0.39, 0.02, dark);
  strut(0.19, 0.66, 0.05, 0.12, 0.67, 0.39, 0.02, dark);

  // Airbox and engine cover.
  rbox(0.37, 0.44, 0.55, 0.09, body, 0, 0.85, -0.38);
  rbox(0.23, 0.24, 0.12, 0.04, dark, 0, 0.89, -0.12);
  rbox(0.5, 0.34, 1.4, 0.1, body, 0, 0.59, -1.18);
  rbox(0.34, 0.2, 0.62, 0.05, body, 0, 0.53, -1.98);
  box(0.11, 0.014, 1.42, white, 0, 0.772, -1.17);
  box(0.075, 0.012, 0.58, white, 0, 0.64, -1.99);

  // Shark fin.
  const fin = box(0.025, 0.34, 1.5, body, 0, 0.86, -1.18);
  fin.rotation.x = -0.05;
  box(0.03, 0.05, 1.46, white, 0, 1.0, -1.17);

  // Sidepods with dark intakes and white top edges.
  for (const side of [-1, 1]) {
    rbox(0.4, 0.34, 1.55, 0.11, body, side * 0.61, 0.41, -0.42);
    rbox(0.29, 0.2, 0.08, 0.03, dark, side * 0.61, 0.44, 0.38);
    box(0.02, 0.012, 1.35, white, side * 0.81, 0.585, -0.42);
    // Mirror and stalk.
    strut(side * 0.42, 0.68, 0.42, side * 0.56, 0.76, 0.5, 0.014, carbon);
    rbox(0.17, 0.08, 0.11, 0.03, body, side * 0.58, 0.77, 0.52);
  }

  // Rear wing assembly.
  const rwMain = box(1.58, 0.045, 0.64, body, 0, 1.16, -2.52);
  rwMain.rotation.x = -0.14;
  const rwFlap = box(1.52, 0.035, 0.32, white, 0, 1.31, -2.42);
  rwFlap.rotation.x = -0.24;
  box(0.055, 0.54, 0.82, white, -0.79, 1.02, -2.54);
  box(0.055, 0.54, 0.82, white, 0.79, 1.02, -2.54);
  box(0.07, 0.38, 0.18, carbon, -0.3, 0.94, -2.48);
  box(0.07, 0.38, 0.18, carbon, 0.3, 0.94, -2.48);
  const beam = box(1.24, 0.035, 0.24, carbon, 0, 0.68, -2.46);
  beam.rotation.x = -0.2;
  box(0.16, 0.1, 0.22, dark, 0, 1.24, -2.5);

  // Diffuser.
  box(1.1, 0.04, 0.62, carbon, 0, 0.16, -2.18);
  box(1.2, 0.18, 0.04, carbon, 0, 0.22, -2.4);
  for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const vane = box(0.025, 0.16, 0.5, carbon, x, 0.2, -2.15);
    vane.rotation.z = 0.08;
  }

  // Suspension arms.
  const wheelX = 0.84;
  for (const side of [-1, 1]) {
    const sx = side * 0.35;
    const wx = side * wheelX;
    strut(sx, 0.28, 1.32, wx, 0.33, 1.52);
    strut(sx, 0.56, 1.42, wx, 0.34, 1.52);
    strut(sx, 0.3, 1.7, wx, 0.33, 1.55);
    strut(side * 0.3, 0.28, -1.35, side * 0.86, 0.36, -1.6);
    strut(side * 0.3, 0.55, -1.25, side * 0.86, 0.37, -1.6);
    strut(side * 0.3, 0.3, -1.85, side * 0.86, 0.36, -1.62);
  }

  // Wheels.
  function wheel(x, z, width, radius, isFront) {
    const pivot = new THREE.Group();
    pivot.position.set(x, radius, z);
    const spin = new THREE.Group();
    pivot.add(spin);

    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, width, 26),
      tireMat
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spin.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.012, 20),
      rimMat
    );
    rim.rotation.z = Math.PI / 2;
    spin.add(rim);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.03, 12),
      body
    );
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width + 0.02, 18),
      brakeMat
    );
    disc.rotation.z = Math.PI / 2;
    spin.add(disc);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.84, 0.012, 5, 32),
      white
    );
    ring.rotation.y = Math.PI / 2;
    spin.add(ring);

    // Brake duct.
    const duct = rbox(
      0.1,
      radius * 0.7,
      radius * 0.95,
      0.02,
      carbon,
      x + (isFront ? Math.sign(x) * -0.02 : Math.sign(x) * 0.14),
      radius * 0.62,
      z,
      group
    );
    duct.rotation.z = 0.1;

    group.add(pivot);
    return { pivot, spin };
  }

  const frontLeft = wheel(-wheelX, 1.52, 0.32, 0.35, true);
  const frontRight = wheel(wheelX, 1.52, 0.32, 0.35, true);
  const rearLeft = wheel(-wheelX - 0.03, -1.6, 0.4, 0.39, false);
  const rearRight = wheel(wheelX + 0.03, -1.6, 0.4, 0.39, false);

  // Race numbers on the nose and engine cover.
  const numberMat = new THREE.MeshBasicMaterial({
    map: numberTexture("7"),
    transparent: true,
    depthWrite: false,
  });
  const noseNumber = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), numberMat);
  noseNumber.rotation.x = -Math.PI / 2;
  noseNumber.rotation.z = Math.PI;
  noseNumber.position.set(0, 0.472, 1.93);
  group.add(noseNumber);

  const coverNumber = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), numberMat);
  coverNumber.rotation.x = -Math.PI / 2;
  coverNumber.position.set(0, 0.775, -0.7);
  group.add(coverNumber);

  // Livery stripe texture on the engine cover sides.
  const sideStripeMat = new THREE.MeshBasicMaterial({ map: stripeTexture() });
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.12), sideStripeMat);
    stripe.position.set(side * 0.255, 0.6, -1.2);
    stripe.rotation.y = side * (Math.PI / 2);
    group.add(stripe);
  }

  // Rear rain light.
  const rainLight = box(
    0.1,
    0.1,
    0.05,
    new THREE.MeshStandardMaterial({
      color: 0x2a0000,
      emissive: 0xff1616,
      emissiveIntensity: 2.4,
      roughness: 0.4,
    }),
    0,
    0.52,
    -2.47
  );
  rainLight.castShadow = false;

  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return {
    group,
    frontWheels: [frontLeft.pivot, frontRight.pivot],
    cockpit: { x: 0, y: 0.86, z: 0.16 },
    setSteer(angle) {
      frontLeft.pivot.rotation.y = angle;
      frontRight.pivot.rotation.y = angle;
    },
    spin(wheelSpin) {
      for (const w of [frontLeft, frontRight, rearLeft, rearRight]) {
        w.spin.rotation.x = wheelSpin;
      }
    },
    setDriverHelmet,
    setDriverHidden(hidden) {
      driverHead.visible = !hidden;
    },
  };
}
