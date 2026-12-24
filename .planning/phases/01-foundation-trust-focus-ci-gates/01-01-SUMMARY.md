---
phase: 01-foundation-trust-focus-ci-gates
plan: 01
status: complete
requirements:
  - QUAL-05
---

# Plan 01-01 Summary: Shared Browser Resolver & Isolated Test Harness

## Completed
- Added `scripts/browser.mjs`: pure `resolveBrowserExecutable`, `getBrowserExecutable`, `launchChromium`, `localBrowserCandidates` and actionable missing-browser guidance. Precedence: existing env override (`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, `CHROME_PATH`, `EDGE_PATH`, `CHROME_BIN`) -> existing managed `playwright-core` Chromium `executablePath()` -> platform-local Chrome/Edge/Chromium. Launch uses headless SwiftShader args.
- Added `scripts/test-harness.mjs`: `startViteDevServer` (programmatic Vite with `configFile: false`, ephemeral loopback port), `startRelay` (relay on ephemeral HTTP/HTTPS with temp TLS cache dir and actual bound port reads), `applyPageConfig` (init script injecting `window.__TARMAC_CONFIG__` before page scripts while preserving existing config), `attachErrorCollector` (pageerror, console.error, requestfailed, document HTTP >=400; `unexpected()` / `assertClean()` with scoped `allow` predicate), and `removeTempDir`. All close functions idempotent.
- Added `tests/browser-resolver.test.mjs` and `tests/harness.test.mjs`; both pass under `node --test`.
- Migrated `scripts/features-check.mjs` to the shared resolver/harness: self-hosted ephemeral Vite + relay, fresh context with injected relay ports, error collector, replaced all hardcoded `localhost:5173` navigations with the harness base URL, full `finally` cleanup.
- Migrated `scripts/prod-check.mjs` to `getBrowserExecutable`/`launchChromium`, removed local `findBrowser`, kept `/TRAMAC/` static server, `--dist` and `--shots` behavior.
- Added `test:unit` (`node --test tests`, later tightened in 01-06 to `node --test "tests/*.test.mjs"` because CI's Node 22 rejects directory arguments for `--test`) to `package.json`.

## Verification
- `node --test tests/browser-resolver.test.mjs tests/harness.test.mjs` -> 11 pass, 0 fail.
- `npm run test:features` -> exit 0, all results true, zero `failures`/`errors` on ephemeral ports.
- `npm run build -- --base=/TRAMAC/` + `npm run check:prod -- --dist dist` -> exit 0, no runtime errors, all cars verified.

## Deviations
- Managed Playwright Chromium is not installed in this local environment, so local runs fall back to existing Edge via the documented resolver precedence. CI installs Chromium explicitly.
