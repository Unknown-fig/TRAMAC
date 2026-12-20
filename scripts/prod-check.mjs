import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Production regression check for the GitHub Pages deployment path, /TRAMAC/.
// By default this builds the app with `vite build --base=/TRAMAC/` into a
// temporary directory, serves it strictly under /TRAMAC/, and drives a headless
// browser through the production bundle (where the dev-only window.__tarmac
// hook is absent). Use `--dist <dir>` to check an already-built production
// output, or `--shots <dir>` to save screenshots (keep that directory outside
// the repository or under an ignored build directory).

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "..");
const BASE = "/TRAMAC/";
const VIEWPORT = { width: 1280, height: 800 };
const SWIFTSHADER_WARNING = /GPU stall due to ReadPixels/i;
const OFFICIAL_CARS = [
  { id: "f26", name: "LC26" },
  { id: "f25", name: "LC25" },
  { id: "lmdh", name: "LC-LMDH" },
  { id: "bmw", name: "M4 GT3" },
  { id: "amg", name: "AMG GT3" },
  { id: "porsche", name: "911 GT3 RS" },
  { id: "ferrari", name: "296 GT3" },
  { id: "supercar", name: "VXR-12" },
  { id: "electricgt", name: "E-GT" },
  { id: "muscle", name: "V8 '69" },
  { id: "omni", name: "OMNI" },
  { id: "coupe", name: "TARMAC GT" },
];
const KTX2_CARS = new Set(["supercar", "electricgt", "muscle"]);
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(
    "Usage: node scripts/prod-check.mjs [--dist <dir>] [--shots <dir>]\n" +
      "  --dist <dir>   serve an existing /TRAMAC/-base production build\n" +
      "  --shots <dir>  save menu/race screenshots to this directory"
  );
  process.exit(0);
}

const summary = {
  ok: false,
  base: BASE,
  url: null,
  build: args.dist ? "prebuilt" : "vite build --base=/TRAMAC/",
  dist: null,
  browser: null,
  boot: null,
  menuPixels: null,
  characters: null,
  characterPixels: null,
  cars: [],
  basis: { js: null, wasm: null },
  hotlap: null,
  hotlapPixels: { start: null, driving: null },
  race: null,
  racePixels: { start: null, driving: null },
  failures: [],
  consoleErrors: [],
  consoleWarnings: [],
  pageErrors: [],
  requestFailures: [],
  httpErrors: [],
  offBaseRequests: [],
};

const workRoot = await mkdtemp(join(tmpdir(), "tarmac-prod-check-"));
const shotsDir = args.shots ? resolve(args.shots) : null;
const modelSizes = new Map();
let server = null;
let browser = null;

function parseArgs(argv) {
  const parsed = { dist: null, shots: null, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      parsed.help = true;
    } else if (arg === "--dist" || arg === "--shots") {
      const value = argv[index + 1];
      if (!value) throw new Error(`${arg} requires a directory`);
      parsed[arg.slice(2)] = value;
      index += 1;
    } else if (arg.startsWith("--dist=") || arg.startsWith("--shots=")) {
      const [key, ...rest] = arg.slice(2).split("=");
      const value = rest.join("=");
      if (!value) throw new Error(`--${key} requires a directory`);
      parsed[key] = value;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return parsed;
}

async function main() {
  const distDir = args.dist ? resolve(args.dist) : join(workRoot, "dist");
  summary.dist = distDir;

  if (!args.dist) await runViteBuild(distDir);
  const indexPath = join(distDir, "index.html");
  if (!existsSync(indexPath)) {
    throw new Error(`production build is missing index.html: ${distDir}`);
  }
  for (const car of OFFICIAL_CARS) {
    try {
      const info = await stat(join(distDir, "models", car.id, `${car.id}.glb`));
      modelSizes.set(car.id, info.size);
    } catch {
      modelSizes.set(car.id, 0);
    }
  }

  const executablePath = findBrowser();
  if (!executablePath) {
    throw new Error(
      "no Chromium-based browser found; set EDGE_PATH or CHROME_PATH to an executable"
    );
  }
  summary.browser = executablePath;

  const started = await startStaticServer(distDir);
  server = started.server;
  summary.url = `http://127.0.0.1:${started.port}${BASE}`;

  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  wirePageDiagnostics(page);

  const responseFor = (id) =>
    page.waitForResponse(
      (response) => parseModelPath(new URL(response.url()).pathname)?.id === id,
      { timeout: 30000 }
    );

  const firstStamp = captureStamp();
  const firstModelPromise = responseFor("f26");
  const navigation = await page.goto(summary.url, { waitUntil: "load", timeout: 30000 });
  check(
    "navigation status",
    navigation?.status() === 200,
    `expected 200 for ${summary.url}, got ${navigation?.status() ?? "no response"}`
  );

  let firstModelResponse = null;
  let firstModelError = null;
  try {
    firstModelResponse = await firstModelPromise;
    await firstModelResponse.finished().catch(() => {});
  } catch (error) {
    firstModelError = error.message;
  }

  await page.waitForSelector("#app canvas", { timeout: 15000 });
  if (firstModelResponse?.status() === 200) {
    await page.waitForTimeout(settleMs("f26"));
  } else {
    await page.waitForTimeout(250);
  }

  const boot = await page.evaluate(() => {
    const canvas = document.querySelector("#app canvas");
    let glLost = null;
    if (canvas) {
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (gl) glLost = gl.isContextLost();
    }
    return {
      title: document.title,
      canvas: Boolean(canvas),
      canvasSize: canvas ? [canvas.width, canvas.height] : null,
      glLost,
      overlayHidden: document.getElementById("overlay")?.classList.contains("hidden") ?? null,
      menuHidden: document.getElementById("menu-view")?.hidden ?? null,
      startLabel: document.getElementById("start-label")?.textContent ?? null,
      startDisabled: document.getElementById("start-button")?.disabled ?? null,
      carName: document.getElementById("car-name")?.textContent ?? null,
      modeBadge: document.getElementById("mode-badge")?.textContent ?? null,
      devHook: typeof window.__tarmac,
      carButtons: Array.from(document.querySelectorAll("#car-picker [data-car]")).map(
        (button) => button.dataset.car
      ),
      layouts: Array.from(document.querySelectorAll("#layout-picker [data-layout]")).map(
        (button) => button.dataset.layout
      ),
      circuitName: document.getElementById("circuit-name")?.textContent ?? null,
      circuitSpec: document.getElementById("circuit-spec")?.textContent ?? null,
      trackLabel: document.getElementById("track-label")?.textContent ?? null,
      weatherChip: document.getElementById("weather-badge")?.dataset.weather ?? null,
      weatherLabel: document.getElementById("weather-label")?.textContent ?? null,
      weatherGrip: document.getElementById("weather-grip")?.textContent ?? null,
      tyreRow: document.getElementById("tyre-row")?.dataset.tyre ?? null,
      tyreDot: document.getElementById("tyre-dot")?.textContent ?? null,
      tyreName: document.getElementById("tyre-name")?.textContent ?? null,
      tyreLife: document.getElementById("tyre-life")?.textContent ?? null,
      tyreNote: document.getElementById("tyre-note")?.textContent ?? null,
      tyreTone: document.getElementById("tyre-note")?.dataset.tone ?? null,
      tyreOptions: Array.from(
        document.querySelectorAll("#tyre-picker [data-tyre]")
      ).map((button) => button.dataset.tyre),
      tyreBadges: Array.from(
        document.querySelectorAll("#tyre-picker .tyre-badge")
      ).map((badge) => badge.textContent),
      weatherOptions: Array.from(
        document.querySelectorAll("#weather-picker [data-weather]")
      ).map((button) => button.dataset.weather),
      configTabs: Array.from(
        document.querySelectorAll(".config-tabs [data-tab]")
      ).map((button) => button.dataset.tab),
      difficultyButtons: Array.from(
        document.querySelectorAll("#difficulty-toggle [data-difficulty]")
      ).map((button) => ({
        id: button.dataset.difficulty,
        active: button.classList.contains("active"),
        pressed: button.getAttribute("aria-pressed"),
        disabled: button.disabled,
      })),
      difficultyBadge: document.getElementById("difficulty-badge")?.textContent ?? null,
      difficultyHidden: document.getElementById("difficulty-badge")?.hidden ?? null,
      positionText: document.getElementById("position")?.textContent ?? null,
      positionHidden: document.getElementById("position")?.hidden ?? null,
    };
  });
  summary.boot = boot;

  check("boot title", /TARMAC/i.test(boot.title), `title was "${boot.title}"`);
  check(
    "boot canvas",
    Boolean(boot.canvas && boot.canvasSize?.[0] > 0 && boot.canvasSize?.[1] > 0),
    `canvas ${JSON.stringify(boot.canvasSize)}`
  );
  check("boot webgl context", boot.glLost === false, `isContextLost() = ${boot.glLost}`);
  check(
    "boot menu visible",
    boot.overlayHidden === false &&
      boot.menuHidden === false &&
      boot.startDisabled === false,
    `overlayHidden=${boot.overlayHidden} menuHidden=${boot.menuHidden} startDisabled=${boot.startDisabled}`
  );
  check(
    "boot default hotlap mode",
    boot.startLabel === "START ENGINE" && boot.modeBadge === "PRACTICE",
    `label="${boot.startLabel}" badge="${boot.modeBadge}"`
  );
  check(
    "boot circuits",
    JSON.stringify(boot.layouts) ===
      JSON.stringify([
        "monza",
        "monaco",
        "silverstone",
        "spa",
        "interlagos",
        "melbourne",
        "shanghai",
        "suzuka",
        "bahrain",
        "jeddah",
        "miami",
        "montreal",
        "barcelona",
        "austria",
        "hungaroring",
        "zandvoort",
        "madrid",
        "baku",
        "singapore",
        "austin",
        "mexico",
        "vegas",
        "qatar",
        "abudhabi",
      ]) &&
      boot.circuitName === "Autodromo Nazionale Monza" &&
      boot.circuitSpec === "5.793 km · 11 turns · Road" &&
      boot.trackLabel === "MONZA · ROAD",
    `layouts=${JSON.stringify(boot.layouts)} circuit="${boot.circuitName}" spec="${boot.circuitSpec}" label="${boot.trackLabel}"`
  );
  check(
    "boot weather and tyres",
    boot.weatherChip === "clear" &&
      boot.weatherLabel === "CLEAR" &&
      boot.weatherGrip === "100% GRIP" &&
      boot.tyreRow === "medium" &&
      boot.tyreDot === "M" &&
      boot.tyreName === "MEDIUM" &&
      boot.tyreLife === "100%" &&
      boot.tyreNote === "MEDIUM · MATCHED · Balanced pace · race default" &&
      boot.tyreTone === "matched" &&
      boot.tyreOptions.join(",") === "soft,medium,hard,intermediate,wet" &&
      boot.tyreBadges.join("") === "SMHIW" &&
      boot.weatherOptions.join(",") === "clear,overcast,light_rain,heavy_rain" &&
      boot.configTabs.join(",") === "paint,wheels,tune,tyres,driver",
    `weather=${boot.weatherChip}/${boot.weatherLabel}/${boot.weatherGrip} tyre=${boot.tyreRow}/${boot.tyreDot}/${boot.tyreName}/${boot.tyreLife} note="${boot.tyreNote}" tone=${boot.tyreTone} options=${JSON.stringify(boot.tyreOptions)}/${JSON.stringify(boot.weatherOptions)} badges=${JSON.stringify(boot.tyreBadges)} tabs=${JSON.stringify(boot.configTabs)}`
  );
  check(
    "boot difficulty default",
    boot.difficultyBadge === "MODERATE" &&
      boot.difficultyHidden === true &&
      boot.positionHidden === true &&
      boot.difficultyButtons.map((button) => button.id).join(",") ===
        "easy,moderate,hard" &&
      boot.difficultyButtons.every((button) => button.disabled === false) &&
      boot.difficultyButtons
        .filter((button) => button.active)
        .map((button) => button.id)
        .join(",") === "moderate" &&
      boot.difficultyButtons.find((button) => button.id === "moderate").pressed ===
        "true",
    `badge="${boot.difficultyBadge}" hidden=${boot.difficultyHidden} positionHidden=${boot.positionHidden} buttons=${JSON.stringify(boot.difficultyButtons)}`
  );
  check(
    "boot car rail",
    JSON.stringify(boot.carButtons) === JSON.stringify(OFFICIAL_CARS.map((car) => car.id)),
    `buttons=${JSON.stringify(boot.carButtons)}`
  );
  check(
    "production dev hook removed",
    boot.devHook === "undefined",
    `typeof window.__tarmac = ${boot.devHook}`
  );

  const menuShot = await page.screenshot({ type: "png" });
  summary.menuPixels = await analyzePixels(page, menuShot);
  if (shotsDir) await saveShot("menu.png", menuShot);
  check(
    "menu renders non-black",
    isRendered(summary.menuPixels, { mean: 8, std: 5, nonBlack: 0.25, colors: 20 }),
    pixelDetail(summary.menuPixels)
  );

  await inspectCar(page, "f26", firstModelResponse, firstStamp, firstModelError);

  for (const car of OFFICIAL_CARS.slice(1)) {
    const stamp = captureStamp();
    const responsePromise = responseFor(car.id);
    await page.click(`#car-picker [data-car="${car.id}"]`);
    let response = null;
    let responseError = null;
    try {
      response = await responsePromise;
      await response.finished().catch(() => {});
    } catch (error) {
      responseError = error.message;
    }
    await page
      .waitForFunction(
        (name) => document.getElementById("car-name")?.textContent === name,
        car.name,
        { timeout: 5000 }
      )
      .catch(() => {});
    if (response?.status() === 200) {
      await page.waitForTimeout(settleMs(car.id));
    } else {
      await page.waitForTimeout(200);
    }
    await inspectCar(page, car.id, response, stamp, responseError);
  }

  check(
    "KTX2 transcoder JS loads under base",
    summary.basis.js?.status === 200,
    JSON.stringify(summary.basis.js)
  );
  check(
    "KTX2 transcoder WASM loads under base",
    summary.basis.wasm?.status === 200,
    JSON.stringify(summary.basis.wasm)
  );

  // Character studio and career hub work in the production bundle without the
  // dev hook: the DRIVER tab edits the helmet/profile, the career sheet opens
  // with a full 24-round calendar, and both survive a reload.
  const characterRun = await inspectCharacters(page);
  summary.characters = characterRun.state;
  summary.characterPixels = characterRun.pixels;

  // Reload for a clean garage and exercise the race-mode grid too.
  await page.reload({ waitUntil: "load", timeout: 30000 });
  await page.waitForSelector("#app canvas", { timeout: 15000 });
  await page.waitForTimeout(600);
  const restored = await page.evaluate(() => {
    const parse = (key) => {
      try {
        return JSON.parse(window.localStorage.getItem(key) ?? "null");
      } catch {
        return null;
      }
    };
    return {
      chipName: document.getElementById("driver-chip-name")?.textContent ?? null,
      chipMeta: document.getElementById("driver-chip-meta")?.textContent ?? null,
      stageName: document.getElementById("stage-driver-name")?.textContent ?? null,
      stageMeta: document.getElementById("stage-driver-meta")?.textContent ?? null,
      driver: parse("tarmac.driver"),
      helmet: parse("tarmac.helmet"),
      career: parse("tarmac.career"),
    };
  });
  await page.click('.config-tabs [data-tab="driver"]');
  await page.waitForFunction(
    () => document.querySelector('.tab-panel[data-panel="driver"]')?.hidden === false,
    null,
    { timeout: 5000 }
  );
  const restoredTab = await page.evaluate(() => ({
    name: document.getElementById("driver-name")?.value ?? null,
    number: document.getElementById("driver-number")?.value ?? null,
    pattern: document.querySelector("#helmet-pattern-picker .active")?.dataset.helmetPattern ?? null,
    visor: document.querySelector("#helmet-visor-picker .active")?.dataset.helmetVisor ?? null,
    primaryHex: document.getElementById("hex-helmet-primary")?.textContent ?? null,
    previewName: document.getElementById("helmet-preview-name")?.textContent ?? null,
    previewMeta: document.getElementById("helmet-preview-meta")?.textContent ?? null,
  }));
  summary.characters.restored = { ...restored, tab: restoredTab };
  check(
    "characters persist across reload",
    restored.chipName === "ACE TURBO" &&
      restored.chipMeta === "TARMAC · #99" &&
      restored.stageName === "ACE TURBO" &&
      restored.stageMeta === "TARMAC · #99" &&
      restored.driver?.name === "ACE TURBO" &&
      restored.driver?.number === 99 &&
      restored.helmet?.pattern === "chevron" &&
      restored.helmet?.visor === "gold" &&
      restored.helmet?.paint === 0x00aaff &&
      restored.career?.teamId === "arrow" &&
      restoredTab.name === "ACE TURBO" &&
      restoredTab.number === "99" &&
      restoredTab.pattern === "chevron" &&
      restoredTab.visor === "gold" &&
      restoredTab.primaryHex === "#00AAFF" &&
      restoredTab.previewName === "ACE TURBO" &&
      restoredTab.previewMeta === "TARMAC · #99",
    JSON.stringify({ restored, restoredTab })
  );
  // Return the garage to its default tab before the gameplay checks.
  await page.click('.config-tabs [data-tab="paint"]');
  await page.waitForFunction(
    () => document.querySelector('.tab-panel[data-panel="paint"]')?.hidden === false,
    null,
    { timeout: 5000 }
  );

  // Default hotlap flow first: the production failure was reported when
  // starting from the garage, before the race-mode toggle is touched.
  const hotlapRun = await runRaceCheck(page, "hotlap");
  summary.hotlap = hotlapRun.state;
  summary.hotlapPixels = {
    start: await analyzePixels(page, hotlapRun.startShot),
    driving: await analyzePixels(page, hotlapRun.driveShot),
  };
  if (shotsDir) {
    await saveShot("hotlap-start.png", hotlapRun.startShot);
    await saveShot("hotlap-driving.png", hotlapRun.driveShot);
  }
  checkRaceRun("hotlap", "PRACTICE", summary.hotlap, summary.hotlapPixels);

  // Reload for a clean garage and exercise the race-mode grid too.
  await page.reload({ waitUntil: "load", timeout: 30000 });
  await page.waitForSelector("#app canvas", { timeout: 15000 });
  await page.waitForTimeout(600);
  const raceRun = await runRaceCheck(page, "race");
  summary.race = raceRun.state;
  summary.racePixels = {
    start: await analyzePixels(page, raceRun.startShot),
    driving: await analyzePixels(page, raceRun.driveShot),
  };
  if (shotsDir) {
    await saveShot("race-start.png", raceRun.startShot);
    await saveShot("race-driving.png", raceRun.driveShot);
  }
  checkRaceRun("race", "RACE", summary.race, summary.racePixels);
}

async function inspectCharacters(page) {
  await page.click('.config-tabs [data-tab="driver"]');
  await page.waitForFunction(
    () =>
      document.querySelector('.tab-panel[data-panel="driver"]')?.hidden === false &&
      document.querySelector('.config-tabs [data-tab="driver"]')?.classList.contains("active"),
    null,
    { timeout: 5000 }
  );
  const tab = await page.evaluate(() => ({
    tabActive:
      document.querySelector('.config-tabs [data-tab="driver"]')?.classList.contains("active") ??
      false,
    tabSelected:
      document.querySelector('.config-tabs [data-tab="driver"]')?.getAttribute("aria-selected") ??
      null,
    panelHidden: document.querySelector('.tab-panel[data-panel="driver"]')?.hidden ?? null,
    paintHidden: document.querySelector('.tab-panel[data-panel="paint"]')?.hidden ?? null,
    patterns: Array.from(
      document.querySelectorAll("#helmet-pattern-picker [data-helmet-pattern]")
    ).map((button) => button.dataset.helmetPattern),
    visors: Array.from(
      document.querySelectorAll("#helmet-visor-picker [data-helmet-visor]")
    ).map((button) => button.dataset.helmetVisor),
    name: document.getElementById("driver-name")?.value ?? null,
    number: document.getElementById("driver-number")?.value ?? null,
    chipName: document.getElementById("driver-chip-name")?.textContent ?? null,
    chipMeta: document.getElementById("driver-chip-meta")?.textContent ?? null,
    previewName: document.getElementById("helmet-preview-name")?.textContent ?? null,
    previewSvg: Boolean(document.querySelector("#helmet-preview svg")),
  }));
  check(
    "characters driver tab",
    tab.tabActive === true &&
      tab.tabSelected === "true" &&
      tab.panelHidden === false &&
      tab.paintHidden === true &&
      tab.patterns.join(",") === "stripes,split,chevron,band,solid" &&
      tab.visors.join(",") === "smoke,gold,mirror,blue,red" &&
      tab.name === "YOU" &&
      tab.number === "7" &&
      tab.chipName === "YOU" &&
      tab.chipMeta === "TARMAC · #7" &&
      tab.previewName === "YOU" &&
      tab.previewSvg === true,
    JSON.stringify(tab)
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
  await page.waitForTimeout(150);
  const edit = await page.evaluate(() => {
    const parse = (key) => {
      try {
        return JSON.parse(window.localStorage.getItem(key) ?? "null");
      } catch {
        return null;
      }
    };
    return {
      driver: parse("tarmac.driver"),
      helmet: parse("tarmac.helmet"),
      chipName: document.getElementById("driver-chip-name")?.textContent ?? null,
      chipMeta: document.getElementById("driver-chip-meta")?.textContent ?? null,
      stageName: document.getElementById("stage-driver-name")?.textContent ?? null,
      stageMeta: document.getElementById("stage-driver-meta")?.textContent ?? null,
      previewName: document.getElementById("helmet-preview-name")?.textContent ?? null,
      previewMeta: document.getElementById("helmet-preview-meta")?.textContent ?? null,
      nameInput: document.getElementById("driver-name")?.value ?? null,
      numberInput: document.getElementById("driver-number")?.value ?? null,
      primaryHex: document.getElementById("hex-helmet-primary")?.textContent ?? null,
      activePattern:
        document.querySelector("#helmet-pattern-picker .active")?.dataset.helmetPattern ?? null,
      activeVisor:
        document.querySelector("#helmet-visor-picker .active")?.dataset.helmetVisor ?? null,
      patternPressed:
        document
          .querySelector('#helmet-pattern-picker [data-helmet-pattern="chevron"]')
          ?.getAttribute("aria-pressed") ?? null,
      visorPressed:
        document
          .querySelector('#helmet-visor-picker [data-helmet-visor="gold"]')
          ?.getAttribute("aria-pressed") ?? null,
    };
  });
  check(
    "characters helmet and driver",
    edit.driver?.name === "ACE TURBO" &&
      edit.driver?.number === 99 &&
      edit.helmet?.paint === 0x00aaff &&
      edit.helmet?.secondary === 0xf4f3ef &&
      edit.helmet?.accent === 0x111317 &&
      edit.helmet?.pattern === "chevron" &&
      edit.helmet?.visor === "gold" &&
      edit.chipName === "ACE TURBO" &&
      edit.chipMeta === "TARMAC · #99" &&
      edit.stageName === "ACE TURBO" &&
      edit.stageMeta === "TARMAC · #99" &&
      edit.previewName === "ACE TURBO" &&
      edit.previewMeta === "TARMAC · #99" &&
      edit.nameInput === "ACE TURBO" &&
      edit.numberInput === "99" &&
      edit.primaryHex === "#00AAFF" &&
      edit.activePattern === "chevron" &&
      edit.activeVisor === "gold" &&
      edit.patternPressed === "true" &&
      edit.visorPressed === "true",
    JSON.stringify(edit)
  );
  const driverShot = await page.screenshot({ type: "png" });
  if (shotsDir) await saveShot("characters-driver.png", driverShot);

  await page.click("#career-button");
  await page.waitForFunction(
    () => document.getElementById("career-modal")?.hidden === false,
    null,
    { timeout: 5000 }
  );
  await page.waitForTimeout(150);
  const career = await page.evaluate(() => {
    const text = (el) => el?.textContent ?? "";
    const rounds = Array.from(document.querySelectorAll("#career-calendar .career-round"));
    const readRound = (row) =>
      row
        ? {
            no: text(row.querySelector(".career-round-no")),
            gp: text(row.querySelector(".career-round-copy b")),
            cond: text(row.querySelector(".career-round-copy em")),
            state: text(row.querySelector(".career-round-state")),
            cls: row.className,
          }
        : null;
    let stored = null;
    try {
      const raw = window.localStorage.getItem("tarmac.career");
      stored = raw ? JSON.parse(raw) : null;
    } catch {
      stored = null;
    }
    return {
      modalHidden: document.getElementById("career-modal")?.hidden ?? null,
      profileName: text(document.querySelector("#career-profile .career-profile-copy b")),
      profileMeta: text(document.querySelector("#career-profile .career-profile-copy span")),
      profileSvg: Boolean(document.querySelector("#career-profile .career-profile-helmet svg")),
      team: text(document.querySelector("#career-profile .career-chip.team")),
      chips: Array.from(document.querySelectorAll("#career-profile .career-chip")).map(text),
      objectiveHead: text(document.querySelector("#career-objective .career-objective-head b")),
      objectiveStatus: text(document.querySelector("#career-objective .career-objective-head em")),
      offerButtons: document.querySelectorAll("#career-offers .career-offer").length,
      offerNote: text(document.querySelector("#career-offers .career-objective-note")),
      standings: document.querySelectorAll("#career-standings .career-standing").length,
      rivalries: document.querySelectorAll("#career-rivalries .career-rivalry").length,
      roundCount: rounds.length,
      first: readRound(rounds[0]),
      last: readRound(rounds[rounds.length - 1]),
      startLabel: text(document.getElementById("career-start-label")),
      startDisabled: document.getElementById("career-start")?.disabled ?? null,
      stored,
    };
  });
  check(
    "career hub fresh season",
    career.modalHidden === false &&
      career.profileName === "ACE TURBO" &&
      career.profileMeta === "SEASON 1 · ARROW · #99" &&
      career.profileSvg === true &&
      career.team === "ARROW" &&
      career.chips.join("|") === "ARROW|0 PTS|P12 IN CHAMPIONSHIP|0 WINS|0 PODIUMS|0 TITLES" &&
      career.objectiveHead === "ARROW · TIER 3" &&
      career.objectiveStatus === "0 / 18 PTS" &&
      career.offerButtons === 0 &&
      career.offerNote.startsWith("Complete all 24 rounds to open contract talks.") &&
      career.standings === 12 &&
      career.rivalries === 6 &&
      career.roundCount === 24 &&
      career.first?.no === "01" &&
      career.first?.gp === "ITALIAN GP" &&
      career.first?.cond === "CLEAR · MEDIUM" &&
      career.first?.state === "NEXT" &&
      /career-round next/.test(career.first?.cls ?? "") &&
      career.last?.no === "24" &&
      career.last?.gp === "ABU DHABI GP" &&
      career.last?.cond === "CLEAR · MEDIUM" &&
      career.last?.state === "--" &&
      career.startLabel === "START CAREER" &&
      career.startDisabled === false &&
      career.stored?.driverName === "ACE TURBO" &&
      career.stored?.teamId === "arrow" &&
      career.stored?.season === 1 &&
      career.stored?.round === 0 &&
      career.stored?.seasonComplete === false,
    JSON.stringify(career)
  );
  const careerShot = await page.screenshot({ type: "png" });
  if (shotsDir) await saveShot("characters-career.png", careerShot);
  const pixels = {
    driver: await analyzePixels(page, driverShot),
    career: await analyzePixels(page, careerShot),
  };
  check(
    "characters panels render non-black",
    isRendered(pixels.driver, { mean: 8, std: 5, nonBlack: 0.25, colors: 20 }) &&
      isRendered(pixels.career, { mean: 8, std: 5, nonBlack: 0.25, colors: 20 }),
    `driver=${pixelDetail(pixels.driver)} career=${pixelDetail(pixels.career)}`
  );

  await page.click("#career-close");
  await page.waitForFunction(
    () => document.getElementById("career-modal")?.hidden === true,
    null,
    { timeout: 5000 }
  );
  const closed = await page.evaluate(() => ({
    modalHidden: document.getElementById("career-modal")?.hidden ?? null,
    offerNote: document.querySelector("#career-offers .career-objective-note")?.textContent ?? null,
  }));
  check(
    "career hub closes",
    closed.modalHidden === true,
    JSON.stringify(closed)
  );
  return { state: { tab, edit, career, closed }, pixels };
}

function checkRaceRun(label, expectedBadge, state, pixels) {
  check(
    `${label} start renders non-black`,
    isRendered(pixels.start, {
      mean: 15,
      std: 8,
      nonBlack: 0.35,
      colors: 30,
    }),
    pixelDetail(pixels.start)
  );
  check(
    `${label} driving renders non-black`,
    isRendered(pixels.driving, {
      mean: 15,
      std: 8,
      nonBlack: 0.35,
      colors: 30,
    }),
    pixelDetail(pixels.driving)
  );
  check(`${label} drives`, state.speed > 0, `speed=${state.speed}`);
  check(
    `${label} gameplay visible`,
    state.overlayHidden === true &&
      state.menuHidden === true &&
      state.pauseHidden === true &&
      state.resultsHidden === true &&
      state.modeBadge === expectedBadge,
    `overlayHidden=${state.overlayHidden} menuHidden=${state.menuHidden} pauseHidden=${state.pauseHidden} resultsHidden=${state.resultsHidden} badge=${state.modeBadge}`
  );
  check(
    `${label} webgl context`,
    state.glLost === false,
    `isContextLost() = ${state.glLost}`
  );
  check(
    `${label} circuit label`,
    state.trackLabel === "MONZA · ROAD",
    `track label="${state.trackLabel}"`
  );
  if (expectedBadge === "RACE") {
    check(
      `${label} difficulty and grid HUD`,
      state.difficultyBadge === "MODERATE" &&
        state.difficultyHidden === false &&
        state.difficultyButtons === 3 &&
        state.difficultyDisabled === true &&
        /^P\d+ \/ 12$/.test(state.position ?? "") &&
        state.positionHidden === false,
      `badge="${state.difficultyBadge}" hidden=${state.difficultyHidden} buttons=${state.difficultyButtons} disabled=${state.difficultyDisabled} position="${state.position}" positionHidden=${state.positionHidden}`
    );
  } else {
    check(
      `${label} practice HUD`,
      state.difficultyHidden === true && state.positionHidden === true,
      `difficultyHidden=${state.difficultyHidden} positionHidden=${state.positionHidden}`
    );
  }
}

function runViteBuild(outDir) {
  const viteBin = join(REPO_ROOT, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteBin)) {
    throw new Error(`vite is not installed at ${viteBin}`);
  }
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [viteBin, "build", "--base=/TRAMAC/", "--outDir", outDir, "--emptyOutDir"],
      {
        cwd: REPO_ROOT,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      reject(new Error(`vite build exited with ${code}\n${stderr || stdout}`));
    });
  });
}

function findBrowser() {
  const configured = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  ].filter(Boolean);
  const localAppData = process.env.LOCALAPPDATA ?? "";
  const candidates = [
    ...configured,
    ...(process.platform === "win32"
      ? [
          "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
          "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
          "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
          localAppData && join(localAppData, "Google/Chrome/Application/chrome.exe"),
          localAppData && join(localAppData, "Microsoft/Edge/Application/msedge.exe"),
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
          ]
        : [
            process.env.CHROME_BIN,
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/opt/google/chrome/google-chrome",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge",
            "/usr/bin/microsoft-edge-stable",
            "/snap/bin/chromium",
          ]),
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function startStaticServer(rootDir) {
  const root = resolve(rootDir);
  const serverInstance = createServer(async (request, response) => {
    const plain = (status, message) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(message);
    };
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        plain(405, "method not allowed");
        return;
      }
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        plain(400, "bad request");
        return;
      }
      if (pathname === BASE.slice(0, -1)) {
        response.writeHead(308, { Location: `${BASE}${url.search}` });
        response.end();
        return;
      }
      if (!pathname.startsWith(BASE)) {
        plain(404, "not found outside deployment base");
        return;
      }
      let relative = pathname.slice(BASE.length);
      if (relative === "" || relative.endsWith("/")) relative += "index.html";
      const filePath = resolve(root, relative);
      if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) {
        plain(403, "forbidden");
        return;
      }
      const info = await stat(filePath);
      if (!info.isFile()) {
        plain(404, "not found");
        return;
      }
      response.writeHead(200, {
        "Content-Type":
          MIME_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": info.size,
        "Cache-Control": "no-store",
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      const stream = createReadStream(filePath);
      stream.on("error", () => response.destroy());
      stream.pipe(response);
    } catch {
      plain(404, "not found");
    }
  });
  return new Promise((resolvePromise, reject) => {
    serverInstance.once("error", reject);
    serverInstance.listen(0, "127.0.0.1", () => {
      const address = serverInstance.address();
      resolvePromise({ server: serverInstance, port: address.port });
    });
  });
}

function parseModelPath(pathname) {
  let match = /^\/TRAMAC\/models\/([^/]+)\/([^/]+)\.glb$/.exec(pathname);
  if (match && match[1] === match[2]) {
    return { id: match[1], inBase: true };
  }
  match = /^\/models\/([^/]+)\/([^/]+)\.glb$/.exec(pathname);
  if (match && match[1] === match[2]) {
    return { id: match[1], inBase: false };
  }
  return null;
}

function settleMs(carId) {
  const size = modelSizes.get(carId) ?? 0;
  const parseBudget = 500 + Math.ceil(size / 3_000_000) * 500;
  return parseBudget + (KTX2_CARS.has(carId) ? 1000 : 0);
}

function captureStamp() {
  return {
    consoleErrors: summary.consoleErrors.length,
    consoleWarnings: summary.consoleWarnings.length,
    pageErrors: summary.pageErrors.length,
  };
}

function wirePageDiagnostics(page) {
  page.on("console", (message) => {
    const type = message.type();
    const text = message.text();
    if (type === "error") {
      summary.consoleErrors.push(text);
    } else if (type === "warning" && !SWIFTSHADER_WARNING.test(text)) {
      summary.consoleWarnings.push(text);
    }
  });
  page.on("pageerror", (error) => {
    summary.pageErrors.push(error.stack ?? error.message);
  });
  page.on("requestfailed", (request) => {
    summary.requestFailures.push(
      `${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}`.trim()
    );
  });
  page.on("request", (request) => {
    const url = request.url();
    if (/^https?:/i.test(url) && !url.startsWith(summary.url)) {
      summary.offBaseRequests.push(`request ${url}`);
    }
  });
  page.on("response", (response) => {
    const url = response.url();
    const status = response.status();
    const pathname = new URL(url).pathname;
    if (/^https?:/i.test(url) && !url.startsWith(summary.url)) {
      summary.offBaseRequests.push(`response ${status} ${url}`);
    }
    if (status >= 400) {
      summary.httpErrors.push(`${status} ${url}`);
    }
    if (pathname === `${BASE}basis/basis_transcoder.js`) {
      summary.basis.js = {
        status,
        path: pathname,
        contentType: response.headers()["content-type"] ?? null,
      };
    } else if (pathname === `${BASE}basis/basis_transcoder.wasm`) {
      summary.basis.wasm = {
        status,
        path: pathname,
        contentType: response.headers()["content-type"] ?? null,
      };
    }
  });
}

async function inspectCar(page, carId, response, stamp, responseError = null) {
  const expected = OFFICIAL_CARS.find((car) => car.id === carId);
  const ui = await page.evaluate((id) => {
    const button = document.querySelector(`#car-picker [data-car="${id}"]`);
    return {
      carName: document.getElementById("car-name")?.textContent ?? null,
      active: button?.classList.contains("active") ?? false,
      pressed: button?.getAttribute("aria-pressed") ?? null,
    };
  }, carId);
  const headers = response?.headers() ?? {};
  const expectedPath = `${BASE}models/${carId}/${carId}.glb`;
  const entry = {
    id: carId,
    name: expected?.name ?? carId,
    response: {
      status: response?.status() ?? null,
      path: response ? new URL(response.url()).pathname : null,
      contentType: headers["content-type"] ?? null,
      contentLength: Number(headers["content-length"] ?? 0) || null,
    },
    expected: {
      path: expectedPath,
      builtSize: modelSizes.get(carId) ?? null,
    },
    ui: {
      ...ui,
      expectedName: expected?.name ?? null,
    },
    newConsoleErrors: summary.consoleErrors.length - stamp.consoleErrors,
    newConsoleWarnings: summary.consoleWarnings.length - stamp.consoleWarnings,
    newPageErrors: summary.pageErrors.length - stamp.pageErrors,
    ok: false,
  };
  if (responseError) entry.responseError = responseError;
  entry.ok = Boolean(
    !responseError &&
      entry.response.status === 200 &&
      entry.response.path === expectedPath &&
      entry.response.contentLength === entry.expected.builtSize &&
      entry.response.contentLength > 0 &&
      entry.ui.carName === expected.name &&
      entry.ui.active &&
      entry.ui.pressed === "true" &&
      entry.newConsoleErrors === 0 &&
      entry.newConsoleWarnings === 0 &&
      entry.newPageErrors === 0
  );
  summary.cars.push(entry);
  if (!entry.ok) {
    summary.failures.push(
      `model ${carId} did not load cleanly: ${JSON.stringify(entry)}`
    );
  }
  return entry;
}

async function runRaceCheck(page, mode) {
  if (mode === "race") {
    // Difficulty lives in the garage, persists, and locks once the race runs.
    await page.click('#difficulty-toggle [data-difficulty="hard"]');
    await page.waitForTimeout(100);
    const hard = await page.evaluate(() => ({
      badge: document.getElementById("difficulty-badge")?.textContent ?? null,
      active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty ?? null,
      stored: window.localStorage.getItem("tarmac.difficulty"),
      disabled: Array.from(
        document.querySelectorAll("#difficulty-toggle button")
      ).some((button) => button.disabled),
    }));
    check(
      "difficulty toggle hard",
      hard.badge === "HARD" &&
        hard.active === "hard" &&
        hard.stored === "hard" &&
        hard.disabled === false,
      JSON.stringify(hard)
    );
    await page.click('#difficulty-toggle [data-difficulty="moderate"]');
    await page.waitForTimeout(100);
    const moderate = await page.evaluate(() => ({
      badge: document.getElementById("difficulty-badge")?.textContent ?? null,
      active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty ?? null,
      stored: window.localStorage.getItem("tarmac.difficulty"),
    }));
    check(
      "difficulty toggle moderate",
      moderate.badge === "MODERATE" &&
        moderate.active === "moderate" &&
        moderate.stored === "moderate",
      JSON.stringify(moderate)
    );
    await page.click('#mode-toggle [data-mode="race"]');
    await page.waitForFunction(
      () =>
        document.getElementById("mode-badge")?.textContent === "RACE" &&
        document.getElementById("start-label")?.textContent === "START RACE",
      null,
      { timeout: 5000 }
    );
  } else {
    await page.waitForFunction(
      () =>
        document.getElementById("mode-badge")?.textContent === "PRACTICE" &&
        document.getElementById("start-label")?.textContent === "START ENGINE",
      null,
      { timeout: 5000 }
    );
  }
  await page.click("#start-button");
  // The countdown runs in real frames with dt clamped to 0.1 s, so a software
  // WebGL renderer drawing all twelve official models (~1 fps) needs close to
  // a minute of wall-clock time for the 4.6 s start sequence.
  await page.waitForFunction(
    () =>
      document.getElementById("overlay")?.classList.contains("hidden") &&
      document.getElementById("start-lights")?.classList.contains("go"),
    null,
    { timeout: 240000 }
  );
  await page.evaluate(
    () =>
      new Promise((resolveFrame) =>
        requestAnimationFrame(() => requestAnimationFrame(resolveFrame))
      )
  );
  await page.waitForTimeout(250);
  const startShot = await page.screenshot({ type: "png" });

  let driveError = null;
  let driveShot = null;
  await page.keyboard.down("w");
  try {
    await page.waitForFunction(
      () => Number(document.getElementById("speed")?.textContent ?? "0") > 5,
      null,
      { timeout: 60000 }
    );
    await page.waitForTimeout(400);
    driveShot = await page.screenshot({ type: "png" });
  } catch (error) {
    driveError = error.message;
    driveShot = await page.screenshot({ type: "png" });
  } finally {
    await page.keyboard.up("w").catch(() => {});
  }
  if (driveError) summary.failures.push(`race throttle: ${driveError}`);

  const state = await page.evaluate(() => {
    const canvas = document.querySelector("#app canvas");
    let glLost = null;
    if (canvas) {
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (gl) glLost = gl.isContextLost();
    }
    return {
      speed: Number(document.getElementById("speed")?.textContent ?? "0"),
      gear: document.getElementById("gear")?.textContent ?? null,
      modeBadge: document.getElementById("mode-badge")?.textContent ?? null,
      overlayHidden: document.getElementById("overlay")?.classList.contains("hidden") ?? null,
      menuHidden: document.getElementById("menu-view")?.hidden ?? null,
      pauseHidden: document.getElementById("pause-view")?.hidden ?? null,
      resultsHidden: document.getElementById("results")?.hidden ?? null,
      trackLabel: document.getElementById("track-label")?.textContent ?? null,
      difficultyBadge: document.getElementById("difficulty-badge")?.textContent ?? null,
      difficultyHidden: document.getElementById("difficulty-badge")?.hidden ?? null,
      difficultyDisabled: Array.from(
        document.querySelectorAll("#difficulty-toggle button")
      ).every((button) => button.disabled),
      difficultyButtons: document.querySelectorAll("#difficulty-toggle button").length,
      position: document.getElementById("position")?.textContent ?? null,
      positionHidden: document.getElementById("position")?.hidden ?? null,
      glLost,
    };
  });
  return { state, startShot, driveShot };
}

async function analyzePixels(page, pngBuffer) {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const width = 160;
    const height = 100;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const luminance = new Float32Array(width * height);
    const colors = new Set();
    for (let index = 0, pixel = 0; index < data.length; index += 4, pixel += 1) {
      const red = data[index];
      const green = data[index + 1];
      const blue = data[index + 2];
      luminance[pixel] = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      colors.add(((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4));
    }
    const region = (startX, startY, endX, endY) => {
      let sum = 0;
      let nonBlack = 0;
      let bright = 0;
      let count = 0;
      for (let y = startY; y < endY; y += 1) {
        for (let x = startX; x < endX; x += 1) {
          const value = luminance[y * width + x];
          sum += value;
          if (value > 12) nonBlack += 1;
          if (value > 40) bright += 1;
          count += 1;
        }
      }
      const mean = sum / count;
      let variance = 0;
      for (let y = startY; y < endY; y += 1) {
        for (let x = startX; x < endX; x += 1) {
          const delta = luminance[y * width + x] - mean;
          variance += delta * delta;
        }
      }
      return {
        mean: Number(mean.toFixed(2)),
        std: Number(Math.sqrt(variance / count).toFixed(2)),
        nonBlack: Number((nonBlack / count).toFixed(3)),
        bright: Number((bright / count).toFixed(3)),
      };
    };
    return {
      size: [image.naturalWidth, image.naturalHeight],
      colors: colors.size,
      full: region(0, 0, width, height),
      center: region(
        Math.round(width * 0.2),
        Math.round(height * 0.2),
        Math.round(width * 0.8),
        Math.round(height * 0.8)
      ),
    };
  }, pngBuffer.toString("base64"));
}

function isRendered(stats, minimum) {
  return (
    stats.center.mean >= minimum.mean &&
    stats.center.std >= minimum.std &&
    stats.center.nonBlack >= minimum.nonBlack &&
    stats.colors >= minimum.colors
  );
}

function pixelDetail(stats) {
  return `center=${JSON.stringify(stats.center)} colors=${stats.colors}`;
}

function check(name, condition, detail) {
  if (!condition) summary.failures.push(detail ? `${name}: ${detail}` : name);
}

async function saveShot(filename, buffer) {
  await mkdir(shotsDir, { recursive: true });
  await writeFile(join(shotsDir, filename), buffer);
}

function collectRuntimeErrors() {
  return [
    ...summary.consoleErrors.map((text) => `console: ${text}`),
    ...summary.consoleWarnings.map((text) => `warning: ${text}`),
    ...summary.pageErrors.map((text) => `pageerror: ${text}`),
    ...summary.requestFailures.map((text) => `requestfailed: ${text}`),
    ...summary.httpErrors.map((text) => `http: ${text}`),
    ...summary.offBaseRequests.map((text) => `off-base: ${text}`),
  ];
}

try {
  await main();
} catch (error) {
  summary.failures.push(error?.stack ?? error?.message ?? String(error));
} finally {
  const runtimeErrors = collectRuntimeErrors();
  summary.errors = [...summary.failures, ...runtimeErrors];
  summary.ok =
    summary.errors.length === 0 &&
    summary.cars.length === OFFICIAL_CARS.length &&
    summary.cars.every((car) => car.ok);

  if (browser) await browser.close().catch(() => {});
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolveClose) => server.close(() => resolveClose()));
  }
  await rm(workRoot, { recursive: true, force: true }).catch(() => {});
}

console.log(JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);
