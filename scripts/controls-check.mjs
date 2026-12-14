// End-to-end checks for the phone controller link. The WebSocket relay test
// runs on its own port so it never collides with a dev server; the browser test
// expects `npm run dev` on 5173 (same contract as capture/smoke/diag).
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { WebSocket } from "ws";
import { createControllerServer } from "./controller-server.mjs";

const results = [];
function check(name, passed, detail = "") {
  results.push({ name, passed, detail });
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

function waitFor(socket, predicate, timeout = 4000) {
  const buffered = socket.seen ?? [];
  const index = buffered.findIndex(predicate);
  if (index !== -1) {
    const [message] = buffered.splice(0, index + 1).slice(-1);
    return Promise.resolve(message);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("timed out waiting for a message"));
    }, timeout);
    function onMessage(data) {
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!predicate(message)) return;
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve(message);
    }
    socket.on("message", onMessage);
  });
}

function open(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    // Messages can land between the open event and the first waitFor call;
    // keep every frame so the handshake cannot race the test.
    socket.seen = [];
    socket.on("message", (data) => {
      try {
        socket.seen.push(JSON.parse(data.toString()));
      } catch {
        /* ignore malformed frames */
      }
    });
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

// ---------------------------------------------------------------- relay test
const relay = createControllerServer({ port: 4399, logger: null });
await relay.listen();
try {
  const info = await fetch("http://127.0.0.1:4399/api/info").then((r) => r.json());
  check("controller server reports itself", info.ok === true && info.port === 4399);
  check(
    "controller server picks a reachable LAN address",
    typeof info.lan === "string" &&
      /^\d+\.\d+\.\d+\.\d+$/.test(info.lan) &&
      info.lan === info.addresses[0] &&
      !info.lan.startsWith("127.") &&
      !info.lan.startsWith("169.254.")
  );

  const page = await fetch("http://127.0.0.1:4399/controller").then((r) => r.text());
  check(
    "controller page is served",
    page.includes("TARMAC REMOTE") && page.includes("room-input")
  );

  const game = await open("ws://127.0.0.1:4399/ws?role=game&room=TEST");
  await waitFor(game, (m) => m.type === "hello" && m.room === "TEST");

  const pad = await open("ws://127.0.0.1:4399/ws?role=pad&room=TEST");
  // The game receives a pads count once the phone joins.
  const count = await waitFor(game, (m) => m.type === "pads" && m.count === 1);
  check("phone join is announced to the game", count.count === 1);

  pad.send(JSON.stringify({ type: "input", steer: -0.5, throttle: 0.75, brake: 0.1, handbrake: true }));
  const input = await waitFor(game, (m) => m.type === "input");
  check(
    "phone input reaches the game",
    input.steer === -0.5 && input.throttle === 0.75 && input.brake === 0.1 && input.handbrake === true
  );

  pad.send(JSON.stringify({ type: "command", command: "start" }));
  const command = await waitFor(game, (m) => m.type === "command");
  check("phone command reaches the game", command.command === "start");

  pad.send(JSON.stringify({ type: "command", command: "eject" }));
  await new Promise((resolve) => setTimeout(resolve, 600));
  const rejected = !game.seen.some(
    (message) => message.type === "command" && message.command === "eject"
  );
  check("unknown commands are filtered", rejected);

  game.send(
    JSON.stringify({
      type: "status",
      speed: 88,
      gear: 4,
      lap: 2,
      lapTime: 41.2,
      running: true,
      paused: false,
    })
  );
  const status = await waitFor(pad, (m) => m.type === "status");
  check("game telemetry reaches the phone", status.speed === 88 && status.gear === 4 && status.lap === 2);

  game.send(JSON.stringify({ type: "event", name: "impact", intensity: 0.6 }));
  const event = await waitFor(pad, (m) => m.type === "event");
  check("game events reach the phone", event.name === "impact" && event.intensity === 0.6);

  // A late-joining phone gets the last telemetry frame immediately.
  const pad2 = await open("ws://127.0.0.1:4399/ws?role=pad&room=TEST");
  const replay = await waitFor(pad2, (m) => m.type === "status");
  check("late phone receives the last telemetry", replay.speed === 88);

  pad.close();
  pad2.close();
  game.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("empty rooms are released", relay.rooms.size === 0);

  // A phone can join before the game: it waits, then gets a live notification
  // when the game arrives, and another when the game leaves.
  const latePad = await open("ws://127.0.0.1:4399/ws?role=pad&room=LATE");
  const waiting = await waitFor(latePad, (m) => m.type === "game");
  check("early phone waits for the game", waiting.connected === false);
  const lateGame = await open("ws://127.0.0.1:4399/ws?role=game&room=LATE");
  const arrived = await waitFor(latePad, (m) => m.type === "game" && m.connected === true);
  check("late game is announced to a waiting phone", arrived.connected === true);
  lateGame.close();
  const departed = await waitFor(latePad, (m) => m.type === "game" && m.connected === false);
  check("game departure is announced to the phone", departed.connected === false);
  latePad.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("late room is released", relay.rooms.size === 0);
} finally {
  await relay.close();
}

// -------------------------------------------------------------- browser test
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
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pageErrors = [];
const page = await context.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") pageErrors.push(`console: ${msg.text()}`);
});
page.on("pageerror", (err) => pageErrors.push(`pageerror: ${err.message}`));

let phoneSocket = null;
try {
  await page.goto("http://localhost:5173/", { waitUntil: "load" });
  await page
    .waitForFunction(() => window.__tarmac?.modelStatus && window.__tarmac.modelStatus !== "loading", null, {
      timeout: 60000,
    })
    .catch(() => {});

  await page.click("#controls-button");
  const opened = await page.evaluate(() => {
    const modal = document.getElementById("controls-modal");
    const padSelect = document.getElementById("pad-select");
    return {
      open: !modal.hidden,
      options: padSelect.options.length,
      axisOptions: document.getElementById("steer-axis").options.length,
      deadzone: document.getElementById("controls-deadzone").value,
    };
  });
  check(
    "controls modal opens with a full mapping form",
    opened.open && opened.options >= 1 && opened.axisOptions === 9 && opened.deadzone === "6"
  );

  // Remote input is merged into the same poll path as keyboard and gamepad.
  const merged = await page.evaluate(async () => {
    window.__tarmac.input.setRemoteState({ steer: 0.8, throttle: 1, brake: 0, handbrake: true });
    await new Promise((resolve) => setTimeout(resolve, 120));
    const info = window.__tarmac.controls;
    window.__tarmac.input.clearRemoteState();
    return info;
  });
  check(
    "remote input merges into diagnostics",
    merged.remote.active &&
      merged.merged.steer === 0.8 &&
      merged.merged.throttle === 1 &&
      merged.merged.handbrake === true
  );

  const meter = await page.evaluate(() => {
    const throttle = document.getElementById("value-throttle");
    return throttle?.textContent ?? "";
  });
  check("mapping meters render", meter.length > 0);

  await page.click("#phone-connect");
  await page.waitForFunction(
    () => {
      const state = window.__tarmac?.remoteState;
      return state && ["waiting", "connected"].includes(state.status);
    },
    null,
    { timeout: 10000 }
  );
  const pairing = await page.evaluate(() => ({
    room: document.getElementById("phone-room").textContent,
    url: document.getElementById("phone-url").textContent,
    qr: document.querySelector("#phone-qr svg") !== null,
  }));
  check(
    "phone pairing shows a room, link and QR code",
    /^[A-Z0-9]{4}$/.test(pairing.room) &&
      pairing.url.includes(`room=${pairing.room}`) &&
      pairing.qr
  );
  const liveInfo = await fetch("http://127.0.0.1:4174/api/info").then((r) => r.json());
  const pairingHost = new URL(pairing.url).hostname;
  check(
    "pairing link uses the LAN address, not loopback",
    pairingHost === liveInfo.lan &&
      !["localhost", "127.0.0.1", "[::1]"].includes(pairingHost)
  );
  await page.screenshot({
    path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-controls.png",
  });

  phoneSocket = await open(
    `ws://127.0.0.1:4174/ws?role=pad&room=${pairing.room}`
  );
  await waitFor(phoneSocket, (m) => m.type === "hello" && m.role === "pad");
  await page.waitForFunction(
    () => window.__tarmac?.remoteState?.status === "connected",
    null,
    { timeout: 5000 }
  );

  phoneSocket.send(
    JSON.stringify({ type: "input", steer: -1, throttle: 0.4, brake: 0.2, handbrake: false })
  );
  await page.waitForTimeout(150);
  const linked = await page.evaluate(() => window.__tarmac.controls);
  check(
    "paired phone drives the game",
    linked.remote.active && linked.remote.steer === -1 && linked.remote.throttle === 0.4
  );
  const liveButton = await page.evaluate(() =>
    document.getElementById("controls-button").classList.contains("is-live")
  );
  check("controls button shows the live phone link", liveButton);

  // Commands from the phone are handled like the keyboard shortcuts.
  await page.keyboard.press("Escape");
  const escaped = await page.evaluate(() => ({
    modalHidden: document.getElementById("controls-modal").hidden,
    snapshot: window.__tarmac.snapshot(),
  }));
  check(
    "Escape closes controls without pausing",
    escaped.modalHidden && !escaped.snapshot.paused
  );

  // Pairing happens inside the mapping sheet; a phone start both dismisses the
  // sheet and begins the race.
  await page.click("#controls-button");
  phoneSocket.send(JSON.stringify({ type: "command", command: "start" }));
  await page.waitForFunction(() => window.__tarmac.snapshot().running === true, null, {
    timeout: 5000,
  });
  const commandStart = await page.evaluate(() => ({
    modalHidden: document.getElementById("controls-modal").hidden,
    snapshot: window.__tarmac.snapshot(),
  }));
  check(
    "phone start command begins the race and closes controls",
    commandStart.snapshot.running && commandStart.modalHidden
  );

  // Telemetry reaches the phone at the expected cadence.
  const telemetry = await waitFor(phoneSocket, (m) => m.type === "status", 3000);
  check(
    "live telemetry reaches the phone",
    typeof telemetry.speed === "number" && typeof telemetry.running === "boolean"
  );

  phoneSocket.send(JSON.stringify({ type: "command", command: "pause" }));
  await page.waitForFunction(() => window.__tarmac.snapshot().paused === true, null, {
    timeout: 5000,
  });
  check("phone pause command pauses the race", true);

  // The real phone page must boot from the served URL, link to the room and
  // send pointer input through the same relay.
  const phonePage = await context.newPage();
  await phonePage.setViewportSize({ width: 390, height: 844 });
  const phoneErrors = [];
  phonePage.on("console", (msg) => {
    if (msg.type() === "error") phoneErrors.push(`console: ${msg.text()}`);
  });
  phonePage.on("pageerror", (err) => phoneErrors.push(`pageerror: ${err.message}`));
  await phonePage.goto(pairing.url, { waitUntil: "load" });
  await phonePage.waitForFunction(
    () => document.getElementById("link-label")?.textContent === "LINKED",
    null,
    { timeout: 10000 }
  );
  const phoneUi = await phonePage.evaluate(() => ({
    room: document.getElementById("room-gate").hidden,
    steering: Boolean(document.getElementById("steer-pad")),
    pedals:
      document.getElementById("throttle") !== null &&
      document.getElementById("brake") !== null,
    title: document.title,
  }));
  check(
    "phone page boots, links and exposes its controls",
    phoneUi.room && phoneUi.steering && phoneUi.pedals && phoneUi.title.includes("TARMAC")
  );
  await phonePage.screenshot({
    path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-phone.png",
  });

  const throttleBox = await phonePage.locator("#throttle").boundingBox();
  await phonePage.mouse.move(
    throttleBox.x + throttleBox.width / 2,
    throttleBox.y + throttleBox.height / 2
  );
  await phonePage.mouse.down();
  await page.waitForFunction(
    () => window.__tarmac.controls.remote.throttle > 0.5,
    null,
    { timeout: 5000 }
  );
  check("phone touch throttle reaches the game", true);
  await phonePage.mouse.up();
  check("no errors on the phone page", phoneErrors.length === 0, phoneErrors.join(" | "));
  await phonePage.close();

  check("no page errors during the controls run", pageErrors.length === 0, pageErrors.join(" | "));

  // Release the WebGL page before opening a second one: software rendering
  // makes two live 3D contexts far slower than the game itself.
  await page.close();
  await context.close();

  // ------------------------------------------------------- wheel/gamepad test
  // A synthetic wheel exercises the real polling and mapping path: rest
  // calibration, pedal axis normalisation, button edges and live remapping.
  const wheelContext = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const wheelPage = await wheelContext.newPage();
  const wheelErrors = [];
  wheelPage.on("console", (msg) => {
    if (msg.type() === "error") wheelErrors.push(`console: ${msg.text()}`);
  });
  wheelPage.on("pageerror", (err) => wheelErrors.push(`pageerror: ${err.message}`));
  await wheelPage.addInitScript(() => {
    const pad = {
      id: "Logitech G923 Racing Wheel",
      index: 0,
      connected: true,
      mapping: "",
      axes: [0, 1, 1, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
      timestamp: 0,
    };
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => [pad],
    });
    window.__fakeWheel = pad;
  });
  await wheelPage.goto("http://localhost:5173/", { waitUntil: "load" });
  await wheelPage
    .waitForFunction(
      () => window.__tarmac?.modelStatus && window.__tarmac.modelStatus !== "loading",
      null,
      { timeout: 60000 }
    )
    .catch(() => {});
  // Let the first polls record pedal rest points before anything is pressed.
  await wheelPage.waitForTimeout(400);

  const rest = await wheelPage.evaluate(() => window.__tarmac.controls);
  check(
    "racing wheel is detected",
    rest.active?.wheel === true && rest.active.id.includes("G923")
  );
  check(
    "pedal rest calibration starts at zero",
    Math.abs(rest.pad.throttle) < 0.001 && Math.abs(rest.pad.brake) < 0.001
  );

  await wheelPage.click("#controls-button");
  const wheelForm = await wheelPage.evaluate(() => ({
    name: document.getElementById("device-name").textContent,
    kind: document.getElementById("device-kind").textContent,
    padOptions: document.getElementById("pad-select").options.length,
  }));
  check(
    "wheel appears in the controls panel",
    wheelForm.name.includes("G923") && wheelForm.kind.includes("WHEEL") && wheelForm.padOptions >= 2
  );

  const drive = await wheelPage.evaluate(async () => {
    const pad = window.__fakeWheel;
    pad.axes[0] = -1; // full left lock
    pad.axes[1] = -1; // throttle fully pressed
    pad.axes[2] = -1; // brake fully pressed
    pad.buttons[0].pressed = true; // handbrake
    await new Promise((resolve) => setTimeout(resolve, 250));
    return window.__tarmac.controls;
  });
  check(
    "wheel axes drive steering and pedals",
    drive.merged.steer === -1 &&
      drive.merged.throttle === 1 &&
      drive.merged.brake === 1 &&
      drive.merged.handbrake === true
  );

  // Live remap: point steering at axis 3 and confirm the next poll reads it.
  const remap = await wheelPage.evaluate(async () => {
    const select = document.getElementById("steer-axis");
    select.value = "3";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const pad = window.__fakeWheel;
    pad.axes[0] = 0;
    pad.axes[1] = 1;
    pad.axes[2] = 1;
    pad.axes[3] = 0.5;
    pad.buttons[0].pressed = false;
    await new Promise((resolve) => setTimeout(resolve, 250));
    return {
      settings: window.__tarmac.input.getSettings(),
      controls: window.__tarmac.controls,
      stored: JSON.parse(localStorage.getItem("tarmac.controls") || "{}"),
    };
  });
  check(
    "live mapping changes apply and persist",
    remap.settings.steerAxis === "3" &&
      Math.abs(remap.controls.merged.steer - (0.5 - 0.06) / 0.94) < 1e-6 &&
      remap.stored.steerAxis === "3",
    JSON.stringify({ settings: remap.settings.steerAxis, steer: remap.controls.merged.steer, stored: remap.stored.steerAxis })
  );

  await wheelPage.click("#controls-reset");
  const reset = await wheelPage.evaluate(() => window.__tarmac.input.getSettings());
  check("reset restores default mapping", reset.steerAxis === "auto" && !reset.steerInvert);

  await wheelPage.keyboard.press("Escape");
  const startCmd = await wheelPage.evaluate(() => {
    const pad = window.__fakeWheel;
    pad.buttons[9].pressed = true;
    pad.buttons[9].value = 1;
  });
  void startCmd;
  await wheelPage.waitForFunction(() => window.__tarmac.snapshot().running === true, null, {
    timeout: 5000,
  });
  await wheelPage.evaluate(() => {
    const pad = window.__fakeWheel;
    pad.buttons[9].pressed = false;
    pad.buttons[9].value = 0;
  });
  check("wheel start button begins the race", true);

  await wheelPage.evaluate(() => {
    const pad = window.__fakeWheel;
    pad.buttons[3].pressed = true;
    pad.buttons[3].value = 1;
  });
  // Hold the button until a frame observes it; software rendering can make a
  // race frame much slower than the menu.
  await wheelPage.waitForFunction(
    () => window.__tarmac.snapshot().cameraMode === "cockpit",
    null,
    { timeout: 5000 }
  );
  await wheelPage.evaluate(() => {
    const pad = window.__fakeWheel;
    pad.buttons[3].pressed = false;
    pad.buttons[3].value = 0;
  });
  const camera = await wheelPage.evaluate(() => window.__tarmac.snapshot().cameraMode);
  check("wheel camera button cycles the camera", camera === "cockpit", `camera=${camera}`);

  await wheelPage.evaluate(() => {
    const pad = window.__fakeWheel;
    pad.buttons[8].pressed = true;
    pad.buttons[8].value = 1;
  });
  await wheelPage.waitForFunction(() => window.__tarmac.snapshot().paused === true, null, {
    timeout: 5000,
  });
  check("wheel pause button pauses the race", true);
  check(
    "no page errors during the wheel run",
    wheelErrors.length === 0,
    wheelErrors.join(" | ")
  );
  await wheelContext.close();
} finally {
  phoneSocket?.close();
  await browser.close();
}

const failed = results.filter((result) => !result.passed);
console.log(
  `\n${results.length - failed.length}/${results.length} controls checks passed`
);
if (failed.length) process.exitCode = 1;
