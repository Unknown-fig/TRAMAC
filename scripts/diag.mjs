import { chromium } from "playwright-core";
import { existsSync } from "node:fs";

const executablePath = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].find((p) => existsSync(p));

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const events = [];
page.on("console", (msg) => events.push(`${msg.type()}: ${msg.text()}`));
page.on("pageerror", (err) => events.push(`pageerror: ${err.stack ?? err.message}`));
await page.goto("http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(5000);
console.log(JSON.stringify(events, null, 2));
console.log(
  await page.evaluate(() => ({
    hook: typeof window.__tarmac,
    overlays: document.querySelectorAll("#overlay").length,
  }))
);
await browser.close();
