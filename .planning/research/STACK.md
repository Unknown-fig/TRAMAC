# Stack Research

**Domain:** Browser racing game — closing TARMAC's LibreCorsa feature gap (static GitHub Pages, no required backend)
**Project:** TARMAC — `C:/Users/utsab/tarmac` (Vite 8.4.2, Three.js 0.187.0, vanilla JS ES modules, Node 22 CI)
**Researched:** 2026-12-24
**Confidence:** MEDIUM-HIGH overall (all npm versions and platform limits below were checked against the npm registry or vendor docs on 2026-12-24; hardware/VR and experimental paths are MEDIUM/LOW as marked)

## Verdict by Gap Area

| Area | Verdict | Use | Confidence |
|------|---------|-----|------------|
| PHYS-01..09 | **Stay custom** | Extend pure-JS `src/car-physics.js` into a new `src/vehicle-dynamics.js` (fixed-step, Pacejka-style tyres, thermal 3-strip, suspension, aero). No physics engine, no WASM initially. | HIGH (fit) / MEDIUM (perf budget needs profiling) |
| WX-01..04 | **Stay custom + Three.js built-ins** | Dynamic state machine, track rubber line, time-of-day; `three/addons/objects/Sky.js`, fog, lights, PMREM env maps. No new dependency. | HIGH |
| CAR-01..04 | **Stay custom** | Existing GLB pipeline (GLTFLoader + Meshopt + KTX2) for bodies/cockpits; Web Audio synthesis, optional `AudioWorklet`. No new dependency. | HIGH |
| TRK-01..04 | **Stay custom** | Split `src/track.js` into layouts + builder; per-class racing lines and hill climbs as pure JS data + Node tests. No new dependency. | HIGH |
| RACE-01..05 | **Stay custom** | Race-control state machine (flags/VSC/pit), AI skill tiers, split gaps in pure JS; optional `speechSynthesis` for spotter (built in, zero dep). | HIGH / MEDIUM (TTS voice quality varies) |
| PRACT-01..05 | **Adopt tiny storage/zip only** | Typed-array ring buffers, native `CompressionStream("gzip")`, IndexedDB adapter (`idb-keyval@6.3.0` optional), custom Canvas 2D traces (`uplot@1.6.32` only if interactive charts are required), `fflate@0.8.4` for zip. | HIGH |
| MP-01..03 | **Adopt `trystero@0.27.0` + raw WebRTC DataChannels** | Lazy-loaded P2P chunk; zero-backend signaling; later Cloudflare Durable Object WebSocket relay for scheduled races/leagues and NAT fallback. Avoid PeerJS. | MEDIUM |
| ONLINE-01..04 | **Adopt Cloudflare Workers + D1 + Durable Objects (SQLite) + KV**, separate optional deploy | Free tier covers hobby scale; `@simplewebauthn/server@14.2.1` + native OAuth2 (Discord/Google) + custom Steam OpenID 2.0. Avoid Supabase/Firebase/better-auth. | HIGH (free limits) / MEDIUM (abuse controls) |
| HUD-01..04 | **Stay custom vanilla DOM/CSS + Canvas 2D** | HUD layout JSON + CSS custom properties + Pointer Events editor; custom `src/i18n.js` + JSON + `Intl`; CSS palettes. No UI framework, no i18next. | HIGH |
| CTRL-01..04 | **Stay custom input layer** | Keyboard remap, `gamepad.vibrationActuator.playEffect("dual-rumble")`, WebHID DualSense reports, on-device touch/tilt using existing pointer/touch code. | HIGH (remap/touch) / MEDIUM (hardware) |
| HW-01..04 | **Custom over WebHID + existing `ws`** | WebHID HID-PID for FFB, local WebSocket telemetry bridge (`ws@8.23.2` already present) + optional WebSerial; triple screens via Three.js `setViewOffset`; VR via built-in `renderer.xr` (WebXR). | MEDIUM (hardware dependent) / LOW (FFB per-wheelbase coverage) |
| PLAT-01..05 | **Adopt `vite-plugin-pwa@2.0.0`**; keep rest custom; defer wrappers | Workbox 7.4.1 SW via VitePWA; custom presets; `fflate@0.8.4` + custom validator for mods; defer `@tauri-apps/cli@2.13.1` and `@bubblewrap/cli@1.28.1`. | HIGH (PWA) / MEDIUM (wrappers) |
| QUAL-01..06 | **`node --test` + existing `playwright-core@1.66.0`** | Built-in Node 22 runner and existing `check()` harness; no Vitest; add trimmed Playwright CI job. | HIGH |

## Recommended Stack

### Core (keep — do not replace)

| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Vite | 8.4.2 (existing) | Build/dev, Rolldown bundler | Already proven; `vite-plugin-pwa@2.0.0` explicitly supports Vite `^8.0.0`. |
| Three.js | 0.187.0 (existing; 0.188.0 is latest) | Rendering, WebXR, cameras, audio-free | No gap feature requires 0.188; stay on r187 to avoid risk, bump only for a concrete fix. |
| playwright-core | 1.66.0 (existing) | Headless browser suites | Already drives local Edge/Chromium; `@playwright/test` is 1.66.1 but not needed. |
| ws | 8.23.2 (existing) | Local telemetry bridge / FFB bridge / relay | Reuse for the optional loopback-only telemetry bridge rather than adding a server dep. |

### New dependencies (adopt, lazily loaded where browser-side)

| Library | Version | Area | Why |
|---------|---------|------|-----|
| `trystero` | 0.27.0 (MIT, Node >=22) | MP-01 | Zero-backend WebRTC room discovery (default Nostr relays, swappable MQTT/BitTorrent/Supabase/Firebase/self-hosted `ws-relay`); ESM, includes signed state/actions/roles; only loaded when opening multiplayer. Keeps the static site server-free. |
| `fflate` | 0.8.4 (MIT, ~8 kB) | PLAT-04, PRACT-02, PRACT-05 | Sync browser+Node zip/unzip for mod packages and bundled ghost/setup exports; export files stay one archive, not loose files. |
| `vite-plugin-pwa` | 2.0.0 (MIT; pulls `workbox-build`/`workbox-window` 7.4.1) | PLAT-01 | Generates manifest + Workbox service worker into the existing Vite 8 build with `/TRAMAC/` base; supports `injectManifest` for custom runtime caching rules. |
| `@simplewebauthn/server` | 14.2.1 (MIT, Node >=22) | ONLINE-02 | Only inside the optional Workers backend for passkey registration/assertion verification; avoids hand-rolling CBOR/COSE parsing. |
| `@simplewebauthn/browser` | 14.2.0 (MIT) | ONLINE-02 | Thin browser helper for WebAuthn ceremonies; loaded only on the sign-in screen. |

### Supporting / optional (only when the phase actually needs them)

| Library | Version | When to Use |
|---------|---------|-------------|
| `idb-keyval` | 6.3.0 (Apache-2.0, ~1 kB) | Only if a hand-rolled IndexedDB adapter (`src/persistence-idb.js`) grows past ~50 lines. Native IndexedDB + Promises is enough for ghosts/replays; localStorage stays for small settings for backwards compatibility. |
| `uplot` | 1.6.32 (MIT) | Only if telemetry traces need interactive zoom/cursor beyond a custom Canvas 2D chart; small and fast, but it is extra API surface. |
| `hono` | 5.0.5 (MIT) | Optional router for the Workers backend if route count exceeds ~10; a plain `fetch` switch matches the project's zero-framework style. |
| `@tauri-apps/cli` | 2.13.1 (Apache-2.0 OR MIT) | PLAT-02 only, and only after PWA/offline is solid; see wrappers below. |
| `@bubblewrap/cli` | 1.28.1 (Apache-2.0) | PLAT-02 Android TWA, deferred; requires Digital Asset Links at the `unknown-fig.github.io` origin root. |

## Area Decisions

### PHYS — vehicle dynamics (custom pure JS, no engine)
- Write `src/vehicle-dynamics.js` as pure functions over struct-of-arrays state so `node --test` runs the same code as the browser. Step the player at 240–480 Hz (substeps of the existing loop); keep rivals on the cheaper 120 Hz model. Arcade pace at 60 fps is the hard budget: profile per-step cost in `smoke` before raising rates.
- Model components: slip ratio/angle → simplified Pacejka ("magic formula") or brush curve with load sensitivity, friction ellipse, relaxation length; 4-corner spring/damper + load transfer (raycast wheels onto existing ground/kerb heights) instead of full double-wishbone kinematics first; aero drag/downforce/DRS; surface table extended from `SURFACES` (gravel, run-off, pit, sausage kerb, bumps); TC/ABS/steering assist as input-layer pure functions with Casual/Standard/Full presets.
- Tyres 2.0: 3-strip contact patch × surface/bulk/carcass temperature, pressure from ideal gas law, wear per metre; aquaplaning from water depth vs speed. All custom; no JS library implements this.
- **Do not adopt** `cannon-es@0.20.0` (stale since 2022, no tyre model), `@dimforge/rapier3d-compat@0.21.0` (Apache-2.0, 15 MB unpacked WASM, rigid-body/collision only — wrong abstraction and bundle cost), `ammo.js` (large Emscripten WASM, maintenance risk), `planck.js` (2D). Only revisit WASM (hand-written or Rust) if the pure-JS 480 Hz player step exceeds ~1.5 ms on the mid-range target.
- Validation: determinism fixtures + golden telemetry JSON traces with numeric tolerances in `tests/`.

### WX — weather, track evolution, time of day (custom)
- No new library. Reuse the inline sky-dome shader plus Three.js `Sky`, `FogExp2`, hemisphere/directional lights, and a small PMREM env map for wet reflections. Weather transitions, drying racing line, rubbering and time acceleration are pure state machines in `src/weather.js` / `src/track-state.js`.

### PRACT — telemetry, replay, ghosts (typed arrays + native compression)
- Recording: preallocated `Float32Array` ring buffers (fixed capacity, no GC in the loop); pose replay 10–20 Hz, trace samples at 20–60 Hz. Extend existing `src/lap-data.js` encoders; never put long replays in localStorage.
- Compression: native `CompressionStream("gzip")` / `DecompressionStream` (available in all modern browsers and Node 22) for ghost/replay files — zero bytes of dependency. Use `fflate@0.8.4` only for multi-file zip (mods, bundle of ghost + setup + thumbnail).
- Format: versioned JSON envelope (`"format": "tarmac.ghost/1"`, `carId`, `layoutId`, `samples` as base64 typed arrays, optional CRC) — human-inspectable, re-validated on import; same envelope pattern for setups and mods.
- Charts: Canvas 2D traces (speed/throttle/brake/gear/steer) matching the existing HUD/minimap code; `uplot` only if interactive zoom/brush is requested.
- Storage: IndexedDB (database `tarmac-blobs`) for ghosts, replays, exported traces; localStorage keeps existing `tarmac.*` keys unchanged.

### MP — P2P multiplayer (WebRTC + Trystero)
- Data plane: raw `RTCPeerConnection` + `RTCDataChannel` wrapped in `src/mp-session.js` (binary `ArrayBuffer` payloads). Unreliable/unordered channel (`maxRetransmits: 0`) for 20–30 Hz car state; reliable ordered channel for lobby/chat/livery/results.
- Signaling: `trystero@0.27.0` `joinRoom({appId, password})` for zero-backend rooms (Nostr default, `ws-relay` or MQTT strategy if public relays are flaky); keep manual copy/paste offer/answer as a no-dependency fallback for offline/sandboxed networks. `qrcode-generator@2.0.4` (already a dep) renders room links/QR.
- Topology and feel: host-authoritative race state (grid, lap validation, contacts); each client simulates its own car locally and broadcasts state; remote cars interpolate with a 100–150 ms buffer plus short extrapolation; no lockstep (cross-engine float determinism is not reliable). Cap rooms at 8 cars.
- No free TURN: symmetric-NAT peers will fail direct connection. For MP-02/03 deploy a Cloudflare Durable Object WebSocket relay (free tier: 100k req/day, 13k GB-s/day) as both signaling and fallback relay, rather than paying for TURN or running a VPS.
- **Do not adopt** `peerjs@1.5.5`: needs a PeerServer (public cloud is not an SLA), 2.1 MB package, and duplicates what raw WebRTC + Trystero already give.

### ONLINE — optional backend (Cloudflare Workers first)
- Recommended: a separate `online/` Worker project (never bundled into the game build) with **D1** for accounts/leaderboards/results/leagues, **Durable Objects (SQLite backend)** for live rooms/scheduled race coordination, and KV only for cached public stats/JSON. Free-tier limits verified 2026-12-24: Workers 100k req/day and 10 ms CPU/invocation; D1 5M rows read/day, 100k rows written/day, 5 GB total, 500 MB/database, 10 databases (limits enforced since 2026-09-01); DO SQLite 100k req/day, 13k GB-s/day, 5 GB storage, 5M reads/day, 100k writes/day.
- Client contract: `public/online-config.json` (or `?online=off`) sets the API base URL; if absent/unreachable every online UI hides or shows local-only data. Core play never fetches it. Leaderboard submissions carry the full replay/ghost for server-side plausibility checks (bounds on lap time, sector times, sample deltas) plus per-account rate limits; a static client cannot be trusted for anti-cheat.
- Auth: passkeys via WebAuthn + `@simplewebauthn/server@14.2.1` / `@simplewebauthn/browser@14.2.0`; Discord and Google via plain OAuth 2.0 authorization-code + PKCE written in the Worker (no SDK); Steam via **OpenID 2.0** (`steamcommunity.com/openid/login`, server-side `check_authentication`, SteamID64 only, Steam Web API key for persona/avatar; not OAuth). Sessions: random 256-bit token or HMAC-signed `HttpOnly; Secure; SameSite=Lax` cookie stored in D1. Keep Worker handlers small to fit the 10 ms free CPU budget.
- **Do not adopt**: Supabase (free projects pause after 7 days of low activity; 500 MB DB; 50k MAU), Firebase (Spark has no Cloud Functions so server-side validation is impossible; 50k reads / 20k writes per day; vendor lock-in), `better-auth@1.7.32` (TS-heavy framework, Node-oriented), PocketBase (needs a VPS; not static-host compatible).

### HW — hardware (WebHID, WebSerial, WebXR)
- WebHID support: desktop Chromium (Chrome/Edge 89+, Opera) only; no Firefox, no Safari, unreliable/absent on Android. Always gate behind `navigator.hid` + explicit "Connect" button in a secure context, with graceful fallback to the Gamepad API.
- FFB (HW-01): custom `src/ffb-webhid.js` speaking HID-PID (usage page `0x0F`: Set Effect / Effect Operation / Block Load) plus vendor quirks where needed; enforce effect rate limits and safety stop on disconnect/blur. Per-base support is uneven (LibreCorsa docs list MOZA R9 and PXN V99 tested; Fanatec/Thrustmaster/SIMAGIC often fall back to a bridge). Local Windows bridge needs native DirectInput/HID access — defer; a Node WebSocket bridge can only forward to a native helper, not drive FFB by itself.
- DualSense (CTRL-02): custom WebHID output reports (USB `0x02` / Bluetooth `0x31` with CRC32) for adaptive triggers, lightbar, player LEDs, rumble; `ps5-controller-webhid@0.1.1` (MIT) exists but is young (LOW confidence) — take report semantics from public protocol docs, not code. Standard gamepads: `gamepad.vibrationActuator.playEffect("dual-rumble", {duration, strongMagnitude, weakMagnitude})` where present (Chromium reliable, Safari no, Firefox partial — MEDIUM).
- Telemetry out (HW-02): browsers cannot send UDP. Ship `scripts/telemetry-bridge.mjs` (uses existing `ws` + `node:dgram`) bound to `127.0.0.1`, origin-checked, which accepts 60 Hz JSON over WebSocket and forwards UDP JSON to dashboards/motion rigs; optional WebSerial (Chromium desktop only) for direct USB/serial dashboards. Clearly label as local companion, never required.
- Triple screens (HW-03): single Three.js renderer with three viewports using `camera.setViewOffset`/off-axis projection and user-entered bezel/angle measurements; multi-window via `window.open` + `BroadcastChannel` is a fallback, not the default.
- VR (HW-04): Three.js built-in `renderer.xr` + `WebXRManager` + `VRButton` addon (r187), `immersive-vr` cockpit view, gamepad/keyboard input. Support today: Meta Quest Browser, Chrome on Android XR, Safari on visionOS, Chrome/Edge on Windows via OpenXR; not Firefox, not iOS Safari, not macOS Chrome. Treat as progressive enhancement; stay on WebGL2 (not WebGPU) for XR.

### PLAT — PWA, presets, wrappers, i18n, mods
- PWA (PLAT-01): `vite-plugin-pwa@2.0.0` + Workbox 7.4.1, `registerType: "prompt"` for update UX, `/TRAMAC/` scope. Precache only the shell (HTML/JS/CSS/fonts, ~1 MB); runtime-cache GLBs and models cache-on-demand because `public/models` is ~40 MB and precaching it will blow mobile storage quotas. Keep a hand-rolled cache version constant for model eviction.
- Graphics presets (PLAT-03): custom JS tiers toggling pixel ratio caps, shadow map size, scenery density, reflections, particle counts; URL params (`?quality=low`) and existing adaptive scale as the automatic fallback.
- Desktop/Android wrappers (PLAT-02): defer. If a desktop shell is later justified, `@tauri-apps/cli@2.13.1` (Rust toolchain, small binary using system WebView2/WebKitGTK) is preferred over `electron@45.8.2` (~100 MB Chromium); but WebHID/WebSerial inside Tauri's WebView2 is unverified (LOW confidence) — Electron 45 is the safe path only if WebHID parity is mandatory. Android TWA via `@bubblewrap/cli@1.28.1` requires `/.well-known/assetlinks.json` at the `unknown-fig.github.io` origin root (needs a user-site repo) and cannot use WebHID; defer.
- i18n (HUD-03): custom `src/i18n.js` — JSON locale files in `public/locales/*.json`, `data-i18n` attributes, `Intl.PluralRules`/`NumberFormat`, `dir="rtl"` + CSS logical properties for Arabic. Skip `i18next@27.2.16` (≈45 kB, Node >=22, plural/namespace machinery unused here); revisit only if translation tooling demands it.
- Modding (PLAT-04): `fflate@0.8.4` unzip with strict size caps and path sanitization; custom `src/mod-validate.js` validators for a versioned JSON schema plus allowlisted asset types (JSON data, PNG/WebP liveries, GLB bodies, audio). Skip `ajv@8.20.0`: its default codegen uses `new Function`, which conflicts with a strict CSP (`script-src 'self'`); Ajv standalone precompile is extra build machinery for a schema this small. Mods are data-only, never executable code, and are capped per package (e.g. 25 MB).
- Docs/catalogues (ONLINE-04, PLAT-05): build extra static pages (`/cars/`, `/circuits/`, `/stats/`) as Vite multi-page entries or generate HTML in `scripts/` from the same JSON data used by the game; no docs framework needed. Ideally keep the single Vite entry constraint by generating static HTML in `scripts/`.

### UI (HUD, CTRL, settings)
- Stay vanilla DOM + CSS custom properties + Canvas 2D; no Preact/Lit/nothing. `src/main.js` should be split by seam (`game-loop.js`, `garage-ui.js`, `persistence.js`, `replay.js`, `photo.js`) rather than migrated to a framework. HUD layouts are JSON (x/y/scale/visible per widget) applied via CSS variables; dragging/resizing with Pointer Events; color-blind palettes are CSS variable themes.

### QUAL — testing and CI
- Unit tests: Node 22 built-in `node --test` + `node:assert` for pure modules (`lap-data`, `characters`, `career`, `customization`, `remote`, new `vehicle-dynamics`, `mod-validate`, `i18n`). Add a `"test"` script; no Vitest (5.1.2 is good but earns nothing over `node:test` for plain ESM with no transform).
- Browser: keep `playwright-core@1.66.0` suites; on CI install Chromium via `npx playwright@1.66.0 install --with-deps chromium` (separate one-off install, no new dep) and add a trimmed PR job (`smoke`, `test:controls`, a small headless smoke) with full `test:features` on a schedule/merge queue. Headless WebGL works with Chromium/SwiftShader flags; WebXR and WebHID cannot be exercised headlessly — mock `navigator.xr`/`navigator.hid`/`getGamepads()` in page for logic, keep pure logic in modules for Node tests, and verify real hardware manually. GitHub Actions minutes are free for public repos; total added CI cost is browser download time (~1–2 min), no paid services.

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| Custom pure-JS physics (`src/vehicle-dynamics.js`) | Rapier 0.21.0 / cannon-es 0.20.0 | Only if full multi-body collisions become a requirement; even then, keep tyre/suspension custom. |
| `trystero@0.27.0` + raw DataChannels | PeerJS 1.5.5 | Only if you accept running and hosting a PeerServer; not needed for static Pages. |
| Cloudflare Workers + D1 + DO | Supabase / Firebase / PocketBase | Supabase/Firebase if you want managed Postgres/Auth and accept pausing (Supabase) or no server functions on Spark (Firebase); PocketBase only with a VPS. |
| Native `CompressionStream` + `fflate` | pako / jszip | Only if you need streaming non-gzip algorithms or older-browser support. |
| `node --test` + `playwright-core` | Vitest 5.1.2 + `@playwright/test` 1.66.1 | Vitest if you later add TS/JSX transforms; `@playwright/test` if you outgrow the custom harness. |
| Tauri 2.13.1 (deferred) | Electron 45.8.2 | Electron if guaranteed WebHID/WebSerial parity matters more than binary size. |
| Custom i18n | i18next 27.2.16 | When translation management (namespaces, plurals, lazy backends) outgrows ~150 keys × 12 locales. |
| Custom Canvas 2D charts | uPlot 1.6.32 / Chart.js 4.6.3 | uPlot for large interactive time series; Chart.js only for quick polished charts and you accept the bundle size. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| `@dimforge/rapier3d-compat`, `cannon-es`, `ammo.js`, `planck.js` | General rigid-body engines with no tyre/thermal/suspension model; WASM payload (15 MB unpacked for Rapier) and bundle/CPU cost against a 60 fps budget | Custom pure-JS `vehicle-dynamics.js` |
| `peerjs` | Needs a signaling server and 2.1 MB package; public cloud unreliable | Raw WebRTC + `trystero@0.27.0` |
| `better-auth`, Supabase JS, Firebase SDK in the game bundle | Pulls auth/DB concerns into a static client, conflicts with optional-backend rule, lock-in, free-tier pausing/quotas | Small Worker endpoints, fetch only when online enabled |
| `ajv` default codegen | `new Function` violates a strict `script-src 'self'` CSP | Custom validators in `src/mod-validate.js` (or Ajv standalone precompiled) |
| `i18next` for now | Framework-size dependency for simple key strings | Custom `src/i18n.js` + JSON |
| Preact/Lit/React/nothing | Existing vanilla DOM is fast and tested; framework rewrite risks every browser suite | Split `main.js` modules, keep DOM + CSS variables |
| `vitest` | Extra toolchain with no transform/TS need | `node --test` + `node:assert` |
| Precaching all GLBs in the service worker | ~40 MB exceeds mobile caches and stalls install | Runtime cache-on-demand + versioned eviction |
| Lockstep / rollback netcode for MP v1 | Cross-engine float divergence; complexity beyond arcade scope | Host-authoritative state + local own-car sim + interpolation |

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `vite-plugin-pwa@2.0.0` | `vite@^8.0.0` (peer), Node `>=20.19.0` | Bundles `workbox-build`/`workbox-window` `^7.4.1`; no separate Workbox install needed. |
| `trystero@0.27.0` | Node `>=22`, modern browsers | ESM-only; import dynamically from the game so it lands in a lazy chunk. |
| `@simplewebauthn/server@14.2.1` | Node `>=22` / Workers (Web Crypto) | `@simplewebauthn/browser@14.2.0` pairs with it; backend only. |
| `three@0.187.0` | `vite@8`, existing addons | Latest is `0.188.0`; no requirement to upgrade. `renderer.xr`, `setViewOffset`, `Sky` exist in r187. |
| `node --test` / `CompressionStream` | Node 22 (CI baseline) | Both stable in Node 22 and current browsers. |
| `playwright-core@1.66.0` | Local Edge/Chromium; `playwright@1.66.0` CLI for CI install | CI install command pins the same version. |

## Installation

```bash
# Browser-side (lazy-loaded chunks where noted)
npm install trystero@0.27.0 fflate@0.8.4
npm install -D vite-plugin-pwa@2.0.0

# Optional, only when the phase needs them
npm install idb-keyval@6.3.0 uplot@1.6.32

# Optional online backend (separate online/ workspace, never bundled into the game)
npm install @simplewebauthn/server@14.2.1 @simplewebauthn/browser@14.2.0

# Deferred platform wrappers (do not install during core phases)
# npm install -D @tauri-apps/cli@2.13.1
# npm install -D @bubblewrap/cli@1.28.1
```

## Sources

- npm registry `/<pkg>/latest` metadata — versions, licences, engines, peer deps checked 2026-12-24: `trystero` 0.27.0, `fflate` 0.8.4, `vite-plugin-pwa` 2.0.0, `workbox-build` 7.4.1, `uplot` 1.6.32, `chart.js` 4.6.3, `i18next` 27.2.16, `ajv` 8.20.0, `idb-keyval` 6.3.0, `peerjs` 1.5.5, `cannon-es` 0.20.0, `@dimforge/rapier3d-compat` 0.21.0, `vitest` 5.1.2, `@tauri-apps/cli` 2.13.1, `electron` 45.8.2, `@bubblewrap/cli` 1.28.1, `three` 0.188.0, `@simplewebauthn/server` 14.2.1, `@simplewebauthn/browser` 14.2.0, `hono` 5.0.5, `@playwright/test` 1.66.1, `better-auth` 1.7.32, `ps5-controller-webhid` 0.1.1. (HIGH)
- Cloudflare docs — Durable Objects limits/pricing, D1 pricing/limits, Workers pricing, D1 free-tier enforcement changelog (2026-09-01). (HIGH)
- Firebase pricing page / plans (checked 2026-12-18) and Supabase pricing/pausing docs (checked 2026-12-24). (HIGH)
- Steamworks docs — Steam OpenID 2.0 browser auth and partner OAuth; third-party summaries (2026) confirming OpenID 2.0 + `check_authentication`. (HIGH)
- caniuse.com/webhid (Chrome/Edge 89+, no Firefox/Safari); OpenPWA WebHID reference (desktop Chromium only). (HIGH)
- WebXR browser/device matrices (threejsresources, Turbl, vrarwiki, Dec 2026): Quest Browser, Android XR Chrome, visionOS Safari, Windows Chrome/Edge via OpenXR; no Firefox/iOS. (MEDIUM-HIGH)
- Trystero README/signaling docs (0.27.0): Nostr default, MQTT/BitTorrent/Supabase/Firebase/self-hosted `ws-relay`, identity/state/actions. (HIGH)
- LibreCorsa docs `playing/controls` (WebHID FFB browser vs Windows DirectInput bridge, wheel support status; DualSense/WebHID behavior) — used only as a feature-capability reference, no code/assets/branding copied. (MEDIUM)
- Repo context: `.planning/PROJECT.md`, `.planning/research/LIBRECORSA-GAPS.md`, `.planning/codebase/STACK.md`, `.planning/codebase/CONCERNS.md`, `package.json`, `src/car-physics.js`. (HIGH)
- Not independently re-verified this session (flagged MEDIUM/LOW): Gamepad `vibrationActuator` per-browser support, WebSerial desktop-only support, WebHID inside Tauri WebView2, DualSense report details from third-party MIT libs. (MEDIUM/LOW)

---
*Stack research for: TARMAC — LibreCorsa feature-gap closure*
*Researched: 2026-12-24*
