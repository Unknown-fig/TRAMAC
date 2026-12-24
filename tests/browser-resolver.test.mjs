import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getBrowserExecutable,
  localBrowserCandidates,
  missingBrowserMessage,
  resolveBrowserExecutable,
} from "../scripts/browser.mjs";

const allow = (existing) => (candidate) => existing.includes(candidate);

test("existing env override wins over managed and local browsers", () => {
  const envPath = "C:/custom/chrome.exe";
  const resolved = resolveBrowserExecutable({
    env: { CHROME_PATH: envPath, EDGE_PATH: "C:/custom/edge.exe" },
    platform: "win32",
    exists: allow([envPath, "C:/custom/edge.exe", "C:/managed/chrome.exe", "C:/local/chrome.exe"]),
    executablePath: "C:/managed/chrome.exe",
    localAppData: "C:/Users/test/AppData/Local",
  });
  assert.equal(resolved, envPath);
});

test("missing env override is skipped for the next existing option", () => {
  const resolved = resolveBrowserExecutable({
    env: { PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: "C:/missing/chrome.exe" },
    platform: "win32",
    exists: allow(["C:/managed/chrome.exe"]),
    executablePath: "C:/managed/chrome.exe",
    localAppData: "C:/Users/test/AppData/Local",
  });
  assert.equal(resolved, "C:/managed/chrome.exe");
});

test("managed playwright-core chromium wins over local fallback", () => {
  const managed = "C:/ms-playwright/chromium-123/chrome-win/chrome.exe";
  const fallback = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  const resolved = resolveBrowserExecutable({
    env: {},
    platform: "win32",
    exists: allow([managed, fallback]),
    executablePath: managed,
    localAppData: "C:/Users/test/AppData/Local",
  });
  assert.equal(resolved, managed);
});

test("local fallback is used when managed chromium is absent", () => {
  const fallback = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  const resolved = resolveBrowserExecutable({
    env: {},
    platform: "win32",
    exists: allow([fallback]),
    executablePath: "C:/ms-playwright/missing/chrome.exe",
    localAppData: "C:/Users/test/AppData/Local",
  });
  assert.equal(resolved, fallback);
});

test("returns null when no candidate exists", () => {
  const resolved = resolveBrowserExecutable({
    env: { CHROME_PATH: "nope" },
    platform: "linux",
    exists: () => false,
    executablePath: "also-nope",
  });
  assert.equal(resolved, null);
});

test("platform candidate lists cover win32, darwin and linux", () => {
  const win = localBrowserCandidates({ platform: "win32", localAppData: "C:/Users/foo/AppData/Local" });
  assert.ok(win.some((entry) => entry.endsWith("msedge.exe")));
  assert.ok(win.some((entry) => entry.endsWith("chrome.exe")));
  assert.ok(win.includes("C:/Users/foo/AppData/Local/Google/Chrome/Application/chrome.exe"));

  const mac = localBrowserCandidates({ platform: "darwin" });
  assert.ok(mac.includes("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"));
  assert.ok(mac.some((entry) => entry.includes("Chromium")));

  const linux = localBrowserCandidates({ platform: "linux" });
  assert.ok(linux.includes("/usr/bin/google-chrome"));
  assert.ok(linux.includes("/usr/bin/chromium"));
  assert.ok(linux.some((entry) => entry.includes("microsoft-edge")));
});

test("platform selection picks the correct local candidate", () => {
  const linux = resolveBrowserExecutable({
    env: {},
    platform: "linux",
    exists: allow(["/usr/bin/chromium"]),
    executablePath: "",
  });
  assert.equal(linux, "/usr/bin/chromium");

  const mac = resolveBrowserExecutable({
    env: {},
    platform: "darwin",
    exists: allow(["/Applications/Chromium.app/Contents/MacOS/Chromium"]),
    executablePath: "",
  });
  assert.equal(mac, "/Applications/Chromium.app/Contents/MacOS/Chromium");
});

test("getBrowserExecutable throws actionable install guidance when nothing exists", () => {
  assert.throws(
    () =>
      getBrowserExecutable({
        env: {},
        platform: "linux",
        exists: () => false,
        executablePath: "",
        localAppData: "",
      }),
    (error) => {
      assert.match(error.message, /npx playwright-core install chromium/);
      assert.match(error.message, /CHROME_PATH/);
      return true;
    }
  );
  assert.match(missingBrowserMessage(), /playwright-core install chromium/);
});
