// Pure character data and helpers: rival drivers, teams, helmet designs,
// race-engineer radio lines and rival chatter. No three.js import so the same
// code runs in Node checks, the garage UI, the HUD and the share card.

import { hashString, mulberry32 } from "./challenge.js";

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

export function hexToCss(value) {
  return `#${(value >>> 0).toString(16).padStart(6, "0")}`;
}

export function helmetHex(value, fallback = 0x111317) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const n = Math.trunc(value);
    return ((n % 0x1000000) + 0x1000000) % 0x1000000;
  }
  if (typeof value === "string") {
    const text = value.trim();
    const match = text.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
    if (match) {
      let digits = match[1];
      if (digits.length === 3) {
        digits = digits
          .split("")
          .map((ch) => ch + ch)
          .join("");
      }
      return parseInt(digits, 16);
    }
    if (text !== "" && Number.isFinite(Number(text))) {
      return helmetHex(Number(text), fallback);
    }
  }
  return fallback;
}

export const HELMET_PATTERN_ORDER = ["stripes", "split", "chevron", "band", "solid"];

export const HELMET_PATTERNS = {
  stripes: {
    id: "stripes",
    label: "STRIPES",
    blurb: "Twin racing stripes over the crown",
  },
  split: {
    id: "split",
    label: "SPLIT",
    blurb: "Two-tone split down the centre line",
  },
  chevron: {
    id: "chevron",
    label: "CHEVRON",
    blurb: "Stacked V chevrons across the visor",
  },
  band: {
    id: "band",
    label: "BAND",
    blurb: "Wide wrap-around band with accent pinstripe",
  },
  solid: {
    id: "solid",
    label: "SOLID",
    blurb: "Clean single-colour shell",
  },
};

export const HELMET_VISOR_ORDER = ["smoke", "gold", "mirror", "blue", "red"];

export const HELMET_VISORS = {
  smoke: {
    id: "smoke",
    label: "SMOKE",
    color: 0x1b1f27,
    css: "#1b1f27",
    blurb: "Dark tinted visor",
  },
  gold: {
    id: "gold",
    label: "GOLD",
    color: 0xd4a017,
    css: "#d4a017",
    blurb: "Reflective gold mirror",
  },
  mirror: {
    id: "mirror",
    label: "MIRROR",
    color: 0x8fa8c8,
    css: "#8fa8c8",
    blurb: "Silver mirror finish",
  },
  blue: {
    id: "blue",
    label: "BLUE",
    color: 0x2f6fd6,
    css: "#2f6fd6",
    blurb: "Cobalt tinted visor",
  },
  red: {
    id: "red",
    label: "RED",
    color: 0xc81f1f,
    css: "#c81f1f",
    blurb: "Race red tint",
  },
};

export const DEFAULT_HELMET = {
  paint: 0xe10600,
  secondary: 0xf4f3ef,
  accent: 0x111317,
  pattern: "stripes",
  visor: "smoke",
};

export function normaliseHelmet(helmet) {
  const source = helmet && typeof helmet === "object" ? helmet : {};
  const pattern = HELMET_PATTERNS[source.pattern] ? source.pattern : "stripes";
  const visor = HELMET_VISORS[source.visor] ? source.visor : "smoke";
  return {
    paint: helmetHex(source.paint, DEFAULT_HELMET.paint),
    secondary: helmetHex(source.secondary, DEFAULT_HELMET.secondary),
    accent: helmetHex(source.accent, DEFAULT_HELMET.accent),
    pattern,
    visor,
  };
}

export function normaliseDriver(driver) {
  const source = driver && typeof driver === "object" ? driver : { name: driver };
  let name = String(source.name ?? "")
    .trim()
    .toUpperCase()
    .slice(0, 14);
  if (!name) name = "YOU";
  let number = 7;
  const rawNumber =
    typeof source.number === "string" ? source.number.trim() : source.number;
  if (rawNumber !== "" && rawNumber !== null && rawNumber !== undefined) {
    const parsed = Number(rawNumber);
    if (Number.isFinite(parsed)) number = Math.round(parsed);
  }
  number = clamp(number, 1, 99);
  return {
    name,
    number,
    helmet: normaliseHelmet(source.helmet),
  };
}

export const DEFAULT_DRIVER = {
  name: "YOU",
  number: 7,
  helmet: { ...DEFAULT_HELMET },
};

export const TEAMS = {
  aurora: {
    id: "aurora",
    name: "AURORA",
    tier: 1,
    color: 0x38bdf8,
    css: "#38bdf8",
    blurb: "Front-running works team. Every upgrade lands first and the board expects titles.",
    objective: { label: "Score 165 points", points: 165 },
    requiredScore: 170,
  },
  kestrel: {
    id: "kestrel",
    name: "KESTREL",
    tier: 1,
    color: 0xf5c518,
    css: "#f5c518",
    blurb: "Precision engineering, a ruthless pit wall and a car that loves fast corners.",
    objective: { label: "Score 146 points", points: 146 },
    requiredScore: 154,
  },
  meridian: {
    id: "meridian",
    name: "MERIDIAN",
    tier: 1,
    color: 0x39d98a,
    css: "#39d98a",
    blurb: "Works powerhouse with the deepest bench and zero patience for mistakes.",
    objective: { label: "Score 128 points", points: 128 },
    requiredScore: 138,
  },
  volt: {
    id: "volt",
    name: "VOLT",
    tier: 1,
    color: 0xff7a1a,
    css: "#ff7a1a",
    blurb: "Electric pace, bold strategy calls and a garage that never stops pushing.",
    objective: { label: "Score 112 points", points: 112 },
    requiredScore: 120,
  },
  halo: {
    id: "halo",
    name: "HALO",
    tier: 2,
    color: 0xa78bfa,
    css: "#a78bfa",
    blurb: "A balanced midfield squad with a growing podium habit.",
    objective: { label: "Score 96 points", points: 96 },
    requiredScore: 100,
  },
  lyra: {
    id: "lyra",
    name: "LYRA",
    tier: 2,
    color: 0xef4444,
    css: "#ef4444",
    blurb: "Loud, fast and unpredictable; the fan favourite with sharp elbows.",
    objective: { label: "Score 80 points", points: 80 },
    requiredScore: 82,
  },
  apex: {
    id: "apex",
    name: "APEX",
    tier: 2,
    color: 0x14b8a6,
    css: "#14b8a6",
    blurb: "Arrive-and-drive outsiders who punch above their weight on any circuit.",
    objective: { label: "Score 66 points", points: 66 },
    requiredScore: 64,
  },
  talon: {
    id: "talon",
    name: "TALON",
    tier: 2,
    color: 0xf472b6,
    css: "#f472b6",
    blurb: "Street-fighting specialists with a keen eye for a bold undercut.",
    objective: { label: "Score 52 points", points: 52 },
    requiredScore: 46,
  },
  orbit: {
    id: "orbit",
    name: "ORBIT",
    tier: 3,
    color: 0x84cc16,
    css: "#84cc16",
    blurb: "Hungry satellite team hunting points and respect in equal measure.",
    objective: { label: "Score 40 points", points: 40 },
    requiredScore: 28,
  },
  vanta: {
    id: "vanta",
    name: "VANTA",
    tier: 3,
    color: 0x6366f1,
    css: "#6366f1",
    blurb: "Dark-horse independent with a tight crew and a nose for a scrap.",
    objective: { label: "Score 28 points", points: 28 },
    requiredScore: 14,
  },
  arrow: {
    id: "arrow",
    name: "ARROW",
    tier: 3,
    color: 0xfde047,
    css: "#fde047",
    blurb: "The underdog entry. Your story starts here with everything to prove.",
    objective: { label: "Score 18 points", points: 18 },
    requiredScore: 0,
  },
};

// Team ladder from the top works teams down to the ARROW underdog entry.
export const TEAM_ORDER = [
  "aurora",
  "kestrel",
  "meridian",
  "volt",
  "halo",
  "lyra",
  "apex",
  "talon",
  "orbit",
  "vanta",
  "arrow",
];

function rival(
  id,
  name,
  fullName,
  number,
  country,
  teamId,
  tier,
  teamColor,
  personality,
  bio,
  rivalry,
  helmet,
  taunt,
  radio
) {
  return {
    id,
    name,
    fullName,
    number,
    country,
    team: TEAMS[teamId].name,
    teamId,
    teamColor,
    tier,
    personality,
    bio,
    rivalry,
    helmet: normaliseHelmet(helmet),
    taunt,
    radio,
  };
}

// Order matches the original rival grid (AURORA through ARROW), which keeps the
// field's names, team colours and pace slots stable while adding identity.
export const RIVAL_DRIVERS = [
  rival(
    "viktor-kovac",
    "V. KOVAC",
    "Viktor Kovac",
    1,
    "CRO",
    "aurora",
    1,
    0x38bdf8,
    "Ice-cold",
    "Defending champion who treats every lap like a qualifying shootout.",
    34,
    { paint: 0x0f172a, secondary: 0x38bdf8, accent: 0xf8fafc, pattern: "stripes", visor: "blue" },
    ["The title stays with AURORA. Enjoy second place.", "I do not race for points. I race for records."],
    ["Kovac has checked out up front.", "That is champion-level pace from AURORA."]
  ),
  rival(
    "ren-tanaka",
    "R. TANAKA",
    "Ren Tanaka",
    16,
    "JPN",
    "kestrel",
    1,
    0xf5c518,
    "Metronome",
    "Smooth, relentless and almost impossible to rattle under pressure.",
    28,
    { paint: 0xf5c518, secondary: 0x111827, accent: 0xfef9c3, pattern: "chevron", visor: "gold" },
    ["Every lap within a tenth. That is the KESTREL way.", "You cannot break a metronome."],
    ["Tanaka is painting identical lap times.", "KESTREL have found another gear."]
  ),
  rival(
    "mathis-duval",
    "M. DUVAL",
    "Mathis Duval",
    4,
    "FRA",
    "meridian",
    1,
    0x39d98a,
    "Showman",
    "Late-braking artist who saves the best move for the final lap.",
    24,
    { paint: 0x052e2b, secondary: 0x39d98a, accent: 0xecfdf5, pattern: "split", visor: "mirror" },
    ["Watch this late lunge. Meridian taught me that.", "Style and speed, chéri. Try to keep up."],
    ["Duval is saving something for the last lap.", "MERIDIAN are turning up the heat."]
  ),
  rival(
    "andre-santos",
    "A. SANTOS",
    "Andre Santos",
    44,
    "BRA",
    "volt",
    1,
    0xff7a1a,
    "Aggressor",
    "Wheels-to-wheels brawler who never lifts in a fifty-fifty.",
    30,
    { paint: 0xff7a1a, secondary: 0x1c1917, accent: 0xfef3c7, pattern: "band", visor: "smoke" },
    ["I do not lift. Ever. Ask anyone.", "VOLT power is going to embarrass you on the straight."],
    ["Santos is not giving an inch.", "VOLT are charging hard."]
  ),
  rival(
    "luca-ferrand",
    "L. FERRAND",
    "Luca Ferrand",
    63,
    "BEL",
    "halo",
    2,
    0xa78bfa,
    "Professor",
    "Reads a race three laps ahead and manages tyres like clockwork.",
    18,
    { paint: 0x2e1065, secondary: 0xa78bfa, accent: 0xede9fe, pattern: "chevron", visor: "mirror" },
    ["I already know how this race ends. I planned it last night.", "Patience is a weapon, my friend."],
    ["Ferrand is managing the tyres beautifully.", "HALO are playing the long game."]
  ),
  rival(
    "emil-novak",
    "E. NOVAK",
    "Emil Novak",
    12,
    "CZE",
    "lyra",
    2,
    0xef4444,
    "Gambler",
    "Loves an early stop and a risky strategy call that either wins or burns.",
    16,
    { paint: 0xef4444, secondary: 0xffffff, accent: 0x111111, pattern: "stripes", visor: "red" },
    ["Box early, gamble big. That is how LYRA rolls.", "Someone has to make this race interesting."],
    ["Novak is rolling the strategy dice.", "LYRA are trying something bold."]
  ),
  rival(
    "kwame-osei",
    "K. OSEI",
    "Kwame Osei",
    23,
    "GHA",
    "apex",
    2,
    0x14b8a6,
    "Enforcer",
    "Built like a lock and defends every inch of tarmac like it is his own.",
    26,
    { paint: 0x14b8a6, secondary: 0x0f172a, accent: 0xccfbf1, pattern: "split", visor: "blue" },
    ["Try going around me. I will show you the grass.", "APEX do not roll over for anyone."],
    ["Osei is making that car as wide as a truck.", "APEX are holding the line."]
  ),
  rival(
    "sofia-marino",
    "S. MARINO",
    "Sofia Marino",
    31,
    "ITA",
    "talon",
    2,
    0xf472b6,
    "Sniper",
    "Quiet on the radio and lethal in the braking zones.",
    14,
    { paint: 0xf472b6, secondary: 0x18181b, accent: 0xfce7f3, pattern: "band", visor: "smoke" },
    ["I will let you think you are ahead. Then I will take it.", "Brake later. Always."],
    ["Marino is lurking in the braking zones.", "TALON are poised to strike."]
  ),
  rival(
    "dennis-lindqvist",
    "D. LINDQVIST",
    "Dennis Lindqvist",
    77,
    "SWE",
    "orbit",
    3,
    0x84cc16,
    "Rookie",
    "Fearless newcomer with raw pace and plenty still to learn.",
    12,
    { paint: 0x84cc16, secondary: 0x1a2e05, accent: 0xf7fee7, pattern: "stripes", visor: "gold" },
    ["No fear, no brakes. Welcome to ORBIT.", "I might be new, but I am not slow."],
    ["Lindqvist is fearless for a rookie.", "ORBIT are punching above their weight."]
  ),
  rival(
    "tomas-alvarez",
    "T. ALVAREZ",
    "Tomas Alvarez",
    9,
    "MEX",
    "vanta",
    3,
    0x6366f1,
    "Veteran",
    "Crafty old hand who turns scraps into points and never panics.",
    20,
    { paint: 0x6366f1, secondary: 0x0f0f1f, accent: 0xe0e7ff, pattern: "chevron", visor: "mirror" },
    ["I have seen a hundred drivers like you. I outlasted them all.", "VANTA fight for every last point."],
    ["Alvarez is squeezing everything out of that car.", "VANTA are in the scrap."]
  ),
  rival(
    "jisoo-park",
    "J. PARK",
    "Jisoo Park",
    27,
    "KOR",
    "arrow",
    3,
    0xfde047,
    "Wildcard",
    "Unpredictable on the limit and seriously quick when it clicks.",
    10,
    { paint: 0xfde047, secondary: 0x111827, accent: 0xffffff, pattern: "solid", visor: "smoke" },
    ["ARROW have nothing to lose and everything to prove.", "Catch me if you can. I am just getting started."],
    ["Park is a wildcard in that ARROW.", "ARROW are scrapping for every place."]
  ),
];

export const RIVAL_BY_ID = Object.fromEntries(RIVAL_DRIVERS.map((driver) => [driver.id, driver]));

// ------------------------------------------------------------- helmet art

function escapeAttr(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function patternSvg(pattern, secondary, accent) {
  if (pattern === "stripes") {
    return (
      `<rect x="21.5" y="14" width="5" height="32" rx="2.5" fill="${secondary}"/>` +
      `<rect x="29.5" y="14" width="5" height="32" rx="2.5" fill="${secondary}"/>` +
      `<rect x="37.5" y="14" width="5" height="32" rx="2.5" fill="${secondary}"/>`
    );
  }
  if (pattern === "split") {
    return `<path d="M32 9 A18 21 0 0 1 32 51 Z" fill="${secondary}"/>`;
  }
  if (pattern === "chevron") {
    return (
      `<path d="M22 22 L32 32 L42 22 L42 30 L32 40 L22 30 Z" fill="${secondary}"/>` +
      `<path d="M24 36 L32 44 L40 36 L40 41 L32 49 L24 41 Z" fill="${accent}"/>`
    );
  }
  if (pattern === "band") {
    return (
      `<rect x="15" y="26" width="34" height="8" fill="${secondary}"/>` +
      `<rect x="17" y="36" width="30" height="2.5" rx="1.25" fill="${accent}"/>`
    );
  }
  return "";
}

// Inline SVG helmet icon. Shapes are bounded inside the dome ellipse and no
// ids or clipPaths are used, so any number of helmets can live on one page.
export function helmetSvg(helmet, opts = {}) {
  const options = typeof opts === "object" && opts ? opts : {};
  const h = normaliseHelmet(helmet);
  const paint = hexToCss(h.paint);
  const secondary = hexToCss(h.secondary);
  const accent = hexToCss(h.accent);
  const visor = HELMET_VISORS[h.visor] ?? HELMET_VISORS.smoke;
  const size = Math.max(12, Math.round(Number(options.size) || 32));
  const label = options.label ?? "Driver helmet";
  const className = options.className ? ` class="${escapeAttr(options.className)}"` : "";
  const aria = options.decorative
    ? ' aria-hidden="true"'
    : ` role="img" aria-label="${escapeAttr(label)}"`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"${className}${aria}>` +
    `<ellipse cx="32" cy="30" rx="21" ry="24" fill="${paint}" stroke="rgba(0,0,0,0.28)" stroke-width="1"/>` +
    patternSvg(h.pattern, secondary, accent) +
    `<path d="M28.6 7.6 Q32 6.6 35.4 7.6 L36 14 Q32 13 28 14 Z" fill="${accent}"/>` +
    `<path d="M12.5 32 C18 27 46 27 51.5 32 L49 39 C40 36 24 36 15 39 Z" fill="${visor.css}" stroke="rgba(0,0,0,0.35)" stroke-width="1"/>` +
    `<path d="M18 31 C24 28.5 40 28.5 46 31" stroke="rgba(255,255,255,0.45)" stroke-width="1.6" fill="none" stroke-linecap="round"/>` +
    `<rect x="29" y="46.5" width="6" height="3" rx="1.5" fill="rgba(0,0,0,0.35)"/>` +
    `</svg>`
  );
}

export function drawHelmetCanvas(g, helmet, cx, cy, size) {
  if (!g) return;
  const h = normaliseHelmet(helmet);
  const paint = hexToCss(h.paint);
  const secondary = hexToCss(h.secondary);
  const accent = hexToCss(h.accent);
  const visor = HELMET_VISORS[h.visor] ?? HELMET_VISORS.smoke;
  const scale = (Number(size) || 64) / 64;
  g.save();
  g.translate(cx - size / 2, cy - size / 2);
  g.scale(scale, scale);

  g.fillStyle = paint;
  g.beginPath();
  g.ellipse(32, 30, 21, 24, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(0,0,0,0.28)";
  g.lineWidth = 1;
  g.stroke();

  if (h.pattern === "stripes") {
    g.fillStyle = secondary;
    g.fillRect(21.5, 14, 5, 32);
    g.fillRect(29.5, 14, 5, 32);
    g.fillRect(37.5, 14, 5, 32);
  } else if (h.pattern === "split") {
    g.fillStyle = secondary;
    g.beginPath();
    g.ellipse(32, 30, 18, 21, 0, -Math.PI / 2, Math.PI / 2, false);
    g.closePath();
    g.fill();
  } else if (h.pattern === "chevron") {
    const chevron = (points, fill) => {
      g.fillStyle = fill;
      g.beginPath();
      points.forEach(([x, y], index) => {
        if (index === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      });
      g.closePath();
      g.fill();
    };
    chevron(
      [
        [22, 22],
        [32, 32],
        [42, 22],
        [42, 30],
        [32, 40],
        [22, 30],
      ],
      secondary
    );
    chevron(
      [
        [24, 36],
        [32, 44],
        [40, 36],
        [40, 41],
        [32, 49],
        [24, 41],
      ],
      accent
    );
  } else if (h.pattern === "band") {
    g.fillStyle = secondary;
    g.fillRect(15, 26, 34, 8);
    g.fillStyle = accent;
    g.fillRect(17, 36, 30, 2.5);
  }

  g.fillStyle = accent;
  g.beginPath();
  g.moveTo(28.6, 7.6);
  g.quadraticCurveTo(32, 6.6, 35.4, 7.6);
  g.lineTo(36, 14);
  g.quadraticCurveTo(32, 13, 28, 14);
  g.closePath();
  g.fill();

  g.fillStyle = visor.css;
  g.beginPath();
  g.moveTo(12.5, 32);
  g.bezierCurveTo(18, 27, 46, 27, 51.5, 32);
  g.lineTo(49, 39);
  g.bezierCurveTo(40, 36, 24, 36, 15, 39);
  g.closePath();
  g.fill();
  g.strokeStyle = "rgba(0,0,0,0.35)";
  g.lineWidth = 1;
  g.stroke();

  g.strokeStyle = "rgba(255,255,255,0.45)";
  g.lineWidth = 1.6;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(18, 31);
  g.bezierCurveTo(24, 28.5, 40, 28.5, 46, 31);
  g.stroke();

  g.fillStyle = "rgba(0,0,0,0.35)";
  g.fillRect(29, 46.5, 6, 3);
  g.restore();
}

// ----------------------------------------------------------- radio voices

export const ENGINEER = {
  id: "engineer",
  name: "MAYA CHEN",
  short: "MAYA",
  role: "RACE ENGINEER",
  team: "TARMAC PIT WALL",
};

const ENGINEER_LINES = {
  lights: [
    "{name}, all systems green. Lights out shortly, target a clean launch.",
    "Formation lap complete. Tyres are ready, {name}. Watch the lights.",
    "Radio check, {name}. We are on the grid. Brakes warm, head in the game.",
  ],
  go: [
    "Lights out and away we go! Clean start, {name}, bring it home.",
    "Go go go! Good launch, keep your nose clean into turn one.",
    "Green flag! Nice getaway. Settle in and manage the rubber.",
  ],
  contact: [
    "Contact! Car is still together, {name}. Check the steering and keep pushing.",
    "A bit of paint exchanged there. Damage looks minor, stay focused.",
    "We touched someone. Keep it pointing straight, we will review after the lap.",
  ],
  wall: [
    "Easy on the barriers! That was a big hit, check the car, {name}.",
    "Wall scrape. Watch the front wing on the next corner.",
    "Keep it off the fence, {name}. We cannot afford another one of those.",
  ],
  offtrack: [
    "Off track there. Watch the marbles on the rejoin.",
    "You ran wide, {name}. Reset, find the rubber, clean lap now.",
    "Track limits! Keep it between the lines, you have got the pace.",
  ],
  lap: [
    "Lap {lap} of {total}: {time}. Good lap, keep building.",
    "That is lap {lap} done. Tyres still look healthy, push when you can.",
    "Lap {lap} in the book. Clean and consistent, {name}.",
  ],
  finalLap: [
    "Final lap, {name}. Everything you have got, leave nothing out there.",
    "Last lap! Bring it home clean, the result is on the table.",
    "One lap to go. Tyres are on the edge, hit your marks.",
  ],
  position: [
    "You are up to {position}. Great move, keep the pressure on.",
    "Position gained, now {position}. Heads down, gap is {gap}.",
    "Nice pass for {position}. Now build the gap and protect the rubber.",
  ],
  wear: [
    "Tyres are at {wear} life. Grip is dropping, bring it home smoothly.",
    "Tyre wear at {wear}. Look after the traction on exit.",
    "Rubber is going off: {wear} left. Be smooth with the inputs.",
  ],
  weather: [
    "Weather update: {weather}. Track conditions are changing, adapt your braking points.",
    "Conditions are {weather}. Watch for standing water and slick patches.",
    "It is {weather} out there. Drive to the grip, not the clock.",
  ],
  finish: [
    "Chequered flag! {position}. Brilliant drive, {name}. Bring it back to parc ferme.",
    "That is the flag. {position} on the board. Excellent work, {name}.",
    "Finish line! {position}, points on the board. We will take that.",
  ],
  retire: [
    "Car is done, {name}. Come back to the garage, we fight again next round.",
    "We have to call it. Damage is terminal. Unlucky, team, we regroup.",
    "Retirement, I am afraid. Bring it in carefully. Strong weekend otherwise.",
  ],
};

function tokenValue(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : fallback;
  }
  const text = String(value).trim();
  if (!text || text === "undefined" || text === "NaN") return fallback;
  return text;
}

function fillTokens(template, tokens) {
  return template
    .replace(/\{(\w+)\}/g, (_, key) => tokenValue(tokens[key], ""))
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .trim();
}

function pickLine(lines, seed) {
  const random = mulberry32(seed);
  return lines[Math.floor(random() * lines.length) % lines.length];
}

export function engineerLine(event, ctx = {}) {
  const c = ctx && typeof ctx === "object" ? ctx : {};
  const templates = ENGINEER_LINES[event] ?? ENGINEER_LINES.lap;
  const lap = tokenValue(c.lap, "1");
  const total = tokenValue(c.total, "3");
  const positionNumber = Number.isFinite(Number(c.position))
    ? Math.max(1, Math.round(Number(c.position)))
    : 1;
  const wearNumber = Number.isFinite(Number(c.wear)) ? Math.round(Number(c.wear)) : null;
  const wear =
    typeof c.wear === "string" && c.wear.trim()
      ? c.wear.trim()
      : wearNumber !== null
        ? `${clamp(wearNumber, 0, 100)}%`
        : "--";
  const tokens = {
    name: tokenValue(c.name, "YOU"),
    lap,
    total,
    time: tokenValue(c.time, "--:--.---"),
    best: tokenValue(c.best, tokenValue(c.time, "--:--.---")),
    position: `P${positionNumber}`,
    pos: `P${positionNumber}`,
    tyre: tokenValue(c.tyre, "MEDIUM"),
    weather: tokenValue(c.weather, "CLEAR"),
    gap: tokenValue(c.gap, "--.---"),
    wear,
    rival: tokenValue(c.rival, "the car ahead"),
    count: tokenValue(c.count, "1"),
  };
  const salt =
    c.salt ?? c.count ?? c.lap ?? c.round ?? 0;
  const seed = hashString(`tarmac.engineer.${event}.${salt}`);
  return fillTokens(pickLine(templates, seed), tokens);
}

const RIVAL_LINES = {
  go: [
    "{name} is on it. Good luck keeping up, {player}.",
    "Lights out! {team} smells blood.",
    "Watch your mirrors, {player}. {name} is coming through.",
  ],
  contact: [
    "Hey! {name} here. That is my piece of tarmac, {player}!",
    "Bit clumsy, {player}. {name} will not forget that.",
    "You want to race dirty? {name} can do that too.",
  ],
  pass: [
    "Fine pass, {player}. {name} is staying with you.",
    "You got me there. {team} will answer on the next straight.",
    "Enjoy the view, {player}. {name} is right behind.",
  ],
  win: [
    "{full} takes it! {team} at the top, told you so.",
    "Chequered flag for {name}. What a drive.",
  ],
  lose: [
    "Not today, {player}. {name} will be back stronger.",
    "Well driven. {name} hates losing, remember that.",
  ],
  finish: [
    "{position} for {name}. {team} will take the points.",
    "Solid haul for {team}. {name} wants more next time.",
  ],
  retire: [
    "Heartbreak for {name}. The car just let go.",
    "That is {name} out. Tough break for {team}.",
  ],
  taunt: [],
  general: [
    "{name} is pushing hard out there.",
    "Keep an eye on {team} this stint.",
  ],
};

export function rivalLine(event, driver, ctx = {}) {
  const c = ctx && typeof ctx === "object" ? ctx : {};
  const d = driver && typeof driver === "object" ? driver : {};
  const fullName = tokenValue(d.fullName ?? d.name, "The rival");
  const shortName = tokenValue(d.name ?? d.fullName, "RIVAL");
  const parts = String(d.fullName ?? d.name ?? "Rival").split(/\s+/);
  const first = parts[0] ?? "Rival";
  const last = parts[parts.length - 1] ?? "Rival";
  let templates = RIVAL_LINES[event];
  if (event === "taunt" && Array.isArray(d.taunt) && d.taunt.length) {
    templates = d.taunt;
  } else if ((event === "radio" || event === "general") && Array.isArray(d.radio) && d.radio.length) {
    templates = d.radio;
  }
  if (!templates || !templates.length) templates = RIVAL_LINES.general;
  const positionNumber = Number.isFinite(Number(c.position))
    ? Math.max(1, Math.round(Number(c.position)))
    : 1;
  const tokens = {
    name: shortName,
    full: fullName,
    first,
    last,
    team: tokenValue(d.team, "THE FIELD"),
    number: tokenValue(d.number, "0"),
    personality: tokenValue(d.personality, "Racer"),
    player: tokenValue(c.player, "YOU"),
    lap: tokenValue(c.lap, "1"),
    position: `P${positionNumber}`,
    pos: `P${positionNumber}`,
    count: tokenValue(c.count, "1"),
  };
  const salt = c.salt ?? c.count ?? c.lap ?? 0;
  const seed = hashString(`tarmac.rival.${event}.${d.id ?? shortName}.${salt}`);
  return fillTokens(pickLine(templates, seed), tokens);
}
