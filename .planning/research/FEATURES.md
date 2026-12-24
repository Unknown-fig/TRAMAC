# Feature Research

**Domain:** Static-first browser racing game (Three.js sim-lite) closing feature gaps against a full browser sim (LibreCorsa)
**Researched:** 2026-12-24
**Confidence:** MEDIUM-HIGH — LibreCorsa scope/behaviour from its official docs (HIGH); TARMAC fit from repo docs (HIGH); browser-racing generalisations (MEDIUM); Slow Roads / PolyTrack rows are product-level knowledge only, not re-verified this session (LOW-MEDIUM)

## Feature Landscape

Scope: only features **missing or partial** in TARMAC per `.planning/research/LIBRECORSA-GAPS.md`. Already-shipped behaviour (paint/tune studio, 24 circuits, local ghosts/delta, seeded challenges, deterministic radio, career, LAN phone controller, gyro contract, `window.__tarmac` dev hooks, localStorage keys, npm scripts) is fixed baseline and must keep working. Behaviour below is written from a player's seat, clean-room, from feature descriptions only.

### Table Stakes (Users Expect These)

Features a browser player assumes are present in a sim-lite racer; missing one makes the product feel like a demo.

| Feature | Why Expected | Complexity | Notes (gap IDs) |
|---------|--------------|------------|-----------------|
| Assists & realism presets | Keyboard-first audience; a slip-based model without traction/brake help and steering aid is unplayable | MEDIUM | `PHYS-08`: TC, ABS, steering assist (slip-limited), keyboard pedal help; Casual/Standard/Full |
| Per-car handling & believable dynamics | Each of the 12 cars should feel distinct; braking, lock-up and slides should reward finesse | HIGH | `PHYS-01`, `PHYS-02`, `PHYS-03`: higher fixed step + load transfer + slip tyres; no 6-DOF rewrite |
| Surface & track-limit consequences | Running wide, gravel, kerbs and corner cuts must cost time consistently | MEDIUM | `PHYS-07`: road/kerb/run-off/grass/gravel/pit-lane table; track-limit status exposed to HUD/lap logic |
| Evolving weather & wet track | Rain should change during a run, dry on the used line and make tyre choice matter | HIGH | `WX-01`, `WX-04`, `PHYS-04`: wetness continuum, seeded timeline, drying/rubbered line, tyre temp/pressure/wear |
| Complete race weekend | A race needs qualifying, a real start, a finish ceremony and adjustable AI | HIGH | `RACE-02`, `RACE-04`, `RACE-05`: qualifying grid, standing/rolling start, cool-down/podium, skill slider, split gaps |
| Portable ghosts & usable replay | A best lap should leave the browser; replay should cover a full run with a camera the player controls | MEDIUM | `PRACT-02`, `PRACT-04`: versioned ghost file import/export; 20-minute replay + free camera |
| Rearrangeable, accessible HUD | Different screens and hardware need different HUD density; colour-blind players need safe status colours | MEDIUM | `HUD-01`, `HUD-04`: widget registry, presets + live editor, colour-blind palettes |
| Remappable keys & phone-only controls | Players expect to rebind keys, and a phone with no second device must still be playable | MEDIUM | `CTRL-01`, `CTRL-03`: full keyboard remap with conflict swap; on-screen steering/pedals + optional tilt |
| Installable offline play & quality presets | A browser game should reopen offline and scale down to weak GPUs | LOW-MED | `PLAT-01`, `PLAT-03`: PWA cache under `/TRAMAC/`; Low/Medium/High presets over the existing adaptive scale |
| No silent failures | Hotkeys blocking typing, swallowed storage errors or a blank WebGL canvas read as "broken game" | LOW | `QUAL-01`, `QUAL-03`, `QUAL-04`: context-aware hotkeys, storage banner, WebGL fallback/context-loss recovery |

### Differentiators (Competitive Advantage)

Features that set TARMAC apart from LibreCorsa and from lighter browser racers — worth investing in, but not all required at v1 launch.

| Feature | Value Proposition | Complexity | Notes (gap IDs) |
|---------|-------------------|------------|-----------------|
| Seeded weather drama & wet presentation | Deterministic weather scripts shared by challenge links, plus spray, cockpit rain and wipers, make rain a TARMAC moment | MEDIUM | `WX-02` (+ seeded scripts from `WX-01`); synthesized effects only, no sample assets |
| Lap telemetry & corner coach | Speed/throttle/brake/gear/steer traces, line map and per-corner time loss turn hot-lapping into a coaching tool; can feed the engineer radio | MEDIUM | `PRACT-01`; reuses pure ghost/lap data modules, no DOM in pure layer |
| Shareable setups with no server | Setup sheets plus compact share codes / `.json` make garage tuning social without a backend | MEDIUM | `CAR-04`, `PRACT-05`; one schema, versioned, car-aware import preview |
| Flashback rewind | Forgiving practice: rewind, retry a corner instantly; honestly invalidates the lap | MEDIUM | `PRACT-03`; session-state snapshots + existing replay scrub |
| 2026 aero & dirty air | Topical racecraft: active-aero modes, DRS-style zones, slipstream and dirty-air loss | MEDIUM | `PHYS-06`; zone data from track authoring / `TRK-03` |
| Pit stops & race control | Pit lane, speed limiter, mandatory stops, flags and VSC give races strategy | HIGH | `RACE-03`; needs race-weekend sessions and a drivable pit path |
| Wheel force feedback in the browser | Real FFB with no install on Chromium/HTTPS via WebHID; optional and degrades to today's input | HIGH | `HW-01`; needs steering torque from `PHYS-03` + settings UI |
| Rumble, DualSense & cockpit life | Gamepad vibration, adaptive triggers/haptics, animated wheel/shift lights and richer synthesized audio layers | MEDIUM | `CTRL-02`, `CAR-02`, `CAR-03` |
| Time of day & atmosphere | Dawn-to-night presets, floodlit venues and changing visibility | MEDIUM | `WX-03`; ~7 presets + time acceleration, lighting/sky rework |
| More layouts & hill climbs | Alternate layouts and point-to-point hill climbs extend the 24 hand-authored circuits | MEDIUM-HIGH | `TRK-01`, `TRK-02`; new centreline authoring + timing type |
| Backend-free private rooms | P2P rooms via manual offer/answer or same-browser tabs, no accounts, fully optional | HIGH | `MP-01` (v2+) |
| Career ladders & full grids | Regional/historic ladders, test days, pre-race show, class lines, more licensed bodies | HIGH | `RACE-01`, `TRK-04`, `CAR-01` (v2+) |

### Anti-Features (Commonly Requested, Often Problematic)

Seem good on a parity checklist, but clash with TARMAC's static-first, keyboard-friendly, MIT product.

| Anti-Feature | Why Requested | Why Problematic | Alternative |
|--------------|---------------|-----------------|-------------|
| Mandatory accounts / sign-in | Identity, cloud saves, boards | Needs auth backend, adds friction and privacy burden, contradicts static-first | Local driver profile + exportable ghost/setup/identity files; no server |
| Any core feature needing a server | Live boards, rooms, schedules | Static GitHub Pages build must play fully offline; outages break the game | Local-first records, medals, ghosts, challenges; online only as an optional layer that falls back to local (`MP-01`, `ONLINE-01`) |
| Full 6-DOF, 500 Hz + 2 kHz substeps, double-wishbone everything (`PHYS-05`) | Sim credibility, parity | Blows the 60 fps budget, years of tuning, invisible to keyboard players, destabilises existing feel | 240–360 Hz fixed step + load transfer + slip-based tyres + validation suite (`PHYS-01`, `PHYS-03`, `PHYS-09`) |
| Realism that makes keyboard/gamepad undrivable | Authenticity | Most browser players have no wheel; first-corner spins cause churn | Assists and presets (`PHYS-08`); Full realism is opt-in for wheel users |
| Hosted real-time multiplayer scope creep | "Multiplayer parity" | Matchmaking, anti-cheat, moderation, relays, always-on backend | Optional P2P rooms first (`MP-01`), host-authoritative, ghosted lap 1, version lock; no ranked ladder |
| Scheduled open races, leagues, broadcast (`MP-02`, `MP-03`) | Live-service feel | Referee tools, persistent identity, moderation, 24/7 operations | Keep deterministic challenges and AI races local; revisit only with a dedicated operator |
| Copying F1 marks, official track data, real liveries or LibreCorsa code/assets | Authenticity, speed | Trademark/copyright exposure; AGPL contamination of MIT code | Descriptive names, hand-authored approximations, fictional teams, clean-room code, own art/audio |
| Roster/feature-count parity at launch | Checklist appeal | Licensing, art and QA cost; starves physics and practice work | Deepen the 12 existing cars and 24 circuits; add content only when licensed (`CAR-01`, `TRK-01` later) |
| Server-gated ghosts / setups / sharing | Convenience | Server dependency for a basic exchange | Self-contained files, share codes, URL hash (`PRACT-02`, `PRACT-05`, `CAR-04`) |
| Always-on voice chatter / cloud TTS spotter | Immersion | Network dependency, cost, noise, motion sickness | Existing text radio + optional local `speechSynthesis` spotter, off by default (`RACE-04`) |
| Executable mods / arbitrary browser asset packs | UGC, longevity | Security, licence, size and validation nightmare on static hosting | Data-only, schema-validated local packs much later (`PLAT-04`, v2+); no code |
| Global-board anti-cheat arms race | Competitive status | Browser physics cannot prove inputs; ongoing ops cost | Local bests + validity flags; server sanity checks only if online boards ever land |
| VR / triple-screen / native wrappers in the core roadmap | Platform parity | Niche hardware, renderer rewrite, store/signing overhead | PWA install + graphics presets (`PLAT-01`, `PLAT-03`); hardware extras out of scope |

## Feature Dependencies

```
QUAL-05 (CI browser gates) ──gates──> every v1 phase
QUAL-01 (focus-aware input) ──> CTRL-01 (keyboard remap) ──> CTRL-04 (setup wizard)

PHYS-01 (higher-rate step + load transfer) ──> PHYS-03 (slip tyre model)
PHYS-03 ──> PHYS-08 (TC / ABS / steering assist)
PHYS-03 ──> PHYS-04 (thermal / pressure tyres) ──> WX-04 (rubbered / wet line)
PHYS-03 ──> HW-01 (wheel FFB steering torque)
PHYS-01 + PHYS-03 + PHYS-04 ──> PHYS-09 (deterministic trace validation)

PHYS-02 (per-car profiles) ──> CAR-01 (new cars) / TRK-04 (per-class lines) / RACE-04 (AI pace)
PHYS-07 (surface table) ──> PHYS-04 / RACE-03 (drivable pit lane)

WX-01 (wetness continuum + seeded timeline) ──> PHYS-04 (water film, aquaplaning)
WX-01 ──> WX-02 (spray, cockpit rain, wipers)
WX-03 (time of day) ──enhances──> WX-02 (night lighting / reflections)

RACE-04 (skill slider, wet strategy) ──> RACE-02 (qualifying, starts, podium)
RACE-02 ──> RACE-03 (pit stops, limiter, flags, VSC) ──> RACE-01 (career 2.0)
RACE-05 (split gaps) needs sector boundary data (delivered with RACE-05; TRK-03 adds richer sections/zones)

PRACT-01 (lap recording layer) ──> PRACT-02 (ghost export/import)
PRACT-01 ──> PRACT-03 (flashback snapshots) / HW-02 (UDP bridge) / ONLINE-01 (lap validity)
PRACT-04 (20-min replay + free camera) ──> HUD-02 (full camera set)
CAR-04 ──same schema── PRACT-05 (setup sharing)

HUD-01 (widget registry) ──> HUD-02 / HUD-03 (i18n strings) / HUD-04 (palettes) / CTRL-04
CTRL-01 + CTRL-03 + PHYS-08 ──> CTRL-04
PLAT-01 (PWA) ──> CTRL-03 (home-screen behaviour) / PLAT-02 (wrappers, out of scope)
PLAT-04 (mods) ──> CAR-01 / TRK-01 / TRK-02

conflicts: HUD-02 mirrors × 60 fps pacing budget ──> optional / low-res
conflicts: WX-03 night + reflections × adaptive render scale ──> preset-gated
conflicts: PHYS-05 full 6-DOF × PHYS-08 keyboard playability + mobile perf
conflicts: PRACT-04 20-min replay × storage/memory budget ──> compact typed arrays
```

### Dependency Notes

- **QUAL-01 → CTRL-01:** remapping is unsafe while global hotkeys ignore text focus and modals; fix input routing before adding bindings.
- **QUAL-05 → all phases:** browser suites (`test:controls`, `test:features`, capture) must gate CI before physics/UI churn starts; QUAL-06 cache bounds ship in the same phase.
- **PHYS-01/03 → PHYS-08, PHYS-04, HW-01:** TC/ABS need wheel slip and load; thermal tyres need per-wheel load/slip history; FFB needs front-tyre torque or aligning moment. **PHYS-09** gates every dynamics change with deterministic traces and updated baselines.
- **WX-01 ↔ PHYS-04 ↔ WX-04:** one wetness field drives water film, drying line and rubber state; weather transitions and track evolution share that state.
- **RACE-04 → RACE-02 → RACE-03 → RACE-01:** AI parameterisation precedes qualifying/starts; pit stops and race control build on full race sessions; career 2.0 needs the complete weekend.
- **RACE-05** only needs three sector boundaries per lap (derived from layout length or corner markers); richer `TRK-03` section names, DRS zones and trackside cameras come later.
- **PRACT-01 → PRACT-02/03, HW-02, ONLINE-01:** one lap-recording layer (samples, inputs, surface, conditions, validity) feeds ghost files, flashback snapshots, telemetry out and server lap checks.
- **CAR-04 = PRACT-05:** one setup schema and one export/import path; never build two share formats.
- **HUD-01 → HUD-02/03/04, CTRL-04:** the HUD must become a widget registry before camera-aware widgets, RTL strings, palettes or the setup wizard can be added.
- **PLAT-01** needs the `/TRAMAC/` base and a build-versioned precache manifest; **PLAT-03** must never alter physics step or lap validity.
- **Conflicts:** mirrors/night reflections/VR fight the 60 fps budget — gate behind presets or defer; 20-minute replay must use compact typed arrays; full 6-DOF conflicts with keyboard drivability and the low-end target.

## MVP Definition

**v1 = the first gap-closing release that can ship on GitHub Pages with no backend.** It covers the 30 static-feasible, player-visible gap IDs in 8 sequential phases (one feature area per phase, each verified with Node + headless checks and no regressions to existing contracts). Anything requiring an always-on service, new licensed assets or a renderer rewrite is deferred.

### Gap Disposition (all 61 IDs)

| Bucket | Gap IDs |
|--------|---------|
| **v1** | QUAL-01, QUAL-02, QUAL-03, QUAL-04, QUAL-05, QUAL-06, PHYS-01, PHYS-02, PHYS-03, PHYS-04, PHYS-07, PHYS-08, PHYS-09, WX-01, WX-02, WX-04, CAR-04, RACE-02, RACE-04, RACE-05, PRACT-01, PRACT-02, PRACT-04, PRACT-05, HUD-01, HUD-04, CTRL-01, CTRL-03, PLAT-01, PLAT-03 |
| **v1.x** | PHYS-06, WX-03, CAR-02, CAR-03, TRK-01, TRK-03, RACE-03, PRACT-03, HUD-02, HUD-03, CTRL-02, CTRL-04, HW-01, PLAT-05 |
| **v2+** | PHYS-05, CAR-01, TRK-02, TRK-04, RACE-01, MP-01, ONLINE-01, HW-02, PLAT-04 |
| **Out of scope** | MP-02, MP-03, ONLINE-02, ONLINE-03, ONLINE-04, HW-03, HW-04, PLAT-02 |

### Launch With (v1) — 8 phases

1. **Trust, focus & CI gates** — `QUAL-01`, `QUAL-02`, `QUAL-03`, `QUAL-04`, `QUAL-05`, `QUAL-06`. Context-aware hotkeys (typing in garage inputs never drives/restarts), relay hardening (Origin check, pairing token, strict path containment, malformed-URL crash, room-code regex parity), storage-failure banner, WebGL fallback/context-loss screen, browser suites in CI, bounded GLB/track caches. Must ship first: every later input/UI phase builds on it.
2. **Vehicle dynamics core** — `PHYS-01`, `PHYS-03`, `PHYS-07`, `PHYS-09`. Higher fixed step + load transfer, slip curves/friction ellipse/load-sensitive grip, surface table with gravel/run-off/kerbs/track limits, deterministic validation script. Handling credibility is the base for assists, weather tyres and AI pace.
3. **Assists, realism & per-car handling** — `PHYS-08`, `PHYS-02`. TC/ABS/steering assist/pedal help, Casual/Standard/Full presets, per-car data profiles for all 12 bodies. Keeps keyboard playable and makes the 12 cars feel different.
4. **Dynamic weather, thermal tyres & track evolution** — `WX-01`, `WX-04`, `PHYS-04`, `WX-02`. Wetness continuum with seeded timelines, drying/rubbered line, tyre temperature/pressure/wear and aquaplaning, spray and cockpit rain/wipers. The biggest sim-depth gap and the most visible.
5. **Race weekend** — `RACE-02`, `RACE-04`, `RACE-05`. Qualifying, standing/rolling starts, cool-down lap, podium, AI skill slider + wet strategy, optional local voice spotter, sector split gaps. Turns the 3-lap grid race into a complete weekend.
6. **Practice, telemetry & sharing** — `PRACT-01`, `PRACT-02`, `PRACT-04`, `PRACT-05`, `CAR-04`. Lap traces + corner analysis, ghost import/export, 20-minute replay + free camera, setup sheets and share codes. Practice is where hot-lappers live; all static-friendly.
7. **HUD layouts & accessibility** — `HUD-01`, `HUD-04`. Widget registry, presets, live editor with persistence, colour-blind palettes. Needed for the new telemetry/race widgets and for accessibility.
8. **Input, mobile & platform** — `CTRL-01`, `CTRL-03`, `PLAT-01`, `PLAT-03`. Keyboard remapping, on-device touch/tilt steering, PWA offline install, graphics presets. Closes control-access and installability gaps without a backend.

### Add After Validation (v1.x)

Add once v1 ships and the dynamics, telemetry and HUD foundations are stable:
- **Race depth:** `RACE-03` pit stops, speed limiter, mandatory stops, flags/VSC (after race weekend + drivable pit path); `PRACT-03` flashback rewind (after snapshot layer + lap invalidation); `PHYS-06` 2026 active aero, DRS-style zones, dirty air (after aero hooks + zone data).
- **Atmosphere & immersion:** `WX-03` times of day + time acceleration; `WX-02` reflections/sky upgrades; `HUD-02` full camera set (roof TV camera, dash, shoulder, mirrors, trackside TV, free-fly); `CAR-02` animated steering wheel/shift lights; `CAR-03` richer synth audio layers.
- **Content:** `TRK-01` 2–3 alternate layouts; `TRK-03` section names, DRS zones, skid marks, TV cameras, trackside detail.
- **Hardware & onboarding:** `CTRL-02` rumble + DualSense WebHID; `HW-01` WebHID wheel FFB (Chromium + HTTPS only, optional, never blocks input); `CTRL-04` setup wizard.
- **Reach & docs:** `HUD-03` languages via extracted string table (RTL included); `PLAT-05` player/setup/architecture docs site.

**Trigger:** v1 shipped and all existing suites green; each pack starts only when its prerequisite phase is verified.

### Future Consideration (v2+)

Larger or contingent work; each still respects static-first unless an opt-in service exists:
- `PHYS-05` full suspension/steering geometry — only if simulation ambition grows (load transfer already ships under `PHYS-01`).
- `CAR-01` more licensed bodies/classes; `TRK-02` hill climbs; `TRK-04` per-class racing lines; `RACE-01` career ladders, test days, pre-race show.
- `MP-01` private P2P rooms — start with serverless cross-tab + manual offer/answer, host-authoritative, version-locked, ghosted lap 1.
- `ONLINE-01` optional leaderboards/profiles on a separately deployed backend with local fallback and sanity-checked lap validity (accept browser-side limits; no anti-cheat arms race).
- `HW-02` UDP telemetry bridge via optional local Node companion; `PLAT-04` data-only validated mod packs (no code, no third-party assets without licence).

### Out of Scope (deliberate)

- `MP-02` scheduled open races and `MP-03` leagues/broadcast: always-on server, moderation, persistent identity.
- `ONLINE-02` accounts/cloud sync, `ONLINE-03` public stats, `ONLINE-04` marketing/site catalogues/press: conflict with the no-account static-first product; README/CREDITS already cover docs.
- `HW-03` triple screens and `HW-04` VR: niche hardware + renderer/perf overhaul.
- `PLAT-02` desktop/Android wrappers: PWA install covers distribution without store/signing burden.
- Any copying of LibreCorsa code/assets/branding, official F1/FIA data or liveries, or paid features (already in PROJECT.md Out of Scope).

## Feature Prioritization Matrix

Priority key: **P1** = v1 mandatory (phases 1–5); **P2** = v1 completion (phases 6–8) or first v1.x increment; **P3** = later / conditional.

| Feature (gap IDs) | User Value | Implementation Cost | Priority |
|-------------------|------------|---------------------|----------|
| Focus-aware hotkeys + keyboard remap (`QUAL-01`, `CTRL-01`) | HIGH | LOW-MED | P1 |
| Relay hardening, storage & WebGL recovery (`QUAL-02`, `QUAL-03`, `QUAL-04`) | MEDIUM | LOW | P1 |
| CI browser gates + bounded caches (`QUAL-05`, `QUAL-06`) | HIGH (delivery) | MEDIUM | P1 |
| Higher-rate dynamics + slip tyres + validation (`PHYS-01`, `PHYS-03`, `PHYS-09`) | HIGH | HIGH | P1 |
| Assists, realism presets, per-car profiles (`PHYS-08`, `PHYS-02`) | HIGH | MEDIUM | P1 |
| Surface & track-limit model (`PHYS-07`) | HIGH | MEDIUM | P1 |
| Seeded dynamic weather + track evolution (`WX-01`, `WX-04`) | HIGH | MEDIUM | P1 |
| Qualifying, starts, podium, AI skill, split gaps (`RACE-02`, `RACE-04`, `RACE-05`) | HIGH | HIGH | P1 |
| Thermal/pressure tyres (`PHYS-04`) | MEDIUM | HIGH | P2 |
| Weather presentation: spray, wipers (`WX-02`) | MEDIUM | MEDIUM | P2 |
| Telemetry traces, ghost files, 20-min replay, setup sharing (`PRACT-01`, `PRACT-02`, `PRACT-04`, `PRACT-05`, `CAR-04`) | HIGH | MEDIUM | P2 |
| HUD editor + colour-blind palettes (`HUD-01`, `HUD-04`) | HIGH | HIGH | P2 |
| On-device touch, PWA offline, graphics presets (`CTRL-03`, `PLAT-01`, `PLAT-03`) | MEDIUM | LOW-MED | P2 |
| Pit stops, limiter, flags/VSC (`RACE-03`) | HIGH | HIGH | P2 |
| Flashback rewind (`PRACT-03`) | MEDIUM | MEDIUM | P2 |
| Time of day, camera set, cockpit/audio life (`WX-03`, `HUD-02`, `CAR-02`, `CAR-03`) | MEDIUM | MEDIUM | P3 |
| WebHID FFB, rumble/DualSense, setup wizard (`HW-01`, `CTRL-02`, `CTRL-04`) | MEDIUM | HIGH | P3 |
| Active aero / dirty air (`PHYS-06`) | MEDIUM | MEDIUM | P3 |
| i18n, alternate layouts, trackside detail (`HUD-03`, `TRK-01`, `TRK-03`) | MEDIUM | HIGH | P3 |
| P2P rooms, online boards, mods, career 2.0, more cars, hill climbs, class lines (`MP-01`, `ONLINE-01`, `PLAT-04`, `RACE-01`, `CAR-01`, `TRK-02`, `TRK-04`) | MEDIUM-LOW | HIGH | P3 |

## Competitor Feature Analysis

LibreCorsa is the parity reference; Slow Roads and PolyTrack are browser-native comparators for accessibility, time-trial and sharing norms.

| Capability | LibreCorsa | Slow Roads (browser driving toy) | PolyTrack (browser time trial) | TARMAC today → v1 target |
|------------|------------|----------------------------------|--------------------------------|--------------------------|
| Driving model & assists | 500 Hz 6-DOF, detailed tyres/suspension/aero, tunable TC/ABS/steering help, three realism levels | Forgiving scenic cruising; not a race physics sim | Simple arcade handling tuned for quick time trials | 120 Hz arcade model, one tuning curve → 240–360 Hz + load transfer + slip tyres, assists + 3 presets (phases 2–3) |
| Weather, track & time | Dynamic weather, drying/wet line, rubber, thermal tyres, seven times of day | Presentation-led environment, not a grip/tyre simulation | Fixed arcade conditions | Four fixed weather states, weather grip → seeded wetness timeline, drying/rubbered line, thermal tyres, spray (phase 4); time of day v1.x |
| Race format & AI | Career ladders, qualifying, standing/rolling starts, pits, flags/VSC, skill slider, voice spotter | Free roam; no structured race weekend | Solo time trials against ghosts/leaderboards | Hotlap/challenges/24-round career/3-lap 12-car AI race with 3 difficulties → qualifying, starts, cool-down/podium, AI skill slider, split gaps (phase 5); pits/flags v1.x |
| Practice & sharing | Telemetry traces, corner notes, ghost/setup export/import, flashback, 20-min replay | Photo/scenic sharing; no lap tooling | Ghost replays, leaderboards, track sharing/editor | Local ghosts + live delta, 4-min replay, photo mode → traces/corner list, ghost export/import, 20-min replay + free camera, setup codes (phase 6); flashback v1.x |
| HUD, cameras & accessibility | 15 layouts + live editor, colour-blind palettes, 12 languages, camera sets + mirrors | Minimal HUD | Minimal HUD | Fixed HUD, 3 driving cameras + replay TV + photo orbit → layouts + editor + CVD palettes (phase 7); camera set & i18n v1.x |
| Controls & hardware | Wheels + WebHID FFB, DualSense, touch/tilt, setup wizard, triple screens, VR | Keyboard/controller | Keyboard/controller | Keyboard, wheel/gamepad input (no FFB), phone-as-controller with gyro → remap + on-device touch (phase 8); FFB/DualSense/wizard v1.x |
| Online & accounts | Optional accounts, boards, P2P rooms, open races, leagues, stats | Instant play, no accounts | Online leaderboards | Fully local, no accounts/backend → local-first; P2P rooms v2+; scheduled races/accounts deliberately out of scope |
| Platform, content & mods | PWA, desktop/Android apps, mod packages, docs site, large modded roster | Zero-install web | Zero-install web + track builder | Static Pages, MIT, 12 GLB bodies + 24 hand-authored GP circuits → PWA + presets (phase 8); docs v1.x; mods v2+; wrappers out |
| Signature strength to keep | Sim breadth and online ecosystem | Instant, calm, zero-friction driving | Quick time-trial loop + UGC | Paint/tune studio, 24 circuits at official lengths, seeded challenges, deterministic radio/career, LAN phone controller with gyro |

## v1 Requirement Detail (Top Areas)

Expected → requirement; Accept → acceptance signal; Edge → boundary cases. Written so REQ-IDs can be derived directly; every area keeps existing TARMAC contracts (localStorage keys, `window.__tarmac` dev hooks, `/TRAMAC/` base, gyro values, npm scripts) intact.

### 1. Assists, presets & per-car handling (`PHYS-08`, `PHYS-02`)
- **Expected:** independent TC and ABS (off + levels), steering assist (slip-limited, keyboard/gamepad only — analog wheel/stick/phone steering stays direct), keyboard throttle/brake help when TC/ABS are off; presets Casual / Standard / Full scaling wear, thermal loss and wet-weather severity; 12 per-car physics profiles as pure data (mass, power curve, drivetrain, grip, drag/downforce, brakes, steering, aero) seeded from today's tune multipliers.
- **Accept:** all assists off + Standard + clear + default medium tyres reproduces today's `smoke` metrics within documented tolerance (or baselines are intentionally updated with rationale); TC/ABS measurably bound wheelspin/lock-up in Node tests; settings persist (`tarmac.assists`, `tarmac.realism`); each car profile yields distinct 0–100, top speed and steady-state cornering in a table-driven test.
- **Edge:** saved `tarmac.custom.<carId>` missing new fields loads defaults; assists lock during challenges/career rounds and stay editable in free hotlap/race; toggling assists mid-session works only outside locked events; procedural fallback car gets a default profile; keyboard-only play stays viable with assists on.

### 2. Vehicle dynamics, tyres & surfaces (`PHYS-01`, `PHYS-03`, `PHYS-07`, `PHYS-09`)
- **Expected:** fixed step ≥240 Hz with sub-steps and a per-frame cap; per-wheel load transfer; combined-slip tyre curves (slip angle/ratio, friction ellipse, load sensitivity, lock-up); surface table for road/kerb/run-off/grass/gravel/pit-lane with grip, drag and bump feel; gravel traps stop the car, track-limit status exposed to HUD and lap logic; deterministic validation script.
- **Accept:** fixed-input trace is bit-reproducible across runs; `smoke` plus new validation pass in CI; 60 fps pacing unchanged on the reference machine; off-track/gravel costs measurable lap time; kerbs add grip change and rumble; shortcut lap validation still rejects cuts; wall push-out and retirement still behave.
- **Edge:** accumulator cap on slow frames never changes simulated lap time; reverse, spins, four-probe wall checks and 100% damage retirement preserved; elevation-heavy layouts (Spa, Austria) keep terrain height following; car far off-track can be reset (existing R) and is never stuck or falling through terrain.

### 3. Dynamic weather, thermal tyres & evolution (`WX-01`, `WX-04`, `PHYS-04`, `WX-02`)
- **Expected:** continuous wetness (dry → damp → wet → standing water) driven by a seeded timeline (Clear / Overcast / Light rain / Heavy rain / Drying / Dynamic); weather + forecast on HUD/menu; racing line dries first and rubbers in, off-line holds water/marbles, heavy rain washes rubber down; per-compound temperature, pressure and 3-band wear; grip from temp, wear and water depth; aquaplaning beyond water-clearing capacity; rain tyres overheat/wear on dry; spray, cockpit rain and wipers.
- **Accept:** same seed produces identical timeline and a fixed-input lap trace in Node; compound × wetness pace ordering (slick / intermediate / wet) behaves sensibly; drying-line test shows line wetness falling before off-line; aquaplaning and overheat thresholds are unit-tested; existing weather picker, `tarmac.weather` / `tarmac.tyre` and challenge condition locks still work.
- **Edge:** rain arrives progressively while on slicks (no instant grip snap); pause/reload keeps session state consistent; wrong-tyre HUD warning still fires; spray/rain stay inside the adaptive render-scale budget; race AI wet pace adapts (full AI tyre strategy belongs to `RACE-04`).

### 4. Race weekend (`RACE-02`, `RACE-04`, `RACE-05`)
- **Expected:** optional qualifying (e.g. 1 flying lap / 3 min / 5 min) sets the grid, otherwise today's grid rules; standing start (current lights) or rolling start with formation limiter, pace bar and 3-2-1; cool-down lap, podium and classification; AI skill slider (~10 steps, beginner → expert) controlling pace, consistency, mistakes and aggression, plus wet-weather tyre choice; live gaps to cars ahead/behind at 3 sector splits; optional local voice spotter (off by default).
- **Accept:** best clean qualifying lap orders the grid; rolling start holds formation speed and releases at green; cool-down/podium appear before results; headless test shows monotonic AI pace across slider values and sensible wet-compound choices; split gaps show correct sign/value at S1/S2/S3; spotter works via local `speechSynthesis` and stays silent if unavailable; default 3-lap race behaves as today for existing saves.
- **Edge:** no clean lap or tie falls back to session/grid order; player skipping qualifying starts at the back; reduced grid sizes; rain during qualifying; settings lock once a session starts; quitting mid-race returns to garage cleanly (existing flows).

### 5. Practice, telemetry & sharing (`PRACT-01`, `PRACT-02`, `PRACT-04`, `PRACT-05`, `CAR-04`)
- **Expected:** per-lap recording at ≥20 Hz (t, distance, speed, throttle, brake, steer, gear, surface, optional slip/RPM); trace comparison UI (two laps), driving-line map, corner list with min speed and time loss; ghost export/import as versioned JSON (car, circuit, conditions, samples, validity); 20-minute replay at 10 Hz with free-fly camera, scrub, play/pause; setup sheet view plus export/import share code or JSON with preview and car-mismatch clamp; all local, no server.
- **Accept:** export → import round-trips reconstruct ghost/setup within quantisation; wrong-version, oversized or corrupt files are rejected with a readable message; traces match recorded input; corner analysis finds the slowest corner; 20-minute replay fits the agreed memory budget; setup import preview lists changed fields and persists after apply; existing best-lap/ghost localStorage keys still load.
- **Edge:** pre-version ghosts decode via migration; invalidated laps (off-track, flashback) are flagged and never stored as best; wrong-car setup clamps with notice; clipboard blocked → selectable text fallback; storage-quota risk → exports do not duplicate into localStorage; replay memory on low-end and mobile.

### 6. HUD layouts & accessibility (`HUD-01`, `HUD-04`)
- **Expected:** HUD becomes a widget registry (timing, tower, rev lights, speed/gear, pedals, weather/tyre, damage, minimap, radio, phone pill, input trace); at least 4 presets including today's HUD as default; edit mode from pause/menu to drag, resize, toggle and reset, with safe-area clamping; per-preset persistence; colour-blind palettes (protan/deutan/tritan-safe) recolouring HUD, timing states, minimap and share cards.
- **Accept:** reload restores layout; reset restores default; the default preset preserves existing HUD selectors used by tests; palette change recolours tokens with text contrast ≥ 4.5:1; HUD update cost remains throttled at 30 Hz with no frame regression.
- **Edge:** malformed saved layout falls back to default; widgets added later appear off by default; keyboard/controller navigation inside the editor; edit mode never leaks into drive inputs (depends on `QUAL-01`); phone controller page unaffected.

### 7. Input trust & keyboard remapping (`QUAL-01`–`QUAL-05`, `CTRL-01`)
- **Expected:** hotkeys fire only when no text input has focus and no modal is open (typing WASD/R in garage inputs edits text); remap table for all drive/action keys with primary + alternate slots, swap on conflict, reset to defaults, WASD/Arrows preset, reserved Esc; persistence `tarmac.keyboard`; HUD key hints show current keys; relay validates Origin/token, paths and room codes; storage-failure banner; WebGL error/context-loss recovery screen; CI runs browser suites.
- **Accept:** headless test types into driver name/inputs without steering/restarting; rebinding throttle drives and persists; conflict swap works; reset restores defaults; malformed `%` path, traversal and unauthorised WebSocket requests are rejected without crashing; simulated storage throw shows the banner; failed WebGL shows the fallback screen; CI workflow runs `smoke`, `test:controls`, `test:features`, `build`, `check:prod`.
- **Edge:** bind on `KeyboardEvent.code`; IME/composition and non-US layouts; browser-reserved shortcuts; resetting keyboard bindings never touches wheel/gamepad mapping; `New Code` intentionally invalidates old pairing tokens; saved `tarmac.controls` still loads; existing controller pairing tests stay green.

### 8. Mobile input & static platform (`CTRL-03`, `PLAT-01`, `PLAT-03`)
- **Expected:** on-device touch controls on the game page (steering slider or buttons + throttle/brake; optional tilt with permission prompt), multi-touch, size/position settings, offered only on touch devices; installable PWA with service worker caching app shell/assets under `/TRAMAC/`, offline boot; graphics presets Low/Medium/High mapping pixel-ratio cap, shadows, AA, foliage density and render-scale floor, persisted with device defaults; physics and HUD rates unchanged.
- **Accept:** two simultaneous touches steer and apply throttle on a phone viewport; touch UI hidden on desktop; offline reload after first visit reaches the garage and drives; preset change applies without reload and persists; Low preset raises FPS on a weak GPU; `/TRAMAC/` subpath and `check:prod` stay green.
- **Edge:** iOS tilt permission denied → slider/buttons still work; orientation change and notches/safe areas; service-worker update prompt when a new build waits (never silently mid-race); cache versioned per build; private-mode storage; phone-controller pairing unaffected.

## Sources

- LibreCorsa official docs — features, driving/setups/weather, controls/wheels, online/boards, telemetry/lap files, race AI, performance (https://docs.librecorsa.org/, accessed 2026-12-24): feature descriptions only, paraphrased, clean-room. Confidence: HIGH.
- TARMAC repo — `.planning/research/LIBRECORSA-GAPS.md`, `.planning/PROJECT.md`, `README.md`, `.planning/codebase/ARCHITECTURE.md` (existing capabilities, contracts, concerns). Confidence: HIGH.
- Browser-racing norms and competitor positioning (Slow Roads free-roam browser toy; PolyTrack browser time-trial/leaderboard game): product-level general knowledge; web search was unavailable this session, so treat these rows as MEDIUM-LOW confidence and not as verified fact.
- GSD `research-project/FEATURES.md` template (structure, categories, prioritization key).

---
*Feature research for: TARMAC × LibreCorsa gap closure (static-first browser racing game)*
*Researched: 2026-12-24*
