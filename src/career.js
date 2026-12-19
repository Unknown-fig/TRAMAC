// Career mode state: a 24-round season ladder against the eleven named rival
// drivers, team objectives, rivalries and end-of-season contract offers. Pure
// functions only: storage lives in main.js and every transition returns a new
// state object so the rules can be tested in Node.

import { hashString, mulberry32 } from "./challenge.js";
import {
  DEFAULT_DRIVER,
  DEFAULT_HELMET,
  RIVAL_BY_ID,
  RIVAL_DRIVERS,
  TEAMS,
  TEAM_ORDER,
  normaliseDriver,
  normaliseHelmet,
} from "./characters.js";
import { WEATHERS, TYRES } from "./weather.js";

const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
const asInt = (value, fallback = 0) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.trunc(number);
};

export const CAREER_VERSION = 1;
export const CAREER_STORAGE_KEY = "tarmac.career";
export const DRIVER_STORAGE_KEY = "tarmac.driver";
export const HELMET_STORAGE_KEY = "tarmac.helmet";
export const CAREER_LAPS = 3;

export const POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export function pointsForPosition(position) {
  const index = asInt(position, 0) - 1;
  return index >= 0 && index < POINTS_TABLE.length ? POINTS_TABLE[index] : 0;
}

// Calendar order matches LAYOUTS in track.js so the season visits every real
// circuit in the same order as the garage picker.
export const CALENDAR = [
  { layoutId: "monza", gp: "ITALIAN GP", country: "ITALY", city: "MONZA" },
  { layoutId: "monaco", gp: "MONACO GP", country: "MONACO", city: "MONTE CARLO" },
  { layoutId: "silverstone", gp: "BRITISH GP", country: "UNITED KINGDOM", city: "SILVERSTONE" },
  { layoutId: "spa", gp: "BELGIAN GP", country: "BELGIUM", city: "SPA" },
  { layoutId: "interlagos", gp: "SAO PAULO GP", country: "BRAZIL", city: "SAO PAULO" },
  { layoutId: "melbourne", gp: "AUSTRALIAN GP", country: "AUSTRALIA", city: "MELBOURNE" },
  { layoutId: "shanghai", gp: "CHINESE GP", country: "CHINA", city: "SHANGHAI" },
  { layoutId: "suzuka", gp: "JAPANESE GP", country: "JAPAN", city: "SUZUKA" },
  { layoutId: "bahrain", gp: "BAHRAIN GP", country: "BAHRAIN", city: "SAKHIR" },
  { layoutId: "jeddah", gp: "SAUDI ARABIAN GP", country: "SAUDI ARABIA", city: "JEDDAH" },
  { layoutId: "miami", gp: "MIAMI GP", country: "UNITED STATES", city: "MIAMI" },
  { layoutId: "montreal", gp: "CANADIAN GP", country: "CANADA", city: "MONTREAL" },
  { layoutId: "barcelona", gp: "SPANISH GP", country: "SPAIN", city: "BARCELONA" },
  { layoutId: "austria", gp: "AUSTRIAN GP", country: "AUSTRIA", city: "SPIELBERG" },
  { layoutId: "hungaroring", gp: "HUNGARIAN GP", country: "HUNGARY", city: "BUDAPEST" },
  { layoutId: "zandvoort", gp: "DUTCH GP", country: "NETHERLANDS", city: "ZANDVOORT" },
  { layoutId: "madrid", gp: "MADRID GP", country: "SPAIN", city: "MADRID" },
  { layoutId: "baku", gp: "AZERBAIJAN GP", country: "AZERBAIJAN", city: "BAKU" },
  { layoutId: "singapore", gp: "SINGAPORE GP", country: "SINGAPORE", city: "MARINA BAY" },
  { layoutId: "austin", gp: "UNITED STATES GP", country: "UNITED STATES", city: "AUSTIN" },
  { layoutId: "mexico", gp: "MEXICO CITY GP", country: "MEXICO", city: "MEXICO CITY" },
  { layoutId: "vegas", gp: "LAS VEGAS GP", country: "UNITED STATES", city: "LAS VEGAS" },
  { layoutId: "qatar", gp: "QATAR GP", country: "QATAR", city: "LUSAIL" },
  { layoutId: "abudhabi", gp: "ABU DHABI GP", country: "UNITED ARAB EMIRATES", city: "YAS MARINA" },
];

export const CAREER_ROUND_COUNT = CALENDAR.length;

export function careerRounds(season = 1) {
  const year = Math.max(1, asInt(season, 1));
  return CALENDAR.map((event, index) => {
    const random = mulberry32(
      hashString(`tarmac.career.round.${year}.${event.layoutId}`)
    );
    const weatherRoll = random();
    const tyreRoll = random();
    const weatherId =
      weatherRoll < 0.45
        ? "clear"
        : weatherRoll < 0.73
          ? "overcast"
          : weatherRoll < 0.9
            ? "light_rain"
            : "heavy_rain";
    const tyreId =
      weatherId === "clear"
        ? tyreRoll < 0.45
          ? "soft"
          : "medium"
        : weatherId === "overcast"
          ? "medium"
          : weatherId === "light_rain"
            ? "intermediate"
            : "wet";
    return {
      season: year,
      round: index,
      index,
      number: index + 1,
      layoutId: event.layoutId,
      gp: event.gp,
      name: event.gp,
      country: event.country,
      city: event.city,
      laps: CAREER_LAPS,
      weatherId,
      tyreId,
    };
  });
}

// Season one is the calendar every fresh career starts on, with round one
// seeded to clear skies and medium tyres for an approachable opener.
export const CAREER_ROUNDS = careerRounds(1);

const RIVAL_IDS = RIVAL_DRIVERS.map((driver) => driver.id);

function emptyStanding() {
  return { points: 0, wins: 0, podiums: 0, starts: 0 };
}

function normaliseStandingEntry(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    points: Math.max(0, asInt(source.points, 0)),
    wins: Math.max(0, asInt(source.wins, 0)),
    podiums: Math.max(0, asInt(source.podiums, 0)),
    starts: Math.max(0, asInt(source.starts, 0)),
  };
}

function initialRivalries() {
  const rivalries = {};
  for (const driver of RIVAL_DRIVERS) {
    rivalries[driver.id] = clamp(asInt(driver.rivalry, 0), 0, 100);
  }
  return rivalries;
}

export function createCareer(driver = DEFAULT_DRIVER, teamId = "arrow") {
  const normal = normaliseDriver(driver);
  const standings = { player: emptyStanding() };
  for (const id of RIVAL_IDS) standings[id] = emptyStanding();
  return {
    v: CAREER_VERSION,
    driverName: normal.name,
    teamId: TEAMS[teamId] ? teamId : "arrow",
    season: 1,
    round: 0,
    points: 0,
    wins: 0,
    podiums: 0,
    starts: 0,
    championships: 0,
    standings,
    history: [],
    rivalries: initialRivalries(),
    seasonComplete: false,
    lastSeasonSummary: null,
    offers: [],
    seasons: [],
  };
}

function normaliseOffers(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const offers = [];
  for (const id of raw) {
    if (TEAMS[id] && !seen.has(id)) {
      seen.add(id);
      offers.push(id);
    }
  }
  return offers;
}

function normaliseSummary(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const teamId = TEAMS[source.teamId] ? source.teamId : "arrow";
  const champion =
    source.champion === "player" || RIVAL_BY_ID[source.champion]
      ? source.champion
      : "player";
  return {
    season: Math.max(1, asInt(source.season, 1)),
    teamId,
    driverName: normaliseDriver({ name: source.driverName ?? "YOU" }).name,
    points: Math.max(0, asInt(source.points, 0)),
    position: clamp(asInt(source.position, 12), 1, RIVAL_DRIVERS.length + 1),
    wins: Math.max(0, asInt(source.wins, 0)),
    podiums: Math.max(0, asInt(source.podiums, 0)),
    championships: Math.max(0, asInt(source.championships, 0)),
    champion,
    championName: String(source.championName ?? "YOU").trim().toUpperCase().slice(0, 24) || "YOU",
    championship: Boolean(source.championship),
    objectiveMet: Boolean(source.objectiveMet),
    objectiveLabel:
      String(source.objectiveLabel ?? "").trim().slice(0, 80) ||
      TEAMS[teamId].objective.label,
    objectiveTarget: Math.max(
      0,
      asInt(source.objectiveTarget, TEAMS[teamId].objective.points)
    ),
    rounds: Math.max(0, asInt(source.rounds, CAREER_ROUND_COUNT)),
    offers: normaliseOffers(source.offers),
  };
}

function normaliseHistoryEntry(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const layoutOk = CALENDAR.some((event) => event.layoutId === source.layoutId);
  const bestLap = Number(source.bestLap);
  const time = Number(source.time);
  return {
    season: Math.max(1, asInt(source.season, 1)),
    round: clamp(asInt(source.round, 0), 0, CAREER_ROUND_COUNT - 1),
    layoutId: layoutOk ? source.layoutId : CALENDAR[0].layoutId,
    position: clamp(asInt(source.position, 12), 1, RIVAL_DRIVERS.length + 1),
    points: Math.max(0, asInt(source.points, 0)),
    weatherId: WEATHERS[source.weatherId] ? source.weatherId : "clear",
    tyreId: TYRES[source.tyreId] ? source.tyreId : "medium",
    retired: Boolean(source.retired),
    bestLap: Number.isFinite(bestLap) && bestLap > 0 ? bestLap : null,
    time: Number.isFinite(time) && time > 0 ? time : null,
    teamId: TEAMS[source.teamId] ? source.teamId : "arrow",
  };
}

export function normaliseCareer(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const base = createCareer(
    { name: source.driverName ?? "YOU", number: 7, helmet: DEFAULT_HELMET },
    TEAMS[source.teamId] ? source.teamId : "arrow"
  );
  base.season = Math.max(1, asInt(source.season, 1));
  base.round = clamp(asInt(source.round, 0), 0, CAREER_ROUND_COUNT);
  base.points = Math.max(0, asInt(source.points, 0));
  base.wins = Math.max(0, asInt(source.wins, 0));
  base.podiums = Math.max(0, asInt(source.podiums, 0));
  base.starts = Math.max(0, asInt(source.starts, 0));
  base.championships = Math.max(0, asInt(source.championships, 0));

  const standings =
    source.standings && typeof source.standings === "object" ? source.standings : {};
  base.standings = { player: normaliseStandingEntry(standings.player) };
  for (const id of RIVAL_IDS) {
    base.standings[id] = normaliseStandingEntry(standings[id]);
  }

  base.history = Array.isArray(source.history)
    ? source.history
        .filter((entry) => entry && typeof entry === "object")
        .map(normaliseHistoryEntry)
    : [];

  const rivalries =
    source.rivalries && typeof source.rivalries === "object" ? source.rivalries : {};
  base.rivalries = {};
  for (const driver of RIVAL_DRIVERS) {
    base.rivalries[driver.id] = clamp(
      asInt(rivalries[driver.id], driver.rivalry),
      0,
      100
    );
  }

  base.seasonComplete = Boolean(source.seasonComplete);
  base.lastSeasonSummary =
    source.lastSeasonSummary && typeof source.lastSeasonSummary === "object"
      ? normaliseSummary(source.lastSeasonSummary)
      : null;
  base.offers = normaliseOffers(source.offers);
  base.seasons = Array.isArray(source.seasons)
    ? source.seasons
        .filter((entry) => entry && typeof entry === "object")
        .map(normaliseSummary)
    : [];
  return base;
}

export function decodeCareer(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (Number(parsed.v) !== CAREER_VERSION) return null;
  return normaliseCareer(parsed);
}

export function decodeDriver(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return normaliseDriver(parsed);
}

export function decodeHelmet(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return normaliseHelmet(parsed);
}

export function teamObjective(state) {
  const team = TEAMS[state?.teamId] ?? TEAMS.arrow;
  const target = team.objective.points;
  const points = Math.max(0, asInt(state?.points, 0));
  return {
    teamId: team.id,
    label: team.objective.label,
    points,
    target,
    met: points >= target,
  };
}

// Deterministic race-pace ranking of the eleven rivals for one round: tier
// strength plus a stable per-driver jitter plus round-specific upset noise.
export function formOrder(season = 1, round = 0) {
  const year = Math.max(1, asInt(season, 1));
  const roundIndex = Math.max(0, asInt(round, 0));
  const random = mulberry32(
    hashString(`tarmac.career.form.${year}.${roundIndex}`)
  );
  const tierBase = { 1: 0.955, 2: 0.925, 3: 0.895 };
  const rows = RIVAL_DRIVERS.map((driver, index) => {
    const stable = mulberry32(
      hashString(`tarmac.career.form.driver.${driver.id}`)
    );
    const jitter = (stable() - 0.5) * 0.03;
    const noise = (random() - 0.5) * 0.07;
    return {
      id: driver.id,
      index,
      score: (tierBase[driver.tier] ?? 0.9) + jitter + noise,
    };
  });
  rows.sort((a, b) => b.score - a.score || a.index - b.index);
  return rows.map((row) => row.id);
}

export function rankedStandings(state, playerName) {
  const source = state && typeof state === "object" ? state : {};
  const standings =
    source.standings && typeof source.standings === "object" ? source.standings : {};
  const playerTeam = TEAMS[source.teamId] ?? TEAMS.arrow;
  const entries = [
    {
      id: "player",
      name: normaliseDriver({ name: playerName ?? source.driverName ?? "YOU" }).name,
      team: playerTeam.name,
      teamId: playerTeam.id,
      color: playerTeam.color,
      player: true,
      ...normaliseStandingEntry(standings.player),
    },
    ...RIVAL_DRIVERS.map((driver) => ({
      id: driver.id,
      name: driver.name,
      team: driver.team,
      teamId: driver.teamId,
      color: driver.teamColor,
      player: false,
      ...normaliseStandingEntry(standings[driver.id]),
    })),
  ];
  entries.sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      b.podiums - a.podiums ||
      (a.player ? -1 : b.player ? 1 : 0) ||
      a.id.localeCompare(b.id)
  );
  return entries.map((entry, index) => ({ ...entry, position: index + 1 }));
}

export function contractScore(state) {
  const ranked = rankedStandings(state);
  const position = ranked.find((entry) => entry.player)?.position ?? 12;
  const points = Math.max(0, asInt(state?.points, 0));
  const wins = Math.max(0, asInt(state?.wins, 0));
  const championships = Math.max(0, asInt(state?.championships, 0));
  return points + (13 - position) * 4 + wins * 6 + championships * 15;
}

export function contractOffers(state) {
  if (!state || !state.seasonComplete) return [];
  const score = contractScore(state);
  const current = TEAMS[state.teamId] ? state.teamId : "arrow";
  const offered = new Set([current, "arrow"]);
  for (const id of TEAM_ORDER) {
    if (TEAMS[id].requiredScore <= score) offered.add(id);
  }
  return TEAM_ORDER.filter((id) => offered.has(id));
}

export function recordRound(state, result = {}) {
  if (!state || state.seasonComplete) return state;
  const base = normaliseCareer(state);
  const season = base.season;
  const roundIndex = clamp(base.round, 0, CAREER_ROUND_COUNT - 1);
  const rounds = careerRounds(season);
  const roundInfo = rounds[roundIndex];
  const source = result && typeof result === "object" ? result : {};
  const retired = Boolean(source.retired);
  const requested = Number.isFinite(Number(source.position))
    ? Math.round(Number(source.position))
    : RIVAL_DRIVERS.length + 1;
  const position = clamp(requested, 1, RIVAL_DRIVERS.length + 1);

  // Rivals finish in their seeded form order; the player is inserted at the
  // classified position so every entry scores points for the same race.
  const order = formOrder(season, roundIndex);
  order.splice(clamp(position - 1, 0, order.length), 0, "player");

  const standings = {
    player: normaliseStandingEntry(base.standings.player),
  };
  for (const id of RIVAL_IDS) {
    standings[id] = normaliseStandingEntry(base.standings[id]);
  }

  let earned = 0;
  order.forEach((id, index) => {
    const pos = index + 1;
    const pts = pointsForPosition(pos);
    const entry = standings[id] ?? (standings[id] = emptyStanding());
    entry.starts += 1;
    if (id === "player") {
      earned = retired ? 0 : pts;
      entry.points += earned;
      if (!retired && pos === 1) entry.wins += 1;
      if (!retired && pos <= 3) entry.podiums += 1;
    } else {
      entry.points += pts;
      if (pos === 1) entry.wins += 1;
      if (pos <= 3) entry.podiums += 1;
    }
  });

  const rivalries = { ...base.rivalries };
  const bump = (index, amount) => {
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= RIVAL_DRIVERS.length) return;
    const id = RIVAL_DRIVERS[idx].id;
    rivalries[id] = clamp((rivalries[id] ?? 0) + amount, 0, 100);
  };
  if (Array.isArray(source.contacts)) {
    for (const index of source.contacts) bump(index, 18);
  }
  if (Array.isArray(source.cleanPasses)) {
    for (const index of source.cleanPasses) bump(index, 4);
  }

  const bestLapNumber = Number(source.bestLap);
  const timeNumber = Number(source.time);
  const historyEntry = {
    season,
    round: roundIndex,
    layoutId: roundInfo.layoutId,
    position,
    points: earned,
    weatherId: WEATHERS[source.weatherId] ? source.weatherId : roundInfo.weatherId,
    tyreId: TYRES[source.tyreId] ? source.tyreId : roundInfo.tyreId,
    retired,
    bestLap:
      Number.isFinite(bestLapNumber) && bestLapNumber > 0 ? bestLapNumber : null,
    time: Number.isFinite(timeNumber) && timeNumber > 0 ? timeNumber : null,
    teamId: base.teamId,
  };

  const next = {
    ...base,
    round: roundIndex + 1,
    points: base.points + earned,
    wins: standings.player.wins,
    podiums: standings.player.podiums,
    starts: standings.player.starts,
    standings,
    history: [...base.history, historyEntry],
    rivalries,
  };

  if (next.round >= CAREER_ROUND_COUNT) {
    next.round = CAREER_ROUND_COUNT;
    next.seasonComplete = true;
    const ranked = rankedStandings(next);
    const leader = ranked[0];
    const me = ranked.find((entry) => entry.player);
    const championship = Boolean(leader?.player);
    next.championships = base.championships + (championship ? 1 : 0);
    const objective = teamObjective(next);
    const offers = contractOffers(next);
    next.offers = offers;
    const summary = {
      season,
      teamId: base.teamId,
      driverName: base.driverName,
      points: next.points,
      position: me?.position ?? RIVAL_DRIVERS.length + 1,
      wins: next.wins,
      podiums: next.podiums,
      championships: next.championships,
      champion: leader?.id ?? "player",
      championName: leader?.name ?? base.driverName,
      championship,
      objectiveMet: objective.met,
      objectiveLabel: objective.label,
      objectiveTarget: objective.target,
      rounds: CAREER_ROUND_COUNT,
      offers,
    };
    next.lastSeasonSummary = summary;
    next.seasons = [...base.seasons, summary];
  }
  return next;
}

export function acceptContract(state, teamId) {
  if (!state || !state.seasonComplete || !TEAMS[teamId]) return state;
  const offers = contractOffers(state);
  if (!offers.includes(teamId)) return state;
  const base = normaliseCareer(state);
  const standings = { player: emptyStanding() };
  for (const id of RIVAL_IDS) standings[id] = emptyStanding();
  return {
    ...base,
    teamId,
    season: base.season + 1,
    round: 0,
    points: 0,
    wins: 0,
    podiums: 0,
    starts: 0,
    standings,
    seasonComplete: false,
    lastSeasonSummary: null,
    offers: [],
  };
}
