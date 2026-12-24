import { persistence } from "./persistence.js";
import {
  DEFAULT_CONTROLLER_PORT,
  DEFAULT_HTTPS_PORT,
  ROOM_PARAM,
  TOKEN_PARAM,
  ROLE_PARAM,
  ROLE_GAME,
  isValidRoom,
  isValidToken,
  normalizeRoom,
  generateRoom,
} from "./controller-protocol.js";

const STORAGE_ROOM = "tarmac.phone.room";
const STORAGE_URL = "tarmac.phone.url";

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  try {
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
      return bytes;
    }
  } catch {
    /* fall through to Math.random */
  }
  for (let i = 0; i < length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

function randomRoom() {
  return generateRoom(randomBytes);
}

function readStored(key) {
  const result = persistence.getItem(key);
  return result.ok ? result.value ?? "" : "";
}

function storeValue(key, value) {
  if (value) persistence.setItem(key, value);
  else persistence.removeItem(key);
}

function validPort(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= 65535 ? number : 0;
}

// Test harnesses can inject ephemeral relay ports before the game boots.
// Production keeps the 4174/4175 defaults. A relay port override without an
// https port explicitly disables the HTTPS candidate.
function relayConfig() {
  const config = globalThis.__TARMAC_CONFIG__;
  const relayPort = validPort(config?.relayPort);
  const relayHttpsPort = validPort(config?.relayHttpsPort);
  if (relayPort) {
    return { port: relayPort, httpsPort: relayHttpsPort, overridden: true };
  }
  return {
    port: DEFAULT_CONTROLLER_PORT,
    httpsPort: relayHttpsPort || DEFAULT_HTTPS_PORT,
    overridden: false,
  };
}

// The game can be opened as localhost or [::1]; the controller server only
// listens on IPv4, so dial 127.0.0.1 explicitly for local pages.
function localHost() {
  const host = window.location.hostname;
  return !host || host === "localhost" || host === "::1" || host === "[::1]"
    ? "127.0.0.1"
    : host;
}

// The phone must use an address on its own network. The relay reports the LAN
// address it chose; fall back to the page hostname for LAN-opened game pages
// and to loopback only for purely local development.
function phoneHost(info) {
  const host = window.location.hostname;
  const loopback =
    !host || host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  const lan = typeof info?.lan === "string" ? info.lan.trim() : "";
  if (lan) return lan;
  if (!loopback) return host;
  return "127.0.0.1";
}

function hostWithPort(host, port) {
  const wrapped = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${wrapped}:${port}`;
}

function buildPairingUrl(info, room, token) {
  const port = validPort(info?.port) || DEFAULT_CONTROLLER_PORT;
  const httpsPort = info?.secure === false ? 0 : validPort(info?.httpsPort);
  const effectivePort = httpsPort || port;
  const scheme = httpsPort ? "https" : "http";
  const params = new URLSearchParams();
  params.set(ROOM_PARAM, room);
  params.set(TOKEN_PARAM, token);
  return `${scheme}://${hostWithPort(phoneHost(info), effectivePort)}/controller?${params.toString()}`;
}

function validateInfo(raw) {
  if (!raw || typeof raw !== "object" || raw.ok !== true) {
    throw new Error(
      "Controller server returned unusable pairing info. Reconnect, or scan a fresh QR code from the game."
    );
  }
  const port = validPort(raw.port);
  if (!port || !isValidToken(raw.token)) {
    throw new Error(
      "Controller server returned unusable pairing info. Reconnect, or scan a fresh QR code from the game."
    );
  }
  const httpsPort = raw.secure === true ? validPort(raw.httpsPort) : 0;
  return {
    ok: true,
    port,
    httpsPort: httpsPort || null,
    secure: Boolean(httpsPort),
    lan: typeof raw.lan === "string" ? raw.lan.trim() : "",
    token: raw.token,
  };
}

function storedUrlToken(url) {
  if (typeof url !== "string" || !url) return "";
  try {
    return new URL(url).searchParams.get(TOKEN_PARAM) ?? "";
  } catch {
    return "";
  }
}

export function createRemoteControls({ onInput, onCommand, onChange } = {}) {
  const savedRoom = normalizeRoom(readStored(STORAGE_ROOM));
  const restoredRoom = isValidRoom(savedRoom) ? savedRoom : "";
  const savedUrl = readStored(STORAGE_URL);
  const restoredUrl =
    restoredRoom && isValidToken(storedUrlToken(savedUrl)) ? savedUrl : "";

  const state = {
    status: "idle",
    room: restoredRoom,
    url: restoredUrl,
    error: "",
    pads: 0,
    server: false,
  };
  let socket = null;
  let statusSentAt = 0;
  let manualClose = false;
  let generation = 0;

  function persist() {
    storeValue(STORAGE_ROOM, isValidRoom(state.room) ? state.room : "");
    storeValue(STORAGE_URL, state.url || "");
  }

  function emit(patch = {}) {
    Object.assign(state, patch);
    if ("room" in patch || "url" in patch) persist();
    onChange?.({ ...state });
  }

  // A page served from the public HTTPS site cannot talk to the LAN relay
  // directly (mixed content and private-network rules). Best effort is the
  // relay on this same machine: loopback is exempt from mixed content, so try
  // the plain HTTP port first and fall back to the HTTPS listener in case its
  // certificate was accepted. Some browsers gate this behind a local-network
  // permission prompt; if it fails we surface a clear message instead of
  // refusing to try.
  async function fetchServerInfo() {
    const { port, httpsPort } = relayConfig();
    const candidates =
      window.location.protocol === "https:"
        ? [
            `http://127.0.0.1:${port}/api/info`,
            ...(httpsPort ? [`https://127.0.0.1:${httpsPort}/api/info`] : []),
          ]
        : [`http://${localHost()}:${port}/api/info`];
    let lastError = null;
    for (const url of candidates) {
      try {
        const response = await fetch(url, {
          cache: "no-store",
          signal: AbortSignal.timeout?.(2500),
        });
        if (!response.ok) {
          throw new Error(`Controller server returned ${response.status}.`);
        }
        const info = validateInfo(await response.json());
        return { ...info, viaHttps: url.startsWith("https:") };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new Error("Controller server not found.");
  }

  function connectError(error) {
    const { port } = relayConfig();
    if (error?.name === "TimeoutError") {
      return `Controller server did not respond on port ${port}.`;
    }
    if (window.location.protocol === "https:") {
      return "This hosted HTTPS page could not reach the local controller. Run `npm run dev` and open http://localhost:5173 to use a phone, or allow local network access for this site.";
    }
    return (
      error?.message ||
      "Controller server not found. Start it with npm run controller."
    );
  }

  // Candidate game sockets in preference order. On a hosted HTTPS page loopback
  // WS is tried first (works when local-network access is allowed), then the
  // WSS listener in case its self-signed certificate was trusted.
  function gameSocketUrls(info, room, token) {
    const port = validPort(info?.port) || relayConfig().port;
    const securePort = validPort(info?.httpsPort);
    const params = new URLSearchParams();
    params.set(ROLE_PARAM, ROLE_GAME);
    params.set(ROOM_PARAM, room);
    params.set(TOKEN_PARAM, token);
    const suffix = `/ws?${params.toString()}`;
    if (window.location.protocol !== "https:") {
      return [`ws://${localHost()}:${port}${suffix}`];
    }
    const urls = [];
    if (info?.viaHttps) {
      if (securePort) urls.push(`wss://127.0.0.1:${securePort}${suffix}`);
      urls.push(`ws://127.0.0.1:${port}${suffix}`);
    } else {
      urls.push(`ws://127.0.0.1:${port}${suffix}`);
      if (securePort) urls.push(`wss://127.0.0.1:${securePort}${suffix}`);
    }
    return urls;
  }

  // Try each candidate until one opens; resolves with the live WebSocket.
  function openGameSocket(urls) {
    return new Promise((resolve, reject) => {
      let index = 0;
      let lastError = null;
      const attempt = () => {
        if (index >= urls.length) {
          reject(lastError ?? new Error("Phone link failed."));
          return;
        }
        let ws;
        try {
          ws = new WebSocket(urls[index]);
          index += 1;
        } catch (error) {
          lastError = error;
          attempt();
          return;
        }
        let settled = false;
        ws.addEventListener("open", () => {
          if (settled) return;
          settled = true;
          resolve(ws);
        });
        const failed = () => {
          if (settled) return;
          settled = true;
          try {
            ws.close();
          } catch {
            /* already closing */
          }
          attempt();
        };
        ws.addEventListener("error", failed);
        ws.addEventListener("close", failed);
      };
      attempt();
    });
  }

  function dropSocket() {
    const old = socket;
    socket = null;
    if (!old) return;
    try {
      if (old.readyState === WebSocket.OPEN) {
        old.send(JSON.stringify({ type: "input", steer: 0, throttle: 0, brake: 0, handbrake: false }));
      }
      old.close();
    } catch {
      /* socket already gone */
    }
  }

  // Reuses the stored room code so a phone waiting on the old code, or a
  // reloaded game tab, reconnects to the same pairing instead of getting a
  // brand-new room every time. The pairing URL is rebuilt from fresh relay
  // info, the room and the current per-run token on every connect; a stored
  // URL is never trusted for its token.
  async function connect() {
    if (socket && socket.readyState <= WebSocket.OPEN) return { ...state };

    manualClose = false;
    const gen = (generation += 1);
    const room = isValidRoom(state.room) ? state.room : randomRoom();
    emit({ status: "connecting", room, error: "", pads: 0 });

    let info;
    try {
      info = await fetchServerInfo();
    } catch (error) {
      if (gen !== generation) return { ...state };
      emit({ status: "error", error: connectError(error) });
      return { ...state };
    }
    if (gen !== generation) return { ...state };

    const token = info.token;
    const url = buildPairingUrl(info, room, token);
    emit({ room, url, server: true, status: "connecting" });

    let ws;
    try {
      ws = await openGameSocket(gameSocketUrls(info, room, token));
    } catch (error) {
      if (gen !== generation) return { ...state };
      emit({
        status: "error",
        error:
          window.location.protocol === "https:"
            ? connectError(error)
            : "Phone link was rejected or unavailable. Click reconnect to try again, or scan a fresh QR code from the game.",
      });
      return { ...state };
    }
    if (gen !== generation) {
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      return { ...state };
    }
    socket = ws;
    const current = () => gen === generation && socket === ws;

    ws.addEventListener("open", () => {
      if (!current()) return;
      emit({ status: "waiting", error: "" });
      ws.send(JSON.stringify({ type: "hello", role: "game" }));
    });
    ws.addEventListener("message", (event) => {
      if (!current()) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === "pads") {
        const pads = Number(message.count) || 0;
        emit({ pads, status: pads > 0 ? "connected" : "waiting" });
      } else if (message.type === "input") {
        onInput?.(message);
      } else if (message.type === "command") {
        onCommand?.(message.command);
      }
    });
    ws.addEventListener("error", () => {
      if (!current()) return;
      emit({
        status: "error",
        error:
          "Phone link was rejected or unavailable. Click reconnect to try again, or scan a fresh QR code from the game.",
      });
    });
    ws.addEventListener("close", () => {
      if (!current()) return;
      socket = null;
      if (manualClose) {
        emit({ status: "idle", pads: 0, error: "" });
      } else {
        emit({
          status: "error",
          pads: 0,
          error:
            "Phone link closed. Click reconnect to try again, or scan a fresh QR code from the game.",
        });
      }
    });

    return { ...state };
  }

  function disconnect() {
    manualClose = true;
    generation += 1;
    dropSocket();
    // Keep room and url: the code stays valid on the relay and the UI can
    // reconnect (or show it again) without generating a dead-end room.
    emit({ status: "idle", pads: 0, error: "" });
    return { ...state };
  }

  // Explicitly swap to a fresh pairing code. The old room and its pairing URL
  // (including the old token) are dropped; connect() fetches fresh info and
  // builds a new URL from the new room and current token.
  async function regenerate() {
    let next = randomRoom();
    for (let i = 0; i < 8 && next === state.room; i += 1) next = randomRoom();
    generation += 1;
    manualClose = false;
    dropSocket();
    emit({
      status: "connecting",
      room: next,
      url: "",
      error: "",
      pads: 0,
    });
    return connect();
  }

  function send(payload) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(payload));
    return true;
  }

  function sendStatus(payload) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    const now = performance.now();
    if (now - statusSentAt < 100) return false;
    statusSentAt = now;
    send({
      type: "status",
      speed: clamp(Number(payload.speed) || 0, 0, 400),
      gear: Number(payload.gear) || 0,
      lap: Number(payload.lap) || 1,
      lapTime: Number(payload.lapTime) || 0,
      running: Boolean(payload.running),
      paused: Boolean(payload.paused),
      countdown: Number(payload.countdown) || 0,
      surface: String(payload.surface || ""),
    });
  }

  function sendEvent(name, payload = {}) {
    send({ type: "event", name, ...payload });
  }

  window.addEventListener("pagehide", () => {
    if (socket?.readyState === WebSocket.OPEN) {
      generation += 1;
      socket.send(JSON.stringify({ type: "input", steer: 0, throttle: 0, brake: 0, handbrake: false }));
      socket.close();
    }
  });

  return {
    connect,
    disconnect,
    regenerate,
    newRoom: regenerate,
    sendStatus,
    sendEvent,
    get connected() {
      return socket?.readyState === WebSocket.OPEN;
    },
    get state() {
      return { ...state };
    },
  };
}
