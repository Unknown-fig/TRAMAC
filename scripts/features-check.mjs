import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import {
  challengeFor,
  challengeFromSearch,
  describeTune,
  shareUrlFor,
} from "../src/challenge.js";
import {
  decodeGhost,
  deltaAtDistance,
  encodeGhost,
  formatDelta,
  medalFor,
  medalTargets,
  nextMedalFor,
  rankStandings,
} from "../src/lap-data.js";
import { createReplayBuffer } from "../src/replay.js";

const failures = [];
const results = {};
function check(name, value, detail) {
  results[name] = Boolean(value);
  if (!value) failures.push(detail ?? name);
}

// ---------------------------------------------------------------- pure data

const pools = { layouts: ["gp", "club"], cars: ["f26", "lmdh"] };
const dailyA = challengeFor("daily", "2026-12-14", pools);
const dailyB = challengeFor("daily", "2026-12-14", pools);
check(
  "challengeDeterministic",
  JSON.stringify(dailyA) === JSON.stringify(dailyB) &&
    dailyA.id === "daily-2026-12-14" &&
    dailyA.laps === 3 &&
    dailyA.layoutId &&
    dailyA.carId
);
check(
  "challengeSeeded",
  challengeFor("daily", "2026-12-15", pools).id !== dailyA.id &&
    challengeFor("weekly", "2026-W51", pools).kind === "weekly"
);
check(
  "challengeTune",
  describeTune(dailyA.tune).includes("PWR") &&
    dailyA.tune.power >= 0.8 &&
    dailyA.tune.power <= 1.3
);
const shareUrl = shareUrlFor(
  { href: "https://example.com/tarmac/?daily=2026-12-01#card" },
  dailyA
);
check(
  "challengeShareUrl",
  shareUrl.includes("daily=2026-12-14") &&
    !shareUrl.includes("2026-12-01") &&
    !shareUrl.includes("#card")
);
check(
  "challengeSearch",
  challengeFromSearch("?daily=2026-12-14", pools)?.id === dailyA.id &&
    challengeFromSearch("?weekly=2026-W51", pools)?.id === "weekly-2026-W51" &&
    challengeFromSearch("", pools) === null
);

const targets = medalTargets(80);
check(
  "medalTargets",
  targets.gold < targets.silver &&
    targets.silver < targets.bronze &&
    medalFor(80, targets) === "gold" &&
    medalFor(85, targets) === "silver" &&
    medalFor(95, targets) === "bronze" &&
    medalFor(120, targets) === null &&
    nextMedalFor(null, targets) === "gold" &&
    nextMedalFor(85, targets) === "gold" &&
    nextMedalFor(95, targets) === "silver" &&
    formatDelta(-1.234) === "-1.234"
);

const ghostSamples = [
  [0, 0, 1, 2, 0],
  [1, 20, 3, 4, 0.1],
  [2, 40, 5, 6, 0.2],
  [3, 60, 7, 8, 0.3],
];
const ghost = decodeGhost(encodeGhost({ time: 3, carId: "f26", layoutId: "gp", samples: ghostSamples }));
check(
  "ghostRoundTrip",
  ghost?.time === 3 &&
    ghost.samples.length === 4 &&
    Math.abs(deltaAtDistance(ghost.samples, 20, 1.5) - 0.5) < 1e-6 &&
    deltaAtDistance(ghost.samples, 999, 1.5) === 1.5 - 3
);
check("ghostRejectsBadPayload", decodeGhost("not json") === null && decodeGhost("{\"v\":1}") === null);

const replay = createReplayBuffer({ hz: 10, limit: 5 });
for (let i = 0; i < 6; i += 1) {
  replay.record(0.1, { x: i, y: 0, z: 0, heading: 0, speed: 30 });
}
const pose = replay.poseAt(0.25);
check(
  "replayInterpolation",
  replay.frames.length >= 5 &&
    replay.duration > 0.4 &&
    pose &&
    pose.x > 1 &&
    pose.x < 3 &&
    replay.poseAt(999).x === replay.frames.at(-1).x
);

const standings = rankStandings([
  { name: "B", distance: 90, finishTime: null },
  { name: "A", distance: 80, finishTime: null },
  { name: "C", distance: 100, finishTime: 12.5 },
  { name: "D", distance: 100, finishTime: 11.9 },
]);
check(
  "standings",
  standings.map((entry) => entry.name).join(",") === "D,C,B,A"
);

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
const requiredIds = [
  "mode-badge",
  "lap-total",
  "position",
  "delta-label",
  "medals",
  "mode-toggle",
  "challenges-button",
  "challenge-modal",
  "challenge-grid",
  "pause-replay",
  "pause-photo",
  "results",
  "results-stats",
  "results-list",
  "results-again",
  "results-garage",
  "results-card-button",
  "results-copy-button",
  "replay-ui",
  "replay-scrub",
  "photo-ui",
  "photo-shot",
  "share-modal",
  "share-canvas",
];
check(
  "markup",
  requiredIds.every((id) => html.includes(`id="${id}"`)) &&
    html.includes('data-medal="gold"') &&
    html.includes('data-mode="race"')
);
check(
  "styles",
  [".medals", ".challenge-grid", ".results-card", ".replay-bar", ".photo-toolbar", ".share-card"].every(
    (selector) => css.includes(selector)
  )
);

// ---------------------------------------------------------------- browser

const executablePath = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].find((path) => existsSync(path));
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
page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));

try {
  await page.goto("http://localhost:5173/", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page.waitForTimeout(700);

  const boot = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    garageMode: window.__tarmac.garageMode,
    targets: window.__tarmac.medals.targets,
    medals: Array.from(document.querySelectorAll("#medals [data-medal]")).map((row) => ({
      medal: row.dataset.medal,
      time: row.querySelector("b")?.textContent,
    })),
    badge: document.getElementById("mode-badge").textContent,
    label: document.getElementById("start-label").textContent,
    daily: window.__tarmac.daily(),
    weekly: window.__tarmac.weekly(),
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
  }));
  check(
    "bootHotlap",
    boot.mode === "hotlap" &&
      boot.garageMode === "hotlap" &&
      boot.badge === "PRACTICE" &&
      boot.label === "START ENGINE" &&
      boot.medals.length === 3 &&
      boot.medals.every((row) => /^\d:\d{2}\.\d{3}$/.test(row.time ?? ""))
  );
  check(
    "bootTargets",
    boot.targets.gold < boot.targets.silver &&
      boot.targets.silver < boot.targets.bronze &&
      boot.daily.id.startsWith("daily-") &&
      boot.weekly.id.startsWith("weekly-")
  );

  await page.click('#mode-toggle [data-mode="race"]');
  const raceMode = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    label: document.getElementById("start-label").textContent,
    stored: window.localStorage.getItem("tarmac.mode"),
    active: document.querySelector('#mode-toggle [data-mode="race"]').classList.contains("active"),
  }));
  check(
    "modeToggle",
    raceMode.mode === "race" &&
      raceMode.label === "START RACE" &&
      raceMode.stored === "race" &&
      raceMode.active
  );
  await page.click('#mode-toggle [data-mode="hotlap"]');

  const beforeChallenge = await page.evaluate(() => ({
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
  }));

  await page.click("#challenges-button");
  await page.waitForSelector("#challenge-modal:not([hidden])");
  const challengeSheet = await page.evaluate(() => ({
    tiles: document.querySelectorAll(".challenge-tile").length,
    dailyKind: document.querySelector(".challenge-tile.daily .challenge-kind")?.textContent,
    tune: document.querySelector(".challenge-tile.daily .challenge-tune")?.textContent,
    targets: document.querySelectorAll(".challenge-tile.daily .tier").length,
    startButtons: document.querySelectorAll(".challenge-tile .challenge-start").length,
  }));
  check(
    "challengeSheet",
    challengeSheet.tiles >= 2 &&
      challengeSheet.dailyKind === "daily" &&
      challengeSheet.targets === 3 &&
      challengeSheet.startButtons >= 2 &&
      challengeSheet.tune.includes("PWR")
  );

  await page.click(".challenge-tile.daily .challenge-start");
  await page.waitForFunction(() => window.__tarmac.snapshot().mode === "challenge", null, {
    timeout: 15000,
  });
  const challengeState = await page.evaluate(() => ({
    snapshot: window.__tarmac.snapshot(),
    challenge: window.__tarmac.challenge,
    modalHidden: document.getElementById("challenge-modal").hidden,
    badge: document.getElementById("mode-badge").textContent,
    label: document.getElementById("start-label").textContent,
    storedMode: window.localStorage.getItem("tarmac.mode"),
  }));
  check(
    "challengeStart",
    challengeState.challenge &&
      challengeState.snapshot.mode === "challenge" &&
      challengeState.snapshot.layout === challengeState.challenge.layoutId &&
      challengeState.snapshot.car === challengeState.challenge.carId &&
      challengeState.modalHidden &&
      challengeState.badge === "DAILY" &&
      challengeState.label === "START CHALLENGE" &&
      challengeState.storedMode === "hotlap"
  );

  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.keyboard.down("w");
  await page.waitForTimeout(1800);
  await page.keyboard.up("w");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__tarmac.snapshot().paused, null, { timeout: 15000 });

  await page.click("#pause-replay");
  await page.waitForFunction(() => window.__tarmac.replayActive, null, { timeout: 10000 });
  const replayOpen = await page.evaluate(() => ({
    info: window.__tarmac.replayInfo,
    visible: !document.getElementById("replay-ui").hidden,
    camera: document.getElementById("replay-camera").textContent,
  }));
  check(
    "replayOpen",
    replayOpen.info.frames >= 2 &&
      replayOpen.info.duration > 0 &&
      replayOpen.visible &&
      replayOpen.camera === "CHASE"
  );

  await page.click("#replay-camera");
  const replayCamera = await page.evaluate(() => ({
    button: document.getElementById("replay-camera").textContent,
  }));
  await page.evaluate(() => {
    const scrub = document.getElementById("replay-scrub");
    scrub.value = String(Number(scrub.max) / 2);
    scrub.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const replaySeek = await page.evaluate(() => window.__tarmac.replayInfo);
  check(
    "replayControls",
    replayCamera.button === "TV" &&
      replaySeek.clock > 0 &&
      replaySeek.clock < replaySeek.duration
  );
  await page.click("#replay-exit");
  const replayClosed = await page.evaluate(() => ({
    active: window.__tarmac.replayActive,
    pause: !document.getElementById("pause-view").hidden,
    hidden: document.getElementById("replay-ui").hidden,
  }));
  check("replayExit", !replayClosed.active && replayClosed.pause && replayClosed.hidden);

  await page.click("#pause-photo");
  await page.waitForFunction(() => window.__tarmac.photoActive, null, { timeout: 10000 });
  const photoOpen = await page.evaluate(() => ({
    visible: !document.getElementById("photo-ui").hidden,
    note: document.getElementById("photo-note").textContent,
  }));
  const photoDownload = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.click("#photo-shot");
  const photoFile = await photoDownload;
  const photoDone = await page.evaluate(() => ({
    active: window.__tarmac.photoActive,
    note: document.getElementById("photo-note").textContent,
  }));
  check(
    "photoMode",
    photoOpen.visible &&
      photoOpen.note.includes("ORBIT") &&
      photoDone.active &&
      photoDone.note === "PHOTO SAVED" &&
      photoFile?.suggestedFilename().startsWith("tarmac-")
  );
  await page.click("#photo-exit");
  await page.click("#quit-button");
  await page.waitForFunction(
    () => !window.__tarmac.snapshot().running && !document.getElementById("menu-view").hidden,
    null,
    { timeout: 15000 }
  );
  const challengeExit = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
    badge: document.getElementById("mode-badge").textContent,
  }));
  check(
    "challengeExit",
    challengeExit.mode === "hotlap" &&
      challengeExit.layout === beforeChallenge.layout &&
      challengeExit.car === beforeChallenge.car &&
      challengeExit.badge === "PRACTICE"
  );

  await page.click('#mode-toggle [data-mode="race"]');
  await page.click("#start-button");
  await page.waitForFunction(
    () => window.__tarmac.snapshot().running && window.__tarmac.snapshot().mode === "race",
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.waitForTimeout(400);
  const raceHud = await page.evaluate(() => ({
    rivals: window.__tarmac.rivalEntries.length,
    position: document.getElementById("position").textContent,
    hidden: document.getElementById("position").hidden,
    lapTotal: document.getElementById("lap-total").textContent,
    badge: document.getElementById("mode-badge").textContent,
  }));
  check(
    "raceGrid",
    raceHud.rivals === 5 &&
      /^P\d \/ 6$/.test(raceHud.position) &&
      !raceHud.hidden &&
      raceHud.badge === "RACE" &&
      raceHud.lapTotal.includes("3")
  );

  await page.evaluate(() => window.__tarmac.finishRace());
  await page.waitForFunction(() => window.__tarmac.resultsVisible, null, { timeout: 15000 });
  const raceResult = await page.evaluate(() => ({
    title: document.getElementById("results-title").textContent,
    rows: document.querySelectorAll("#results-list .result-row").length,
    playerRows: document.querySelectorAll("#results-list .result-row.player").length,
    stats: document.querySelectorAll("#results-stats .result-stat").length,
    shareHidden: document.getElementById("results-share-row").hidden,
  }));
  check(
    "raceResults",
    /^P[1-6]$/.test(raceResult.title) &&
      raceResult.rows === 6 &&
      raceResult.playerRows === 1 &&
      raceResult.stats === 4 &&
      !raceResult.shareHidden
  );

  await page.click("#results-card-button");
  await page.waitForSelector("#share-modal:not([hidden])");
  const card = await page.evaluate(() => {
    const canvas = document.getElementById("share-canvas");
    const pixel = canvas.getContext("2d").getImageData(2, 2, 1, 1).data;
    return {
      width: canvas.width,
      height: canvas.height,
      alpha: pixel[3],
      data: canvas.toDataURL("image/png").length,
    };
  });
  const shareDownload = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.click("#share-download");
  const shareFile = await shareDownload;
  check(
    "shareCard",
    card.width === 1200 &&
      card.height === 630 &&
      card.alpha === 255 &&
      card.data > 5000 &&
      shareFile?.suggestedFilename().endsWith(".png")
  );
  await page.click("#share-close");
  await page.click("#results-garage");
  await page.waitForFunction(() => !document.getElementById("menu-view").hidden, null, {
    timeout: 15000,
  });

  // Ghost + medal round trip in hotlap.
  await page.click('#mode-toggle [data-mode="hotlap"]');
  const syntheticTime = await page.evaluate(() => {
    const t = window.__tarmac.track;
    const car = window.__tarmac.snapshot().car;
    const n = 120;
    const samples = [];
    for (let i = 0; i <= n; i += 1) {
      const index = Math.min(t.segments - 1, Math.round((t.segments * i) / n));
      const point = t.points[index];
      const tangent = t.tangents[index];
      samples.push([
        Number((i * 0.7).toFixed(3)),
        Number(((t.length * i) / n).toFixed(1)),
        point.x,
        point.z,
        Math.atan2(tangent.x, tangent.z),
      ]);
    }
    window.localStorage.setItem(
      `tarmac.ghost.hotlap.${t.id}.${car}`,
      JSON.stringify({ v: 1, time: n * 0.7, car, layout: t.id, samples })
    );
    return n * 0.7;
  });
  await page.click("#start-button");
  await page.waitForFunction(() => window.__tarmac.snapshot().running, null, { timeout: 15000 });
  const ghostLoaded = await page.evaluate(() => window.__tarmac.ghostInfo);
  check(
    "ghostLoaded",
    ghostLoaded &&
      Math.abs(ghostLoaded.time - syntheticTime) < 0.01 &&
      ghostLoaded.samples === 121
  );

  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.__tarmac.snapshot().progress > 12, null, {
    timeout: 90000,
  });
  const ghostLive = await page.evaluate(() => ({
    visible: window.__tarmac.ghostVisible,
    label: document.getElementById("delta-label").textContent,
    delta: document.getElementById("delta").textContent,
  }));
  await page.keyboard.up("w");
  check(
    "liveDelta",
    ghostLive.visible && ghostLive.label === "LIVE" && /^[+-]\d+\.\d{3}$/.test(ghostLive.delta)
  );

  await page.evaluate(() => window.__tarmac.armLap());
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.__tarmac.snapshot().lap === 2, null, { timeout: 60000 });
  await page.keyboard.up("w");
  const medalState = await page.evaluate(() => ({
    earned: window.__tarmac.medals.earned,
    row: document.querySelector('#medals [data-medal="gold"]').classList.contains("earned"),
    stored: window.localStorage.getItem(`tarmac.medals.${window.__tarmac.track.id}`),
  }));
  check(
    "medalSaved",
    medalState.earned === "gold" && medalState.row && medalState.stored === "gold"
  );

  // Shared challenge link boots straight into the fixed event.
  const sharedDailyKey = await page.evaluate(() => window.__tarmac.daily().key);
  await page.goto(`http://localhost:5173/?daily=${sharedDailyKey}`, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__tarmac?.snapshot().mode === "challenge",
    null,
    { timeout: 30000 }
  );
  const shared = await page.evaluate(() => {
    const daily = window.__tarmac.daily();
    return {
      id: window.__tarmac.challenge?.id,
      layout: window.__tarmac.snapshot().layout,
      car: window.__tarmac.snapshot().car,
      expectedId: daily.id,
      expectedLayout: daily.layoutId,
      expectedCar: daily.carId,
      storedMode: window.localStorage.getItem("tarmac.mode"),
    };
  });
  check(
    "sharedChallenge",
    shared.id === `daily-${sharedDailyKey}` &&
      shared.id === shared.expectedId &&
      shared.layout === shared.expectedLayout &&
      shared.car === shared.expectedCar &&
      shared.storedMode === "hotlap"
  );
} catch (error) {
  failures.push(`script: ${error.stack ?? error.message}`);
}

const ok = failures.length === 0 && errors.length === 0;
console.log(
  JSON.stringify(
    {
      ok,
      results,
      failures,
      errors,
    },
    null,
    2
  )
);
await browser.close();
process.exit(ok ? 0 : 1);
