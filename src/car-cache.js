// Pure bounded LRU policy with pin tracking. Used for decoded car models
// (src/car-model.js) and covered directly by node:test. No Three/DOM imports.
//
// Entries are either live values or placeholders created by pin() on a missing
// key so an in-flight load reserves its slot. A pinned entry is never evicted;
// only live unpinned entries count toward maxUnpinned. onEvict is invoked at
// most once per live value, after the entry has been removed from the map, and
// any error it throws is swallowed so policy state stays consistent.

export function createBoundedCache({ maxUnpinned = 3, onEvict } = {}) {
  const cap = Number.isFinite(maxUnpinned)
    ? Math.max(0, Math.floor(maxUnpinned))
    : 3;
  const entries = new Map();
  let evictions = 0;
  let disposals = 0;

  function touch(key, entry) {
    entries.delete(key);
    entries.set(key, entry);
  }

  function dispose(entry, key) {
    disposals += 1;
    if (typeof onEvict !== "function") return;
    try {
      onEvict(entry.value, key);
    } catch {
      // A failing disposer must not corrupt cache ownership.
    }
  }

  function enforce() {
    for (;;) {
      let unpinned = 0;
      let victimKey = null;
      let victim = null;
      for (const [key, entry] of entries) {
        if (!entry.live || entry.pins > 0) continue;
        unpinned += 1;
        if (!victim) {
          victimKey = key;
          victim = entry;
        }
      }
      if (unpinned <= cap || !victim) return;
      entries.delete(victimKey);
      evictions += 1;
      dispose(victim, victimKey);
    }
  }

  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry || !entry.live) return undefined;
      touch(key, entry);
      return entry.value;
    },

    has(key) {
      const entry = entries.get(key);
      return Boolean(entry && entry.live);
    },

    put(key, value) {
      const existing = entries.get(key);
      const pins = existing ? existing.pins : 0;
      if (existing) {
        entries.delete(key);
        if (existing.live) dispose(existing, key);
      }
      entries.set(key, { value, live: true, pins });
      enforce();
    },

    pin(key) {
      let entry = entries.get(key);
      if (!entry) {
        entry = { value: undefined, live: false, pins: 0 };
        entries.set(key, entry);
      }
      entry.pins += 1;
      return entry.pins;
    },

    unpin(key) {
      const entry = entries.get(key);
      if (!entry) return 0;
      entry.pins = Math.max(0, entry.pins - 1);
      if (entry.pins > 0) return entry.pins;
      if (!entry.live) {
        entries.delete(key);
        return 0;
      }
      // A just-released entry is the most recent valid unpinned candidate;
      // it only loses to older unpinned entries when the cap is exceeded.
      touch(key, entry);
      enforce();
      return 0;
    },

    delete(key) {
      const entry = entries.get(key);
      if (!entry) return false;
      entries.delete(key);
      if (entry.live) dispose(entry, key);
      return true;
    },

    clear() {
      const removed = [...entries];
      entries.clear();
      for (const [key, entry] of removed) {
        if (entry.live) dispose(entry, key);
      }
    },

    stats() {
      let pinned = 0;
      let unpinned = 0;
      for (const entry of entries.values()) {
        if (!entry.live) continue;
        if (entry.pins > 0) pinned += 1;
        else unpinned += 1;
      }
      return {
        size: pinned + unpinned,
        pinned,
        unpinned,
        maxUnpinned: cap,
        evictions,
        disposals,
      };
    },
  };
}
