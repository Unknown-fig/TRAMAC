---
last_mapped_commit: 460fd6d87cb1ff493d4cf5daa77509eb95224017
last_mapped_at: 2026-12-24
---
# Technology Stack

**Analysis Date:** 2026-12-24

## Languages

**Primary:**
- JavaScript (ES modules, no TypeScript) - All browser application code in `src/*.js` (vanilla JS, no UI framework)
- HTML5 - `index.html` (garage studio, HUD, overlays, modals), `public/controller.html` (self-contained phone controller page)
- CSS - `src/style.css` (single stylesheet; bundled Chakra Petch `@font-face` from `src/fonts/*.woff2`)

**Secondary:**
- Node.js JavaScript (ESM `.mjs`) - `vite.config.js`, `scripts/controller-server.mjs`, and verification scripts in `scripts/*.mjs`
- GLSL - Inline sky-dome `ShaderMaterial` shader in `src/main.js`
- JSON - `package.json`, `package-lock.json`, generated `.tarmac-cache/controller-tls.json`

## Runtime

**Environment:**
- Browser (desktop-first) with WebGL2, Web Audio API, Canvas 2D, Gamepad API, Web Share/Clipboard; no server runtime required for the game itself (static build)
- Node.js 22 pinned in CI (`.github/workflows/ci.yml`, `.github/workflows/deploy.yml`); no `engines` field in `package.json`, no `.nvmrc`
- Local environment observed: Node v26.14.0, npm 11.21.3

**Package Manager:**
- npm
- Lockfile: `package-lock.json` present (lockfileVersion 3)

## Frameworks

**Core:**
- Three.js 0.187.0 (r187) - WebGL renderer, scene graph, lighting/shadows, instanced scenery; addons in use: `GLTFLoader`, `KTX2Loader`, `MeshoptDecoder` (`three/addons/`), `RoundedBoxGeometry`
- No UI framework - vanilla DOM plus Canvas 2D for HUD/minimap/share card
- Vite 8.4.2 - dev server (`5173`), preview server (`4173`), production bundler (Rolldown 1.4.0, Lightning CSS 1.33.0)

**Testing:**
- No test framework / assertion library (no Vitest, Jest, or Playwright Test)
- Custom `check()` assertion helpers inside plain Node scripts: `scripts/smoke.mjs` (pure physics), `scripts/features-check.mjs` (pure modules + headless browser)
- playwright-core 1.66.0 - drives a locally installed Edge/Chromium headlessly (`scripts/capture.mjs`, `scripts/controls-check.mjs`, `scripts/features-check.mjs`, `scripts/prod-check.mjs`, `scripts/diag.mjs`); no bundled browser download

**Build/Dev:**
- Vite 8.4.2 (`vite.config.js`) with custom `phoneControllerPlugin` that starts `createControllerServer()` on dev/preview servers (port `4174` HTTP, `4175` HTTPS)
- `npm run build` emits `dist/`; GitHub Pages build passes `--base=/TRAMAC/`

## Key Dependencies

**Critical:**
- `three` 0.187.0 - 3D engine, GLB car body loading (`public/models/`), KTX2/Basis texture transcoding (`public/basis/basis_transcoder.js` + `.wasm`), Meshopt decompression; dominates the browser bundle
- `ws` 8.23.2 - WebSocket server for the phone-controller relay rooms in `scripts/controller-server.mjs`
- `selfsigned` 5.5.0 - generates the cached self-signed HTTPS certificate (port 4175) required for `DeviceOrientationEvent` gyro steering on LAN phones
- `qrcode-generator` 2.0.4 - lazily imported (`import("qrcode-generator")` in `src/main.js`) to render the phone pairing QR code
- `playwright-core` 1.66.0 (dev) - headless browser verification against system Edge/Chromium

**Infrastructure:**
- Node.js built-ins (`node:http`, `node:https`, `node:os`, `node:fs`, `node:path`, `node:url`, `node:child_process`) - controller server and test harnesses
- Browser platform APIs only on the client: WebGL2/Three.js, Web Audio API (`src/audio.js`, all audio synthesized, no audio files), Canvas 2D (`src/track.js`, `src/car-mesh.js`, `src/share-card.js`, minimap in `src/main.js`), Gamepad API (`src/input.js`), WebSocket + fetch (`src/remote.js`), Web Share + Clipboard API (`src/share-card.js`, `src/main.js`), `localStorage` persistence, `crypto.getRandomValues` (`src/remote.js`)
- Transitive notable: `rolldown` 1.4.0, `lightningcss` 1.33.0, `postcss` 8.5.35; `selfsigned` pulls `pkijs` 3.4.3, `@peculiar/x509` 1.14.3, `tsyringe` 4.10.0

## Configuration

**Environment:**
- No `.env` files present; no required runtime environment variables for the app
- Optional env vars: `CONTROLLER_PORT` (standalone controller server port, default `4174`), test-browser overrides `EDGE_PATH`, `CHROME_PATH`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, `CHROME_BIN`
- Vite env via `import.meta.env.BASE_URL` for asset URLs (`src/car-model.js`, including `basis/` transcoder path) and `import.meta.env.DEV` to gate the `window.__tarmac` dev test hook (`src/main.js`)
- Runtime URL query parameters: `?daily[=YYYY-MM-DD]` / `?weekly[=YYYY-Www]` open seeded challenges (`src/challenge.js`, `src/main.js`); `?room=CODE` on controller page/server

**Build:**
- `vite.config.js` - ports (dev `5173`, preview `4173`), `chunkSizeWarningLimit: 900`, controller plugin
- `.github/workflows/ci.yml` - Node 22, `npm ci`, `npm run smoke`, `npm run build`
- `.github/workflows/deploy.yml` - Node 22, `npm ci`, `npm run build -- --base=/TRAMAC/`, `npm run check:prod -- --dist dist`, GitHub Pages artifact/deploy
- `.gitattributes` - `* text=auto eol=lf`; binary markers for `*.glb`, `*.wasm`, `*.woff2`, `*.png`, `*.jpg`
- `.gitignore` - ignores `node_modules/`, `dist/`, `.tarmac-cache/`, `*.local`, `.tmp-pages-dist/`

## Platform Requirements

**Development:**
- Node.js 22 (CI baseline) with npm; any OS for code/build
- Headless browser checks require a WebGL2-capable Chromium-based browser: Windows Edge paths are probed first, with Chrome/Chromium fallbacks (including Linux paths in `scripts/prod-check.mjs`)
- Phone controller requires PC and phone on the same Wi-Fi/LAN; optional local TCP ports `4174` (HTTP) and `4175` (HTTPS); self-signed TLS cert cached at `.tarmac-cache/controller-tls.json` and regenerated when LAN IPs change

**Production:**
- Static hosting on GitHub Pages at `https://unknown-fig.github.io/TRAMAC/` (project base `/TRAMAC/`); no backend, no runtime asset fetches
- `dist/` contains `index.html`, `controller.html`, `assets/` (main JS bundle ~954 KB, CSS ~67 KB, fonts, Basis transcoder, lazy `qrcode` chunk), and `models/` with twelve GLB car bodies
- Optional local phone-controller companion (`scripts/controller-server.mjs`) runs only on a user machine, never in production hosting

---

*Stack analysis: 2026-12-24*
*Update after major dependency changes*
