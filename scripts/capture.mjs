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

const startOk =
  startState.snapshot.running &&
  startState.snapshot.countdown > 0 &&
  startState.lightsActive &&
  startState.overlayHidden;
const cameraOk = cockpitMode === "cockpit" && bumperMode === "bumper";

const ok =
  errors.length === 0 &&
  audioDefaultOk &&
  startOk &&
  lapOk &&
  cameraOk &&
  pauseOk &&
  resetOk &&
  wallOk &&
  liveryOk &&
  carsOk &&
  customizeOk &&
  persistOk &&
  resetCustomOk;
console.log(
  JSON.stringify(
    {
      ok,
      audioDefaultOk,
      startOk,
      lapOk,
      cameraOk,
      pauseOk,
      resetOk,
      wallOk,
      liveryOk,
      carsOk,
      customizeOk,
      persistOk,
      resetCustomOk,
      livery,
      initialAudio,
      customized,
      restored,
      loadedCars,
      startState,
      lapShot,
      reset,
      wall,
      errors,
    },
    null,
    2
  )
);
await browser.close();
process.exit(ok ? 0 : 1);
