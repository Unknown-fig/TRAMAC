// Seeded daily and weekly challenges. A challenge is a pure function of its
// key (the date or ISO week), so two players who open the same link get the
// same car, circuit and tune without a server.

const DEFAULT_LAYOUTS = [
  "monza",
  "monaco",
  "silverstone",
  "spa",
  "interlagos",
  "melbourne",
  "shanghai",
  "suzuka",
  "bahrain",
  "jeddah",
  "miami",
  "montreal",
  "barcelona",
  "austria",
  "hungaroring",
  "zandvoort",
  "madrid",
  "baku",
  "singapore",
  "austin",
  "mexico",
  "vegas",
  "qatar",
  "abudhabi",
];
const DEFAULT_CARS = [
  "f26",
  "f25",
  "lmdh",
  "supercar",
  "porsche",
  "ferrari",
  "amg",
  "bmw",
  "electricgt",
  "muscle",
  "coupe",
  "omni",
];

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);

export function hashString(text) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad2 = (value) => String(value).padStart(2, "0");

export function dailyKey(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function weeklyKey(date = new Date()) {
  // ISO week number: the week containing the year's first Thursday.
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const year = target.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  return `${year}-W${pad2(week)}`;
}

export function normaliseKey(kind, value) {
  if (kind === "daily") {
    if (value instanceof Date) return dailyKey(value);
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
      return value.trim();
    }
    return dailyKey(new Date());
  }
  if (value instanceof Date) return weeklyKey(value);
  if (typeof value === "string" && /^\d{4}-W\d{1,2}$/.test(value.trim())) {
    const [year, week] = value.trim().split("-W");
    return `${year}-W${pad2(Number(week))}`;
  }
  return weeklyKey(new Date());
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function dateLabelFor(kind, key) {
  if (kind === "weekly") {
    const [year, week] = key.split("-W");
    return `WEEK ${Number(week)} · ${year}`;
  }
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  if (Number.isNaN(date.getTime())) return key;
  return `${WEEKDAYS[date.getDay()]} ${pad2(date.getDate())} ${MONTHS[date.getMonth()]}`;
}

export function describeTune(tune) {
  const pct = (value) => `${Math.round(value * 100)}`;
  return `PWR ${pct(tune.power)} · GRP ${pct(tune.grip)} · BRK ${pct(tune.brakes)} · STR ${pct(tune.steering)}`;
}

export function challengeStorageKey(id) {
  return `tarmac.challenge.${id}`;
}

function pick(random, list) {
  return list[Math.floor(random() * list.length) % list.length];
}

export function challengeFor(kind, value, pools = {}) {
  const layouts = pools.layouts?.length ? pools.layouts : DEFAULT_LAYOUTS;
  const cars = pools.cars?.length ? pools.cars : DEFAULT_CARS;
  const key = normaliseKey(kind, value);
  const seed = hashString(`tarmac.${kind}.${key}`);
  const random = mulberry32(seed);

  const layoutId = pick(random, layouts);
  const carId = pick(random, cars);
  const tune = {
    power: clamp(Math.round((0.92 + random() * 0.16) * 100) / 100, 0.8, 1.3),
    grip: clamp(Math.round((0.92 + random() * 0.16) * 100) / 100, 0.8, 1.3),
    brakes: clamp(Math.round((0.92 + random() * 0.16) * 100) / 100, 0.8, 1.3),
    steering: clamp(Math.round((0.94 + random() * 0.12) * 100) / 100, 0.8, 1.25),
  };
  // Conditions are drawn after the tune so existing challenges keep their
  // layout, car and setup. Wet events fit the matching tyre; dry events pick
  // one of the three slicks at random.
  const weatherRoll = random();
  const weatherId =
    weatherRoll < 0.5
      ? "clear"
      : weatherRoll < 0.72
        ? "overcast"
        : weatherRoll < 0.9
          ? "light_rain"
          : "heavy_rain";
  const tyreRoll = random();
  const tyreId =
    weatherId === "light_rain"
      ? "intermediate"
      : weatherId === "heavy_rain"
        ? "wet"
        : ["soft", "medium", "hard"][Math.floor(tyreRoll * 3) % 3];

  return {
    kind,
    key,
    id: `${kind}-${key}`,
    seed,
    layoutId,
    carId,
    weatherId,
    tyreId,
    tune,
    tuneLabel: describeTune(tune),
    laps: 3,
    title: kind === "daily" ? "DAILY CHALLENGE" : "WEEKLY CHALLENGE",
    short: kind === "daily" ? "DAILY" : "WEEKLY",
    dateLabel: dateLabelFor(kind, key),
  };
}

export function dailyChallenge(pools, date = new Date()) {
  return challengeFor("daily", date, pools);
}

export function weeklyChallenge(pools, date = new Date()) {
  return challengeFor("weekly", date, pools);
}

// `?daily` or `?daily=2026-12-14`, `?weekly` or `?weekly=2026-W51`.
export function challengeFromSearch(search, pools = {}, now = new Date()) {
  let params;
  try {
    params = new URLSearchParams(search ?? "");
  } catch {
    return null;
  }
  if (params.has("daily")) {
    return challengeFor("daily", params.get("daily") || now, pools);
  }
  if (params.has("weekly")) {
    return challengeFor("weekly", params.get("weekly") || now, pools);
  }
  return null;
}

export function sameChallenge(a, b) {
  return Boolean(a && b && a.kind === b.kind && a.key === b.key);
}

export function shareUrlFor(location, challenge) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set(challenge.kind, challenge.key);
  return url.toString();
}
