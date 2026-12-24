import { probeWebGL2, showFallback, wireReloadButton } from "./boot-guard.js";

function reloadPage() {
  try {
    window.location.reload();
  } catch {
    /* reload can be blocked by the embedding context */
  }
}

// The recovery overlay is static markup shown by main.js when the GPU context
// drops; its reload button must work even if main.js never loads.
wireReloadButton(document.getElementById("webgl-recovery-reload"), reloadPage);

async function start() {
  try {
    const probe = probeWebGL2();
    if (!probe.ok) {
      showFallback({ document, error: probe.reason, reload: reloadPage, windowObject: window });
      return;
    }
    // Keep the existing game module as the single game entry; loading it
    // dynamically lets startup failures route to the readable fallback.
    await import("./main.js");
  } catch (error) {
    try {
      console.warn("[tarmac] startup failed:", error);
    } catch {
      /* ignore */
    }
    try {
      showFallback({ document, error, reload: reloadPage, windowObject: window });
    } catch {
      /* ignore */
    }
  }
}

void start();
