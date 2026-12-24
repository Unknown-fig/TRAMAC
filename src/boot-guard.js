// Pure boot/WebGL resilience helpers. This module has no Three.js import and
// does not touch the DOM at import time, so it can run before the game bundle
// (or before any stylesheet) and can be unit tested directly in Node.

const reloadRegistry = new WeakMap();

function describeReason(error) {
  if (error === null || error === undefined) return "";
  if (typeof error === "string") return error;
  try {
    if (typeof error.message === "string" && error.message) return error.message;
    return String(error);
  } catch {
    return "";
  }
}

function resolveDocument(docOption, windowObject) {
  if (docOption) return docOption;
  if (windowObject !== undefined) {
    try {
      return windowObject?.document ?? null;
    } catch {
      return null;
    }
  }
  try {
    return typeof document !== "undefined" ? document : null;
  } catch {
    return null;
  }
}

function releaseContext(context) {
  if (!context) return;
  try {
    const lose =
      typeof context.getExtension === "function"
        ? context.getExtension("WEBGL_lose_context")
        : null;
    if (lose && typeof lose.loseContext === "function") lose.loseContext();
  } catch {
    /* releasing the probe context is best-effort */
  }
}

/**
 * Probe for a working WebGL context without letting any browser/GPU quirk
 * throw into the boot path. Returns { ok, contextType, reason }; any context
 * created for the probe is released again through WEBGL_lose_context.
 */
export function probeWebGL2({ createCanvas, windowObject, document: docOption } = {}) {
  let context = null;
  try {
    const doc = resolveDocument(docOption, windowObject);
    let canvas = null;
    if (typeof createCanvas === "function") {
      canvas = createCanvas(doc);
    } else {
      if (!doc || typeof doc.createElement !== "function") {
        return { ok: false, contextType: null, reason: "document unavailable" };
      }
      canvas = doc.createElement("canvas");
    }
    if (!canvas || typeof canvas.getContext !== "function") {
      return { ok: false, contextType: null, reason: "canvas unavailable" };
    }

    let lastError = "";
    for (const contextType of ["webgl2", "webgl"]) {
      try {
        const candidate = canvas.getContext(contextType);
        if (candidate) {
          context = candidate;
          return { ok: true, contextType, reason: null };
        }
      } catch (error) {
        lastError = describeReason(error) || lastError;
      }
    }
    return {
      ok: false,
      contextType: null,
      reason: lastError || "WebGL is not available in this browser",
    };
  } catch (error) {
    return {
      ok: false,
      contextType: null,
      reason: describeReason(error) || "WebGL probe failed",
    };
  } finally {
    releaseContext(context);
  }
}

/** Plain-language explanation shown in the static fallback panel. */
export function webglUnavailableMessage(reason = "") {
  const base =
    "WebGL could not start in this browser. Hardware acceleration may be turned off or the graphics driver may be unavailable.";
  const detail = describeReason(reason).trim();
  return detail ? `${base} (${detail})` : base;
}

/**
 * Wire a reload button once: repeated clicks or repeated calls never stack
 * duplicate listeners, and the latest reload callback wins. Returns true when
 * a button was wired.
 */
export function wireReloadButton(button, reload) {
  if (
    !button ||
    (typeof button !== "object" && typeof button !== "function")
  ) {
    return false;
  }
  let entry = reloadRegistry.get(button);
  if (!entry) {
    entry = { reload: null, fired: false };
    reloadRegistry.set(button, entry);
    const onClick = () => {
      if (entry.fired) return;
      entry.fired = true;
      const target = entry.reload;
      if (typeof target === "function") {
        try {
          target();
        } catch {
          /* reload can be blocked by the embedding context */
        }
      }
    };
    if (typeof button.addEventListener === "function") {
      button.addEventListener("click", onClick);
    } else {
      button.onclick = onClick;
    }
  }
  entry.reload = typeof reload === "function" ? reload : null;
  return true;
}

function defaultReload(windowObject) {
  return () => {
    try {
      const win =
        windowObject !== undefined
          ? windowObject
          : typeof window !== "undefined"
            ? window
            : null;
      win?.location?.reload?.();
    } catch {
      /* reload is best-effort */
    }
  };
}

function revealElement(element) {
  if (!element) return false;
  element.hidden = false;
  try {
    if (typeof element.removeAttribute === "function") element.removeAttribute("hidden");
  } catch {
    /* ignore */
  }
  return true;
}

function concealElement(element) {
  if (!element) return false;
  element.hidden = true;
  try {
    if (typeof element.setAttribute === "function") element.setAttribute("hidden", "");
  } catch {
    /* ignore */
  }
  return true;
}

/**
 * Reveal the static #webgl-fallback panel (without touching Three.js or game
 * CSS), keep #webgl-recovery hidden, fill the optional detail line with safe
 * textContent, and wire the reload button. Returns a status summary.
 */
export function showFallback({ document: docOption, error, reload, windowObject } = {}) {
  const reason = describeReason(error);
  const message = webglUnavailableMessage(reason);
  let shown = false;
  let reloadWired = false;
  try {
    const doc = resolveDocument(docOption, windowObject);
    if (!doc || typeof doc.getElementById !== "function") {
      return { shown, reloadWired, message };
    }
    const fallback = doc.getElementById("webgl-fallback");
    const recovery = doc.getElementById("webgl-recovery");
    const detail = doc.getElementById("webgl-fallback-detail");
    const reloadButton = doc.getElementById("webgl-fallback-reload");
    if (fallback) shown = revealElement(fallback);
    if (recovery) concealElement(recovery);
    if (detail) detail.textContent = message;
    if (reloadButton) {
      const reloadFn = typeof reload === "function" ? reload : defaultReload(windowObject);
      reloadWired = wireReloadButton(reloadButton, reloadFn);
    }
  } catch {
    /* the fallback panel is best-effort; never throw from the failure path */
  }
  return { shown, reloadWired, message };
}

// --------------------------------------------------------- recovery state

export function createRecoveryState() {
  return { lost: false, awaitingRender: false, overlayVisible: false };
}

export function markContextLost(state) {
  state.lost = true;
  state.awaitingRender = false;
  state.overlayVisible = true;
  return state;
}

export function markContextRestored(state) {
  state.lost = false;
  state.awaitingRender = true;
  state.overlayVisible = true;
  return state;
}

export function markRenderedOk(state) {
  state.awaitingRender = false;
  if (!state.lost) state.overlayVisible = false;
  return state;
}

export function markRenderFailed(state) {
  state.awaitingRender = true;
  state.overlayVisible = true;
  return state;
}

/** Simulation may only advance when the context is live and not recovering. */
export function shouldAdvanceSimulation(state) {
  return !state.lost && !state.awaitingRender;
}
