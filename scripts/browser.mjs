import { chromium } from "playwright-core";
import { existsSync } from "node:fs";

// Shared Playwright Chromium discovery and launch helper for every browser
// suite. CI installs the browser for playwright-core; locally we fall back to
// an installed Chrome/Edge/Chromium so `npm run test:*` works out of the box.
export const BROWSER_LAUNCH_ARGS = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"];

const ENV_OVERRIDES = [
  "PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH",
  "CHROME_PATH",
  "EDGE_PATH",
  "CHROME_BIN",
];

export function localBrowserCandidates({ platform = process.platform, localAppData } = {}) {
  const appData = localAppData ?? "";
  if (platform === "win32") {
    return [
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      appData && `${appData}/Google/Chrome/Application/chrome.exe`,
      appData && `${appData}/Microsoft/Edge/Application/msedge.exe`,
    ].filter(Boolean);
  }
  if (platform === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    ];
  }
  return [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/opt/google/chrome/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    "/usr/bin/microsoft-edge-stable",
    "/snap/bin/chromium",
  ];
}

/**
 * Pure resolver: explicit existing env override, then an existing managed
 * playwright-core Chromium executablePath, then platform-local browsers.
 */
export function resolveBrowserExecutable({
  env = {},
  platform = process.platform,
  exists = existsSync,
  executablePath = "",
  localAppData,
} = {}) {
  const safeExists = (candidate) => {
    if (!candidate || typeof candidate !== "string") return false;
    try {
      return Boolean(exists(candidate));
    } catch {
      return false;
    }
  };

  for (const name of ENV_OVERRIDES) {
    const candidate = env?.[name];
    if (safeExists(candidate)) return candidate;
  }

  if (safeExists(executablePath)) return executablePath;

  const appData = localAppData ?? env?.LOCALAPPDATA ?? "";
  for (const candidate of localBrowserCandidates({ platform, localAppData: appData })) {
    if (safeExists(candidate)) return candidate;
  }
  return null;
}

export function missingBrowserMessage() {
  return (
    "No Chromium-based browser found for Playwright. " +
    "Install the managed browser with `npx playwright-core install chromium`, " +
    "or set CHROME_PATH / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to an installed browser."
  );
}

export function getBrowserExecutable(options = {}) {
  let managed = "";
  try {
    managed = chromium.executablePath?.() ?? "";
  } catch {
    managed = "";
  }
  const resolved = resolveBrowserExecutable({
    env: options.env ?? process.env,
    platform: options.platform ?? process.platform,
    exists: options.exists ?? existsSync,
    executablePath: options.executablePath ?? managed,
    localAppData: options.localAppData ?? process.env.LOCALAPPDATA ?? "",
  });
  if (!resolved) throw new Error(missingBrowserMessage());
  return resolved;
}

export async function launchChromium(playwrightChromium = chromium, options = {}) {
  const executablePath = options.executablePath ?? getBrowserExecutable();
  const { args = [], ...launchOptions } = options;
  return playwrightChromium.launch({
    executablePath,
    headless: true,
    ...launchOptions,
    args: [...BROWSER_LAUNCH_ARGS, ...args],
  });
}
