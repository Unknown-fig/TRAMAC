import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import selfsigned from "selfsigned";
import {
  DEFAULT_CONTROLLER_PORT as DEFAULT_PORT,
  DEFAULT_HTTPS_PORT,
  ROOM_PARAM,
  TOKEN_PARAM,
  ROLE_PARAM,
  ROLE_GAME,
  ROLE_PAD,
  MAX_WS_PAYLOAD,
  MAX_PAD_PAYLOAD,
  MESSAGE_TYPES,
  MESSAGE_LIMITS,
  DEFAULT_ALLOWED_ORIGINS,
  normalizeRoom,
  isValidRoom,
  isValidToken,
  isValidCommand,
  generateToken,
  isMessageEnvelope,
} from "../src/controller-protocol.js";

const TLS_CACHE = ".tarmac-cache/controller-tls.json";

const DEFAULT_RATE_LIMIT = Object.freeze({
  windowMs: 60_000,
  maxHttp: 600,
  maxFailedWs: 20,
});
const DEFAULT_MAX_ROOMS = 64;
const DEFAULT_MAX_PADS_PER_ROOM = 4;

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

function readJson(filePath) {
  const body = readFile(filePath);
  if (!body) return null;
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return null;
  }
}

function normalizeOrigin(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed === "*" || trimmed === "null") return "";
  try {
    const parsed = new URL(trimmed);
    if (!parsed.origin || parsed.origin === "null") return "";
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function buildAllowedOrigins(explicit) {
  const set = new Set();
  if (explicit !== undefined) {
    const list = Array.isArray(explicit)
      ? explicit
      : typeof explicit === "string"
        ? explicit.split(",")
        : [];
    for (const origin of list) {
      const normalized = normalizeOrigin(origin);
      if (normalized) set.add(normalized);
    }
    return set;
  }
  for (const origin of DEFAULT_ALLOWED_ORIGINS) {
    const normalized = normalizeOrigin(origin);
    if (normalized) set.add(normalized);
  }
  const env =
    typeof process.env.TARMAC_ALLOWED_ORIGINS === "string"
      ? process.env.TARMAC_ALLOWED_ORIGINS
      : "";
  for (const origin of env.split(",")) {
    const normalized = normalizeOrigin(origin);
    if (normalized) set.add(normalized);
  }
  return set;
}

function portOption(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= 65535 ? number : fallback;
}

function limitOption(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : fallback;
}

function clientAddress(req) {
  const raw = req.socket?.remoteAddress || req.connection?.remoteAddress || "unknown";
  return String(raw).replace(/^::ffff:/, "");
}

function requestSelfOrigin(req) {
  const proto = req.socket?.encrypted ? "https" : "http";
  const host = req.headers?.host;
  if (typeof host !== "string" || !host.trim()) return "";
  return normalizeOrigin(`${proto}://${host.trim()}`);
}

function parseRequestUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return { status: 400 };
  let url;
  try {
    url = new URL(rawUrl, "http://localhost");
  } catch {
    return { status: 400 };
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return { status: 400 };
  }
  if (pathname.includes("\0") || rawUrl.includes("\0")) return { status: 400 };
  return { url, pathname };
}

function resolveContainedFile(decodedPath, baseDir) {
  if (typeof decodedPath !== "string" || decodedPath.includes("\0")) return { status: 400 };
  const relative = decodedPath.replace(/^\/+/, "");
  if (!relative) return { status: 404 };
  if (path.isAbsolute(relative) || /^[A-Za-z]:/.test(relative)) return { status: 403 };
  if (relative.split(/[\\/]+/).includes("..")) return { status: 403 };
  const baseResolved = path.resolve(baseDir);
  const candidate = path.resolve(baseResolved, relative);
  const rel = path.relative(baseResolved, candidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return { status: 403 };
  let stat;
  try {
    stat = fs.statSync(candidate);
  } catch {
    return { status: 404 };
  }
  if (!stat.isFile()) return { status: 404 };
  try {
    const realBase = fs.realpathSync(baseResolved);
    const realCandidate = fs.realpathSync(candidate);
    const realRel = path.relative(realBase, realCandidate);
    if (!realRel || realRel.startsWith("..") || path.isAbsolute(realRel)) return { status: 403 };
  } catch {
    return { status: 404 };
  }
  return { status: 200, file: candidate };
}

// Device orientation events only exist in a secure context, and a phone on the
// LAN reaches this server by IP, so HTTP cannot steer with gyro. A cached
// self-signed certificate covers localhost and every LAN address the laptop
// currently has. The certificate is regenerated when those addresses change so
// a new Wi-Fi network does not break pairing.
async function controllerCertificate(cachePath, logger, hosts) {
  const cached = readJson(cachePath);
  if (
    cached?.cert &&
    cached?.key &&
    Array.isArray(cached.hosts) &&
    hosts.every((host) => cached.hosts.includes(host))
  ) {
    return { key: cached.key, cert: cached.cert };
  }
  const altNames = hosts.map((value) =>
    /^\d+\.\d+\.\d+\.\d+$/.test(value) ? { type: 7, ip: value } : { type: 2, value }
  );
  const pems = await selfsigned.generate(
    [{ name: "commonName", value: "TARMAC Controller" }],
    {
      days: 3650,
      keySize: 2048,
      algorithm: "sha256",
      extensions: [
        { name: "basicConstraints", cA: false },
        { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
        { name: "extKeyUsage", serverAuth: true },
        { name: "subjectAltName", altNames },
      ],
    }
  );
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(
      cachePath,
      JSON.stringify({ hosts, cert: pems.cert, key: pems.private }, null, 2)
    );
  } catch (error) {
    logger?.warn?.(`[controller] could not cache the TLS certificate: ${error?.message ?? error}`);
  }
  return { key: pems.private, cert: pems.cert };
}

export function createControllerServer({
  port = DEFAULT_PORT,
  httpsPort,
  host = "0.0.0.0",
  root = process.cwd(),
  logger = console,
  token,
  allowedOrigins,
  lan,
  tlsCache,
  rateLimit,
  maxRooms,
  maxPadsPerRoom,
} = {}) {
  const configuredPort = portOption(port, DEFAULT_PORT);
  const defaultHttpsPort =
    configuredPort === 0
      ? 0
      : configuredPort === DEFAULT_PORT
        ? DEFAULT_HTTPS_PORT
        : configuredPort + 1;
  const configuredHttpsPort =
    httpsPort === undefined || httpsPort === null
      ? defaultHttpsPort
      : portOption(httpsPort, defaultHttpsPort);

  const runToken =
    token === undefined || token === null ? generateToken(crypto.randomBytes) : token;
  if (typeof runToken !== "string" || !isValidToken(runToken)) {
    throw new Error("Controller token must be 22-128 URL-safe characters.");
  }

  const originSet = buildAllowedOrigins(allowedOrigins);
  const limits = {
    windowMs: limitOption(rateLimit?.windowMs, DEFAULT_RATE_LIMIT.windowMs) || DEFAULT_RATE_LIMIT.windowMs,
    maxHttp: limitOption(rateLimit?.maxHttp, DEFAULT_RATE_LIMIT.maxHttp),
    maxFailedWs: limitOption(rateLimit?.maxFailedWs, DEFAULT_RATE_LIMIT.maxFailedWs),
  };
  const roomLimit = limitOption(maxRooms, DEFAULT_MAX_ROOMS);
  const padLimit = limitOption(maxPadsPerRoom, DEFAULT_MAX_PADS_PER_ROOM);
  const lanOverride = lan;
  let resolvedLan = typeof lanOverride === "string" && lanOverride ? lanOverride : null;

  const rooms = new Map();
  const httpBuckets = new Map();
  const wsFailBuckets = new Map();
  const publicFile = path.join(root, "public", "controller.html");
  const distDir = path.join(root, "dist");
  const distIndex = path.join(distDir, "index.html");
  const protocolFile = path.join(root, "src", "controller-protocol.js");
  const tlsCachePath = path.resolve(tlsCache ?? path.join(root, TLS_CACHE));

  let secureServer = null;
  let secureReady = false;
  let boundHttpPort = null;
  let boundHttpsPort = null;
  let listening = false;
  let listenPromise = null;
  let closePromise = null;
  let closed = false;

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
    if (room.game) send(room.game, { type: MESSAGE_TYPES.PADS, count: room.pads.size });
  }

  function controllerPage() {
    return readFile(publicFile) ?? readFile(path.join(distDir, "controller.html"));
  }

  function sendText(res, status, body, extraHeaders = {}) {
    if (res.headersSent) {
      try {
        res.destroy();
      } catch {
        /* already gone */
      }
      return;
    }
    const headers = {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "content-length": Buffer.byteLength(body),
      ...extraHeaders,
    };
    res.writeHead(status, headers);
    res.end(body);
  }

  function sendJson(res, status, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    const headers = {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "content-length": Buffer.byteLength(body),
      ...extraHeaders,
    };
    res.writeHead(status, headers);
    res.end(body);
  }

  function pruneBuckets(map, now) {
    if (map.size <= 512) return;
    for (const [key, bucket] of map) {
      if (now - bucket.start >= limits.windowMs) map.delete(key);
    }
    while (map.size > 2048) {
      map.delete(map.keys().next().value);
    }
  }

  function bucketFor(map, key, now) {
    let bucket = map.get(key);
    if (!bucket || now - bucket.start >= limits.windowMs) {
      bucket = { start: now, count: 0 };
      map.set(key, bucket);
    }
    return bucket;
  }

  function consumeHttpLimit(ip) {
    const now = Date.now();
    const bucket = bucketFor(httpBuckets, ip, now);
    if (bucket.count >= limits.maxHttp) {
      return {
        allowed: false,
        retryAfter: Math.max(1, Math.ceil((bucket.start + limits.windowMs - now) / 1000)),
      };
    }
    bucket.count += 1;
    pruneBuckets(httpBuckets, now);
    return { allowed: true, retryAfter: 0 };
  }

  function wsLimitBlocked(ip) {
    const now = Date.now();
    const bucket = bucketFor(wsFailBuckets, ip, now);
    if (bucket.count >= limits.maxFailedWs) {
      return {
        blocked: true,
        retryAfter: Math.max(1, Math.ceil((bucket.start + limits.windowMs - now) / 1000)),
      };
    }
    return { blocked: false, retryAfter: 0 };
  }

  function recordWsFailure(ip) {
    const now = Date.now();
    const bucket = bucketFor(wsFailBuckets, ip, now);
    bucket.count += 1;
    pruneBuckets(wsFailBuckets, now);
  }

  function tokenMatches(provided) {
    if (typeof provided !== "string" || !isValidToken(provided)) return false;
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(runToken, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function serveStatic(res, candidate) {
    const body = readFile(candidate);
    if (!body) {
      sendText(res, 404, "Not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(candidate).toLowerCase()] ?? "application/octet-stream",
      "cache-control": "no-store",
      "content-length": body.length,
    });
    res.end(body);
  }

  function handleRequest(req, res) {
    const parsed = parseRequestUrl(req.url);
    if (parsed.status) {
      sendText(res, parsed.status, "Bad request");
      return;
    }
    const { url, pathname } = parsed;
    const method = (req.method || "GET").toUpperCase();

    if (pathname === "/api/info") {
      if (method !== "GET") {
        res.writeHead(405, { allow: "GET", "cache-control": "no-store" });
        res.end("Method not allowed");
        return;
      }
      const origin = normalizeOrigin(req.headers.origin);
      if (!origin || !(originSet.has(origin) || origin === requestSelfOrigin(req))) {
        sendJson(res, 403, { ok: false, error: "Origin not allowed" });
        return;
      }
      sendJson(
        res,
        200,
        {
          ok: true,
          port: boundHttpPort ?? configuredPort,
          httpsPort: secureReady ? boundHttpsPort : null,
          secure: secureReady,
          lan: resolvedLan,
          token: runToken,
        },
        {
          "access-control-allow-origin": origin,
          vary: "Origin",
        }
      );
      return;
    }

    if (pathname === "/health") {
      if (method !== "GET") {
        res.writeHead(405, { allow: "GET", "cache-control": "no-store" });
        res.end("Method not allowed");
        return;
      }
      sendText(res, 200, "ok");
      return;
    }

    if (pathname === "/controller-protocol.js") {
      if (method !== "GET") {
        res.writeHead(405, { allow: "GET", "cache-control": "no-store" });
        res.end("Method not allowed");
        return;
      }
      const body = readFile(protocolFile);
      if (!body) {
        sendText(res, 404, "Not found");
        return;
      }
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store",
        "content-length": body.length,
      });
      res.end(body);
      return;
    }

    if (pathname === "/controller" || pathname === "/controller.html") {
      const body = controllerPage();
      if (!body) {
        sendText(res, 404, "Controller page missing");
        return;
      }
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-length": body.length,
      });
      res.end(body);
      return;
    }

    if (pathname === "/") {
      if (url.searchParams.has(ROOM_PARAM)) {
        const target = new URLSearchParams();
        target.set(ROOM_PARAM, url.searchParams.get(ROOM_PARAM) ?? "");
        if (url.searchParams.has(TOKEN_PARAM)) {
          target.set(TOKEN_PARAM, url.searchParams.get(TOKEN_PARAM) ?? "");
        }
        res.writeHead(302, {
          location: `/controller?${target.toString()}`,
          "cache-control": "no-store",
        });
        res.end();
        return;
      }
      const indexFile = resolveContainedFile("/index.html", distDir);
      if (indexFile.status === 200) {
        serveStatic(res, indexFile.file);
        return;
      }
      res.writeHead(302, { location: "/controller", "cache-control": "no-store" });
      res.end();
      return;
    }

    const resolved = resolveContainedFile(pathname, distDir);
    if (resolved.status === 200) {
      serveStatic(res, resolved.file);
      return;
    }
    if (resolved.status === 403) {
      sendText(res, 403, "Forbidden");
      return;
    }
    if (resolved.status === 400) {
      sendText(res, 400, "Bad request");
      return;
    }
    sendText(res, 404, "Not found");
  }

  function handleRequestSafe(req, res) {
    try {
      const limit = consumeHttpLimit(clientAddress(req));
      if (!limit.allowed) {
        sendText(res, 429, "Too many requests", { "retry-after": String(limit.retryAfter) });
        return;
      }
      handleRequest(req, res);
    } catch {
      try {
        if (!res.headersSent) sendText(res, 500, "Internal server error");
        else res.destroy();
      } catch {
        /* response already closed */
      }
    }
  }

  function rejectUpgrade(socket, status, message, extraHeaders = {}) {
    if (!socket) return;
    const statusText = http.STATUS_CODES[status] ?? "Error";
    const body = message ?? statusText;
    const headers = {
      Connection: "close",
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
      "Cache-Control": "no-store",
      ...extraHeaders,
    };
    const response = `HTTP/1.1 ${status} ${statusText}\r\n${Object.entries(headers)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\r\n")}\r\n\r\n${body}`;
    try {
      if (socket.writable) socket.end(response);
      else socket.destroy();
    } catch {
      try {
        socket.destroy();
      } catch {
        /* already closed */
      }
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD });

  function handleUpgrade(req, socket, head) {
    if ((req.method || "GET").toUpperCase() !== "GET") {
      rejectUpgrade(socket, 400, "Bad request");
      return;
    }
    const parsed = parseRequestUrl(req.url);
    if (parsed.status || parsed.pathname !== "/ws") {
      rejectUpgrade(socket, 400, "Bad request");
      return;
    }
    const ip = clientAddress(req);
    const limit = wsLimitBlocked(ip);
    if (limit.blocked) {
      rejectUpgrade(socket, 429, "Too many requests", {
        "Retry-After": String(limit.retryAfter),
      });
      return;
    }
    const deny = (status, message, headers) => {
      recordWsFailure(ip);
      rejectUpgrade(socket, status, message, headers);
    };
    const origin = normalizeOrigin(req.headers.origin);
    if (!origin || !(originSet.has(origin) || origin === requestSelfOrigin(req))) {
      deny(403, "Origin not allowed");
      return;
    }
    const providedToken = parsed.url.searchParams.get(TOKEN_PARAM) ?? "";
    if (!tokenMatches(providedToken)) {
      deny(401, "Unauthorized");
      return;
    }
    const roomCode = normalizeRoom(parsed.url.searchParams.get(ROOM_PARAM) ?? "");
    const role = parsed.url.searchParams.get(ROLE_PARAM) ?? "";
    if (!isValidRoom(roomCode) || (role !== ROLE_GAME && role !== ROLE_PAD)) {
      deny(400, "Bad request");
      return;
    }
    const existing = rooms.get(roomCode);
    if (!existing && rooms.size >= roomLimit) {
      deny(503, "Room limit reached");
      return;
    }
    if (role === ROLE_PAD && (existing ? existing.pads.size : 0) >= padLimit) {
      deny(503, "Pad limit reached");
      return;
    }
    try {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req, { roomCode, role });
      });
    } catch {
      rejectUpgrade(socket, 400, "Bad handshake");
    }
  }

  function guardedUpgrade(req, socket, head) {
    try {
      handleUpgrade(req, socket, head);
    } catch {
      try {
        rejectUpgrade(socket, 400, "Bad request");
      } catch {
        try {
          socket.destroy();
        } catch {
          /* already closed */
        }
      }
    }
  }

  const server = http.createServer((req, res) => handleRequestSafe(req, res));
  server.on("upgrade", (req, socket, head) => guardedUpgrade(req, socket, head));
  server.on("clientError", (error, socket) => {
    try {
      if (socket.writable) {
        socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      } else {
        socket.destroy();
      }
    } catch {
      /* malformed connection already gone */
    }
  });

  wss.on("error", () => {
    logger?.warn?.("[controller] socket server error");
  });

  wss.on("connection", (socket, req, { roomCode, role }) => {
    try {
      const room = getRoom(roomCode);
      socket.isAlive = true;
      socket.on("pong", () => {
        socket.isAlive = true;
      });

      if (role === ROLE_GAME) {
        if (room.game && room.game !== socket) {
          send(room.game, { type: MESSAGE_TYPES.ERROR, message: "Replaced by a newer game session." });
          room.game.close(4001, "Replaced");
        }
        room.game = socket;
        send(socket, { type: MESSAGE_TYPES.HELLO, role: ROLE_GAME, room: roomCode });
        send(socket, { type: MESSAGE_TYPES.PADS, count: room.pads.size });
        // Phones may already be waiting in the room; tell them the game is here.
        for (const pad of room.pads) send(pad, { type: MESSAGE_TYPES.GAME, connected: true });
      } else {
        room.pads.add(socket);
        send(socket, { type: MESSAGE_TYPES.HELLO, role: ROLE_PAD, room: roomCode });
        send(socket, { type: MESSAGE_TYPES.GAME, connected: Boolean(room.game) });
        if (room.lastStatus) send(socket, { type: MESSAGE_TYPES.STATUS, ...room.lastStatus });
        notifyGame(room);
      }

      socket.on("message", (data) => {
        if (role === ROLE_PAD && data.length > MAX_PAD_PAYLOAD) return;
        let message;
        try {
          message = JSON.parse(data.toString());
        } catch {
          return;
        }
        if (!isMessageEnvelope(message)) return;
        if (message.type === MESSAGE_TYPES.HELLO) return;
        const byteLimit = MESSAGE_LIMITS[message.type];
        if (typeof byteLimit === "number") {
          let size;
          try {
            size = Buffer.byteLength(JSON.stringify(message), "utf8");
          } catch {
            return;
          }
          if (size > byteLimit) return;
        }

        if (role === ROLE_GAME) {
          if (message.type === MESSAGE_TYPES.STATUS) {
            room.lastStatus = message;
            for (const pad of room.pads) send(pad, message);
          } else if (message.type === MESSAGE_TYPES.EVENT) {
            for (const pad of room.pads) send(pad, message);
          }
          return;
        }

        if (message.type === MESSAGE_TYPES.INPUT) {
          const input = {
            type: MESSAGE_TYPES.INPUT,
            steer: Math.max(-1, Math.min(1, Number(message.steer) || 0)),
            throttle: Math.max(0, Math.min(1, Number(message.throttle) || 0)),
            brake: Math.max(0, Math.min(1, Number(message.brake) || 0)),
            handbrake: Boolean(message.handbrake),
          };
          if (room.game) send(room.game, input);
        } else if (message.type === MESSAGE_TYPES.COMMAND && room.game) {
          if (isValidCommand(message.command)) {
            send(room.game, { type: MESSAGE_TYPES.COMMAND, command: message.command });
          }
        }
      });

      socket.on("close", () => {
        if (role === ROLE_GAME) {
          if (room.game === socket) {
            room.game = null;
            room.lastStatus = null;
            // Phones stay connected and wait for the game to come back.
            for (const pad of room.pads) send(pad, { type: MESSAGE_TYPES.GAME, connected: false });
          }
        } else {
          room.pads.delete(socket);
          notifyGame(room);
        }
        dropRoom(roomCode, room);
      });

      socket.on("error", () => {
        try {
          socket.terminate();
        } catch {
          /* already closed */
        }
      });
    } catch {
      try {
        socket.terminate();
      } catch {
        /* already closed */
      }
    }
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        try {
          socket.terminate();
        } catch {
          /* already closed */
        }
        continue;
      }
      socket.isAlive = false;
      try {
        socket.ping();
      } catch {
        /* socket is closing */
      }
    }
  }, 30_000);
  heartbeat.unref?.();

  function tlsHosts() {
    const hosts = ["localhost", "127.0.0.1", ...addresses()];
    if (typeof lanOverride === "string" && lanOverride && !hosts.includes(lanOverride)) {
      hosts.push(lanOverride);
    }
    return [...new Set(hosts)];
  }

  function listenSecure() {
    if (closed) return Promise.reject(new Error("Controller server is closed."));
    return controllerCertificate(tlsCachePath, logger, tlsHosts()).then(
      (tls) =>
        new Promise((resolve, reject) => {
          if (closed) {
            reject(new Error("Controller server is closed."));
            return;
          }
          const secure = https.createServer({ key: tls.key, cert: tls.cert }, (req, res) =>
            handleRequestSafe(req, res)
          );
          secure.on("upgrade", (req, socket, head) => guardedUpgrade(req, socket, head));
          secure.on("clientError", (error, socket) => {
            try {
              socket.destroy();
            } catch {
              /* already closed */
            }
          });
          const onError = (error) => {
            secure.off("listening", onListening);
            try {
              secure.close();
            } catch {
              /* never bound */
            }
            reject(error);
          };
          const onListening = () => {
            secure.off("error", onError);
            secureServer = secure;
            secureReady = true;
            const address = secure.address();
            boundHttpsPort =
              typeof address === "object" && address ? address.port : configuredHttpsPort;
            secure.on("error", (error) => {
              logger?.warn?.(
                `[controller] secure server error (${error?.code ?? error?.message ?? "unknown"})`
              );
            });
            resolve();
          };
          secure.once("error", onError);
          secure.once("listening", onListening);
          secure.listen(configuredHttpsPort, host);
        })
    );
  }

  function cleanup() {
    clearInterval(heartbeat);
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        /* already closed */
      }
    }
    try {
      wss.close();
    } catch {
      /* never started */
    }
    rooms.clear();
    httpBuckets.clear();
    wsFailBuckets.clear();
  }

  function listen() {
    if (closed) return Promise.reject(new Error("Controller server is closed."));
    if (listenPromise) return listenPromise;
    listenPromise = new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off("listening", onListening);
        listenPromise = null;
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        listening = true;
        const address = server.address();
        boundHttpPort = typeof address === "object" && address ? address.port : configuredPort;
        server.on("error", (error) => {
          logger?.warn?.(`[controller] server error (${error?.code ?? error?.message ?? "unknown"})`);
        });
        if (lanOverride === undefined) resolvedLan = lanAddress();
        // HTTPS is best effort: a busy port or a certificate failure must not
        // stop the HTTP controller, which still supports touch steering.
        listenSecure()
          .catch((error) => {
            logger?.warn?.(
              `[controller] HTTPS unavailable on port ${configuredHttpsPort} (${error?.code ?? error?.message ?? error}); gyro steering needs HTTPS`
            );
          })
          .finally(() => {
            const securePort = secureReady ? boundHttpsPort : null;
            const secureUrl =
              securePort && resolvedLan ? `https://${resolvedLan}:${securePort}/controller` : null;
            const plainUrl = resolvedLan ? `http://${resolvedLan}:${boundHttpPort}/controller` : null;
            logger?.info?.(
              `[controller] phone link ready${secureUrl ? ` at ${secureUrl}` : plainUrl ? ` at ${plainUrl}` : ""}`
            );
            if (secureUrl) {
              logger?.info?.(
                "[controller] accept the self-signed certificate on the phone once to enable gyro"
              );
            }
            resolve({
              port: boundHttpPort,
              httpsPort: securePort,
              secure: secureReady,
              lan: resolvedLan,
              addresses: addresses(),
            });
          });
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(configuredPort, host);
    });
    return listenPromise;
  }

  function close() {
    if (closePromise) return closePromise;
    closed = true;
    closePromise = new Promise((resolve) => {
      cleanup();
      const targets = [server, secureServer].filter((item) => item?.listening);
      if (targets.length === 0) {
        resolve();
        return;
      }
      let remaining = targets.length;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(safety);
        resolve();
      };
      const safety = setTimeout(() => {
        for (const target of targets) {
          try {
            target.closeAllConnections?.();
          } catch {
            /* already closed */
          }
        }
        finish();
      }, 1500);
      safety.unref?.();
      for (const target of targets) {
        const done = () => {
          remaining -= 1;
          if (remaining <= 0) finish();
        };
        try {
          target.close(done);
        } catch {
          done();
        }
        try {
          target.closeAllConnections?.();
        } catch {
          /* not supported or already closed */
        }
      }
    });
    return closePromise;
  }

  return {
    server,
    wss,
    rooms,
    listen,
    close,
    get port() {
      return boundHttpPort ?? configuredPort;
    },
    get httpsPort() {
      return secureReady ? boundHttpsPort : null;
    },
    get secureServer() {
      return secureServer;
    },
    get lan() {
      return resolvedLan;
    },
  };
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
