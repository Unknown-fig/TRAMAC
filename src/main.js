import * as THREE from "three";
import "./style.css";
import {
  createTrack,
  LAYOUTS,
  DEFAULT_LAYOUT,
} from "./track.js";
import {
  createCarModel,
  configureCarTextures,
  CARS,
  CAR_ORDER,
  DEFAULT_CAR,
  LIVERIES,
} from "./car-model.js";
import {
  applyPreset,
  clampTune,
  cssToHex,
  defaultCustomFor,
  effectiveStats,
  formatStance,
  formatWheelScale,
  hexToCss,
  loadCustom,
  randomizeCustom,
  saveCustom,
  statReadout,
  tunePercent,
} from "./customization.js";
import { CAR, createCarState, stepCar, SURFACES } from "./car-physics.js";
import { createInput } from "./input.js";
import { createRemoteControls } from "./remote.js";
import { createEngineAudio } from "./audio.js";

const FIXED_STEP = 1 / 120;
const MAX_SPEED = 74;
const COUNTDOWN_TIME = 4.6;
const GEAR_BANDS = [0, 52, 86, 120, 154, 188, 222, 999];

const $ = (id) => document.getElementById(id);
const app = $("app");
const overlay = $("overlay");
const menuView = $("menu-view");
const pauseView = $("pause-view");
const startButton = $("start-button");
const resumeButton = $("resume-button");
const quitButton = $("quit-button");
const speedEl = $("speed");
const gearEl = $("gear");
const lapEl = $("lap");
const lapTimeEl = $("lap-time");
const bestEl = $("best");
const lastEl = $("last");
const deltaEl = $("delta");
const surfaceEl = $("surface");
const throttleFill = $("throttle-fill");
const brakeFill = $("brake-fill");
const startLightsEl = $("start-lights");
const startLightDots = Array.from(startLightsEl.querySelectorAll("i"));
const revSegments = Array.from(document.querySelectorAll("#rev-bar span"));
const minimap = $("minimap");
const mapCtx = minimap.getContext("2d");
const trackLabelEl = $("track-label");
const circuitNameEl = $("circuit-name");
const circuitSpecEl = $("circuit-spec");
const carNameEl = $("car-name");
const carClassEl = $("car-class");
const carSpecEl = $("car-spec");
const configCarEl = $("config-car");
const configIndexEl = $("config-index");
const stageLiveryEl = $("stage-livery");
const layoutPicker = $("layout-picker");
const carPicker = $("car-picker");
const carCountEl = $("car-count");
const liveryPicker = $("livery-picker");
const liveryNote = $("livery-note");
const paintPrimary = $("paint-primary");
const paintSecondary = $("paint-secondary");
const paintAccent = $("paint-accent");
const hexPrimary = $("hex-primary");
const hexSecondary = $("hex-secondary");
const hexAccent = $("hex-accent");
const finishPicker = $("finish-picker");
const tintRange = $("tint-range");
const tintValue = $("tint-value");
const rimColor = $("rim-color");
const caliperColor = $("caliper-color");
const hexRim = $("hex-rim");
const hexCaliper = $("hex-caliper");
const wheelSize = $("wheel-size");
const wheelSizeValue = $("wheel-size-value");
const rideHeight = $("ride-height");
const rideHeightValue = $("ride-height-value");
const tunePower = $("tune-power");
const tuneGrip = $("tune-grip");
const tuneBrakes = $("tune-brakes");
const tuneSteering = $("tune-steering");
const tunePowerValue = $("tune-power-value");
const tuneGripValue = $("tune-grip-value");
const tuneBrakesValue = $("tune-brakes-value");
const tuneSteeringValue = $("tune-steering-value");
const resetTuneButton = $("reset-tune-button");
const randomizeButton = $("randomize-button");
const resetCustomButton = $("reset-custom-button");
const volumeInput = $("volume");
const volumeValue = $("volume-value");
const muteButton = $("mute-button");
const creditsButton = $("credits-button");
const creditsModal = $("credits-modal");
const creditsClose = $("credits-close");
const creditsList = $("credits-list");
const controlsUi = {
  button: $("controls-button"),
  modal: $("controls-modal"),
  close: $("controls-close"),
  deviceDot: $("device-dot"),
  deviceName: $("device-name"),
  deviceKind: $("device-kind"),
  meterSteer: $("meter-steer"),
  meterThrottle: $("meter-throttle"),
  meterBrake: $("meter-brake"),
  valueSteer: $("value-steer"),
  valueThrottle: $("value-throttle"),
  valueBrake: $("value-brake"),
  padSelect: $("pad-select"),
  steerAxis: $("steer-axis"),
  throttleAxis: $("throttle-axis"),
  brakeAxis: $("brake-axis"),
  steerInvert: $("steer-invert"),
  throttleInvert: $("throttle-invert"),
  brakeInvert: $("brake-invert"),
  handbrakeButton: $("handbrake-button"),
  cameraButton: $("camera-button"),
  startButton: $("pad-start-button"),
  pauseButton: $("pad-pause-button"),
  deadzone: $("controls-deadzone"),
  deadzoneValue: $("controls-deadzone-value"),
  recalibrate: $("controls-recalibrate"),
  reset: $("controls-reset"),
  note: $("controls-note"),
  phoneConnect: $("phone-connect"),
  phonePairing: $("phone-pairing"),
  phoneRoom: $("phone-room"),
  phoneStatus: $("phone-status"),
  phoneDot: $("phone-dot"),
  phoneQr: $("phone-qr"),
  phoneUrl: $("phone-url"),
  phoneCopy: $("phone-copy"),
  phoneDisconnect: $("phone-disconnect"),
  phoneHint: $("phone-hint"),
};
const statEls = {
  power: $("stat-power"),
  grip: $("stat-grip"),
  brakes: $("stat-brakes"),
  steering: $("stat-steering"),
};
const statValueEls = {
  power: $("stat-power-value"),
  grip: $("stat-grip-value"),
  brakes: $("stat-brakes-value"),
  steering: $("stat-steering-value"),
};
const configTabs = Array.from(document.querySelectorAll(".config-tab"));
const tabPanels = Array.from(document.querySelectorAll(".tab-panel"));
const tuneBindings = [
  ["power", tunePower, tunePowerValue],
  ["grip", tuneGrip, tuneGripValue],
  ["brakes", tuneBrakes, tuneBrakesValue],
  ["steering", tuneSteering, tuneSteeringValue],
];

const MAX_RENDER_RATIO = 1.5;

const renderer = new THREE.WebGLRenderer({
  antialias: (window.devicePixelRatio || 1) <= MAX_RENDER_RATIO,
  powerPreference: "high-performance",
});
// Cap the backing store at 1.5x. A 2x retina display quadruples fragment work
// for a difference most players cannot see at racing speed; the adaptive scale
// below can step further down on slower GPUs.
let renderScale = 1;
function applyRendererSize() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_RENDER_RATIO) * renderScale);
  renderer.setSize(window.innerWidth, window.innerHeight);
}
applyRendererSize();
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
app.appendChild(renderer.domElement);
configureCarTextures(renderer);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc2d5e5, 520, 2150);

// Sky dome with a sun disc that follows the camera.
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(3200, 40, 24),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2f6fb5) },
      midColor: { value: new THREE.Color(0x83b3dc) },
      horizonColor: { value: new THREE.Color(0xdcebf5) },
      sunColor: { value: new THREE.Color(0xfff3d6) },
      sunDir: { value: new THREE.Vector3(0.5, 0.62, 0.32).normalize() },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      void main() {
        vec3 dir = normalize(vPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, pow(h, 0.42));
        col = mix(col, topColor, pow(h, 1.5));
        float sun = max(dot(dir, normalize(sunDir)), 0.0);
        col += sunColor * pow(sun, 1400.0) * 2.2;
        col += sunColor * pow(sun, 22.0) * 0.14;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
);
scene.add(sky);

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  4200
);

scene.add(new THREE.HemisphereLight(0xdcecff, 0x3c5036, 1.0));

const sun = new THREE.DirectionalLight(0xfff1da, 2.9);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 420;
sun.shadow.camera.left = -80;
sun.shadow.camera.right = 80;
sun.shadow.camera.top = 80;
sun.shadow.camera.bottom = -80;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.035;
scene.add(sun, sun.target);

// Soft fill from the opposite side keeps the car readable in shadow.
const fill = new THREE.DirectionalLight(0x9fc4e8, 0.55);
scene.add(fill, fill.target);

function readStored(key, allowed, fallback) {
  try {
    const value = window.localStorage.getItem(key);
    return allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage can be unavailable; the choice still lasts this session */
  }
}

function readNumber(key, fallback, min, max) {
  try {
    const stored = window.localStorage.getItem(key);
    // A missing key must not read as 0: `Number(null)` is 0, which would mute
    // the audio the first time someone opens the garage.
    if (stored === null || stored.trim() === "") return fallback;
    const value = Number(stored);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  } catch {
    return fallback;
  }
}

let layoutId = readStored("tarmac.layout", Object.keys(LAYOUTS), DEFAULT_LAYOUT);
let track = createTrack(layoutId);
scene.add(track.group);
scene.fog.far = track.fogFar;

// A simple in-world turntable ring marks the menu stage without covering the
// car with more DOM. It is hidden as soon as the race starts.
const menuStage = new THREE.Group();
const stageRing = new THREE.Mesh(
  new THREE.RingGeometry(3.05, 3.14, 96),
  new THREE.MeshBasicMaterial({
    color: 0xe10600,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
stageRing.rotation.x = -Math.PI / 2;
stageRing.position.y = 0.035;
const stageRingOuter = new THREE.Mesh(
  new THREE.RingGeometry(3.45, 3.48, 96),
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
stageRingOuter.rotation.x = -Math.PI / 2;
stageRingOuter.position.y = 0.032;
menuStage.add(stageRing, stageRingOuter);
scene.add(menuStage);

function placeMenuStage() {
  menuStage.position.set(track.start.x, track.start.y + 0.01, track.start.z);
}
placeMenuStage();

const carState = createCarState({
  x: track.start.x,
  z: track.start.z,
  heading: track.startHeading,
});
let carId = readStored("tarmac.car", CAR_ORDER, DEFAULT_CAR);
let custom = loadCustom(carId);
let liveryId = custom.preset ?? "custom";
let carModel = createCarModel(carId);
applyCustomToModel(carModel, custom);
scene.add(carModel.group);
let menuAngle = track.startHeading + 0.55;

const audio = createEngineAudio();
let volume = readNumber("tarmac.volume", 80, 0, 100) / 100;
audio.setVolume(volume);
let audioMuted = false;
try {
  audioMuted = window.localStorage.getItem("tarmac.muted") === "1";
} catch {
  audioMuted = false;
}
if (audioMuted) audio.toggleMute();
audio.setVoice(CARS[carId]?.audio ?? "v8");

let running = false;
let paused = false;
let countdown = 0;
let goTimer = 0;
let lastLights = -1;
let cameraMode = "chase";
let raceClock = 0;
let lapStart = null;
let lap = 1;
let bestLap = loadBest();
let lastLap = null;
let lastDelta = null;
let progress = 0;
let lastIndex = 0;
let lastHit = track.nearest(carState.x, carState.z);
let currentSurface = SURFACES.road;
let carY = track.start.y;
let carPitch = 0;
let impactShake = 0;
let lastGear = 0;
let handling = effectiveStats(carId, custom);

// Approximate the car as four corner probes. The wall limit leaves a small
// body margin, so a corner can visually touch the barrier without clipping it.
const CAR_HALF_WIDTH = 1.0;
const CAR_HALF_LENGTH = 2.5;
const CAR_CORNERS = [
  [-CAR_HALF_WIDTH, CAR_HALF_LENGTH],
  [CAR_HALF_WIDTH, CAR_HALF_LENGTH],
  [-CAR_HALF_WIDTH, -CAR_HALF_LENGTH],
  [CAR_HALF_WIDTH, -CAR_HALF_LENGTH],
];

const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const tmp = new THREE.Vector3();

function loadBest() {
  try {
    let raw = window.localStorage.getItem(`tarmac.bestLap.${layoutId}`);
    if (raw === null && layoutId === "club") {
      // Carry over times from the original single-layout build.
      raw = window.localStorage.getItem("tarmac.bestLap");
    }
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(`tarmac.bestLap.${layoutId}`, String(value));
  } catch {
    /* storage can be unavailable; the lap still counts for this session */
  }
}

function formatTime(seconds) {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

function showPause() {
  menuView.hidden = true;
  pauseView.hidden = false;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing");
}

function hideOverlay() {
  overlay.classList.add("hidden");
  document.body.classList.add("racing");
}

// Leave a paused race and hand the car back to the garage stage without
// reloading the page. All race-only state returns to its menu defaults so the
// next Start Engine begins from the line.
function quitToMenu() {
  if (!running) return;
  running = false;
  paused = false;
  countdown = 0;
  goTimer = 0;
  lastLights = -1;
  startLightsEl.classList.remove("active", "go");
  for (const dot of startLightDots) dot.classList.remove("on", "go");
  track.setStartLights(0);
  pauseView.hidden = true;
  menuView.hidden = false;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing");
  menuStage.visible = true;
  resetCar();
  placeMenuCamera();
  updateMenuInfo();
}

function carFixedPaint(car) {
  return Boolean(car?.factoryLivery || car?.fixedPaint);
}

function paintZonesFor(model) {
  const zones = model.info?.paintZones;
  return {
    primary: zones?.primary ?? 1,
    secondary: zones?.secondary ?? 1,
    accent: zones?.accent ?? 1,
  };
}

function applyCustomToModel(model, settings) {
  model.setColors(settings.colors);
  model.setRimColor(settings.rims);
  model.setCaliperColor(settings.calipers);
  model.setWindowTint(settings.tint);
  model.setFinish(settings.finish);
  model.setWheelScale(settings.wheelScale);
  model.setStance(settings.stance);
}

function updatePaintAvailability(car) {
  const fixed = carFixedPaint(car);
  const zones = paintZonesFor(carModel);
  const primaryOn = !fixed && zones.primary > 0;
  const secondaryOn = !fixed && zones.secondary > 0;
  const accentOn = !fixed && zones.accent > 0;

  paintPrimary.disabled = !primaryOn;
  paintSecondary.disabled = !secondaryOn;
  paintAccent.disabled = !accentOn;

  hexPrimary.textContent = primaryOn
    ? hexToCss(custom.colors.primary).toUpperCase()
    : fixed
      ? "FIXED"
      : "N/A";
  hexSecondary.textContent = secondaryOn
    ? hexToCss(custom.colors.secondary).toUpperCase()
    : fixed
      ? "FIXED"
      : "N/A";
  hexAccent.textContent = accentOn
    ? hexToCss(custom.colors.accent).toUpperCase()
    : fixed
      ? "FIXED"
      : "N/A";

  liveryPicker.classList.toggle("is-disabled", fixed);
  liveryNote.hidden = !fixed;
  liveryNote.textContent = car.liveryNote ?? "FACTORY LIVERY";
  for (const button of liveryPicker.querySelectorAll("[data-livery]")) {
    button.disabled = fixed;
  }
}

function syncCustomControls() {
  const fixed = carFixedPaint(CARS[carModel.id]);
  paintPrimary.value = hexToCss(custom.colors.primary);
  paintSecondary.value = hexToCss(custom.colors.secondary);
  paintAccent.value = hexToCss(custom.colors.accent);
  if (!fixed) {
    hexPrimary.textContent = hexToCss(custom.colors.primary).toUpperCase();
    hexSecondary.textContent = hexToCss(custom.colors.secondary).toUpperCase();
    hexAccent.textContent = hexToCss(custom.colors.accent).toUpperCase();
  }

  for (const button of finishPicker.querySelectorAll("[data-finish]")) {
    button.classList.toggle("active", button.dataset.finish === custom.finish);
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.finish === custom.finish)
    );
  }

  tintRange.value = String(Math.round(custom.tint * 100));
  tintValue.textContent = `${Math.round(custom.tint * 100)}%`;

  rimColor.value = hexToCss(custom.rims);
  hexRim.textContent = hexToCss(custom.rims).toUpperCase();
  caliperColor.value = hexToCss(custom.calipers);
  hexCaliper.textContent = hexToCss(custom.calipers).toUpperCase();

  wheelSize.value = String(Math.round(custom.wheelScale * 100));
  wheelSizeValue.textContent = formatWheelScale(custom.wheelScale);
  rideHeight.value = String(Math.round(custom.stance * 1000));
  rideHeightValue.textContent = formatStance(custom.stance);

  for (const [key, input, output] of tuneBindings) {
    input.value = String(Math.round(custom.tune[key] * 100));
    output.textContent = tunePercent(custom.tune[key]);
  }
}

function updateStats() {
  const stats = effectiveStats(carModel.id, custom);
  handling = stats;
  const readout = statReadout(stats);
  for (const key of ["power", "grip", "brakes", "steering"]) {
    statEls[key].style.width = `${readout[key].fill}%`;
    statValueEls[key].textContent = readout[key].value;
  }
}

function updateMenuInfo() {
  const car = CARS[carModel.id] ?? CARS[DEFAULT_CAR];
  const index = Math.max(0, CAR_ORDER.indexOf(car.id));
  const fixedLivery = carFixedPaint(car);
  liveryId = custom.preset ?? "custom";

  carNameEl.textContent = car.name;
  carClassEl.textContent = car.className.toUpperCase();
  carSpecEl.textContent = car.spec;
  configCarEl.textContent = car.name;
  configIndexEl.textContent = `${String(index + 1).padStart(2, "0")} / ${String(
    CAR_ORDER.length
  ).padStart(2, "0")}`;
  circuitNameEl.textContent = track.label;
  circuitSpecEl.textContent = track.spec;
  trackLabelEl.textContent = `${track.name} · DRY`;

  stageLiveryEl.textContent = fixedLivery
    ? car.liveryNote ?? "FACTORY LIVERY"
    : custom.preset
      ? `${LIVERIES[custom.preset].name.toUpperCase()} SPEC`
      : "CUSTOM SPEC";

  for (const button of carPicker.querySelectorAll("[data-car]")) {
    const active = button.dataset.car === car.id;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    if (active) {
      const dot = button.querySelector(".car-dot");
      dot?.style.setProperty("--dot", hexToCss(custom.colors.primary));
    }
  }

  for (const button of liveryPicker.querySelectorAll("[data-livery]")) {
    const active = !fixedLivery && button.dataset.livery === custom.preset;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }

  for (const button of layoutPicker.querySelectorAll("[data-layout]")) {
    const active = button.dataset.layout === track.id;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }

  updatePaintAvailability(car);
  syncCustomControls();
  updateStats();
}

function disposeTrack(root) {
  root.traverse((obj) => {
    obj.geometry?.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const material of materials) {
      if (!material) continue;
      for (const key of [
        "map",
        "bumpMap",
        "normalMap",
        "roughnessMap",
        "metalnessMap",
        "alphaMap",
        "emissiveMap",
      ]) {
        material[key]?.dispose?.();
      }
      material.dispose?.();
    }
  });
}

function selectLayout(id) {
  if (!LAYOUTS[id] || id === track.id) return;
  layoutId = id;
  store("tarmac.layout", id);

  scene.remove(track.group);
  disposeTrack(track.group);
  track = createTrack(id);
  scene.add(track.group);
  scene.fog.far = track.fogFar;

  bestLap = loadBest();
  buildMinimap();
  placeMenuStage();
  resetCar();
  placeMenuCamera();
  updateMenuInfo();
}

function selectCar(id) {
  if (!CARS[id] || id === carModel.id) return;
  saveCustom(carModel.id, custom);
  store("tarmac.car", id);

  scene.remove(carModel.group);
  carModel.dispose();
  carModel = createCarModel(id);
  custom = loadCustom(id);
  liveryId = custom.preset ?? "custom";
  applyCustomToModel(carModel, custom);
  scene.add(carModel.group);
  audio.setVoice(CARS[id].audio ?? "v8");

  const selected = carModel;
  selected.ready.then(() => {
    if (carModel === selected) updateMenuInfo();
  });

  menuAngle = track.startHeading + 0.55;
  resetCar();
  placeMenuCamera();
  updateMenuInfo();
}

function selectLivery(id) {
  const car = CARS[carModel.id];
  if (!LIVERIES[id] || carFixedPaint(car)) return;
  if (!applyPreset(custom, id)) return;
  liveryId = id;
  store("tarmac.livery", id);
  carModel.setColors(custom.colors);
  saveCustom(carModel.id, custom);
  updateMenuInfo();
}

// Cinematic menu framing: the car sits in the free centre column between the
// vehicle rail and the configuration panel.
function placeMenuCamera() {
  const s = track.start;
  const t = track.tangents[0];
  const rightX = t.z;
  const rightZ = -t.x;
  camera.position.set(
    s.x + t.x * 9.8 + rightX * 8.4,
    s.y + 2.2,
    s.z + t.z * 9.8 + rightZ * 8.4
  );
  lookTarget.set(s.x, s.y + 0.62, s.z);
  camera.fov = 34;
  camera.updateProjectionMatrix();
  carModel.setDriverHidden(false);
  camera.lookAt(lookTarget);
}

function placeCamera() {
  const sin = Math.sin(carState.heading);
  const cos = Math.cos(carState.heading);
  const chase = carModel.chase.near;
  const cockpit = carModel.cockpit;
  const bumper = carModel.bumper;

  if (cameraMode === "chase") {
    camera.position.set(
      carState.x - sin * -chase.z,
      carY + chase.y,
      carState.z - cos * -chase.z
    );
    lookTarget.set(
      carState.x + sin * 9,
      carY + chase.y + Math.tan(carPitch + chase.pitch) * 9,
      carState.z + cos * 9
    );
  } else if (cameraMode === "cockpit") {
    camera.position.set(
      carState.x + sin * cockpit.z + cos * cockpit.x,
      carY + cockpit.y,
      carState.z + cos * cockpit.z - sin * cockpit.x
    );
    lookTarget.set(
      carState.x + sin * 30 + cos * cockpit.x,
      carY + cockpit.y + Math.tan(carPitch) * 30,
      carState.z + cos * 30 - sin * cockpit.x
    );
  } else {
    camera.position.set(
      carState.x + sin * bumper.z + cos * bumper.x,
      carY + bumper.y,
      carState.z + cos * bumper.z - sin * bumper.x
    );
    lookTarget.set(
      carState.x + sin * (bumper.z + 32) + cos * bumper.x,
      carY + bumper.y + Math.tan(carPitch) * 32,
      carState.z + cos * (bumper.z + 32) - sin * bumper.x
    );
  }
  camera.fov =
    cameraMode === "chase"
      ? 52
      : cameraMode === "cockpit"
        ? cockpit.fov + 4
        : bumper.fov + 8;
  camera.updateProjectionMatrix();
  carModel.setDriverHidden(cameraMode === "cockpit");
  camera.lookAt(lookTarget);
}

function resetCar() {
  carState.x = track.start.x;
  carState.z = track.start.z;
  carState.heading = track.startHeading;
  carState.vx = 0;
  carState.vz = 0;
  carState.steer = 0;
  carState.wheelSpin = 0;
  carState.speed = 0;
  carState.vF = 0;
  carState.vR = 0;

  carY = track.start.y;
  carPitch = 0;
  carModel.group.position.set(carState.x, carY, carState.z);
  carModel.group.rotation.set(-carPitch, carState.heading, 0);
  carModel.setSteer(0);
  carModel.spin(0);

  lastHit = track.nearest(carState.x, carState.z);
  lastIndex = lastHit.index;
  progress = 0;
  lap = 1;
  lapStart = null;
  lastLap = null;
  lastDelta = null;
  raceClock = 0;
  currentSurface = SURFACES.road;
  impactShake = 0;
  lastGear = 0;
  menuAngle = track.startHeading + 0.55;
  placeCamera();
}

function surfaceAt(hit) {
  const absLateral = Math.abs(hit.lateral);
  if (absLateral > track.halfWidth + track.kerbWidth) return SURFACES.grass;
  if (absLateral > track.halfWidth - 0.35) return SURFACES.kerb;
  return SURFACES.road;
}

function resolveWallCollision() {
  let resolved = false;

  // Two passes settle a corner that is pushed into another wall at a hairpin.
  for (let pass = 0; pass < 2; pass += 1) {
    const sin = Math.sin(carState.heading);
    const cos = Math.cos(carState.heading);
    let worst = null;

    for (const [dx, dz] of CAR_CORNERS) {
      // dx is right, dz is forward.
      const px = carState.x + sin * dz + cos * dx;
      const pz = carState.z + cos * dz - sin * dx;
      const hit = track.nearest(px, pz);
      const side = hit.lateral < 0 ? -1 : 1;
      const over = Math.abs(hit.lateral) - track.wallLimit(hit.index, side);
      if (over > 0 && (!worst || over > worst.over)) {
        worst = { hit, side, over };
      }
    }

    if (!worst) break;

    const { hit, side, over } = worst;
    // Move the whole car back inside the barrier along the wall normal.
    carState.x -= hit.nx * side * over;
    carState.z -= hit.nz * side * over;

    const outX = hit.nx * side;
    const outZ = hit.nz * side;
    const vN = carState.vx * outX + carState.vz * outZ;
    if (vN > 0) {
      // Kill most of the outward velocity, keep a small bounce.
      carState.vx -= outX * vN * 1.12;
      carState.vz -= outZ * vN * 1.12;
      if (vN > 4) {
        const intensity = Math.min(1, vN / 30);
        impactShake = Math.max(impactShake, intensity * 0.32);
        audio.collide(intensity);
        remote.sendEvent("impact", { intensity: Number(intensity.toFixed(2)) });
      }
    }

    // Scrub speed along the wall; a hard hit loses more than a graze.
    const scrub = vN > 8 ? 0.86 : 0.995;
    carState.vx *= scrub;
    carState.vz *= scrub;
    resolved = true;
  }

  if (resolved) {
    const sin = Math.sin(carState.heading);
    const cos = Math.cos(carState.heading);
    carState.vF = carState.vx * sin + carState.vz * cos;
    carState.vR = carState.vx * cos - carState.vz * sin;
    carState.speed = Math.hypot(carState.vx, carState.vz);
  }

  return resolved;
}

function simulate(input) {
  const before = track.nearest(carState.x, carState.z);
  const surface = surfaceAt(before);

  stepCar(carState, input, FIXED_STEP, surface, handling);
  resolveWallCollision();

  const hit = track.nearest(carState.x, carState.z);
  lastHit = hit;
  currentSurface = surfaceAt(hit);

  let delta = track.cum[hit.index] - track.cum[lastIndex];
  if (delta > track.length / 2) delta -= track.length;
  else if (delta < -track.length / 2) delta += track.length;
  // Allow at least one and a half segments so a legitimately crossed segment is
  // never clipped. The cap still stops a shortcut across the infield from
  // completing a lap. GP segments are ~7 m; club segments are ~3 m.
  const segmentSpacing = track.length / track.segments;
  const maxDelta = Math.max(segmentSpacing * 1.5, carState.speed * FIXED_STEP * 3);
  delta = Math.max(-maxDelta, Math.min(maxDelta, delta));
  progress += delta;
  lastIndex = hit.index;

  if (lapStart === null) {
    const touched =
      input.throttle > 0.05 || input.brake > 0.05 || carState.speed > 0.5;
    if (touched) lapStart = raceClock;
  }

  if (lapStart !== null && progress >= track.length) {
    const lapTime = raceClock - lapStart;
    const previousBest = bestLap;
    lastLap = lapTime;
    lastDelta = previousBest === null ? null : lapTime - previousBest;
    if (previousBest === null || lapTime < previousBest) {
      bestLap = lapTime;
      saveBest(bestLap);
    }
    lap += 1;
    lapStart = raceClock;
    progress -= track.length;
    remote.sendEvent("lap", { lap, time: Number(lapTime.toFixed(3)) });
  }
}

function updateCarVisual(dt) {
  if (!running) {
    menuAngle += dt * 0.32;
    carModel.group.position.set(carState.x, carY, carState.z);
    carModel.group.rotation.set(0, menuAngle, 0);
    carModel.setSteer(0);
    return;
  }

  const sin = Math.sin(carState.heading);
  const cos = Math.cos(carState.heading);
  const aheadX = carState.x + sin * 3.2;
  const aheadZ = carState.z + cos * 3.2;
  const behindX = carState.x - sin * 3.2;
  const behindZ = carState.z - cos * 3.2;
  const ahead = track.nearest(aheadX, aheadZ);
  const behind = track.nearest(behindX, behindZ);

  // Inside the flat corridor the road height is the ground. If the car is ever
  // outside it, follow the actual terrain instead of the distant centreline so
  // it cannot sink through a hillside.
  const offCorridor = lastHit.distance > track.halfWidth + 33;
  const groundHeight = offCorridor
    ? track.terrainHeight(carState.x, carState.z)
    : lastHit.height;
  const aheadHeight = offCorridor ? track.terrainHeight(aheadX, aheadZ) : ahead.height;
  const behindHeight = offCorridor ? track.terrainHeight(behindX, behindZ) : behind.height;
  const slope = Math.atan2(aheadHeight - behindHeight, 6.4);

  carY += (groundHeight - carY) * Math.min(1, dt * 12);
  carPitch += (slope - carPitch) * Math.min(1, dt * 9);

  carModel.group.position.set(carState.x, carY, carState.z);
  carModel.group.rotation.y = carState.heading;
  carModel.group.rotation.x = -carPitch;
  carModel.setSteer(-carState.steer * 0.32);
  carModel.spin(carState.wheelSpin % (Math.PI * 2));
}

function updateCamera(dt, now) {
  const sin = Math.sin(carState.heading);
  const cos = Math.cos(carState.heading);
  const speedNorm = Math.min(carState.speed / MAX_SPEED, 1);
  const speedFactor = speedNorm * speedNorm;

  const near = carModel.chase.near;
  const far = carModel.chase.far;
  const cockpit = carModel.cockpit;
  const bumper = carModel.bumper;

  if (cameraMode === "chase") {
    const back = -near.z + speedFactor * (-far.z + near.z);
    const height = near.y + speedFactor * (far.y - near.y);
    const pitch = near.pitch + speedFactor * (far.pitch - near.pitch);
    camPos.set(carState.x - sin * back, carY + height, carState.z - cos * back);
    camera.position.lerp(camPos, 1 - Math.exp(-5.5 * dt));

    camLook.set(
      carState.x + sin * 9,
      carY + height + Math.tan(carPitch + pitch) * 9,
      carState.z + cos * 9
    );
    lookTarget.lerp(camLook, 1 - Math.exp(-8 * dt));
    camera.fov += (52 + speedFactor * 12 - camera.fov) * (1 - Math.exp(-3.5 * dt));
  } else if (cameraMode === "cockpit") {
    // The cockpit is rigidly mounted to the shell. The old high-frequency
    // synthetic shake plus a 30 Hz position lerp produced visible jitter on
    // every bump; a slow, tiny vibration keeps speed feel without it.
    const vibration =
      (Math.sin(now * 8.3) * 0.0035 + Math.sin(now * 13.7) * 0.0018) * speedFactor;
    camPos.set(
      carState.x + sin * cockpit.z + cos * cockpit.x,
      carY + cockpit.y + vibration,
      carState.z + cos * cockpit.z - sin * cockpit.x
    );
    camera.position.copy(camPos);

    camLook.set(
      carState.x + sin * 30 + cos * cockpit.x,
      carY + cockpit.y + Math.tan(carPitch) * 30 + vibration * 0.3,
      carState.z + cos * 30 - sin * cockpit.x
    );
    lookTarget.copy(camLook);
    camera.fov +=
      (cockpit.fov + 4 + speedFactor * 5 - camera.fov) * (1 - Math.exp(-5 * dt));
  } else {
    camPos.set(
      carState.x + sin * bumper.z + cos * bumper.x,
      carY + bumper.y,
      carState.z + cos * bumper.z - sin * bumper.x
    );
    camera.position.copy(camPos);

    camLook.set(
      carState.x + sin * (bumper.z + 32) + cos * bumper.x,
      carY + bumper.y + Math.tan(carPitch) * 32,
      carState.z + cos * (bumper.z + 32) - sin * bumper.x
    );
    lookTarget.copy(camLook);
    camera.fov += (bumper.fov + 8 + speedFactor * 8 - camera.fov) * (1 - Math.exp(-4 * dt));
  }

  camera.lookAt(lookTarget);
  camera.updateProjectionMatrix();

  if (impactShake > 0.001) {
    const jolt = impactShake;
    camera.position.x += (Math.random() - 0.5) * jolt;
    camera.position.y += (Math.random() - 0.5) * jolt * 0.6;
    camera.position.z += (Math.random() - 0.5) * jolt;
    impactShake *= Math.exp(-10 * dt);
  } else {
    impactShake = 0;
  }
}

function gearInfo(kmh) {
  let gear = 1;
  for (let i = 1; i < GEAR_BANDS.length; i += 1) {
    if (kmh >= GEAR_BANDS[i]) gear = i + 1;
  }
  gear = Math.min(gear, 7);
  const lo = GEAR_BANDS[gear - 1];
  const hi = GEAR_BANDS[gear];
  const frac = Math.min(Math.max((kmh - lo) / (hi - lo), 0), 1);
  return { gear, frac };
}

function updateHud(input) {
  const kmh = Math.round(carState.speed * 3.6);
  speedEl.textContent = String(kmh);

  const { gear, frac } = gearInfo(kmh);
  gearEl.textContent = kmh < 1 ? "N" : String(gear);

  const lit = kmh < 1 ? 0 : Math.max(1, Math.round(frac * revSegments.length));
  for (let i = 0; i < revSegments.length; i += 1) {
    const seg = revSegments[i];
    seg.classList.toggle("on", i < lit);
    seg.classList.toggle("hot", i >= revSegments.length - 3);
  }

  throttleFill.style.height = `${Math.round(input.throttle * 100)}%`;
  brakeFill.style.height = `${Math.round(input.brake * 100)}%`;

  const surfaceClass =
    currentSurface === SURFACES.grass ? "off" : currentSurface === SURFACES.kerb ? "kerb" : "";
  surfaceEl.textContent =
    currentSurface === SURFACES.grass
      ? "OFF TRACK"
      : currentSurface === SURFACES.kerb
        ? "KERB"
        : "TRACK";
  surfaceEl.className = `surface ${surfaceClass}`;

  lapEl.textContent = String(lap);
  const lapTime = lapStart === null ? 0 : raceClock - lapStart;
  lapTimeEl.textContent = formatTime(lapTime);
  bestEl.textContent = bestLap === null ? "--:--.---" : formatTime(bestLap);
  lastEl.textContent = lastLap === null ? "--:--.---" : formatTime(lastLap);
  if (lastDelta === null) {
    deltaEl.textContent = "--.---";
    deltaEl.className = "";
  } else {
    deltaEl.textContent = `${lastDelta >= 0 ? "+" : "-"}${Math.abs(lastDelta).toFixed(3)}`;
    deltaEl.className = lastDelta < 0 ? "good" : "bad";
  }
}

function startEngine() {
  audio.start();
  audio.setVoice(CARS[carModel.id]?.audio ?? "v8");
  menuStage.visible = false;
  resetCar();
  running = true;
  paused = false;
  countdown = COUNTDOWN_TIME;
  goTimer = 0;
  lastLights = -1;
  startLightsEl.classList.add("active");
  startLightsEl.classList.remove("go");
  for (const dot of startLightDots) dot.classList.remove("on", "go");
  hideOverlay();
  pauseView.hidden = true;
  menuView.hidden = true;
}

function updateCountdown(dt) {
  if (countdown <= 0) return;
  countdown = Math.max(0, countdown - dt);
  const elapsed = COUNTDOWN_TIME - countdown;
  let on = 0;
  for (let t = 0.35; t <= elapsed; t += 0.7) on += 1;
  on = Math.min(on, 5);

  if (on !== lastLights) {
    lastLights = on;
    for (let i = 0; i < startLightDots.length; i += 1) {
      startLightDots[i].classList.toggle("on", i < on);
    }
    track.setStartLights(on);
  }

  if (countdown <= 0) {
    goTimer = 1.1;
    track.setStartLights(0);
    startLightsEl.classList.add("go");
    for (const dot of startLightDots) {
      dot.classList.remove("on");
      dot.classList.add("go");
    }
    raceClock = 0;
    // Grandstand reaction exactly as the lights go out.
    audio.cheer(1);
    remote.sendEvent("go");
  }
}

function updateGoFlash(dt) {
  if (goTimer <= 0) return;
  goTimer -= dt;
  if (goTimer <= 0) {
    startLightsEl.classList.remove("active", "go");
    for (const dot of startLightDots) dot.classList.remove("on", "go");
  }
}

// ------------------------------------------------------------------ minimap
const mapBase = document.createElement("canvas");
mapBase.width = minimap.width;
mapBase.height = minimap.height;
let mapTransform = null;

function buildMinimap() {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of track.points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const pad = 28;
  const scale = Math.min(
    (mapBase.width - pad * 2) / (maxX - minX),
    (mapBase.height - pad * 2) / (maxZ - minZ)
  );
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const toX = (x) => mapBase.width / 2 + (x - cx) * scale;
  const toY = (z) => mapBase.height / 2 + (z - cz) * scale;
  mapTransform = { toX, toY };

  const g = mapBase.getContext("2d");
  g.clearRect(0, 0, mapBase.width, mapBase.height);
  g.lineJoin = "round";
  g.beginPath();
  for (let i = 0; i <= track.segments; i += 1) {
    const p = track.points[i % track.segments];
    if (i === 0) g.moveTo(toX(p.x), toY(p.z));
    else g.lineTo(toX(p.x), toY(p.z));
  }
  g.closePath();
  g.strokeStyle = "rgba(0, 0, 0, 0.55)";
  g.lineWidth = 11;
  g.stroke();
  g.strokeStyle = "rgba(210, 220, 230, 0.42)";
  g.lineWidth = 3;
  g.stroke();

  // Start / finish tick.
  const s = track.points[0];
  const t = track.tangents[0];
  g.save();
  g.translate(toX(s.x), toY(s.z));
  g.rotate(Math.atan2(t.z, t.x));
  g.fillStyle = "#e10600";
  g.fillRect(-2, -7, 4, 14);
  g.restore();
}

function drawMinimap() {
  mapCtx.clearRect(0, 0, minimap.width, minimap.height);
  mapCtx.drawImage(mapBase, 0, 0);
  if (!mapTransform) return;
  const { toX, toY } = mapTransform;
  const x = toX(carState.x);
  const y = toY(carState.z);
  const sin = Math.sin(carState.heading);
  const cos = Math.cos(carState.heading);

  mapCtx.save();
  mapCtx.translate(x, y);
  mapCtx.rotate(Math.atan2(cos, sin));
  mapCtx.fillStyle = "#ff2a1f";
  mapCtx.beginPath();
  mapCtx.arc(0, 0, 5, 0, Math.PI * 2);
  mapCtx.fill();
  mapCtx.strokeStyle = "#ffffff";
  mapCtx.lineWidth = 1.5;
  mapCtx.stroke();
  mapCtx.beginPath();
  mapCtx.moveTo(0, 0);
  mapCtx.lineTo(11, 0);
  mapCtx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  mapCtx.lineWidth = 2;
  mapCtx.stroke();
  mapCtx.restore();
}

// ------------------------------------------------------------------- input
function modalOpen() {
  return !controlsUi.modal.hidden || !creditsModal.hidden;
}

function startOrResume() {
  if (modalOpen()) return;
  if (!running) {
    startEngine();
    return;
  }
  if (paused) {
    paused = false;
    pauseView.hidden = true;
    hideOverlay();
  }
}

function togglePause() {
  if (modalOpen()) return;
  if (!running) return;
  paused = !paused;
  if (paused) {
    showPause();
  } else {
    pauseView.hidden = true;
    hideOverlay();
  }
}

function cycleCamera() {
  const order = ["chase", "cockpit", "bumper"];
  cameraMode = order[(order.indexOf(cameraMode) + 1) % order.length];
  placeCamera();
}

function handleRemoteCommand(command) {
  // A phone command is explicit intent, so it dismisses the mapping sheet
  // instead of being swallowed by the same guard that protects typing.
  if (!controlsUi.modal.hidden) closeControls();
  if (!creditsModal.hidden) creditsModal.hidden = true;
  if (command === "start") startOrResume();
  else if (command === "pause") togglePause();
  else if (command === "camera") cycleCamera();
  else if (command === "reset") startEngine();
}

const inputApi = createInput({
  onStart: startOrResume,
  onPause: togglePause,
  onQuit() {
    if (modalOpen()) return;
    if (paused) quitToMenu();
  },
  onReset() {
    if (modalOpen()) return;
    startEngine();
  },
  onCamera() {
    if (modalOpen()) return;
    cycleCamera();
  },
  onMute() {
    if (modalOpen()) return;
    toggleAudioMute();
  },
  onDevicesChanged() {
    refreshPadSelect();
    if (!controlsUi.modal.hidden) updateControlsLive();
  },
});

const remote = createRemoteControls({
  onInput(state) {
    inputApi.setRemoteState(state);
  },
  onCommand(command) {
    handleRemoteCommand(command);
  },
  onChange(state) {
    syncRemoteUi(state);
  },
});

startButton.addEventListener("click", startEngine);
resumeButton.addEventListener("click", () => {
  if (!paused) return;
  paused = false;
  pauseView.hidden = true;
  hideOverlay();
});
quitButton.addEventListener("click", quitToMenu);

function buildLayouts() {
  layoutPicker.innerHTML = "";
  for (const [id, layout] of Object.entries(LAYOUTS)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "layout";
    button.dataset.layout = id;
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", layout.label);
    button.textContent = layout.abbr ?? id.toUpperCase();
    layoutPicker.append(button);
  }
}

function buildCarRail() {
  carPicker.innerHTML = "";
  CAR_ORDER.forEach((id, index) => {
    const car = CARS[id];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "car-item";
    button.dataset.car = id;
    button.setAttribute("aria-pressed", "false");
    button.innerHTML =
      '<span class="car-index"></span><span class="car-copy"><b></b><em></em></span><span class="car-dot"></span>';
    button.querySelector(".car-index").textContent = String(index + 1).padStart(2, "0");
    button.querySelector("b").textContent = car.name;
    button.querySelector("em").textContent = car.className;
    button
      .querySelector(".car-dot")
      .style.setProperty("--dot", hexToCss(car.colors.primary));
    carPicker.append(button);
  });
  carCountEl.textContent = String(CAR_ORDER.length);
}

function buildPresets() {
  liveryPicker.innerHTML = "";
  for (const [id, livery] of Object.entries(LIVERIES)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "preset";
    button.dataset.livery = id;
    button.setAttribute("aria-pressed", "false");
    button.innerHTML = '<i></i><span></span>';
    button
      .querySelector("i")
      .style.setProperty("--swatch", hexToCss(livery.colors.primary));
    button.querySelector("span").textContent = livery.name;
    liveryPicker.append(button);
  }
}

function buildCredits() {
  creditsList.innerHTML = "";
  for (const id of CAR_ORDER) {
    const car = CARS[id];
    const item = document.createElement("li");
    const name = document.createElement("b");
    name.textContent = car.name;
    item.append(name, document.createTextNode(` — ${car.credit} `));
    if (car.sourceUrl) {
      const link = document.createElement("a");
      link.href = car.sourceUrl;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = "SOURCE";
      item.append(link);
    }
    creditsList.append(item);
  }
}

function fillAxisOptions(select, allowTrigger = false) {
  select.innerHTML = "";
  select.add(new Option("AUTOMATIC", "auto"));
  for (let axis = 0; axis < 8; axis += 1) {
    select.add(new Option(`AXIS ${axis}`, String(axis)));
  }
  if (allowTrigger) select.add(new Option("TRIGGER (R2 / L2)", "trigger"));
}

function fillButtonOptions(select) {
  select.innerHTML = "";
  select.add(new Option("AUTOMATIC", "auto"));
  for (let button = 0; button < 16; button += 1) {
    select.add(new Option(`BUTTON ${button}`, String(button)));
  }
}

function buildControlsForm() {
  fillAxisOptions(controlsUi.steerAxis);
  fillAxisOptions(controlsUi.throttleAxis, true);
  fillAxisOptions(controlsUi.brakeAxis, true);
  fillButtonOptions(controlsUi.handbrakeButton);
  fillButtonOptions(controlsUi.cameraButton);
  fillButtonOptions(controlsUi.startButton);
  fillButtonOptions(controlsUi.pauseButton);
}

function refreshPadSelect() {
  const diagnostics = inputApi.diagnostics();
  const selected = inputApi.getSettings().padId;
  controlsUi.padSelect.innerHTML = "";
  controlsUi.padSelect.add(
    new Option(
      diagnostics.active ? `AUTOMATIC · ${diagnostics.active.id}` : "AUTOMATIC · NO DEVICE",
      ""
    )
  );
  for (const pad of diagnostics.pads) {
    controlsUi.padSelect.add(
      new Option(`${pad.id}${pad.wheel ? " · WHEEL" : ""}`, pad.id)
    );
  }
  if (selected && !diagnostics.pads.some((pad) => pad.id === selected)) {
    controlsUi.padSelect.add(new Option(`${selected} · OFFLINE`, selected));
  }
  controlsUi.padSelect.value = selected;
}

function syncControlsForm() {
  const settings = inputApi.getSettings();
  controlsUi.padSelect.value = settings.padId;
  controlsUi.steerAxis.value = settings.steerAxis;
  controlsUi.throttleAxis.value = settings.throttleAxis;
  controlsUi.brakeAxis.value = settings.brakeAxis;
  controlsUi.steerInvert.checked = settings.steerInvert;
  controlsUi.throttleInvert.checked = settings.throttleInvert;
  controlsUi.brakeInvert.checked = settings.brakeInvert;
  controlsUi.handbrakeButton.value = settings.handbrakeButton;
  controlsUi.cameraButton.value = settings.cameraButton;
  controlsUi.startButton.value = settings.startButton;
  controlsUi.pauseButton.value = settings.pauseButton;
  controlsUi.deadzone.value = String(Math.round(settings.deadzone * 100));
  controlsUi.deadzoneValue.textContent = `${Math.round(settings.deadzone * 100)}%`;
}

function noteControls(text) {
  controlsUi.note.textContent = text;
  controlsUi.note.hidden = !text;
}

function updateControlsLive() {
  const info = inputApi.diagnostics();
  const active = info.active;
  controlsUi.deviceDot.classList.toggle("online", Boolean(active));
  controlsUi.deviceName.textContent = active ? active.id : "NO GAMEPAD";
  if (active) {
    const pad = info.pads.find((item) => item.id === active.id);
    controlsUi.deviceKind.textContent = `${active.wheel ? "WHEEL" : "GAMEPAD"} · ${pad?.axes ?? 0} AXES · ${pad?.buttons ?? 0} BUTTONS`;
  } else {
    controlsUi.deviceKind.textContent = "KEYBOARD ALWAYS ACTIVE · PHONE VIA LINK";
  }

  const steer = info.merged.steer;
  controlsUi.meterSteer.style.transform = `scaleX(${Math.abs(steer).toFixed(3)})`;
  controlsUi.meterSteer.style.background = steer < -0.01 ? "#ff8a82" : "var(--red)";
  controlsUi.meterThrottle.style.transform = `scaleX(${info.merged.throttle.toFixed(3)})`;
  controlsUi.meterBrake.style.transform = `scaleX(${info.merged.brake.toFixed(3)})`;
  controlsUi.valueSteer.textContent = steer.toFixed(2);
  controlsUi.valueThrottle.textContent = `${Math.round(info.merged.throttle * 100)}%`;
  controlsUi.valueBrake.textContent = `${Math.round(info.merged.brake * 100)}%`;
}

let qrModulePromise = null;
let lastQrUrl = "";

async function renderPhoneQr(url) {
  if (!url) {
    controlsUi.phoneQr.innerHTML = "";
    lastQrUrl = "";
    return;
  }
  if (url === lastQrUrl) return;
  lastQrUrl = url;
  try {
    qrModulePromise ??= import("qrcode-generator");
    const module = await qrModulePromise;
    const qrcode = module.default ?? module;
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    controlsUi.phoneQr.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0 });
  } catch {
    controlsUi.phoneQr.textContent = "QR unavailable — type the link above.";
  }
}

function syncRemoteUi(state = remote.state) {
  const live = ["connecting", "waiting", "connected"].includes(state.status);
  controlsUi.button.classList.toggle("is-live", state.status === "connected");
  controlsUi.phoneConnect.hidden = live;
  controlsUi.phonePairing.hidden = !live;
  controlsUi.phoneRoom.textContent = state.room || "----";
  controlsUi.phoneUrl.textContent = state.url || "";
  controlsUi.phoneDot.className =
    state.status === "connected" ? "online" : state.status === "error" ? "error" : "";

  if (state.status === "connecting") {
    controlsUi.phoneStatus.textContent = "CONNECTING";
    controlsUi.phoneHint.textContent = "Looking for the local controller server…";
  } else if (state.status === "waiting") {
    controlsUi.phoneStatus.textContent = "WAITING FOR PHONE";
    controlsUi.phoneHint.textContent =
      "Scan the code or type the room code. Phone and PC must share the same Wi-Fi. If the page will not load, allow Node.js through the firewall.";
  } else if (state.status === "connected") {
    controlsUi.phoneStatus.textContent = `${state.pads} PHONE${state.pads === 1 ? "" : "S"} LINKED`;
    controlsUi.phoneHint.textContent = "Phone linked. Touch steering, throttle and brake are live.";
  } else if (state.status === "error") {
    controlsUi.phoneStatus.textContent = "OFFLINE";
    controlsUi.phoneHint.textContent =
      state.error || "Connect the controller server, then try again.";
  } else {
    controlsUi.phoneStatus.textContent = "IDLE";
    controlsUi.phoneHint.textContent =
      "The local controller server starts with npm run dev, preview or controller.";
  }
  renderPhoneQr(state.url);
}

function openControls() {
  buildControlsForm();
  refreshPadSelect();
  syncControlsForm();
  syncRemoteUi(remote.state);
  updateControlsLive();
  noteControls("");
  controlsUi.modal.hidden = false;
}

function closeControls() {
  controlsUi.modal.hidden = true;
  controlsUi.button.focus?.();
}

async function copyPhoneLink() {
  const url = remote.state.url;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    noteControls("PHONE LINK COPIED");
  } catch {
    window.prompt("Copy this phone controller link", url);
  }
}

function selectTab(tabId) {
  for (const tab of configTabs) {
    const active = tab.dataset.tab === tabId;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  }
  for (const panel of tabPanels) {
    panel.hidden = panel.dataset.panel !== tabId;
  }
}

function syncAudioUi() {
  volumeInput.value = String(Math.round(volume * 100));
  volumeValue.textContent = String(Math.round(volume * 100));
  muteButton.textContent = audioMuted ? "SOUND OFF" : "SOUND ON";
  muteButton.classList.toggle("is-off", audioMuted);
}

function setAudioVolume(next) {
  volume = Math.min(1, Math.max(0, next));
  audio.setVolume(volume);
  store("tarmac.volume", String(Math.round(volume * 100)));
  syncAudioUi();
}

function toggleAudioMute() {
  audio.start();
  audioMuted = audio.toggleMute();
  store("tarmac.muted", audioMuted ? "1" : "0");
  syncAudioUi();
}

carPicker.addEventListener("click", (event) => {
  const button = event.target.closest("[data-car]");
  if (button) selectCar(button.dataset.car);
});
liveryPicker.addEventListener("click", (event) => {
  const button = event.target.closest("[data-livery]");
  if (button) selectLivery(button.dataset.livery);
});
layoutPicker.addEventListener("click", (event) => {
  const button = event.target.closest("[data-layout]");
  if (button) selectLayout(button.dataset.layout);
});

for (const tab of configTabs) {
  tab.addEventListener("click", () => selectTab(tab.dataset.tab));
}

for (const button of finishPicker.querySelectorAll("[data-finish]")) {
  button.addEventListener("click", () => {
    custom.finish = button.dataset.finish;
    carModel.setFinish(custom.finish);
    saveCustom(carModel.id, custom);
    updateMenuInfo();
  });
}

const paintBindings = [
  [paintPrimary, "primary"],
  [paintSecondary, "secondary"],
  [paintAccent, "accent"],
];
for (const [input, zone] of paintBindings) {
  input.addEventListener("input", () => {
    if (carFixedPaint(CARS[carModel.id])) return;
    custom.colors[zone] = cssToHex(input.value);
    custom.preset = null;
    carModel.setColors(custom.colors);
    saveCustom(carModel.id, custom);
    updateMenuInfo();
  });
}

tintRange.addEventListener("input", () => {
  custom.tint = Number(tintRange.value) / 100;
  carModel.setWindowTint(custom.tint);
  tintValue.textContent = `${Math.round(custom.tint * 100)}%`;
  saveCustom(carModel.id, custom);
});

rimColor.addEventListener("input", () => {
  custom.rims = cssToHex(rimColor.value);
  carModel.setRimColor(custom.rims);
  hexRim.textContent = hexToCss(custom.rims).toUpperCase();
  saveCustom(carModel.id, custom);
});

caliperColor.addEventListener("input", () => {
  custom.calipers = cssToHex(caliperColor.value);
  carModel.setCaliperColor(custom.calipers);
  hexCaliper.textContent = hexToCss(custom.calipers).toUpperCase();
  saveCustom(carModel.id, custom);
});

wheelSize.addEventListener("input", () => {
  custom.wheelScale = Number(wheelSize.value) / 100;
  carModel.setWheelScale(custom.wheelScale);
  wheelSizeValue.textContent = formatWheelScale(custom.wheelScale);
  saveCustom(carModel.id, custom);
});

rideHeight.addEventListener("input", () => {
  custom.stance = Number(rideHeight.value) / 1000;
  carModel.setStance(custom.stance);
  rideHeightValue.textContent = formatStance(custom.stance);
  saveCustom(carModel.id, custom);
});

for (const [key, input, output] of tuneBindings) {
  input.addEventListener("input", () => {
    custom.tune[key] = clampTune(key, Number(input.value));
    output.textContent = tunePercent(custom.tune[key]);
    saveCustom(carModel.id, custom);
    updateStats();
  });
}

resetTuneButton.addEventListener("click", () => {
  custom.tune = { power: 1, grip: 1, brakes: 1, steering: 1 };
  saveCustom(carModel.id, custom);
  updateMenuInfo();
});

randomizeButton.addEventListener("click", () => {
  const randomized = randomizeCustom(carModel.id);
  if (carFixedPaint(CARS[carModel.id])) {
    randomized.colors = { ...custom.colors };
    randomized.preset = custom.preset;
  }
  custom = randomized;
  applyCustomToModel(carModel, custom);
  saveCustom(carModel.id, custom);
  updateMenuInfo();
});

resetCustomButton.addEventListener("click", () => {
  custom = defaultCustomFor(carModel.id);
  applyCustomToModel(carModel, custom);
  saveCustom(carModel.id, custom);
  updateMenuInfo();
});

volumeInput.addEventListener("input", () => {
  audio.start();
  setAudioVolume(Number(volumeInput.value) / 100);
});
muteButton.addEventListener("click", toggleAudioMute);

creditsButton.addEventListener("click", () => {
  creditsModal.hidden = false;
});
creditsClose.addEventListener("click", () => {
  creditsModal.hidden = true;
});
creditsModal.addEventListener("click", (event) => {
  if (event.target === creditsModal) creditsModal.hidden = true;
});

// ------------------------------------------------------------ controls wiring
function bindMapping(select, key, transform = String) {
  select.addEventListener("change", () => {
    inputApi.updateSettings({ [key]: transform(select.value) });
    noteControls("MAPPING SAVED");
  });
}

function bindToggle(input, key) {
  input.addEventListener("change", () => {
    inputApi.updateSettings({ [key]: input.checked });
    noteControls("MAPPING SAVED");
  });
}

controlsUi.button.addEventListener("click", openControls);
controlsUi.close.addEventListener("click", closeControls);
controlsUi.modal.addEventListener("click", (event) => {
  if (event.target === controlsUi.modal) closeControls();
});

controlsUi.padSelect.addEventListener("change", () => {
  inputApi.updateSettings({ padId: controlsUi.padSelect.value });
  refreshPadSelect();
  syncControlsForm();
  noteControls(controlsUi.padSelect.value ? "DEVICE PINNED" : "AUTOMATIC SELECTION");
});

bindMapping(controlsUi.steerAxis, "steerAxis");
bindMapping(controlsUi.throttleAxis, "throttleAxis");
bindMapping(controlsUi.brakeAxis, "brakeAxis");
bindMapping(controlsUi.handbrakeButton, "handbrakeButton");
bindMapping(controlsUi.cameraButton, "cameraButton");
bindMapping(controlsUi.startButton, "startButton");
bindMapping(controlsUi.pauseButton, "pauseButton");
bindToggle(controlsUi.steerInvert, "steerInvert");
bindToggle(controlsUi.throttleInvert, "throttleInvert");
bindToggle(controlsUi.brakeInvert, "brakeInvert");

controlsUi.deadzone.addEventListener("input", () => {
  const deadzone = Number(controlsUi.deadzone.value) / 100;
  controlsUi.deadzoneValue.textContent = `${Math.round(deadzone * 100)}%`;
  inputApi.updateSettings({ deadzone });
});

controlsUi.recalibrate.addEventListener("click", () => {
  const done = inputApi.recalibrate();
  noteControls(done ? "PEDAL REST POINTS UPDATED" : "NO GAMEPAD CONNECTED");
});

controlsUi.reset.addEventListener("click", () => {
  inputApi.resetSettings();
  buildControlsForm();
  refreshPadSelect();
  syncControlsForm();
  noteControls("MAPPING RESET TO DEFAULTS");
});

controlsUi.phoneConnect.addEventListener("click", () => {
  remote.connect();
});
controlsUi.phoneCopy.addEventListener("click", copyPhoneLink);
controlsUi.phoneDisconnect.addEventListener("click", () => {
  remote.disconnect();
  noteControls("PHONE LINK CLOSED");
});

window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!controlsUi.modal.hidden) {
    closeControls();
    event.stopImmediatePropagation();
  } else if (!creditsModal.hidden) {
    creditsModal.hidden = true;
    event.stopImmediatePropagation();
  }
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  applyRendererSize();
});

buildCarRail();
buildLayouts();
buildPresets();
buildCredits();
buildControlsForm();
refreshPadSelect();
syncControlsForm();
syncRemoteUi(remote.state);
buildMinimap();
placeMenuCamera();
syncAudioUi();
updateMenuInfo();
carModel.ready.then(() => updateMenuInfo());

if (import.meta.env.DEV) {
  // Test hook, stripped from production builds.
  window.__tarmac = {
    carState,
    input: inputApi,
    remote,
    get controls() {
      return inputApi.diagnostics();
    },
    get remoteState() {
      return remote.state;
    },
    get track() {
      return track;
    },
    get modelReady() {
      return carModel.status === "ready";
    },
    get modelStatus() {
      return carModel.status;
    },
    get modelInfo() {
      return carModel.info;
    },
    get carId() {
      return carModel.id;
    },
    get cars() {
      return CAR_ORDER;
    },
    get layouts() {
      return Object.keys(LAYOUTS);
    },
    get renderScale() {
      return renderScale;
    },
    get carY() {
      return carY;
    },
    get liveryId() {
      return liveryId;
    },
    get custom() {
      return JSON.parse(JSON.stringify(custom));
    },
    get stats() {
      return effectiveStats(carModel.id, custom);
    },
    get volume() {
      return volume;
    },
    get muted() {
      return audioMuted;
    },
    selectCar,
    selectLivery,
    selectLayout,
    selectTab,
    cheer(intensity = 1) {
      audio.cheer(intensity);
    },
    clap(intensity = 0.6) {
      audio.clap(intensity);
    },
    armLap() {
      const i = track.segments - 4;
      const p = track.points[i];
      const t = track.tangents[i];
      const heading = Math.atan2(t.x, t.z);
      const speed = 24;
      carState.x = p.x;
      carState.z = p.z;
      carState.heading = heading;
      carState.vx = Math.sin(heading) * speed;
      carState.vz = Math.cos(heading) * speed;
      carState.speed = speed;
      carState.vF = speed;
      carState.vR = 0;
      carState.steer = 0;
      carY = p.y;
      carPitch = 0;
      carModel.group.position.set(p.x, p.y, p.z);
      carModel.group.rotation.set(0, heading, 0);
      lastHit = track.nearest(p.x, p.z);
      lastIndex = i;
      progress = track.length - 8;
      lapStart = raceClock;
      running = true;
      paused = false;
      countdown = 0;
      goTimer = 0;
      startLightsEl.classList.remove("active", "go");
      for (const dot of startLightDots) dot.classList.remove("on", "go");
      track.setStartLights(0);
      hideOverlay();
      pauseView.hidden = true;
      menuView.hidden = true;
      placeCamera();
    },
    skipCountdown() {
      countdown = 0;
      raceClock = 0;
      goTimer = 0;
      track.setStartLights(0);
      startLightsEl.classList.remove("active", "go");
      for (const dot of startLightDots) dot.classList.remove("on", "go");
    },
    parkAt(index = Math.floor(track.segments * 0.33)) {
      const i = ((index % track.segments) + track.segments) % track.segments;
      const p = track.points[i];
      const t = track.tangents[i];
      const heading = Math.atan2(t.x, t.z);
      carState.x = p.x;
      carState.z = p.z;
      carState.heading = heading;
      carState.vx = 0;
      carState.vz = 0;
      carState.speed = 0;
      carState.vF = 0;
      carState.vR = 0;
      carState.steer = 0;
      carState.wheelSpin = 0;
      carY = p.y;
      carPitch = 0;
      carModel.group.position.set(p.x, p.y, p.z);
      carModel.group.rotation.set(0, heading, 0);
      carModel.setSteer(0);
      carModel.spin(0);
      lastHit = track.nearest(p.x, p.z);
      lastIndex = i;
      progress = track.cum[i];
      lapStart = raceClock;
      running = true;
      paused = false;
      countdown = 0;
      goTimer = 0;
      hideOverlay();
      pauseView.hidden = true;
      menuView.hidden = true;
      startLightsEl.classList.remove("active", "go");
      for (const dot of startLightDots) dot.classList.remove("on", "go");
      track.setStartLights(0);
      placeCamera();
    },
    snapshot() {
      return {
        lap,
        progress,
        layout: track.id,
        car: carModel.id,
        bestLap,
        lastLap,
        raceClock,
        lapStart,
        speed: carState.speed,
        paused,
        running,
        countdown,
        cameraMode,
        preset: custom.preset,
        tune: { ...custom.tune },
      };
    },
  };
}

// -------------------------------------------------------------------- loop
let last = performance.now() / 1000;
let accumulator = 0;
let sceneryClock = 0;
let hudClock = 0;
let mapClock = 0;
let clapClock = 0;
let controlsClock = 0;
let telemetryClock = 0;
let frameAvg = 16.7;
let qualityClock = 0;

function frame(nowMs) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  const dt = Math.min(now - last, 0.1);
  last = now;

  const input = inputApi.poll();
  const activeInput =
    running && !paused && countdown <= 0
      ? input
      : { throttle: 0, brake: 0, steer: 0, handbrake: false };

  if (running && !paused) {
    if (countdown > 0) {
      updateCountdown(dt);
    } else {
      raceClock += dt;
      accumulator += dt;
      let steps = 0;
      while (accumulator >= FIXED_STEP && steps < 10) {
        simulate(activeInput);
        accumulator -= FIXED_STEP;
        steps += 1;
      }
      if (steps === 10) accumulator = 0;
    }
  } else {
    accumulator = 0;
  }
  updateGoFlash(dt);
  sceneryClock += dt;
  track.animate(dt, sceneryClock);

  updateCarVisual(dt);
  if (running) {
    updateCamera(dt, now);
  } else {
    camera.lookAt(lookTarget);
  }

  // HUD text and the minimap are DOM/canvas work that does not need to run at
  // the full render rate. Capping them leaves the main thread free for physics.
  hudClock += dt;
  if (hudClock >= 1 / 30) {
    updateHud(input);
    hudClock = 0;
  }
  mapClock += dt;
  if (mapClock >= 1 / 20) {
    drawMinimap();
    mapClock = 0;
  }

  // The controls panel and phone telemetry only need a handful of updates per
  // second; the phone link throttles itself to 10 Hz as a second guard.
  controlsClock += dt;
  if (controlsClock >= 1 / 10) {
    controlsClock = 0;
    if (!controlsUi.modal.hidden) updateControlsLive();
  }
  telemetryClock += dt;
  if (telemetryClock >= 1 / 10) {
    telemetryClock = 0;
    const kmh = Math.round(carState.speed * 3.6);
    remote.sendStatus({
      speed: kmh,
      gear: kmh < 1 ? 0 : gearInfo(kmh).gear,
      lap,
      lapTime: lapStart === null ? 0 : raceClock - lapStart,
      running,
      paused,
      countdown,
      surface: currentSurface,
    });
  }

  const steerAngle =
    (carState.steer * CAR.maxSteer * Math.sqrt(handling.steering ?? 1)) /
    (1 + CAR.steerFalloff * Math.abs(carState.vF));
  const cornerLoad = Math.min(
    1,
    Math.abs(carState.vF * carState.vF * Math.tan(steerAngle)) /
      (CAR.wheelbase * CAR.maxLatRoad)
  );

  const engineRpm = (() => {
    const kmh = carState.speed * 3.6;
    if (kmh < 1) return activeInput.throttle * 0.45;
    const { gear, frac } = gearInfo(kmh);
    return frac * 0.9 + (gear - 1) * 0.016;
  })();

  if (running && !paused && countdown <= 0 && carState.speed > 10) {
    const gearNow = gearInfo(carState.speed * 3.6).gear;
    if (gearNow > lastGear && lastGear > 0) audio.shift();
    lastGear = gearNow;

    // A sustained corner earns scattered claps from the nearest grandstand.
    clapClock -= dt;
    if (cornerLoad > 0.5 && clapClock <= 0) {
      audio.clap(0.3 + cornerLoad * 0.55);
      clapClock = 0.85 + Math.random() * 1.5;
    }
  } else {
    clapClock = Math.min(clapClock, 0);
  }

  audio.update({
    rpm: engineRpm,
    throttle: activeInput.throttle,
    speed: Math.min(carState.speed / MAX_SPEED, 1),
    slip: Math.min(Math.abs(carState.vR) / 11, 1),
    corner: cornerLoad,
  });

  // Adaptive resolution: one step down when the average frame misses 60 fps,
  // one step back up when there is clear headroom.
  qualityClock += dt;
  frameAvg += (Math.min(dt * 1000, 80) - frameAvg) * 0.05;
  if (qualityClock >= 1.5) {
    qualityClock = 0;
    if (frameAvg > 24 && renderScale > 0.72) {
      renderScale = Math.max(0.72, renderScale - 0.1);
      applyRendererSize();
    } else if (frameAvg < 15.5 && renderScale < 1) {
      renderScale = Math.min(1, renderScale + 0.05);
      applyRendererSize();
    }
  }

  sky.position.copy(camera.position);
  sun.position.set(carState.x + 115, carY + 165, carState.z + 62);
  sun.target.position.set(carState.x, carY, carState.z);
  fill.position.set(carState.x - 90, carY + 70, carState.z - 110);
  fill.target.position.set(carState.x, carY, carState.z);

  renderer.render(scene, camera);
}

requestAnimationFrame(frame);
