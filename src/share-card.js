// Canvas result card. No backend: the card is drawn locally and handed to the
// Web Share API when the device can share files, otherwise it downloads a PNG.

import { drawHelmetCanvas, normaliseHelmet } from "./characters.js";

const WIDTH = 1200;
const HEIGHT = 630;

const MEDAL_COLOR = {
  gold: "#f5c518",
  silver: "#c9d2dc",
  bronze: "#c8814b",
};

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function drawResultCard(canvas, data) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  // Background.
  const bg = g.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bg.addColorStop(0, "#101318");
  bg.addColorStop(0.55, "#08090b");
  bg.addColorStop(1, "#0d1014");
  g.fillStyle = bg;
  g.fillRect(0, 0, WIDTH, HEIGHT);

  // Angled red block on the right.
  g.save();
  g.beginPath();
  g.moveTo(830, 0);
  g.lineTo(WIDTH, 0);
  g.lineTo(WIDTH, HEIGHT);
  g.lineTo(700, HEIGHT);
  g.closePath();
  const red = g.createLinearGradient(800, 0, WIDTH, HEIGHT);
  red.addColorStop(0, "rgba(225, 6, 0, 0.9)");
  red.addColorStop(1, "rgba(120, 0, 0, 0.85)");
  g.fillStyle = red;
  g.fill();
  g.restore();

  // Faint engineering grid.
  g.strokeStyle = "rgba(255, 255, 255, 0.045)";
  g.lineWidth = 1;
  for (let x = 0; x < 780; x += 40) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, HEIGHT);
    g.stroke();
  }
  for (let y = 0; y < HEIGHT; y += 40) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(780, y);
    g.stroke();
  }

  // Wordmark.
  g.fillStyle = "#f2f2ed";
  g.font = "italic 700 34px 'Chakra Petch', 'Arial Narrow', sans-serif";
  g.textBaseline = "alphabetic";
  g.fillText("TARMAC", 66, 82);
  g.fillStyle = "#ff2a1f";
  g.fillRect(236, 56, 6, 30);

  // Eyebrow.
  g.fillStyle = "#ff5a50";
  g.font = "700 16px 'Chakra Petch', 'Arial Narrow', sans-serif";
  g.letterSpacing = "4px";
  g.fillText((data.eyebrow ?? "").toUpperCase(), 66, 150);

  // Headline result. Long lap times shrink so an 8-character `1:14.382` stays
  // inside the left column instead of running into the red panel.
  const headline = data.headline ?? "--:--.---";
  const headlineSize = headline.length > 8 ? 96 : headline.length > 6 ? 116 : 148;
  g.fillStyle = "#f2f2ed";
  g.font = `700 ${headlineSize}px 'Chakra Petch', 'Arial Narrow', sans-serif`;
  g.letterSpacing = "-6px";
  g.fillText(headline, 60, 300);

  // Subline.
  g.fillStyle = "#c3cbd4";
  g.font = "600 26px 'Chakra Petch', 'Arial Narrow', sans-serif";
  g.letterSpacing = "1px";
  g.fillText((data.subline ?? "").toUpperCase(), 66, 356);

  // Divider.
  g.fillStyle = "rgba(255, 255, 255, 0.14)";
  g.fillRect(66, 400, 660, 1);

  // Detail rows.
  const rows = [
    ["DRIVER", data.driver ?? "YOU"],
    ["TUNE", data.tune ?? "FIXED"],
    ["RESULT", data.result ?? ""],
  ];
  let y = 426;
  for (const [label, value] of rows) {
    g.fillStyle = "#7d8792";
    g.font = "700 14px 'Chakra Petch', 'Arial Narrow', sans-serif";
    g.letterSpacing = "3px";
    g.fillText(label, 66, y);
    g.fillStyle = "#e6e9ed";
    g.font = "600 22px 'Cascadia Mono', Consolas, monospace";
    g.letterSpacing = "0px";
    g.fillText(String(value).slice(0, 30), 176, y + 1);
    y += 40;
  }

  // Driver helmet on the red panel above the medal badge.
  drawHelmetCanvas(g, normaliseHelmet(data.helmet), 968, 128, 136);

  // Medal badge on the red panel.
  if (data.medal) {
    const color = MEDAL_COLOR[data.medal] ?? "#ffffff";
    g.save();
    g.translate(968, 300);
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.fillStyle = "rgba(0, 0, 0, 0.28)";
    g.beginPath();
    g.arc(0, 0, 96, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = color;
    g.font = "700 34px 'Chakra Petch', 'Arial Narrow', sans-serif";
    g.textAlign = "center";
    g.letterSpacing = "2px";
    g.fillText(data.medal.toUpperCase(), 0, 12);
    g.restore();
  } else {
    g.save();
    g.translate(968, 300);
    g.strokeStyle = "rgba(255, 255, 255, 0.5)";
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 0, 96, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "rgba(255, 255, 255, 0.75)";
    g.font = "700 26px 'Chakra Petch', 'Arial Narrow', sans-serif";
    g.textAlign = "center";
    g.fillText("FINISH", 0, 10);
    g.restore();
  }

  // Footer.
  g.fillStyle = "#6e7781";
  g.font = "700 13px 'Chakra Petch', 'Arial Narrow', sans-serif";
  g.letterSpacing = "3px";
  g.fillText(data.footer ?? "TARMAC · BROWSER RACING", 66, 588);

  // Chequered corner.
  const size = 22;
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 6; col += 1) {
      if ((row + col) % 2 === 0) continue;
      g.fillStyle = "rgba(255, 255, 255, 0.75)";
      g.fillRect(66 + col * size, 604 + row * size - 88, size, size);
    }
  }

  g.letterSpacing = "0px";
  return canvas;
}

export async function shareCanvas(canvas, filename, text) {
  if (typeof document === "undefined") return "unsupported";
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return "error";

  const file =
    typeof File === "function" ? new File([blob], filename, { type: "image/png" }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      // Fall through to a download when the share sheet refuses the file.
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
