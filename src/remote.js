const CONTROLLER_PORT = 4174;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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

export function createRemoteControls({ onInput, onCommand, onChange } = {}) {
  const state = {
    status: "idle",
    room: "",
    url: "",
    error: "",
    pads: 0,
    server: false,
  };
  let socket = null;
  let statusSentAt = 0;
  let manualClose = false;

  function emit(patch = {}) {
    Object.assign(state, patch);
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

  async function connect() {
    if (socket && socket.readyState <= WebSocket.OPEN) return { ...state };
    if (state.status === "connecting") return { ...state };

    manualClose = false;
    emit({ status: "connecting", room: "", url: "", error: "", pads: 0 });
    const room = randomRoom();

    let info;
    try {
      info = await fetchServerInfo();
    } catch (error) {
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

    const address = phoneHost(info);
    const port = Number(info.port) || CONTROLLER_PORT;
    const url = `http://${address}:${port}/controller?room=${room}`;
    emit({ room, url, server: true, status: "connecting" });

    try {
      socket = new WebSocket(
        `${wsProtocol()}://${localHost()}:${port}/ws?role=game&room=${room}`
      );
    } catch (error) {
      emit({ status: "error", error: error?.message || "Could not open the phone link." });
      return { ...state };
    }

    socket.addEventListener("open", () => {
      emit({ status: "waiting", error: "" });
      socket.send(JSON.stringify({ type: "hello", role: "game" }));
    });
    socket.addEventListener("message", (event) => {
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
    socket.addEventListener("error", () => {
      emit({
        status: "error",
        error: "Phone link failed. Check that the controller server is running.",
      });
    });
    socket.addEventListener("close", () => {
      socket = null;
      if (manualClose) {
        emit({ status: "idle", pads: 0 });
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
    if (socket) socket.close();
    socket = null;
    emit({ status: "idle", pads: 0, room: "", url: "", error: "" });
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
      socket.send(JSON.stringify({ type: "input", steer: 0, throttle: 0, brake: 0, handbrake: false }));
      socket.close();
    }
  });

  return {
    connect,
    disconnect,
    sendStatus,
    sendEvent,
    get state() {
      return { ...state };
    },
  };
}
