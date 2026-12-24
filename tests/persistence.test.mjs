import { test } from "node:test";
import assert from "node:assert/strict";
import { createPersistence } from "../src/persistence.js";

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function namedError(name, message) {
  const error = new Error(message);
  error.name = name;
  return error;
}

test("normal round trips keep exact tarmac.* keys and byte-compatible payloads", () => {
  const storage = fakeStorage();
  const p = createPersistence({ storage });

  assert.deepEqual(p.getItem("tarmac.layout"), { ok: true, value: null });
  assert.deepEqual(p.setItem("tarmac.layout", "monza"), { ok: true });
  assert.equal(storage.data.get("tarmac.layout"), "monza");
  assert.deepEqual(p.getItem("tarmac.layout"), { ok: true, value: "monza" });

  const payload = JSON.stringify({ steerAxis: "3", steerInvert: true });
  assert.deepEqual(p.writeJson("tarmac.controls", { steerAxis: "3", steerInvert: true }), {
    ok: true,
  });
  assert.equal(storage.data.get("tarmac.controls"), payload);
  assert.deepEqual(p.readJson("tarmac.controls", {}), {
    steerAxis: "3",
    steerInvert: true,
  });

  assert.equal(storage.data.get("tarmac.bestLap.monza"), undefined);
  assert.deepEqual(p.setItem("tarmac.bestLap.monza", String(83.456)), { ok: true });
  assert.equal(storage.data.get("tarmac.bestLap.monza"), "83.456");

  assert.deepEqual(p.removeItem("tarmac.layout"), { ok: true });
  assert.equal(storage.data.has("tarmac.layout"), false);
  assert.deepEqual(p.getItem("tarmac.layout"), { ok: true, value: null });
  assert.deepEqual(p.getHealth(), {
    available: true,
    lastError: null,
    failedReads: 0,
    failedWrites: 0,
    failedRemoves: 0,
    failures: 0,
    notified: false,
    dismissed: false,
    pendingNotification: false,
  });
});

test("null storage, throwing providers and throwing method getters never throw", () => {
  const nullBackend = createPersistence({ storage: null });
  const nullRead = nullBackend.getItem("tarmac.x");
  assert.equal(nullRead.ok, false);
  assert.equal(nullRead.value, null);
  assert.equal(nullBackend.setItem("tarmac.x", "1").ok, false);
  assert.equal(nullBackend.removeItem("tarmac.x").ok, false);
  assert.equal(nullBackend.getHealth().available, false);
  assert.equal(nullBackend.getHealth().failures, 3);

  const throwingProvider = createPersistence({
    storage() {
      throw namedError("SecurityError", "storage is blocked");
    },
  });
  const blockedRead = throwingProvider.getItem("tarmac.x");
  assert.equal(blockedRead.ok, false);
  assert.equal(blockedRead.value, null);
  assert.match(blockedRead.error, /SecurityError/);
  const blockedWrite = throwingProvider.setItem("tarmac.x", "1");
  assert.equal(blockedWrite.ok, false);
  assert.match(blockedWrite.error, /storage is blocked/);
  assert.equal(throwingProvider.getHealth().available, false);
  assert.match(throwingProvider.getHealth().lastError, /SecurityError/);

  const getterThrowing = createPersistence({
    storage: {
      get getItem() {
        throw new Error("getItem getter blocked");
      },
      get setItem() {
        throw new Error("setItem getter blocked");
      },
      get removeItem() {
        throw new Error("removeItem getter blocked");
      },
    },
  });
  assert.equal(getterThrowing.getItem("tarmac.x").ok, false);
  assert.equal(getterThrowing.setItem("tarmac.x", "1").ok, false);
  assert.equal(getterThrowing.removeItem("tarmac.x").ok, false);
  assert.equal(getterThrowing.getHealth().failedReads, 1);
  assert.equal(getterThrowing.getHealth().failedWrites, 1);
  assert.equal(getterThrowing.getHealth().failedRemoves, 1);
});

test("default window.localStorage access handles a throwing property getter", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    get() {
      throw namedError("SecurityError", "localStorage disabled");
    },
  });
  try {
    // The singleton resolves window lazily on each call.
    const p = createPersistence();
    const read = p.getItem("tarmac.x");
    assert.equal(read.ok, false);
    assert.equal(read.value, null);
    assert.match(read.error, /SecurityError/);
    assert.equal(p.getHealth().available, false);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else delete globalThis.window;
  }
});

test("setItem QuotaExceededError and removeItem SecurityError return status and health", () => {
  const quota = namedError("QuotaExceededError", "quota exceeded");
  const security = namedError("SecurityError", "remove blocked");
  const failures = [];
  const storage = {
    getItem() {
      return null;
    },
    setItem() {
      throw quota;
    },
    removeItem() {
      throw security;
    },
  };
  const p = createPersistence({ storage, onFailure: (info) => failures.push(info) });

  const write = p.setItem("tarmac.volume", "50");
  assert.equal(write.ok, false);
  assert.match(write.error, /QuotaExceededError/);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].operation, "write");
  assert.equal(failures[0].key, "tarmac.volume");

  const remove = p.removeItem("tarmac.volume");
  assert.equal(remove.ok, false);
  assert.match(remove.error, /SecurityError/);
  // Still only one notification for the session.
  assert.equal(failures.length, 1);

  const health = p.getHealth();
  assert.equal(health.available, false);
  assert.match(health.lastError, /SecurityError/);
  assert.equal(health.failedWrites, 1);
  assert.equal(health.failedRemoves, 1);
  assert.equal(health.failures, 2);
  assert.equal(health.notified, true);
  assert.equal(health.lastError.includes("remove blocked"), true);
});

test("corrupted JSON reads fall back safely without notifications", () => {
  const storage = fakeStorage({
    "tarmac.controls": "{not valid json",
    "tarmac.custom.works": JSON.stringify({ finish: "matte" }),
  });
  const events = [];
  const p = createPersistence({ storage, onFailure: (info) => events.push(info) });

  assert.deepEqual(p.readJson("tarmac.controls", { steerAxis: "auto" }), {
    steerAxis: "auto",
  });
  assert.deepEqual(p.readJson("tarmac.custom.works", null), { finish: "matte" });
  assert.equal(p.readJson("tarmac.missing", "fallback"), "fallback");
  assert.equal(events.length, 0);
  assert.equal(p.getHealth().available, true);
  assert.equal(p.getHealth().failedReads, 0);
});

test("read failures record health but do not trigger the write warning", () => {
  const events = [];
  const storage = {
    getItem() {
      throw namedError("SecurityError", "read blocked");
    },
    setItem() {},
    removeItem() {},
  };
  const p = createPersistence({ storage, onFailure: (info) => events.push(info) });
  const result = p.getItem("tarmac.driver");
  assert.equal(result.ok, false);
  assert.equal(result.value, null);
  assert.equal(events.length, 0);
  assert.equal(p.getHealth().failedReads, 1);
  assert.equal(p.getHealth().failures, 1);
  assert.equal(p.getHealth().available, false);
  assert.equal(p.getHealth().notified, false);

  let subscribed = 0;
  p.subscribe(() => {
    subscribed += 1;
  });
  p.setItem("tarmac.driver", "{\"name\":\"ACE\"}");
  // This fake setItem succeeds, so still no warning.
  assert.equal(subscribed, 0);
});

test("failures are deduplicated and dismissal silences further notifications", () => {
  const storage = {
    getItem() {
      return null;
    },
    setItem() {
      throw namedError("QuotaExceededError", "full");
    },
    removeItem() {
      throw namedError("SecurityError", "blocked");
    },
  };
  const events = [];
  const p = createPersistence({ storage, onFailure: (info) => events.push(info) });
  p.setItem("a", "1");
  p.setItem("b", "2");
  p.writeJson("c", { x: 1 });
  assert.equal(events.length, 1);
  assert.equal(p.getHealth().failedWrites, 3);
  assert.equal(p.getHealth().notified, true);

  p.dismiss();
  assert.equal(p.getHealth().dismissed, true);
  p.setItem("d", "3");
  p.removeItem("a");
  assert.equal(events.length, 1);
  assert.equal(p.getHealth().failedWrites, 4);
  assert.equal(p.getHealth().failedRemoves, 1);

  let late = 0;
  p.subscribe(() => {
    late += 1;
  });
  p.setItem("e", "4");
  assert.equal(late, 0);
});

test("queued failure is delivered once to a late subscriber", () => {
  const storage = {
    getItem() {
      return null;
    },
    setItem() {
      throw namedError("QuotaExceededError", "full");
    },
    removeItem() {},
  };
  const p = createPersistence({ storage });
  p.setItem("tarmac.volume", "10");
  const pending = p.getHealth();
  assert.equal(pending.notified, true);
  assert.equal(pending.pendingNotification, true);

  const received = [];
  const unsubscribe = p.subscribe((info) => received.push(info));
  assert.equal(received.length, 1);
  assert.equal(received[0].operation, "write");
  assert.equal(received[0].key, "tarmac.volume");
  assert.equal(p.getHealth().pendingNotification, false);

  p.setItem("tarmac.volume", "20");
  assert.equal(received.length, 1);
  unsubscribe();

  // A fresh failed storage queues, gets dismissed, and is never delivered.
  const p2 = createPersistence({ storage });
  p2.setItem("tarmac.volume", "10");
  p2.dismiss();
  let afterDismiss = 0;
  p2.subscribe(() => {
    afterDismiss += 1;
  });
  assert.equal(afterDismiss, 0);
  assert.equal(p2.getHealth().pendingNotification, false);
});

test("subscriber exceptions never escape or block other subscribers", () => {
  const storage = {
    getItem() {
      return null;
    },
    setItem() {
      throw namedError("QuotaExceededError", "full");
    },
    removeItem() {},
  };
  const p = createPersistence({ storage });
  let second = 0;
  p.subscribe(() => {
    throw new Error("banner exploded");
  });
  p.subscribe(() => {
    second += 1;
  });
  assert.doesNotThrow(() => p.setItem("tarmac.x", "1"));
  assert.equal(second, 1);
});

test("health snapshots are copies and pending notifications reset on delivery", () => {
  const storage = {
    getItem() {
      return null;
    },
    setItem() {
      throw namedError("QuotaExceededError", "full");
    },
    removeItem() {},
  };
  const p = createPersistence({ storage });
  const snapshot = p.getHealth();
  snapshot.available = "mutated";
  snapshot.failedWrites = 999;
  assert.equal(p.getHealth().available, true);
  assert.equal(p.getHealth().failedWrites, 0);
  assert.equal(p.health.available, true);

  p.setItem("k", "v");
  let count = 0;
  p.subscribe(() => {
    count += 1;
  });
  assert.equal(count, 1);
  assert.equal(p.getHealth().pendingNotification, false);
  assert.equal(p.getHealth().failedWrites, 1);
  assert.equal(p.getHealth().available, false);
});
