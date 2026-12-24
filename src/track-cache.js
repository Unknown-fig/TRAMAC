// Pure bounded LRU policy for built tracks. No Three/DOM imports. Entries may
// be pinned (the active track); only unpinned entries are evicted, least
// recently used first, and dispose(track, layoutId) runs once per removal.

export function createTrackCache({ maxCached = 2, dispose } = {}) {
  const cap = Number.isFinite(maxCached)
    ? Math.max(0, Math.floor(maxCached))
    : 2;
  const entries = new Map();
  let evictions = 0;
  let disposals = 0;

  function touch(key, entry) {
    entries.delete(key);
    entries.set(key, entry);
  }

  function disposeEntry(entry, key) {
    disposals += 1;
    if (typeof dispose !== "function") return;
    try {
      dispose(entry.value, key);
    } catch {
      // Disposal failures must not corrupt cache ownership.
    }
  }

  function enforce() {
    for (;;) {
      let live = 0;
      let victimKey = null;
      let victim = null;
      for (const [key, entry] of entries) {
        if (!entry.live) continue;
        live += 1;
        if (!victim && entry.pins === 0) {
          victimKey = key;
          victim = entry;
        }
      }
      if (live <= cap || !victim) return;
      entries.delete(victimKey);
      evictions += 1;
      disposeEntry(victim, victimKey);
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
        if (existing.live) disposeEntry(existing, key);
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
      touch(key, entry);
      enforce();
      return 0;
    },

    delete(key) {
      const entry = entries.get(key);
      if (!entry) return false;
      entries.delete(key);
      if (entry.live) disposeEntry(entry, key);
      return true;
    },

    clear() {
      const removed = [...entries];
      entries.clear();
      for (const [key, entry] of removed) {
        if (entry.live) disposeEntry(entry, key);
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
        maxCached: cap,
        evictions,
        disposals,
      };
    },
  };
}
