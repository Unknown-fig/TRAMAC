import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Pure Node contract: pins the Phase 1 npm scripts, dependency surface, CI gate
// workflow and deploy workflow integrity without any YAML or browser deps.
const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const readText = (relativePath) =>
  readFileSync(join(REPO_ROOT, relativePath), "utf8");
const readJson = (relativePath) => JSON.parse(readText(relativePath));

const pkg = readJson("package.json");
const ciText = readText(".github/workflows/ci.yml");
const ciLines = ciText.split(/\r?\n/);
const deployText = readText(".github/workflows/deploy.yml");

function extractBlock(lines, key, indent) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(`^ {${indent}}${escaped}:[ \\t]*(.*)$`);
  const start = lines.findIndex((line) => matcher.test(line));
  if (start === -1) return null;
  const headerValue = lines[start].match(matcher)[1].trim();
  const body = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      body.push(line);
      continue;
    }
    const leading = line.match(/^ */)[0].length;
    if (leading <= indent) break;
    body.push(line);
  }
  return { headerValue, lines: body, raw: [headerValue, ...body].join("\n") };
}

function normaliseCommand(value) {
  return value
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\s+/g, " ");
}

function runCommands(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.match(/^\s+(?:-\s+)?run:\s*(.+?)\s*$/))
    .filter(Boolean)
    .map((match) => normaliseCommand(match[1]));
}

test("package scripts pin the Phase 1 gates and keep existing scripts", () => {
  const scripts = pkg.scripts ?? {};
  assert.equal(scripts["test:unit"], 'node --test "tests/*.test.mjs"');
  assert.equal(scripts.bench, "node scripts/bench.mjs");
  assert.equal(scripts["test:foundation"], "node scripts/foundation-check.mjs");

  for (const name of [
    "dev",
    "build",
    "preview",
    "smoke",
    "capture",
    "diag",
    "test:controls",
    "test:features",
    "controller",
    "check:prod",
  ]) {
    assert.equal(typeof scripts[name], "string", `missing npm script ${name}`);
    assert.ok(scripts[name].length > 0, `empty npm script ${name}`);
  }
});

test("runtime dependencies stay limited to the existing four packages", () => {
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}).sort(), [
    "qrcode-generator",
    "selfsigned",
    "three",
    "ws",
  ]);
  const dev = pkg.devDependencies ?? {};
  assert.equal(typeof dev["playwright-core"], "string");
  assert.equal(typeof dev.vite, "string");
});

test("ci.yml triggers on PRs and main pushes with concurrency", () => {
  const triggers = extractBlock(ciLines, "on", 0);
  assert.ok(triggers, "ci.yml must define an on: trigger block");

  const push = extractBlock(triggers.lines, "push", 2);
  assert.ok(push, "ci.yml must trigger on push");
  assert.match(push.raw, /\bmain\b/, "push trigger must target main");

  const pullRequest = extractBlock(triggers.lines, "pull_request", 2);
  assert.ok(pullRequest, "ci.yml must trigger on pull_request");
  if (pullRequest.raw.includes("branches")) {
    assert.match(pullRequest.raw, /\bmain\b/, "pull_request trigger must target main");
  }

  const concurrency = extractBlock(ciLines, "concurrency", 0);
  assert.ok(concurrency, "ci.yml must define concurrency");
  assert.match(concurrency.raw, /group\s*:/);
  assert.match(concurrency.raw, /cancel-in-progress\s*:\s*true/);
});

test("ci.yml installs Chromium and runs every Phase 1 gate in order", () => {
  const commands = runCommands(ciText);
  const required = [
    "npm ci",
    "npx playwright-core install --with-deps chromium",
    "npm run test:unit",
    "npm run smoke",
    "npm run build -- --base=/TRAMAC/",
    "npm run test:controls",
    "npm run test:features",
    "npm run test:foundation",
    "npm run check:prod -- --dist dist",
    "npm run bench -- --check",
  ];
  for (const command of required) {
    assert.ok(
      commands.includes(command),
      `ci.yml missing required run step: ${command} (found: ${commands.join(" | ")})`
    );
  }

  const indexOf = (command) => commands.indexOf(command);
  const installIndex = indexOf("npm ci");
  const chromiumIndex = indexOf("npx playwright-core install --with-deps chromium");
  assert.ok(installIndex < chromiumIndex, "Chromium install must follow npm ci");
  assert.ok(
    chromiumIndex < indexOf("npm run test:unit"),
    "Chromium install must precede the test gates"
  );
  assert.ok(
    indexOf("npm run build -- --base=/TRAMAC/") <
      indexOf("npm run check:prod -- --dist dist"),
    "the /TRAMAC/ build must precede the production check"
  );

  assert.match(ciText, /runs-on:\s*ubuntu-latest/);
  assert.match(ciText, /actions\/checkout@v4/);
  assert.match(ciText, /actions\/setup-node@v4/);
  assert.match(ciText, /node-version:\s*22/);
  assert.match(ciText, /cache:\s*npm/);
  assert.doesNotMatch(ciText, /\b(?:5173|4174|4175)\b/);
});

test("deploy.yml keeps the /TRAMAC/ base, prod check and Pages deploy", () => {
  assert.match(deployText, /npm run build -- --base=\/TRAMAC\//);
  assert.match(deployText, /npm run check:prod -- --dist dist/);
  assert.match(deployText, /actions\/deploy-pages@v4/);
  assert.match(deployText, /actions\/upload-pages-artifact@v3/);
  assert.match(deployText, /path:\s*dist\b/);
  assert.ok(
    deployText.indexOf("npm run check:prod -- --dist dist") <
      deployText.indexOf("actions/upload-pages-artifact@v3"),
    "the production check must gate the Pages upload"
  );

  assert.doesNotMatch(deployText, /npm run dev\b/);
  assert.doesNotMatch(deployText, /npm run controller\b/);
  assert.doesNotMatch(deployText, /\b(?:5173|4174|4175)\b/);
});

test("Phase 1 test suites and shared scripts exist on disk", () => {
  for (const name of [
    "browser-resolver",
    "harness",
    "focus-guard",
    "persistence",
    "boot-guard",
    "controller-protocol",
    "car-cache",
    "track-query",
    "ci-contract",
  ]) {
    assert.ok(
      existsSync(join(REPO_ROOT, "tests", `${name}.test.mjs`)),
      `missing tests/${name}.test.mjs`
    );
  }
  for (const relativePath of [
    "scripts/browser.mjs",
    "scripts/test-harness.mjs",
    "scripts/foundation-check.mjs",
    "scripts/bench.mjs",
    "benchmarks/baseline.json",
  ]) {
    assert.ok(existsSync(join(REPO_ROOT, relativePath)), `missing ${relativePath}`);
  }
});

test("foundation suite self-hosts on the shared isolated harness", () => {
  const source = readText("scripts/foundation-check.mjs");
  for (const helper of [
    "startViteDevServer",
    "startRelay",
    "applyPageConfig",
    "attachErrorCollector",
    "launchChromium",
  ]) {
    assert.match(source, new RegExp(`\\b${helper}\\b`), `foundation suite must use ${helper}`);
  }
  assert.doesNotMatch(source, /\b(?:5173|4174|4175)\b/);
});
