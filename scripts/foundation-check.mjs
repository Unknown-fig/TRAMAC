// Self-hosted Phase 1 foundation regression suite. Every scenario boots a real
// game page against ephemeral Vite and relay servers with a throwaway browser
// context, so developer servers on fixed ports are never touched.
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { launchChromium } from "./browser.mjs";
import {
  applyPageConfig,
  attachErrorCollector,
  startRelay,
  startViteDevServer,
} from "./test-harness.mjs";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const VIEWPORT = { width: 1440, height: 900 };
const BASE_MESSAGE =
  "WebGL could not start in this browser. Hardware acceleration may be turned off or the graphics driver may be unavailable.";
const QUERY_STAT_KEYS = [
  "calls",
  "localScans",
  "fullScans",
  "fallbackScans",
  "coldFallbacks",
  "boundaryFallbacks",
  "distanceFallbacks",
  "fullWindowScans",
  "hint",
];

let baseUrl = "";
let browser = null;
let relay = null;
let viteServer = null;

const results = [];
const failures = [];

function check(name, passed, detail = "") {
  const ok = Boolean(passed);
  const text = ok ? "" : String(detail || "");
  results.push({ name, passed: ok, detail: text });
  if (!ok) failures.push(text ? `${name}: ${text}` : name);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${text ? ` — ${text}` : ""}`);
}

function checkCollector(name, collector) {
  const unexpected = collector.unexpected().map((entry) => `${entry.kind}: ${entry.text}`);
  check(
    `${name}: no unexpected browser errors`,
    unexpected.length === 0,
    unexpected.join(" | ")
  );
}

function validQueryStats(entry, { allowNullHint = false } = {}) {
  if (!entry || typeof entry !== "object") return false;
  if (!isDeepStrictEqual(Object.keys(entry).sort(), QUERY_STAT_KEYS.slice().sort())) {
    return false;
  }
  for (const key of QUERY_STAT_KEYS) {
    if (key === "hint") continue;
    const value = entry[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return false;
  }
  if (entry.hint === null) return allowNullHint;
  return Number.isInteger(entry.hint) && entry.hint >= 0;
}

async function runScenario(name, fn) {
  let error = null;
  try {
    await fn();
  } catch (caught) {
    error = caught;
  }
  check(
    `${name}: scenario completed`,
    !error,
    error ? error.stack ?? String(error) : ""
  );
  if (browser) {
    const open = browser.contexts().length;
    check(`${name}: browser contexts closed`, open === 0, `open contexts: ${open}`);
  }
}

async function openTestPage({ init, configure } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT });
  try {
    await applyPageConfig(context, {
      relayPort: relay.port,
      relayHttpsPort: relay.httpsPort,
    });
    if (init) await context.addInitScript(init);
    const options = (await configure?.(context)) ?? {};
    const page = await context.newPage();
    const collector = attachErrorCollector(page, { allow: options.allow });
    return { context, page, collector };
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
}

async function withTestPage(name, options, fn) {
  const { context, page, collector } = await openTestPage(options);
  let thrown = null;
  try {
    await fn({ context, page, collector });
  } catch (error) {
    thrown = error;
  }
  await context.close().catch(() => {});
  checkCollector(name, collector);
  if (thrown) throw thrown;
}

async function waitForReady(page) {
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 45000 });
  await page.waitForFunction(() => window.__tarmac.modelReady === true, null, {
    timeout: 60000,
    polling: 100,
  });
  await page.waitForTimeout(450);
}

async function gotoGame(page) {
  await page.goto(baseUrl, { waitUntil: "load" });
  await waitForReady(page);
}

async function blurActive(page) {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active && active !== document.body && typeof active.blur === "function") {
      active.blur();
    }
  });
}

// ------------------------------------------------------- 1. focus / hotkeys

async function readFocusState(page) {
  return page.evaluate(() => {
    const t = window.__tarmac;
    const snap = t.snapshot();
    const controls = t.controls;
    const byId = (id) => document.getElementById(id);
    const hiddenModals = {};
    for (const id of [
      "controls-modal",
      "credits-modal",
      "challenge-modal",
      "career-modal",
      "share-modal",
      "results",
    ]) {
      hiddenModals[id] = byId(id).hidden;
    }
    return {
      running: snap.running,
      paused: snap.paused,
      countdown: snap.countdown,
      cameraMode: snap.cameraMode,
      layout: snap.layout,
      car: snap.car,
      lap: snap.lap,
      progress: snap.progress,
      raceClock: snap.raceClock,
      difficulty: snap.difficulty,
      mode: snap.mode,
      muted: t.muted,
      volume: t.volume,
      replayActive: t.replayActive,
      photoActive: t.photoActive,
      resultsVisible: t.resultsVisible,
      muteLabel: byId("mute-button").textContent,
      bodyClass: document.body.className,
      overlayHidden: byId("overlay").classList.contains("hidden"),
      pauseHidden: byId("pause-view").hidden,
      menuHidden: byId("menu-view").hidden,
      keyboard: { ...controls.keyboard },
      merged: {
        throttle: controls.merged.throttle,
        steer: controls.merged.steer,
        brake: controls.merged.brake,
        handbrake: controls.merged.handbrake,
      },
      hiddenModals,
    };
  });
}

async function scenarioFocus() {
  await withTestPage("focus", {}, async ({ page }) => {
    await gotoGame(page);
    const idle = await readFocusState(page);
    check(
      "focus: garage boots idle with clean input and hidden modals",
      idle.running === false &&
        idle.paused === false &&
        idle.cameraMode === "chase" &&
        idle.keyboard.throttle === 0 &&
        idle.keyboard.steer === 0 &&
        idle.keyboard.brake === 0 &&
        idle.keyboard.handbrake === false &&
        idle.merged.throttle === 0 &&
        idle.merged.steer === 0 &&
        idle.merged.brake === 0 &&
        idle.merged.handbrake === false &&
        Object.values(idle.hiddenModals).every(Boolean),
      JSON.stringify(idle)
    );

    // Typing a name exercises W/A/S/D/R/V/P/Q/Space/Enter while a guarded
    // input owns focus; none of those keys may drive or fire a hotkey.
    await page.click('.config-tab[data-tab="driver"]');
    await page.click("#driver-name");
    await page.fill("#driver-name", "");
    await page.keyboard.type("wasd");
    await page.keyboard.press("Space");
    await page.keyboard.type("rpv");
    await page.keyboard.press("Enter");
    const typed = await page.evaluate(() => ({
      value: document.getElementById("driver-name").value,
      snapshotName: window.__tarmac.snapshot().driver.name,
      hookName: window.__tarmac.driver.name,
      stored: window.localStorage.getItem("tarmac.driver"),
    }));
    check(
      "focus: typing WASD RPV Space Enter in driver name edits only the profile",
      typed.value === "WASD RPV" &&
        typed.snapshotName === "WASD RPV" &&
        typed.hookName === "WASD RPV" &&
        /"name":"WASD RPV"/.test(typed.stored ?? ""),
      JSON.stringify(typed)
    );
    const afterTyping = await readFocusState(page);
    check(
      "focus: drive keys and hotkeys are ignored while typing in a guarded input",
      isDeepStrictEqual(idle, afterTyping),
      JSON.stringify({ idle, afterTyping })
    );

    // Controls modal: native keyboard interaction for range, checkbox and
    // select, then Escape close from inside the range input.
    await page.click("#controls-button");
    await page.waitForFunction(
      () => document.getElementById("controls-modal").hidden === false,
      null,
      { timeout: 5000 }
    );
    await page.focus("#controls-deadzone");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      () => window.__tarmac.input.getSettings().deadzone === 0.07,
      null,
      { timeout: 5000 }
    );
    const deadzone = await page.evaluate(() => ({
      value: document.getElementById("controls-deadzone").value,
      output: document.getElementById("controls-deadzone-value").textContent,
      deadzone: window.__tarmac.input.getSettings().deadzone,
    }));
    check(
      "focus: range input receives ArrowRight inside controls modal",
      deadzone.value === "7" && deadzone.output === "7%" && deadzone.deadzone === 0.07,
      JSON.stringify(deadzone)
    );

    await page.focus("#steer-invert");
    await page.keyboard.press("Space");
    await page.waitForFunction(
      () => window.__tarmac.input.getSettings().steerInvert === true,
      null,
      { timeout: 5000 }
    );
    const invert = await page.evaluate(() => ({
      checked: document.getElementById("steer-invert").checked,
      steerInvert: window.__tarmac.input.getSettings().steerInvert,
    }));
    check(
      "focus: checkbox receives Space inside controls modal",
      invert.checked === true && invert.steerInvert === true,
      JSON.stringify(invert)
    );

    await page.focus("#steer-axis");
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(
      () => window.__tarmac.input.getSettings().steerAxis === "0",
      null,
      { timeout: 5000 }
    );
    const axis = await page.evaluate(() => ({
      value: document.getElementById("steer-axis").value,
      steerAxis: window.__tarmac.input.getSettings().steerAxis,
    }));
    check(
      "focus: select receives ArrowDown inside controls modal",
      axis.value === "0" && axis.steerAxis === "0",
      JSON.stringify(axis)
    );

    await page.focus("#controls-deadzone");
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.getElementById("controls-modal").hidden === true,
      null,
      { timeout: 5000 }
    );
    const closedByEscape = await page.evaluate(() => {
      const snap = window.__tarmac.snapshot();
      return {
        modalHidden: document.getElementById("controls-modal").hidden,
        running: snap.running,
        paused: snap.paused,
        pauseHidden: document.getElementById("pause-view").hidden,
      };
    });
    check(
      "focus: Escape from controls range closes the modal without pausing",
      closedByEscape.modalHidden &&
        !closedByEscape.running &&
        !closedByEscape.paused &&
        closedByEscape.pauseHidden,
      JSON.stringify(closedByEscape)
    );

    await page.click("#controls-button");
    await page.waitForFunction(
      () => document.getElementById("controls-modal").hidden === false,
      null,
      { timeout: 5000 }
    );
    await page.focus("#controls-close");
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => document.getElementById("controls-modal").hidden === true,
      null,
      { timeout: 5000 }
    );
    const closedByEnter = await page.evaluate(() => {
      const snap = window.__tarmac.snapshot();
      return {
        modalHidden: document.getElementById("controls-modal").hidden,
        running: snap.running,
        paused: snap.paused,
      };
    });
    check(
      "focus: Enter activates the focused modal close button",
      closedByEnter.modalHidden && !closedByEnter.running && !closedByEnter.paused,
      JSON.stringify(closedByEnter)
    );

    const escapeModals = [
      ["credits", "#credits-button", "#credits-modal", "#credits-close"],
      ["challenge", "#challenges-button", "#challenge-modal", "#challenge-close"],
      ["career", "#career-button", "#career-modal", "#career-close"],
    ];
    for (const [label, openSelector, modalSelector, closeSelector] of escapeModals) {
      await page.click(openSelector);
      await page.waitForFunction(
        (selector) => document.querySelector(selector).hidden === false,
        modalSelector,
        { timeout: 5000 }
      );
      await page.focus(closeSelector);
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        (selector) => document.querySelector(selector).hidden === true,
        modalSelector,
        { timeout: 5000 }
      );
      const state = await page.evaluate((selector) => {
        const snap = window.__tarmac.snapshot();
        return {
          modalHidden: document.querySelector(selector).hidden,
          running: snap.running,
          paused: snap.paused,
        };
      }, modalSelector);
      check(
        `focus: Escape closes ${label} modal while focus is inside it`,
        state.modalHidden && !state.running && !state.paused,
        JSON.stringify(state)
      );
    }
    await blurActive(page);

    // Start a run from body focus and verify drive keys plus live hotkeys.
    await page.click("#start-button");
    await page.waitForFunction(() => window.__tarmac.snapshot().running === true, null, {
      timeout: 15000,
    });
    await page.evaluate(() => window.__tarmac.skipCountdown());
    await blurActive(page);
    await page.keyboard.down("w");
    await page.waitForFunction(
      () => {
        const t = window.__tarmac;
        const snap = t.snapshot();
        return t.controls.merged.throttle > 0 && snap.speed > 1 && snap.raceClock > 0.15;
      },
      null,
      { timeout: 45000, polling: 100 }
    );
    const driving = await page.evaluate(() => {
      const t = window.__tarmac;
      const snap = t.snapshot();
      return {
        speed: snap.speed,
        raceClock: snap.raceClock,
        throttle: t.controls.keyboard.throttle,
        mergedThrottle: t.controls.merged.throttle,
        activeId: document.activeElement?.id ?? "",
      };
    });
    check(
      "focus: W accelerates from body focus after starting a run",
      driving.throttle === 1 &&
        driving.mergedThrottle > 0 &&
        driving.speed > 1 &&
        driving.raceClock > 0.15 &&
        driving.activeId === "",
      JSON.stringify(driving)
    );

    // Focusing a guarded HUD button while W is held must clear held drive keys
    // without pausing the race.
    await page.focus("#hud-phone");
    const hijacked = await page.evaluate(() => {
      const t = window.__tarmac;
      return {
        activeId: document.activeElement?.id ?? "",
        keyboardThrottle: t.controls.keyboard.throttle,
        mergedThrottle: t.controls.merged.throttle,
        running: t.snapshot().running,
        paused: t.snapshot().paused,
      };
    });
    check(
      "focus: focusing the HUD phone button clears held drive keys without pausing",
      hijacked.activeId === "hud-phone" &&
        hijacked.keyboardThrottle === 0 &&
        hijacked.mergedThrottle === 0 &&
        hijacked.running === true &&
        hijacked.paused === false,
      JSON.stringify(hijacked)
    );
    await page.keyboard.up("w");

    await blurActive(page);
    await page.keyboard.down("w");
    await page.waitForFunction(() => window.__tarmac.controls.keyboard.throttle > 0, null, {
      timeout: 5000,
    });
    const afterBlurDown = await page.evaluate(() => ({
      throttle: window.__tarmac.controls.keyboard.throttle,
      activeTag: document.activeElement?.tagName ?? "",
    }));
    await page.keyboard.up("w");
    await page.waitForFunction(() => window.__tarmac.controls.keyboard.throttle === 0, null, {
      timeout: 5000,
    });
    const afterBlurUp = await page.evaluate(() => window.__tarmac.controls.keyboard.throttle);
    check(
      "focus: body focus resumes and releases keyboard throttle after blur",
      afterBlurDown.throttle === 1 && afterBlurDown.activeTag === "BODY" && afterBlurUp === 0,
      JSON.stringify({ afterBlurDown, afterBlurUp })
    );

    const cameraBefore = await page.evaluate(() => window.__tarmac.snapshot().cameraMode);
    await page.keyboard.press("c");
    await page.waitForFunction(
      (prev) => window.__tarmac.snapshot().cameraMode !== prev,
      cameraBefore,
      { timeout: 5000 }
    );
    const cameraAfter = await page.evaluate(() => window.__tarmac.snapshot().cameraMode);
    check(
      "focus: C cycles camera while driving with body focus",
      cameraAfter !== cameraBefore,
      JSON.stringify({ cameraBefore, cameraAfter })
    );

    await page.keyboard.press("m");
    await page.waitForFunction(() => window.__tarmac.muted === true, null, { timeout: 5000 });
    const mute = await page.evaluate(() => ({
      muted: window.__tarmac.muted,
      label: document.getElementById("mute-button").textContent,
    }));
    check(
      "focus: M toggles mute while driving with body focus",
      mute.muted === true && mute.label === "SOUND OFF",
      JSON.stringify(mute)
    );

    await page.waitForFunction(() => window.__tarmac.replayInfo.frames >= 2, null, {
      timeout: 30000,
      polling: 100,
    });
    await page.keyboard.press("v");
    await page.waitForFunction(
      () => window.__tarmac.replayActive === true && window.__tarmac.snapshot().paused === true,
      null,
      { timeout: 10000 }
    );
    const replayOpen = await page.evaluate(() => ({
      active: window.__tarmac.replayActive,
      paused: window.__tarmac.snapshot().paused,
      running: window.__tarmac.snapshot().running,
      replayHidden: document.getElementById("replay-ui").hidden,
      replayClass: document.body.classList.contains("replay"),
    }));
    check(
      "focus: V opens replay and pauses the run",
      replayOpen.active &&
        replayOpen.paused &&
        replayOpen.running &&
        replayOpen.replayHidden === false &&
        replayOpen.replayClass,
      JSON.stringify(replayOpen)
    );

    await page.focus("#replay-scrub");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__tarmac.replayActive === false, null, {
      timeout: 5000,
    });
    const replayExit = await page.evaluate(() => ({
      active: window.__tarmac.replayActive,
      paused: window.__tarmac.snapshot().paused,
      running: window.__tarmac.snapshot().running,
      replayHidden: document.getElementById("replay-ui").hidden,
      pauseHidden: document.getElementById("pause-view").hidden,
      overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
      racing: document.body.classList.contains("racing"),
    }));
    check(
      "focus: Escape from replay scrub returns to the pause menu",
      !replayExit.active &&
        replayExit.paused &&
        replayExit.running &&
        replayExit.replayHidden &&
        !replayExit.pauseHidden &&
        !replayExit.overlayHidden &&
        !replayExit.racing,
      JSON.stringify(replayExit)
    );

    await blurActive(page);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__tarmac.snapshot().paused === false, null, {
      timeout: 5000,
    });
    const resumed = await page.evaluate(() => ({
      running: window.__tarmac.snapshot().running,
      paused: window.__tarmac.snapshot().paused,
      pauseHidden: document.getElementById("pause-view").hidden,
      overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
      racing: document.body.classList.contains("racing"),
    }));
    check(
      "focus: Enter resumes from pause after body focus",
      resumed.running &&
        !resumed.paused &&
        resumed.pauseHidden &&
        resumed.overlayHidden &&
        resumed.racing,
      JSON.stringify(resumed)
    );

    await page.keyboard.press("p");
    await page.waitForFunction(
      () => window.__tarmac.photoActive === true && window.__tarmac.snapshot().paused === true,
      null,
      { timeout: 10000 }
    );
    const photoOpen = await page.evaluate(() => ({
      active: window.__tarmac.photoActive,
      paused: window.__tarmac.snapshot().paused,
      photoHidden: document.getElementById("photo-ui").hidden,
      photoClass: document.body.classList.contains("photo"),
    }));
    check(
      "focus: P opens photo mode and pauses",
      photoOpen.active &&
        photoOpen.paused &&
        photoOpen.photoHidden === false &&
        photoOpen.photoClass,
      JSON.stringify(photoOpen)
    );

    await page.focus("#photo-exit");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__tarmac.photoActive === false, null, {
      timeout: 5000,
    });
    const photoExit = await page.evaluate(() => ({
      active: window.__tarmac.photoActive,
      paused: window.__tarmac.snapshot().paused,
      photoHidden: document.getElementById("photo-ui").hidden,
      pauseHidden: document.getElementById("pause-view").hidden,
      overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
    }));
    check(
      "focus: Escape from photo exit button returns to pause",
      !photoExit.active &&
        photoExit.paused &&
        photoExit.photoHidden &&
        !photoExit.pauseHidden &&
        !photoExit.overlayHidden,
      JSON.stringify(photoExit)
    );

    await blurActive(page);
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => {
        const snap = window.__tarmac.snapshot();
        return snap.paused === false && snap.running === true;
      },
      null,
      { timeout: 5000 }
    );
    await page.waitForTimeout(100);
    await page.keyboard.press("q");
    await page.waitForTimeout(150);
    const qDriving = await page.evaluate(() => {
      const snap = window.__tarmac.snapshot();
      return {
        running: snap.running,
        paused: snap.paused,
        menuHidden: document.getElementById("menu-view").hidden,
      };
    });
    check(
      "focus: Q is ignored while actively driving",
      qDriving.running && !qDriving.paused && qDriving.menuHidden,
      JSON.stringify(qDriving)
    );

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__tarmac.snapshot().paused === true, null, {
      timeout: 5000,
    });
    const pausedByEscape = await page.evaluate(() => ({
      running: window.__tarmac.snapshot().running,
      paused: window.__tarmac.snapshot().paused,
      pauseHidden: document.getElementById("pause-view").hidden,
      overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
      racing: document.body.classList.contains("racing"),
    }));
    check(
      "focus: Escape while driving pauses and shows pause menu",
      pausedByEscape.running &&
        pausedByEscape.paused &&
        !pausedByEscape.pauseHidden &&
        !pausedByEscape.overlayHidden &&
        !pausedByEscape.racing,
      JSON.stringify(pausedByEscape)
    );

    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__tarmac.snapshot().paused === false, null, {
      timeout: 5000,
    });
    const resumedByEnter = await page.evaluate(() => ({
      paused: window.__tarmac.snapshot().paused,
      pauseHidden: document.getElementById("pause-view").hidden,
      overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
      racing: document.body.classList.contains("racing"),
    }));
    check(
      "focus: Enter on the pause menu resumes driving",
      resumedByEnter.paused === false &&
        resumedByEnter.pauseHidden &&
        resumedByEnter.overlayHidden &&
        resumedByEnter.racing,
      JSON.stringify(resumedByEnter)
    );

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__tarmac.snapshot().paused === true, null, {
      timeout: 5000,
    });
    await page.keyboard.press("q");
    await page.waitForFunction(
      () => {
        const snap = window.__tarmac.snapshot();
        return snap.running === false && snap.paused === false;
      },
      null,
      { timeout: 5000 }
    );
    const quit = await page.evaluate(() => {
      const snap = window.__tarmac.snapshot();
      return {
        running: snap.running,
        paused: snap.paused,
        menuHidden: document.getElementById("menu-view").hidden,
        pauseHidden: document.getElementById("pause-view").hidden,
        overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
        racing: document.body.classList.contains("racing"),
      };
    });
    check(
      "focus: Q from pause quits to the garage menu",
      !quit.running &&
        !quit.paused &&
        !quit.menuHidden &&
        quit.pauseHidden &&
        !quit.overlayHidden &&
        !quit.racing,
      JSON.stringify(quit)
    );
  });
}

// ------------------------------------------------------------ 2. persistence

async function scenarioPersistence() {
  // A: quota/security exceptions on writes and removes for tarmac.* keys.
  const quotaInit = () => {
    const proto = Storage.prototype;
    const originalSet = proto.setItem;
    const originalRemove = proto.removeItem;
    proto.setItem = function (key, value) {
      if (String(key).startsWith("tarmac.")) {
        throw new DOMException("Quota exceeded for test", "QuotaExceededError");
      }
      return originalSet.call(this, key, value);
    };
    proto.removeItem = function (key) {
      if (String(key).startsWith("tarmac.")) {
        throw new DOMException("Blocked for test", "SecurityError");
      }
      return originalRemove.call(this, key);
    };
  };
  await withTestPage("persistence-quota", { init: quotaInit }, async ({ page }) => {
    await gotoGame(page);
    const boot = await page.evaluate(() => ({
      health: window.__tarmac.persistenceHealth,
      bannerHidden: document.getElementById("storage-warning").hidden,
    }));
    check(
      "persistence: failed writes start with clean health and no banner",
      boot.health.available === true &&
        boot.health.failedWrites === 0 &&
        boot.health.failures === 0 &&
        boot.health.notified === false &&
        boot.health.dismissed === false &&
        boot.bannerHidden === true,
      JSON.stringify(boot)
    );

    await page.click("#mute-button");
    await page.waitForFunction(() => window.__tarmac.muted === true, null, { timeout: 5000 });
    const failedWrite = await page.evaluate(() => {
      const banner = document.getElementById("storage-warning");
      return {
        muted: window.__tarmac.muted,
        label: document.getElementById("mute-button").textContent,
        bannerHidden: banner.hidden,
        role: banner.getAttribute("role"),
        live: banner.getAttribute("aria-live"),
        atomic: banner.getAttribute("aria-atomic"),
        text: document.getElementById("storage-warning-text").textContent.trim(),
        health: window.__tarmac.persistenceHealth,
      };
    });
    check(
      "persistence: failed mute write updates UI, exposes health and shows banner",
      failedWrite.muted === true &&
        failedWrite.label === "SOUND OFF" &&
        failedWrite.bannerHidden === false &&
        failedWrite.role === "status" &&
        failedWrite.live === "polite" &&
        failedWrite.atomic === "true" &&
        failedWrite.text.length > 0 &&
        failedWrite.health.available === false &&
        failedWrite.health.failedWrites === 1 &&
        failedWrite.health.failures === 1 &&
        failedWrite.health.notified === true &&
        failedWrite.health.dismissed === false &&
        /QuotaExceededError/.test(failedWrite.health.lastError ?? ""),
      JSON.stringify(failedWrite)
    );

    await page.click("#storage-warning-dismiss");
    await page.waitForFunction(
      () => document.getElementById("storage-warning").hidden === true,
      null,
      { timeout: 5000 }
    );
    const dismissed = await page.evaluate(() => ({
      bannerHidden: document.getElementById("storage-warning").hidden,
      health: window.__tarmac.persistenceHealth,
    }));
    check(
      "persistence: dismiss hides banner and marks health dismissed",
      dismissed.bannerHidden === true &&
        dismissed.health.dismissed === true &&
        dismissed.health.notified === true,
      JSON.stringify(dismissed)
    );

    await page.click('#difficulty-toggle [data-difficulty="easy"]');
    await page.waitForFunction(() => window.__tarmac.snapshot().difficulty === "easy", null, {
      timeout: 5000,
    });
    const afterDismiss = await page.evaluate(() => {
      const button = document.querySelector('#difficulty-toggle [data-difficulty="easy"]');
      return {
        difficulty: window.__tarmac.snapshot().difficulty,
        pressed: button.getAttribute("aria-pressed"),
        bannerHidden: document.getElementById("storage-warning").hidden,
        health: window.__tarmac.persistenceHealth,
      };
    });
    check(
      "persistence: later failed write keeps dismissed banner hidden while health counts it",
      afterDismiss.difficulty === "easy" &&
        afterDismiss.pressed === "true" &&
        afterDismiss.bannerHidden === true &&
        afterDismiss.health.failedWrites === 2 &&
        afterDismiss.health.failures === 2 &&
        afterDismiss.health.dismissed === true &&
        afterDismiss.health.notified === true,
      JSON.stringify(afterDismiss)
    );

    const removed = await page.evaluate(async () => {
      const mod = await import("/src/persistence.js");
      const persistence = mod.getPersistence();
      const result = persistence.removeItem("tarmac.phone.room");
      return {
        result,
        health: persistence.getHealth(),
        bannerHidden: document.getElementById("storage-warning").hidden,
      };
    });
    check(
      "persistence: removed item failures are counted without re-showing a dismissed banner",
      removed.result.ok === false &&
        /SecurityError/.test(removed.result.error ?? "") &&
        removed.health.failedRemoves === 1 &&
        removed.health.failures === 3 &&
        removed.health.notified === true &&
        removed.bannerHidden === true,
      JSON.stringify(removed)
    );
  });

  // B: localStorage itself is unavailable from the first boot read.
  const blockedInit = () => {
    let blocked = false;
    try {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new DOMException("Storage is disabled for test", "SecurityError");
        },
      });
      blocked = true;
    } catch {
      blocked = false;
    }
    if (!blocked) {
      const fail = function () {
        throw new DOMException("Storage is disabled for test", "SecurityError");
      };
      Storage.prototype.getItem = fail;
      Storage.prototype.setItem = fail;
      Storage.prototype.removeItem = fail;
    }
  };
  await withTestPage("persistence-unavailable", { init: blockedInit }, async ({ page }) => {
    await gotoGame(page);
    const boot = await page.evaluate(() => ({
      health: window.__tarmac.persistenceHealth,
      bannerHidden: document.getElementById("storage-warning").hidden,
      difficulty: window.__tarmac.snapshot().difficulty,
      car: window.__tarmac.snapshot().car,
      layout: window.__tarmac.snapshot().layout,
    }));
    check(
      "persistence: unavailable storage at boot keeps defaults without showing the banner",
      boot.health.available === false &&
        boot.health.failedReads > 0 &&
        boot.health.failures === boot.health.failedReads &&
        boot.health.failedWrites === 0 &&
        boot.health.notified === false &&
        /SecurityError/.test(boot.health.lastError ?? "") &&
        boot.bannerHidden === true &&
        boot.difficulty === "moderate" &&
        typeof boot.car === "string" &&
        typeof boot.layout === "string",
      JSON.stringify(boot)
    );

    await page.click("#mute-button");
    await page.waitForFunction(() => window.__tarmac.muted === true, null, { timeout: 5000 });
    const after = await page.evaluate(() => ({
      muted: window.__tarmac.muted,
      label: document.getElementById("mute-button").textContent,
      bannerHidden: document.getElementById("storage-warning").hidden,
      health: window.__tarmac.persistenceHealth,
    }));
    check(
      "persistence: first failed write on unavailable storage shows the banner",
      after.muted === true &&
        after.label === "SOUND OFF" &&
        after.bannerHidden === false &&
        after.health.failedWrites > 0 &&
        after.health.failures ===
          after.health.failedReads + after.health.failedWrites + after.health.failedRemoves,
      JSON.stringify(after)
    );
  });

  // C: normal writes round-trip through reload with the existing storage format.
  await withTestPage("persistence-roundtrip", {}, async ({ page }) => {
    await gotoGame(page);
    await page.click('#difficulty-toggle [data-difficulty="easy"]');
    await page.click("#mute-button");
    await page.click('.config-tab[data-tab="driver"]');
    await page.fill("#driver-name", "ACE");
    await page.waitForFunction(() => window.__tarmac.driver.name === "ACE", null, {
      timeout: 5000,
    });
    const readStored = () =>
      page.evaluate(() => ({
        raw: {
          difficulty: window.localStorage.getItem("tarmac.difficulty"),
          muted: window.localStorage.getItem("tarmac.muted"),
          driver: window.localStorage.getItem("tarmac.driver"),
          helmet: window.localStorage.getItem("tarmac.helmet"),
        },
        snapshot: {
          difficulty: window.__tarmac.snapshot().difficulty,
          muted: window.__tarmac.muted,
          driverName: window.__tarmac.snapshot().driver.name,
          hookDriverName: window.__tarmac.driver.name,
        },
        muteLabel: document.getElementById("mute-button").textContent,
        driverValue: document.getElementById("driver-name").value,
        bannerHidden: document.getElementById("storage-warning").hidden,
        health: window.__tarmac.persistenceHealth,
      }));
    const saved = await readStored();
    check(
      "persistence: settings persist with existing tarmac.* keys and formats",
      saved.raw.difficulty === "easy" &&
        saved.raw.muted === "1" &&
        saved.raw.driver.includes('"name":"ACE"') &&
        JSON.parse(saved.raw.driver ?? "{}").name === "ACE" &&
        JSON.parse(saved.raw.helmet ?? "{}").pattern ===
          JSON.parse(saved.raw.driver ?? "{}").helmet?.pattern &&
        saved.snapshot.difficulty === "easy" &&
        saved.snapshot.muted === true &&
        saved.snapshot.driverName === "ACE" &&
        saved.snapshot.hookDriverName === "ACE" &&
        saved.muteLabel === "SOUND OFF" &&
        saved.bannerHidden === true &&
        saved.health.available === true &&
        saved.health.failures === 0,
      JSON.stringify(saved)
    );

    await page.reload({ waitUntil: "load" });
    await waitForReady(page);
    const reloaded = await readStored();
    check(
      "persistence: difficulty, mute and driver reload unchanged with clean health",
      JSON.stringify(reloaded.raw) === JSON.stringify(saved.raw) &&
        reloaded.snapshot.difficulty === "easy" &&
        reloaded.snapshot.muted === true &&
        reloaded.snapshot.driverName === "ACE" &&
        reloaded.snapshot.hookDriverName === "ACE" &&
        reloaded.muteLabel === "SOUND OFF" &&
        reloaded.driverValue === "ACE" &&
        reloaded.bannerHidden === true &&
        reloaded.health.available === true &&
        reloaded.health.failures === 0,
      JSON.stringify({ saved, reloaded })
    );
  });
}

// --------------------------------------------------- 3. WebGL boot fallback

async function scenarioWebglFallback() {
  const noWebglInit = () => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (/webgl/i.test(String(type))) return null;
      return original.call(this, type, ...args);
    };
  };
  await withTestPage("webgl-fallback", { init: noWebglInit }, async ({ page }) => {
    await page.goto(baseUrl, { waitUntil: "load" });
    await page.waitForFunction(
      () => document.getElementById("webgl-fallback").hidden === false,
      null,
      { timeout: 15000 }
    );
    const fallback = await page.evaluate(() => {
      const panel = document.getElementById("webgl-fallback");
      const reload = document.getElementById("webgl-fallback-reload");
      const rect = reload.getBoundingClientRect();
      return {
        hidden: panel.hidden,
        role: panel.getAttribute("role"),
        display: getComputedStyle(panel).display,
        detail: document.getElementById("webgl-fallback-detail").textContent,
        tips: document.querySelectorAll(".webgl-tips li").length,
        reloadText: reload.textContent.trim(),
        reloadVisible:
          getComputedStyle(reload).display !== "none" && rect.width > 0 && rect.height > 0,
        recoveryHidden: document.getElementById("webgl-recovery").hidden,
        canvases: document.querySelectorAll("#app canvas").length,
        hook: typeof window.__tarmac,
        bannerHidden: document.getElementById("storage-warning").hidden,
      };
    });
    check(
      "webgl-fallback: forced WebGL failure reveals accessible fallback with reload",
      fallback.hidden === false &&
        fallback.role === "alert" &&
        fallback.display === "flex" &&
        fallback.detail.includes(BASE_MESSAGE) &&
        fallback.detail.includes("WebGL is not available in this browser") &&
        fallback.tips >= 3 &&
        fallback.reloadText === "RELOAD" &&
        fallback.reloadVisible === true &&
        fallback.recoveryHidden === true &&
        fallback.canvases === 0 &&
        fallback.hook === "undefined" &&
        fallback.bannerHidden === true,
      JSON.stringify(fallback)
    );

    await page.evaluate(() => {
      window.__foundationMarker = "old";
    });
    await Promise.all([
      page.waitForNavigation({ waitUntil: "load", timeout: 20000 }),
      page.click("#webgl-fallback-reload"),
    ]);
    await page.waitForFunction(
      () => document.getElementById("webgl-fallback").hidden === false,
      null,
      { timeout: 15000 }
    );
    const reloaded = await page.evaluate(() => ({
      marker: window.__foundationMarker,
      hidden: document.getElementById("webgl-fallback").hidden,
      detail: document.getElementById("webgl-fallback-detail").textContent,
    }));
    check(
      "webgl-fallback: reload button re-navigates and keeps the fallback visible",
      reloaded.marker === undefined &&
        reloaded.hidden === false &&
        reloaded.detail.includes(BASE_MESSAGE),
      JSON.stringify(reloaded)
    );
  });

  // A rejected main module import must route through the same readable
  // fallback. Only the blocked script request and its resource console line
  // are tolerated by the collector for this negative scenario.
  const importFailure = {
    configure: async (context) => {
      await context.route(/\/src\/main\.js(?:\?.*)?$/, (route) => route.abort("failed"));
      return {
        allow: (entry) =>
          (entry.kind === "requestfailed" &&
            /\/src\/main\.js(?:\?.*)?$/.test(entry.url ?? "")) ||
          (entry.kind === "console" &&
            /Failed to load resource: net::ERR_FAILED|Failed to fetch dynamically imported module/.test(
              entry.text ?? ""
            )),
      };
    },
  };
  await withTestPage("webgl-import-failure", importFailure, async ({ page, collector }) => {
    await page.goto(baseUrl, { waitUntil: "load" });
    await page.waitForFunction(
      () => document.getElementById("webgl-fallback").hidden === false,
      null,
      { timeout: 15000 }
    );
    const failure = await page.evaluate(() => {
      const panel = document.getElementById("webgl-fallback");
      const reload = document.getElementById("webgl-fallback-reload").getBoundingClientRect();
      return {
        hidden: panel.hidden,
        role: panel.getAttribute("role"),
        detail: document.getElementById("webgl-fallback-detail").textContent,
        reloadVisible: reload.width > 0 && reload.height > 0,
        recoveryHidden: document.getElementById("webgl-recovery").hidden,
        canvases: document.querySelectorAll("#app canvas").length,
        hook: typeof window.__tarmac,
      };
    });
    const aborted = collector.entries.some(
      (entry) =>
        entry.kind === "requestfailed" && /\/src\/main\.js(?:\?.*)?$/.test(entry.url ?? "")
    );
    check(
      "webgl-import-failure: blocked main module routes to readable fallback",
      failure.hidden === false &&
        failure.role === "alert" &&
        failure.detail.startsWith(BASE_MESSAGE) &&
        failure.detail.length > BASE_MESSAGE.length &&
        failure.reloadVisible === true &&
        failure.recoveryHidden === true &&
        failure.canvases === 0 &&
        failure.hook === "undefined",
      JSON.stringify({ failure, entries: collector.entries })
    );
    check(
      "webgl-import-failure: scoped error allowance matches only the blocked main module",
      aborted && collector.unexpected().length === 0,
      JSON.stringify(collector.entries)
    );
  });
}

// ------------------------------------------- 4. context loss and recovery

async function readRecovery(page) {
  return page.evaluate(() => {
    const t = window.__tarmac;
    const setup = window.__foundationLoss;
    const webgl = t.webglState;
    const overlay = document.getElementById("webgl-recovery");
    const snap = t.snapshot();
    const style = getComputedStyle(overlay);
    return {
      webglState: {
        lost: webgl.lost,
        awaitingRender: webgl.awaitingRender,
        overlayVisible: webgl.overlayVisible,
        contextLost: webgl.contextLost,
        shouldAdvance: webgl.shouldAdvance,
      },
      overlayHidden: overlay.hidden,
      overlayDisplay: style.display,
      overlayVisibility: style.visibility,
      overlayRole: overlay.getAttribute("role"),
      overlayLive: overlay.getAttribute("aria-live"),
      overlayAtomic: overlay.getAttribute("aria-atomic"),
      overlayState: overlay.dataset.state,
      reloadText: document.getElementById("webgl-recovery-reload").textContent.trim(),
      lostEvents: setup.lostEvents.length,
      firstLostPrevented: setup.lostEvents[0]?.defaultPrevented === true,
      restoredEvents: setup.restoredEvents.length,
      snap: {
        raceClock: snap.raceClock,
        progress: snap.progress,
        lap: snap.lap,
        layout: snap.layout,
        car: snap.car,
        running: snap.running,
        paused: snap.paused,
        speed: snap.speed,
      },
      pose: { x: t.carState.x, z: t.carState.z },
    };
  });
}

async function scenarioContextRecovery() {
  await withTestPage("context-loss", {}, async ({ page }) => {
    await gotoGame(page);
    await page.click("#start-button");
    await page.waitForFunction(() => window.__tarmac.snapshot().running === true, null, {
      timeout: 15000,
    });
    await page.evaluate(() => window.__tarmac.skipCountdown());
    await blurActive(page);
    await page.keyboard.down("w");
    let holdingW = true;
    try {
      await page.waitForFunction(
        () => {
          const t = window.__tarmac;
          const snap = t.snapshot();
          return (
            snap.running &&
            !snap.paused &&
            snap.speed > 2 &&
            snap.raceClock > 0.25 &&
            snap.progress > 0.5 &&
            t.replayInfo.frames >= 2
          );
        },
        null,
        { timeout: 45000, polling: 100 }
      );

      const setup = await page.evaluate(() => {
        const canvas = document.querySelector("#app canvas");
        if (!canvas) {
          return { hasCanvas: false, hasContext: false, hasExtension: false, reason: "no #app canvas" };
        }
        const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
        if (!gl) {
          return {
            hasCanvas: true,
            hasContext: false,
            hasExtension: false,
            reason: "canvas has no WebGL context",
          };
        }
        const ext = gl.getExtension("WEBGL_lose_context");
        if (!ext) {
          return {
            hasCanvas: true,
            hasContext: true,
            hasExtension: false,
            reason: "WEBGL_lose_context extension unavailable",
          };
        }
        const state = { canvas, gl, ext, lostEvents: [], restoredEvents: [] };
        canvas.addEventListener("webglcontextlost", (event) => {
          state.lostEvents.push({ defaultPrevented: event.defaultPrevented });
        });
        canvas.addEventListener("webglcontextrestored", () => {
          state.restoredEvents.push({ at: performance.now() });
        });
        window.__foundationLoss = state;
        return { hasCanvas: true, hasContext: true, hasExtension: true, reason: "" };
      });
      check("context-loss: app exposes a WebGL canvas", setup.hasCanvas, setup.reason);
      check("context-loss: canvas exposes a WebGL context", setup.hasContext, setup.reason);
      check(
        "context-loss: WEBGL_lose_context extension is available",
        setup.hasExtension,
        setup.reason
      );
      if (!setup.hasExtension) return;

      await page.evaluate(() => window.__foundationLoss.ext.loseContext());
      await page.waitForFunction(() => window.__tarmac.webglState.lost === true, null, {
        timeout: 10000,
        polling: 50,
      });
      const lost = await readRecovery(page);
      check(
        "context-loss: lost context freezes simulation and shows recovery overlay",
        isDeepStrictEqual(lost.webglState, {
          lost: true,
          awaitingRender: false,
          overlayVisible: true,
          contextLost: true,
          shouldAdvance: false,
        }) &&
          lost.overlayHidden === false &&
          lost.overlayDisplay !== "none" &&
          lost.overlayVisibility !== "hidden" &&
          lost.overlayRole === "status" &&
          lost.overlayLive === "polite" &&
          lost.overlayAtomic === "true" &&
          lost.overlayState === "lost" &&
          lost.reloadText === "RELOAD" &&
          lost.lostEvents >= 1 &&
          lost.firstLostPrevented === true,
        JSON.stringify(lost)
      );

      const heldKey = JSON.stringify({ snap: lost.snap, pose: lost.pose });
      await page.waitForTimeout(450);
      const stillLost = await readRecovery(page);
      check(
        "context-loss: simulation, race clock and car pose stay pinned while lost",
        stillLost.webglState.lost === true &&
          JSON.stringify({ snap: stillLost.snap, pose: stillLost.pose }) === heldKey,
        JSON.stringify({
          held: { snap: lost.snap, pose: lost.pose },
          stillLost: { snap: stillLost.snap, pose: stillLost.pose },
        })
      );

      await page.evaluate(() => window.__foundationLoss.ext.restoreContext());
      await page.waitForFunction(
        () => {
          const w = window.__tarmac.webglState;
          return (
            !w.lost &&
            !w.awaitingRender &&
            !w.overlayVisible &&
            document.getElementById("webgl-recovery").hidden === true
          );
        },
        null,
        { timeout: 60000, polling: 100 }
      );
      const restored = await readRecovery(page);
      await page.keyboard.up("w");
      holdingW = false;
      const held = lost.snap;
      const clockDelta = restored.snap.raceClock - held.raceClock;
      const moved = Math.hypot(restored.pose.x - lost.pose.x, restored.pose.z - lost.pose.z);
      check(
        "context-loss: restore resumes the same race from held state without a time jump",
        isDeepStrictEqual(restored.webglState, {
          lost: false,
          awaitingRender: false,
          overlayVisible: false,
          contextLost: false,
          shouldAdvance: true,
        }) &&
          restored.overlayHidden === true &&
          restored.overlayDisplay === "none" &&
          restored.overlayState === "ok" &&
          restored.restoredEvents >= 1 &&
          restored.snap.lap === held.lap &&
          restored.snap.layout === held.layout &&
          restored.snap.car === held.car &&
          restored.snap.running === true &&
          restored.snap.paused === false &&
          restored.snap.raceClock >= held.raceClock &&
          clockDelta < 5 &&
          restored.snap.progress >= held.progress &&
          moved <= 80,
        JSON.stringify({ held, restored, clockDelta, moved })
      );

      await page.waitForTimeout(250);
      const settled = await page.evaluate(() => {
        const w = window.__tarmac.webglState;
        const overlay = document.getElementById("webgl-recovery");
        return {
          lost: w.lost,
          awaitingRender: w.awaitingRender,
          overlayVisible: w.overlayVisible,
          shouldAdvance: w.shouldAdvance,
          overlayHidden: overlay.hidden,
          state: overlay.dataset.state,
        };
      });
      check(
        "context-loss: recovery overlay stays hidden after resumed rendering",
        settled.lost === false &&
          settled.awaitingRender === false &&
          settled.overlayVisible === false &&
          settled.shouldAdvance === true &&
          settled.overlayHidden === true &&
          settled.state === "ok",
        JSON.stringify(settled)
      );
    } finally {
      if (holdingW) await page.keyboard.up("w").catch(() => {});
    }
  });
}

// ------------------------------------------------------ 5. cache / lookup

async function scenarioCacheBounds() {
  await withTestPage("cache", {}, async ({ page }) => {
    await gotoGame(page);
    const initial = await page.evaluate(() => ({
      carCache: window.__tarmac.carCache,
      trackCache: window.__tarmac.trackCache,
      cars: window.__tarmac.cars,
      layouts: window.__tarmac.layouts,
      car: window.__tarmac.snapshot().car,
      layout: window.__tarmac.snapshot().layout,
    }));
    check(
      "cache: fresh boot has one pinned car and one pinned track",
      isDeepStrictEqual(initial.carCache, {
        size: 1,
        pinned: 1,
        unpinned: 0,
        maxUnpinned: 3,
        evictions: 0,
        disposals: 0,
      }) &&
        isDeepStrictEqual(initial.trackCache, {
          size: 1,
          pinned: 1,
          unpinned: 0,
          maxCached: 2,
          evictions: 0,
          disposals: 0,
        }) &&
        initial.cars.length === 12 &&
        initial.layouts.length === 24,
      JSON.stringify(initial)
    );

    const carsToTry = initial.cars.filter((id) => id !== initial.car).slice(0, 4);
    const layoutsToTry = initial.layouts.filter((id) => id !== initial.layout).slice(0, 3);
    check(
      "cache: fixture lists provide four alternative cars and three alternative layouts",
      carsToTry.length === 4 && layoutsToTry.length === 3,
      JSON.stringify({ carsToTry, layoutsToTry })
    );

    const carInvariants = [];
    for (const id of carsToTry) {
      await page.click(`#car-picker [data-car="${id}"]`);
      await page.waitForFunction(
        (target) => {
          const t = window.__tarmac;
          return t.snapshot().car === target && t.modelReady === true;
        },
        id,
        { timeout: 60000, polling: 100 }
      );
      const stats = await page.evaluate(() => window.__tarmac.carCache);
      carInvariants.push({ id, stats });
    }
    check(
      "cache: car stats stay bounded across four model switches",
      carInvariants.every(
        ({ stats }) =>
          stats.size === stats.pinned + stats.unpinned &&
          stats.pinned === 1 &&
          stats.maxUnpinned === 3 &&
          stats.unpinned <= 3 &&
          stats.size <= 4 &&
          stats.disposals >= stats.evictions
      ),
      JSON.stringify(carInvariants)
    );
    check(
      "cache: fourth car switch evicts the oldest unpinned model once",
      isDeepStrictEqual(carInvariants[3]?.stats, {
        size: 4,
        pinned: 1,
        unpinned: 3,
        maxUnpinned: 3,
        evictions: 1,
        disposals: 1,
      }),
      JSON.stringify(carInvariants)
    );

    const revisitCar = carsToTry[0];
    await page.click(`#car-picker [data-car="${revisitCar}"]`);
    await page.waitForFunction(
      (target) => {
        const t = window.__tarmac;
        return t.snapshot().car === target && t.modelReady === true;
      },
      revisitCar,
      { timeout: 60000, polling: 100 }
    );
    const revisitedCar = await page.evaluate(() => window.__tarmac.carCache);
    check(
      "cache: revisiting an unpinned car keeps the car bound and counts the eviction",
      isDeepStrictEqual(revisitedCar, {
        size: 4,
        pinned: 1,
        unpinned: 3,
        maxUnpinned: 3,
        evictions: 2,
        disposals: 2,
      }),
      JSON.stringify(revisitedCar)
    );

    const layoutInvariants = [];
    for (const id of layoutsToTry) {
      await page.click(`#layout-picker [data-layout="${id}"]`);
      await page.waitForFunction(
        (target) => window.__tarmac.snapshot().layout === target,
        id,
        { timeout: 15000 }
      );
      const stats = await page.evaluate(() => window.__tarmac.trackCache);
      layoutInvariants.push({ id, stats });
    }
    check(
      "cache: track stats stay bounded across three layout switches",
      layoutInvariants.every(
        ({ stats }) =>
          stats.size <= 2 &&
          stats.pinned === 1 &&
          stats.maxCached === 2 &&
          stats.unpinned <= 1 &&
          stats.size === stats.pinned + stats.unpinned &&
          stats.disposals >= stats.evictions
      ),
      JSON.stringify(layoutInvariants)
    );
    check(
      "cache: third layout switch evicts the oldest unpinned track once",
      isDeepStrictEqual(layoutInvariants[2]?.stats, {
        size: 2,
        pinned: 1,
        unpinned: 1,
        maxCached: 2,
        evictions: 2,
        disposals: 2,
      }),
      JSON.stringify(layoutInvariants)
    );

    await page.click(`#layout-picker [data-layout="${layoutsToTry[0]}"]`);
    await page.waitForFunction(
      (target) => window.__tarmac.snapshot().layout === target,
      layoutsToTry[0],
      { timeout: 15000 }
    );
    const revisitedLayout = await page.evaluate(() => window.__tarmac.trackCache);
    check(
      "cache: revisiting an evicted layout counts the next eviction",
      isDeepStrictEqual(revisitedLayout, {
        size: 2,
        pinned: 1,
        unpinned: 1,
        maxCached: 2,
        evictions: 3,
        disposals: 3,
      }),
      JSON.stringify(revisitedLayout)
    );

    const readStats = () =>
      page.evaluate(() => ({
        trackQuery: window.__tarmac.trackQueryStats,
        nearest: window.__tarmac.nearestStats,
      }));
    const statsBefore = await readStats();
    const beforeValid =
      validQueryStats(statsBefore.trackQuery.player, { allowNullHint: true }) &&
      validQueryStats(statsBefore.trackQuery.visual, { allowNullHint: true }) &&
      validQueryStats(statsBefore.nearest.player, { allowNullHint: true }) &&
      validQueryStats(statsBefore.nearest.visual, { allowNullHint: true });
    check(
      "cache: track query and nearest stats expose the full bounded-lookup counters",
      beforeValid && isDeepStrictEqual(statsBefore.trackQuery, statsBefore.nearest),
      JSON.stringify(statsBefore)
    );
    const before = {
      player: statsBefore.trackQuery.player,
      visual: statsBefore.trackQuery.visual,
    };

    await page.click("#start-button");
    await page.waitForFunction(() => window.__tarmac.snapshot().running === true, null, {
      timeout: 15000,
    });
    await page.evaluate(() => window.__tarmac.skipCountdown());
    await blurActive(page);
    await page.keyboard.down("w");
    try {
      await page.waitForFunction(
        () => {
          const snap = window.__tarmac.snapshot();
          return snap.speed > 1 && snap.progress > 0.5 && snap.raceClock > 0.1;
        },
        null,
        { timeout: 45000, polling: 100 }
      );
    } finally {
      await page.keyboard.up("w").catch(() => {});
    }
    const statsAfter = await readStats();
    check(
      "cache: driving advances nearest counters while trackQueryStats mirrors nearestStats",
      isDeepStrictEqual(statsAfter.trackQuery, statsAfter.nearest) &&
        validQueryStats(statsAfter.trackQuery.player) &&
        validQueryStats(statsAfter.trackQuery.visual) &&
        statsAfter.trackQuery.player.calls > before.player.calls &&
        statsAfter.trackQuery.player.localScans > before.player.localScans &&
        Number.isInteger(statsAfter.trackQuery.player.hint) &&
        statsAfter.trackQuery.player.hint >= 0 &&
        statsAfter.trackQuery.visual.calls >= before.visual.calls + 2 &&
        Number.isInteger(statsAfter.trackQuery.visual.hint) &&
        statsAfter.trackQuery.visual.hint >= 0,
      JSON.stringify({ before, after: statsAfter.trackQuery })
    );
  });
}

// -------------------------------------------------------------------- boot

try {
  viteServer = await startViteDevServer({ root: REPO_ROOT });
  baseUrl = viteServer.baseUrl;
  relay = await startRelay({
    root: REPO_ROOT,
    allowedOrigins: [baseUrl.replace(/\/$/, "")],
    lan: "127.0.0.1",
  });
  browser = await launchChromium(chromium);

  await runScenario("focus", scenarioFocus);
  await runScenario("persistence", scenarioPersistence);
  await runScenario("webgl", scenarioWebglFallback);
  await runScenario("context-recovery", scenarioContextRecovery);
  await runScenario("cache", scenarioCacheBounds);
  check(
    "foundation check: no browser contexts left open",
    browser.contexts().length === 0,
    `open contexts: ${browser.contexts().length}`
  );
} catch (error) {
  check("foundation check script completed", false, error?.stack ?? String(error));
} finally {
  await browser?.close().catch(() => {});
  await relay?.close().catch(() => {});
  await viteServer?.close().catch(() => {});
}

const failed = results.filter((entry) => !entry.passed);
const ok = failed.length === 0 && results.length > 0;
console.log(
  JSON.stringify(
    {
      ok,
      total: results.length,
      passed: results.length - failed.length,
      results: results.map(({ name, passed }) => ({ name, passed })),
      failures: failed.map(({ name, detail }) => (detail ? `${name}: ${detail}` : name)),
    },
    null,
    2
  )
);
if (!ok) process.exit(1);
