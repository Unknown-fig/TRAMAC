import test from "node:test";
import assert from "node:assert/strict";
import { createBoundedCache } from "../src/car-cache.js";

function fakeValue(name) {
  return { name, disposed: 0 };
}

test("bounds unpinned entries and evicts least-recently-used values once", () => {
  const evicted = [];
  const cache = createBoundedCache({
    maxUnpinned: 3,
    onEvict: (value, key) => {
      value.disposed += 1;
      evicted.push(key);
    },
  });
  const values = ["a", "b", "c", "d", "e"].map(fakeValue);
  cache.put("a", values[0]);
  cache.put("b", values[1]);
  cache.put("c", values[2]);
  assert.deepEqual(cache.stats(), {
    size: 3,
    pinned: 0,
    unpinned: 3,
    maxUnpinned: 3,
    evictions: 0,
    disposals: 0,
  });

  // Refresh a so b becomes the oldest unpinned entry.
  assert.equal(cache.get("a"), values[0]);
  cache.put("d", values[3]);
  assert.equal(cache.has("b"), false);
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("c"), true);
  assert.equal(cache.has("d"), true);
  assert.deepEqual(evicted, ["b"]);
  assert.equal(values[1].disposed, 1);

  // has() does not refresh recency, so c is still older than a and d.
  cache.put("e", values[4]);
  assert.deepEqual(evicted, ["b", "c"]);
  assert.equal(values[2].disposed, 1);
  assert.equal(values[0].disposed, 0);

  const stats = cache.stats();
  assert.equal(stats.size, 3);
  assert.equal(stats.unpinned, 3);
  assert.equal(stats.evictions, 2);
  assert.equal(stats.disposals, 2);
});

test("pinned entries survive overflow and unpin triggers deferred eviction", () => {
  const disposed = [];
  const cache = createBoundedCache({
    maxUnpinned: 2,
    onEvict: (value, key) => disposed.push([key, value]),
  });
  const a = fakeValue("a");
  const b = fakeValue("b");
  const c = fakeValue("c");
  const d = fakeValue("d");
  cache.put("a", a);
  cache.put("b", b);
  assert.equal(cache.pin("a"), 1);
  cache.put("c", c);
  // pinned a + unpinned b,c = 2 unpinned fits the cap.
  assert.deepEqual(cache.stats(), {
    size: 3,
    pinned: 1,
    unpinned: 2,
    maxUnpinned: 2,
    evictions: 0,
    disposals: 0,
  });

  // Adding d overflows the unpinned cap; pinned a must not be evicted and the
  // oldest unpinned entry b is removed instead.
  cache.put("d", d);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), false);
  assert.equal(cache.has("c"), true);
  assert.equal(cache.has("d"), true);
  assert.deepEqual(disposed, [["b", b]]);
  assert.equal(cache.stats().pinned, 1);
  assert.equal(cache.stats().unpinned, 2);

  // Releasing a touches it as the most recent unpinned candidate, so c (the
  // oldest unpinned entry) is evicted by the deferred overflow.
  assert.equal(cache.unpin("a"), 0);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("c"), false);
  assert.equal(cache.has("d"), true);
  assert.deepEqual(disposed, [["b", b], ["c", c]]);
  assert.deepEqual(cache.stats(), {
    size: 2,
    pinned: 0,
    unpinned: 2,
    maxUnpinned: 2,
    evictions: 2,
    disposals: 2,
  });
  assert.equal(a.disposed, 0);
  assert.equal(b.disposed, 0); // disposal is delegated to onEvict
});

test("pinned entries are counted live and are never evicted while pinned", () => {
  const disposed = [];
  const cache = createBoundedCache({
    maxUnpinned: 0,
    onEvict: (value, key) => disposed.push(key),
  });
  const a = fakeValue("a");
  const b = fakeValue("b");
  cache.pin("a");
  cache.put("a", a);
  cache.pin("b");
  cache.put("b", b);
  cache.put("c", fakeValue("c"));
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.has("c"), false);
  assert.deepEqual(disposed, ["c"]);
  assert.deepEqual(cache.stats(), {
    size: 2,
    pinned: 2,
    unpinned: 0,
    maxUnpinned: 0,
    evictions: 1,
    disposals: 1,
  });
});

test("pin reserves a placeholder slot that put fills and keeps pinned", () => {
  const disposed = [];
  const cache = createBoundedCache({
    maxUnpinned: 1,
    onEvict: (value, key) => disposed.push(key),
  });
  cache.pin("loading");
  assert.equal(cache.has("loading"), false);
  assert.equal(cache.get("loading"), undefined);
  assert.deepEqual(cache.stats(), {
    size: 0,
    pinned: 0,
    unpinned: 0,
    maxUnpinned: 1,
    evictions: 0,
    disposals: 0,
  });

  // A placeholder does not count as a live unpinned entry and survives cache
  // pressure on other live entries.
  cache.put("a", fakeValue("a"));
  cache.put("b", fakeValue("b"));
  assert.deepEqual(disposed, ["a"]);
  cache.put("c", fakeValue("c"));
  assert.deepEqual(disposed, ["a", "b"]);

  const loaded = fakeValue("loading");
  cache.put("loading", loaded);
  assert.equal(cache.get("loading"), loaded);
  assert.equal(cache.pin("loading"), 2);
  cache.put("d", fakeValue("d"));
  // The filled entry stayed pinned across put, so it survives overflow while
  // unpinned c is evicted.
  assert.equal(cache.has("loading"), true);
  assert.equal(cache.has("c"), false);
  assert.equal(cache.has("d"), true);
  assert.deepEqual(disposed, ["a", "b", "c"]);
  assert.deepEqual(cache.stats(), {
    size: 2,
    pinned: 1,
    unpinned: 1,
    maxUnpinned: 1,
    evictions: 3,
    disposals: 3,
  });
});

test("placeholder removal on load failure skips onEvict and clears zero pins", () => {
  let evictions = 0;
  const cache = createBoundedCache({
    maxUnpinned: 3,
    onEvict: () => {
      evictions += 1;
    },
  });
  cache.pin("x");
  cache.pin("x");
  assert.equal(cache.delete("x"), true);
  assert.equal(cache.delete("x"), false);
  assert.equal(evictions, 0);
  assert.deepEqual(cache.stats(), {
    size: 0,
    pinned: 0,
    unpinned: 0,
    maxUnpinned: 3,
    evictions: 0,
    disposals: 0,
  });

  // Unpin on a missing key and double unpin both clamp harmlessly.
  assert.equal(cache.unpin("missing"), 0);
  cache.pin("y");
  cache.put("y", fakeValue("y"));
  assert.equal(cache.unpin("y"), 0);
  assert.equal(cache.unpin("y"), 0);
  assert.equal(cache.has("y"), true);
  assert.equal(evictions, 0);

  // A placeholder abandoned by unpin is removed without invoking onEvict.
  cache.pin("z");
  assert.equal(cache.unpin("z"), 0);
  assert.equal(cache.has("z"), false);
  cache.put("z", fakeValue("z"));
  assert.equal(evictions, 0);
});

test("re-putting a live key disposes the previous value exactly once", () => {
  const disposed = [];
  const cache = createBoundedCache({
    maxUnpinned: 2,
    onEvict: (value, key) => disposed.push([key, value.name]),
  });
  const first = fakeValue("first");
  const second = fakeValue("second");
  cache.put("a", first);
  cache.pin("a");
  cache.put("a", second);
  assert.deepEqual(disposed, [["a", "first"]]);
  assert.equal(cache.get("a"), second);
  assert.deepEqual(cache.stats(), {
    size: 1,
    pinned: 1,
    unpinned: 0,
    maxUnpinned: 2,
    evictions: 0,
    disposals: 1,
  });

  cache.delete("a");
  assert.deepEqual(disposed, [
    ["a", "first"],
    ["a", "second"],
  ]);
  assert.equal(cache.stats().size, 0);
  assert.equal(cache.stats().disposals, 2);
  assert.equal(cache.stats().evictions, 0);
});

test("delete and clear invoke onEvict once per live value", () => {
  const calls = [];
  const cache = createBoundedCache({
    maxUnpinned: 5,
    onEvict: (value, key) => calls.push(key),
  });
  const a = fakeValue("a");
  const b = fakeValue("b");
  cache.put("a", a);
  cache.put("b", b);
  cache.pin("c");
  assert.equal(cache.delete("a"), true);
  assert.equal(cache.delete("a"), false);
  assert.equal(cache.delete("c"), true);
  cache.put("d", fakeValue("d"));
  cache.put("e", fakeValue("e"));
  assert.deepEqual(calls, ["a"]);

  cache.clear();
  assert.deepEqual(calls, ["a", "b", "d", "e"]);
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.stats().size, 0);
  assert.equal(cache.stats().disposals, 4);
  cache.clear();
  assert.deepEqual(calls, ["a", "b", "d", "e"]);
});

test("throwing onEvict never leaves the cache inconsistent", () => {
  const cache = createBoundedCache({
    maxUnpinned: 1,
    onEvict: () => {
      throw new Error("dispose exploded");
    },
  });
  const a = fakeValue("a");
  const b = fakeValue("b");
  cache.put("a", a);
  assert.doesNotThrow(() => cache.put("b", b));
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.stats().evictions, 1);
  assert.equal(cache.stats().disposals, 1);

  assert.doesNotThrow(() => cache.delete("b"));
  assert.equal(cache.stats().size, 0);
  assert.equal(cache.stats().disposals, 2);
  cache.pin("c");
  cache.put("c", fakeValue("c"));
  assert.doesNotThrow(() => cache.clear());
  assert.equal(cache.stats().size, 0);
  assert.equal(cache.stats().disposals, 3);
});

test("reentrant onEvict mutations settle with bounded state", () => {
  const seen = [];
  let cache = null;
  const d = fakeValue("d");
  cache = createBoundedCache({
    maxUnpinned: 1,
    onEvict: (value, key) => {
      seen.push(key);
      if (key === "a") cache.put("d", d);
    },
  });
  cache.put("a", fakeValue("a"));
  cache.put("b", fakeValue("b"));
  assert.deepEqual(seen, ["a", "b"]);
  assert.equal(cache.has("d"), true);
  assert.equal(cache.has("b"), false);
  assert.equal(cache.stats().size, 1);
  assert.equal(cache.stats().evictions, 2);
  assert.equal(cache.stats().disposals, 2);
});
