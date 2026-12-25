import * as THREE from "three";
import "./style.css";
import {
  createTrack,
  LAYOUTS,
  DEFAULT_LAYOUT,
  TRACK,
} from "./track.js";
import {
  createCarModel,
  configureCarTextures,
  getCarCacheStats,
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
import { CAR, createCarState, resetAssistTelemetry, stepCar, SURFACES } from "./car-physics.js";
import {
  ASSIST_KEYS,
  REALISM_ORDER,
  REALISM_PRESETS,
  assistsForPreset,
  assistsLockedForMode,
  decodeAssists,
  decodeRealismPreset,
  encodeAssists,
  encodeRealismPreset,
  presetFor,
  sanitizeAssistValue,
} from "./assists.js";
import { profileFor } from "./car-profiles.js";
import { createInput } from "./input.js";
import {
  createRecoveryState,
  markContextLost,
  markContextRestored,
  markRenderFailed,
  markRenderedOk,
  shouldAdvanceSimulation,
} from "./boot-guard.js";
import { hotkeyAllowed, isGuardedTarget, resolveEscapeAction } from "./focus-guard.js";
import { persistence } from "./persistence.js";
import { createRemoteControls } from "./remote.js";
import { createEngineAudio } from "./audio.js";
import {
  indexAtDistance,
  paceFor,
  pointAt,
  pointAtOffset,
  wrapDistance,
} from "./track-math.js";
import { createSegmentLocator } from "./track-query.js";
import { createTrackCache } from "./track-cache.js";
import { CAR_COLLIDER, obbContact } from "./collision.js";
import { createImpactEffects } from "./impact-fx.js";
import {
  GHOST_RATE,
  GHOST_MAX_SAMPLES,
  decodeGhost,
  deltaAtDistance,
  encodeGhost,
  formatDelta,
  ghostStorageKey,
  medalFor,
  medalTargets,
  nextMedalFor,
  poseAtTime,
} from "./lap-data.js";
import {
  challengeFor,
  challengeFromSearch,
  challengeStorageKey,
  dailyChallenge,
  shareUrlFor,
  weeklyChallenge,
} from "./challenge.js";
import {
  createRivalField,
  DIFFICULTIES,
  DEFAULT_DIFFICULTY,
  PLAYER_GRID,
  PLAYER_GRID_SLOT,
  RIVAL_COUNT,
} from "./rivals.js";
import { createRivalMesh } from "./rival-mesh.js";
import { createReplayBuffer } from "./replay.js";
import { drawResultCard, shareCanvas } from "./share-card.js";
import {
  WEATHERS,
  TYRES,
  WEATHER_ORDER,
  TYRE_ORDER,
  DEFAULT_WEATHER,
  DEFAULT_TYRE,
  weatherFor,
  tyreFor,
  conditionFactors,
  tyreGripAtWetness,
  tyreStatus,
  formatWeatherGrip,
} from "./weather.js";
import { createWeatherFx } from "./weather-fx.js";
import {
  DEFAULT_DRIVER,
  DEFAULT_HELMET,
  ENGINEER,
  HELMET_PATTERNS,
  HELMET_PATTERN_ORDER,
  HELMET_VISORS,
  HELMET_VISOR_ORDER,
  RIVAL_DRIVERS,
  TEAMS,
  engineerLine,
  helmetSvg,
  normaliseDriver,
  rivalLine,
} from "./characters.js";
import {
  CAREER_LAPS,
  CAREER_ROUND_COUNT,
  CAREER_STORAGE_KEY,
  DRIVER_STORAGE_KEY,
  HELMET_STORAGE_KEY,
  acceptContract,
  careerRounds,
  contractOffers,
  createCareer,
  decodeCareer,
  decodeDriver,
  decodeHelmet,
  pointsForPosition,
  rankedStandings,
  recordRound,
  teamObjective,
} from "./career.js";

const FIXED_STEP = 1 / 120;
const MAX_SPEED = 74;
const COUNTDOWN_TIME = 4.6;
const GEAR_BANDS = [0, 52, 86, 120, 154, 188, 222, 999];
const DAMAGE_LOSS = { power: 0.24, grip: 0.22, brakes: 0.2, steering: 0.18 };

const $ = (id) => document.getElementById(id);
const app = $("app");
const overlay = $("overlay");
const menuView = $("menu-view");
const pauseView = $("pause-view");
const startButton = $("start-button");
const resumeButton = $("resume-button");
const quitButton = $("quit-button");
const lapTotalEl = $("lap-total");
const positionEl = $("position");
const damageRow = $("damage");
const damageValue = $("damage-value");
const damageFill = $("damage-fill");
const damageVignette = $("damage-vignette");
const hudPhone = $("hud-phone");
const hudPhoneDot = $("hud-phone-dot");
const hudPhoneLabel = $("hud-phone-label");
const pausePhone = $("pause-phone");
const modeBadge = $("mode-badge");
const deltaLabel = $("delta-label");
const medalsEl = $("medals");
const startLabel = $("start-label");
const launchState = $("launch-state");
const modeToggle = $("mode-toggle");
const difficultyToggle = $("difficulty-toggle");
const difficultyBadge = $("difficulty-badge");
const challengeButton = $("challenges-button");
const challengeModal = $("challenge-modal");
const challengeGrid = $("challenge-grid");
const challengeClose = $("challenge-close");
const pauseReplay = $("pause-replay");
const pausePhoto = $("pause-photo");
const resultsEl = $("results");
const resultsEyebrow = $("results-eyebrow");
const resultsTitle = $("results-title");
const resultsSubtitle = $("results-subtitle");
const resultsStats = $("results-stats");
const resultsList = $("results-list");
const resultsAgain = $("results-again");
const resultsGarage = $("results-garage");
const resultsAgainLabel = $("results-again-label");
const resultsGarageLabel = $("results-garage-label");
const resultsPodium = $("results-podium");
const resultsShareRow = $("results-share-row");
const resultsCardButton = $("results-card-button");
const resultsCopyButton = $("results-copy-button");
const replayUi = $("replay-ui");
const replayPlay = $("replay-play");
const replayScrub = $("replay-scrub");
const replayTime = $("replay-time");
const replayCamera = $("replay-camera");
const replayExit = $("replay-exit");
const photoUi = $("photo-ui");
const photoShot = $("photo-shot");
const photoExit = $("photo-exit");
const photoNote = $("photo-note");
const shareModal = $("share-modal");
const shareCanvasEl = $("share-canvas");
const shareDownload = $("share-download");
const shareNative = $("share-native");
const shareClose = $("share-close");
const shareNote = $("share-note");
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
const weatherBadge = $("weather-badge");
const weatherLabel = $("weather-label");
const weatherGrip = $("weather-grip");
const tyreRow = $("tyre-row");
const tyreDot = $("tyre-dot");
const tyreName = $("tyre-name");
const tyreFill = $("tyre-fill");
const tyreLife = $("tyre-life");
const tyrePicker = $("tyre-picker");
const tyreNote = $("tyre-note");
const tyreDryFill = $("tyre-dry-fill");
const tyreDryVal = $("tyre-dry-val");
const tyreWetFill = $("tyre-wet-fill");
const tyreWetVal = $("tyre-wet-val");
const tyreLifeFill = $("tyre-life-fill");
const tyreLifeVal = $("tyre-life-val");
const weatherPicker = $("weather-picker");
const weatherNote = $("weather-note");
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
  phoneConnectLabel: $("phone-connect-label"),
  phoneNewCode: $("phone-new-code"),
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
const driverChipHelmet = $("driver-chip-helmet");
const driverChipName = $("driver-chip-name");
const driverChipMeta = $("driver-chip-meta");
const radioFeed = $("radio-feed");
const stageDriverHelmet = $("stage-driver-helmet");
const stageDriverName = $("stage-driver-name");
const stageDriverMeta = $("stage-driver-meta");
const helmetPreview = $("helmet-preview");
const helmetPreviewName = $("helmet-preview-name");
const helmetPreviewMeta = $("helmet-preview-meta");
const helmetPatternPicker = $("helmet-pattern-picker");
const helmetVisorPicker = $("helmet-visor-picker");
const helmetPrimary = $("helmet-primary");
const helmetSecondary = $("helmet-secondary");
const helmetAccent = $("helmet-accent");
const hexHelmetPrimary = $("hex-helmet-primary");
const hexHelmetSecondary = $("hex-helmet-secondary");
const hexHelmetAccent = $("hex-helmet-accent");
const driverNameInput = $("driver-name");
const driverNumberInput = $("driver-number");
const careerButton = $("career-button");
const careerModal = $("career-modal");
const careerClose = $("career-close");
const careerProfile = $("career-profile");
const careerObjective = $("career-objective");
const careerOffers = $("career-offers");
const careerStandings = $("career-standings");
const careerRivalries = $("career-rivalries");
const careerCalendar = $("career-calendar");
const careerStart = $("career-start");
const careerStartLabel = $("career-start-label");
const tuneBindings = [
  ["power", tunePower, tunePowerValue],
  ["grip", tuneGrip, tuneGripValue],
  ["brakes", tuneBrakes, tuneBrakesValue],
  ["steering", tuneSteering, tuneSteeringValue],
];
const realismPicker = $("realism-picker");
const assistHint = $("assist-hint");
const assistBindings = [
  ["tc", $("assist-tc"), $("assist-tc-value")],
  ["abs", $("assist-abs"), $("assist-abs-value")],
  ["steering", $("assist-steering"), $("assist-steering-value")],
  ["pedals", $("assist-pedals"), $("assist-pedals-value")],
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

// GPU context loss holds the simulation without touching race state and shows
// the static recovery overlay until a post-restore render actually succeeds.
const webglRecoveryEl = $("webgl-recovery");
const webglRecovery = createRecoveryState();

function syncWebglRecoveryOverlay() {
  if (!webglRecoveryEl) return;
  webglRecoveryEl.hidden = !webglRecovery.overlayVisible;
  try {
    webglRecoveryEl.dataset.state = webglRecovery.lost
      ? "lost"
      : webglRecovery.awaitingRender
        ? "restoring"
        : "ok";
  } catch {
    /* dataset is a convenience for diagnostics */
  }
}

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
      sunStrength: { value: 1 },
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
      uniform float sunStrength;
      void main() {
        vec3 dir = normalize(vPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, pow(h, 0.42));
        col = mix(col, topColor, pow(h, 1.5));
        float sun = max(dot(dir, normalize(sunDir)), 0.0);
        col += sunColor * pow(sun, 1400.0) * 2.2 * sunStrength;
        col += sunColor * pow(sun, 22.0) * 0.14 * sunStrength;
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

const hemi = new THREE.HemisphereLight(0xdcecff, 0x3c5036, 1.0);
scene.add(hemi);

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
  const result = persistence.getItem(key);
  return result.ok && allowed.includes(result.value) ? result.value : fallback;
}

function store(key, value) {
  persistence.setItem(key, value);
}

function readNumber(key, fallback, min, max) {
  const result = persistence.getItem(key);
  if (!result.ok) return fallback;
  const stored = result.value;
  // A missing key must not read as 0: `Number(null)` is 0, which would mute
  // the audio the first time someone opens the garage.
  if (stored === null || stored.trim() === "") return fallback;
  const value = Number(stored);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function readRaw(key) {
  const result = persistence.getItem(key);
  return result.ok ? result.value : null;
}

// The storage warning is a non-blocking status banner, hidden until the first
// failed write/remove. It never captures focus or blocks input.
const storageWarning = $("storage-warning");
const storageWarningDismiss = $("storage-warning-dismiss");

if (storageWarning) {
  storageWarning.setAttribute("role", "status");
  storageWarning.setAttribute("aria-live", "polite");
  storageWarning.setAttribute("aria-atomic", "true");
}

persistence.subscribe(() => {
  if (storageWarning) storageWarning.hidden = false;
});

storageWarningDismiss?.addEventListener("click", () => {
  persistence.dismiss();
  if (storageWarning) storageWarning.hidden = true;
});

// Driver identity and career progress persist in localStorage. The helmet is
// stored under its own key as well so older profiles can be upgraded cleanly.
const storedDriver = decodeDriver(readRaw(DRIVER_STORAGE_KEY));
const storedHelmet = decodeHelmet(readRaw(HELMET_STORAGE_KEY));
let playerDriver = normaliseDriver({
  name: storedDriver?.name ?? DEFAULT_DRIVER.name,
  number: storedDriver?.number ?? DEFAULT_DRIVER.number,
  helmet: storedHelmet ?? storedDriver?.helmet ?? DEFAULT_HELMET,
});
let career = decodeCareer(readRaw(CAREER_STORAGE_KEY));

function saveDriverState() {
  store(DRIVER_STORAGE_KEY, JSON.stringify(playerDriver));
  store(HELMET_STORAGE_KEY, JSON.stringify(playerDriver.helmet));
}

function saveCareerState() {
  if (career) store(CAREER_STORAGE_KEY, JSON.stringify(career));
}

let layoutId = readStored("tarmac.layout", Object.keys(LAYOUTS), DEFAULT_LAYOUT);
const trackCache = createTrackCache({
  maxCached: 2,
  dispose: (cachedTrack) => disposeTrack(cachedTrack.group),
});
let track = createTrack(layoutId);
trackCache.put(track.id, track);
trackCache.pin(track.id);
let playerLocator = createSegmentLocator(track.points);
let visualLocator = createSegmentLocator(track.points);
scene.add(track.group);
scene.fog.far = track.fogFar;

// Weather and tyre selection persist across sessions. A challenge applies its
// own fixed conditions and restores these when the player returns to the garage.
let weatherId = readStored("tarmac.weather", WEATHER_ORDER, DEFAULT_WEATHER);
let tyreId = readStored("tarmac.tyre", TYRE_ORDER, DEFAULT_TYRE);
let tyreWear = 0;
let realismId = decodeRealismPreset(readRaw("tarmac.realism"));
let assists = decodeAssists(readRaw("tarmac.assists"), assistsForPreset(realismId));
let wearPerLap = 1 / TYRES[DEFAULT_TYRE].wearLaps;
const weatherFx = createWeatherFx(scene);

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
const mutedPreference = persistence.getItem("tarmac.muted");
let audioMuted = mutedPreference.ok && mutedPreference.value === "1";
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
let lastHit = playerLocator.nearest(carState.x, carState.z);
let currentSurface = SURFACES.road;
let carY = track.start.y;
let carPitch = 0;
let impactShake = 0;
let lastGear = 0;
let baseStats = effectiveStats(carId, custom);
let handling = { ...baseStats };
let playerDamage = 0;
let playerRetired = false;
let retireClock = 0;
let smokeClock = 0;

// ------------------------------------------------------------ game modes
// Hotlap is the default sandbox, race adds the AI field, and challenge is a
// temporary fixed-setup time attack launched from the challenge sheet.
const garagePools = { layouts: Object.keys(LAYOUTS), cars: CAR_ORDER };
let garageMode = readStored("tarmac.mode", ["hotlap", "race"], "hotlap");
let difficultyKey = readStored(
  "tarmac.difficulty",
  Object.keys(DIFFICULTIES),
  DEFAULT_DIFFICULTY
);
let gameMode = garageMode;
let raceTotalLaps = 3;
let raceFinished = false;
let activeChallenge = null;
let challengeTune = null;
let challengeReturn = null;
let challengeBest = null;
let sessionBestLap = null;
let lastPosition = PLAYER_GRID_SLOT + 1;
let rivalField = null;
let requestedChallenge = null;
let lastResults = null;
let shareCardBlobUrl = null;
let careerReturn = null;
let careerCleanPasses = [];
let careerContactedSet = new Set();
let careerAheadSet = new Set();
let lastCleanPassAt = -99;
let radioMessages = [];
let radioSeq = 0;
let radioChatterClock = 0;
let lastRadioContactAt = -99;
let lastRadioWallAt = -99;
let lastRadioOfftrackAt = -99;
let lastRadioRivalAt = -99;
let lastWearRadioBucket = 0;
let lastPositionRadio = PLAYER_GRID_SLOT + 1;
let countdownTauntDone = false;
let rivalIdentityKey = "";

// Ghost trace for the current lap, plus the stored ghost it is racing.
let ghostData = null;
let ghostSamples = [];
let ghostSampleClock = 0;
const ghostCar = createRivalMesh(0x62dcff, { ghost: true });
ghostCar.group.visible = false;
scene.add(ghostCar.group);
const impactFx = createImpactEffects(scene);

// Session replay and photo mode both live off the pause menu.
const replay = createReplayBuffer({ hz: 10, limit: 240 });
let replayActive = false;
let replayPlaying = false;
let replayClock = 0;
let replayCameraMode = "chase";
let photoActive = false;
let photoNoteTimer = 0;
const photoOrbit = { yaw: 0.7, pitch: 0.26, distance: 12, target: new THREE.Vector3() };
photoOrbit.target.set(carState.x, carY + 0.6, carState.z);

// Medal thresholds are derived from the reference pace of each circuit. The
// lightweight shape avoids building a full textured track just for the sheet.
const shapeCache = new Map();
const targetCache = new Map();

function trackShape(layoutId) {
  const cached = shapeCache.get(layoutId);
  if (cached) return cached;
  const layout = LAYOUTS[layoutId] ?? LAYOUTS[DEFAULT_LAYOUT];
  const N = layout.segments;
  const points = [];
  const tangents = [];
  for (let i = 0; i < N; i += 1) {
    const t = i / N;
    const a = t * Math.PI * 2;
    const path = layout.pathAt
      ? layout.pathAt(t)
      : {
          x: Math.cos(a) * layout.radiusAt(t),
          z: Math.sin(a) * layout.radiusAt(t),
        };
    points.push({
      x: path.x,
      y: layout.elevationAt(t),
      z: path.z,
    });
  }
  for (let i = 0; i < N; i += 1) {
    const prev = points[(i - 1 + N) % N];
    const next = points[(i + 1) % N];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    tangents.push({ x: dx / len, z: dz / len });
  }
  // Match createTrack: raw chords accumulate in double precision, then the
  // loop and its distance table scale uniformly to the official lap length.
  const rawCum = new Float64Array(N + 1);
  for (let i = 0; i < N; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % N];
    rawCum[i + 1] = rawCum[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const lengthScale = layout.length / rawCum[N];
  for (const p of points) {
    p.x *= lengthScale;
    p.z *= lengthScale;
  }
  const cum = new Float32Array(N + 1);
  for (let i = 0; i <= N; i += 1) cum[i] = rawCum[i] * lengthScale;
  cum[N] = layout.length;
  const shape = {
    id: layout.id,
    name: layout.name,
    label: layout.label,
    segments: N,
    points,
    tangents,
    cum,
    length: layout.length,
    halfWidth: TRACK.halfWidth,
  };
  shapeCache.set(layoutId, shape);
  return shape;
}

function targetsFor(layoutId) {
  const cached = targetCache.get(layoutId);
  if (cached) return cached;
  const shape = trackShape(layoutId);
  const pace = paceFor(shape);
  const targets = medalTargets(pace.time);
  targetCache.set(layoutId, targets);
  return targets;
}

function currentTargets() {
  return targetsFor(track.id);
}

function playerRaceDistance() {
  return (lap - 1) * track.length + Math.max(0, Math.min(progress, track.length));
}

function modeLabel() {
  if (gameMode === "race") return "RACE";
  if (gameMode === "career") return "CAREER";
  if (gameMode === "challenge") return activeChallenge?.short ?? "CHALLENGE";
  return "PRACTICE";
}

function isRaceLike() {
  return gameMode === "race" || gameMode === "career";
}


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
const collisionPlayerBox = { x: 0, z: 0, heading: 0 };
const collisionRivalBox = { x: 0, z: 0, heading: 0 };
const RIVAL_HIT_MIN_CLOSING = 1.1;
const RETIRE_STOP_SPEED = 0.45;
const RETIRE_TIMEOUT = 12;

const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const tmp = new THREE.Vector3();

// Last-resort camera poses used if a model's camera rig is ever missing or
// non-finite (for example while a GLB is still decoding).
const SAFE_CAMERAS = {
  near: { x: 0, y: 1.8, z: -5.1, pitch: (-5 * Math.PI) / 180, fov: 55 },
  far: { x: 0, y: 2.5, z: -6.4, pitch: (-5 * Math.PI) / 180, fov: 55 },
  cockpit: { x: 0, y: 0.9, z: 0.2, pitch: (-2 * Math.PI) / 180, fov: 58 },
  bumper: { x: 0, y: 0.55, z: 2.4, pitch: (-1 * Math.PI) / 180, fov: 60 },
};

function usableCamera(cam, fallback) {
  return cam &&
    Number.isFinite(cam.x) &&
    Number.isFinite(cam.y) &&
    Number.isFinite(cam.z) &&
    Number.isFinite(cam.pitch) &&
    Number.isFinite(cam.fov)
    ? cam
    : fallback;
}

function syncCameraSafety() {
  const finite =
    Number.isFinite(camera.position.x) &&
    Number.isFinite(camera.position.y) &&
    Number.isFinite(camera.position.z) &&
    Number.isFinite(lookTarget.x) &&
    Number.isFinite(lookTarget.y) &&
    Number.isFinite(lookTarget.z) &&
    Number.isFinite(camera.fov);
  if (finite) return;
  const fx = Number.isFinite(carState.x) ? carState.x : track.start.x;
  const fz = Number.isFinite(carState.z) ? carState.z : track.start.z;
  const fy = Number.isFinite(carY) ? carY : track.start.y;
  camera.position.set(fx, fy + 3.2, fz - 6);
  lookTarget.set(fx, fy + 0.8, fz + 6);
  camera.fov = 55;
  camera.lookAt(lookTarget);
  camera.updateProjectionMatrix();
}

function loadBest() {
  const result = persistence.getItem(`tarmac.bestLap.${layoutId}`);
  if (!result.ok) return null;
  const value = result.value ? Number(result.value) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function saveBest(value) {
  persistence.setItem(`tarmac.bestLap.${layoutId}`, String(value));
}

function formatTime(seconds) {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

// --------------------------------------------------------- medals and ghosts

const MEDAL_ORDER = { bronze: 1, silver: 2, gold: 3 };
const medalRows = medalsEl ? Array.from(medalsEl.querySelectorAll("[data-medal]")) : [];

function readMedal(layoutId) {
  const result = persistence.getItem(`tarmac.medals.${layoutId}`);
  if (!result.ok) return null;
  const value = result.value;
  return MEDAL_ORDER[value] ? value : null;
}

function saveMedal(layoutId, medal) {
  if (!medal) return;
  const current = readMedal(layoutId);
  if (current && MEDAL_ORDER[current] >= MEDAL_ORDER[medal]) return;
  persistence.setItem(`tarmac.medals.${layoutId}`, medal);
}

function updateMedalHud() {
  const targets = currentTargets();
  const earned = bestLap ? medalFor(bestLap, targets) : null;
  for (const row of medalRows) {
    const key = row.dataset.medal;
    const time = targets?.[key];
    const output = row.querySelector("b");
    if (output) output.textContent = time ? formatTime(time) : "--:--.---";
    row.classList.toggle("earned", earned === key);
    row.classList.toggle(
      "passed",
      Boolean(earned) && MEDAL_ORDER[key] < MEDAL_ORDER[earned]
    );
  }
}

function updateLaunchState() {
  if (!launchState) return;
  const targets = currentTargets();
  const medal = bestLap ? medalFor(bestLap, targets) : null;
  const next = nextMedalFor(bestLap, targets);
  let text;
  if (bestLap !== null) {
    text = `BEST ${formatTime(bestLap)}${medal ? ` · ${medal.toUpperCase()}` : ""}`;
  } else if (next) {
    text = `${next.toUpperCase()} TARGET ${formatTime(targets[next])}`;
  } else {
    text = "SYSTEMS READY";
  }
  launchState.classList.toggle("gold", medal === "gold");
  launchState.classList.toggle("silver", medal === "silver");
  launchState.classList.toggle("bronze", medal === "bronze");
  launchState.innerHTML = `<i></i>${text}`;
}

function ghostScope() {
  if (gameMode === "challenge" && activeChallenge) return `challenge.${activeChallenge.id}`;
  return `hotlap.${track.id}`;
}

function refreshGhost() {
  ghostData = null;
  ghostSamples = [];
  ghostSampleClock = 0;
  ghostCar.group.visible = false;
  if (isRaceLike()) return;
  const result = persistence.getItem(ghostStorageKey(ghostScope(), carModel.id));
  if (!result.ok) return;
  try {
    ghostData = decodeGhost(result.value);
  } catch {
    ghostData = null;
  }
}

function finishGhostLap(lapTime) {
  if (isRaceLike()) {
    ghostSamples = [];
    ghostSampleClock = 0;
    return;
  }
  if (lapStart !== null && ghostSamples.length > 4) {
    ghostSamples.push([lapTime, track.length, carState.x, carState.z, carState.heading]);
  }
  const valid = ghostSamples.length > 24;
  if (valid && (!ghostData || lapTime < ghostData.time)) {
    const payload = {
      time: lapTime,
      carId: carModel.id,
      layoutId: track.id,
      samples: ghostSamples,
    };
    // A full or unavailable storage must not break the lap; the ghost is only
    // remembered for this session when the write actually succeeds.
    const saved = persistence.setItem(
      ghostStorageKey(ghostScope(), carModel.id),
      encodeGhost(payload)
    );
    if (saved.ok) {
      ghostData = {
        time: lapTime,
        carId: carModel.id,
        layoutId: track.id,
        samples: ghostSamples.map((sample) => sample.slice()),
      };
    }
  }
  ghostSamples = [];
  ghostSampleClock = 0;
}

function recordGhostSample(dt) {
  if (!running || paused || countdown > 0 || raceFinished) return;
  if (isRaceLike() || lapStart === null) return;
  if (ghostSamples.length >= GHOST_MAX_SAMPLES) return;
  ghostSampleClock += dt;
  const step = 1 / GHOST_RATE;
  if (ghostSampleClock < step) return;
  ghostSampleClock -= step;
  ghostSamples.push([
    raceClock - lapStart,
    Math.min(progress, track.length),
    carState.x,
    carState.z,
    carState.heading,
  ]);
}

function updateGhostVisual(now) {
  if (
    !ghostData ||
    isRaceLike() ||
    !running ||
    paused ||
    countdown > 0 ||
    raceFinished ||
    replayActive ||
    photoActive ||
    lapStart === null
  ) {
    ghostCar.group.visible = false;
    return;
  }
  const pose = poseAtTime(ghostData.samples, raceClock - lapStart);
  if (!pose) {
    ghostCar.group.visible = false;
    return;
  }
  const road = pointAt(track, pose.d);
  ghostCar.group.visible = true;
  ghostCar.group.position.set(pose.x, road.y + 0.02, pose.z);
  ghostCar.group.rotation.set(0, pose.heading, 0);
  ghostCar.setOpacity(0.26 + Math.sin(now * 2.4) * 0.04);
}

function liveGhostDelta() {
  if (!ghostData || lapStart === null || isRaceLike()) return null;
  const distance = Math.min(progress, track.length);
  if (distance < 3) return null;
  return deltaAtDistance(ghostData.samples, distance, raceClock - lapStart);
}

// ------------------------------------------------------------- challenges
let challengePool = [];

function challengeLayoutName(challenge) {
  return LAYOUTS[challenge.layoutId]?.label ?? challenge.layoutId;
}

function challengeCarName(challenge) {
  return CARS[challenge.carId]?.name ?? challenge.carId;
}

function loadChallengeBest(id) {
  const result = persistence.getItem(challengeStorageKey(id));
  const value = result.ok ? Number(result.value) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function saveChallengeBest(id, time) {
  const current = loadChallengeBest(id);
  if (current !== null && current <= time) return;
  persistence.setItem(challengeStorageKey(id), String(time));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function challengeTile(challenge) {
  const targets = targetsFor(challenge.layoutId);
  const best = loadChallengeBest(challenge.id);
  const medal = best ? medalFor(best, targets) : null;
  const tile = element("article", `challenge-tile ${challenge.kind}`);

  const head = element("header", "challenge-head");
  head.append(
    element("span", "challenge-kind", challenge.kind),
    element("em", "", challenge.dateLabel)
  );

  const title = element("h3", "", challengeLayoutName(challenge));
  const meta = element(
    "p",
    "challenge-meta",
    `${challengeCarName(challenge)} · ${challenge.laps} LAPS · ${weatherFor(
      challenge.weatherId
    ).label} · ${tyreFor(challenge.tyreId).name} TYRES`
  );
  const tune = element("p", "challenge-tune", challenge.tuneLabel);

  const tiers = element("div", "challenge-targets");
  for (const key of ["gold", "silver", "bronze"]) {
    const chip = element("span", `tier ${key}`);
    chip.append(
      element("em", "", key.toUpperCase()),
      element("b", "", targets ? formatTime(targets[key]) : "--:--.---")
    );
    tiers.append(chip);
  }

  const record = element("div", "challenge-record");
  record.append(
    element("span", "", "YOUR BEST"),
    element("b", "", best ? formatTime(best) : "--:--.---"),
    element("em", medal ? `medal ${medal}` : "medal", medal ? medal.toUpperCase() : "NO MEDAL")
  );

  const actions = element("div", "challenge-actions");
  const start = element("button", "start-button challenge-start");
  start.type = "button";
  start.dataset.challenge = challenge.id;
  start.append(element("span", "", "START CHALLENGE"));
  const link = element("button", "ghost-button", "COPY LINK");
  link.type = "button";
  link.dataset.challengeLink = challenge.id;
  actions.append(start, link);

  tile.append(head, title, meta, tune, tiers, record, actions);
  return tile;
}

function renderChallenges() {
  challengeGrid.innerHTML = "";
  for (const challenge of challengePool) challengeGrid.append(challengeTile(challenge));
}

function openChallenges(requested = null) {
  challengePool = [];
  const seen = new Set();
  const candidates = [
    requested,
    dailyChallenge(garagePools),
    weeklyChallenge(garagePools),
  ];
  for (const challenge of candidates) {
    if (!challenge || seen.has(challenge.id)) continue;
    seen.add(challenge.id);
    challengePool.push(challenge);
  }
  renderChallenges();
  challengeModal.hidden = false;
}

function closeChallenges() {
  challengeModal.hidden = true;
}

function copyChallengeLink(challenge) {
  const url = shareUrlFor(window.location, challenge);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      return false;
    }
  };
  copy().then((ok) => {
    if (!ok) window.prompt("Copy this challenge link", url);
    else if (challengeModal && !challengeModal.hidden) {
      // A small inline confirmation without adding another element.
      const link = challengeGrid.querySelector(
        `[data-challenge-link="${challenge.id}"]`
      );
      if (link) {
        link.textContent = "LINK COPIED";
        setTimeout(() => {
          link.textContent = "COPY LINK";
        }, 1800);
      }
    }
  });
}

function startChallenge(challenge) {
  if (!challenge) return;
  if (activeChallenge) returnFromChallenge();
  challengeReturn = {
    carId: carModel.id,
    layoutId: track.id,
    weatherId,
    tyreId,
  };
  activeChallenge = challenge;
  challengeTune = { ...challenge.tune };
  challengeBest = loadChallengeBest(challenge.id);
  gameMode = "challenge";
  raceTotalLaps = challenge.laps;
  closeChallenges();
  if (track.id !== challenge.layoutId) selectLayout(challenge.layoutId);
  if (carModel.id !== challenge.carId) selectCar(challenge.carId);
  // Fixed conditions for the event. They are not written to the player's
  // garage preferences and are restored when the challenge ends.
  applyWeather(challenge.weatherId ?? DEFAULT_WEATHER, { persist: false });
  applyTyre(challenge.tyreId ?? DEFAULT_TYRE, { persist: false, fresh: true });
  refreshGhost();
  updateModeUi();
  startEngine();
}

function returnFromChallenge() {
  if (gameMode !== "challenge") return;
  const back = challengeReturn;
  activeChallenge = null;
  challengeTune = null;
  challengeBest = null;
  challengeReturn = null;
  gameMode = garageMode;
  if (back) {
    if (track.id !== back.layoutId) selectLayout(back.layoutId);
    if (carModel.id !== back.carId) selectCar(back.carId);
    if (back.weatherId) applyWeather(back.weatherId, { persist: false });
    if (back.tyreId) applyTyre(back.tyreId, { persist: false, fresh: true });
  }
  refreshGhost();
  updateMedalHud();
  updateModeUi();
}

// ---------------------------------------------------------------- modes UI

function activeDifficulty() {
  return DIFFICULTIES[difficultyKey] ?? DIFFICULTIES[DEFAULT_DIFFICULTY];
}

function syncDamageHud() {
  const rounded = Math.round(Math.max(0, Math.min(100, playerDamage)));
  if (damageValue) damageValue.textContent = playerRetired ? "RETIRED" : `${rounded}%`;
  if (damageFill) {
    damageFill.style.width = `${rounded}%`;
    damageFill.style.background =
      playerRetired || rounded >= 65
        ? "#ff4a42"
        : rounded >= 30
          ? "#ffb347"
          : "#3ddc84";
  }
  if (damageRow) {
    damageRow.classList.toggle("warn", !playerRetired && rounded >= 30 && rounded < 65);
    damageRow.classList.toggle("critical", playerRetired || rounded >= 65);
    damageRow.classList.toggle("retired", playerRetired);
  }
  if (damageVignette) {
    damageVignette.style.opacity =
      rounded <= 0 ? "0" : Math.min(0.9, 0.16 + (rounded / 100) * 0.74).toFixed(2);
  }
}

// ------------------------------------------------------- weather and tyres

function quantizedWear(wear = tyreWear) {
  // Handling follows wear in 0.5% steps so the 120 Hz physics loop only
  // rebuilds the multipliers a couple of hundred times per lap. With the
  // default clear/medium setup below 0.5% wear every factor is exactly 1, so
  // the handling object still equals the tuned base stats.
  return Math.min(1, Math.floor(Math.max(0, wear) * 200) / 200);
}

function currentPreset() {
  return presetFor(realismId);
}

function realismCopy(preset = currentPreset()) {
  return { ...preset, assists: { ...preset.assists } };
}

function assistsLocked() {
  return assistsLockedForMode(gameMode);
}

function persistAssists() {
  store("tarmac.assists", encodeAssists(assists, assistsForPreset(realismId)));
}

function syncAssistControls() {
  const locked = assistsLocked();
  if (realismPicker) {
    for (const button of realismPicker.querySelectorAll("[data-realism]")) {
      const active = button.dataset.realism === realismId;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      button.disabled = locked;
    }
  }
  for (const [key, input, output] of assistBindings) {
    if (!input) continue;
    const percent = Math.round(assists[key] * 100);
    input.value = String(percent);
    input.disabled = locked;
    if (output) output.textContent = `${percent}%`;
  }
  if (assistHint) {
    assistHint.textContent = locked
      ? "Assists are locked to the event rules during challenges and career rounds."
      : "Presets set all four channels; sliders fine-tune one at a time and save to this browser.";
  }
}

function setAssist(key, value) {
  if (assistsLockedForMode(gameMode)) return false;
  if (!ASSIST_KEYS.includes(key)) return false;
  if (typeof value !== "number" && typeof value !== "string") return false;
  if (typeof value === "string" && value.trim() === "") return false;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return false;
  assists[key] = sanitizeAssistValue(numeric, 0);
  persistAssists();
  syncAssistControls();
  return true;
}

function setAssistPreset(id) {
  if (assistsLockedForMode(gameMode)) return false;
  if (typeof id !== "string" || !REALISM_ORDER.includes(id)) return false;
  realismId = id;
  assists = assistsForPreset(realismId);
  store("tarmac.realism", encodeRealismPreset(realismId));
  store("tarmac.assists", encodeAssists(assists, assistsForPreset(realismId)));
  applyHandling();
  syncConditionControls();
  return true;
}

function applyWeatherScene() {
  const weather = weatherFor(weatherId);
  const p = weather.palette;
  sky.material.uniforms.topColor.value.setHex(p.skyTop);
  sky.material.uniforms.midColor.value.setHex(p.skyMid);
  sky.material.uniforms.horizonColor.value.setHex(p.skyHorizon);
  sky.material.uniforms.sunColor.value.setHex(p.sunColor);
  sky.material.uniforms.sunStrength.value = p.sunStrength;
  hemi.color.setHex(p.hemiSky);
  hemi.groundColor.setHex(p.hemiGround);
  hemi.intensity = p.hemiIntensity;
  sun.color.setHex(p.sunLight);
  sun.intensity = p.sunIntensity;
  fill.color.setHex(p.fillColor);
  fill.intensity = p.fillIntensity;
  scene.fog.color.setHex(p.fogColor);
  scene.fog.near = 520 * p.fogNear;
  scene.fog.far = track.fogFar * p.fogFar;
  renderer.toneMappingExposure = p.exposure;
  track.setWetness(weather.wetness, p.cloudTint, p.cloudOpacity);
  weatherFx.setWeather(weather);
  syncWeatherUi();
}

function syncWeatherUi() {
  const weather = weatherFor(weatherId);
  const factors = conditionFactors(
    weatherId,
    tyreId,
    quantizedWear(),
    currentPreset().weatherSeverity
  );
  if (weatherBadge) {
    weatherBadge.dataset.weather = weather.id;
    weatherBadge.title = weather.detail;
  }
  if (weatherLabel) weatherLabel.textContent = weather.label;
  if (weatherGrip) weatherGrip.textContent = `${formatWeatherGrip(factors.grip)} GRIP`;
}

function updateTyreMeters() {
  const tyre = tyreFor(tyreId);
  const dryGrip = tyreGripAtWetness(tyreId, 0);
  const wetGrip = tyreGripAtWetness(tyreId, 1);
  const life = Math.max(0, Math.min(100, Math.round((1 - tyreWear) * 100)));
  // Bars are scaled against the grippiest compound (soft at 106%) so the
  // differences between compounds stay visible.
  const barWidth = (value) => `${Math.max(4, Math.min(100, (value / 1.1) * 100))}%`;
  if (tyreDryFill) tyreDryFill.style.width = barWidth(dryGrip);
  if (tyreDryVal) tyreDryVal.textContent = formatWeatherGrip(dryGrip);
  if (tyreWetFill) tyreWetFill.style.width = barWidth(wetGrip);
  if (tyreWetVal) tyreWetVal.textContent = formatWeatherGrip(wetGrip);
  if (tyreLifeFill) {
    tyreLifeFill.style.width = `${life}%`;
    tyreLifeFill.style.background = tyre.color;
  }
  if (tyreLifeVal) tyreLifeVal.textContent = `${life}%`;
  if (tyreNote) {
    const status = tyreStatus(tyreId, weatherId);
    tyreNote.textContent = `${tyre.name} · ${status.label} · ${tyre.blurb}`;
    tyreNote.dataset.tone = status.tone;
    tyreNote.title = tyre.detail;
  }
}

function syncTyreHud() {
  const tyre = tyreFor(tyreId);
  const life = Math.max(0, Math.min(100, Math.round((1 - tyreWear) * 100)));
  if (tyreRow) {
    tyreRow.dataset.tyre = tyre.id;
    tyreRow.classList.toggle("worn", tyreWear >= 0.85);
  }
  if (tyreDot) {
    tyreDot.textContent = tyre.code;
    tyreDot.style.setProperty("--tyre", tyre.color);
  }
  if (tyreName) tyreName.textContent = tyre.name;
  if (tyreFill) {
    tyreFill.style.width = `${life}%`;
    tyreFill.style.background = tyre.color;
  }
  if (tyreLife) {
    tyreLife.textContent = `${life}%`;
    tyreLife.classList.toggle("low", tyreWear >= 0.85);
  }
  updateTyreMeters();
}

function syncConditionControls() {
  const weather = weatherFor(weatherId);
  const locked = gameMode === "challenge" || gameMode === "career";
  if (tyrePicker) {
    for (const button of tyrePicker.querySelectorAll("[data-tyre]")) {
      const active = button.dataset.tyre === tyreId;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      button.disabled = locked;
    }
  }
  if (weatherPicker) {
    for (const button of weatherPicker.querySelectorAll("[data-weather]")) {
      const active = button.dataset.weather === weatherId;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      button.disabled = locked;
    }
  }
  if (weatherNote) weatherNote.textContent = weather.detail;
  updateTyreMeters();
  syncWeatherUi();
  syncAssistControls();
}

function applyHandling() {
  const wear = Math.max(0, Math.min(1, playerDamage / 100));
  const preset = currentPreset();
  const factors = conditionFactors(
    weatherId,
    tyreId,
    quantizedWear(),
    preset.weatherSeverity
  );
  wearPerLap = factors.wearPerLap * preset.wearScale;
  const next = { ...baseStats };
  for (const [key, loss] of Object.entries(DAMAGE_LOSS)) {
    if (typeof baseStats[key] === "number") next[key] = baseStats[key] * (1 - loss * wear);
  }
  // Weather and tyre condition sit on top of the damage-adjusted stats.
  for (const key of ["power", "grip", "brakes", "steering"]) {
    if (typeof next[key] === "number") next[key] *= factors[key];
  }
  handling = next;
  syncDamageHud();
  syncTyreHud();
  syncWeatherUi();
}

function applyWeather(id, { persist = true } = {}) {
  if (!WEATHERS[id]) return false;
  weatherId = id;
  if (persist) store("tarmac.weather", weatherId);
  if (rivalField) {
    rivalField.dispose();
    rivalField = null;
  }
  applyWeatherScene();
  applyHandling();
  syncConditionControls();
  return true;
}

function applyTyre(id, { persist = true, fresh = true } = {}) {
  if (!TYRES[id]) return false;
  tyreId = id;
  if (persist) store("tarmac.tyre", tyreId);
  // Fitting a set of tyres starts on fresh rubber.
  if (fresh) tyreWear = 0;
  applyHandling();
  syncConditionControls();
  return true;
}

function selectWeather(id) {
  if (gameMode === "challenge" || gameMode === "career") return false;
  return applyWeather(id);
}

function selectTyre(id) {
  if (gameMode === "challenge" || gameMode === "career") return false;
  return applyTyre(id, { fresh: true });
}

// At 100% damage the car is out of the race. The frame simulation then feeds
// this neutralised input: zero throttle and steering, full brakes until the
// car is nearly stopped, then the handbrake to settle it without reversing.
function markPlayerRetired() {
  if (playerRetired || raceFinished) return;
  playerRetired = true;
  retireClock = 0;
  playerDamage = 100;
  applyHandling();
  syncDamageHud();
  updateModeUi();
  remote.sendEvent("retire", { lap: Math.min(lap, raceTotalLaps) });
}

function setDifficulty(id) {
  if (!DIFFICULTIES[id] || id === difficultyKey) return false;
  // Difficulty is locked once a race is underway or during a fixed event.
  if (gameMode === "challenge" || gameMode === "career" || running) return false;
  difficultyKey = id;
  store("tarmac.difficulty", id);
  if (rivalField) {
    rivalField.dispose();
    rivalField = null;
  }
  updateModeUi();
  return true;
}

function updateModeUi() {
  const conditionsLocked = gameMode === "challenge" || gameMode === "career";
  if (modeBadge) {
    modeBadge.textContent = modeLabel();
    modeBadge.className = `badge ${gameMode}`;
  }
  if (lapTotalEl) {
    lapTotalEl.hidden = gameMode === "hotlap";
    lapTotalEl.textContent = `/ ${raceTotalLaps}`;
  }
  if (positionEl) positionEl.hidden = !isRaceLike();
  if (damageRow) damageRow.hidden = !isRaceLike();
  const diff = activeDifficulty();
  if (difficultyBadge) {
    difficultyBadge.hidden = !isRaceLike();
    difficultyBadge.textContent = diff.label;
    difficultyBadge.className = `badge difficulty ${diff.id}`;
  }
  if (difficultyToggle) {
    for (const button of difficultyToggle.querySelectorAll("[data-difficulty]")) {
      const active = button.dataset.difficulty === diff.id;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      button.disabled = conditionsLocked || running;
    }
  }
  if (startLabel) {
    startLabel.textContent =
      gameMode === "race"
        ? "START RACE"
        : gameMode === "career"
          ? "START CAREER"
          : gameMode === "challenge"
            ? "START CHALLENGE"
            : "START ENGINE";
  }
  if (modeToggle) {
    for (const button of modeToggle.querySelectorAll("[data-mode]")) {
      const active = button.dataset.mode === garageMode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      button.disabled = conditionsLocked;
    }
  }
  syncConditionControls();
  updateLaunchState();
}

// ---------------------------------------------------- characters & career

function careerTeam() {
  return TEAMS[career?.teamId] ?? TEAMS.arrow;
}

function playerTeam() {
  if (gameMode === "career") return careerTeam();
  return { id: "tarmac", name: "TARMAC", color: 0xe10600, css: "#e10600" };
}

function rivalPlayerIdentity() {
  const team = playerTeam();
  return {
    name: playerDriver.name,
    team: team.name,
    color: team.color,
    number: playerDriver.number,
    helmet: playerDriver.helmet,
  };
}

function playerIdentityKey() {
  const team = playerTeam();
  return `${playerDriver.name}|${team.id}|${team.color}|${playerDriver.number}|${JSON.stringify(
    playerDriver.helmet
  )}`;
}

function buildHelmetPicker() {
  if (helmetPatternPicker) {
    helmetPatternPicker.innerHTML = "";
    for (const id of HELMET_PATTERN_ORDER) {
      const pattern = HELMET_PATTERNS[id];
      if (!pattern) continue;
      const button = element("button", "helmet-pattern");
      button.type = "button";
      button.dataset.helmetPattern = id;
      button.title = pattern.blurb;
      button.setAttribute("aria-pressed", "false");
      button.append(element("span", "", pattern.label));
      helmetPatternPicker.append(button);
    }
  }
  if (helmetVisorPicker) {
    helmetVisorPicker.innerHTML = "";
    for (const id of HELMET_VISOR_ORDER) {
      const visor = HELMET_VISORS[id];
      if (!visor) continue;
      const button = element("button", "helmet-visor");
      button.type = "button";
      button.dataset.helmetVisor = id;
      button.title = visor.blurb;
      button.setAttribute("aria-pressed", "false");
      const swatch = element("i");
      swatch.style.setProperty("--visor", visor.css);
      button.append(swatch, element("span", "", visor.label));
      helmetVisorPicker.append(button);
    }
  }
}

function syncDriverUi({ skipName = false, skipNumber = false } = {}) {
  playerDriver = normaliseDriver(playerDriver);
  const helmet = playerDriver.helmet;
  const team = playerTeam();
  const meta = `${team.name} · #${playerDriver.number}`;

  if (driverChipHelmet) {
    driverChipHelmet.innerHTML = helmetSvg(helmet, { size: 25, decorative: true });
  }
  if (driverChipName) driverChipName.textContent = playerDriver.name;
  if (driverChipMeta) driverChipMeta.textContent = meta;
  if (stageDriverHelmet) {
    stageDriverHelmet.innerHTML = helmetSvg(helmet, { size: 40, decorative: true });
  }
  if (stageDriverName) stageDriverName.textContent = playerDriver.name;
  if (stageDriverMeta) stageDriverMeta.textContent = meta;
  if (helmetPreview) {
    helmetPreview.innerHTML = helmetSvg(helmet, { size: 78, decorative: true });
  }
  if (helmetPreviewName) helmetPreviewName.textContent = playerDriver.name;
  if (helmetPreviewMeta) helmetPreviewMeta.textContent = meta;

  if (helmetPrimary) helmetPrimary.value = hexToCss(helmet.paint);
  if (helmetSecondary) helmetSecondary.value = hexToCss(helmet.secondary);
  if (helmetAccent) helmetAccent.value = hexToCss(helmet.accent);
  if (hexHelmetPrimary) hexHelmetPrimary.textContent = hexToCss(helmet.paint).toUpperCase();
  if (hexHelmetSecondary) {
    hexHelmetSecondary.textContent = hexToCss(helmet.secondary).toUpperCase();
  }
  if (hexHelmetAccent) hexHelmetAccent.textContent = hexToCss(helmet.accent).toUpperCase();

  if (!skipName && driverNameInput) driverNameInput.value = playerDriver.name;
  if (!skipNumber && driverNumberInput) {
    driverNumberInput.value = String(playerDriver.number);
  }

  if (helmetPatternPicker) {
    for (const button of helmetPatternPicker.querySelectorAll("[data-helmet-pattern]")) {
      const id = button.dataset.helmetPattern;
      const active = id === helmet.pattern;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      button.innerHTML = `${helmetSvg(
        { ...helmet, pattern: id },
        { size: 26, decorative: true }
      )}<span>${HELMET_PATTERNS[id]?.label ?? id}</span>`;
    }
  }
  if (helmetVisorPicker) {
    for (const button of helmetVisorPicker.querySelectorAll("[data-helmet-visor]")) {
      const active = button.dataset.helmetVisor === helmet.visor;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  carModel.setDriverHelmet(helmet);
  if (career && career.driverName !== playerDriver.name) {
    career = { ...career, driverName: playerDriver.name };
    saveCareerState();
  }
  if (!running && rivalField) {
    rivalField.dispose();
    rivalField = null;
  }
}

// Team radio feed. Lines come from characters.js so every message stays
// deterministic and testable without a speaker or audio device.
function pushRadio(kind, speaker, role, text, color, ttl = 5.5) {
  if (!radioFeed || !text) return;
  radioSeq += 1;
  const msg = { id: radioSeq, kind, speaker, role, text, ttl, node: null };
  const node = element("div", `radio-msg ${kind}`);
  if (kind === "rival" && color) node.style.setProperty("--team", color);
  const head = element("div", "radio-head");
  head.append(element("span", "", speaker), element("em", "", role));
  node.append(head, element("p", "radio-text", text));
  msg.node = node;
  radioMessages.push(msg);
  radioFeed.append(node);
  while (radioFeed.children.length > 3) radioFeed.firstElementChild?.remove();
  radioFeed.hidden = false;
  audio.radio();
}

function engineerRadio(event, ctx = {}, ttl = 5.5) {
  const text = engineerLine(event, { name: playerDriver.name, ...ctx });
  pushRadio("engineer", `${ENGINEER.short} · ${ENGINEER.role}`, "TEAM", text, null, ttl);
}

function rivalRadio(event, driver, ctx = {}, ttl = 5) {
  if (!driver) return;
  const text = rivalLine(event, driver, { player: playerDriver.name, lap, ...ctx });
  const color = TEAMS[driver.teamId]?.css ?? null;
  pushRadio("rival", `${driver.name} · ${driver.team}`, "RIVAL", text, color, ttl);
}

function clearRadio() {
  radioMessages = [];
  if (radioFeed) {
    radioFeed.innerHTML = "";
    radioFeed.hidden = true;
  }
}

function nearestRival() {
  if (!rivalField) return RIVAL_DRIVERS[0] ?? null;
  let best = null;
  let bestGap = Infinity;
  const mine = playerRaceDistance();
  for (const rival of rivalField.rivals) {
    const gap = Math.abs(rival.distance - mine);
    if (gap < bestGap) {
      bestGap = gap;
      best = rival;
    }
  }
  return best?.driver ?? RIVAL_DRIVERS[0] ?? null;
}

function updateRadio(dt) {
  if (!radioMessages.length) {
    if (radioFeed && !radioFeed.hidden) radioFeed.hidden = true;
  } else {
    for (const msg of radioMessages) msg.ttl -= dt;
    while (radioMessages.length && radioMessages[0].ttl <= 0) {
      const expired = radioMessages.shift();
      expired.node?.remove();
    }
    if (radioFeed && radioFeed.children.length === 0) radioFeed.hidden = true;
  }
  if (!isRaceLike() || paused || raceFinished || countdown > 0) return;
  radioChatterClock += dt;
  if (radioChatterClock >= 22) {
    radioChatterClock = 0;
    const driver = nearestRival();
    if (driver && raceClock > 4 && raceClock - lastRadioRivalAt > 12) {
      lastRadioRivalAt = raceClock;
      rivalRadio("radio", driver, { count: radioSeq + 1 }, 5.2);
    }
  }
}

function onRivalContact(rival) {
  if (!rival || !isRaceLike()) return;
  const index = rivalField ? rivalField.rivals.indexOf(rival) : -1;
  if (gameMode === "career" && index >= 0) careerContactedSet.add(index);
  if (raceClock - lastRadioContactAt < 3.5) return;
  lastRadioContactAt = raceClock;
  engineerRadio("contact", { count: radioSeq + 1 });
  rivalRadio("contact", rival.driver, { count: radioSeq + 1 }, 5);
}

function onWallHit(velocity) {
  if (!isRaceLike() || velocity <= 10) return;
  if (raceClock - lastRadioWallAt < 6) return;
  lastRadioWallAt = raceClock;
  engineerRadio("wall", { count: radioSeq + 1 });
}

function onGrassEntry() {
  if (!isRaceLike() || playerRetired) return;
  if (raceClock - lastRadioOfftrackAt < 10) return;
  if (raceClock - lastRadioContactAt < 5 || raceClock - lastRadioWallAt < 5) return;
  lastRadioOfftrackAt = raceClock;
  engineerRadio("offtrack", { count: radioSeq + 1 });
}

function checkTyreRadio() {
  if (!isRaceLike()) return;
  const bucket = Math.floor(tyreWear * 10);
  if (bucket >= 7 && bucket !== lastWearRadioBucket) {
    lastWearRadioBucket = bucket;
    const life = Math.max(0, Math.round((1 - tyreWear) * 100));
    engineerRadio("wear", { wear: `${life}%`, count: radioSeq + 1 });
  }
}

function trackCleanPasses() {
  if (!isRaceLike() || !rivalField || playerRetired) return;
  if (raceClock - lastRadioContactAt < 3) return;
  const mine = playerRaceDistance();
  for (let index = 0; index < rivalField.rivals.length; index += 1) {
    const rival = rivalField.rivals[index];
    if (rival.finished) continue;
    const ahead = rival.distance > mine;
    const wasAhead = careerAheadSet.has(index);
    if (wasAhead && !ahead) {
      careerAheadSet.delete(index);
      if (raceClock - lastCleanPassAt > 2) {
        lastCleanPassAt = raceClock;
        if (gameMode === "career") careerCleanPasses.push(index);
        rivalRadio("pass", rival.driver, { count: radioSeq + 1 }, 4.6);
      }
    } else if (!wasAhead && ahead) {
      careerAheadSet.add(index);
    }
  }
}

function gapToAhead() {
  if (!rivalField) return "--.---";
  const mine = playerRaceDistance();
  let best = Infinity;
  let speed = MAX_SPEED;
  for (const rival of rivalField.rivals) {
    if (rival.distance > mine && rival.distance - mine < best) {
      best = rival.distance - mine;
      speed = Math.max(rival.speed, 20);
    }
  }
  if (!Number.isFinite(best)) return "LEAD";
  return `+${(best / speed).toFixed(1)}S`;
}

// Career hub and round flow.
function closeCareer() {
  if (careerModal) careerModal.hidden = true;
}

function acceptCareerContract(teamId) {
  if (!career) return false;
  const next = acceptContract(career, teamId);
  if (next === career) return false;
  career = next;
  saveCareerState();
  syncDriverUi();
  renderCareer();
  return true;
}

function renderCareer() {
  const team = careerTeam();
  const ranked = rankedStandings(career, playerDriver.name);
  const me = ranked.find((entry) => entry.player);
  const position = me?.position ?? RIVAL_COUNT + 1;
  const rounds = careerRounds(career.season);

  if (careerProfile) {
    careerProfile.innerHTML = "";
    const helmet = element("div", "career-profile-helmet");
    helmet.innerHTML = helmetSvg(playerDriver.helmet, { size: 72, decorative: true });
    const copy = element("div", "career-profile-copy");
    copy.append(
      element(
        "span",
        "",
        `SEASON ${career.season} · ${team.name} · #${playerDriver.number}`
      ),
      element("b", "", playerDriver.name)
    );
    const chips = element("div", "career-chips");
    const teamChip = element("span", "career-chip team", team.name);
    teamChip.style.setProperty("--team", team.css);
    chips.append(
      teamChip,
      element("span", "career-chip", `${career.points} PTS`),
      element("span", "career-chip", `P${position} IN CHAMPIONSHIP`),
      element("span", "career-chip", `${career.wins} WINS`),
      element("span", "career-chip", `${career.podiums} PODIUMS`),
      element("span", "career-chip", `${career.championships} TITLES`)
    );
    copy.append(chips);
    careerProfile.append(helmet, copy);
  }

  const objective = teamObjective(career);
  if (careerObjective) {
    careerObjective.innerHTML = "";
    const card = element("div", "career-objective-card");
    card.style.setProperty("--team", team.css);
    const head = element("div", "career-objective-head");
    head.append(
      element("b", "", `${team.name} · TIER ${team.tier}`),
      element("span", "", objective.label),
      element(
        "em",
        objective.met ? "met" : "",
        objective.met ? "OBJECTIVE MET" : `${objective.points} / ${objective.target} PTS`
      )
    );
    const track = element("i", "career-objective-track");
    const fill = element("b");
    const pct = Math.min(
      100,
      Math.round((objective.points / Math.max(1, objective.target)) * 100)
    );
    fill.style.width = `${pct}%`;
    track.append(fill);
    card.append(head, track);
    const noteText = career.lastSeasonSummary
      ? `Season ${career.lastSeasonSummary.season}: P${career.lastSeasonSummary.position} · ${career.lastSeasonSummary.points} pts · ${career.lastSeasonSummary.wins} wins · ${career.lastSeasonSummary.podiums} podiums.`
      : team.blurb;
    card.append(element("p", "career-objective-note", noteText));
    careerObjective.append(card);
  }

  if (careerOffers) {
    careerOffers.innerHTML = "";
    const offers = contractOffers(career);
    if (offers.length) {
      for (const id of offers) {
        const offerTeam = TEAMS[id];
        if (!offerTeam) continue;
        const current = id === career.teamId;
        const button = element("button", `career-offer${current ? " current" : ""}`);
        button.type = "button";
        button.dataset.careerOffer = id;
        button.style.setProperty("--team", offerTeam.css);
        const head = element("div", "career-offer-head");
        head.append(
          element("b", "", offerTeam.name),
          element("em", "", `TIER ${offerTeam.tier}`)
        );
        const foot = element("div", "career-offer-foot");
        foot.append(
          element("span", "", offerTeam.objective.label),
          element("strong", "", current ? "CURRENT TEAM" : "SIGN CONTRACT")
        );
        button.append(head, element("p", "", offerTeam.blurb), foot);
        careerOffers.append(button);
      }
    } else {
      careerOffers.append(
        element(
          "p",
          "career-objective-note",
          `Complete all ${CAREER_ROUND_COUNT} rounds to open contract talks. ${team.blurb}`
        )
      );
    }
  }

  if (careerStandings) {
    careerStandings.innerHTML = "";
    for (const entry of ranked) {
      const row = element("li", `career-standing${entry.player ? " player" : ""}`);
      row.style.setProperty("--team", TEAMS[entry.teamId]?.css ?? "#888888");
      row.append(
        element("span", "career-standing-pos", `P${entry.position}`),
        element("i", "career-standing-dot"),
        element("b", "career-standing-name", entry.name),
        element("em", "career-standing-team", entry.team),
        element("span", "career-standing-meta", `${entry.wins}W · ${entry.podiums}P`),
        element("span", "career-standing-points", String(entry.points))
      );
      careerStandings.append(row);
    }
  }

  if (careerRivalries) {
    careerRivalries.innerHTML = "";
    const rows = RIVAL_DRIVERS.map((driver) => ({
      driver,
      heat: Math.max(0, Math.min(100, Number(career.rivalries?.[driver.id]) || 0)),
    }))
      .sort((a, b) => b.heat - a.heat)
      .slice(0, 6);
    for (const { driver, heat } of rows) {
      const row = element("div", "career-rivalry");
      row.style.setProperty("--team", TEAMS[driver.teamId]?.css ?? "#888888");
      const name = element("div", "career-rivalry-name");
      name.append(element("b", "", driver.name), element("em", "", driver.team));
      const track = element("span", "career-rivalry-track");
      const fill = element("i");
      fill.style.width = `${heat}%`;
      track.append(fill);
      row.append(name, track, element("strong", "", String(heat)));
      careerRivalries.append(row);
    }
  }

  if (careerCalendar) {
    careerCalendar.innerHTML = "";
    rounds.forEach((info, index) => {
      const stateClass =
        index < career.round
          ? "done"
          : index === career.round && !career.seasonComplete
            ? "next"
            : "upcoming";
      const row = element("div", `career-round ${stateClass}`);
      const history = career.history.find(
        (entry) => entry.season === career.season && entry.round === index
      );
      let stateText = "--";
      if (history) {
        stateText = `${history.retired ? "DNF" : `P${history.position}`} · ${history.points}`;
      } else if (stateClass === "next") {
        stateText = "NEXT";
      }
      const copy = element("div", "career-round-copy");
      copy.append(
        element("b", "", info.gp),
        element("em", "", `${weatherFor(info.weatherId).label} · ${tyreFor(info.tyreId).name}`)
      );
      row.append(
        element("span", "career-round-no", String(index + 1).padStart(2, "0")),
        copy,
        element("span", "career-round-state", stateText)
      );
      careerCalendar.append(row);
    });
  }

  if (careerStartLabel) {
    let label = "START CAREER";
    if (career.seasonComplete) {
      label = "SEASON COMPLETE · CHOOSE A TEAM";
    } else if (career.round > 0 && rounds[career.round]) {
      label = `START ROUND ${career.round + 1} · ${rounds[career.round].gp}`;
    } else if (career.season > 1 && rounds[0]) {
      label = `START SEASON ${career.season} · ${rounds[0].gp}`;
    }
    careerStartLabel.textContent = label;
  }
  if (careerStart) careerStart.disabled = Boolean(career.seasonComplete);
}

function openCareer() {
  if (gameMode === "career" && running && !raceFinished) return;
  if (!career) career = createCareer(playerDriver);
  if (career.driverName !== playerDriver.name) {
    career = { ...career, driverName: playerDriver.name };
  }
  saveCareerState();
  renderCareer();
  if (careerModal) careerModal.hidden = false;
}

function startCareerRound(roundIndex = null) {
  if (gameMode === "challenge") return false;
  if (running && !raceFinished) return false;
  if (!career) career = createCareer(playerDriver);
  if (career.round >= CAREER_ROUND_COUNT || career.seasonComplete) {
    openCareer();
    return false;
  }
  const requested =
    roundIndex === null || roundIndex === undefined ? career.round : Number(roundIndex);
  const round = Math.max(
    0,
    Math.min(
      CAREER_ROUND_COUNT - 1,
      Number.isFinite(requested) ? Math.floor(requested) : career.round
    )
  );
  careerReturn = {
    carId: carModel.id,
    layoutId: track.id,
    weatherId,
    tyreId,
    raceTotalLaps,
  };
  career = { ...career, round, driverName: playerDriver.name };
  saveCareerState();
  gameMode = "career";
  raceTotalLaps = CAREER_LAPS;
  closeCareer();
  const roundInfo = careerRounds(career.season)[round];
  if (track.id !== roundInfo.layoutId) selectLayout(roundInfo.layoutId);
  // Fixed event conditions, like a challenge: the player's garage weather and
  // tyre preferences are restored when the career session ends.
  applyWeather(roundInfo.weatherId, { persist: false });
  applyTyre(roundInfo.tyreId, { persist: false, fresh: true });
  refreshGhost();
  updateModeUi();
  syncDriverUi();
  startEngine();
  return true;
}

function returnFromCareer() {
  if (gameMode !== "career") return;
  const back = careerReturn;
  careerReturn = null;
  gameMode = garageMode;
  if (back) {
    raceTotalLaps = back.raceTotalLaps ?? 3;
    if (track.id !== back.layoutId) selectLayout(back.layoutId);
    if (carModel.id !== back.carId) selectCar(back.carId);
    if (back.weatherId) applyWeather(back.weatherId, { persist: false });
    if (back.tyreId) applyTyre(back.tyreId, { persist: false, fresh: true });
  }
  refreshGhost();
  updateMedalHud();
  updateModeUi();
}

// --------------------------------------------------------------- AI field

function ensureRivals() {
  const diffId = activeDifficulty().id;
  const identity = playerIdentityKey();
  if (
    rivalField &&
    (rivalField.trackId !== track.id ||
      rivalField.playerCarId !== carModel.id ||
      rivalField.difficulty !== diffId ||
      rivalField.weather !== weatherId ||
      rivalIdentityKey !== identity)
  ) {
    rivalField.dispose();
    rivalField = null;
  }
  if (!rivalField) {
    rivalIdentityKey = identity;
    rivalField = createRivalField({
      scene,
      track,
      pace: paceFor(track),
      laps: gameMode === "career" ? CAREER_LAPS : raceTotalLaps,
      playerCarId: carModel.id,
      difficulty: diffId,
      weather: weatherId,
      player: rivalPlayerIdentity(),
    });
  }
  return rivalField;
}

function placeOnGrid() {
  const point = pointAtOffset(track, PLAYER_GRID.offset, PLAYER_GRID.lane);
  carState.x = point.x;
  carState.z = point.z;
  carState.heading = point.heading;
  carState.vx = 0;
  carState.vz = 0;
  carState.speed = 0;
  carState.vF = 0;
  carState.vR = 0;
  carState.steer = 0;
  carState.wheelSpin = 0;
  resetAssistTelemetry(carState);
  carY = point.y;
  carPitch = 0;
  carModel.group.position.set(point.x, point.y, point.z);
  carModel.group.rotation.set(0, point.heading, 0);
  carModel.setSteer(0);
  carModel.spin(0);
  playerLocator.reset();
  visualLocator.reset();
  lastHit = playerLocator.nearest(point.x, point.z);
  lastIndex = indexAtDistance(track, PLAYER_GRID.offset);
  progress = 0;
  lap = 1;
  lapStart = null;
  lastLap = null;
  lastDelta = null;
  raceClock = 0;
  lastPosition = PLAYER_GRID_SLOT + 1;
  placeCamera();
}

// ---------------------------------------------------------------- results

function hideResults() {
  resultsEl.hidden = true;
  if (resultsPodium) {
    resultsPodium.hidden = true;
    resultsPodium.innerHTML = "";
  }
  lastResults = null;
}

function renderPodium(board) {
  if (!resultsPodium) return;
  resultsPodium.innerHTML = "";
  const podium = (board ?? []).filter((entry) => !entry.retired).slice(0, 3);
  if (!podium.length) {
    resultsPodium.hidden = true;
    return;
  }
  const leader = podium[0].time;
  for (const entry of podium) {
    const card = element(
      "div",
      `podium-card p${entry.position}${entry.player ? " player" : ""}`
    );
    card.style.setProperty(
      "--team",
      TEAMS[entry.teamId]?.css ?? hexToCss(entry.color ?? 0x888888)
    );
    const avatar = element("div", "podium-av");
    avatar.innerHTML = helmetSvg(entry.helmet ?? DEFAULT_HELMET, {
      size: 48,
      decorative: true,
    });
    const copy = element("div", "podium-copy");
    copy.append(
      element("b", "", entry.player ? entry.name || "YOU" : entry.name),
      element("em", "", entry.player ? entry.team || "TARMAC" : entry.team ?? "")
    );
    let time;
    if (entry.position === 1) time = formatTime(entry.time);
    else {
      const gap = entry.time - leader;
      time = gap < 60 ? `+${gap.toFixed(3)}` : `+${formatTime(gap)}`;
    }
    card.append(
      element("span", "podium-pos", `P${entry.position}`),
      avatar,
      copy,
      element("span", "podium-time", time)
    );
    resultsPodium.append(card);
  }
  resultsPodium.hidden = false;
}

function pushFinishRadio(retired, position) {
  const board = lastResults?.board ?? [];
  const winnerEntry = board.find((entry) => !entry.player && entry.position === 1);
  const runnerUpEntry = board.find((entry) => !entry.player && entry.position === 2);
  const rivalDriver = (entry) =>
    entry?.driver ?? RIVAL_DRIVERS.find((driver) => driver.id === entry?.driverId) ?? null;
  if (retired) {
    engineerRadio("retire", { count: radioSeq + 1 }, 8);
    const winner = rivalDriver(winnerEntry) ?? RIVAL_DRIVERS[0];
    if (winner) rivalRadio("win", winner, { position: 1, count: radioSeq + 1 }, 5);
    return;
  }
  engineerRadio("finish", { position, count: radioSeq + 1 }, 8);
  if (!winnerEntry) {
    const runnerUp = rivalDriver(runnerUpEntry);
    if (runnerUp) rivalRadio("lose", runnerUp, { position: 2, count: radioSeq + 1 }, 5);
  } else {
    const winner = rivalDriver(winnerEntry);
    if (winner) rivalRadio("win", winner, { position: 1, count: radioSeq + 1 }, 5);
  }
}

function renderResultStats(rows) {
  resultsStats.innerHTML = "";
  for (const [label, value] of rows) {
    const item = element("div", "result-stat");
    item.append(element("span", "", label), element("b", "", value));
    resultsStats.append(item);
  }
}

function renderResultList(board) {
  resultsList.innerHTML = "";
  resultsList.hidden = false;
  const leader = board[0]?.time ?? 0;
  for (const entry of board) {
    const row = element(
      "li",
      `result-row${entry.player ? " player" : ""}${entry.retired ? " retired" : ""}`
    );
    row.append(element("span", "result-pos", `P${entry.position}`));
    const dot = element("i", "result-dot");
    dot.style.background = `#${(entry.color ?? 0x888888).toString(16).padStart(6, "0")}`;
    const avatar = element("i", "result-av");
    avatar.innerHTML = helmetSvg(entry.helmet ?? DEFAULT_HELMET, {
      size: 24,
      decorative: true,
    });
    const name = element("span", "result-name");
    const teamText = entry.team || "TARMAC";
    name.append(
      element("b", "", entry.player ? entry.name || "YOU" : entry.name),
      element(
        "em",
        "",
        entry.player
          ? entry.retired
            ? `${teamText} · RETIRED`
            : teamText
          : entry.team
      )
    );
    row.append(dot, avatar, name);
    let time;
    if (entry.retired) time = "DNF";
    else if (entry.position === 1) time = formatTime(entry.time);
    else {
      const gap = entry.time - leader;
      time = gap < 60 ? `+${gap.toFixed(3)}` : `+${formatTime(gap)}`;
    }
    row.append(element("span", "result-time", time));
    resultsList.append(row);
  }
}

function finishRace() {
  if (raceFinished) return;
  raceFinished = true;
  paused = true;
  countdown = 0;
  goTimer = 0;
  startLightsEl.classList.remove("active", "go");
  for (const dot of startLightDots) dot.classList.remove("on", "go");
  track.setStartLights(0);
  ghostCar.group.visible = false;
  pauseView.hidden = true;
  menuView.hidden = true;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing", "photo", "replay");

  const diff = activeDifficulty();
  const best = sessionBestLap ?? bestLap;
  const targets = currentTargets();
  const medal = best ? medalFor(best, targets) : null;
  const retired = playerRetired;
  const board = rivalField
    ? rivalField.results(raceClock, raceClock, raceTotalLaps * track.length, {
        retired,
      })
    : [];
  const me = board.find((entry) => entry.player);
  lastPosition = me?.position ?? (retired ? RIVAL_COUNT + 1 : 1);
  lastResults = {
    kind: "race",
    board,
    position: lastPosition,
    best,
    medal: retired ? null : medal,
    time: raceClock,
    retired,
    difficulty: diff.id,
  };

  resultsEyebrow.textContent = retired ? "RETIRED · RACE OVER" : "RACE COMPLETE";
  resultsTitle.textContent = retired ? "DNF" : `P${lastPosition}`;
  resultsSubtitle.textContent = retired
    ? `DAMAGE 100% · ${raceTotalLaps} LAPS · ${diff.label} · ${track.label.toUpperCase()}`
    : `${raceTotalLaps} LAPS · ${track.label.toUpperCase()}`;
  resultsList.hidden = false;
  renderResultStats([
    ["YOUR TIME", retired ? "DNF" : formatTime(raceClock)],
    ["BEST LAP", best ? formatTime(best) : "--:--.---"],
    ["FIELD", `${RIVAL_COUNT + 1} CARS · ${diff.label}`],
    ["MEDAL", retired ? "—" : medal ? medal.toUpperCase() : "—"],
  ]);
  renderResultList(board);
  renderPodium(board);
  if (resultsAgainLabel) resultsAgainLabel.textContent = "RACE AGAIN";
  if (resultsGarageLabel) resultsGarageLabel.textContent = "BACK TO GARAGE";
  resultsShareRow.hidden = false;
  shareLastResult();
  resultsEl.hidden = false;
  updateModeUi();
  if (!retired) audio.cheer(lastPosition === 1 ? 1 : 0.5);
  pushFinishRadio(retired, lastPosition);
  remote.sendEvent("finish", {
    position: lastPosition,
    mode: "race",
    retired,
  });
}

function finishCareer() {
  if (raceFinished) return;
  raceFinished = true;
  paused = true;
  countdown = 0;
  goTimer = 0;
  startLightsEl.classList.remove("active", "go");
  for (const dot of startLightDots) dot.classList.remove("on", "go");
  track.setStartLights(0);
  ghostCar.group.visible = false;
  pauseView.hidden = true;
  menuView.hidden = true;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing", "photo", "replay");

  if (!career) career = createCareer(playerDriver);
  const diff = activeDifficulty();
  const best = sessionBestLap ?? bestLap;
  const targets = currentTargets();
  const retired = playerRetired;
  const board = rivalField
    ? rivalField.results(raceClock, raceClock, CAREER_LAPS * track.length, {
        retired,
      })
    : [];
  const me = board.find((entry) => entry.player);
  const position = me?.position ?? (retired ? RIVAL_COUNT + 1 : 1);
  lastPosition = position;
  const earnedPoints = retired ? 0 : pointsForPosition(position);
  const rounds = careerRounds(career.season);
  const roundNumber = Math.min(CAREER_ROUND_COUNT, career.round + 1);
  const roundInfo = rounds[career.round] ?? null;
  career = recordRound(career, {
    position,
    retired,
    contacts: [...careerContactedSet],
    cleanPasses: [...careerCleanPasses],
    bestLap: best,
    time: raceClock,
    weatherId,
    tyreId,
  });
  saveCareerState();
  const seasonComplete = Boolean(career.seasonComplete);
  const ranked = rankedStandings(career, playerDriver.name);
  const playerRank =
    ranked.find((entry) => entry.player)?.position ?? RIVAL_COUNT + 1;
  lastResults = {
    kind: "career",
    board,
    position,
    best,
    medal: retired ? null : best ? medalFor(best, targets) : null,
    time: raceClock,
    retired,
    difficulty: diff.id,
    points: earnedPoints,
    season: career.season,
    round: roundNumber,
    roundInfo,
    seasonComplete,
    teamId: career.teamId,
    weatherId,
    tyreId,
  };

  const gp = roundInfo?.gp ?? `ROUND ${roundNumber}`;
  resultsEyebrow.textContent = retired
    ? `RETIRED · ROUND ${roundNumber} · ${gp}`
    : seasonComplete
      ? `SEASON ${career.season} COMPLETE · ${gp}`
      : `ROUND ${roundNumber} · ${gp}`;
  resultsTitle.textContent = retired ? "DNF" : `P${position}`;
  resultsSubtitle.textContent = retired
    ? `DAMAGE 100% · ${CAREER_LAPS} LAPS · ${diff.label} · ${track.label.toUpperCase()}`
    : seasonComplete
      ? `SEASON ${career.season} COMPLETE · ${gp}`
      : `${CAREER_LAPS} LAPS · ${track.label.toUpperCase()} · ${gp}`;
  resultsList.hidden = false;
  renderResultStats([
    ["YOUR TIME", retired ? "DNF" : formatTime(raceClock)],
    ["BEST LAP", best ? formatTime(best) : "--:--.---"],
    ["POINTS", `+${earnedPoints} PTS`],
    ["SEASON", `${career.points} PTS · P${playerRank}`],
  ]);
  renderResultList(board);
  renderPodium(board);
  if (resultsAgainLabel) {
    resultsAgainLabel.textContent = seasonComplete ? "CAREER HUB" : "NEXT ROUND";
  }
  if (resultsGarageLabel) resultsGarageLabel.textContent = "CAREER HUB";
  resultsShareRow.hidden = false;
  shareLastResult();
  resultsEl.hidden = false;
  updateModeUi();
  if (!retired) audio.cheer(position === 1 ? 1 : position <= 3 ? 0.65 : 0.35);
  pushFinishRadio(retired, position);
  remote.sendEvent("finish", {
    position,
    mode: "career",
    retired,
    points: earnedPoints,
  });
}

function finishChallenge() {
  if (raceFinished) return;
  raceFinished = true;
  paused = true;
  countdown = 0;
  goTimer = 0;
  startLightsEl.classList.remove("active", "go");
  for (const dot of startLightDots) dot.classList.remove("on", "go");
  track.setStartLights(0);
  ghostCar.group.visible = false;
  pauseView.hidden = true;
  menuView.hidden = true;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing", "photo", "replay");

  const best = sessionBestLap ?? challengeBest ?? bestLap;
  const targets = currentTargets();
  const medal = best ? medalFor(best, targets) : null;
  if (best) {
    saveChallengeBest(activeChallenge.id, best);
    saveMedal(track.id, medal);
    challengeBest = loadChallengeBest(activeChallenge.id);
  }
  lastResults = {
    kind: "challenge",
    challenge: activeChallenge,
    best,
    medal,
    targets,
  };

  resultsEyebrow.textContent = activeChallenge?.title ?? "CHALLENGE COMPLETE";
  resultsTitle.textContent = best ? formatTime(best) : "--:--.---";
  resultsSubtitle.textContent = `${track.label.toUpperCase()} · ${challengeCarName(
    activeChallenge ?? { carId: carModel.id }
  )}`;
  resultsList.hidden = true;
  if (resultsPodium) {
    resultsPodium.hidden = true;
    resultsPodium.innerHTML = "";
  }
  renderResultStats([
    ["BEST LAP", best ? formatTime(best) : "--:--.---"],
    ["MEDAL", medal ? medal.toUpperCase() : "NO MEDAL"],
    ["GOLD TARGET", targets ? formatTime(targets.gold) : "--:--.---"],
    ["GAP", best && targets ? formatDelta(best - targets.gold) : "—"],
  ]);
  if (resultsAgainLabel) resultsAgainLabel.textContent = "RUN AGAIN";
  if (resultsGarageLabel) resultsGarageLabel.textContent = "BACK TO GARAGE";
  resultsShareRow.hidden = false;
  shareLastResult();
  resultsEl.hidden = false;
  audio.cheer(medal ? 1 : 0.4);
  remote.sendEvent("finish", { mode: "challenge", medal: medal ?? "none" });
}

function finishSession() {
  if (gameMode === "challenge") finishChallenge();
  else if (gameMode === "career") finishCareer();
  else if (gameMode === "race") finishRace();
}

// ------------------------------------------------------------ share card

function resultCardData() {
  const targets = currentTargets();
  const best = lastResults?.best ?? sessionBestLap ?? bestLap;
  const medal = lastResults?.medal ?? (best ? medalFor(best, targets) : null);
  const driver = `${playerDriver.name} · #${playerDriver.number}`;
  const helmet = playerDriver.helmet;
  if (lastResults?.kind === "challenge") {
    const challenge = lastResults.challenge;
    return {
      eyebrow: `${challenge.title} · ${challenge.dateLabel}`,
      headline: best ? formatTime(best) : "--:--.---",
      subline: `${challengeLayoutName(challenge)} · ${challengeCarName(challenge)}`,
      driver,
      helmet,
      tune: challenge.tuneLabel,
      result: medal
        ? `${medal.toUpperCase()} · ${formatDelta(best - targets.gold)} TO GOLD`
        : "NO MEDAL",
      medal,
      footer: `TARMAC · BROWSER RACING · ${challenge.key}`,
    };
  }
  if (lastResults?.kind === "career") {
    const season = lastResults.season ?? 1;
    const round = lastResults.round ?? 1;
    const gp = lastResults.roundInfo?.gp ?? `ROUND ${round}`;
    const retired = Boolean(lastResults.retired);
    const team = TEAMS[lastResults.teamId] ?? careerTeam();
    const raceWeather = weatherFor(lastResults.weatherId ?? weatherId);
    const raceTyre = tyreFor(lastResults.tyreId ?? tyreId);
    const totalPoints = career?.points ?? lastResults.points ?? 0;
    return {
      eyebrow: retired
        ? `CAREER · RETIRED · ROUND ${round} ${gp}`
        : lastResults.seasonComplete
          ? `CAREER · SEASON ${season} COMPLETE`
          : `CAREER · ROUND ${round} · ${gp}`,
      headline: retired ? "DNF" : `P${lastResults.position ?? lastPosition}`,
      subline: `${gp} · ${team.name}`,
      driver,
      helmet,
      tune: `${raceWeather.label} · ${raceTyre.name}`,
      result: retired
        ? `RETIRED · SEASON ${totalPoints} PTS`
        : `+${lastResults.points ?? 0} PTS · SEASON ${totalPoints} PTS`,
      medal: retired ? null : lastResults.medal ?? medal,
      footer: `TARMAC CAREER · SEASON ${season} · ROUND ${round}`,
    };
  }
  const retired = Boolean(lastResults?.retired);
  return {
    eyebrow: retired
      ? `RACE RETIRED · ${raceTotalLaps} LAPS`
      : `RACE RESULT · ${raceTotalLaps} LAPS`,
    headline: retired ? "DNF" : `P${lastResults?.position ?? lastPosition}`,
    subline: `${track.label} · ${CARS[carModel.id]?.name ?? carModel.id}`,
    driver,
    helmet,
    tune: currentTargets() ? "GARAGE TUNE" : "GARAGE TUNE",
    result: retired
      ? `RETIRED · 100% DAMAGE · ${activeDifficulty().label}`
      : best
        ? `BEST LAP ${formatTime(best)}`
        : "RACE COMPLETE",
    medal: retired ? null : medal,
    footer: `TARMAC · BROWSER RACING · ${track.name}`,
  };
}

function shareLastResult() {
  if (!lastResults) {
    resultsShareRow.hidden = true;
    return;
  }
  drawResultCard(shareCanvasEl, resultCardData());
}

function openShareCard() {
  if (!lastResults) return;
  shareLastResult();
  shareNote.textContent = "";
  shareModal.hidden = false;
}

function closeShareCard() {
  shareModal.hidden = true;
  if (shareCardBlobUrl) {
    URL.revokeObjectURL(shareCardBlobUrl);
    shareCardBlobUrl = null;
  }
}

function cardFilename() {
  const scope =
    lastResults?.kind === "challenge" && lastResults.challenge
      ? lastResults.challenge.id
      : lastResults?.kind === "career"
        ? `career-s${lastResults.season ?? 1}-r${lastResults.round ?? 1}`
        : "race";
  return `tarmac-${scope}.png`.replace(/[^a-z0-9.-]+/gi, "-");
}

function cardShareText() {
  if (lastResults?.kind === "challenge" && lastResults.challenge) {
    return `TARMAC ${lastResults.challenge.title.toLowerCase()} · ${lastResults.challenge.dateLabel}`;
  }
  if (lastResults?.kind === "career") {
    const gp = lastResults.roundInfo?.gp ?? `round ${lastResults.round ?? 1}`;
    return `TARMAC career · season ${lastResults.season ?? 1} · round ${lastResults.round ?? 1} ${gp}`;
  }
  return "TARMAC race result";
}

// ------------------------------------------------------------ replay / photo

const REPLAY_CAMERAS = ["chase", "tv"];

function toggleReplayPlayback() {
  if (!replayActive || replay.empty) return;
  replayPlaying = !replayPlaying;
  if (replayPlaying && replayClock >= replay.duration - 0.02) replayClock = 0;
  if (replayPlay) replayPlay.textContent = replayPlaying ? "PAUSE" : "PLAY";
}

function cycleReplayCamera() {
  if (!replayActive) return;
  const next = (REPLAY_CAMERAS.indexOf(replayCameraMode) + 1) % REPLAY_CAMERAS.length;
  replayCameraMode = REPLAY_CAMERAS[next];
  if (replayCamera) replayCamera.textContent = replayCameraMode.toUpperCase();
  updateReplay(0);
}

function seekReplay(value) {
  if (!replayActive) return;
  replayClock = Math.max(0, Math.min(Number(value) || 0, replay.duration));
  updateReplay(0);
}

function openReplay() {
  if (!running || replay.empty) return;
  if (!resultsEl.hidden || !challengeModal.hidden || !shareModal.hidden || !careerModal.hidden) {
    return;
  }
  closePhoto();
  replayActive = true;
  replayPlaying = true;
  replayClock = 0;
  replayCameraMode = "chase";
  paused = true;
  pauseView.hidden = true;
  menuView.hidden = true;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing", "photo");
  document.body.classList.add("replay");
  replayUi.hidden = false;
  if (replayScrub) {
    replayScrub.max = replay.duration.toFixed(2);
    replayScrub.value = "0";
  }
  if (replayPlay) replayPlay.textContent = "PAUSE";
  if (replayCamera) replayCamera.textContent = "CHASE";
  ghostCar.group.visible = false;
  updateReplay(0);
}

function closeReplay() {
  if (!replayActive) return;
  replayActive = false;
  replayPlaying = false;
  if (replayUi) replayUi.hidden = true;
  document.body.classList.remove("replay");
}

function exitReplay() {
  const wasRunning = running;
  closeReplay();
  if (!wasRunning) return;
  paused = true;
  carModel.setDriverHidden(cameraMode === "cockpit");
  showPause();
}

function updateReplay(dt) {
  if (!replayActive) return;
  if (replayPlaying && !replay.empty) {
    replayClock = Math.min(replayClock + dt, replay.duration);
    if (replayClock >= replay.duration - 1e-4) {
      replayClock = replay.duration;
      replayPlaying = false;
      if (replayPlay) replayPlay.textContent = "PLAY";
    }
  }
  const pose = replay.poseAt(replayClock);
  if (!pose) return;

  carModel.group.position.set(pose.x, pose.y, pose.z);
  carModel.group.rotation.set(-pose.pitch, pose.heading, 0);
  carModel.setSteer(-pose.steer * 0.32);
  carModel.spin((pose.speed * pose.t * 1.4) % (Math.PI * 2));
  carModel.setDriverHidden(false);

  const sin = Math.sin(pose.heading);
  const cos = Math.cos(pose.heading);
  const speedFactor = Math.min(pose.speed / MAX_SPEED, 1) ** 2;
  if (replayCameraMode === "tv") {
    const side = 14 + speedFactor * 5;
    const height = 5.4 + speedFactor * 1.4;
    camPos.set(
      pose.x - sin * 8 + cos * side,
      pose.y + height,
      pose.z - cos * 8 - sin * side
    );
  } else {
    const back = 8.4 + speedFactor * 4.4;
    camPos.set(
      pose.x - sin * back,
      pose.y + 3.1 + speedFactor * 1.2,
      pose.z - cos * back
    );
  }
  const blend = dt > 0 ? 1 - Math.exp(-6 * dt) : 1;
  camera.position.lerp(camPos, blend);
  lookTarget.set(pose.x + sin * 7, pose.y + 1, pose.z + cos * 7);
  camera.lookAt(lookTarget);
  const targetFov = replayCameraMode === "tv" ? 34 : 46 + speedFactor * 14;
  camera.fov += (targetFov - camera.fov) * blend;
  camera.updateProjectionMatrix();

  if (replayScrub) replayScrub.value = String(replayClock);
  if (replayTime) {
    replayTime.textContent = `${replayClock.toFixed(1)} / ${replay.duration.toFixed(1)}`;
  }
}

function updatePhotoCamera(dt, snap = false) {
  if (!photoActive) return;
  const focus = carModel.group.position;
  photoOrbit.target.lerp(tmp.set(focus.x, focus.y + 0.55, focus.z), snap ? 1 : 0.2);
  const cosPitch = Math.cos(photoOrbit.pitch);
  camPos.set(
    photoOrbit.target.x + Math.sin(photoOrbit.yaw) * cosPitch * photoOrbit.distance,
    photoOrbit.target.y + Math.sin(photoOrbit.pitch) * photoOrbit.distance,
    photoOrbit.target.z + Math.cos(photoOrbit.yaw) * cosPitch * photoOrbit.distance
  );
  camera.position.lerp(camPos, snap ? 1 : Math.min(1, dt * 10));
  lookTarget.copy(photoOrbit.target);
  camera.lookAt(lookTarget);
  camera.fov += (36 - camera.fov) * (snap ? 1 : Math.min(1, dt * 8));
  camera.updateProjectionMatrix();
}

function openPhoto() {
  if (!running) return;
  if (!resultsEl.hidden || !challengeModal.hidden || !shareModal.hidden || !careerModal.hidden) {
    return;
  }
  closeReplay();
  photoActive = true;
  paused = true;
  pauseView.hidden = true;
  menuView.hidden = true;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing", "replay");
  document.body.classList.add("photo");
  photoUi.hidden = false;
  photoNoteTimer = 0;
  if (photoNote) photoNote.textContent = "DRAG TO ORBIT · SCROLL TO ZOOM";
  const focus = carModel.group.position;
  photoOrbit.target.set(focus.x, focus.y + 0.55, focus.z);
  photoOrbit.yaw = carState.heading + Math.PI * 0.78;
  photoOrbit.pitch = 0.27;
  photoOrbit.distance = 11;
  updatePhotoCamera(0, true);
}

function closePhoto() {
  if (!photoActive) return;
  photoActive = false;
  if (photoUi) photoUi.hidden = true;
  document.body.classList.remove("photo");
}

function exitPhoto() {
  const wasRunning = running;
  closePhoto();
  if (!wasRunning) return;
  paused = true;
  carModel.setDriverHidden(cameraMode === "cockpit");
  showPause();
}

function capturePhoto() {
  if (!photoActive) return;
  if (!shouldAdvanceSimulation(webglRecovery)) {
    if (photoNote) photoNote.textContent = "CAPTURE FAILED";
    photoNoteTimer = 2;
    return;
  }
  updatePhotoCamera(0, true);
  // Render and read back in the same task so the drawing buffer is still
  // intact; the renderer is created without preserveDrawingBuffer. A lost GPU
  // context must never throw out of the capture button.
  try {
    renderer.render(scene, camera);
  } catch {
    if (photoNote) photoNote.textContent = "CAPTURE FAILED";
    photoNoteTimer = 2;
    return;
  }
  let url = "";
  try {
    url = renderer.domElement.toDataURL("image/png");
  } catch {
    url = "";
  }
  if (!url) {
    if (photoNote) photoNote.textContent = "CAPTURE FAILED";
    photoNoteTimer = 2;
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const link = document.createElement("a");
  link.href = url;
  link.download = `tarmac-${track.id}-${stamp}.png`;
  document.body.append(link);
  link.click();
  link.remove();
  if (photoNote) photoNote.textContent = "PHOTO SAVED";
  photoNoteTimer = 2.4;
}

function refreshPauseTools() {
  if (pauseReplay) {
    pauseReplay.disabled = replay.empty;
    pauseReplay.title = replay.empty ? "Complete a lap to unlock the replay" : "";
  }
  if (pausePhoto) pausePhoto.disabled = false;
}

function showPause() {
  menuView.hidden = true;
  pauseView.hidden = false;
  overlay.classList.remove("hidden");
  document.body.classList.remove("racing");
  refreshPauseTools();
}

function hideOverlay() {
  // Release focus from garage/pause/results buttons before the overlay fades
  // out, so a key pressed right after Start/Resume is never swallowed by a
  // still-focused hidden control.
  const active = document.activeElement;
  if (active && active !== document.body && typeof active.blur === "function") {
    active.blur();
  }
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
  document.body.classList.remove("racing", "photo", "replay");
  hideResults();
  closeShareCard();
  closeReplay();
  closePhoto();
  ghostCar.group.visible = false;
  // Unpin and dispose rival bodies when leaving the race so their shared
  // scenes can be evicted; the next grid rebuilds the field on demand.
  if (rivalField) {
    rivalField.dispose();
    rivalField = null;
  }
  clearRadio();
  sessionBestLap = null;
  replay.reset();
  if (gameMode === "challenge") returnFromChallenge();
  else if (gameMode === "career") returnFromCareer();
  menuStage.visible = true;
  resetCar();
  placeMenuCamera();
  updateMenuInfo();
  updateModeUi();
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
  baseStats = effectiveStats(carModel.id, custom);
  applyHandling();
  const readout = statReadout(baseStats);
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
  trackLabelEl.textContent = `${track.name} · ${track.surface}`;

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
  syncConditionControls();
  syncDriverUi();
  updateLaunchState();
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

  const previous = track;
  // Detach the outgoing root before dropping its pin so any overflow eviction
  // disposes a track that is no longer in the scene. A cached target is then
  // re-added as-is; a miss builds and caches it before pinning it active.
  scene.remove(previous.group);
  trackCache.unpin(previous.id);
  let next = trackCache.get(id);
  if (!next) {
    next = createTrack(id);
    trackCache.put(id, next);
  }
  trackCache.pin(id);
  scene.add(next.group);
  track = next;
  playerLocator = createSegmentLocator(track.points);
  visualLocator = createSegmentLocator(track.points);
  applyWeatherScene();

  bestLap = loadBest();
  buildMinimap();
  placeMenuStage();
  resetCar();
  placeMenuCamera();
  updateMenuInfo();
  if (rivalField) {
    rivalField.dispose();
    rivalField = null;
  }
  refreshGhost();
  updateMedalHud();
  updateLaunchState();
}

function selectCar(id) {
  if (!CARS[id] || id === carModel.id) return;
  saveCustom(carModel.id, custom);
  store("tarmac.car", id);

  // Release any rival bodies first: the cached GLB scene can only be mounted
  // in one group at a time, and the new player car may be one of them.
  if (rivalField) {
    rivalField.dispose();
    rivalField = null;
  }

  scene.remove(carModel.group);
  carModel.dispose();
  carModel = createCarModel(id);
  custom = loadCustom(id);
  liveryId = custom.preset ?? "custom";
  applyCustomToModel(carModel, custom);
  carModel.setDriverHelmet(playerDriver.helmet);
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
  refreshGhost();
  updateMedalHud();
  updateLaunchState();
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
  const chase = usableCamera(carModel.chase?.near, SAFE_CAMERAS.near);
  const cockpit = usableCamera(carModel.cockpit, SAFE_CAMERAS.cockpit);
  const bumper = usableCamera(carModel.bumper, SAFE_CAMERAS.bumper);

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
  syncCameraSafety();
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
  resetAssistTelemetry(carState);

  carY = track.start.y;
  carPitch = 0;
  carModel.group.position.set(carState.x, carY, carState.z);
  carModel.group.rotation.set(-carPitch, carState.heading, 0);
  carModel.setSteer(0);
  carModel.spin(0);

  playerLocator.reset();
  visualLocator.reset();
  lastHit = playerLocator.nearest(carState.x, carState.z);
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
  raceFinished = false;
  playerDamage = 0;
  playerRetired = false;
  retireClock = 0;
  smokeClock = 0;
  tyreWear = 0;
  impactFx.reset();
  applyHandling();
  ghostSamples = [];
  ghostSampleClock = 0;
  ghostCar.group.visible = false;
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
      const hit = playerLocator.nearest(px, pz);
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
        onWallHit(vN);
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

function resolveRivalCollisions() {
  if (!isRaceLike() || !rivalField || !rivalField.visible) return false;
  const diff = DIFFICULTIES[rivalField.difficulty] ?? activeDifficulty();
  let touched = false;

  for (const rival of rivalField.rivals) {
    if (rival.finished) continue;
    const dx = carState.x - rival.x;
    const dz = carState.z - rival.z;
    if (dx * dx + dz * dz > 36) continue;

    collisionPlayerBox.x = carState.x;
    collisionPlayerBox.z = carState.z;
    collisionPlayerBox.heading = carState.heading;
    collisionRivalBox.x = rival.x;
    collisionRivalBox.z = rival.z;
    collisionRivalBox.heading = rival.heading;
    const contact = obbContact(
      collisionPlayerBox,
      collisionRivalBox,
      CAR_COLLIDER.halfWidth,
      CAR_COLLIDER.halfLength
    );
    if (!contact) continue;
    touched = true;

    const { nx, nz, depth, cx, cz } = contact;
    // Separate both bodies. The player gives slightly more ground so contact
    // reads as a real shove without either car teleporting.
    carState.x += nx * depth * 0.52;
    carState.z += nz * depth * 0.52;
    const rivalPush = depth * 0.48;
    const pushBack = -(nx * rival.tx + nz * rival.tz) * rivalPush;
    const pushLateral = -(nx * rival.tz - nz * rival.tx) * rivalPush;
    rival.s = wrapDistance(rival.s + pushBack, track.length);
    rival.laneOffset += pushLateral;

    const rvx = rival.vx;
    const rvz = rival.vz;
    const closing = -((carState.vx - rvx) * nx + (carState.vz - rvz) * nz);
    if (closing > 0) {
      const impulse = (1 + 0.28) * closing * 0.5;
      carState.vx += nx * impulse;
      carState.vz += nz * impulse;
      const dvx = -nx * impulse;
      const dvz = -nz * impulse;
      const dvTangent = dvx * rival.tx + dvz * rival.tz;
      const dvLateral = dvx * rival.tz - dvz * rival.tx;
      rival.speed = Math.max(0, rival.speed + dvTangent);
      rival.laneVel += dvLateral;

      if (rival.hitCooldown <= 0 && closing > RIVAL_HIT_MIN_CLOSING) {
        const severity = Math.max(0.08, Math.min(1, closing / 26));
        rival.hitCooldown = 0.35;
        rival.hitFlash = 1;
        onRivalContact(rival);
        rival.damage = Math.min(
          1,
          rival.damage + (0.05 + closing * 0.0075) * diff.rivalDamageScale
        );
        playerDamage = Math.min(
          100,
          playerDamage + (6 + closing * 0.95) * diff.contactScale
        );
        if (playerDamage >= 100 && !playerRetired) markPlayerRetired();
        const scrub = 1 - (0.04 + severity * 0.06);
        carState.vx *= scrub;
        carState.vz *= scrub;

        const rx = cx - rival.x;
        const rz = cz - rival.z;
        const lever = rx * nz - rz * nx;
        const torque = Math.max(
          -5.5,
          Math.min(5.5, lever * (0.7 + severity * 1.4))
        );
        rival.yawVel += torque;
        rival.yawKick = Math.max(
          -0.34,
          Math.min(0.34, rival.yawKick + torque * 0.028)
        );

        impactShake = Math.max(impactShake, 0.14 + 0.32 * severity);
        audio.clash(0.35 + 0.65 * severity);
        impactFx.clash({
          x: cx,
          y: (rival.y ?? carY) + 0.55,
          z: cz,
          nx,
          nz,
          intensity: severity,
        });
        remote.sendEvent("impact", { intensity: Number(severity.toFixed(2)) });
        applyHandling();
      }
    }

    rivalField.place(rival);

    const sin = Math.sin(carState.heading);
    const cos = Math.cos(carState.heading);
    carState.vF = carState.vx * sin + carState.vz * cos;
    carState.vR = carState.vx * cos - carState.vz * sin;
    carState.speed = Math.hypot(carState.vx, carState.vz);
  }

  return touched;
}

function simulate(input) {
  if (raceFinished) return;
  if (isRaceLike() && playerDamage >= 100 && !playerRetired) {
    markPlayerRetired();
  }
  // Retired cars ignore the driver and brake to a halt without reversing
  // (stepCar treats brake as reverse once vF <= 0.5, so the handbrake finishes
  // the last half metre per second).
  let driveInput = input;
  if (playerRetired) {
    retireClock += FIXED_STEP;
    const slowing = carState.vF > 0.5;
    driveInput = {
      throttle: 0,
      steer: 0,
      brake: slowing ? 1 : 0,
      handbrake: !slowing,
    };
  }
  const before = playerLocator.nearest(carState.x, carState.z);
  const surface = surfaceAt(before);

  stepCar(carState, driveInput, FIXED_STEP, surface, handling, {
    profile: profileFor(carModel.id),
    assists,
  });
  resolveWallCollision();
  if (isRaceLike() && rivalField && rivalField.visible) {
    rivalField.update(FIXED_STEP, raceClock);
    if (resolveRivalCollisions()) resolveWallCollision();
  }

  if (
    playerRetired &&
    (carState.speed < RETIRE_STOP_SPEED || retireClock >= RETIRE_TIMEOUT)
  ) {
    finishSession();
    return;
  }

  const hit = playerLocator.nearest(carState.x, carState.z);
  lastHit = hit;
  const previousSurface = currentSurface;
  currentSurface = surfaceAt(hit);
  if (previousSurface !== SURFACES.grass && currentSurface === SURFACES.grass) {
    onGrassEntry();
  }

  // Tyre wear accrues per metre travelled: faster in conditions a compound
  // is not designed for, and faster still on kerbs and grass. Handling is
  // refreshed only when the quantised wear steps up.
  const moved = carState.speed * FIXED_STEP;
  if (moved > 0 && tyreWear < 1) {
    const beforeStep = Math.floor(tyreWear * 200);
    const surfaceWear =
      currentSurface === SURFACES.grass ? 1.5 : currentSurface === SURFACES.kerb ? 1.25 : 1;
    tyreWear = Math.min(1, tyreWear + (moved / track.length) * wearPerLap * surfaceWear);
    if (Math.floor(tyreWear * 200) !== beforeStep) applyHandling();
  }
  checkTyreRadio();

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
    sessionBestLap =
      sessionBestLap === null ? lapTime : Math.min(sessionBestLap, lapTime);
    if (!isRaceLike()) finishGhostLap(lapTime);
    if (previousBest === null || lapTime < previousBest) {
      bestLap = lapTime;
      saveBest(bestLap);
    }
    saveMedal(track.id, medalFor(lapTime, currentTargets()));
    updateMedalHud();
    lap += 1;
    lapStart = raceClock;
    progress -= track.length;
    remote.sendEvent("lap", { lap, time: Number(lapTime.toFixed(3)) });
    if (isRaceLike()) {
      if (lap === raceTotalLaps) {
        engineerRadio("finalLap", {
          lap: lap - 1,
          total: raceTotalLaps,
          time: formatTime(lapTime),
          count: radioSeq + 1,
        });
      } else if (lap < raceTotalLaps) {
        engineerRadio("lap", {
          lap: lap - 1,
          total: raceTotalLaps,
          time: formatTime(lapTime),
          count: radioSeq + 1,
        });
      }
    }
    if (gameMode !== "hotlap" && lap > raceTotalLaps) {
      finishSession();
      return;
    }
  }
  trackCleanPasses();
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
  const ahead = visualLocator.nearest(aheadX, aheadZ);
  const behind = visualLocator.nearest(behindX, behindZ);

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

  const near = usableCamera(carModel.chase?.near, SAFE_CAMERAS.near);
  const far = usableCamera(carModel.chase?.far, SAFE_CAMERAS.far);
  const cockpit = usableCamera(carModel.cockpit, SAFE_CAMERAS.cockpit);
  const bumper = usableCamera(carModel.bumper, SAFE_CAMERAS.bumper);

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
  syncCameraSafety();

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

  lapEl.textContent = String(
    gameMode === "hotlap" ? lap : Math.min(lap, raceTotalLaps)
  );
  const lapTime = lapStart === null ? 0 : raceClock - lapStart;
  lapTimeEl.textContent = formatTime(lapTime);
  bestEl.textContent = bestLap === null ? "--:--.---" : formatTime(bestLap);
  lastEl.textContent = lastLap === null ? "--:--.---" : formatTime(lastLap);

  const live = liveGhostDelta();
  const deltaValue = live !== null ? live : lastDelta;
  if (deltaLabel) deltaLabel.textContent = live !== null ? "LIVE" : "DELTA";
  if (deltaValue === null) {
    deltaEl.textContent = "--.---";
    deltaEl.className = "";
  } else {
    deltaEl.textContent = formatDelta(deltaValue);
    deltaEl.className = deltaValue < 0 ? "good" : "bad";
  }

  if (isRaceLike() && positionEl) {
    const position = rivalField
      ? rivalField.positionOf(playerRaceDistance(), null, playerRetired)
      : PLAYER_GRID_SLOT + 1;
    if (
      position < lastPositionRadio &&
      !playerRetired &&
      raceClock > 1 &&
      countdown <= 0
    ) {
      engineerRadio("position", {
        position,
        gap: gapToAhead(),
        count: radioSeq + 1,
      });
    }
    lastPositionRadio = position;
    lastPosition = position;
    positionEl.textContent = playerRetired
      ? "RETIRED"
      : `P${position} / ${RIVAL_COUNT + 1}`;
  }
  syncDamageHud();
  syncTyreHud();
}

function startEngine() {
  audio.start();
  audio.setVoice(CARS[carModel.id]?.audio ?? "v8");
  menuStage.visible = false;
  raceFinished = false;
  sessionBestLap = null;
  hideResults();
  closeShareCard();
  closeReplay();
  closePhoto();
  clearRadio();
  careerCleanPasses = [];
  careerContactedSet = new Set();
  careerAheadSet = new Set();
  lastCleanPassAt = -99;
  radioChatterClock = 0;
  lastRadioContactAt = -99;
  lastRadioWallAt = -99;
  lastRadioOfftrackAt = -99;
  lastRadioRivalAt = -99;
  lastWearRadioBucket = 0;
  lastPositionRadio = PLAYER_GRID_SLOT + 1;
  countdownTauntDone = false;
  replay.reset();
  rivalField?.setVisible(false);
  baseStats = challengeTune
    ? effectiveStats(carModel.id, { ...custom, tune: challengeTune })
    : effectiveStats(carModel.id, custom);
  resetCar();
  refreshGhost();
  if (isRaceLike()) {
    ensureRivals();
    rivalField.reset();
    placeOnGrid();
    for (let index = 0; index < rivalField.rivals.length; index += 1) {
      if (rivalField.rivals[index].distance > 0) careerAheadSet.add(index);
    }
    engineerRadio("lights", { lap: 1, total: raceTotalLaps });
    if (weatherId !== "clear") {
      engineerRadio("weather", { weather: weatherFor(weatherId).label });
    }
  } else if (gameMode === "challenge") {
    raceTotalLaps = activeChallenge?.laps ?? 3;
  }
  running = true;
  paused = false;
  updateModeUi();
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
    if (isRaceLike() && on === 3 && !countdownTauntDone) {
      countdownTauntDone = true;
      rivalRadio("taunt", rivalField?.rivals[0]?.driver ?? RIVAL_DRIVERS[0], {
        lap: 1,
      });
    }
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
    if (isRaceLike()) engineerRadio("go", { lap: 1, total: raceTotalLaps });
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
  const pose = replayActive ? carModel.group : null;
  const x = toX(pose ? pose.position.x : carState.x);
  const y = toY(pose ? pose.position.z : carState.z);
  const heading = pose ? pose.rotation.y : carState.heading;
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);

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
  return (
    !controlsUi.modal.hidden ||
    !creditsModal.hidden ||
    !challengeModal.hidden ||
    !careerModal.hidden ||
    !shareModal.hidden ||
    !resultsEl.hidden ||
    replayActive ||
    photoActive
  );
}

function handleResultsAgain() {
  if (lastResults?.kind === "career") {
    const goHub = Boolean(lastResults.seasonComplete);
    quitToMenu();
    if (goHub) openCareer();
    else startCareerRound();
    return;
  }
  startEngine();
}

function handleResultsGarage() {
  if (lastResults?.kind === "career") {
    quitToMenu();
    openCareer();
    return;
  }
  quitToMenu();
}

function startOrResume() {
  if (replayActive) {
    toggleReplayPlayback();
    return;
  }
  if (photoActive) return;
  if (!controlsUi.modal.hidden || !creditsModal.hidden) return;
  if (!challengeModal.hidden) {
    closeChallenges();
    return;
  }
  if (!careerModal.hidden) {
    if (careerStart && !careerStart.disabled) startCareerRound();
    return;
  }
  if (!shareModal.hidden) {
    closeShareCard();
    return;
  }
  if (!resultsEl.hidden) {
    handleResultsAgain();
    return;
  }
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
  if (replayActive) {
    exitReplay();
    return;
  }
  if (photoActive) {
    exitPhoto();
    return;
  }
  if (!shareModal.hidden) {
    closeShareCard();
    return;
  }
  if (!challengeModal.hidden) {
    closeChallenges();
    return;
  }
  if (!careerModal.hidden) {
    closeCareer();
    return;
  }
  if (!controlsUi.modal.hidden || !creditsModal.hidden) return;
  if (!running || raceFinished) return;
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
  else if (command === "reset") {
    if (!resultsEl.hidden && lastResults?.kind === "career") handleResultsAgain();
    else startEngine();
  }
}

// Keyboard hotkeys are gated by the live driving context. Pad and phone
// handlers keep their own modal-aware semantics, so only the keyboard sink
// consults this predicate.
function keyboardHotkeyAllowed(code, event) {
  if (code === "Escape") return true;
  if (!running || raceFinished || modalOpen()) return false;
  const guardedFocus =
    isGuardedTarget(document.activeElement) || isGuardedTarget(event?.target);
  if (guardedFocus) return false;
  // Enter starts a race from the garage or resumes from pause; while actively
  // driving it is a harmless no-op (startOrResume falls through).
  if (code === "Enter") return true;
  // Q keeps its pause-menu "quit to garage" meaning and never fires mid-lap.
  if (code === "KeyQ") return paused;
  return hotkeyAllowed({
    code,
    running,
    paused,
    modalOpen: false,
    guardedFocus: false,
  });
}

const inputApi = createInput(
  {
  onStart: startOrResume,
  onPause: togglePause,
  onQuit() {
    if (modalOpen() && !raceFinished) return;
    if (paused) quitToMenu();
  },
  onReset() {
    if (modalOpen() && resultsEl.hidden) return;
    if (!resultsEl.hidden && lastResults?.kind === "career") {
      handleResultsAgain();
      return;
    }
    startEngine();
  },
  onCamera() {
    if (photoActive) return;
    if (replayActive) {
      cycleReplayCamera();
      return;
    }
    if (modalOpen()) return;
    cycleCamera();
  },
  onReplay() {
    if (photoActive) return;
    if (replayActive) {
      toggleReplayPlayback();
      return;
    }
    if (!running || paused || !resultsEl.hidden) return;
    openReplay();
  },
  onPhoto() {
    if (replayActive) return;
    if (photoActive) {
      exitPhoto();
      return;
    }
    if (!running || paused || !resultsEl.hidden) return;
    openPhoto();
  },
  onMute() {
    if (modalOpen()) return;
    toggleAudioMute();
  },
  onDevicesChanged() {
    refreshPadSelect();
    if (!controlsUi.modal.hidden) updateControlsLive();
  },
  },
  { keyboardHotkeyAllowed }
);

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

// ------------------------------------------------------------ retention UI

function copyResultLink() {
  const challenge = lastResults?.kind === "challenge" ? lastResults.challenge : null;
  const url = challenge
    ? shareUrlFor(window.location, challenge)
    : `${window.location.origin}${window.location.pathname}`;
  const done = () => {
    const original = resultsCopyButton.textContent;
    resultsCopyButton.textContent = "COPIED";
    setTimeout(() => {
      resultsCopyButton.textContent = original;
    }, 1600);
  };
  navigator.clipboard
    ?.writeText(url)
    .then(done)
    .catch(() => {
      window.prompt("Copy this link", url);
    });
}

function downloadShareCard() {
  shareCanvasEl.toBlob((blob) => {
    if (!blob) {
      shareNote.textContent = "PNG EXPORT FAILED";
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = cardFilename();
    document.body.append(link);
    link.click();
    link.remove();
    shareNote.textContent = "PNG DOWNLOADED";
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, "image/png");
}

if (modeToggle) {
  modeToggle.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (!button || gameMode === "challenge" || gameMode === "career") return;
    garageMode = button.dataset.mode === "race" ? "race" : "hotlap";
    gameMode = garageMode;
    store("tarmac.mode", garageMode);
    updateModeUi();
  });
}

if (difficultyToggle) {
  difficultyToggle.addEventListener("click", (event) => {
    const button = event.target.closest("[data-difficulty]");
    if (!button || button.disabled) return;
    setDifficulty(button.dataset.difficulty);
  });
}

if (challengeButton) {
  challengeButton.addEventListener("click", () => openChallenges());
}
if (challengeClose) challengeClose.addEventListener("click", closeChallenges);
if (challengeModal) {
  challengeModal.addEventListener("click", (event) => {
    if (event.target === challengeModal) closeChallenges();
  });
}
if (challengeGrid) {
  challengeGrid.addEventListener("click", (event) => {
    const start = event.target.closest("[data-challenge]");
    if (start) {
      const challenge = challengePool.find(
        (entry) => entry.id === start.dataset.challenge
      );
      if (challenge) startChallenge(challenge);
      return;
    }
    const link = event.target.closest("[data-challenge-link]");
    if (link) {
      const challenge = challengePool.find(
        (entry) => entry.id === link.dataset.challengeLink
      );
      if (challenge) copyChallengeLink(challenge);
    }
  });
}

if (careerButton) careerButton.addEventListener("click", openCareer);
if (careerClose) careerClose.addEventListener("click", closeCareer);
if (careerModal) {
  careerModal.addEventListener("click", (event) => {
    if (event.target === careerModal) closeCareer();
  });
}
if (careerStart) {
  careerStart.addEventListener("click", () => {
    if (!careerStart.disabled) startCareerRound();
  });
}
if (careerOffers) {
  careerOffers.addEventListener("click", (event) => {
    const button = event.target.closest("[data-career-offer]");
    if (!button || button.disabled) return;
    acceptCareerContract(button.dataset.careerOffer);
  });
}

function applyHelmetChange(patch) {
  playerDriver = normaliseDriver({
    ...playerDriver,
    helmet: { ...playerDriver.helmet, ...patch },
  });
  saveDriverState();
  syncDriverUi();
}

if (helmetPatternPicker) {
  helmetPatternPicker.addEventListener("click", (event) => {
    const button = event.target.closest("[data-helmet-pattern]");
    if (!button) return;
    applyHelmetChange({ pattern: button.dataset.helmetPattern });
  });
}
if (helmetVisorPicker) {
  helmetVisorPicker.addEventListener("click", (event) => {
    const button = event.target.closest("[data-helmet-visor]");
    if (!button) return;
    applyHelmetChange({ visor: button.dataset.helmetVisor });
  });
}
for (const [input, key] of [
  [helmetPrimary, "paint"],
  [helmetSecondary, "secondary"],
  [helmetAccent, "accent"],
]) {
  if (!input) continue;
  input.addEventListener("input", () => {
    applyHelmetChange({ [key]: cssToHex(input.value) });
  });
}

const cleanDriverName = (value) =>
  String(value ?? "")
    .replace(/[^A-Za-z0-9 ._-]/g, "")
    .slice(0, 14)
    .toUpperCase();

if (driverNameInput) {
  driverNameInput.addEventListener("input", () => {
    if (gameMode === "career" && running && !raceFinished) return;
    const cleaned = cleanDriverName(driverNameInput.value);
    if (driverNameInput.value !== cleaned) driverNameInput.value = cleaned;
    playerDriver = normaliseDriver({ ...playerDriver, name: cleaned });
    saveDriverState();
    syncDriverUi({ skipName: true, skipNumber: true });
  });
  driverNameInput.addEventListener("change", () => syncDriverUi());
}
if (driverNumberInput) {
  driverNumberInput.addEventListener("input", () => {
    if (gameMode === "career" && running && !raceFinished) return;
    const raw = driverNumberInput.value.replace(/[^0-9]/g, "").slice(0, 2);
    if (driverNumberInput.value !== raw) driverNumberInput.value = raw;
    if (raw === "") return;
    const value = Math.max(1, Math.min(99, Number(raw)));
    playerDriver = normaliseDriver({ ...playerDriver, number: value });
    saveDriverState();
    syncDriverUi({ skipName: true, skipNumber: true });
  });
  driverNumberInput.addEventListener("change", () => syncDriverUi());
}

if (resultsAgain) resultsAgain.addEventListener("click", handleResultsAgain);
if (resultsGarage) resultsGarage.addEventListener("click", handleResultsGarage);
if (resultsCardButton) resultsCardButton.addEventListener("click", openShareCard);
if (resultsCopyButton) resultsCopyButton.addEventListener("click", copyResultLink);

if (pauseReplay) pauseReplay.addEventListener("click", openReplay);
if (pausePhoto) pausePhoto.addEventListener("click", openPhoto);

if (replayPlay) replayPlay.addEventListener("click", toggleReplayPlayback);
if (replayExit) replayExit.addEventListener("click", exitReplay);
if (replayCamera) replayCamera.addEventListener("click", cycleReplayCamera);
if (replayScrub) {
  replayScrub.addEventListener("input", () => {
    seekReplay(replayScrub.value);
  });
}

if (photoShot) photoShot.addEventListener("click", capturePhoto);
if (photoExit) photoExit.addEventListener("click", exitPhoto);

let photoDrag = null;
renderer.domElement.addEventListener("pointerdown", (event) => {
  if (!photoActive) return;
  photoDrag = { x: event.clientX, y: event.clientY };
  renderer.domElement.setPointerCapture?.(event.pointerId);
});
renderer.domElement.addEventListener("pointermove", (event) => {
  if (!photoActive || !photoDrag) return;
  const dx = event.clientX - photoDrag.x;
  const dy = event.clientY - photoDrag.y;
  photoDrag = { x: event.clientX, y: event.clientY };
  photoOrbit.yaw -= dx * 0.006;
  photoOrbit.pitch = Math.max(-0.05, Math.min(1.15, photoOrbit.pitch + dy * 0.004));
});
window.addEventListener("pointerup", () => {
  photoDrag = null;
});
renderer.domElement.addEventListener(
  "wheel",
  (event) => {
    if (!photoActive) return;
    event.preventDefault();
    photoOrbit.distance = Math.max(
      4.5,
      Math.min(26, photoOrbit.distance + event.deltaY * 0.012)
    );
  },
  { passive: false }
);

if (shareClose) shareClose.addEventListener("click", closeShareCard);
if (shareModal) {
  shareModal.addEventListener("click", (event) => {
    if (event.target === shareModal) closeShareCard();
  });
}
if (shareDownload) shareDownload.addEventListener("click", downloadShareCard);
if (shareNative) {
  shareNative.addEventListener("click", () => {
    shareNote.textContent = "PREPARING…";
    shareCanvas(shareCanvasEl, cardFilename(), cardShareText())
      .then((result) => {
        if (result === "shared") {
          shareNote.textContent = "SHARED";
          setTimeout(closeShareCard, 900);
        } else if (result === "downloaded") {
          shareNote.textContent = "PNG DOWNLOADED";
        } else if (result === "cancelled") {
          shareNote.textContent = "SHARE CANCELLED";
        } else {
          shareNote.textContent = "NOT AVAILABLE ON THIS DEVICE";
        }
      })
      .catch(() => {
        shareNote.textContent = "SHARE FAILED";
      });
  });
}

function buildLayouts() {
  layoutPicker.innerHTML = "";
  for (const [id, layout] of Object.entries(LAYOUTS)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "layout";
    button.dataset.layout = id;
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", `${layout.label} — ${layout.spec}`);
    button.title = `${layout.label} · ${layout.spec}`;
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

function buildTyrePicker() {
  if (!tyrePicker) return;
  tyrePicker.innerHTML = "";
  for (const id of TYRE_ORDER) {
    const tyre = TYRES[id];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tyre-option";
    button.dataset.tyre = id;
    button.setAttribute("aria-pressed", "false");
    button.title = tyre.detail;
    button.innerHTML =
      '<span class="tyre-badge"></span><span class="tyre-option-copy"><b></b><em></em></span>';
    const badge = button.querySelector(".tyre-badge");
    badge.textContent = tyre.code;
    badge.style.setProperty("--tyre", tyre.color);
    button.querySelector("b").textContent = tyre.name;
    button.querySelector("em").textContent = tyre.blurb;
    tyrePicker.append(button);
  }
}

function buildWeatherPicker() {
  if (!weatherPicker) return;
  weatherPicker.innerHTML = "";
  for (const id of WEATHER_ORDER) {
    const weather = WEATHERS[id];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "weather-option";
    button.dataset.weather = id;
    button.setAttribute("aria-pressed", "false");
    button.title = weather.detail;
    button.innerHTML =
      '<i class="weather-swatch"></i><span class="weather-option-copy"><b></b><em></em></span>';
    button.querySelector("b").textContent = weather.label;
    button.querySelector("em").textContent = weather.blurb;
    weatherPicker.append(button);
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
  const target = controlsUi.phoneQr;
  if (!url) {
    target.innerHTML = "";
    lastQrUrl = "";
    return;
  }
  if (url === lastQrUrl) return;
  lastQrUrl = url;
  try {
    qrModulePromise ??= import("qrcode-generator");
    const module = await qrModulePromise;
    // A room change while the module loads must not paint the old QR.
    if (lastQrUrl !== url) return;
    const qrcode = module.default ?? module;
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    target.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0 });
  } catch {
    if (lastQrUrl !== url) return;
    target.textContent = "QR unavailable — type the link above.";
  }
}

function syncRemoteUi(state = remote.state) {
  const live = ["connecting", "waiting", "connected"].includes(state.status);
  const hasRoom = Boolean(state.room);
  controlsUi.button.classList.toggle("is-live", state.status === "connected");
  // Keep the connect button visible in every state: it doubles as the
  // reconnect button and shows the current link progress as its label.
  controlsUi.phoneConnect.hidden = false;
  controlsUi.phonePairing.hidden = !hasRoom;
  controlsUi.phoneRoom.textContent = state.room || "----";
  controlsUi.phoneUrl.textContent = state.url || "";
  controlsUi.phoneDot.className =
    state.status === "connected" ? "online" : state.status === "error" ? "error" : "";

  const connectLabel =
    state.status === "connecting"
      ? "CONNECTING…"
      : state.status === "waiting"
        ? "WAITING FOR PHONE"
        : state.status === "connected"
          ? "PHONE LINKED"
          : hasRoom
            ? "RECONNECT PHONE"
            : "CONNECT PHONE";
  if (controlsUi.phoneConnectLabel) {
    controlsUi.phoneConnectLabel.textContent = connectLabel;
  } else {
    controlsUi.phoneConnect.textContent = connectLabel;
  }
  controlsUi.phoneConnect.disabled = live;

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
  } else if (hasRoom) {
    controlsUi.phoneStatus.textContent = "DISCONNECTED";
    controlsUi.phoneHint.textContent = `Room ${state.room} is saved. Reconnect to reuse this code on your phone, or generate a new code.`;
  } else {
    controlsUi.phoneStatus.textContent = "IDLE";
    controlsUi.phoneHint.textContent =
      window.location.protocol === "https:"
        ? "Hosted HTTPS pages block the local controller unless the browser allows local network access. Run npm run dev and open http://localhost:5173 to pair a phone."
        : "The local controller server starts with npm run dev, preview or controller.";
  }

  if (hudPhoneDot) {
    hudPhoneDot.className =
      state.status === "connected"
        ? "online"
        : state.status === "error"
          ? "error"
          : state.status === "connecting" || state.status === "waiting"
            ? "connecting"
            : "";
  }
  if (hudPhoneLabel) {
    hudPhoneLabel.textContent =
      state.status === "connected"
        ? "PHONE LINKED"
        : state.status === "waiting"
          ? "PHONE WAITING"
          : state.status === "connecting"
            ? "PHONE LINKING"
            : state.status === "error"
              ? "PHONE OFFLINE"
              : "PHONE";
  }
  if (hudPhone) {
    hudPhone.title = hasRoom ? `Phone room ${state.room}` : "Connect a phone controller";
  }

  if (state.status !== "connected") inputApi.clearRemoteState?.();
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

tyrePicker?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-tyre]");
  if (button && !button.disabled) selectTyre(button.dataset.tyre);
});

weatherPicker?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-weather]");
  if (button && !button.disabled) selectWeather(button.dataset.weather);
});

realismPicker?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-realism]");
  if (button && !button.disabled) setAssistPreset(button.dataset.realism);
});

for (const [key, input] of assistBindings) {
  input?.addEventListener("input", () => {
    setAssist(key, Number(input.value) / 100);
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
controlsUi.phoneNewCode?.addEventListener("click", () => {
  if (typeof remote.regenerate !== "function") return;
  remote.regenerate();
  noteControls("NEW PAIRING CODE");
});
controlsUi.phoneDisconnect.addEventListener("click", () => {
  remote.disconnect();
  noteControls("PHONE LINK CLOSED");
});
hudPhone?.addEventListener("click", () => {
  if (running && !paused && !raceFinished) {
    paused = true;
    showPause();
  }
  openControls();
});
pausePhone?.addEventListener("click", openControls);

// Single app-level Escape router. Registered in the capture phase so it runs
// before the keyboard sink and the pause toggle, and closes the topmost modal
// even when focus is sitting inside an editable field.
function handleEscape(event) {
  if (event.key !== "Escape" && event.code !== "Escape") return;
  const action = resolveEscapeAction({
    controlsOpen: !controlsUi.modal.hidden,
    creditsOpen: !creditsModal.hidden,
    shareOpen: !shareModal.hidden,
    challengeOpen: !challengeModal.hidden,
    careerOpen: !careerModal.hidden,
    replayActive,
    photoActive,
    resultsOpen: !resultsEl.hidden,
    running,
    raceFinished,
  });
  if (action === "none") return;
  event.preventDefault();
  event.stopImmediatePropagation();
  switch (action) {
    case "close-controls":
      closeControls();
      break;
    case "close-credits":
      creditsModal.hidden = true;
      break;
    case "close-share":
      closeShareCard();
      break;
    case "close-challenge":
      closeChallenges();
      break;
    case "close-career":
      closeCareer();
      break;
    case "exit-replay":
      exitReplay();
      break;
    case "exit-photo":
      exitPhoto();
      break;
    case "results-garage":
      handleResultsGarage();
      break;
    case "toggle-pause":
      togglePause();
      break;
    default:
      break;
  }
}

window.addEventListener("keydown", handleEscape, true);

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  applyRendererSize();
});

buildCarRail();
buildLayouts();
buildPresets();
buildTyrePicker();
buildWeatherPicker();
buildHelmetPicker();
buildCredits();
buildControlsForm();
refreshPadSelect();
syncControlsForm();
syncRemoteUi(remote.state);
buildMinimap();
placeMenuCamera();
syncAudioUi();
applyWeatherScene();
updateMenuInfo();
updateMedalHud();
updateModeUi();
carModel.ready.then(() => updateMenuInfo());

// A shared challenge link opens straight into the fixed-setup time attack.
requestedChallenge = challengeFromSearch(window.location.search, garagePools);
if (requestedChallenge) {
  setTimeout(() => startChallenge(requestedChallenge), 0);
}

if (import.meta.env.DEV) {
  // Test hook, stripped from production builds.
  window.__tarmac = {
    carState,
    input: inputApi,
    remote,
    get controls() {
      return inputApi.diagnostics();
    },
    get persistenceHealth() {
      return persistence.getHealth();
    },
    get persistenceFailures() {
      return persistence.getHealth().failures;
    },
    get carCache() {
      return getCarCacheStats();
    },
    get trackCache() {
      return trackCache.stats();
    },
    get trackQueryStats() {
      return {
        player: playerLocator.stats(),
        visual: visualLocator.stats(),
      };
    },
    get nearestStats() {
      return {
        player: playerLocator.stats(),
        visual: visualLocator.stats(),
      };
    },
    get webglState() {
      let contextLost = webglRecovery.lost;
      try {
        contextLost = Boolean(renderer.getContext()?.isContextLost?.());
      } catch {
        contextLost = webglRecovery.lost;
      }
      return {
        lost: webglRecovery.lost,
        awaitingRender: webglRecovery.awaitingRender,
        overlayVisible: Boolean(webglRecoveryEl && !webglRecoveryEl.hidden),
        contextLost,
        shouldAdvance: shouldAdvanceSimulation(webglRecovery),
      };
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
    get damage() {
      return playerDamage;
    },
    get handling() {
      return { ...handling };
    },
    get assists() {
      return { ...assists };
    },
    get assistPreset() {
      return realismId;
    },
    get assistPresets() {
      return REALISM_ORDER.map((id) => realismCopy(REALISM_PRESETS[id]));
    },
    get assistsLocked() {
      return assistsLocked();
    },
    get realism() {
      return realismCopy();
    },
    get carProfile() {
      return { ...profileFor(carModel.id) };
    },
    carProfileFor(id) {
      return { ...profileFor(id) };
    },
    setAssist,
    setAssistPreset,
    get weather() {
      return weatherId;
    },
    get tyre() {
      return tyreId;
    },
    get tyreWear() {
      return tyreWear;
    },
    get weatherInfo() {
      const weather = weatherFor(weatherId);
      const tyre = tyreFor(tyreId);
      const factors = conditionFactors(
        weatherId,
        tyreId,
        quantizedWear(),
        currentPreset().weatherSeverity
      );
      const p = weather.palette;
      return {
        weather: weatherId,
        weatherLabel: weather.label,
        tyre: tyreId,
        tyreName: tyre.name,
        tyreCode: tyre.code,
        wear: tyreWear,
        wearPerLap,
        realism: realismCopy(),
        grip: handling.grip ?? null,
        baseGrip: baseStats.grip ?? null,
        gripFactor: factors.grip,
        gripRatio: factors.gripRatio,
        wetness: weather.wetness,
        rain: weather.rain,
        sunStrength: p.sunStrength,
        skyTop: sky.material.uniforms.topColor.value.getHex(),
        sunIntensity: sun.intensity,
        fogColor: scene.fog.color.getHex(),
        fogNear: scene.fog.near,
        fogFar: scene.fog.far,
        exposure: renderer.toneMappingExposure,
        rainVisible: weatherFx.visible,
        rainCount: weatherFx.count,
        appliedWetness: track.wetness,
      };
    },
    setWeather: selectWeather,
    setTyre: selectTyre,
    setTyreWear(value) {
      const next = Number(value);
      if (!Number.isFinite(next)) return tyreWear;
      tyreWear = Math.max(0, Math.min(1, next));
      applyHandling();
      syncConditionControls();
      return tyreWear;
    },
    get weathers() {
      return [...WEATHER_ORDER];
    },
    get tyres() {
      return [...TYRE_ORDER];
    },
    get fx() {
      return {
        sparks: impactFx.activeSparks,
        smoke: impactFx.activeSmoke,
      };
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
      resetAssistTelemetry(carState);
      carY = p.y;
      carPitch = 0;
      carModel.group.position.set(p.x, p.y, p.z);
      carModel.group.rotation.set(0, heading, 0);
      playerLocator.reset();
      visualLocator.reset();
      lastHit = playerLocator.nearest(p.x, p.z);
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
      resetAssistTelemetry(carState);
      carY = p.y;
      carPitch = 0;
      carModel.group.position.set(p.x, p.y, p.z);
      carModel.group.rotation.set(0, heading, 0);
      carModel.setSteer(0);
      carModel.spin(0);
      playerLocator.reset();
      visualLocator.reset();
      lastHit = playerLocator.nearest(p.x, p.z);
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
    armRivalClash() {
      if (gameMode !== "race") return null;
      if (!running || raceFinished) startEngine();
      const field = ensureRivals();
      field.reset();
      playerDamage = 0;
      playerRetired = false;
      retireClock = 0;
      smokeClock = 0;
      impactFx.reset();
      applyHandling();
      impactShake = 0;

      const baseS = track.length * 0.25;
      const point = pointAt(track, baseS);
      carState.x = point.x;
      carState.z = point.z;
      carState.heading = point.heading;
      const playerSpeed = 30;
      carState.vx = point.tangentX * playerSpeed;
      carState.vz = point.tangentZ * playerSpeed;
      carState.speed = playerSpeed;
      carState.vF = playerSpeed;
      carState.vR = 0;
      carState.steer = 0;
      carState.wheelSpin = 0;
      resetAssistTelemetry(carState);
      carY = point.y;
      carPitch = 0;
      carModel.group.position.set(point.x, point.y, point.z);
      carModel.group.rotation.set(0, point.heading, 0);
      carModel.setSteer(0);

      const rival = field.rivals[0];
      rival.lane = 0;
      rival.laneOffset = 0.7;
      rival.laneVel = 0;
      rival.yawKick = 0;
      rival.yawVel = 0;
      rival.hitFlash = 0;
      rival.hitCooldown = 0;
      rival.damage = 0;
      rival.speed = 12;
      rival.delay = 0;
      rival.finished = false;
      rival.finishTime = null;
      rival.s = wrapDistance(baseS + 4.78, track.length);
      rival.distance = baseS + 4.78;
      rival.totalDistance = Math.max(
        rival.totalDistance,
        rival.distance + track.length * raceTotalLaps
      );
      field.place(rival);

      const playerBox = { x: carState.x, z: carState.z, heading: carState.heading };
      const rivalBox = { x: rival.x, z: rival.z, heading: rival.heading };
      let gap = 4.78;
      let contact = obbContact(
        playerBox,
        rivalBox,
        CAR_COLLIDER.halfWidth,
        CAR_COLLIDER.halfLength
      );
      for (let i = 0; i < 8 && (!contact || contact.depth < 0.03); i += 1) {
        gap -= 0.04;
        rival.s = wrapDistance(baseS + gap, track.length);
        rival.distance -= 0.04;
        field.place(rival);
        rivalBox.x = rival.x;
        rivalBox.z = rival.z;
        rivalBox.heading = rival.heading;
        contact = obbContact(
          playerBox,
          rivalBox,
          CAR_COLLIDER.halfWidth,
          CAR_COLLIDER.halfLength
        );
      }

      playerLocator.reset();
      visualLocator.reset();
      lastHit = playerLocator.nearest(carState.x, carState.z);
      lastIndex = indexAtDistance(track, baseS);
      progress = baseS;
      lap = 1;
      lapStart = raceClock;
      lastPosition = field.positionOf(playerRaceDistance());
      running = true;
      paused = false;
      countdown = 0;
      goTimer = 0;
      raceFinished = false;
      startLightsEl.classList.remove("active", "go");
      for (const dot of startLightDots) dot.classList.remove("on", "go");
      track.setStartLights(0);
      hideResults();
      pauseView.hidden = true;
      menuView.hidden = true;
      hideOverlay();
      placeCamera();
      const pre = {
        gap,
        playerSpeed: carState.speed,
        rivalSpeed: rival.speed,
        speeds: { player: carState.speed, rival: rival.speed },
        damage: playerDamage,
        rivalDamage: rival.damage,
        damages: { player: playerDamage, rival: rival.damage },
        positions: {
          player: { x: carState.x, z: carState.z, heading: carState.heading },
          rival: { x: rival.x, z: rival.z, heading: rival.heading },
        },
      };
      pre.player = pre.positions.player;
      pre.rival = pre.positions.rival;
      return pre;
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
        mode: gameMode,
        raceFinished,
        retired: playerRetired,
        difficulty: activeDifficulty().id,
        position: lastPosition,
        damage: playerDamage,
        weather: weatherId,
        tyre: tyreId,
        tyreWear,
        assists: { ...assists },
        realism: realismCopy(),
        handling: { ...handling },
        driver: { name: playerDriver.name, number: playerDriver.number },
        helmet: { ...playerDriver.helmet },
        career: career
          ? {
              season: career.season,
              round: career.round,
              points: career.points,
              teamId: career.teamId,
              seasonComplete: career.seasonComplete,
            }
          : null,
      };
    },
    get difficulty() {
      return activeDifficulty().id;
    },
    setDifficulty,
    get difficulties() {
      return Object.keys(DIFFICULTIES);
    },
    get retired() {
      return playerRetired;
    },
    setDamage(value) {
      const next = Number(value);
      if (!Number.isFinite(next)) return playerDamage;
      playerDamage = Math.max(0, Math.min(100, next));
      if (playerDamage >= 100 && isRaceLike() && running && !raceFinished) {
        markPlayerRetired();
      } else {
        applyHandling();
      }
      return playerDamage;
    },
    get mode() {
      return gameMode;
    },
    get garageMode() {
      return garageMode;
    },
    setMode(mode) {
      if (!["hotlap", "race"].includes(mode) || gameMode === "challenge" || gameMode === "career") {
        return;
      }
      garageMode = mode;
      gameMode = mode;
      store("tarmac.mode", mode);
      updateModeUi();
    },
    get driver() {
      return {
        name: playerDriver.name,
        number: playerDriver.number,
        helmet: { ...playerDriver.helmet },
      };
    },
    get helmet() {
      return { ...playerDriver.helmet };
    },
    get career() {
      return career ? JSON.parse(JSON.stringify(career)) : null;
    },
    get careerRound() {
      if (!career) return null;
      const rounds = careerRounds(career.season);
      return rounds[Math.min(career.round, CAREER_ROUND_COUNT - 1)] ?? null;
    },
    get radio() {
      return radioMessages.map((msg) => ({
        id: msg.id,
        kind: msg.kind,
        speaker: msg.speaker,
        role: msg.role,
        text: msg.text,
      }));
    },
    setHelmet(helmet) {
      applyHelmetChange(helmet && typeof helmet === "object" ? helmet : {});
      return { ...playerDriver.helmet };
    },
    setDriver(next = {}) {
      const source = next && typeof next === "object" ? next : {};
      playerDriver = normaliseDriver({
        ...playerDriver,
        ...(source.name !== undefined ? { name: source.name } : {}),
        ...(source.number !== undefined ? { number: source.number } : {}),
      });
      saveDriverState();
      syncDriverUi();
      return { name: playerDriver.name, number: playerDriver.number };
    },
    startCareerRound,
    openCareer,
    closeCareer,
    acceptContract: acceptCareerContract,
    finishCareer,
    finishSession,
    get medals() {
      return { earned: readMedal(track.id), targets: currentTargets() };
    },
    get ghostInfo() {
      return ghostData
        ? {
            time: ghostData.time,
            samples: ghostData.samples.length,
            carId: ghostData.carId,
          }
        : null;
    },
    get rivalEntries() {
      return rivalField ? rivalField.entries() : [];
    },
    get rivalWeather() {
      return rivalField?.weather ?? null;
    },
    get replayInfo() {
      return {
        active: replayActive,
        playing: replayPlaying,
        clock: replayClock,
        duration: replay.duration,
        frames: replay.frames.length,
      };
    },
    get photoActive() {
      return photoActive;
    },
    get replayActive() {
      return replayActive;
    },
    get ghostVisible() {
      return ghostCar.group.visible;
    },
    get resultsVisible() {
      return !resultsEl.hidden;
    },
    get challenge() {
      return activeChallenge ? { ...activeChallenge } : null;
    },
    daily() {
      return dailyChallenge(garagePools);
    },
    weekly() {
      return weeklyChallenge(garagePools);
    },
    openChallenges,
    closeChallenges,
    startChallenge,
    startEngine,
    quitToMenu,
    finishRace,
    openReplay,
    closeReplay,
    openPhoto,
    closePhoto,
    seekReplay,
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
let audioClock = 0;
let frameAvg = 16.7;
let qualityClock = 0;
let renderDt = 0;

// ------------------------------------------------------------ render pacing
// requestAnimationFrame fires at the display refresh rate, which is 120-240 Hz
// on many laptops and phones. The simulation still steps on every tick, but the
// WebGL scene only needs redrawing at the pace the current state can show:
// 60 fps while driving, replaying or framing a photo, 30 fps for the garage
// turntable, and 15 fps for paused/results backdrops while the DOM menus above
// them stay at native refresh. Locking to an integer number of display ticks
// avoids the uneven cadence a plain time-based cap produces.
const rafSamples = [];
let lastRafMs = performance.now();
let renderDivider = 1;
let renderPhase = 0;
// What the last drawn frame showed. A steering/pedal change forces an early
// redraw instead of waiting for the render divider, so input never sits out a
// skipped tick on a high-refresh display.
const lastRenderedInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };

function inputNeedsFrame(input) {
  return (
    input.steer !== lastRenderedInput.steer ||
    input.throttle !== lastRenderedInput.throttle ||
    input.brake !== lastRenderedInput.brake ||
    input.handbrake !== lastRenderedInput.handbrake
  );
}

function targetRenderFps() {
  if (photoActive || (replayActive && replayPlaying)) return 60;
  if (running && !paused) return 60;
  if (!running) return 30;
  return 15;
}

function sampleRafCadence(nowMs) {
  const gap = nowMs - lastRafMs;
  lastRafMs = nowMs;
  // Ignore hidden-tab gaps and sub-frame timer noise.
  if (!(gap > 2 && gap < 50)) return;
  rafSamples.push(gap);
  if (rafSamples.length > 40) rafSamples.shift();
}

function nextRenderDivider(targetFps) {
  if (rafSamples.length < 6) return 1;
  // The 20th percentile ignores occasional slow frames but tracks the display
  // cadence. On software-rendered/test ticks that are already slow it yields 1,
  // so nothing is ever skipped when the page is barely keeping up.
  const sorted = rafSamples.slice().sort((a, b) => a - b);
  const tickMs = sorted[Math.floor(sorted.length * 0.2)];
  if (tickMs * targetFps >= 750) return 1;
  const nativeFps = 1000 / tickMs;
  let divider = Math.max(1, Math.round(nativeFps / targetFps));
  if (nativeFps / divider < targetFps * 0.9) divider = Math.max(1, divider - 1);
  return divider;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  // Returning to the tab: drop the stale gap and restart the frame clock.
  last = performance.now() / 1000;
  lastRafMs = performance.now();
  rafSamples.length = 0;
});

function frame(nowMs) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;

  // Context lost: hold simulation, clocks and rendering entirely. Keep the
  // frame timestamp pinned so restoration cannot replay the lost interval.
  if (webglRecovery.lost) {
    last = now;
    lastRafMs = nowMs;
    renderDt = 0;
    return;
  }

  // Context restored but not yet proven to draw: attempt one render and keep
  // the recovery overlay up until it succeeds. Simulation stays frozen.
  if (!shouldAdvanceSimulation(webglRecovery)) {
    last = now;
    lastRafMs = nowMs;
    renderDt = 0;
    try {
      renderer.render(scene, camera);
      markRenderedOk(webglRecovery);
    } catch {
      markRenderFailed(webglRecovery);
    }
    syncWebglRecoveryOverlay();
    return;
  }

  const dt = Math.min(Math.max(0, now - last), 0.1);
  last = now;
  renderDt += dt;
  sampleRafCadence(nowMs);

  const divider = nextRenderDivider(targetRenderFps());
  if (divider !== renderDivider) {
    renderDivider = divider;
    renderPhase = 0;
  }
  let shouldRender = renderPhase === 0;
  renderPhase = renderPhase + 1 >= renderDivider ? 0 : renderPhase + 1;

  const input = inputApi.poll();
  const liveInput = running && !paused && countdown <= 0;
  const activeInput = liveInput
    ? input
    : { throttle: 0, brake: 0, steer: 0, handbrake: false };
  let stepped = false;

  if (running && !paused) {
    updateRadio(dt);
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
        stepped = true;
      }
      if (steps === 10) accumulator = 0;

      if (!raceFinished) {
        recordGhostSample(dt);
        replay.record(dt, {
          x: carState.x,
          y: carY,
          z: carState.z,
          heading: carState.heading,
          pitch: carPitch,
          steer: carState.steer,
          speed: carState.speed,
        });
      }
    }
  } else {
    accumulator = 0;
  }

  const smoking =
    running &&
    !paused &&
    countdown <= 0 &&
    !replayActive &&
    !photoActive &&
    !raceFinished;
  if (smoking) {
    smokeClock += dt;
    if (smokeClock >= 0.07) {
      smokeClock -= 0.07;
      if (playerDamage > 32) {
        const sin = Math.sin(carState.heading);
        const cos = Math.cos(carState.heading);
        impactFx.damageSmoke(
          carState.x + sin * 2.1,
          carY + 0.65,
          carState.z + cos * 2.1,
          Math.min(1, 0.25 + (playerDamage - 32) / 80)
        );
      }
      if (isRaceLike() && rivalField && rivalField.visible) {
        for (const rival of rivalField.rivals) {
          if (rival.damage <= 0.32) continue;
          const sin = Math.sin(rival.heading);
          const cos = Math.cos(rival.heading);
          impactFx.damageSmoke(
            rival.x + sin * 2.0,
            rival.y + 0.62,
            rival.z + cos * 2.0,
            Math.min(1, 0.25 + (rival.damage - 0.32) / 0.7)
          );
        }
      }
    }
  } else {
    smokeClock = 0;
  }
  impactFx.update(dt);
  updateGoFlash(dt);
  sceneryClock += dt;

  if (replayActive) {
    updateReplay(dt);
  } else {
    updateCarVisual(dt);
    if (photoActive) {
      updatePhotoCamera(dt);
      if (photoNoteTimer > 0) {
        photoNoteTimer -= dt;
        if (photoNoteTimer <= 0 && photoNote) {
          photoNote.textContent = "DRAG TO ORBIT · SCROLL TO ZOOM";
        }
      }
    } else if (running) {
      updateCamera(dt, now);
    } else {
      camera.lookAt(lookTarget);
    }
  }
  updateGhostVisual(now);

  // Only count a frame as showing the new input once a physics step has
  // actually applied it; on a high-refresh display some animation frames fall
  // between two 120 Hz steps and must leave the redraw pending for the next.
  if (liveInput && stepped) {
    if (inputNeedsFrame(activeInput)) shouldRender = true;
    if (shouldRender) {
      lastRenderedInput.steer = activeInput.steer;
      lastRenderedInput.throttle = activeInput.throttle;
      lastRenderedInput.brake = activeInput.brake;
      lastRenderedInput.handbrake = activeInput.handbrake;
    }
  }

  // HUD text and the minimap are DOM/canvas work that does not need to run at
  // the full render rate. Capping them leaves the main thread free for physics,
  // and they only exist during a live, unpaused track session anyway.
  const hudLive = running && !paused;
  hudClock += dt;
  if (hudClock >= 1 / 30) {
    if (hudLive) updateHud(input);
    hudClock = 0;
  }
  mapClock += dt;
  if (mapClock >= 1 / 20) {
    if (hudLive) drawMinimap();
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
    // Only build and send telemetry when a phone is actually linked.
    if (remote.connected) {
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

  // The Web Audio graph smooths parameters with its own time constants, so a
  // 30 Hz control rate is indistinguishable from per-refresh updates here.
  audioClock += dt;
  if (audioClock >= 1 / 30) {
    audioClock = 0;
    if (replayActive || photoActive) {
      audio.update({ rpm: 0, throttle: 0, speed: 0, slip: 0, corner: 0 });
    } else {
      audio.update({
        rpm: engineRpm,
        throttle: activeInput.throttle,
        speed: Math.min(carState.speed / MAX_SPEED, 1),
        slip: Math.min(Math.abs(carState.vR) / 11, 1),
        corner: cornerLoad,
      });
    }
  }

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

  if (shouldRender) {
    sky.position.copy(camera.position);
    // Follow the rendered car, not the physics state: replay and photo mode can
    // pose the model away from the live simulation.
    const focus = carModel.group.position;
    sun.position.set(focus.x + 115, focus.y + 165, focus.z + 62);
    sun.target.position.copy(focus);
    fill.position.set(focus.x - 90, focus.y + 70, focus.z - 110);
    fill.target.position.copy(focus);
    // Scenery and weather only need stepping at the rendered cadence.
    track.animate(renderDt, sceneryClock);
    weatherFx.update(renderDt, focus);

    renderer.render(scene, camera);
    renderDt = 0;
  }
}

function onWebglContextLost(event) {
  // preventDefault tells the browser we intend to restore the same context
  // instead of losing it permanently.
  event.preventDefault();
  markContextLost(webglRecovery);
  accumulator = 0;
  renderDt = 0;
  last = performance.now() / 1000;
  lastRafMs = performance.now();
  syncWebglRecoveryOverlay();
}

function onWebglContextRestored() {
  markContextRestored(webglRecovery);
  accumulator = 0;
  renderDt = 0;
  last = performance.now() / 1000;
  lastRafMs = performance.now();
  syncWebglRecoveryOverlay();
}

renderer.domElement.addEventListener("webglcontextlost", onWebglContextLost);
renderer.domElement.addEventListener("webglcontextrestored", onWebglContextRestored);
syncWebglRecoveryOverlay();
requestAnimationFrame(frame);
