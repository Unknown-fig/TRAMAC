import { defineConfig } from "vite";
import { createControllerServer } from "./scripts/controller-server.mjs";

// The phone controller is a local-network companion server. It starts with the
// dev and preview servers so pairing works without a second terminal, and it
// stays optional for the static production build.
function phoneControllerPlugin() {
  let instance = null;
  let starting = null;

  function start() {
    if (starting) return starting;
    starting = (async () => {
      instance = createControllerServer({ root: process.cwd(), logger: console });
      try {
        await instance.listen();
      } catch (error) {
        if (error?.code === "EADDRINUSE") {
          console.warn(
            "[controller] port 4174 is already in use; using the existing controller server."
          );
        } else {
          console.warn("[controller] could not start:", error?.message ?? error);
        }
        instance = null;
      }
    })();
    return starting;
  }

  return {
    name: "tarmac-phone-controller",
    configureServer() {
      start();
    },
    configurePreviewServer() {
      start();
    },
  };
}

export default defineConfig({
  plugins: [phoneControllerPlugin()],
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
  build: {
    // Three.js alone is most of the bundle; one chunk is fine for a single-page game.
    chunkSizeWarningLimit: 900,
  },
});
