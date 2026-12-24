// End-to-end checks for the phone controller link. Relay and browser tests run
// against isolated ephemeral Vite and controller servers with injected relay
// ports, so they never touch a developer's dev server or fixed relay ports.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { launchChromium } from "./browser.mjs";
import {
  applyPageConfig,
  attachErrorCollector,
  startRelay,
  startViteDevServer,
} from "./test-harness.mjs";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const MISSING_TOKEN_MESSAGE =
  "This controller link is missing its pairing token. Scan a fresh QR code from the game.";
const STALE_TOKEN_MESSAGE =
  "This controller link is stale or was rejected by the game. Scan a fresh QR code from the game.";

let viteServer = null;
let relay = null;
let browser = null;
let viteOrigin = "";
let liveInfo = null;
let liveToken = "";
let liveTokenQuery = "";
let phoneSocket = null;
let newSocket = null;
let reloadedPad = null;
let stalePad = null;

const results = [];
function check(name, passed, detail = "") {
  results.push({ name, passed, detail });
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

function checkCollector(name, collector) {
  const bad = collector.unexpected();
  check(
    name,
    bad.length === 0,
    bad.map((entry) => `${entry.kind}: ${entry.text}`).join(" | ")
  );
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

function wsHeaders(origin, headers = {}) {
  return origin === null || origin === undefined ? { ...headers } : { Origin: origin, ...headers };
}

function open(url, { origin = viteOrigin, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers: wsHeaders(origin, headers) });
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

function rejectUpgrade(url, { origin = viteOrigin } = {}) {
  return new Promise((resolve) => {
    const socket = new WebSocket(url, { headers: wsHeaders(origin) });
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    socket.once("unexpected-response", (request, response) => {
      const result = {
        status: response.statusCode,
        retryAfter: response.headers["retry-after"] ?? null,
      };
      response.resume();
      request?.destroy?.();
      try {
        socket.terminate();
      } catch {
        /* already closed */
      }
      finish(result);
    });
    socket.once("open", () => {
      try {
        socket.close();
      } catch {
        /* already closing */
      }
      finish({ status: 101, retryAfter: null });
    });
    socket.once("error", (error) => {
      finish({ status: 0, retryAfter: null, error: error.message });
    });
  });
}

function wsUrl(port, { role, room, token } = {}) {
  const query = new URLSearchParams();
  if (role !== undefined) query.set("role", role);
  if (room !== undefined) query.set("room", room);
  if (token !== undefined) query.set("token", token);
  return `ws://127.0.0.1:${port}/ws?${query.toString()}`;
}

function wsFor(role, room, token = liveToken) {
  return wsUrl(relay.port, { role, room, token });
}

function httpGet(port, path, { origin } = {}) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    headers: origin === undefined ? {} : { Origin: origin },
    redirect: "manual",
  });
}

async function fetchInfo(port, origin) {
  const response = await httpGet(port, "/api/info", { origin });
  const body = await response.json();
  return { response, body };
}

function rawHttp(port, requestLine) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: "127.0.0.1", port }, () => {
      socket.write(`${requestLine}\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`);
    });
    let raw = "";
    socket.setEncoding("latin1");
    socket.setTimeout(5000, () => socket.destroy(new Error("raw HTTP timeout")));
    socket.on("data", (chunk) => {
      raw += chunk;
    });
    socket.on("error", reject);
    socket.on("close", () => {
      const status = Number(/^HTTP\/1\.1 (\d+)/.exec(raw)?.[1] ?? 0);
      resolve({ status, raw });
    });
  });
}

function localUrl(url) {
  const parsed = new URL(url);
  parsed.hostname = "127.0.0.1";
  return parsed.href;
}

function closeSocket(socket) {
  try {
    socket?.close();
  } catch {
    /* already closed */
  }
}

try {
  viteServer = await startViteDevServer({ root: REPO_ROOT });
  viteOrigin = viteServer.baseUrl.replace(/\/$/, "");
  const relayLogs = [];
  relay = await startRelay({
    root: REPO_ROOT,
    allowedOrigins: [viteOrigin],
    lan: "192.0.2.10",
    logger: {
      info: (line) => relayLogs.push(String(line)),
      warn: (line) => relayLogs.push(String(line)),
    },
  });
  liveInfo = (await fetchInfo(relay.port, viteOrigin)).body;
  liveToken = liveInfo.token;
  liveTokenQuery = encodeURIComponent(liveToken);
  const wrongToken = liveToken === "f".repeat(32) ? "e".repeat(32) : "f".repeat(32);

  // -------------------------------------------------------------- relay info
  const infoResponse = await httpGet(relay.port, "/api/info", { origin: viteOrigin });
  check(
    "controller server reports trimmed live pairing info",
    infoResponse.status === 200 &&
      infoResponse.headers.get("access-control-allow-origin") === viteOrigin &&
      (infoResponse.headers.get("vary") ?? "").includes("Origin") &&
      infoResponse.headers.get("access-control-allow-origin") !== "*" &&
      Object.keys(liveInfo).sort().join(",") === "httpsPort,lan,ok,port,secure,token" &&
      liveInfo.ok === true &&
      liveInfo.port === relay.port &&
      liveInfo.secure === true &&
      liveInfo.httpsPort === relay.httpsPort &&
      relay.httpsPort > 0 &&
      liveInfo.lan === "192.0.2.10" &&
      /^[A-Za-z0-9_-]{22,128}$/.test(liveToken),
    JSON.stringify({
      status: infoResponse.status,
      keys: Object.keys(liveInfo).sort(),
      port: liveInfo.port,
      httpsPort: liveInfo.httpsPort,
      secure: liveInfo.secure,
      lan: liveInfo.lan,
    })
  );
  check(
    "relay startup logs never include the pairing token",
    relayLogs.length > 0 && !relayLogs.join("\n").includes(liveToken)
  );

  const missingOriginInfo = await httpGet(relay.port, "/api/info");
  const badOriginInfo = await httpGet(relay.port, "/api/info", { origin: "http://evil.example" });
  check(
    "api/info refuses missing and disallowed origins without CORS headers",
    missingOriginInfo.status === 403 &&
      missingOriginInfo.headers.get("access-control-allow-origin") === null &&
      badOriginInfo.status === 403 &&
      badOriginInfo.headers.get("access-control-allow-origin") === null
  );
  const relaySelfOrigin = `http://127.0.0.1:${relay.port}`;
  const sameOriginInfo = await httpGet(relay.port, "/api/info", { origin: relaySelfOrigin });
  const sameOriginBody = await sameOriginInfo.json();
  check(
    "api/info accepts a same-origin relay request and reflects its origin",
    sameOriginInfo.status === 200 &&
      sameOriginInfo.headers.get("access-control-allow-origin") === relaySelfOrigin &&
      sameOriginBody.token === liveToken
  );

  const health = await httpGet(relay.port, "/health");
  const healthText = await health.text();
  check(
    "health stays reachable without an Origin for stale-link probes",
    health.status === 200 && healthText === "ok"
  );

  const protocolResponse = await httpGet(relay.port, "/controller-protocol.js");
  const protocolBody = await protocolResponse.text();
  const expectedProtocol = readFileSync(
    fileURLToPath(new URL("../src/controller-protocol.js", import.meta.url)),
    "utf8"
  );
  check(
    "relay serves the shared controller protocol module no-store",
    protocolResponse.status === 200 &&
      (protocolResponse.headers.get("content-type") ?? "").startsWith("text/javascript") &&
      protocolResponse.headers.get("cache-control") === "no-store" &&
      protocolBody === expectedProtocol
  );

  const pageResponse = await httpGet(relay.port, "/controller");
  const controllerMarkup = await pageResponse.text();
  check(
    "controller page is served as a module consumer of the shared protocol",
    pageResponse.status === 200 &&
      pageResponse.headers.get("cache-control") === "no-store" &&
      controllerMarkup.includes("TARMAC REMOTE") &&
      controllerMarkup.includes("room-input") &&
      controllerMarkup.includes('type="module"') &&
      controllerMarkup.includes('from "./controller-protocol.js"')
  );

  const redirectResponse = await httpGet(relay.port, `/?room=TEST&token=${liveTokenQuery}`);
  const redirectLocation = redirectResponse.headers.get("location") ?? "";
  let redirectTarget = null;
  try {
    redirectTarget = new URL(redirectLocation, `http://127.0.0.1:${relay.port}`);
  } catch {
    redirectTarget = null;
  }
  check(
    "root redirect preserves the room and pairing token for /controller",
    redirectResponse.status === 302 &&
      redirectTarget?.pathname === "/controller" &&
      redirectTarget?.searchParams.get("room") === "TEST" &&
      redirectTarget?.searchParams.get("token") === liveToken
  );

  const malformedPaths = [
    ["/%", 400],
    ["//[", 400],
    ["/%00", 400],
    ["/..%2fpackage.json", 403],
    ["/..%2fdist-evil.txt", 403],
  ];
  const rawResults = [];
  for (const [rawPath, expectedStatus] of malformedPaths) {
    const result = await rawHttp(relay.port, `GET ${rawPath} HTTP/1.1`);
    rawResults.push({ path: rawPath, status: result.status });
    check(
      `relay answers malformed or escaping path ${rawPath} with ${expectedStatus}`,
      result.status === expectedStatus,
      `status=${result.status}`
    );
  }
  const healthAfterMalformed = await httpGet(relay.port, "/health");
  check(
    "relay stays alive after malformed and escaping requests",
    healthAfterMalformed.status === 200 && (await healthAfterMalformed.text()) === "ok",
    JSON.stringify(rawResults)
  );

  // ------------------------------------------------------- relay ws rejections
  const rejectedBeforeJoin = await Promise.all([
    rejectUpgrade(wsFor("game", "TEST"), { origin: null }),
    rejectUpgrade(wsFor("game", "TEST"), { origin: "http://evil.example" }),
    rejectUpgrade(wsFor("game", "TEST"), { origin: "null" }),
    rejectUpgrade(wsUrl(relay.port, { role: "game", room: "TEST" })),
    rejectUpgrade(wsUrl(relay.port, { role: "game", room: "TEST", token: "short" })),
    rejectUpgrade(wsFor("game", "TEST", wrongToken)),
    rejectUpgrade(wsFor("game", "ABCDE")),
    rejectUpgrade(wsFor("viewer", "TEST")),
    rejectUpgrade(wsFor("game", "TEST").replace("/ws?", "/other?")),
  ]);
  const rejectedLabels = [
    ["missing Origin", 403],
    ["disallowed Origin", 403],
    ["literal null Origin", 403],
    ["missing token", 401],
    ["malformed token", 401],
    ["wrong token", 401],
    ["five-character room", 400],
    ["unknown role", 400],
    ["wrong WebSocket path", 400],
  ];
  for (let i = 0; i < rejectedLabels.length; i += 1) {
    const [label, expected] = rejectedLabels[i];
    check(
      `relay rejects WebSocket join with ${label} (${expected})`,
      rejectedBeforeJoin[i].status === expected,
      `status=${rejectedBeforeJoin[i].status}`
    );
  }
  check(
    "rejected WebSocket joins never create rooms",
    relay.relay.rooms.size === 0,
    `rooms=${relay.relay.rooms.size}`
  );

  // ------------------------------------------------------------ relay linking
  const game = await open(wsFor("game", "TEST"));
  await waitFor(game, (m) => m.type === "hello" && m.room === "TEST");

  const pad = await open(wsFor("pad", "TEST"), { origin: relaySelfOrigin });
  // The game receives a pads count once the phone joins.
  const count = await waitFor(game, (m) => m.type === "pads" && m.count === 1);
  check("same-origin relay controller joins and phone join is announced", count.count === 1);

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
  const pad2 = await open(wsFor("pad", "TEST"));
  const replay = await waitFor(pad2, (m) => m.type === "status");
  check("late phone receives the last telemetry", replay.speed === 88);

  pad.close();
  pad2.close();
  game.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("empty rooms are released", relay.relay.rooms.size === 0);

  // A phone can join before the game: it waits, then gets a live notification
  // when the game arrives, and another when the game leaves.
  const latePad = await open(wsFor("pad", "LATE"));
  const waiting = await waitFor(latePad, (m) => m.type === "game");
  check("early phone waits for the game", waiting.connected === false);
  const lateGame = await open(wsFor("game", "LATE"));
  const arrived = await waitFor(latePad, (m) => m.type === "game" && m.connected === true);
  check("late game is announced to a waiting phone", arrived.connected === true);
  lateGame.close();
  const departed = await waitFor(latePad, (m) => m.type === "game" && m.connected === false);
  check("game departure is announced to the phone", departed.connected === false);
  latePad.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("late room is released", relay.relay.rooms.size === 0);

  // A phone already in a room survives the game leaving and is re-linked when
  // the game reconnects to the same code; input sent while the game is away
  // is dropped instead of being buffered into the next session.
  const rejoinPad = await open(wsFor("pad", "REJN"));
  await waitFor(rejoinPad, (m) => m.type === "game" && m.connected === false);
  const rejoinGame1 = await open(wsFor("game", "REJN"));
  await waitFor(rejoinGame1, (m) => m.type === "hello" && m.room === "REJN");
  const rejoinPads1 = await waitFor(rejoinGame1, (m) => m.type === "pads" && m.count === 1);
  const rejoinLinked1 = await waitFor(rejoinPad, (m) => m.type === "game" && m.connected === true);
  check(
    "game join re-links a waiting phone",
    rejoinPads1.count === 1 && rejoinLinked1.connected === true
  );
  rejoinGame1.close();
  const rejoinDropped = await waitFor(rejoinPad, (m) => m.type === "game" && m.connected === false);
  check("phone stays in the room when the game disconnects", rejoinDropped.connected === false);
  rejoinPad.send(JSON.stringify({ type: "input", steer: 1, throttle: 1, brake: 0, handbrake: false }));
  const rejoinGame2 = await open(wsFor("game", "REJN"));
  const rejoinHello2 = await waitFor(rejoinGame2, (m) => m.type === "hello" && m.room === "REJN");
  const rejoinPads2 = await waitFor(rejoinGame2, (m) => m.type === "pads" && m.count === 1);
  const rejoinLinked2 = await waitFor(rejoinPad, (m) => m.type === "game" && m.connected === true);
  check(
    "game rejoin to the same code relinks the phone",
    rejoinHello2.room === "REJN" && rejoinPads2.count === 1 && rejoinLinked2.connected === true
  );
  check(
    "input sent while the game was away is not buffered",
    !rejoinGame2.seen.some((message) => message.type === "input")
  );
  rejoinPad.send(JSON.stringify({ type: "input", steer: 0.25, throttle: 0.5, brake: 0, handbrake: false }));
  const rejoinInput = await waitFor(rejoinGame2, (m) => m.type === "input");
  check(
    "rejoined phone input reaches the new game",
    rejoinInput.steer === 0.25 && rejoinInput.throttle === 0.5
  );
  rejoinPad.close();
  rejoinGame2.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("rejoin room is released", relay.relay.rooms.size === 0);

  // A fresh game tab for the same room replaces the stale game socket and
  // takes over the pads without asking the phone to re-pair.
  const staleGame = await open(wsFor("game", "REPL"));
  await waitFor(staleGame, (m) => m.type === "hello" && m.room === "REPL");
  const replPad = await open(wsFor("pad", "REPL"));
  await waitFor(staleGame, (m) => m.type === "pads" && m.count === 1);
  const freshGame = await open(wsFor("game", "REPL"));
  await waitFor(freshGame, (m) => m.type === "hello" && m.room === "REPL");
  const replPads = await waitFor(freshGame, (m) => m.type === "pads" && m.count === 1);
  const replaced = await waitFor(staleGame, (m) => m.type === "error");
  check(
    "a newer game session replaces the old socket",
    replPads.count === 1 && replaced.message.includes("Replaced")
  );
  replPad.send(JSON.stringify({ type: "input", steer: 0.5, throttle: 0, brake: 0, handbrake: false }));
  const replInput = await waitFor(freshGame, (m) => m.type === "input");
  check("replacement game receives the pad input", replInput.steer === 0.5);
  staleGame.close();
  replPad.close();
  freshGame.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("replacement room is released", relay.relay.rooms.size === 0);

  // ------------------------------------------------ relay abuse caps/limits
  {
    const capRelay = await startRelay({
      root: REPO_ROOT,
      allowedOrigins: [viteOrigin],
      lan: "192.0.2.10",
      maxRooms: 1,
    });
    try {
      const capInfo = (await fetchInfo(capRelay.port, viteOrigin)).body;
      const capToken = capInfo.token;
      const firstGame = await open(
        wsUrl(capRelay.port, { role: "game", room: "AAAA", token: capToken })
      );
      await waitFor(firstGame, (m) => m.type === "hello" && m.room === "AAAA");
      const deniedRoom = await rejectUpgrade(
        wsUrl(capRelay.port, { role: "game", room: "BBBB", token: capToken })
      );
      check(
        "room cap rejects a new room with 503 without creating it",
        deniedRoom.status === 503 &&
          capRelay.relay.rooms.size === 1 &&
          capRelay.relay.rooms.has("AAAA") &&
          !capRelay.relay.rooms.has("BBBB"),
        `status=${deniedRoom.status} rooms=${capRelay.relay.rooms.size}`
      );
      const existingPad = await open(
        wsUrl(capRelay.port, { role: "pad", room: "AAAA", token: capToken })
      );
      await waitFor(existingPad, (m) => m.type === "hello" && m.role === "pad");
      check(
        "room cap still allows a pad to join an existing room",
        capRelay.relay.rooms.get("AAAA")?.pads.size === 1
      );
      closeSocket(existingPad);
      closeSocket(firstGame);
      await new Promise((resolve) => setTimeout(resolve, 150));
      check("room cap room is released after all sockets leave", capRelay.relay.rooms.size === 0);
      const nextGame = await open(
        wsUrl(capRelay.port, { role: "game", room: "BBBB", token: capToken })
      );
      await waitFor(nextGame, (m) => m.type === "hello" && m.room === "BBBB");
      check("room cap allows a new room once a slot is free", capRelay.relay.rooms.has("BBBB"));
      closeSocket(nextGame);
    } finally {
      await capRelay.close();
    }
  }

  {
    const padCapRelay = await startRelay({
      root: REPO_ROOT,
      allowedOrigins: [viteOrigin],
      lan: "192.0.2.10",
      maxPadsPerRoom: 1,
    });
    try {
      const padInfo = (await fetchInfo(padCapRelay.port, viteOrigin)).body;
      const padToken = padInfo.token;
      const capGame = await open(
        wsUrl(padCapRelay.port, { role: "game", room: "CCCC", token: padToken })
      );
      await waitFor(capGame, (m) => m.type === "hello" && m.room === "CCCC");
      const capPad1 = await open(
        wsUrl(padCapRelay.port, { role: "pad", room: "CCCC", token: padToken })
      );
      await waitFor(capPad1, (m) => m.type === "hello" && m.role === "pad");
      const capPad2 = await rejectUpgrade(
        wsUrl(padCapRelay.port, { role: "pad", room: "CCCC", token: padToken })
      );
      check(
        "pad cap rejects a second pad with 503 without mutating the room",
        capPad2.status === 503 && padCapRelay.relay.rooms.get("CCCC")?.pads.size === 1,
        `status=${capPad2.status}`
      );
      closeSocket(capPad1);
      await new Promise((resolve) => setTimeout(resolve, 150));
      const capPad3 = await open(
        wsUrl(padCapRelay.port, { role: "pad", room: "CCCC", token: padToken })
      );
      await waitFor(capPad3, (m) => m.type === "hello" && m.role === "pad");
      check(
        "pad slot reopens after a phone leaves",
        padCapRelay.relay.rooms.get("CCCC")?.pads.size === 1
      );
      closeSocket(capPad3);
      closeSocket(capGame);
    } finally {
      await padCapRelay.close();
    }
  }

  {
    const httpLimitRelay = await startRelay({
      root: REPO_ROOT,
      allowedOrigins: [viteOrigin],
      lan: "192.0.2.10",
      rateLimit: { windowMs: 60000, maxHttp: 2, maxFailedWs: 20 },
    });
    try {
      const infoLimited = await fetchInfo(httpLimitRelay.port, viteOrigin);
      const healthAllowed = await httpGet(httpLimitRelay.port, "/health");
      const healthLimited = await httpGet(httpLimitRelay.port, "/health");
      const limitedBody = await healthLimited.text();
      await healthAllowed.text();
      const retryAfter = Number(healthLimited.headers.get("retry-after"));
      check(
        "HTTP rate limit returns 429 with Retry-After on excess",
        infoLimited.response.status === 200 &&
          healthAllowed.status === 200 &&
          healthLimited.status === 429 &&
          Number.isInteger(retryAfter) &&
          retryAfter >= 1 &&
          limitedBody === "Too many requests",
        `statuses=${infoLimited.response.status},${healthAllowed.status},${healthLimited.status} retryAfter=${healthLimited.headers.get("retry-after")}`
      );
    } finally {
      await httpLimitRelay.close();
    }
  }

  {
    const wsLimitRelay = await startRelay({
      root: REPO_ROOT,
      allowedOrigins: [viteOrigin],
      lan: "192.0.2.10",
      rateLimit: { windowMs: 60000, maxHttp: 600, maxFailedWs: 2 },
    });
    try {
      const wsLimitInfo = (await fetchInfo(wsLimitRelay.port, viteOrigin)).body;
      const wsLimitToken = wsLimitInfo.token;
      const wrong = wsLimitToken === "f".repeat(32) ? "e".repeat(32) : "f".repeat(32);
      const failed1 = await rejectUpgrade(
        wsUrl(wsLimitRelay.port, { role: "pad", room: "DDDD", token: wrong })
      );
      const failed2 = await rejectUpgrade(
        wsUrl(wsLimitRelay.port, { role: "pad", room: "DDDD", token: "short" })
      );
      const limited = await rejectUpgrade(
        wsUrl(wsLimitRelay.port, { role: "pad", room: "DDDD", token: wsLimitToken })
      );
      const retryAfter = Number(limited.retryAfter);
      check(
        "failed WebSocket join limiter returns 429 even for valid credentials",
        failed1.status === 401 &&
          failed2.status === 401 &&
          limited.status === 429 &&
          Number.isInteger(retryAfter) &&
          retryAfter >= 1 &&
          wsLimitRelay.relay.rooms.size === 0,
        `statuses=${failed1.status},${failed2.status},${limited.status} retryAfter=${limited.retryAfter}`
      );
    } finally {
      await wsLimitRelay.close();
    }
  }

  // -------------------------------------------------------------- browser test
  browser = await launchChromium(chromium);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    // The phone controller is served over HTTPS with a self-signed certificate
    // so DeviceOrientationEvent exists; accept it in the test browser.
    ignoreHTTPSErrors: true,
  });
  await applyPageConfig(context, {
    relayPort: relay.port,
    relayHttpsPort: relay.httpsPort,
  });
  const page = await context.newPage();
  const pageCollector = attachErrorCollector(page);
  let phonePage = null;
  await page.goto(viteServer.baseUrl, { waitUntil: "load" });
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
      parentIsBody: modal.parentElement === document.body,
    };
  });
  check(
    "controls modal opens with a full mapping form",
    opened.open &&
      opened.options >= 1 &&
      opened.axisOptions === 9 &&
      opened.deadzone === "6" &&
      opened.parentIsBody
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
      merged.merged.steerAnalog === true &&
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
  const pairingUrl = new URL(pairing.url);
  check(
    "phone pairing shows a room, token link and QR code",
    /^[A-Z0-9]{4}$/.test(pairing.room) &&
      pairingUrl.searchParams.get("room") === pairing.room &&
      pairingUrl.searchParams.get("token") === liveToken &&
      pairing.url.includes(`room=${pairing.room}`) &&
      pairing.url.includes(`token=${liveTokenQuery}`) &&
      pairing.qr
  );
  const pairingHost = pairingUrl.hostname;
  check(
    "pairing link uses the LAN address, not loopback",
    pairingHost === liveInfo.lan &&
      !["localhost", "127.0.0.1", "[::1]"].includes(pairingHost)
  );
  check(
    "pairing link uses HTTPS so gyro steering has a secure context",
    pairingUrl.protocol === "https:" &&
      Number(pairingUrl.port) === liveInfo.httpsPort &&
      liveInfo.secure === true &&
      relay.httpsPort > 0 &&
      liveInfo.httpsPort === relay.httpsPort &&
      liveInfo.port === relay.port
  );
  const pairingSaved = await page.evaluate(() => ({
    storedRoom: localStorage.getItem("tarmac.phone.room"),
    storedUrl: localStorage.getItem("tarmac.phone.url"),
    pairingHidden: document.getElementById("phone-pairing").hidden,
    connectHidden: document.getElementById("phone-connect").hidden,
    connectDisabled: document.getElementById("phone-connect").disabled,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    hudDot: document.getElementById("hud-phone-dot").className,
    qr: document.querySelector("#phone-qr svg") !== null,
  }));
  check(
    "pairing state is saved and shown while waiting",
    pairingSaved.storedRoom === pairing.room &&
      pairingSaved.storedUrl === pairing.url &&
      pairingSaved.qr &&
      !pairingSaved.pairingHidden &&
      !pairingSaved.connectHidden &&
      pairingSaved.connectDisabled &&
      pairingSaved.connectLabel === "WAITING FOR PHONE" &&
      pairingSaved.status === "WAITING FOR PHONE" &&
      pairingSaved.hudLabel === "PHONE WAITING" &&
      pairingSaved.hudDot.includes("connecting")
  );
  await page.screenshot({
    path: "C:/Users/utsab/AppData/Local/Temp/opencode/tarmac-controls.png",
  });

  phoneSocket = await open(wsFor("pad", pairing.room));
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
  const liveHud = await page.evaluate(() => ({
    label: document.getElementById("hud-phone-label").textContent,
    dot: document.getElementById("hud-phone-dot").className,
    title: document.getElementById("hud-phone").title,
    connectDisabled: document.getElementById("phone-connect").disabled,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
  }));
  check(
    "HUD phone pill and controls reflect the linked phone",
    liveHud.label === "PHONE LINKED" &&
      liveHud.dot.includes("online") &&
      liveHud.title.includes(pairing.room) &&
      liveHud.connectDisabled &&
      liveHud.connectLabel === "PHONE LINKED" &&
      liveHud.status === "1 PHONE LINKED"
  );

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

  // Resuming from the pause card restores the racing HUD; the HUD phone pill
  // auto-pauses an active race and opens the controls sheet, where the link
  // can be dropped and re-established on the same pairing code.
  await page.click("#resume-button");
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.running && !snap.paused;
    },
    null,
    { timeout: 5000 }
  );
  const racingHud = await page.evaluate(() => ({
    racing: document.body.classList.contains("racing"),
    overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
    pauseHidden: document.getElementById("pause-view").hidden,
    pointerEvents: getComputedStyle(document.getElementById("hud-phone")).pointerEvents,
    label: document.getElementById("hud-phone-label").textContent,
  }));
  check(
    "resume restores the racing HUD with a clickable phone pill",
    racingHud.racing &&
      racingHud.overlayHidden &&
      racingHud.pauseHidden &&
      racingHud.pointerEvents === "auto" &&
      racingHud.label === "PHONE LINKED"
  );

  await page.click("#hud-phone");
  await page.waitForFunction(
    () => !document.getElementById("controls-modal").hidden,
    null,
    { timeout: 5000 }
  );
  const hudPause = await page.evaluate(() => {
    const snap = window.__tarmac.snapshot();
    return {
      running: snap.running,
      paused: snap.paused,
      modalHidden: document.getElementById("controls-modal").hidden,
      pauseHidden: document.getElementById("pause-view").hidden,
      overlayHidden: document.getElementById("overlay").classList.contains("hidden"),
      racing: document.body.classList.contains("racing"),
      note: document.getElementById("controls-note").textContent,
    };
  });
  check(
    "HUD phone pill auto-pauses the race and opens controls",
    hudPause.running &&
      hudPause.paused &&
      !hudPause.modalHidden &&
      !hudPause.pauseHidden &&
      !hudPause.overlayHidden &&
      !hudPause.racing
  );

  await page.click("#phone-disconnect");
  await waitFor(phoneSocket, (m) => m.type === "game" && m.connected === false);
  const disconnected = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    urlText: document.getElementById("phone-url").textContent,
    pairingHidden: document.getElementById("phone-pairing").hidden,
    connectHidden: document.getElementById("phone-connect").hidden,
    connectDisabled: document.getElementById("phone-connect").disabled,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
    note: document.getElementById("controls-note").textContent,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    storedRoom: localStorage.getItem("tarmac.phone.room"),
    storedUrl: localStorage.getItem("tarmac.phone.url"),
  }));
  check(
    "disconnect keeps the saved pairing and offers reconnect",
    disconnected.state.status === "idle" &&
      disconnected.state.room === pairing.room &&
      disconnected.state.url === pairing.url &&
      disconnected.state.pads === 0 &&
      disconnected.roomText === pairing.room &&
      disconnected.urlText === pairing.url &&
      !disconnected.pairingHidden &&
      !disconnected.connectHidden &&
      !disconnected.connectDisabled &&
      disconnected.connectLabel === "RECONNECT PHONE" &&
      disconnected.status === "DISCONNECTED" &&
      disconnected.note === "PHONE LINK CLOSED" &&
      disconnected.hudLabel === "PHONE" &&
      disconnected.storedRoom === pairing.room &&
      disconnected.storedUrl === pairing.url
  );

  await page.click("#phone-connect");
  await page.waitForFunction(
    () => window.__tarmac.remoteState.status === "connected",
    null,
    { timeout: 10000 }
  );
  await waitFor(phoneSocket, (m) => m.type === "game" && m.connected === true);
  const reconnected = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    urlText: document.getElementById("phone-url").textContent,
    pairingHidden: document.getElementById("phone-pairing").hidden,
    connectDisabled: document.getElementById("phone-connect").disabled,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    hudDot: document.getElementById("hud-phone-dot").className,
    storedRoom: localStorage.getItem("tarmac.phone.room"),
    storedUrl: localStorage.getItem("tarmac.phone.url"),
  }));
  phoneSocket.send(
    JSON.stringify({ type: "input", steer: 0.3, throttle: 0.55, brake: 0, handbrake: false })
  );
  await page.waitForTimeout(150);
  const afterReconnect = await page.evaluate(() => window.__tarmac.controls);
  check(
    "reconnect reuses the same pairing code and relays input",
    reconnected.state.status === "connected" &&
      reconnected.state.room === pairing.room &&
      reconnected.state.url === pairing.url &&
      reconnected.state.pads === 1 &&
      reconnected.roomText === pairing.room &&
      reconnected.urlText === pairing.url &&
      !reconnected.pairingHidden &&
      reconnected.connectDisabled &&
      reconnected.connectLabel === "PHONE LINKED" &&
      reconnected.status === "1 PHONE LINKED" &&
      reconnected.hudLabel === "PHONE LINKED" &&
      reconnected.hudDot.includes("online") &&
      reconnected.storedRoom === pairing.room &&
      reconnected.storedUrl === pairing.url &&
      afterReconnect.remote.active &&
      afterReconnect.remote.throttle === 0.55 &&
      afterReconnect.remote.steer === 0.3
  );

  await page.keyboard.press("Escape");
  const afterEscape = await page.evaluate(() => {
    const snap = window.__tarmac.snapshot();
    return {
      modalHidden: document.getElementById("controls-modal").hidden,
      pauseHidden: document.getElementById("pause-view").hidden,
      running: snap.running,
      paused: snap.paused,
    };
  });
  check(
    "Escape closes controls after reconnect and keeps the race paused",
    afterEscape.modalHidden &&
      !afterEscape.pauseHidden &&
      afterEscape.running &&
      afterEscape.paused
  );

  await page.click("#pause-phone");
  const pausePhoneOpened = await page.evaluate(() => {
    const snap = window.__tarmac.snapshot();
    return {
      modalHidden: document.getElementById("controls-modal").hidden,
      pauseHidden: document.getElementById("pause-view").hidden,
      running: snap.running,
      paused: snap.paused,
    };
  });
  check(
    "pause phone button opens controls",
    !pausePhoneOpened.modalHidden &&
      !pausePhoneOpened.pauseHidden &&
      pausePhoneOpened.running &&
      pausePhoneOpened.paused
  );

  // The real phone page must boot from the served URL, link to the room and
  // send pointer input through the same relay.
  phonePage = await context.newPage();
  await phonePage.setViewportSize({ width: 390, height: 844 });
  // Record outgoing input frames (re-applied on every reload) so the gyro block
  // can assert a tilt is pushed the moment it happens, not on the 30 Hz tick.
  await phonePage.addInitScript(() => {
    window.__phoneSent = [];
    const originalSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      try {
        const message = JSON.parse(data);
        if (message.type === "input") {
          window.__phoneSent.push({ t: performance.now(), steer: message.steer });
        }
      } catch {
        /* non-JSON frames are not ours */
      }
      return originalSend.call(this, data);
    };
  });
  const phoneCollector = attachErrorCollector(phonePage);

  // Measures the controller in its logical (presented) frame. When the shell
  // is forced into the other orientation it is rotated 90deg clockwise inside
  // the fixed viewport, so logical left/top come from physical top/right.
  const readPhoneLayout = () =>
    phonePage.evaluate(() => {
      const rawRect = (el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      };
      const forced =
        document.body.classList.contains("force-landscape") ||
        document.body.classList.contains("force-portrait");
      const mapRect = (r) => {
        if (!forced) return r;
        const w = window.innerWidth;
        return {
          left: r.top,
          top: w - r.right,
          right: r.bottom,
          bottom: w - r.left,
          width: r.height,
          height: r.width,
        };
      };
      const rect = (el) => mapRect(rawRect(el));
      const byId = (id) => rect(document.getElementById(id));
      const vw = forced ? window.innerHeight : window.innerWidth;
      const vh = forced ? window.innerWidth : window.innerHeight;
      const shell = document.querySelector(".shell");
      const parts = {
        header: rect(shell.querySelector(":scope > header")),
        brand: rect(shell.querySelector(".brand")),
        topRight: rect(shell.querySelector(".top-right")),
        telemetry: rect(shell.querySelector(".telemetry")),
        steerWrap: rect(document.getElementById("steer-pad").parentElement),
        wheel: byId("wheel"),
        throttle: byId("throttle"),
        brake: byId("brake"),
        start: byId("start"),
        handbrake: byId("handbrake"),
        pause: byId("pause"),
        camera: byId("camera"),
        gyro: byId("gyro"),
        toggle: byId("layout-toggle"),
        roomChip: byId("room-chip"),
        link: rect(shell.querySelector(".link")),
      };
      const fits = Object.values(parts).every(
        (r) =>
          r.left >= -0.5 &&
          r.top >= -0.5 &&
          r.right <= vw + 0.5 &&
          r.bottom <= vh + 0.5 &&
          r.width > 0 &&
          r.height > 0
      );
      const timeEl = document.getElementById("time");
      const toggleEl = document.getElementById("layout-toggle");
      const toggleLabelEl = document.getElementById("layout-toggle-label");
      const toggleRect = parts.toggle;
      const hit = getComputedStyle(toggleEl, "::before");
      const tray = document.getElementById("gyro-tray");
      const wrapRect = parts.steerWrap;
      const trayRect = rect(tray);
      const zeroRect = byId("gyro-zero");
      const sensRect = byId("gyro-sens");
      const shellRaw = rawRect(shell);
      return {
        vw,
        vh,
        physicalWidth: window.innerWidth,
        physicalHeight: window.innerHeight,
        forced,
        forceLandscape: document.body.classList.contains("force-landscape"),
        forcePortrait: document.body.classList.contains("force-portrait"),
        shellLandscape: shell.classList.contains("landscape"),
        dataLayout: document.body.dataset.layout,
        storedLayout: localStorage.getItem("tarmac.phone.layout"),
        shellTransform: getComputedStyle(shell).transform,
        shellRaw,
        shellFillsPhysical:
          Math.abs(shellRaw.left) <= 0.5 &&
          Math.abs(shellRaw.top) <= 0.5 &&
          Math.abs(shellRaw.width - window.innerWidth) <= 0.5 &&
          Math.abs(shellRaw.height - window.innerHeight) <= 0.5,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        fits,
        parts,
        telemetryCells: Array.from(shell.querySelectorAll(".telemetry > div")).map(rect),
        timeClipped: timeEl.scrollWidth > timeEl.clientWidth + 1,
        clippedCommands: Array.from(shell.querySelectorAll(".bottom-bar .command"))
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.id),
        bannerHidden: document.getElementById("game-banner").hidden,
        toggle: {
          label: toggleLabelEl.textContent,
          ariaLabel: toggleEl.getAttribute("aria-label"),
          title: toggleEl.title,
          target: toggleEl.dataset.target,
          type: toggleEl.getAttribute("type"),
          labelDisplay: getComputedStyle(toggleLabelEl).display,
          iconWidth: toggleEl.querySelector("svg").getBoundingClientRect().width,
          width: toggleRect.width,
          height: toggleRect.height,
          hitWidth: toggleRect.width - parseFloat(hit.left) - parseFloat(hit.right),
          hitHeight: toggleRect.height - parseFloat(hit.top) - parseFloat(hit.bottom),
          touchAction: getComputedStyle(toggleEl).touchAction,
        },
        gyro: {
          trayHidden: tray.hidden,
          label: document.getElementById("gyro").textContent,
          pressed: document.getElementById("gyro").getAttribute("aria-pressed"),
          active: shell.classList.contains("gyro-on"),
          hint: document.getElementById("steer-hint").textContent,
          steer: document.getElementById("steer-value").textContent,
          pointerEvents: getComputedStyle(document.getElementById("steer-pad")).pointerEvents,
          trayInside:
            trayRect.left >= wrapRect.left - 0.5 &&
            trayRect.right <= wrapRect.right + 0.5 &&
            trayRect.top >= wrapRect.top - 0.5 &&
            trayRect.bottom <= wrapRect.bottom + 0.5,
          trayHeight: trayRect.height,
          zeroHeight: zeroRect.height,
          zeroWidth: zeroRect.width,
          sensWidth: sensRect.width,
        },
      };
    });

  // Physical viewport point for a logical (fx, fy) position on the steer pad,
  // accounting for the 90deg clockwise rotation used by forced layouts.
  const steerPadPoint = async (fx, fy) => {
    const pad = await phonePage.evaluate(() => {
      const r = document.getElementById("steer-pad").getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        rotated:
          document.body.classList.contains("force-landscape") ||
          document.body.classList.contains("force-portrait"),
      };
    });
    return pad.rotated
      ? { x: pad.left + (1 - fy) * pad.width, y: pad.top + fx * pad.height }
      : { x: pad.left + fx * pad.width, y: pad.top + fy * pad.height };
  };

  // Waits until the controller has settled into an expected layout mode.
  const waitForPhoneLayout = (expected) =>
    phonePage.waitForFunction(
      (want) => {
        const body = document.body;
        const shell = document.querySelector(".shell");
        return (
          body.classList.contains("force-landscape") === (want === "force-landscape") &&
          body.classList.contains("force-portrait") === (want === "force-portrait") &&
          shell.classList.contains("landscape") ===
            (want === "force-landscape" || want === "natural-landscape")
        );
      },
      expected,
      { timeout: 5000 }
    );

  await phonePage.goto(localUrl(pairing.url), { waitUntil: "load" });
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

  const sameRow = (a, b) => Math.abs(a.top - b.top) <= 2;

  // Horizontal is the default presentation even in a 390x844 portrait
  // viewport: the shell is rotated 90deg clockwise so its logical frame is
  // 844x390, with the same left-steer / right-controls layout as natural
  // landscape and no page overflow.
  const initial = await readPhoneLayout();
  const ip = initial.parts;
  check(
    "portrait phone viewport defaults to forced horizontal presentation",
    initial.physicalWidth === 390 &&
      initial.physicalHeight === 844 &&
      initial.forced &&
      initial.forceLandscape &&
      !initial.forcePortrait &&
      initial.shellLandscape &&
      initial.dataLayout === "landscape" &&
      initial.storedLayout === null &&
      initial.vw === 844 &&
      initial.vh === 390 &&
      initial.shellTransform !== "none" &&
      initial.shellFillsPhysical &&
      initial.scrollWidth <= initial.physicalWidth &&
      initial.scrollHeight <= initial.physicalHeight &&
      initial.bannerHidden,
    JSON.stringify({
      vw: initial.vw,
      vh: initial.vh,
      shell: [initial.forceLandscape, initial.forcePortrait, initial.shellLandscape],
      transform: initial.shellTransform,
      frame: initial.shellRaw,
      scroll: [initial.scrollWidth, initial.scrollHeight],
    })
  );
  check(
    "forced horizontal layout fits every control inside the 844x390 logical frame",
    initial.fits &&
      ip.header.top >= 5.5 &&
      ip.header.right <= initial.vw - 11.5 &&
      ip.steerWrap.left >= 11.5 &&
      ip.steerWrap.bottom <= initial.vh - 5.5 &&
      ip.brand.right <= ip.topRight.left + 0.5 &&
      ip.topRight.right <= ip.header.right + 0.5 &&
      ip.toggle.right <= ip.roomChip.left + 0.5 &&
      ip.roomChip.right <= ip.link.left + 0.5 &&
      !initial.timeClipped &&
      initial.clippedCommands.length === 0,
    JSON.stringify({
      fits: initial.fits,
      clipped: initial.clippedCommands,
      timeClipped: initial.timeClipped,
      header: ip.header,
      toggle: ip.toggle,
      roomChip: ip.roomChip,
    })
  );
  const icells = initial.telemetryCells;
  check(
    "forced horizontal layout keeps steering left and telemetry, pedals, commands on the right",
    ip.steerWrap.left <= 13 &&
      ip.steerWrap.right <= ip.throttle.left - 4 &&
      ip.steerWrap.height >= initial.vh - 60 &&
      ip.steerWrap.width > ip.steerWrap.height * 1.1 &&
      ip.wheel.width >= 190 &&
      ip.wheel.left >= ip.steerWrap.left &&
      ip.wheel.right <= ip.steerWrap.right &&
      ip.wheel.top >= ip.steerWrap.top &&
      ip.wheel.bottom <= ip.steerWrap.bottom &&
      icells.length === 4 &&
      icells.every(
        (cell) => Math.abs(cell.top - icells[0].top) <= 2 && cell.width > 60 && cell.height > 20
      ) &&
      Math.abs(ip.telemetry.left - ip.steerWrap.right) <= 9 &&
      Math.abs(ip.throttle.left - ip.telemetry.left) <= 2 &&
      Math.abs(ip.brake.right - ip.telemetry.right) <= 2 &&
      Math.abs(ip.throttle.top - ip.brake.top) <= 2 &&
      Math.abs(ip.throttle.width - ip.brake.width) <= 2 &&
      ip.throttle.right <= ip.brake.left - 4 &&
      ip.throttle.top >= icells[0].bottom &&
      ip.throttle.height > 160 &&
      ip.throttle.width > 140 &&
      sameRow(ip.start, ip.handbrake) &&
      ip.handbrake.left >= ip.start.right - 1 &&
      sameRow(ip.pause, ip.camera) &&
      sameRow(ip.camera, ip.gyro) &&
      ip.pause.left < ip.camera.left &&
      ip.camera.left < ip.gyro.left &&
      ip.start.top >= ip.throttle.bottom &&
      ip.start.bottom <= ip.pause.top + 1 &&
      ip.start.width > ip.handbrake.width * 1.8 &&
      Math.abs(ip.pause.left - ip.telemetry.left) <= 2 &&
      Math.abs(ip.gyro.right - ip.telemetry.right) <= 2 &&
      [ip.start, ip.handbrake, ip.pause, ip.camera, ip.gyro].every(
        (command) => command.height >= 38 && command.height <= 46
      ),
    JSON.stringify({ steer: ip.steerWrap, throttle: ip.throttle, wheel: ip.wheel })
  );
  await phonePage.focus("#layout-toggle");
  const toggleFocusable = await phonePage.evaluate(
    () => document.activeElement?.id === "layout-toggle"
  );
  check(
    "header layout toggle is accessible in forced horizontal",
    toggleFocusable &&
      initial.toggle.label === "PORTRAIT" &&
      initial.toggle.ariaLabel === "Switch to portrait layout" &&
      initial.toggle.title === "Switch to portrait layout" &&
      initial.toggle.target === "portrait" &&
      initial.toggle.type === "button" &&
      initial.toggle.labelDisplay !== "none" &&
      initial.toggle.iconWidth > 0 &&
      initial.toggle.touchAction === "manipulation" &&
      initial.toggle.hitWidth >= 43.5 &&
      initial.toggle.hitHeight >= 43.5,
    JSON.stringify(initial.toggle)
  );

  // The header toggle opts out of horizontal presentation: the persisted
  // portrait preference renders the natural portrait layout on a portrait
  // viewport with the toggle reduced to its rotate icon.
  await phonePage.click("#layout-toggle");
  await waitForPhoneLayout("portrait");
  const toggled = await readPhoneLayout();
  check(
    "layout toggle switches a portrait viewport to natural portrait and persists it",
    !toggled.forced &&
      !toggled.forceLandscape &&
      !toggled.forcePortrait &&
      !toggled.shellLandscape &&
      toggled.dataLayout === "portrait" &&
      toggled.storedLayout === "portrait" &&
      toggled.shellTransform === "none" &&
      toggled.shellFillsPhysical &&
      toggled.toggle.label === "LANDSCAPE" &&
      toggled.toggle.ariaLabel === "Switch to landscape layout" &&
      toggled.toggle.title === "Switch to landscape layout" &&
      toggled.toggle.target === "landscape" &&
      toggled.toggle.labelDisplay === "none" &&
      toggled.toggle.iconWidth > 0 &&
      toggled.toggle.hitWidth >= 43.5 &&
      toggled.toggle.hitHeight >= 43.5 &&
      toggled.vw === 390 &&
      toggled.vh === 844 &&
      toggled.fits &&
      toggled.scrollWidth <= toggled.vw &&
      toggled.scrollHeight <= toggled.vh &&
      !toggled.timeClipped &&
      toggled.clippedCommands.length === 0,
    JSON.stringify({
      toggle: toggled.toggle,
      vw: toggled.vw,
      vh: toggled.vh,
      fits: toggled.fits,
      stored: toggled.storedLayout,
    })
  );

  // Portrait fallback stays fully supported: everything fits a 390x844 phone
  // without scrolling, with a full-width tall steer pad, side-by-side pedals
  // and a two-row command bar (START + handbrake, then PAUSE / CAMERA / GYRO).
  const portrait = toggled;
  const pp = portrait.parts;
  const cells = portrait.telemetryCells;
  check(
    "portrait phone layout fits one screen without scrolling",
    portrait.vw === 390 &&
      portrait.vh === 844 &&
      portrait.scrollWidth <= portrait.vw &&
      portrait.scrollHeight <= portrait.vh &&
      portrait.fits
  );
  check(
    "portrait steering pad spans the width with a large wheel",
    pp.steerWrap.width >= portrait.vw - 32 &&
      pp.steerWrap.height > 140 &&
      pp.wheel.width > 120 &&
      pp.wheel.height > 120
  );
  check(
    "portrait pedals sit side by side as tall targets",
    Math.abs(pp.throttle.top - pp.brake.top) <= 2 &&
      Math.abs(pp.throttle.width - pp.brake.width) <= 2 &&
      pp.throttle.right <= pp.brake.left + 1 &&
      pp.throttle.height > 100 &&
      pp.brake.height > 100 &&
      pp.throttle.width > 100
  );
  check(
    "portrait command bar groups start and handbrake above the tools",
    sameRow(pp.start, pp.handbrake) &&
      pp.handbrake.left >= pp.start.right - 1 &&
      sameRow(pp.pause, pp.camera) &&
      sameRow(pp.camera, pp.gyro) &&
      pp.pause.left < pp.camera.left &&
      pp.camera.left < pp.gyro.left &&
      pp.start.bottom <= pp.pause.top + 1 &&
      pp.handbrake.bottom <= pp.camera.top + 1 &&
      pp.start.top < pp.pause.top - 10 &&
      pp.start.width > pp.handbrake.width * 1.6
  );
  check(
    "portrait telemetry shows four cells in a single row",
    cells.length === 4 &&
      cells.every(
        (cell) => Math.abs(cell.top - cells[0].top) <= 2 && cell.width > 60 && cell.height > 20
      )
  );

  // The saved portrait preference survives a reload and keeps working there.
  await phonePage.reload({ waitUntil: "load" });
  await phonePage.waitForFunction(
    () => document.getElementById("link-label")?.textContent === "LINKED",
    null,
    { timeout: 10000 }
  );
  await page.waitForFunction(
    (room) => {
      const state = window.__tarmac.remoteState;
      return state.status === "connected" && state.pads === 2 && state.room === room;
    },
    pairing.room,
    { timeout: 12000, polling: 100 }
  );
  const persisted = await readPhoneLayout();
  check(
    "portrait layout preference survives a reload",
    !persisted.forced &&
      !persisted.forceLandscape &&
      !persisted.forcePortrait &&
      !persisted.shellLandscape &&
      persisted.dataLayout === "portrait" &&
      persisted.storedLayout === "portrait" &&
      persisted.toggle.label === "LANDSCAPE" &&
      persisted.toggle.ariaLabel === "Switch to landscape layout" &&
      persisted.vw === 390 &&
      persisted.vh === 844 &&
      persisted.fits &&
      persisted.scrollWidth <= persisted.vw &&
      persisted.scrollHeight <= persisted.vh &&
      !persisted.timeClipped &&
      persisted.clippedCommands.length === 0 &&
      persisted.gyro.trayHidden,
    JSON.stringify({
      forced: [persisted.forceLandscape, persisted.forcePortrait],
      shell: persisted.shellLandscape,
      stored: persisted.storedLayout,
      fits: persisted.fits,
    })
  );

  const portraitPad = await phonePage.locator("#steer-pad").boundingBox();
  await phonePage.mouse.move(
    portraitPad.x + portraitPad.width * 0.8,
    portraitPad.y + portraitPad.height * 0.5
  );
  await phonePage.mouse.down();
  await page.waitForFunction(() => window.__tarmac.controls.remote.steer > 0.5, null, {
    timeout: 12000,
    polling: 100,
  });
  const portraitSteer = await page.evaluate(() => window.__tarmac.controls.remote.steer);
  await phonePage.mouse.up();
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return !remote.active || Math.abs(remote.steer) < 0.05;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  check(
    "portrait drag steering reaches the game and returns on release",
    portraitSteer > 0.5,
    `steer=${portraitSteer}`
  );

  await phonePage.click("#layout-toggle");
  await waitForPhoneLayout("force-landscape");
  const backToHorizontal = await readPhoneLayout();
  check(
    "layout toggle restores forced horizontal and stores the landscape preference",
    backToHorizontal.forced &&
      backToHorizontal.forceLandscape &&
      backToHorizontal.shellLandscape &&
      backToHorizontal.dataLayout === "landscape" &&
      backToHorizontal.storedLayout === "landscape" &&
      backToHorizontal.shellTransform !== "none" &&
      backToHorizontal.shellFillsPhysical &&
      backToHorizontal.toggle.label === "PORTRAIT" &&
      backToHorizontal.toggle.ariaLabel === "Switch to portrait layout" &&
      backToHorizontal.vw === 844 &&
      backToHorizontal.vh === 390 &&
      backToHorizontal.fits &&
      !backToHorizontal.timeClipped &&
      backToHorizontal.clippedCommands.length === 0,
    JSON.stringify({
      stored: backToHorizontal.storedLayout,
      toggle: backToHorizontal.toggle.label,
      fits: backToHorizontal.fits,
    })
  );

  // Landscape is a first-class layout and, on an already-landscape viewport,
  // stays natural and unrotated: steering fills the left column while
  // telemetry, pedals and the two-row command bar stack on the right, with no
  // gameplay rendered on the phone.
  await phonePage.setViewportSize({ width: 844, height: 390 });
  await waitForPhoneLayout("natural-landscape");
  const landscape = await readPhoneLayout();
  check(
    "natural landscape renders unrotated horizontal with the toggle available",
    !landscape.forced &&
      !landscape.forceLandscape &&
      !landscape.forcePortrait &&
      landscape.shellLandscape &&
      landscape.dataLayout === "landscape" &&
      landscape.storedLayout === "landscape" &&
      landscape.shellTransform === "none" &&
      landscape.shellFillsPhysical &&
      landscape.vw === 844 &&
      landscape.vh === 390 &&
      landscape.toggle.label === "PORTRAIT" &&
      landscape.toggle.ariaLabel === "Switch to portrait layout" &&
      landscape.toggle.title === "Switch to portrait layout" &&
      landscape.toggle.target === "portrait" &&
      landscape.toggle.type === "button" &&
      landscape.toggle.labelDisplay !== "none" &&
      landscape.toggle.iconWidth > 0 &&
      landscape.toggle.touchAction === "manipulation" &&
      landscape.toggle.width > landscape.toggle.height &&
      landscape.toggle.hitWidth >= 43.5 &&
      landscape.toggle.hitHeight >= 43.5 &&
      landscape.parts.brand.right <= landscape.parts.topRight.left + 0.5 &&
      landscape.parts.topRight.right <= landscape.parts.header.right + 0.5,
    JSON.stringify({
      forced: landscape.forced,
      shell: landscape.shellLandscape,
      transform: landscape.shellTransform,
      toggle: landscape.toggle,
    })
  );
  const lp = landscape.parts;
  const lcells = landscape.telemetryCells;
  check(
    "landscape phone layout fits one screen without scrolling",
    landscape.vw === 844 &&
      landscape.vh === 390 &&
      landscape.scrollWidth <= landscape.vw &&
      landscape.scrollHeight <= landscape.vh &&
      landscape.fits &&
      landscape.bannerHidden &&
      !landscape.timeClipped &&
      landscape.clippedCommands.length === 0,
    JSON.stringify({
      clipped: landscape.clippedCommands,
      timeClipped: landscape.timeClipped,
      scroll: [landscape.scrollWidth, landscape.scrollHeight],
    })
  );
  check(
    "landscape steering pad fills the left side with a large wheel",
    lp.steerWrap.left <= 13 &&
      lp.steerWrap.right <= lp.throttle.left - 4 &&
      lp.steerWrap.bottom <= landscape.vh - 5 &&
      lp.steerWrap.height >= landscape.vh - 60 &&
      lp.steerWrap.width > lp.steerWrap.height * 1.1 &&
      lp.wheel.width >= 190 &&
      lp.wheel.left >= lp.steerWrap.left &&
      lp.wheel.right <= lp.steerWrap.right &&
      lp.wheel.top >= lp.steerWrap.top &&
      lp.wheel.bottom <= lp.steerWrap.bottom,
    JSON.stringify({ steer: lp.steerWrap, wheel: lp.wheel })
  );
  check(
    "landscape telemetry and pedals stack in the right column",
    lcells.length === 4 &&
      lcells.every(
        (cell) => Math.abs(cell.top - lcells[0].top) <= 2 && cell.width > 60 && cell.height > 20
      ) &&
      Math.abs(lp.telemetry.left - lp.steerWrap.right) <= 9 &&
      Math.abs(lp.throttle.left - lp.telemetry.left) <= 2 &&
      Math.abs(lp.brake.right - lp.telemetry.right) <= 2 &&
      Math.abs(lp.throttle.top - lp.brake.top) <= 2 &&
      Math.abs(lp.throttle.width - lp.brake.width) <= 2 &&
      lp.throttle.right <= lp.brake.left - 4 &&
      lp.throttle.top >= lcells[0].bottom &&
      lp.throttle.height > 160 &&
      lp.throttle.width > 140 &&
      Math.abs(lp.throttle.left - lp.steerWrap.right) <= 9
  );
  check(
    "landscape commands sit under the pedals as start plus tools",
    sameRow(lp.start, lp.handbrake) &&
      lp.handbrake.left >= lp.start.right - 1 &&
      sameRow(lp.pause, lp.camera) &&
      sameRow(lp.camera, lp.gyro) &&
      lp.pause.left < lp.camera.left &&
      lp.camera.left < lp.gyro.left &&
      lp.start.top >= lp.throttle.bottom &&
      lp.start.bottom <= lp.pause.top + 1 &&
      lp.start.width > lp.handbrake.width * 1.8 &&
      Math.abs(lp.pause.left - lp.telemetry.left) <= 2 &&
      Math.abs(lp.gyro.right - lp.telemetry.right) <= 2 &&
      [lp.start, lp.handbrake, lp.pause, lp.camera, lp.gyro].every(
        (command) => command.height >= 38 && command.height <= 46
      )
  );

  // Dragging the left-hand pad in landscape steers the game.
  await phonePage.mouse.move(
    lp.steerWrap.left + lp.steerWrap.width * 0.78,
    lp.steerWrap.top + lp.steerWrap.height * 0.45
  );
  await phonePage.mouse.down();
  await page.waitForFunction(() => window.__tarmac.controls.remote.steer > 0.45, null, {
    timeout: 5000,
    polling: 100,
  });
  const landscapeSteer = await page.evaluate(() => window.__tarmac.controls.remote.steer);
  await phonePage.mouse.up();
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return !remote.active || Math.abs(remote.steer) < 0.05;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  check(
    "landscape drag steering reaches the game and returns on release",
    landscapeSteer > 0.45,
    `steer=${landscapeSteer}`
  );

  // Gyro mode: synthetic deviceorientation events exercise the real roll
  // projection, neutral calibration, ZERO, sensitivity and screen-angle axes.
  const gyroFire = (beta, gamma) =>
    phonePage.evaluate(
      ([b, g]) => {
        const event = new Event("deviceorientation");
        Object.defineProperty(event, "beta", { value: b });
        Object.defineProperty(event, "gamma", { value: g });
        window.dispatchEvent(event);
        return document.getElementById("steer-value").textContent;
      },
      [beta, gamma]
    );
  const gyroValue = () =>
    phonePage.evaluate(() => parseFloat(document.getElementById("steer-value").textContent));
  const gyroAngle = (angle) =>
    phonePage.evaluate((value) => {
      Object.defineProperty(screen.orientation, "angle", {
        configurable: true,
        get: () => value,
      });
      window.dispatchEvent(new Event("orientationchange"));
    }, angle);
  const gyroUi = () =>
    phonePage.evaluate(() => {
      const tray = document.getElementById("gyro-tray");
      const wrap = document.getElementById("steer-pad").parentElement.getBoundingClientRect();
      const trayRect = tray.getBoundingClientRect();
      return {
        label: document.getElementById("gyro").textContent,
        pressed: document.getElementById("gyro").getAttribute("aria-pressed"),
        active: document.querySelector(".shell").classList.contains("gyro-on"),
        trayHidden: tray.hidden,
        hint: document.getElementById("steer-hint").textContent,
        steer: document.getElementById("steer-value").textContent,
        pointerEvents: getComputedStyle(document.getElementById("steer-pad")).pointerEvents,
        trayInside:
          trayRect.left >= wrap.left - 0.5 &&
          trayRect.right <= wrap.right + 0.5 &&
          trayRect.top >= wrap.top - 0.5 &&
          trayRect.bottom <= wrap.bottom + 0.5,
        trayHeight: trayRect.height,
        zeroHeight: document.getElementById("gyro-zero").getBoundingClientRect().height,
        sensWidth: document.getElementById("gyro-sens").getBoundingClientRect().width,
      };
    });

  await phonePage.click("#gyro");
  await phonePage.waitForFunction(() => !document.getElementById("gyro-tray").hidden, null, {
    timeout: 5000,
  });
  const gyroOn = await gyroUi();
  check(
    "gyro button enables a calibrated steering tray",
    gyroOn.label === "GYRO ON" &&
      gyroOn.pressed === "true" &&
      gyroOn.active &&
      !gyroOn.trayHidden &&
      gyroOn.hint.includes("ROTATE PHONE") &&
      gyroOn.pointerEvents === "none" &&
      gyroOn.trayInside &&
      gyroOn.trayHeight >= 40 &&
      gyroOn.zeroHeight >= 36 &&
      gyroOn.sensWidth > 60,
    JSON.stringify(gyroOn)
  );

  await gyroAngle(90);
  const gyroNeutral = await gyroFire(90, -90);
  const gyroRight = await gyroFire(90, -72);
  const gyroLeft = await gyroFire(90, -108);
  check(
    "landscape gyro roll steers right and left",
    gyroNeutral === "0.00" &&
      Math.abs(parseFloat(gyroRight) - 0.583) < 0.01 &&
      Math.abs(parseFloat(gyroLeft) + 0.583) < 0.01,
    JSON.stringify({ gyroNeutral, gyroRight, gyroLeft })
  );
  await page.waitForFunction(() => window.__tarmac.controls.remote.steer < -0.4, null, {
    timeout: 5000,
    polling: 100,
  });
  check("gyro steering reaches the game", true);

  const sendTiming = await phonePage.evaluate(async () => {
    const sent = window.__phoneSent;
    sent.length = 0;
    const fire = (gamma) => {
      const event = new Event("deviceorientation");
      Object.defineProperty(event, "beta", { value: 90 });
      Object.defineProperty(event, "gamma", { value: gamma });
      window.dispatchEvent(event);
    };
    const started = performance.now();
    fire(-105);
    const immediate = sent.filter((entry) => entry.t >= started);
    const first = immediate[0] ?? null;
    // Restore the pose the ZERO check below expects to calibrate from.
    fire(-108);
    await new Promise((resolve) => setTimeout(resolve, 45));
    return {
      firstDelay: first ? Number((first.t - started).toFixed(2)) : null,
      firstSteer: first?.steer ?? null,
      steerText: document.getElementById("steer-value").textContent,
    };
  });
  check(
    "gyro tilt is sent as it happens, not on the 30 Hz keepalive",
    sendTiming.firstDelay !== null &&
      sendTiming.firstDelay < 8 &&
      Math.abs(sendTiming.firstSteer + 0.479) < 0.01 &&
      Math.abs(parseFloat(sendTiming.steerText) + 0.583) < 0.01,
    JSON.stringify(sendTiming)
  );

  await phonePage.click("#gyro-zero");
  const zeroPose = await gyroValue();
  const zeroSamePose = await gyroFire(90, -108);
  const zeroRight = await gyroFire(90, -90);
  check(
    "ZERO calibrates the current pose as straight",
    Math.abs(zeroPose) < 0.001 &&
      zeroSamePose === "0.00" &&
      Math.abs(parseFloat(zeroRight) - 0.583) < 0.01,
    JSON.stringify({ zeroPose, zeroSamePose, zeroRight })
  );

  await phonePage.click("#gyro-zero");
  const tiltedSteer = await gyroFire(17.2, -42.3);
  check(
    "gyro roll is independent of the phone's tilt-back angle",
    Math.abs(parseFloat(tiltedSteer) - 0.583) < 0.03,
    `steer=${tiltedSteer}`
  );
  const flatSteer = await gyroFire(0, 0);
  check("gyro centres when the phone lies flat", flatSteer === "0.00", `steer=${flatSteer}`);

  await gyroAngle(90);
  await gyroFire(90, -90);
  const baseSteer = await gyroFire(90, -78);
  const sensitivity = await phonePage.evaluate(() => {
    const slider = document.getElementById("gyro-sens");
    slider.value = "2";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    return {
      label: document.getElementById("gyro-sens-value").textContent,
      steer: document.getElementById("steer-value").textContent,
      stored: localStorage.getItem("tarmac.phone.gyroSens"),
    };
  });
  check(
    "gyro sensitivity scales steering and persists",
    Math.abs(parseFloat(baseSteer) - 0.375) < 0.01 &&
      sensitivity.label === "2.0×" &&
      Math.abs(parseFloat(sensitivity.steer) - 0.792) < 0.01 &&
      sensitivity.stored === "2",
    JSON.stringify({ baseSteer, ...sensitivity })
  );
  await phonePage.evaluate(() => {
    const slider = document.getElementById("gyro-sens");
    slider.value = "1";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });

  const axisChecks = [];
  for (const [angle, neutralBeta, neutralGamma, rightBeta, rightGamma] of [
    [90, 90, -90, 90, -78],
    [270, 90, 90, 90, 102],
    [180, -90, 0, -90, -12],
    [0, 90, 0, 90, 12],
  ]) {
    await gyroAngle(angle);
    const neutral = await gyroFire(neutralBeta, neutralGamma);
    const right = await gyroFire(rightBeta, rightGamma);
    axisChecks.push({ angle, neutral, right });
  }
  check(
    "gyro maps roll for portrait and both landscape orientations",
    axisChecks.every(
      (entry) => entry.neutral === "0.00" && Math.abs(parseFloat(entry.right) - 0.375) < 0.01
    ),
    JSON.stringify(axisChecks)
  );

  // DeviceMotion rotation rate leads the fused orientation: while the phone is
  // turning, the predicted angle is sent ahead of the measured pose; when the
  // rotation stops, the lead must vanish and the steady mapping stay exact.
  await gyroAngle(90);
  await gyroFire(90, -90);
  await phonePage.click("#gyro-zero");
  const gyroLead = await phonePage.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const turn = (gamma) => {
      const event = new Event("deviceorientation");
      Object.defineProperty(event, "beta", { value: 90 });
      Object.defineProperty(event, "gamma", { value: gamma });
      window.dispatchEvent(event);
    };
    const spin = (alpha) => {
      const event = new Event("devicemotion");
      Object.defineProperty(event, "rotationRate", {
        value: { alpha, beta: 0, gamma: 0 },
      });
      window.dispatchEvent(event);
    };
    const steer = () => parseFloat(document.getElementById("steer-value").textContent);
    turn(-90);
    spin(-90); // 90 deg/s to the right: alpha is negative on the device z axis
    await wait(24);
    // The fused pose advanced 90 deg/s * 24 ms = 2.16 deg.
    turn(-87.84);
    const predicted = steer();
    spin(-90);
    const reapplied = steer();
    spin(0);
    const stopped = steer();
    await wait(30);
    turn(-87.84);
    spin(0);
    const settled = steer();
    return { predicted, reapplied, stopped, settled };
  });
  check(
    "device motion leads the gyro roll while turning and settles when still",
    gyroLead.predicted > 0.15 &&
      gyroLead.predicted < 0.3 &&
      Math.abs(gyroLead.reapplied - gyroLead.predicted) < 0.001 &&
      Math.abs(gyroLead.stopped - 0.033) < 0.02 &&
      Math.abs(gyroLead.settled - 0.033) < 0.02,
    JSON.stringify(gyroLead)
  );

  await gyroAngle(0);
  const resetSteer = await gyroValue();
  const newNeutral = await gyroFire(90, 30);
  const afterResetRight = await gyroFire(90, 42);
  check(
    "rotating the phone re-arms the gyro neutral",
    resetSteer === 0 &&
      newNeutral === "0.00" &&
      Math.abs(parseFloat(afterResetRight) - 0.375) < 0.01,
    JSON.stringify({ resetSteer, newNeutral, afterResetRight })
  );

  const gyroBeforeDrag = await gyroValue();
  const dragPad = await phonePage.locator("#steer-pad").boundingBox();
  await phonePage.mouse.move(
    dragPad.x + dragPad.width * 0.2,
    dragPad.y + dragPad.height * 0.35
  );
  await phonePage.mouse.down();
  await phonePage.mouse.move(
    dragPad.x + dragPad.width * 0.85,
    dragPad.y + dragPad.height * 0.35,
    { steps: 8 }
  );
  await phonePage.mouse.up();
  await phonePage.waitForTimeout(120);
  const gyroAfterDrag = await gyroValue();
  check(
    "gyro mode disables drag steering",
    Math.abs(gyroBeforeDrag - gyroAfterDrag) < 0.001,
    JSON.stringify({ gyroBeforeDrag, gyroAfterDrag })
  );

  await phonePage.click("#gyro");
  await phonePage.waitForFunction(() => document.getElementById("gyro-tray").hidden, null, {
    timeout: 3000,
  });
  const gyroOff = await gyroUi();
  check(
    "gyro off restores drag steering and recentres",
    gyroOff.label === "GYRO" &&
      gyroOff.pressed === "false" &&
      !gyroOff.active &&
      gyroOff.trayHidden &&
      gyroOff.hint === "DRAG TO STEER" &&
      gyroOff.steer === "0.00" &&
      gyroOff.pointerEvents === "auto",
    JSON.stringify(gyroOff)
  );
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return !remote.active || Math.abs(remote.steer) < 0.05;
    },
    null,
    { timeout: 12000, polling: 100 }
  );

  // The header toggle stays usable while the phone is naturally horizontal:
  // choosing portrait rotates into a fitted portrait frame and choosing
  // landscape returns to the unrotated landscape layout.
  await phonePage.click("#layout-toggle");
  await waitForPhoneLayout("force-portrait");
  const forcedPortrait = await readPhoneLayout();
  check(
    "layout toggle in natural landscape forces a fitted portrait frame",
    forcedPortrait.forcePortrait &&
      !forcedPortrait.forceLandscape &&
      !forcedPortrait.shellLandscape &&
      forcedPortrait.dataLayout === "portrait" &&
      forcedPortrait.shellTransform !== "none" &&
      forcedPortrait.shellFillsPhysical &&
      forcedPortrait.vw === 390 &&
      forcedPortrait.vh === 844 &&
      forcedPortrait.fits &&
      forcedPortrait.scrollWidth <= forcedPortrait.physicalWidth &&
      forcedPortrait.scrollHeight <= forcedPortrait.physicalHeight &&
      !forcedPortrait.timeClipped &&
      forcedPortrait.clippedCommands.length === 0 &&
      forcedPortrait.toggle.label === "LANDSCAPE" &&
      forcedPortrait.toggle.ariaLabel === "Switch to landscape layout" &&
      forcedPortrait.toggle.labelDisplay === "none" &&
      forcedPortrait.toggle.iconWidth > 0 &&
      forcedPortrait.toggle.hitWidth >= 43.5 &&
      forcedPortrait.toggle.hitHeight >= 43.5 &&
      forcedPortrait.storedLayout === "portrait",
    JSON.stringify({
      vw: forcedPortrait.vw,
      vh: forcedPortrait.vh,
      fits: forcedPortrait.fits,
      frame: forcedPortrait.shellRaw,
    })
  );
  await phonePage.click("#layout-toggle");
  await waitForPhoneLayout("natural-landscape");
  const restoredNatural = await readPhoneLayout();
  check(
    "layout toggle returns natural landscape to the unrotated horizontal frame",
    !restoredNatural.forced &&
      restoredNatural.shellLandscape &&
      restoredNatural.shellTransform === "none" &&
      restoredNatural.vw === 844 &&
      restoredNatural.vh === 390 &&
      restoredNatural.fits &&
      restoredNatural.storedLayout === "landscape" &&
      restoredNatural.toggle.label === "PORTRAIT" &&
      restoredNatural.toggle.ariaLabel === "Switch to portrait layout" &&
      restoredNatural.toggle.labelDisplay !== "none"
  );

  // Larger phones in natural landscape keep every control inside the frame.
  await phonePage.setViewportSize({ width: 915, height: 412 });
  await waitForPhoneLayout("natural-landscape");
  const largeLandscape = await readPhoneLayout();
  check(
    "natural landscape fits larger phone viewports like 915x412",
    largeLandscape.vw === 915 &&
      largeLandscape.vh === 412 &&
      !largeLandscape.forced &&
      !largeLandscape.forceLandscape &&
      !largeLandscape.forcePortrait &&
      largeLandscape.shellLandscape &&
      largeLandscape.shellTransform === "none" &&
      largeLandscape.fits &&
      largeLandscape.scrollWidth <= largeLandscape.vw &&
      largeLandscape.scrollHeight <= largeLandscape.vh &&
      !largeLandscape.timeClipped &&
      largeLandscape.clippedCommands.length === 0 &&
      largeLandscape.parts.brand.right <= largeLandscape.parts.topRight.left + 0.5 &&
      largeLandscape.parts.topRight.right <= largeLandscape.parts.header.right + 0.5 &&
      largeLandscape.toggle.hitWidth >= 43.5 &&
      largeLandscape.toggle.hitHeight >= 43.5,
    JSON.stringify({
      fits: largeLandscape.fits,
      clipped: largeLandscape.clippedCommands,
      timeClipped: largeLandscape.timeClipped,
    })
  );

  // Back in a portrait viewport the default is forced horizontal again. Gyro
  // steering must keep working on the rotated frame, with its tray inside the
  // logical steering panel.
  await phonePage.setViewportSize({ width: 390, height: 844 });
  await waitForPhoneLayout("force-landscape");
  await phonePage.click("#gyro");
  await phonePage.waitForFunction(() => !document.getElementById("gyro-tray").hidden, null, {
    timeout: 5000,
  });
  const forcedGyroUi = await readPhoneLayout();
  check(
    "gyro tray fits the forced horizontal frame",
    forcedGyroUi.forced &&
      forcedGyroUi.forceLandscape &&
      forcedGyroUi.shellLandscape &&
      forcedGyroUi.fits &&
      !forcedGyroUi.timeClipped &&
      forcedGyroUi.clippedCommands.length === 0 &&
      forcedGyroUi.gyro.active &&
      !forcedGyroUi.gyro.trayHidden &&
      forcedGyroUi.gyro.label === "GYRO ON" &&
      forcedGyroUi.gyro.pressed === "true" &&
      forcedGyroUi.gyro.hint.includes("ROTATE PHONE") &&
      forcedGyroUi.gyro.pointerEvents === "none" &&
      forcedGyroUi.gyro.trayInside &&
      forcedGyroUi.gyro.trayHeight >= 40 &&
      forcedGyroUi.gyro.zeroHeight >= 36 &&
      forcedGyroUi.gyro.zeroWidth >= 44 &&
      forcedGyroUi.gyro.sensWidth > 60,
    JSON.stringify(forcedGyroUi.gyro)
  );
  await gyroAngle(0);
  const forcedNeutral = await gyroFire(90, 0);
  const forcedRightGyro = await gyroFire(90, 12);
  const forcedLeftGyro = await gyroFire(90, -12);
  check(
    "gyro roll steers left and right in forced landscape",
    forcedNeutral === "0.00" &&
      Math.abs(parseFloat(forcedRightGyro) - 0.375) < 0.01 &&
      Math.abs(parseFloat(forcedLeftGyro) + 0.375) < 0.01,
    JSON.stringify({ forcedNeutral, forcedRightGyro, forcedLeftGyro })
  );
  await phonePage.click("#gyro-zero");
  const forcedZeroPose = await gyroValue();
  const forcedZeroSame = await gyroFire(90, -12);
  const forcedZeroRight = await gyroFire(90, 0);
  check(
    "ZERO recentres gyro steering in forced landscape",
    Math.abs(forcedZeroPose) < 0.001 &&
      forcedZeroSame === "0.00" &&
      Math.abs(parseFloat(forcedZeroRight) - 0.375) < 0.01,
    JSON.stringify({ forcedZeroPose, forcedZeroSame, forcedZeroRight })
  );
  await phonePage.click("#gyro");
  await phonePage.waitForFunction(() => document.getElementById("gyro-tray").hidden, null, {
    timeout: 3000,
  });
  const forcedGyroOff = await readPhoneLayout();
  check(
    "gyro off restores drag steering in forced landscape",
    forcedGyroOff.gyro.label === "GYRO" &&
      forcedGyroOff.gyro.pressed === "false" &&
      !forcedGyroOff.gyro.active &&
      forcedGyroOff.gyro.trayHidden &&
      forcedGyroOff.gyro.hint === "DRAG TO STEER" &&
      forcedGyroOff.gyro.steer === "0.00" &&
      forcedGyroOff.gyro.pointerEvents === "auto" &&
      forcedGyroOff.forced &&
      forcedGyroOff.fits,
    JSON.stringify(forcedGyroOff.gyro)
  );
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return !remote.active || Math.abs(remote.steer) < 0.05;
    },
    null,
    { timeout: 12000, polling: 100 }
  );

  // Dragging in forced landscape moves along the physical vertical axis (the
  // rotated pad's logical horizontal axis); steering must follow that axis and
  // span left to right while the pointer stays down.
  const forcedLeftPoint = await steerPadPoint(0.22, 0.4);
  const forcedRightPoint = await steerPadPoint(0.8, 0.6);
  await phonePage.mouse.move(forcedLeftPoint.x, forcedLeftPoint.y);
  await phonePage.mouse.down();
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return remote.active && remote.steer < -0.4;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  const forcedLeftSteer = await page.evaluate(() => window.__tarmac.controls.remote.steer);
  await phonePage.mouse.move(forcedRightPoint.x, forcedRightPoint.y, { steps: 8 });
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return remote.active && remote.steer > 0.5;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  const forcedRightSteer = await page.evaluate(() => window.__tarmac.controls.remote.steer);
  await phonePage.mouse.up();
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return !remote.active || Math.abs(remote.steer) < 0.05;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  check(
    "forced horizontal drag maps logical left and right and returns on release",
    forcedLeftSteer < -0.4 && forcedRightSteer > 0.5,
    `left=${forcedLeftSteer} right=${forcedRightSteer}`
  );

  const throttleBox = await phonePage.locator("#throttle").boundingBox();
  await phonePage.mouse.move(
    throttleBox.x + throttleBox.width / 2,
    throttleBox.y + throttleBox.height / 2
  );
  await phonePage.mouse.down();
  await page.waitForFunction(
    () => window.__tarmac.controls.remote.throttle > 0.5,
    null,
    { timeout: 5000, polling: 100 }
  );
  check("phone touch throttle reaches the game", true);
  await phonePage.mouse.up();
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return !remote.active || remote.throttle < 0.2;
    },
    null,
    { timeout: 12000, polling: 100 }
  );

  // The room chip opens the pairing gate with the current code filled in.
  // On a portrait phone the gate stays upright in the physical viewport (no
  // forced rotation behind or around it) and closing it restores the forced
  // horizontal controller. Cancel leaves the live connection alone and an
  // invalid code keeps the gate open without touching the room.
  const gateState = () =>
    phonePage.evaluate(() => {
      const gate = document.getElementById("room-gate");
      const card = gate.querySelector(".room-card");
      const input = document.getElementById("room-input");
      const join = document.getElementById("room-join");
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      };
      const inside = (r, outer) =>
        r.left >= outer.left - 0.5 &&
        r.top >= outer.top - 0.5 &&
        r.right <= outer.right + 0.5 &&
        r.bottom <= outer.bottom + 0.5;
      const viewport = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      const gateRect = box(gate);
      const cardRect = box(card);
      return {
        vw: window.innerWidth,
        vh: window.innerHeight,
        gateHidden: gate.hidden,
        cancelHidden: document.getElementById("room-cancel").hidden,
        inputValue: input.value,
        chip: document.getElementById("room-code").textContent,
        forcedLandscape: document.body.classList.contains("force-landscape"),
        forcedPortrait: document.body.classList.contains("force-portrait"),
        shellLandscape: document.querySelector(".shell").classList.contains("landscape"),
        gateTransform: getComputedStyle(gate).transform,
        cardTransform: getComputedStyle(card).transform,
        shellTransform: getComputedStyle(document.querySelector(".shell")).transform,
        gateCoversViewport: inside(viewport, gateRect) && inside(gateRect, viewport),
        cardInsideGate: inside(cardRect, gateRect),
        controlsInsideCard: inside(box(input), cardRect) && inside(box(join), cardRect),
      };
    });
  await phonePage.click("#room-chip");
  const gateOpenLayout = await gateState();
  await phonePage.fill("#room-input", "ZZ");
  await phonePage.click("#room-join");
  const gateInvalid = await phonePage.evaluate(() => ({
    error: document.getElementById("room-error").textContent,
    gateHidden: document.getElementById("room-gate").hidden,
    chip: document.getElementById("room-code").textContent,
    search: window.location.search,
    linkLabel: document.getElementById("link-label").textContent,
    forcedLandscape: document.body.classList.contains("force-landscape"),
    shellLandscape: document.querySelector(".shell").classList.contains("landscape"),
  }));
  await phonePage.click("#room-cancel");
  await waitForPhoneLayout("force-landscape");
  const gateCancelled = await phonePage.evaluate(() => ({
    gateHidden: document.getElementById("room-gate").hidden,
    error: document.getElementById("room-error").textContent,
    chip: document.getElementById("room-code").textContent,
    linkLabel: document.getElementById("link-label").textContent,
    forcedLandscape: document.body.classList.contains("force-landscape"),
    forcedPortrait: document.body.classList.contains("force-portrait"),
    shellLandscape: document.querySelector(".shell").classList.contains("landscape"),
    storedLayout: localStorage.getItem("tarmac.phone.layout"),
  }));
  const gateClosedLayout = await readPhoneLayout();
  const gameDuringGate = await page.evaluate(() => window.__tarmac.remoteState);
  check(
    "room gate opens upright without forced rotation on a portrait phone",
    !gateOpenLayout.gateHidden &&
      !gateOpenLayout.cancelHidden &&
      gateOpenLayout.vw === 390 &&
      gateOpenLayout.vh === 844 &&
      !gateOpenLayout.forcedLandscape &&
      !gateOpenLayout.forcedPortrait &&
      !gateOpenLayout.shellLandscape &&
      gateOpenLayout.gateTransform === "none" &&
      gateOpenLayout.cardTransform === "none" &&
      gateOpenLayout.shellTransform === "none" &&
      gateOpenLayout.gateCoversViewport &&
      gateOpenLayout.cardInsideGate &&
      gateOpenLayout.controlsInsideCard,
    JSON.stringify(gateOpenLayout)
  );
  check(
    "room chip opens a gate that validates and cancels safely",
    !gateOpenLayout.gateHidden &&
      !gateOpenLayout.cancelHidden &&
      gateOpenLayout.inputValue === pairing.room &&
      gateOpenLayout.chip === pairing.room &&
      gateInvalid.error.length > 0 &&
      !gateInvalid.gateHidden &&
      gateInvalid.chip === pairing.room &&
      gateInvalid.search === `?room=${pairing.room}&token=${liveTokenQuery}` &&
      gateInvalid.linkLabel === "LINKED" &&
      !gateInvalid.forcedLandscape &&
      !gateInvalid.shellLandscape &&
      gateCancelled.gateHidden &&
      gateCancelled.error === "" &&
      gateCancelled.chip === pairing.room &&
      gateCancelled.linkLabel === "LINKED" &&
      gameDuringGate.room === pairing.room &&
      gameDuringGate.status === "connected"
  );
  check(
    "closing the room gate restores forced horizontal presentation",
    gateCancelled.forcedLandscape &&
      !gateCancelled.forcedPortrait &&
      gateCancelled.shellLandscape &&
      gateCancelled.storedLayout === "landscape" &&
      gateClosedLayout.forced &&
      gateClosedLayout.forceLandscape &&
      gateClosedLayout.shellLandscape &&
      gateClosedLayout.vw === 844 &&
      gateClosedLayout.vh === 390 &&
      gateClosedLayout.fits &&
      !gateClosedLayout.timeClipped &&
      gateClosedLayout.clippedCommands.length === 0,
    JSON.stringify({
      forced: [gateCancelled.forcedLandscape, gateCancelled.forcedPortrait],
      shell: gateCancelled.shellLandscape,
      fits: gateClosedLayout.fits,
    })
  );

  // Switching rooms while holding the throttle must release every control
  // and clear telemetry, then wait for a game in the new room.
  const otherRoom = pairing.room === "Q8Z9" ? "Z9Q8" : "Q8Z9";
  await phonePage.mouse.move(
    throttleBox.x + throttleBox.width / 2,
    throttleBox.y + throttleBox.height / 2
  );
  await phonePage.mouse.down();
  await phonePage.waitForFunction(
    () =>
      document.getElementById("throttle").classList.contains("active") &&
      document.getElementById("throttle").querySelector("b").textContent === "100%",
    null,
    { timeout: 5000 }
  );
  const switched = await phonePage.evaluate((nextRoom) => {
    // Programmatic clicks keep the pointer captured by the throttle.
    document.getElementById("room-chip").click();
    const input = document.getElementById("room-input");
    input.value = nextRoom.toLowerCase();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const normalized = input.value;
    document.getElementById("room-join").click();
    return {
      normalized,
      gateHidden: document.getElementById("room-gate").hidden,
      cancelHidden: document.getElementById("room-cancel").hidden,
      chip: document.getElementById("room-code").textContent,
      search: window.location.search,
      linkLabel: document.getElementById("link-label").textContent,
      throttleActive: document.getElementById("throttle").classList.contains("active"),
      throttleText: document.getElementById("throttle").querySelector("b").textContent,
      brakeText: document.getElementById("brake").querySelector("b").textContent,
      steerValue: document.getElementById("steer-value").textContent,
      handbrakeOn: document.getElementById("handbrake").classList.contains("on"),
      telemetry: {
        speed: document.getElementById("speed").textContent,
        gear: document.getElementById("gear").textContent,
        lap: document.getElementById("lap").textContent,
        time: document.getElementById("time").textContent,
      },
    };
  }, otherRoom);
  await phonePage.mouse.up();
  await phonePage.waitForFunction(
    () =>
      document.getElementById("link-label").textContent === "WAITING" &&
      document.getElementById("game-banner").hidden === false,
    null,
    { timeout: 10000 }
  );
  await page.waitForFunction(
    () => {
      const state = window.__tarmac.remoteState;
      return state.status === "connected" && state.pads === 1;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  const waitingPhone = await phonePage.evaluate(() => ({
    chip: document.getElementById("room-code").textContent,
    search: window.location.search,
    linkLabel: document.getElementById("link-label").textContent,
    linkDot: document.getElementById("link-dot").className,
    bannerHidden: document.getElementById("game-banner").hidden,
    bannerText: document.getElementById("game-banner").textContent.trim(),
    gateHidden: document.getElementById("room-gate").hidden,
  }));
  const gameAfterSwitch = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    urlText: document.getElementById("phone-url").textContent,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
  }));
  check(
    "switching rooms resets active inputs and telemetry",
    switched.normalized === otherRoom &&
      switched.gateHidden === true &&
      switched.cancelHidden === true &&
      switched.chip === otherRoom &&
      switched.search === `?room=${otherRoom}&token=${liveTokenQuery}` &&
      switched.linkLabel === "CONNECTING" &&
      switched.throttleActive === false &&
      switched.throttleText === "0%" &&
      switched.brakeText === "0%" &&
      switched.steerValue === "0.00" &&
      switched.handbrakeOn === false &&
      switched.telemetry.speed === "0" &&
      switched.telemetry.gear === "N" &&
      switched.telemetry.lap === "1" &&
      switched.telemetry.time === "0:00.000"
  );
  check(
    "switching rooms waits for a game while the old game stays paired",
    waitingPhone.chip === otherRoom &&
      waitingPhone.search === `?room=${otherRoom}&token=${liveTokenQuery}` &&
      waitingPhone.linkLabel === "WAITING" &&
      !waitingPhone.linkDot.includes("online") &&
      waitingPhone.bannerHidden === false &&
      waitingPhone.bannerText.includes("GAME OFFLINE") &&
      waitingPhone.gateHidden &&
      gameAfterSwitch.state.room === pairing.room &&
      gameAfterSwitch.state.status === "connected" &&
      gameAfterSwitch.state.pads === 1 &&
      gameAfterSwitch.roomText === pairing.room &&
      gameAfterSwitch.urlText === pairing.url &&
      gameAfterSwitch.connectLabel === "PHONE LINKED" &&
      gameAfterSwitch.status === "1 PHONE LINKED"
  );

  await phonePage.click("#room-chip");
  const returnGate = await phonePage.evaluate(() => ({
    gateHidden: document.getElementById("room-gate").hidden,
    cancelHidden: document.getElementById("room-cancel").hidden,
    inputValue: document.getElementById("room-input").value,
  }));
  const returned = await phonePage.evaluate((target) => {
    const input = document.getElementById("room-input");
    input.value = target;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("room-join").click();
    return {
      gateHidden: document.getElementById("room-gate").hidden,
      cancelHidden: document.getElementById("room-cancel").hidden,
      chip: document.getElementById("room-code").textContent,
      search: window.location.search,
    };
  }, pairing.room);
  await phonePage.waitForFunction(
    () =>
      document.getElementById("link-label").textContent === "LINKED" &&
      document.getElementById("game-banner").hidden === true,
    null,
    { timeout: 10000 }
  );
  await page.waitForFunction(
    (room) => {
      const state = window.__tarmac.remoteState;
      return state.status === "connected" && state.pads === 2 && state.room === room;
    },
    pairing.room,
    { timeout: 12000, polling: 100 }
  );
  const relinked = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
  }));
  check(
    "returning the phone to the paired room relinks with the saved code",
    !returnGate.gateHidden &&
      !returnGate.cancelHidden &&
      returnGate.inputValue === otherRoom &&
      returned.gateHidden &&
      returned.cancelHidden &&
      returned.chip === pairing.room &&
      returned.search === `?room=${pairing.room}&token=${liveTokenQuery}` &&
      relinked.state.room === pairing.room &&
      relinked.state.url === pairing.url &&
      relinked.state.status === "connected" &&
      relinked.state.pads === 2 &&
      relinked.roomText === pairing.room &&
      relinked.connectLabel === "PHONE LINKED" &&
      relinked.status === "2 PHONES LINKED"
  );

  // Dropping the game side keeps the saved pairing for reconnect and shows
  // the game-offline banner on the phone, which waits in the room.
  await page.evaluate(() => window.__tarmac.remote.disconnect());
  await waitFor(phoneSocket, (m) => m.type === "game" && m.connected === false);
  await phonePage.waitForFunction(
    () =>
      document.getElementById("link-label").textContent === "WAITING" &&
      document.getElementById("game-banner").hidden === false,
    null,
    { timeout: 10000 }
  );
  const dropped = {
    phone: await phonePage.evaluate(() => ({
      linkLabel: document.getElementById("link-label").textContent,
      linkDot: document.getElementById("link-dot").className,
      bannerHidden: document.getElementById("game-banner").hidden,
      bannerText: document.getElementById("game-banner").textContent.trim(),
    })),
    game: await page.evaluate(() => ({
      state: window.__tarmac.remoteState,
      roomText: document.getElementById("phone-room").textContent,
      urlText: document.getElementById("phone-url").textContent,
      pairingHidden: document.getElementById("phone-pairing").hidden,
      connectHidden: document.getElementById("phone-connect").hidden,
      connectDisabled: document.getElementById("phone-connect").disabled,
      connectLabel: document.getElementById("phone-connect-label").textContent,
      status: document.getElementById("phone-status").textContent,
      hudLabel: document.getElementById("hud-phone-label").textContent,
      hudDot: document.getElementById("hud-phone-dot").className,
      storedRoom: localStorage.getItem("tarmac.phone.room"),
      storedUrl: localStorage.getItem("tarmac.phone.url"),
    })),
  };
  check(
    "game disconnect shows the waiting banner and keeps the pairing",
    dropped.phone.linkLabel === "WAITING" &&
      !dropped.phone.linkDot.includes("online") &&
      dropped.phone.bannerHidden === false &&
      dropped.phone.bannerText.includes("GAME OFFLINE") &&
      dropped.game.state.status === "idle" &&
      dropped.game.state.room === pairing.room &&
      dropped.game.state.url === pairing.url &&
      dropped.game.state.pads === 0 &&
      dropped.game.roomText === pairing.room &&
      dropped.game.urlText === pairing.url &&
      !dropped.game.pairingHidden &&
      !dropped.game.connectHidden &&
      !dropped.game.connectDisabled &&
      dropped.game.connectLabel === "RECONNECT PHONE" &&
      dropped.game.status === "DISCONNECTED" &&
      dropped.game.hudLabel === "PHONE" &&
      !dropped.game.hudDot.includes("online") &&
      !dropped.game.hudDot.includes("connecting") &&
      dropped.game.storedRoom === pairing.room &&
      dropped.game.storedUrl === pairing.url
  );

  await page.click("#phone-connect");
  await phonePage.waitForFunction(
    () =>
      document.getElementById("link-label").textContent === "LINKED" &&
      document.getElementById("game-banner").hidden === true,
    null,
    { timeout: 10000 }
  );
  await waitFor(phoneSocket, (m) => m.type === "game" && m.connected === true);
  await page.waitForFunction(
    (room) => {
      const state = window.__tarmac.remoteState;
      return state.status === "connected" && state.pads === 2 && state.room === room;
    },
    pairing.room,
    { timeout: 12000, polling: 100 }
  );
  const gameBack = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    status: document.getElementById("phone-status").textContent,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    hudDot: document.getElementById("hud-phone-dot").className,
  }));
  const phoneBack = await phonePage.evaluate(() => ({
    linkLabel: document.getElementById("link-label").textContent,
    linkDot: document.getElementById("link-dot").className,
    bannerHidden: document.getElementById("game-banner").hidden,
  }));
  check(
    "reconnecting the game relinks the waiting phone on the same code",
    gameBack.state.status === "connected" &&
      gameBack.state.room === pairing.room &&
      gameBack.state.pads === 2 &&
      gameBack.status === "2 PHONES LINKED" &&
      gameBack.connectLabel === "PHONE LINKED" &&
      gameBack.hudLabel === "PHONE LINKED" &&
      gameBack.hudDot.includes("online") &&
      phoneBack.linkLabel === "LINKED" &&
      phoneBack.linkDot.includes("online") &&
      phoneBack.bannerHidden === true
  );

  const throttleBox2 = await phonePage.locator("#throttle").boundingBox();
  await phonePage.mouse.move(
    throttleBox2.x + throttleBox2.width / 2,
    throttleBox2.y + throttleBox2.height / 2
  );
  await phonePage.mouse.down();
  await phonePage.waitForFunction(
    () => document.getElementById("throttle").classList.contains("active"),
    null,
    { timeout: 5000 }
  );
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return remote.active && remote.throttle > 0.5;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  const reconnectedInput = await page.evaluate(() => window.__tarmac.controls);
  await phonePage.mouse.up();
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return !remote.active || remote.throttle < 0.2;
    },
    null,
    { timeout: 12000, polling: 100 }
  );
  check(
    "touch throttle drives the game again after the link returns",
    reconnectedInput.remote.active && reconnectedInput.remote.throttle > 0.5
  );

  // Opening the controller without a room code shows the pairing gate upright
  // in the physical portrait viewport even though horizontal is the saved
  // default; joining from it switches straight to forced horizontal.
  const bareUrl = new URL("/controller", localUrl(pairing.url));
  bareUrl.searchParams.set("token", liveToken);
  await phonePage.goto(bareUrl.href, { waitUntil: "load" });
  await phonePage.waitForFunction(() => !document.getElementById("room-gate").hidden, null, {
    timeout: 5000,
  });
  const initialGate = await phonePage.evaluate(() => {
    const gate = document.getElementById("room-gate");
    const card = gate.querySelector(".room-card");
    const input = document.getElementById("room-input");
    const join = document.getElementById("room-join");
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const inside = (r, outer) =>
      r.left >= outer.left - 0.5 &&
      r.top >= outer.top - 0.5 &&
      r.right <= outer.right + 0.5 &&
      r.bottom <= outer.bottom + 0.5;
    const gateRect = box(gate);
    const cardRect = box(card);
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      gateHidden: gate.hidden,
      forcedLandscape: document.body.classList.contains("force-landscape"),
      forcedPortrait: document.body.classList.contains("force-portrait"),
      shellLandscape: document.querySelector(".shell").classList.contains("landscape"),
      storedLayout: localStorage.getItem("tarmac.phone.layout"),
      gateTransform: getComputedStyle(gate).transform,
      cardTransform: getComputedStyle(card).transform,
      shellTransform: getComputedStyle(document.querySelector(".shell")).transform,
      gateCoversViewport:
        inside(gateRect, { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }) &&
        gateRect.left <= 0.5 &&
        gateRect.top <= 0.5,
      cardInsideGate:
        inside(cardRect, gateRect) &&
        cardRect.right - cardRect.left >= 240 &&
        cardRect.bottom - cardRect.top > 250,
      controlsInsideCard: inside(box(input), cardRect) && inside(box(join), cardRect),
    };
  });
  check(
    "room gate without a code stays upright and unrotated on a portrait phone",
    initialGate.vw === 390 &&
      initialGate.vh === 844 &&
      !initialGate.gateHidden &&
      !initialGate.forcedLandscape &&
      !initialGate.forcedPortrait &&
      !initialGate.shellLandscape &&
      initialGate.storedLayout === "landscape" &&
      initialGate.gateTransform === "none" &&
      initialGate.cardTransform === "none" &&
      initialGate.shellTransform === "none" &&
      initialGate.gateCoversViewport &&
      initialGate.cardInsideGate &&
      initialGate.controlsInsideCard,
    JSON.stringify(initialGate)
  );
  await phonePage.fill("#room-input", pairing.room);
  await phonePage.click("#room-join");
  await waitForPhoneLayout("force-landscape");
  await phonePage.waitForFunction(
    () => document.getElementById("link-label").textContent === "LINKED",
    null,
    { timeout: 10000 }
  );
  const joinedFromGate = await readPhoneLayout();
  const joinedSearch = await phonePage.evaluate(() => window.location.search);
  check(
    "joining from the upright room gate switches straight to forced horizontal",
    joinedFromGate.forced &&
      joinedFromGate.forceLandscape &&
      joinedFromGate.shellLandscape &&
      joinedFromGate.dataLayout === "landscape" &&
      joinedFromGate.storedLayout === "landscape" &&
      joinedFromGate.vw === 844 &&
      joinedFromGate.vh === 390 &&
      joinedFromGate.fits &&
      joinedFromGate.scrollWidth <= joinedFromGate.physicalWidth &&
      joinedFromGate.scrollHeight <= joinedFromGate.physicalHeight &&
      !joinedFromGate.timeClipped &&
      joinedFromGate.clippedCommands.length === 0 &&
      joinedFromGate.bannerHidden &&
      joinedFromGate.toggle.label === "PORTRAIT" &&
      joinedFromGate.toggle.ariaLabel === "Switch to portrait layout" &&
      joinedSearch === `?room=${pairing.room}&token=${liveTokenQuery}`,
    JSON.stringify({
      forced: [joinedFromGate.forceLandscape, joinedFromGate.forcePortrait],
      fits: joinedFromGate.fits,
      toggle: joinedFromGate.toggle.label,
      search: joinedSearch,
    })
  );

  checkCollector("no errors on the phone page", phoneCollector);
  await phonePage.close();

  // Regenerating swaps to a fresh code, keeps the LAN host and QR target,
  // abandons the old room and waits for a phone on the new code.
  const beforeNewCode = await page.evaluate(() => window.__tarmac.remoteState);
  await page.click("#phone-new-code");
  await page.waitForFunction(
    (oldRoom) => {
      const state = window.__tarmac.remoteState;
      return (
        state.status === "waiting" &&
        state.room !== oldRoom &&
        state.url.includes(`room=${state.room}`)
      );
    },
    beforeNewCode.room,
    { timeout: 15000, polling: 100 }
  );
  const afterNewCode = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    urlText: document.getElementById("phone-url").textContent,
    pairingHidden: document.getElementById("phone-pairing").hidden,
    newCodeHidden: document.getElementById("phone-new-code").hidden,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    connectDisabled: document.getElementById("phone-connect").disabled,
    status: document.getElementById("phone-status").textContent,
    note: document.getElementById("controls-note").textContent,
    noteHidden: document.getElementById("controls-note").hidden,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    hudDot: document.getElementById("hud-phone-dot").className,
    qr: document.querySelector("#phone-qr svg") !== null,
    storedRoom: localStorage.getItem("tarmac.phone.room"),
    storedUrl: localStorage.getItem("tarmac.phone.url"),
  }));
  const oldGameDrop = await waitFor(
    phoneSocket,
    (m) => m.type === "game" && m.connected === false
  );
  const newUrl = new URL(afterNewCode.state.url);
  const oldUrl = new URL(pairing.url);
  check(
    "new pairing code switches rooms and keeps the link host",
    /^[A-Z0-9]{4}$/.test(afterNewCode.state.room) &&
      afterNewCode.state.room !== beforeNewCode.room &&
      newUrl.host === oldUrl.host &&
      newUrl.pathname === oldUrl.pathname &&
      newUrl.searchParams.get("room") === afterNewCode.state.room &&
      afterNewCode.state.url !== beforeNewCode.url &&
      afterNewCode.state.status === "waiting" &&
      afterNewCode.state.pads === 0 &&
      afterNewCode.roomText === afterNewCode.state.room &&
      afterNewCode.urlText === afterNewCode.state.url &&
      !afterNewCode.pairingHidden &&
      !afterNewCode.newCodeHidden &&
      afterNewCode.qr &&
      afterNewCode.storedRoom === afterNewCode.state.room &&
      afterNewCode.storedUrl === afterNewCode.state.url &&
      oldGameDrop.connected === false
  );
  check(
    "new pairing code shows waiting state and note",
    afterNewCode.connectDisabled &&
      afterNewCode.connectLabel === "WAITING FOR PHONE" &&
      afterNewCode.status === "WAITING FOR PHONE" &&
      afterNewCode.note === "NEW PAIRING CODE" &&
      !afterNewCode.noteHidden &&
      afterNewCode.hudLabel === "PHONE WAITING" &&
      afterNewCode.hudDot.includes("connecting")
  );

  newSocket = await open(wsFor("pad", afterNewCode.state.room));
  await waitFor(newSocket, (m) => m.type === "hello" && m.role === "pad");
  await page.waitForFunction(
    (room) => {
      const state = window.__tarmac.remoteState;
      return state.status === "connected" && state.pads === 1 && state.room === room;
    },
    afterNewCode.state.room,
    { timeout: 10000, polling: 100 }
  );
  const newLinked = await page.evaluate(() => ({
    status: document.getElementById("phone-status").textContent,
    label: document.getElementById("phone-connect-label").textContent,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    hudDot: document.getElementById("hud-phone-dot").className,
    isLive: document.getElementById("controls-button").classList.contains("is-live"),
  }));
  check(
    "new code accepts a fresh phone link",
    newLinked.status === "1 PHONE LINKED" &&
      newLinked.label === "PHONE LINKED" &&
      newLinked.hudLabel === "PHONE LINKED" &&
      newLinked.hudDot.includes("online") &&
      newLinked.isLive
  );
  newSocket.send(
    JSON.stringify({ type: "input", steer: -0.4, throttle: 0.6, brake: 0, handbrake: true })
  );
  // The abandoned room has no game socket, so a pad still sitting on the old
  // code must not leak input into the new session.
  phoneSocket.send(
    JSON.stringify({ type: "input", steer: 1, throttle: 0, brake: 1, handbrake: false })
  );
  await page.waitForTimeout(150);
  const newRoomInput = await page.evaluate(() => window.__tarmac.controls);
  check(
    "new code relays only its own phone input",
    newRoomInput.remote.active &&
      newRoomInput.remote.steer === -0.4 &&
      newRoomInput.remote.throttle === 0.6 &&
      newRoomInput.remote.brake === 0 &&
      newRoomInput.remote.handbrake === true
  );
  newSocket.close();
  newSocket = null;
  await page.waitForFunction(
    () => {
      const state = window.__tarmac.remoteState;
      return state.status === "waiting" && state.pads === 0;
    },
    null,
    { timeout: 10000, polling: 100 }
  );

  // A full reload restores the saved code and URL in idle state, and the
  // explicit reconnect action still links a phone on that same code.
  const savedBeforeReload = {
    room: afterNewCode.state.room,
    url: afterNewCode.state.url,
  };
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.__tarmac?.remoteState !== undefined, null, {
    timeout: 30000,
    polling: 100,
  });
  const restored = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    urlText: document.getElementById("phone-url").textContent,
    pairingHidden: document.getElementById("phone-pairing").hidden,
    connectHidden: document.getElementById("phone-connect").hidden,
    connectDisabled: document.getElementById("phone-connect").disabled,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
    hint: document.getElementById("phone-hint").textContent,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    hudDot: document.getElementById("hud-phone-dot").className,
    title: document.getElementById("hud-phone").title,
    storedRoom: localStorage.getItem("tarmac.phone.room"),
    storedUrl: localStorage.getItem("tarmac.phone.url"),
    modalHidden: document.getElementById("controls-modal").hidden,
    live: document.getElementById("controls-button").classList.contains("is-live"),
  }));
  const restoredQr = await page
    .waitForFunction(
      (url) => {
        const svg = document.querySelector("#phone-qr svg");
        return (
          document.getElementById("phone-url").textContent === url &&
          svg !== null &&
          svg.childElementCount > 0
        );
      },
      savedBeforeReload.url,
      { timeout: 15000, polling: 100 }
    )
    .then(() => true)
    .catch(() => false);
  check(
    "reload restores the saved pairing in idle state",
    restored.state.status === "idle" &&
      restored.state.room === savedBeforeReload.room &&
      restored.state.url === savedBeforeReload.url &&
      restored.state.pads === 0 &&
      restored.roomText === savedBeforeReload.room &&
      restored.urlText === savedBeforeReload.url &&
      !restored.pairingHidden &&
      !restored.connectHidden &&
      !restored.connectDisabled &&
      restored.connectLabel === "RECONNECT PHONE" &&
      restored.status === "DISCONNECTED" &&
      restored.hint.includes(savedBeforeReload.room) &&
      restored.hudLabel === "PHONE" &&
      !restored.hudDot.includes("online") &&
      !restored.hudDot.includes("connecting") &&
      restored.title.includes(savedBeforeReload.room) &&
      restored.storedRoom === savedBeforeReload.room &&
      restored.storedUrl === savedBeforeReload.url &&
      restored.modalHidden &&
      !restored.live &&
      restoredQr
  );

  await page.click("#controls-button");
  await page.click("#phone-connect");
  await page.waitForFunction(
    (expected) => {
      const state = window.__tarmac.remoteState;
      return state.status === "waiting" && state.room === expected.room && state.url === expected.url;
    },
    savedBeforeReload,
    { timeout: 15000, polling: 100 }
  );
  const restoredWaiting = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    urlText: document.getElementById("phone-url").textContent,
    connectDisabled: document.getElementById("phone-connect").disabled,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
    storedRoom: localStorage.getItem("tarmac.phone.room"),
    storedUrl: localStorage.getItem("tarmac.phone.url"),
  }));
  check(
    "reconnect after reload reuses the restored code",
    restoredWaiting.state.room === savedBeforeReload.room &&
      restoredWaiting.state.url === savedBeforeReload.url &&
      restoredWaiting.roomText === savedBeforeReload.room &&
      restoredWaiting.urlText === savedBeforeReload.url &&
      restoredWaiting.connectDisabled &&
      restoredWaiting.connectLabel === "WAITING FOR PHONE" &&
      restoredWaiting.status === "WAITING FOR PHONE" &&
      restoredWaiting.storedRoom === savedBeforeReload.room &&
      restoredWaiting.storedUrl === savedBeforeReload.url
  );
  reloadedPad = await open(wsFor("pad", savedBeforeReload.room));
  await waitFor(reloadedPad, (m) => m.type === "hello" && m.role === "pad");
  await page.waitForFunction(
    (room) => {
      const state = window.__tarmac.remoteState;
      return state.status === "connected" && state.pads === 1 && state.room === room;
    },
    savedBeforeReload.room,
    { timeout: 10000, polling: 100 }
  );
  const reloadedLinked = await page.evaluate(() => ({
    status: document.getElementById("phone-status").textContent,
    label: document.getElementById("phone-connect-label").textContent,
    hudLabel: document.getElementById("hud-phone-label").textContent,
    hudDot: document.getElementById("hud-phone-dot").className,
  }));
  reloadedPad.send(
    JSON.stringify({ type: "input", steer: 0.2, throttle: 0.7, brake: 0, handbrake: false })
  );
  await page.waitForTimeout(150);
  const reloadedInput = await page.evaluate(() => window.__tarmac.controls);
  check(
    "restored pairing links a phone and relays input",
    reloadedLinked.status === "1 PHONE LINKED" &&
      reloadedLinked.label === "PHONE LINKED" &&
      reloadedLinked.hudLabel === "PHONE LINKED" &&
      reloadedLinked.hudDot.includes("online") &&
      reloadedInput.remote.active &&
      Math.abs(reloadedInput.remote.throttle - 0.7) < 1e-9 &&
      Math.abs(reloadedInput.remote.steer - 0.2) < 1e-9
  );
  reloadedPad.close();
  reloadedPad = null;

  // A stored pairing URL whose token no longer matches the running relay is
  // still shown on restore, but reconnecting fetches fresh relay info and
  // rebuilds the link with the current token instead of trusting the old one.
  const staleUrl = new URL(savedBeforeReload.url);
  staleUrl.searchParams.set("token", wrongToken);
  const staleUrlString = staleUrl.href;
  await page.evaluate((value) => {
    localStorage.setItem("tarmac.phone.url", value);
  }, staleUrlString);
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.__tarmac?.remoteState !== undefined, null, {
    timeout: 30000,
    polling: 100,
  });
  const staleRestored = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    roomText: document.getElementById("phone-room").textContent,
    urlText: document.getElementById("phone-url").textContent,
    pairingHidden: document.getElementById("phone-pairing").hidden,
    connectHidden: document.getElementById("phone-connect").hidden,
    connectDisabled: document.getElementById("phone-connect").disabled,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
    storedRoom: localStorage.getItem("tarmac.phone.room"),
    storedUrl: localStorage.getItem("tarmac.phone.url"),
    modalHidden: document.getElementById("controls-modal").hidden,
  }));
  const staleRestoredQr = await page
    .waitForFunction(
      (url) => {
        const svg = document.querySelector("#phone-qr svg");
        return (
          document.getElementById("phone-url").textContent === url &&
          svg !== null &&
          svg.childElementCount > 0
        );
      },
      staleUrlString,
      { timeout: 15000, polling: 100 }
    )
    .then(() => true)
    .catch(() => false);
  check(
    "reload restores a stored stale-token link without trusting it",
    staleRestored.state.status === "idle" &&
      staleRestored.state.room === savedBeforeReload.room &&
      staleRestored.state.url === staleUrlString &&
      staleRestored.state.pads === 0 &&
      staleRestored.roomText === savedBeforeReload.room &&
      staleRestored.urlText === staleUrlString &&
      !staleRestored.pairingHidden &&
      !staleRestored.connectHidden &&
      !staleRestored.connectDisabled &&
      staleRestored.connectLabel === "RECONNECT PHONE" &&
      staleRestored.status === "DISCONNECTED" &&
      staleRestored.storedRoom === savedBeforeReload.room &&
      staleRestored.storedUrl === staleUrlString &&
      staleRestored.modalHidden &&
      staleRestoredQr,
    JSON.stringify({
      state: staleRestored.state,
      storedUrl: staleRestored.storedUrl,
      staleUrlString,
      staleRestoredQr,
    })
  );

  await page.click("#controls-button");
  await page.click("#phone-connect");
  await page.waitForFunction(
    (expected) => {
      const state = window.__tarmac.remoteState;
      return state.status === "waiting" && state.room === expected.room && state.url === expected.url;
    },
    savedBeforeReload,
    { timeout: 15000, polling: 100 }
  );
  const staleReconnected = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    urlText: document.getElementById("phone-url").textContent,
    connectLabel: document.getElementById("phone-connect-label").textContent,
    status: document.getElementById("phone-status").textContent,
    storedUrl: localStorage.getItem("tarmac.phone.url"),
  }));
  check(
    "reconnecting a stale stored token rebuilds the link with the live token",
    staleReconnected.state.room === savedBeforeReload.room &&
      staleReconnected.state.url === savedBeforeReload.url &&
      staleReconnected.state.url !== staleUrlString &&
      staleReconnected.urlText === savedBeforeReload.url &&
      staleReconnected.connectLabel === "WAITING FOR PHONE" &&
      staleReconnected.status === "WAITING FOR PHONE" &&
      staleReconnected.storedUrl === savedBeforeReload.url &&
      new URL(staleReconnected.state.url).searchParams.get("token") === liveToken
  );
  stalePad = await open(wsFor("pad", savedBeforeReload.room));
  await waitFor(stalePad, (m) => m.type === "hello" && m.role === "pad");
  await page.waitForFunction(
    (room) => {
      const state = window.__tarmac.remoteState;
      return state.status === "connected" && state.pads === 1 && state.room === room;
    },
    savedBeforeReload.room,
    { timeout: 10000, polling: 100 }
  );
  stalePad.send(
    JSON.stringify({ type: "input", steer: -0.3, throttle: 0.4, brake: 0, handbrake: false })
  );
  await page.waitForFunction(
    () => {
      const remote = window.__tarmac.controls.remote;
      return (
        remote.active &&
        Math.abs(remote.steer + 0.3) < 1e-9 &&
        Math.abs(remote.throttle - 0.4) < 1e-9
      );
    },
    null,
    { timeout: 5000, polling: 100 }
  );
  const staleLinked = await page.evaluate(() => ({
    state: window.__tarmac.remoteState,
    status: document.getElementById("phone-status").textContent,
    label: document.getElementById("phone-connect-label").textContent,
    remote: window.__tarmac.controls.remote,
  }));
  check(
    "freshly rebuilt link accepts a phone and relays its input",
    staleLinked.state.status === "connected" &&
      staleLinked.state.pads === 1 &&
      staleLinked.status === "1 PHONE LINKED" &&
      staleLinked.label === "PHONE LINKED" &&
      staleLinked.remote.active &&
      Math.abs(staleLinked.remote.steer + 0.3) < 1e-9 &&
      Math.abs(staleLinked.remote.throttle - 0.4) < 1e-9
  );
  stalePad.close();
  stalePad = null;
  await page.waitForFunction(
    () => {
      const state = window.__tarmac.remoteState;
      return state.status === "waiting" && state.pads === 0;
    },
    null,
    { timeout: 10000, polling: 100 }
  );

  checkCollector("no page errors during the controls run", pageCollector);

  // A controller link without a token must show a readable re-pair gate
  // immediately and never attempt a WebSocket connection.
  const missingContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: true,
  });
  try {
    await missingContext.addInitScript(() => {
      window.__wsAttempts = 0;
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = new Proxy(NativeWebSocket, {
        construct(target, args) {
          window.__wsAttempts += 1;
          return new target(...args);
        },
      });
    });
    const missingPage = await missingContext.newPage();
    const missingCollector = attachErrorCollector(missingPage);
    await missingPage.goto(
      `https://127.0.0.1:${relay.httpsPort}/controller?room=${savedBeforeReload.room}`,
      { waitUntil: "load" }
    );
    await missingPage.waitForFunction(
      () => document.getElementById("room-error").textContent.length > 0,
      null,
      { timeout: 5000, polling: 50 }
    );
    const missingGate = await missingPage.evaluate(() => ({
      gateHidden: document.getElementById("room-gate").hidden,
      cancelHidden: document.getElementById("room-cancel").hidden,
      error: document.getElementById("room-error").textContent,
      input: document.getElementById("room-input").value,
      linkLabel: document.getElementById("link-label").textContent,
      linkDot: document.getElementById("link-dot").className,
      wsAttempts: window.__wsAttempts,
    }));
    check(
      "missing-token controller link opens the re-pair gate without dialing",
      !missingGate.gateHidden &&
        missingGate.cancelHidden &&
        missingGate.error === MISSING_TOKEN_MESSAGE &&
        missingGate.input === savedBeforeReload.room &&
        missingGate.linkLabel === "LINK EXPIRED" &&
        !missingGate.linkDot.includes("online") &&
        missingGate.wsAttempts === 0,
      JSON.stringify(missingGate)
    );
    checkCollector("missing-token controller page logs no errors", missingCollector);
  } finally {
    await missingContext.close().catch(() => {});
  }

  // A stale or rejected token is refused during the WebSocket handshake; the
  // page must probe relay health and show the re-pair gate instead of retrying.
  const staleContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: true,
  });
  try {
    await staleContext.addInitScript(() => {
      window.__wsAttempts = 0;
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = new Proxy(NativeWebSocket, {
        construct(target, args) {
          window.__wsAttempts += 1;
          return new target(...args);
        },
      });
    });
    const stalePage = await staleContext.newPage();
    const staleCollector = attachErrorCollector(stalePage, {
      allow: (entry) =>
        entry.kind === "console" &&
        /WebSocket connection to .*(failed|401)/i.test(entry.text),
    });
    await stalePage.goto(
      `https://127.0.0.1:${relay.httpsPort}/controller?room=${savedBeforeReload.room}&token=${wrongToken}`,
      { waitUntil: "load" }
    );
    await stalePage.waitForFunction(
      () => document.getElementById("room-error").textContent.length > 0,
      null,
      { timeout: 5000, polling: 50 }
    );
    const staleGate = await stalePage.evaluate(() => ({
      gateHidden: document.getElementById("room-gate").hidden,
      cancelHidden: document.getElementById("room-cancel").hidden,
      error: document.getElementById("room-error").textContent,
      input: document.getElementById("room-input").value,
      linkLabel: document.getElementById("link-label").textContent,
      linkDot: document.getElementById("link-dot").className,
      bannerHidden: document.getElementById("game-banner").hidden,
      wsAttempts: window.__wsAttempts,
    }));
    check(
      "rejected controller token shows the stale-link gate after one attempt",
      !staleGate.gateHidden &&
        !staleGate.cancelHidden &&
        staleGate.error === STALE_TOKEN_MESSAGE &&
        staleGate.input === savedBeforeReload.room &&
        staleGate.linkLabel === "LINK EXPIRED" &&
        !staleGate.linkDot.includes("online") &&
        staleGate.bannerHidden === true &&
        staleGate.wsAttempts === 1,
      JSON.stringify(staleGate)
    );
    const staleUnexpected = staleCollector.unexpected();
    check(
      "rejected controller page logs only the expected handshake error",
      staleCollector.entries.length >= 1 &&
        staleCollector.entries.every((entry) => entry.kind === "console") &&
        staleUnexpected.length === 0,
      staleCollector.entries.map((entry) => `${entry.kind}: ${entry.text}`).join(" | ")
    );
  } finally {
    await staleContext.close().catch(() => {});
  }

  // Release the WebGL page before opening a second one: software rendering
  // makes two live 3D contexts far slower than the game itself.
  await page.close();
  await context.close();

  // ------------------------------------------------------- wheel/gamepad test
  // A synthetic wheel exercises the real polling and mapping path: rest
  // calibration, pedal axis normalisation, button edges and live remapping.
  const wheelContext = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await applyPageConfig(wheelContext, {
    relayPort: relay.port,
    relayHttpsPort: relay.httpsPort,
  });
  const wheelPage = await wheelContext.newPage();
  const wheelCollector = attachErrorCollector(wheelPage);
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
  await wheelPage.goto(viteServer.baseUrl, { waitUntil: "load" });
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
  checkCollector("no page errors during the wheel run", wheelCollector);
  await wheelContext.close();
} catch (error) {
  check(
    "controls check script completed",
    false,
    error?.stack ?? error?.message ?? String(error)
  );
} finally {
  closeSocket(phoneSocket);
  closeSocket(newSocket);
  closeSocket(reloadedPad);
  closeSocket(stalePad);
  await browser?.close().catch(() => {});
  await relay?.close().catch(() => {});
  await viteServer?.close().catch(() => {});
}

const failed = results.filter((result) => !result.passed);
console.log(
  `\n${results.length - failed.length}/${results.length} controls checks passed`
);
if (failed.length) process.exitCode = 1;
