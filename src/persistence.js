// Central safe wrapper around browser storage. Every operation catches
// blocked/quota/security failures, records health and (for writes/removes)
// queues a single deduplicated failure notification for the UI banner.

function describeError(error) {
  if (!error) return "storage unavailable";
  if (typeof error === "string") return error;
  const name = typeof error.name === "string" ? error.name : "";
  const message =
    typeof error.message === "string" && error.message
      ? error.message
      : String(error);
  if (name && !message.includes(name)) return `${name}: ${message}`;
  return message || name || "storage unavailable";
}

function defaultStorage() {
  if (typeof window !== "undefined") return window.localStorage;
  if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
    return globalThis.localStorage;
  }
  return null;
}

export function createPersistence(options = {}) {
  const hasExplicitStorage = Object.prototype.hasOwnProperty.call(options, "storage");
  const storageOption = options.storage;
  const onFailure = options.onFailure;

  const health = {
    available: true,
    lastError: null,
    failedReads: 0,
    failedWrites: 0,
    failedRemoves: 0,
    failures: 0,
    notified: false,
    dismissed: false,
  };

  const listeners = new Set();
  let queued = false;
  let delivered = false;
  let queuedPayload = null;

  function resolveStorage() {
    if (hasExplicitStorage) {
      return typeof storageOption === "function" ? storageOption() : storageOption;
    }
    return defaultStorage();
  }

  function callStorage(method, args) {
    const backend = resolveStorage();
    if (!backend) throw new Error("storage unavailable");
    const fn = backend[method];
    if (typeof fn !== "function") throw new Error(`storage.${method} is not available`);
    // LocalStorage methods require the Storage object as `this`.
    return fn.apply(backend, args);
  }

  function getHealth() {
    return { ...health, pendingNotification: queued };
  }

  function flushNotification() {
    if (!queued || health.dismissed) return;
    queued = false;
    delivered = true;
    const payload = queuedPayload;
    queuedPayload = null;
    if (typeof onFailure === "function") {
      try {
        onFailure(payload);
      } catch {
        /* notification listeners must never break gameplay */
      }
    }
    for (const listener of Array.from(listeners)) {
      try {
        listener(payload);
      } catch {
        /* ignore subscriber failures */
      }
    }
  }

  function notifyFailure(payload) {
    if (health.dismissed || delivered || queued) return;
    queued = true;
    queuedPayload = payload;
    health.notified = true;
    if (listeners.size > 0 || typeof onFailure === "function") {
      flushNotification();
    }
  }

  function recordFailure(operation, key, error) {
    health.available = false;
    health.lastError = describeError(error);
    health.failures += 1;
    if (operation === "read") health.failedReads += 1;
    else if (operation === "write") health.failedWrites += 1;
    else if (operation === "remove") health.failedRemoves += 1;
    const payload = {
      operation,
      key: key ?? null,
      error: error ?? new Error(health.lastError),
      message: health.lastError,
      health: getHealth(),
    };
    if (operation === "write" || operation === "remove") notifyFailure(payload);
    return payload;
  }

  function getItem(key) {
    try {
      const value = callStorage("getItem", [String(key)]);
      return { ok: true, value: value === undefined ? null : value };
    } catch (error) {
      recordFailure("read", key, error);
      return { ok: false, value: null, error: describeError(error) };
    }
  }

  function setItem(key, value) {
    try {
      callStorage("setItem", [String(key), String(value)]);
      return { ok: true };
    } catch (error) {
      const message = describeError(error);
      recordFailure("write", key, error);
      return { ok: false, error: message };
    }
  }

  function removeItem(key) {
    try {
      callStorage("removeItem", [String(key)]);
      return { ok: true };
    } catch (error) {
      const message = describeError(error);
      recordFailure("remove", key, error);
      return { ok: false, error: message };
    }
  }

  function readJson(key, fallback = null) {
    const result = getItem(key);
    if (!result.ok || result.value === null || result.value === undefined || result.value === "") {
      return fallback;
    }
    try {
      return JSON.parse(result.value);
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    let serialized;
    try {
      serialized = JSON.stringify(value);
    } catch (error) {
      return { ok: false, error: describeError(error) };
    }
    if (serialized === undefined) {
      return { ok: false, error: "value is not JSON-serializable" };
    }
    return setItem(key, serialized);
  }

  function subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    if (queued && !health.dismissed) flushNotification();
    return () => {
      listeners.delete(listener);
    };
  }

  function dismiss() {
    health.dismissed = true;
    queued = false;
    queuedPayload = null;
  }

  return {
    getItem,
    setItem,
    removeItem,
    readJson,
    writeJson,
    getHealth,
    subscribe,
    dismiss,
    get health() {
      return getHealth();
    },
  };
}

export const persistence = createPersistence();

export function getPersistence() {
  return persistence;
}
