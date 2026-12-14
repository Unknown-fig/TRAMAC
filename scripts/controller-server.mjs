import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PORT = 4174;
const ROOM_RE = /^[A-Z0-9]{4,8}$/;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".woff2": "font/woff2",
};

// Phones can only reach the adapter that is on the same network as them. A
// laptop often has several: Wi-Fi, Ethernet, VPN tunnels, Hyper-V switches and
// WSL bridges. Prefer physical adapters by name and push virtual ones down, so
// the pairing link does not point at a VPN address that only exists locally.
const VIRTUAL_ADAPTER =
  /(vethernet|virtual|vmware|virtualbox|hyper-v|docker|wsl|tailscale|zerotier|wireguard|nordlynx|proton|protun|vpn|bluetooth|loopback|tunnel|\btun\d*\b|\btap\d*\b)/;
const PHYSICAL_ADAPTER = /(^|\s)(wi-?fi|wlan|wireless|ethernet|eth\d*|en\d+|lan)(\s|$)/;

function isPrivateAddress(address) {
  const [a, b] = address.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function networkInterfaces() {
  const found = new Map();
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    const lower = name.toLowerCase();
    const virtual = VIRTUAL_ADAPTER.test(lower);
    const physical = PHYSICAL_ADAPTER.test(lower);
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const linkLocal = entry.address.startsWith("169.254.");
      let score = 0;
      if (physical) score += 100;
      if (virtual) score -= 100;
      if (isPrivateAddress(entry.address)) score += 20;
      if (linkLocal) score -= 1000;
      const item = { name, address: entry.address, score, virtual, linkLocal };
      const current = found.get(entry.address);
      if (!current || current.score < score) found.set(entry.address, item);
    }
  }
  return [...found.values()].sort(
    (a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.address.localeCompare(b.address)
  );
}

function addresses() {
  return networkInterfaces().map((item) => item.address);
}

function lanAddress() {
  return networkInterfaces().find((item) => !item.linkLocal)?.address ?? null;
}

function send(socket, payload) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function readFile(filePath) {
  try {
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

export function createControllerServer({
  port = DEFAULT_PORT,
  host = "0.0.0.0",
  root = process.cwd(),
  logger = console,
} = {}) {
  const rooms = new Map();
  const publicFile = path.join(root, "public", "controller.html");
  const distDir = path.join(root, "dist");
  const distIndex = path.join(distDir, "index.html");

  function getRoom(code) {
    let room = rooms.get(code);
    if (!room) {
      room = { game: null, pads: new Set(), lastStatus: null };
      rooms.set(code, room);
    }
    return room;
  }

  function dropRoom(code, room) {
    if (!room.game && room.pads.size === 0) rooms.delete(code);
  }

  function notifyGame(room) {
    if (room.game) send(room.game, { type: "pads", count: room.pads.size });
  }

  function controllerPage() {
    const file = readFile(publicFile) ?? readFile(path.join(distDir, "controller.html"));
    return file;
  }

  function serveStatic(res, filePath) {
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(path.resolve(distDir))) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const body = readFile(resolved);
    if (!body) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(resolved).toLowerCase()] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(body);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname === "/api/info") {
      const list = networkInterfaces();
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "access-control-allow-origin": "*",
      });
      res.end(
        JSON.stringify({
          ok: true,
          port,
          lan: list.find((item) => !item.linkLocal)?.address ?? null,
          addresses: list.map((item) => item.address),
          interfaces: list.map(({ name, address }) => ({ name, address })),
          rooms: rooms.size,
        })
      );
      return;
    }
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end("ok");
      return;
    }
    if (url.pathname === "/controller" || url.pathname === "/controller.html") {
      const body = controllerPage();
      if (!body) {
        res.writeHead(404);
        res.end("Controller page missing");
        return;
      }
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(body);
      return;
    }
    if (url.pathname === "/") {
      if (url.searchParams.has("room")) {
        res.writeHead(302, {
          location: `/controller?room=${encodeURIComponent(url.searchParams.get("room"))}`,
        });
        res.end();
        return;
      }
      if (fs.existsSync(distIndex)) {
        serveStatic(res, distIndex);
        return;
      }
      res.writeHead(302, { location: "/controller" });
      res.end();
      return;
    }
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const candidate = path.join(distDir, relative);
    if (fs.existsSync(candidate)) {
      serveStatic(res, candidate);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }
    const roomCode = (url.searchParams.get("room") ?? "").toUpperCase();
    const role = url.searchParams.get("role");
    if (!ROOM_RE.test(roomCode) || (role !== "game" && role !== "pad")) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req, { roomCode, role });
    });
  });

  wss.on("connection", (socket, req, { roomCode, role }) => {
    const room = getRoom(roomCode);
    socket.isAlive = true;
    socket.on("pong", () => {
      socket.isAlive = true;
    });

    if (role === "game") {
      if (room.game && room.game !== socket) {
        send(room.game, { type: "error", message: "Replaced by a newer game session." });
        room.game.close(4001, "Replaced");
      }
      room.game = socket;
      send(socket, { type: "hello", role: "game", room: roomCode });
      send(socket, { type: "pads", count: room.pads.size });
      // Phones may already be waiting in the room; tell them the game is here.
      for (const pad of room.pads) send(pad, { type: "game", connected: true });
    } else {
      room.pads.add(socket);
      send(socket, { type: "hello", role: "pad", room: roomCode });
      send(socket, { type: "game", connected: Boolean(room.game) });
      if (room.lastStatus) send(socket, { type: "status", ...room.lastStatus });
      notifyGame(room);
    }

    socket.on("message", (data) => {
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (message.type === "hello") return;

      if (role === "game") {
        if (message.type === "status") {
          room.lastStatus = message;
          for (const pad of room.pads) send(pad, message);
        } else if (message.type === "event") {
          for (const pad of room.pads) send(pad, message);
        }
        return;
      }

      if (message.type === "input") {
        const input = {
          type: "input",
          steer: Math.max(-1, Math.min(1, Number(message.steer) || 0)),
          throttle: Math.max(0, Math.min(1, Number(message.throttle) || 0)),
          brake: Math.max(0, Math.min(1, Number(message.brake) || 0)),
          handbrake: Boolean(message.handbrake),
        };
        if (room.game) send(room.game, input);
      } else if (message.type === "command" && room.game) {
        if (["start", "pause", "camera", "reset"].includes(message.command)) {
          send(room.game, { type: "command", command: message.command });
        }
      }
    });

    socket.on("close", () => {
      if (role === "game") {
        if (room.game === socket) {
          room.game = null;
          room.lastStatus = null;
          // Phones stay connected and wait for the game to come back.
          for (const pad of room.pads) send(pad, { type: "game", connected: false });
        }
      } else {
        room.pads.delete(socket);
        notifyGame(room);
      }
      dropRoom(roomCode, room);
    });

    socket.on("error", () => {
      socket.terminate();
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, 30000);

  server.on("close", () => {
    clearInterval(heartbeat);
    wss.close();
    rooms.clear();
  });

  let listening = false;

  function listen() {
    return new Promise((resolve, reject) => {
      if (listening) {
        resolve({ port, addresses: addresses() });
        return;
      }
      const onError = (error) => {
        server.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        listening = true;
        if (logger) {
          const lan = lanAddress();
          logger.info?.(
            `[controller] phone link ready${lan ? ` at http://${lan}:${port}/controller` : ""}`
          );
        }
        resolve({ port, addresses: addresses() });
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, host);
    });
  }

  function close() {
    return new Promise((resolve) => {
      for (const room of rooms.values()) {
        room.game?.close();
        for (const pad of room.pads) pad.close();
      }
      rooms.clear();
      if (!listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
  }

  return { server, wss, rooms, listen, close, port };
}

const enteredDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (enteredDirectly) {
  const port = Number(process.env.CONTROLLER_PORT || process.argv[2]) || DEFAULT_PORT;
  const instance = createControllerServer({ port });
  instance.listen().catch((error) => {
    if (error?.code === "EADDRINUSE") {
      console.error(`[controller] port ${port} is already in use`);
    } else {
      console.error("[controller]", error);
    }
    process.exitCode = 1;
  });
  const shutdown = () => {
    instance.close().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

export { DEFAULT_PORT };
