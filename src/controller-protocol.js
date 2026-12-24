// Shared phone-controller protocol contract. This module is pure ES: it has
// no imports and touches no DOM or Node globals, so the relay server, the game
// client and the controller page can all load the exact same constants and
// validators (Node directly, browsers via /controller-protocol.js).

export const DEFAULT_CONTROLLER_PORT = 4174;
export const DEFAULT_HTTPS_PORT = 4175;

export const ROOM_LENGTH = 4;
export const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_PATTERN = /^[A-Z0-9]{4}$/;

export const ROOM_PARAM = "room";
export const TOKEN_PARAM = "token";
export const ROLE_PARAM = "role";
export const ROLE_GAME = "game";
export const ROLE_PAD = "pad";

export const TOKEN_BYTES = 16;
export const TOKEN_MIN_LENGTH = 22;
export const TOKEN_MAX_LENGTH = 128;
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;

export const MAX_WS_PAYLOAD = 8192;
export const MAX_PAD_PAYLOAD = 1024;
export const MAX_INPUT_BUFFER = 16384;
export const MAX_STATUS_SPEED = 400;

export const MESSAGE_TYPES = Object.freeze({
  HELLO: "hello",
  INPUT: "input",
  COMMAND: "command",
  STATUS: "status",
  EVENT: "event",
  PADS: "pads",
  GAME: "game",
  ERROR: "error",
});

const KNOWN_MESSAGE_TYPES = new Set(Object.values(MESSAGE_TYPES));

// Upper bounds on serialized message sizes (bytes) per message type. Frames
// larger than MAX_WS_PAYLOAD are already stopped by the WebSocket layer; these
// tighter limits keep small control frames small.
export const MESSAGE_LIMITS = Object.freeze({
  [MESSAGE_TYPES.HELLO]: 256,
  [MESSAGE_TYPES.INPUT]: 512,
  [MESSAGE_TYPES.COMMAND]: 128,
  [MESSAGE_TYPES.STATUS]: 1024,
  [MESSAGE_TYPES.EVENT]: 2048,
  [MESSAGE_TYPES.PADS]: 64,
  [MESSAGE_TYPES.GAME]: 64,
  [MESSAGE_TYPES.ERROR]: 256,
});

export const ALLOWED_COMMANDS = Object.freeze(["start", "pause", "camera", "reset"]);

export const DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://[::1]:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://[::1]:4173",
  "https://unknown-fig.github.io",
]);

function defaultBytes(length) {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

function readBytes(randomBytes, length) {
  let bytes;
  try {
    bytes = typeof randomBytes === "function" ? randomBytes(length) : null;
  } catch {
    bytes = null;
  }
  if (!bytes || typeof bytes.length !== "number" || bytes.length < length) {
    return defaultBytes(length);
  }
  return bytes;
}

export function normalizeRoom(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

export function isValidRoom(value) {
  return typeof value === "string" && ROOM_PATTERN.test(value);
}

export function isValidToken(value) {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export function isValidCommand(value) {
  return typeof value === "string" && ALLOWED_COMMANDS.includes(value);
}

export function generateRoom(randomBytes) {
  const bytes = readBytes(randomBytes, ROOM_LENGTH);
  let code = "";
  for (let i = 0; i < ROOM_LENGTH; i += 1) {
    const byte = Number(bytes[i]);
    const index = (Number.isFinite(byte) ? Math.abs(Math.trunc(byte)) : 0) % ROOM_ALPHABET.length;
    code += ROOM_ALPHABET[index];
  }
  return code;
}

export function generateToken(randomBytes) {
  const bytes = readBytes(randomBytes, TOKEN_BYTES);
  let token = "";
  for (let i = 0; i < TOKEN_BYTES; i += 1) {
    const byte = Number(bytes[i]);
    const value = Number.isFinite(byte) ? Math.abs(Math.trunc(byte)) & 0xff : 0;
    token += value.toString(16).padStart(2, "0");
  }
  return token;
}

export function isMessageEnvelope(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof value.type === "string" &&
    KNOWN_MESSAGE_TYPES.has(value.type)
  );
}
