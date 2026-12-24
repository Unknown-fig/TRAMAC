import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createRecoveryState,
  markContextLost,
  markContextRestored,
  markRenderFailed,
  markRenderedOk,
  probeWebGL2,
  shouldAdvanceSimulation,
  showFallback,
  webglUnavailableMessage,
  wireReloadButton,
} from "../src/boot-guard.js";

function fakeContext({ loseThrows = false, extensionThrows = false } = {}) {
  const log = { loseCalls: 0 };
  return {
    log,
    getExtension(name) {
      if (name !== "WEBGL_lose_context") return null;
      if (extensionThrows) throw new Error("extension blocked");
      return {
        loseContext() {
          log.loseCalls += 1;
          if (loseThrows) throw new Error("lose failed");
        },
      };
    },
  };
}

test("probeWebGL2 accepts a webgl2 context and releases it", () => {
  const calls = [];
  const context = fakeContext();
  const result = probeWebGL2({
    createCanvas() {
      return {
        getContext(type) {
          calls.push(type);
          return type === "webgl2" ? context : null;
        },
      };
    },
  });
  assert.deepEqual(result, { ok: true, contextType: "webgl2", reason: null });
  assert.deepEqual(calls, ["webgl2"]);
  assert.equal(context.log.loseCalls, 1);
});

test("probeWebGL2 falls back to webgl when webgl2 is null", () => {
  const calls = [];
  const context = fakeContext();
  const result = probeWebGL2({
    createCanvas() {
      return {
        getContext(type) {
          calls.push(type);
          if (type === "webgl") return context;
          return null;
        },
      };
    },
  });
  assert.deepEqual(result, { ok: true, contextType: "webgl", reason: null });
  assert.deepEqual(calls, ["webgl2", "webgl"]);
  assert.equal(context.log.loseCalls, 1);
});

test("probeWebGL2 reports failure when both contexts are null", () => {
  const calls = [];
  const result = probeWebGL2({
    createCanvas() {
      return {
        getContext(type) {
          calls.push(type);
          return null;
        },
      };
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.contextType, null);
  assert.match(result.reason, /webgl/i);
  assert.deepEqual(calls, ["webgl2", "webgl"]);
});

test("probeWebGL2 survives getContext throwing and nested release failures", () => {
  const context = fakeContext({ extensionThrows: true });
  const recovered = probeWebGL2({
    createCanvas() {
      return {
        getContext(type) {
          if (type === "webgl2") throw new Error("webgl2 blocked");
          return context;
        },
      };
    },
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.contextType, "webgl");

  const failing = probeWebGL2({
    createCanvas() {
      return {
        getContext() {
          throw new Error("getContext exploded");
        },
      };
    },
  });
  assert.equal(failing.ok, false);
  assert.match(failing.reason, /getContext exploded/);

  const loseThrows = probeWebGL2({
    createCanvas() {
      return {
        getContext(type) {
          return type === "webgl2" ? fakeContext({ loseThrows: true }) : null;
        },
      };
    },
  });
  assert.equal(loseThrows.ok, true);
  assert.equal(loseThrows.contextType, "webgl2");

  // getContext returning a context without getExtension or a throwing one.
  const bare = probeWebGL2({
    createCanvas() {
      return { getContext: (type) => (type === "webgl2" ? {} : null) };
    },
  });
  assert.equal(bare.ok, true);
  const extensionNull = probeWebGL2({
    createCanvas() {
      return {
        getContext: (type) =>
          type === "webgl2" ? { getExtension: () => null } : null,
      };
    },
  });
  assert.equal(extensionNull.ok, true);
});

test("probeWebGL2 returns failure when createCanvas or canvas shape throws", () => {
  const createThrows = probeWebGL2({
    createCanvas() {
      throw new Error("canvas creation blocked");
    },
  });
  assert.equal(createThrows.ok, false);
  assert.equal(createThrows.contextType, null);
  assert.match(createThrows.reason, /canvas creation blocked/);

  assert.equal(probeWebGL2({ createCanvas: () => null }).ok, false);
  assert.equal(probeWebGL2({ createCanvas: () => ({}) }).ok, false);
  assert.equal(
    probeWebGL2({
      createCanvas: () => ({
        get getContext() {
          throw new Error("getContext getter blocked");
        },
      }),
    }).ok,
    false
  );
});

test("probeWebGL2 handles missing or throwing document access", () => {
  const missing = probeWebGL2({ windowObject: {} });
  assert.equal(missing.ok, false);
  assert.equal(missing.contextType, null);
  assert.match(missing.reason, /document/i);

  const noGlobal = probeWebGL2();
  assert.equal(noGlobal.ok, false);
  assert.match(noGlobal.reason, /document/i);

  const throwingDoc = probeWebGL2({
    windowObject: {
      get document() {
        throw new Error("document blocked");
      },
    },
  });
  assert.equal(throwingDoc.ok, false);
  assert.match(throwingDoc.reason, /document/i);

  const createElementThrows = probeWebGL2({
    windowObject: {
      document: {
        createElement() {
          throw new Error("createElement blocked");
        },
      },
    },
  });
  assert.equal(createElementThrows.ok, false);
  assert.match(createElementThrows.reason, /createElement blocked/);

  // A working injected document object probes normally.
  const context = fakeContext();
  const ok = probeWebGL2({
    document: {
      createElement() {
        return {
          getContext: (type) => (type === "webgl2" ? context : null),
        };
      },
    },
  });
  assert.equal(ok.ok, true);
  assert.equal(context.log.loseCalls, 1);
});

function fakeElement(id) {
  const listeners = new Map();
  return {
    id,
    hidden: true,
    textContent: "",
    attributes: new Map(),
    removeAttribute(name) {
      this.attributes.delete(name);
    },
    setAttribute(name, value) {
      this.attributes.set(name, value);
    },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(listener);
    },
    listenerCount(type) {
      return listeners.get(type)?.length ?? 0;
    },
    click() {
      for (const listener of listeners.get("click") ?? []) listener({ type: "click" });
    },
  };
}

function fakeDocument(ids) {
  const elements = new Map();
  for (const id of ids) elements.set(id, fakeElement(id));
  return {
    elements,
    getElementById(id) {
      return elements.get(id) ?? null;
    },
  };
}

test("showFallback reveals the panel, hides recovery, fills detail and reloads once", () => {
  const doc = fakeDocument([
    "webgl-fallback",
    "webgl-recovery",
    "webgl-fallback-detail",
    "webgl-fallback-reload",
  ]);
  doc.elements.get("webgl-recovery").hidden = false;
  let reloads = 0;
  const status = showFallback({
    document: doc,
    error: new Error("<img src=x onerror=boom> driver lost"),
    reload: () => {
      reloads += 1;
    },
  });
  const fallback = doc.elements.get("webgl-fallback");
  const recovery = doc.elements.get("webgl-recovery");
  const detail = doc.elements.get("webgl-fallback-detail");
  const button = doc.elements.get("webgl-fallback-reload");

  assert.equal(status.shown, true);
  assert.equal(status.reloadWired, true);
  assert.equal(fallback.hidden, false);
  assert.equal(fallback.attributes.has("hidden"), false);
  assert.equal(recovery.hidden, true);
  assert.equal(recovery.attributes.get("hidden"), "");
  assert.equal(detail.textContent, status.message);
  assert.match(detail.textContent, /<img src=x onerror=boom> driver lost/);
  assert.match(status.message, /WebGL could not start/);
  assert.equal(reloads, 0);
  assert.equal(button.listenerCount("click"), 1);

  // Calling showFallback again does not stack duplicate click listeners.
  const second = showFallback({ document: doc, error: "still unavailable", reload: () => { reloads += 100; } });
  assert.equal(second.shown, true);
  assert.equal(button.listenerCount("click"), 1);

  button.click();
  button.click();
  assert.equal(reloads, 100);
});

test("showFallback uses injected window reload and tolerates missing elements", () => {
  const doc = fakeDocument(["webgl-fallback", "webgl-fallback-reload"]);
  const win = { location: { reloads: 0, reload() { this.reloads += 1; } } };
  const status = showFallback({
    document: doc,
    windowObject: win,
    error: "context creation failed",
  });
  assert.equal(status.shown, true);
  assert.equal(doc.elements.get("webgl-fallback").hidden, false);
  const button = doc.elements.get("webgl-fallback-reload");
  button.click();
  button.click();
  assert.equal(win.location.reloads, 1);

  const emptyDoc = { getElementById: () => null };
  const empty = showFallback({ document: emptyDoc, error: "x" });
  assert.equal(empty.shown, false);
  assert.equal(empty.reloadWired, false);

  assert.doesNotThrow(() => showFallback({ document: null, error: "x" }));
  assert.doesNotThrow(() =>
    showFallback({
      document: {
        getElementById() {
          throw new Error("dom broken");
        },
      },
    })
  );
  // A button without addEventListener still gets a working onclick.
  const plainButton = fakeElement("webgl-fallback-reload");
  delete plainButton.addEventListener;
  let plainReloads = 0;
  const plainDoc = {
    getElementById(id) {
      if (id === "webgl-fallback") return fakeElement("webgl-fallback");
      if (id === "webgl-fallback-reload") return plainButton;
      return null;
    },
  };
  showFallback({ document: plainDoc, error: "x", reload: () => { plainReloads += 1; } });
  plainButton.onclick();
  plainButton.onclick();
  assert.equal(plainReloads, 1);
});

test("webglUnavailableMessage is plain guidance with optional detail", () => {
  assert.match(webglUnavailableMessage(), /WebGL could not start/);
  assert.match(webglUnavailableMessage("driver blocked"), /driver blocked/);
  assert.equal(webglUnavailableMessage("  "), webglUnavailableMessage());
  assert.equal(webglUnavailableMessage({ message: "gpu off" }).includes("gpu off"), true);
});

test("wireReloadButton ignores missing buttons", () => {
  assert.equal(wireReloadButton(null, () => {}), false);
  assert.equal(wireReloadButton(undefined, () => {}), false);
  const element = fakeElement("reload");
  assert.equal(wireReloadButton(element, () => {}), true);
  assert.equal(element.listenerCount("click"), 1);
});

test("recovery state starts healthy and holds simulation while lost", () => {
  const state = createRecoveryState();
  assert.deepEqual(state, { lost: false, awaitingRender: false, overlayVisible: false });
  assert.equal(shouldAdvanceSimulation(state), true);

  markContextLost(state);
  assert.deepEqual(state, { lost: true, awaitingRender: false, overlayVisible: true });
  assert.equal(shouldAdvanceSimulation(state), false);

  // A render-ok signal during loss must not hide the overlay or unhold.
  markRenderedOk(state);
  assert.equal(state.lost, true);
  assert.equal(state.awaitingRender, false);
  assert.equal(state.overlayVisible, true);
  assert.equal(shouldAdvanceSimulation(state), false);
});

test("recovery keeps the overlay until a post-restore render succeeds", () => {
  const state = createRecoveryState();
  markContextLost(state);
  markContextRestored(state);
  assert.deepEqual(state, { lost: false, awaitingRender: true, overlayVisible: true });
  assert.equal(shouldAdvanceSimulation(state), false);

  markRenderFailed(state);
  assert.equal(state.awaitingRender, true);
  assert.equal(state.overlayVisible, true);
  assert.equal(shouldAdvanceSimulation(state), false);

  markRenderedOk(state);
  assert.equal(state.awaitingRender, false);
  assert.equal(state.overlayVisible, false);
  assert.equal(shouldAdvanceSimulation(state), true);

  // Losing the context again re-arms the hold.
  markContextLost(state);
  assert.equal(state.overlayVisible, true);
  assert.equal(shouldAdvanceSimulation(state), false);
  markContextRestored(state);
  markRenderedOk(state);
  assert.deepEqual(state, { lost: false, awaitingRender: false, overlayVisible: false });
  assert.equal(shouldAdvanceSimulation(state), true);
});

test("markRenderFailed never clears the overlay", () => {
  const state = createRecoveryState();
  markRenderFailed(state);
  assert.equal(state.awaitingRender, true);
  assert.equal(state.overlayVisible, true);
  assert.equal(shouldAdvanceSimulation(state), false);
});
