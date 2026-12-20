const CONTROLLER_PORT = 4174;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const STORAGE_ROOM = "tarmac.phone.room";
const STORAGE_URL = "tarmac.phone.url";
const ROOM_PATTERN = /^[A-Z0-9]{4}$/;

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

function randomRoom() {
  const bytes = new Uint8Array(4);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (byte) => ROOM_ALPHABET[byte % ROOM_ALPHABET.length]).join("");
}

function readStored(key) {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function storeValue(key, value) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* storage is optional */
  }
}

// The game can be opened as localhost or [::1]; the controller server only
// listens on IPv4, so dial 127.0.0.1 explicitly for local pages.
function localHost() {
  const host = window.location.hostname;
  return !host || host === "localhost" || host === "::1" || host === "[::1]"
    ? "127.0.0.1"
    : host;
}

// The phone must use an address on its own network. If the game is open on
// localhost, that cannot be used: pick the best LAN adapter the controller
// server found instead of the first address in OS order (which may be a VPN).
function phoneHost(info) {
  const host = window.location.hostname;
  const loopback =
    !host || host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  const addresses = Array.isArray(info?.addresses) ? info.addresses : [];
  if (!loopback) return host;
  const lan = typeof info?.lan === "string" ? info.lan : "";
  return lan || addresses[0] || "127.0.0.1";
}

function roomInUrl(url, room) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("room", room);
    return parsed.toString();
  } catch {
    return url.replace(/([?&]room=)[^&]*/i, `$1${room}`);
  }
}

export function createRemoteControls({ onInput, onCommand, onChange } = {}) {
  const savedRoom = readStored(STORAGE_ROOM).toUpperCase();
  const savedUrl = readStored(STORAGE_URL);
  const restoredRoom = ROOM_PATTERN.test(savedRoom) ? savedRoom : "";

  const state = {
    status: "idle",
    room: restoredRoom,
    url: restoredRoom ? savedUrl : "",
    error: "",
    pads: 0,
    server: false,
  };
  let socket = null;
  let statusSentAt = 0;
  let manualClose = false;
  let generation = 0;

  function persist() {
    storeValue(STORAGE_ROOM, ROOM_PATTERN.test(state.room) ? state.room : "");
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
    const candidates =
      window.location.protocol === "https:"
        ? [
            `http://127.0.0.1:${CONTROLLER_PORT}/api/info`,
            `https://127.0.0.1:${CONTROLLER_PORT + 1}/api/info`,
          ]
        : [`http://${localHost()}:${CONTROLLER_PORT}/api/info`];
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
        const info = await response.json();
        return { ...info, viaHttps: url.startsWith("https:") };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new Error("Controller server not found.");
  }

  function connectError(error) {
    if (error?.name === "TimeoutError") {
      return "Controller server did not respond on port 4174.";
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
  function gameSocketUrls(info, room) {
    const port = Number(info?.port) || CONTROLLER_PORT;
    const securePort = Number(info?.httpsPort) || 0;
    if (window.location.protocol !== "https:") {
      return [`ws://${localHost()}:${port}/ws?role=game&room=${room}`];
    }
    const urls = [];
    if (info?.viaHttps) {
      if (securePort) urls.push(`wss://127.0.0.1:${securePort}/ws?role=game&room=${room}`);
      urls.push(`ws://127.0.0.1:${port}/ws?role=game&room=${room}`);
    } else {
      urls.push(`ws://127.0.0.1:${port}/ws?role=game&room=${room}`);
      if (securePort) urls.push(`wss://127.0.0.1:${securePort}/ws?role=game&room=${room}`);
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

  // Reuses the stored room code (and URL) so a phone waiting on the old code,
  // or a reloaded game tab, reconnects to the same pairing instead of getting
  // a brand-new room every time.
  async function connect() {
    if (socket && socket.readyState <= WebSocket.OPEN) return { ...state };

    manualClose = false;
    const gen = (generation += 1);
    const room = ROOM_PATTERN.test(state.room) ? state.room : randomRoom();
    persist();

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

    const address = phoneHost(info);
    const port = Number(info.port) || CONTROLLER_PORT;
    // Gyro needs DeviceOrientationEvent, which browsers only expose in a secure
    // context. The controller server also listens over HTTPS on port + 1 with a
    // cached self-signed certificate, so pair the phone there when it is up.
    const securePort = Number(info.httpsPort) || 0;
    const url = securePort
      ? `https://${address}:${securePort}/controller?room=${room}`
      : `http://${address}:${port}/controller?room=${room}`;
    emit({ room, url, server: true, status: "connecting" });

    let ws;
    try {
      ws = await openGameSocket(gameSocketUrls(info, room));
    } catch (error) {
      if (gen !== generation) return { ...state };
      emit({
        status: "error",
        error:
          window.location.protocol === "https:"
            ? connectError(error)
            : "Phone link failed. Check that the controller server is running.",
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
        error: "Phone link failed. Check that the controller server is running.",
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
          error: "Phone link closed. Reconnect to keep using your phone.",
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

  // Explicitly swap to a fresh pairing code. The old room is abandoned; the
  // new code is stored and dialled immediately, keeping any saved URL host.
  async function regenerate() {
    let next = randomRoom();
    for (let i = 0; i < 8 && next === state.room; i += 1) next = randomRoom();
    generation += 1;
    manualClose = false;
    dropSocket();
    const nextUrl = state.url ? roomInUrl(state.url, next) : "";
    emit({
      status: "connecting",
      room: next,
      url: nextUrl,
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
