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

function wsProtocol() {
  return window.location.protocol === "https:" ? "wss" : "ws";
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

  async function fetchServerInfo() {
    if (window.location.protocol === "https:") {
      throw new Error("Phone control needs the local HTTP build. Open the game with npm run dev or npm run controller.");
    }
    const response = await fetch(
      `http://${localHost()}:${CONTROLLER_PORT}/api/info`,
      { cache: "no-store", signal: AbortSignal.timeout?.(2500) }
    );
    if (!response.ok) throw new Error("Controller server returned an error.");
    return response.json();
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
      emit({
        status: "error",
        error:
          error?.name === "TimeoutError"
            ? "Controller server did not respond on port 4174."
            : error?.message ||
              "Controller server not found. Start it with npm run controller.",
      });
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
      ws = new WebSocket(
        `${wsProtocol()}://${localHost()}:${port}/ws?role=game&room=${room}`
      );
    } catch (error) {
      if (gen !== generation) return { ...state };
      emit({ status: "error", error: error?.message || "Could not open the phone link." });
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
    const now = performance.now();
    if (now - statusSentAt < 100) return;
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
    get state() {
      return { ...state };
    },
  };
}
