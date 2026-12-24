import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as protocol from "../src/controller-protocol.js";

test("protocol module is pure and has no imports", () => {
  const source = readFileSync(new URL("../src/controller-protocol.js", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(source), false);
  assert.equal(/require\(/.test(source), false);
  assert.equal(/document\.|window\.|process\./.test(source), false);
});

test("ports, params and roles match the relay contract", () => {
  assert.equal(protocol.DEFAULT_CONTROLLER_PORT, 4174);
  assert.equal(protocol.DEFAULT_HTTPS_PORT, 4175);
  assert.equal(protocol.ROOM_PARAM, "room");
  assert.equal(protocol.TOKEN_PARAM, "token");
  assert.equal(protocol.ROLE_PARAM, "role");
  assert.equal(protocol.ROLE_GAME, "game");
  assert.equal(protocol.ROLE_PAD, "pad");
  assert.equal(protocol.ROOM_LENGTH, 4);
});

test("room rule accepts exactly four uppercase alphanumerics", () => {
  assert.equal(protocol.isValidRoom("ABCD"), true);
  assert.equal(protocol.isValidRoom("A2B9"), true);
  assert.equal(protocol.isValidRoom("ABCDE"), false);
  assert.equal(protocol.isValidRoom("ABC"), false);
  assert.equal(protocol.isValidRoom("ABCDEFGH"), false);
  assert.equal(protocol.isValidRoom("abcd"), false);
  assert.equal(protocol.isValidRoom("AB-D"), false);
  assert.equal(protocol.isValidRoom(""), false);
  assert.equal(protocol.isValidRoom(null), false);
  assert.equal(protocol.isValidRoom(1234), false);
});

test("normalizeRoom trims and uppercases only strings", () => {
  assert.equal(protocol.normalizeRoom("  abcd  "), "ABCD");
  assert.equal(protocol.normalizeRoom("a2b9"), "A2B9");
  assert.equal(protocol.normalizeRoom(null), "");
  assert.equal(protocol.normalizeRoom(undefined), "");
  assert.equal(protocol.normalizeRoom({}), "");
  assert.equal(protocol.isValidRoom(protocol.normalizeRoom(" abcd ")), true);
  assert.equal(protocol.isValidRoom(protocol.normalizeRoom("abcde")), false);
});

test("room alphabet avoids ambiguous glyphs and has 32 distinct symbols", () => {
  assert.equal(protocol.ROOM_ALPHABET, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
  assert.equal(new Set(protocol.ROOM_ALPHABET).size, 32);
  for (const glyph of ["I", "O", "0", "1"]) {
    assert.equal(protocol.ROOM_ALPHABET.includes(glyph), false, glyph);
  }
});

test("generateRoom stays within the alphabet and requested length", () => {
  const codes = new Set();
  for (let i = 0; i < 200; i += 1) {
    const code = protocol.generateRoom();
    assert.equal(code.length, protocol.ROOM_LENGTH);
    assert.equal(protocol.isValidRoom(code), true);
    for (const char of code) assert.equal(protocol.ROOM_ALPHABET.includes(char), true);
    codes.add(code);
  }
  assert.ok(codes.size > 10);
  assert.equal(protocol.generateRoom(() => Uint8Array.from([0, 1, 2, 3])), "ABCD");
  assert.equal(protocol.generateRoom(() => Uint8Array.from([63, 62, 61, 60])), "9876");
  // Throwing or short byte sources fall back instead of crashing.
  assert.equal(protocol.isValidRoom(protocol.generateRoom(() => [])), true);
  assert.equal(
    protocol.isValidRoom(
      protocol.generateRoom(() => {
        throw new Error("no entropy");
      })
    ),
    true
  );
});

test("token validation requires 22-128 URL-safe characters", () => {
  assert.equal(protocol.TOKEN_BYTES, 16);
  assert.equal(protocol.TOKEN_MIN_LENGTH, 22);
  assert.equal(protocol.TOKEN_MAX_LENGTH, 128);
  assert.equal(protocol.isValidToken("a".repeat(22)), true);
  assert.equal(protocol.isValidToken("A".repeat(128)), true);
  assert.equal(protocol.isValidToken("a".repeat(21)), false);
  assert.equal(protocol.isValidToken("a".repeat(129)), false);
  assert.equal(protocol.isValidToken("a".repeat(32)), true);
  assert.equal(protocol.isValidToken("abcdefghijklmnopqrstuv"), true);
  assert.equal(protocol.isValidToken("abcdefghijklmnopqrstuvw"), true);
  assert.equal(protocol.isValidToken("abcdefghijklmnopqrstu"), false);
  assert.equal(protocol.isValidToken(""), false);
  assert.equal(protocol.isValidToken("   "), false);
  assert.equal(protocol.isValidToken(` ${"a".repeat(24)}`), false);
  assert.equal(protocol.isValidToken("a".repeat(24) + " "), false);
  assert.equal(protocol.isValidToken(`abc def ghi jkl mno pqr`), false);
  assert.equal(protocol.isValidToken(`${"a".repeat(23)}!`), false);
  assert.equal(protocol.isValidToken(`${"a".repeat(23)}+`), false);
  assert.equal(protocol.isValidToken(`${"a".repeat(23)}=`), false);
  assert.equal(protocol.isValidToken(null), false);
  assert.equal(protocol.isValidToken(undefined), false);
});

test("generateToken yields 32 lowercase hex characters from 16 bytes", () => {
  const token = protocol.generateToken(() => Uint8Array.from(Array(16).fill(0xab)));
  assert.equal(token, "ab".repeat(16));
  assert.equal(token.length, 32);
  assert.equal(protocol.isValidToken(token), true);
  const random = protocol.generateToken();
  assert.match(random, /^[0-9a-f]{32}$/);
  assert.equal(protocol.isValidToken(random), true);
  assert.match(protocol.generateToken(() => []), /^[0-9a-f]{32}$/);
});

test("message limits, types and commands are exported", () => {
  assert.equal(protocol.MAX_WS_PAYLOAD, 8192);
  assert.equal(protocol.MAX_PAD_PAYLOAD, 1024);
  assert.equal(protocol.MAX_INPUT_BUFFER, 16384);
  assert.equal(protocol.MAX_STATUS_SPEED, 400);
  assert.deepEqual(protocol.ALLOWED_COMMANDS, ["start", "pause", "camera", "reset"]);
  for (const command of protocol.ALLOWED_COMMANDS) {
    assert.equal(protocol.isValidCommand(command), true);
  }
  assert.equal(protocol.isValidCommand("eject"), false);
  assert.equal(protocol.isValidCommand(""), false);
  assert.equal(protocol.isValidCommand(null), false);

  for (const type of ["hello", "input", "command", "status", "event", "pads", "game", "error"]) {
    assert.equal(typeof protocol.MESSAGE_LIMITS[type], "number");
    assert.ok(protocol.MESSAGE_LIMITS[type] > 0);
    assert.ok(protocol.MESSAGE_LIMITS[type] <= protocol.MAX_WS_PAYLOAD);
  }
  assert.equal(protocol.isMessageEnvelope({ type: "input", steer: 0 }), true);
  assert.equal(protocol.isMessageEnvelope({ type: "status" }), true);
  assert.equal(protocol.isMessageEnvelope({ type: "unknown" }), false);
  assert.equal(protocol.isMessageEnvelope({ type: 1 }), false);
  assert.equal(protocol.isMessageEnvelope(null), false);
  assert.equal(protocol.isMessageEnvelope([]), false);
  assert.equal(protocol.isMessageEnvelope("input"), false);
});

test("default allowed origins cover local dev/preview and hosted pages", () => {
  assert.equal(Array.isArray(protocol.DEFAULT_ALLOWED_ORIGINS), true);
  assert.equal(Object.isFrozen(protocol.DEFAULT_ALLOWED_ORIGINS), true);
  for (const origin of [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "https://unknown-fig.github.io",
  ]) {
    assert.equal(protocol.DEFAULT_ALLOWED_ORIGINS.includes(origin), true, origin);
  }
  assert.equal(protocol.DEFAULT_ALLOWED_ORIGINS.includes("*"), false);
});
