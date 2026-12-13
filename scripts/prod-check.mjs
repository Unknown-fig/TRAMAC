import { chromium } from "playwright-core";
import { existsSync } from "node:fs";

const candidates = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error("edge not found");
  process.exit(1);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
});
page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));

await page.goto("http://localhost:4173/", { waitUntil: "load" });
await page.keyboard.press("Enter");
// The lights run on game time, which is slower than wall clock under
// SwiftShader, so wait for the visible GO state instead of a fixed delay.
await page.waitForFunction(
  () => document.getElementById("start-lights")?.classList.contains("go"),
  null,
  { timeout: 30000 }
);
await page.keyboard.down("w");
await page.waitForTimeout(2200);
await page.keyboard.up("w");

const state = await page.evaluate(() => ({
  speed: Number(document.getElementById("speed")?.textContent ?? "0"),
  overlayHidden: document.getElementById("overlay")?.classList.contains("hidden"),
  devHook: typeof window.__tarmac,
}));

const ok = errors.length === 0 && state.speed > 0 && state.overlayHidden && state.devHook === "undefined";
console.log(JSON.stringify({ ok, state, errors }, null, 2));
await browser.close();
process.exit(ok ? 0 : 1);
