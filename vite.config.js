import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
  build: {
    // Three.js alone is most of the bundle; one chunk is fine for a single-page game.
    chunkSizeWarningLimit: 700,
  },
});
