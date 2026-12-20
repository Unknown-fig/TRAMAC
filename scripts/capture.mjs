import { chromium } from "playwright-core";
import { existsSync } from "node:fs";

const candidates = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error("edge not found");
  process.exit(1);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
});
page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));

await page.goto("http://localhost:5173/", { waitUntil: "load" });
// Give the meshopt-compressed GLB time to decode so the menu screenshot shows
// the real car rather than the procedural placeholder.
await page
  .waitForFunction(
    () => {
      const status = window.__tarmac?.modelStatus;
      return status && status !== "loading";
    },
    null,
    { timeout: 60000 }
  )
  .catch(() => {});
await page.waitForTimeout(1400);

// A fresh profile must open the garage at an audible volume. `Number(null)` is
// 0, so this guards the persisted-volume fallback.
const initialAudio = await page.evaluate(() => ({
  volume: window.__tarmac.volume,
  input: document.getElementById("volume").value,
  label: document.getElementById("volume-value").textContent,
}));
const audioDefaultOk =
  Math.abs(initialAudio.volume - 0.8) < 0.001 &&
  initialAudio.input === "80" &&
  initialAudio.label === "80";

// Circuit picker: every one of the 24 Grand Prix layouts is built from
// LAYOUTS. Each venue is a hand-authored closed loop with its own official
// length, surface, pit side and elevation, and switching circuits round-trips
// without reloading.
const layoutButtons = await page.evaluate(() =>
  Array.from(document.querySelectorAll("#layout-picker [data-layout]")).map(
    (button) => button.dataset.layout
  )
);
const CIRCUIT_EXPECTED = {
  monza: { length: 5793, surface: "ROAD", abbr: "MONZA", pitSide: 1, spec: "5.793 km · 11 turns · Road" },
  monaco: { length: 3337, surface: "STREET", abbr: "MONACO", pitSide: 1, spec: "3.337 km · 19 turns · Street" },
  silverstone: { length: 5891, surface: "ROAD", abbr: "SILVER", pitSide: 1, spec: "5.891 km · 18 turns · Road" },
  spa: { length: 7004, surface: "ROAD", abbr: "SPA", pitSide: -1, spec: "7.004 km · 19 turns · Road" },
  interlagos: { length: 4309, surface: "ROAD", abbr: "INTER", pitSide: 1, spec: "4.309 km · 15 turns · Road" },
  melbourne: { length: 5278, surface: "PARK", abbr: "AUS", pitSide: 1, spec: "5.278 km · 14 turns · Park" },
  shanghai: { length: 5451, surface: "ROAD", abbr: "CHN", pitSide: -1, spec: "5.451 km · 16 turns · Road" },
  suzuka: { length: 5807, surface: "ROAD", abbr: "JPN", pitSide: -1, spec: "5.807 km · 18 turns · Road" },
  bahrain: { length: 5412, surface: "ROAD", abbr: "BHR", pitSide: 1, spec: "5.412 km · 15 turns · Road" },
  jeddah: { length: 6174, surface: "STREET", abbr: "JED", pitSide: 1, spec: "6.174 km · 27 turns · Street" },
  miami: { length: 5412, surface: "ROAD", abbr: "MIA", pitSide: 1, spec: "5.412 km · 19 turns · Road" },
  montreal: { length: 4361, surface: "PARK", abbr: "CAN", pitSide: 1, spec: "4.361 km · 14 turns · Park" },
  barcelona: { length: 4657, surface: "ROAD", abbr: "BCN", pitSide: 1, spec: "4.657 km · 14 turns · Road" },
  austria: { length: 4318, surface: "ROAD", abbr: "AUT", pitSide: 1, spec: "4.318 km · 10 turns · Road" },
  hungaroring: { length: 4381, surface: "ROAD", abbr: "HUN", pitSide: 1, spec: "4.381 km · 14 turns · Road" },
  zandvoort: { length: 4259, surface: "ROAD", abbr: "NED", pitSide: 1, spec: "4.259 km · 14 turns · Road" },
  madrid: { length: 5474, surface: "ROAD", abbr: "MAD", pitSide: 1, spec: "5.474 km · 22 turns · Road" },
  baku: { length: 6003, surface: "STREET", abbr: "AZE", pitSide: 1, spec: "6.003 km · 20 turns · Street" },
  singapore: { length: 4940, surface: "STREET", abbr: "SGP", pitSide: 1, spec: "4.940 km · 19 turns · Street" },
  austin: { length: 5513, surface: "ROAD", abbr: "USA", pitSide: -1, spec: "5.513 km · 20 turns · Road" },
  mexico: { length: 4304, surface: "ROAD", abbr: "MEX", pitSide: 1, spec: "4.304 km · 17 turns · Road" },
  vegas: { length: 6201, surface: "STREET", abbr: "LAS", pitSide: 1, spec: "6.201 km · 17 turns · Street" },
  qatar: { length: 5419, surface: "ROAD", abbr: "QAT", pitSide: 1, spec: "5.419 km · 16 turns · Road" },
  abudhabi: { length: 5281, surface: "ROAD", abbr: "UAE", pitSide: 1, spec: "5.281 km · 16 turns · Road" },
};
const circuitStates = {};
const circuitOrder = [
  ...Object.keys(CIRCUIT_EXPECTED).filter((id) => id !== "monza"),
  "monza",
];
const layoutShots = new Set(["monaco", "spa", "shanghai", "suzuka", "melbourne", "vegas", "mexico", "monza"]);
for (const id of circuitOrder) {
  await page.click(`[data-layout="${id}"]`);
  await page.waitForFunction(
    (layoutId) => window.__tarmac.track.id === layoutId,
    id,
    { timeout: 30000 }
  );
  await page.waitForTimeout(250);
  circuitStates[id] = await page.evaluate(() => {
    const t = window.__tarmac.track;
    const xs = t.points.map((p) => p.x);
    const ys = t.points.map((p) => p.y);
    const zs = t.points.map((p) => p.z);
    const p0 = t.layout.pathAt(0);
    const p1 = t.layout.pathAt(1);
    return {
      id: t.id,
      length: t.length,
      surface: t.surface,
      abbr: t.abbr,
      pitSide: t.pitSide,
      spec: t.spec,
      segments: t.segments,
      xSpan: Math.max(...xs) - Math.min(...xs),
      zSpan: Math.max(...zs) - Math.min(...zs),
      yRange: Math.max(...ys) - Math.min(...ys),
      closed: Math.hypot(p1.x - p0.x, p1.z - p0.z),
      animate: typeof t.animate,
      label: document.getElementById("circuit-name").textContent,
      specText: document.getElementById("circuit-spec").textContent,
      trackLabel: document.getElementById("track-label").textContent,
      buttonLabel: document.querySelector(`[data-layout="${t.id}"]`)?.textContent,
    };
  });
  if (layoutShots.has(id)) {
    await page.screenshot({
      path: `C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-circuit-${id}.png`,
    });
  }
}
const layoutsOk =
  layoutButtons.length === 24 &&
  layoutButtons.join(",") === Object.keys(CIRCUIT_EXPECTED).join(",") &&
  Object.entries(CIRCUIT_EXPECTED).every(([id, expected]) => {
    const state = circuitStates[id];
    return (
      state?.id === id &&
      // Driven lap equals the official circuit length to the metre.
      state.length === expected.length &&
      state.surface === expected.surface &&
      state.abbr === expected.abbr &&
      state.pitSide === expected.pitSide &&
      state.spec === expected.spec &&
      state.specText === expected.spec &&
      state.buttonLabel === expected.abbr &&
      state.label.length >= 6 &&
      state.trackLabel.endsWith(` · ${expected.surface}`) &&
      state.segments >= 600 &&
      state.closed < 0.01 &&
      state.xSpan > 300 &&
      state.zSpan > 200 &&
      state.animate === "function"
    );
  }) &&
  circuitStates.spa.yRange > 25 &&
  circuitStates.monza.yRange < 10 &&
  circuitStates.austria.yRange > 25;

// Livery picker: every swatch selects, updates the active state and persists.
await page.click('[data-livery="verde"]');
await page.waitForTimeout(300);
const livery = await page.evaluate(() => ({
  id: window.__tarmac.liveryId,
  preset: window.__tarmac.custom.preset,
  active: document.querySelector("#livery-picker .active")?.dataset.livery,
  stored: window.localStorage.getItem("tarmac.custom.f26"),
}));
await page.click('[data-livery="works"]');
await page.waitForTimeout(300);
const liveryOk =
  livery.id === "verde" &&
  livery.preset === "verde" &&
  livery.active === "verde" &&
  livery.stored.includes('"preset":"verde"');
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-menu.png" });

// All twelve bodies load, every body reports a four-wheel rig, and the cars with
// baked paint disable the swatches.
const carChips = await page.evaluate(
  () => document.querySelectorAll("#car-picker [data-car]").length
);
const carIds = ["f26", "f25", "lmdh", "bmw", "amg", "porsche", "ferrari", "supercar", "electricgt", "muscle", "omni", "coupe"];
const loadedCars = [];
for (const id of carIds) {
  await page.click(`[data-car="${id}"]`);
  await page.waitForFunction(
    (carId) =>
      window.__tarmac.snapshot().car === carId &&
      window.__tarmac.modelStatus !== "loading",
    id,
    { timeout: 120000 }
  );
  loadedCars.push(
    await page.evaluate(() => ({
      car: window.__tarmac.snapshot().car,
      status: window.__tarmac.modelStatus,
      info: window.__tarmac.modelInfo,
      activeRows: [...document.querySelectorAll(".car-item.active")].map(
        (button) => button.dataset.car
      ),
      liveryDisabled: document
        .getElementById("livery-picker")
        .classList.contains("is-disabled"),
      noteText: document.getElementById("livery-note").textContent,
    }))
  );
}
const bmw = loadedCars.find((entry) => entry.car === "bmw");
const amg = loadedCars.find((entry) => entry.car === "amg");
const omni = loadedCars.find((entry) => entry.car === "omni");
await page.click('[data-car="f26"]');
await page.waitForFunction(
  () => window.__tarmac.snapshot().car === "f26" && window.__tarmac.modelStatus !== "loading",
  null,
  { timeout: 60000 }
);
const carsOk =
  carChips === 12 &&
  loadedCars.length === 12 &&
  loadedCars.every(
    (entry) =>
      entry.status === "ready" &&
      entry.info?.wheels === 4 &&
      entry.activeRows.length === 1 &&
      entry.activeRows[0] === entry.car &&
      entry.info.length > 2.8 &&
      entry.info.length < 6 &&
      entry.info.width > 1.2 &&
      entry.info.width < 2.6 &&
      entry.info.height > 0.9 &&
      entry.info.height < 2.2
  ) &&
  loadedCars
    .filter((entry) => entry.car !== "omni")
    .every((entry) => entry.info.roles.rim > 0) &&
  !bmw.liveryDisabled &&
  bmw.info.roles.glass > 0 &&
  amg.liveryDisabled &&
  amg.noteText === "FACTORY LIVERY" &&
  omni.liveryDisabled &&
  omni.noteText === "MODEL PAINT";

// Studio: paint, finish, glass, wheels and tune all write to the saved setup.
await page.evaluate(() => {
  const setRange = (id, value) => {
    const input = document.getElementById(id);
    input.value = String(value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const setColor = (id, value) => {
    const input = document.getElementById(id);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  document.querySelector('[data-tab="wheels"]').click();
  setColor("rim-color", "#ff00aa");
  setColor("caliper-color", "#00ff00");
  setRange("wheel-size", 108);
  setRange("ride-height", -40);
  document.querySelector('[data-tab="paint"]').click();
  setColor("paint-primary", "#00bcd4");
  setRange("tint-range", 60);
  document.querySelector('[data-finish="matte"]').click();
  document.querySelector('[data-tab="tune"]').click();
  setRange("tune-power", 120);
  setRange("tune-grip", 115);
  setRange("volume", 55);
});
await page.waitForTimeout(250);
const customized = await page.evaluate(() => ({
  custom: window.__tarmac.custom,
  stats: window.__tarmac.stats,
  volume: window.__tarmac.volume,
  storedVolume: window.localStorage.getItem("tarmac.volume"),
  activeRows: [...document.querySelectorAll(".car-item.active")].map((b) => b.dataset.car),
}));
const customizeOk =
  customized.custom.colors.primary === 0x00bcd4 &&
  customized.custom.rims === 0xff00aa &&
  customized.custom.calipers === 0x00ff00 &&
  customized.custom.finish === "matte" &&
  Math.abs(customized.custom.tint - 0.6) < 0.001 &&
  Math.abs(customized.custom.wheelScale - 1.08) < 0.001 &&
  Math.abs(customized.custom.stance + 0.04) < 0.001 &&
  Math.abs(customized.custom.tune.power - 1.2) < 0.001 &&
  Math.abs(customized.stats.power - 1.12 * 1.2) < 0.01 &&
  Math.abs(customized.volume - 0.55) < 0.001 &&
  customized.storedVolume === "55" &&
  customized.activeRows.length === 1 &&
  customized.activeRows[0] === "f26";

// Reload must restore the saved setup and the chosen volume.
await page.reload({ waitUntil: "load" });
await page
  .waitForFunction(
    () => window.__tarmac?.modelStatus && window.__tarmac.modelStatus !== "loading",
    null,
    { timeout: 60000 }
  )
  .catch(() => {});
await page.waitForTimeout(500);
const restored = await page.evaluate(() => ({
  custom: window.__tarmac.custom,
  volume: window.__tarmac.volume,
}));
const persistOk =
  restored.custom.colors.primary === 0x00bcd4 &&
  restored.custom.rims === 0xff00aa &&
  restored.custom.finish === "matte" &&
  Math.abs(restored.custom.stance + 0.04) < 0.001 &&
  Math.abs(restored.volume - 0.55) < 0.001;

// Full reset returns the body to its default setup, then the run starts clean.
await page.click("#reset-custom-button");
await page.waitForTimeout(200);
const resetCustom = await page.evaluate(() => window.__tarmac.custom);
const resetCustomOk =
  resetCustom.colors.primary === 0xd0122b &&
  resetCustom.finish === "gloss" &&
  resetCustom.wheelScale === 1 &&
  resetCustom.stance === 0;
await page.evaluate(() => {
  const volume = document.getElementById("volume");
  volume.value = "80";
  volume.dispatchEvent(new Event("input", { bubbles: true }));
});

// Start the session and confirm the countdown / start lights engage.
await page.keyboard.press("Enter");
await page.waitForTimeout(900);
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-start.png" });
const startState = await page.evaluate(() => ({
  snapshot: window.__tarmac.snapshot(),
  lightsActive: document.getElementById("start-lights")?.classList.contains("active"),
  overlayHidden: document.getElementById("overlay")?.classList.contains("hidden"),
}));

// Headless rendering is slow; skip the light sequence for the lap test.
await page.evaluate(() => window.__tarmac.skipCountdown());
await page.waitForTimeout(300);

// Exercise the synthesized crowd layer. The page-error collector makes this a
// smoke test for the new audio nodes even though sound output is not captured.
const audioFxOk = await page.evaluate(() => {
  try {
    window.__tarmac.cheer(1);
    window.__tarmac.clap(0.7);
    return true;
  } catch {
    return false;
  }
});

// Teleport just before the line, cross it under power. Wait on the game state
// rather than wall-clock time: headless software rendering runs the loop far
// slower than real time.
await page.evaluate(() => window.__tarmac.armLap());
await page.keyboard.down("w");
await page
  .waitForFunction(() => window.__tarmac.snapshot().lap === 2, null, { timeout: 60000 })
  .catch(() => {});
await page.keyboard.up("w");

const lapShot = await page.evaluate(() => ({
  trackLength: window.__tarmac.track.length,
  snapshot: window.__tarmac.snapshot(),
  hud: {
    speed: document.getElementById("speed")?.textContent,
    lap: document.getElementById("lap")?.textContent,
    lapTime: document.getElementById("lap-time")?.textContent,
    best: document.getElementById("best")?.textContent,
    last: document.getElementById("last")?.textContent,
    delta: document.getElementById("delta")?.textContent,
    surface: document.getElementById("surface")?.textContent,
  },
}));
const lapOk = lapShot.snapshot.lap === 2 && lapShot.snapshot.bestLap !== null;

// Park on a clean piece of track for representative camera screenshots.
await page.evaluate(() => window.__tarmac.parkAt(188));
await page.waitForTimeout(700);
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-drive.png" });

// Cockpit camera.
await page.keyboard.press("c");
await page.waitForTimeout(700);
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-cockpit.png" });
const cockpitMode = await page.evaluate(() => window.__tarmac.snapshot().cameraMode);

// Bumper camera.
await page.keyboard.press("c");
await page.waitForTimeout(500);
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-bumper.png" });
const bumperMode = await page.evaluate(() => window.__tarmac.snapshot().cameraMode);

// Pause must freeze the race clock.
await page.keyboard.press("Escape");
const pausedA = await page.evaluate(() => window.__tarmac.snapshot());
await page.waitForTimeout(900);
const pausedB = await page.evaluate(() => window.__tarmac.snapshot());
const pauseVisible = await page.evaluate(
  () => !document.getElementById("pause-view").hidden
);
const pauseOk =
  pausedA.paused &&
  pausedB.paused &&
  Math.abs(pausedB.raceClock - pausedA.raceClock) < 0.001 &&
  pauseVisible;

await page.keyboard.press("Enter");
await page.waitForTimeout(300);

// Restart returns the car to the line.
await page.keyboard.press("r");
await page.waitForTimeout(400);
const reset = await page.evaluate(() => window.__tarmac.snapshot());
const resetOk =
  reset.lap === 1 && reset.progress === 0 && reset.speed < 0.5 && reset.countdown > 0;

// Barrier collision: aim at the outer wall at speed and verify the car is
// pushed back inside the barrier instead of escaping into the scenery.
await page.evaluate(() => {
  const t = window.__tarmac;
  t.parkAt(188);
  const tan = t.track.tangents[188];
  const heading = Math.atan2(tan.x, tan.z) + Math.PI / 2;
  t.carState.heading = heading;
  t.carState.vx = Math.sin(heading) * 60;
  t.carState.vz = Math.cos(heading) * 60;
  t.carState.speed = 60;
  t.carState.vF = 60;
  window.__wallMax = 0;
  window.__wallTimer = setInterval(() => {
    const hit = t.track.nearest(t.carState.x, t.carState.z);
    window.__wallMax = Math.max(window.__wallMax, Math.abs(hit.lateral));
  }, 16);
});
await page
  .waitForFunction(() => window.__tarmac.snapshot().speed < 15, null, { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(300);
const wall = await page.evaluate(() => {
  clearInterval(window.__wallTimer);
  const t = window.__tarmac;
  const hit = t.track.nearest(t.carState.x, t.carState.z);
  return { maxLateral: window.__wallMax, lateral: hit.lateral, speed: t.carState.speed };
});
const wallOk = wall.maxLateral < 11.6 && wall.speed < 15 && Math.abs(wall.lateral) < 11.6;

// Quit from the pause card must return the whole race state to the garage.
await page.keyboard.press("Escape");
await page.waitForTimeout(200);
await page.click("#quit-button");
await page.waitForTimeout(700);
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-quit.png" });
const quitState = await page.evaluate(() => ({
  snapshot: window.__tarmac.snapshot(),
  menuVisible: !document.getElementById("menu-view").hidden,
  pauseHidden: document.getElementById("pause-view").hidden,
  overlayVisible: !document.getElementById("overlay").classList.contains("hidden"),
  racingClass: document.body.classList.contains("racing"),
  startButtonVisible: Boolean(document.getElementById("start-button")),
  quitVisible: Boolean(document.getElementById("quit-button")),
}));
const quitOk =
  quitState.snapshot.running === false &&
  quitState.snapshot.paused === false &&
  quitState.snapshot.speed < 0.5 &&
  quitState.snapshot.lap === 1 &&
  quitState.menuVisible &&
  quitState.pauseHidden &&
  quitState.overlayVisible &&
  !quitState.racingClass &&
  quitState.startButtonVisible &&
  quitState.quitVisible;

const startOk =
  startState.snapshot.running &&
  startState.snapshot.countdown > 0 &&
  startState.lightsActive &&
  startState.overlayHidden;
const cameraOk = cockpitMode === "cockpit" && bumperMode === "bumper";

// Character studio and career mode: customize the helmet and driver profile,
// open the career hub, run a career round and capture the results screen.
await page.click('.config-tabs [data-tab="driver"]');
await page.waitForFunction(
  () => document.querySelector('.tab-panel[data-panel="driver"]')?.hidden === false,
  null,
  { timeout: 10000 }
);
await page.click('#helmet-pattern-picker [data-helmet-pattern="chevron"]');
await page.click('#helmet-visor-picker [data-helmet-visor="gold"]');
await page.evaluate(() => {
  for (const [id, value] of [
    ["helmet-primary", "#00aaff"],
    ["helmet-secondary", "#f4f3ef"],
    ["helmet-accent", "#111317"],
  ]) {
    const input = document.getElementById(id);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
});
await page.fill("#driver-name", "ACE TURBO");
await page.dispatchEvent("#driver-name", "change");
await page.fill("#driver-number", "99");
await page.dispatchEvent("#driver-number", "change");
await page.waitForTimeout(400);
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-driver.png" });
const characterState = await page.evaluate(() => ({
  driver: window.__tarmac.driver,
  helmet: window.__tarmac.helmet,
  chipName: document.getElementById("driver-chip-name")?.textContent ?? "",
  chipMeta: document.getElementById("driver-chip-meta")?.textContent ?? "",
  previewName: document.getElementById("helmet-preview-name")?.textContent ?? "",
  activePattern: document.querySelector("#helmet-pattern-picker .active")?.dataset.helmetPattern,
  activeVisor: document.querySelector("#helmet-visor-picker .active")?.dataset.helmetVisor,
  previewSvg: document.querySelector("#helmet-preview svg")?.outerHTML ?? "",
}));
const driverOk =
  characterState.driver.name === "ACE TURBO" &&
  characterState.driver.number === 99 &&
  characterState.helmet.paint === 0x00aaff &&
  characterState.helmet.secondary === 0xf4f3ef &&
  characterState.helmet.accent === 0x111317 &&
  characterState.helmet.pattern === "chevron" &&
  characterState.helmet.visor === "gold" &&
  characterState.chipName === "ACE TURBO" &&
  characterState.chipMeta === "TARMAC · #99" &&
  characterState.previewName === "ACE TURBO" &&
  characterState.activePattern === "chevron" &&
  characterState.activeVisor === "gold" &&
  characterState.previewSvg.includes("<svg");

await page.click("#career-button");
await page.waitForFunction(
  () => document.getElementById("career-modal")?.hidden === false,
  null,
  { timeout: 10000 }
);
await page.waitForTimeout(400);
await page.screenshot({ path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-career.png" });
const careerHub = await page.evaluate(() => ({
  modalHidden: document.getElementById("career-modal")?.hidden,
  rounds: document.querySelectorAll("#career-calendar .career-round").length,
  profileName: document.querySelector("#career-profile .career-profile-copy b")?.textContent ?? "",
  profileMeta: document.querySelector("#career-profile .career-profile-copy span")?.textContent ?? "",
  startLabel: document.getElementById("career-start-label")?.textContent ?? "",
  startDisabled: document.getElementById("career-start")?.disabled,
  objective: document.querySelector("#career-objective .career-objective-head b")?.textContent ?? "",
  firstRound: document.querySelector("#career-calendar .career-round-copy b")?.textContent ?? "",
}));

await page.click("#career-start");
await page
  .waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.running && snap.mode === "career";
    },
    null,
    { timeout: 30000 }
  )
  .catch(() => {});
await page.evaluate(() => window.__tarmac.skipCountdown());
await page.keyboard.down("w");
await page
  .waitForFunction(() => window.__tarmac.snapshot().speed > 5, null, { timeout: 60000 })
  .catch(() => {});
await page.waitForTimeout(400);
await page.keyboard.up("w");
await page.screenshot({
  path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-career-race.png",
});
const careerRace = await page.evaluate(() => {
  const snap = window.__tarmac.snapshot();
  return {
    running: snap.running,
    mode: snap.mode,
    layout: snap.layout,
    weather: snap.weather,
    tyre: snap.tyre,
    speed: snap.speed,
    radio: window.__tarmac.radio.length,
    chipMeta: document.getElementById("driver-chip-meta")?.textContent ?? "",
    modeBadge: document.getElementById("mode-badge")?.textContent ?? "",
    overlayHidden: document.getElementById("overlay")?.classList.contains("hidden"),
  };
});

await page.evaluate(() => window.__tarmac.finishCareer());
await page.waitForFunction(
  () => document.getElementById("results")?.hidden === false,
  null,
  { timeout: 10000 }
);
await page.waitForTimeout(400);
await page.screenshot({
  path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-career-results.png",
});
const careerResults = await page.evaluate(() => ({
  resultsHidden: document.getElementById("results")?.hidden,
  eyebrow: document.getElementById("results-eyebrow")?.textContent ?? "",
  title: document.getElementById("results-title")?.textContent ?? "",
  subtitle: document.getElementById("results-subtitle")?.textContent ?? "",
  stats: Array.from(document.querySelectorAll("#results-stats .result-stat")).map((node) => ({
    label: node.querySelector("span")?.textContent ?? "",
    value: node.querySelector("b")?.textContent ?? "",
  })),
  rows: document.querySelectorAll("#results-list .result-row").length,
  podium: document.querySelectorAll("#results-podium .podium-card").length,
  againLabel: document.getElementById("results-again-label")?.textContent ?? "",
  garageLabel: document.getElementById("results-garage-label")?.textContent ?? "",
  career: window.__tarmac.career,
}));
const firstStat = (label) =>
  careerResults.stats.find((stat) => stat.label === label)?.value ?? "";
const careerOk =
  careerHub.modalHidden === false &&
  careerHub.rounds === 24 &&
  careerHub.profileName === "ACE TURBO" &&
  careerHub.profileMeta === "SEASON 1 · ARROW · #99" &&
  careerHub.startLabel === "START CAREER" &&
  careerHub.startDisabled === false &&
  careerHub.objective === "ARROW · TIER 3" &&
  careerHub.firstRound === "ITALIAN GP" &&
  careerRace.running === true &&
  careerRace.mode === "career" &&
  careerRace.layout === "monza" &&
  careerRace.weather === "clear" &&
  careerRace.tyre === "medium" &&
  careerRace.speed > 5 &&
  careerRace.radio >= 1 &&
  careerRace.chipMeta === "ARROW · #99" &&
  careerRace.overlayHidden === true &&
  careerResults.resultsHidden === false &&
  careerResults.eyebrow === "ROUND 1 · ITALIAN GP" &&
  careerResults.title !== "DNF" &&
  /^P\d+$/.test(careerResults.title) &&
  careerResults.subtitle === "3 LAPS · AUTODROMO NAZIONALE MONZA · ITALIAN GP" &&
  firstStat("POINTS").endsWith(" PTS") &&
  careerResults.rows === 12 &&
  careerResults.podium === 3 &&
  careerResults.againLabel === "NEXT ROUND" &&
  careerResults.garageLabel === "CAREER HUB" &&
  careerResults.career.season === 1 &&
  careerResults.career.round === 1 &&
  careerResults.career.teamId === "arrow" &&
  careerResults.career.history.length === 1;

const ok =
  errors.length === 0 &&
  audioDefaultOk &&
  layoutsOk &&
  startOk &&
  audioFxOk &&
  lapOk &&
  cameraOk &&
  pauseOk &&
  resetOk &&
  wallOk &&
  quitOk &&
  liveryOk &&
  carsOk &&
  customizeOk &&
  persistOk &&
  resetCustomOk &&
  driverOk &&
  careerOk;
console.log(
  JSON.stringify(
    {
      ok,
      audioDefaultOk,
      layoutsOk,
      startOk,
      audioFxOk,
      lapOk,
      cameraOk,
      pauseOk,
      resetOk,
      wallOk,
      quitOk,
      liveryOk,
      carsOk,
      customizeOk,
      persistOk,
      resetCustomOk,
      driverOk,
      careerOk,
      characterState,
      careerHub,
      careerRace,
      careerResults,
      layoutButtons,
      circuitStates,
      livery,
      initialAudio,
      customized,
      restored,
      loadedCars,
      startState,
      lapShot,
      reset,
      wall,
      quitState,
      errors,
    },
    null,
    2
  )
);
await browser.close();
process.exit(ok ? 0 : 1);
