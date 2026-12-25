import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { launchChromium } from "./browser.mjs";
import {
  applyPageConfig,
  attachErrorCollector,
  startRelay,
  startViteDevServer,
} from "./test-harness.mjs";
import {
  challengeFor,
  challengeFromSearch,
  describeTune,
  shareUrlFor,
} from "../src/challenge.js";
import {
  decodeGhost,
  deltaAtDistance,
  encodeGhost,
  formatDelta,
  medalFor,
  medalTargets,
  nextMedalFor,
  rankStandings,
} from "../src/lap-data.js";
import { createReplayBuffer } from "../src/replay.js";
import { CAR_COLLIDER, obbContact } from "../src/collision.js";
import { DEFAULT_LAYOUT, LAYOUTS } from "../src/track.js";
import {
  DEFAULT_TYRE,
  DEFAULT_WEATHER,
  TYRES,
  TYRE_ORDER,
  WEATHERS,
  WEATHER_ORDER,
  bestTyreGripAtWetness,
  conditionFactors,
  formatWeatherGrip,
  tyreFor,
  tyreGripAtWetness,
  tyreStatus,
  weatherFor,
  weatherWearFactor,
  wearGripFactor,
} from "../src/weather.js";
import {
  ASSIST_KEYS,
  ASSIST_LABELS,
  DEFAULT_REALISM,
  REALISM_ORDER,
  REALISM_PRESETS,
  assistsForPreset,
  encodeAssists,
  encodeRealismPreset,
  presetFor,
} from "../src/assists.js";
import {
  CAR_PROFILES,
  CAR_PROFILE_IDS,
  PROCEDURAL_PROFILE,
  profileFactors,
} from "../src/car-profiles.js";
import {
  DEFAULT_DRIVER,
  DEFAULT_HELMET,
  ENGINEER,
  HELMET_PATTERNS,
  HELMET_PATTERN_ORDER,
  HELMET_VISORS,
  HELMET_VISOR_ORDER,
  RIVAL_BY_ID,
  RIVAL_DRIVERS,
  TEAMS,
  TEAM_ORDER,
  drawHelmetCanvas,
  engineerLine,
  helmetHex,
  helmetSvg,
  hexToCss,
  normaliseDriver,
  normaliseHelmet,
  rivalLine,
} from "../src/characters.js";
import {
  CALENDAR,
  CAREER_LAPS,
  CAREER_ROUND_COUNT,
  CAREER_STORAGE_KEY,
  DRIVER_STORAGE_KEY,
  HELMET_STORAGE_KEY,
  POINTS_TABLE,
  acceptContract,
  careerRounds,
  contractOffers,
  contractScore,
  createCareer,
  decodeCareer,
  decodeDriver,
  decodeHelmet,
  formOrder,
  normaliseCareer,
  pointsForPosition,
  rankedStandings,
  recordRound,
  teamObjective,
} from "../src/career.js";

// ------------------------------------------------- character/career helpers
// The runtime assertions below compare whole DOM/state snapshots against the
// same pure functions the app renders from. These helpers rebuild the expected
// shapes (radio lines, results tables, career hub, helmet pickers) so any drift
// between the UI and the model is reported as a concrete mismatch.

const FINAL_HELMET = {
  paint: 0x00aaff,
  secondary: 0xf4f3ef,
  accent: 0x111317,
  pattern: "chevron",
  visor: "gold",
};
const FINAL_DRIVER = { name: "ACE TURBO", number: 99, helmet: FINAL_HELMET };
const HELMET_EDITED_DRIVER = { name: "YOU", number: 7, helmet: FINAL_HELMET };
const RIVAL_OFFSETS = [24, 20, 16, 12, 8, 4, -4, -8, -12, -16, -20];

// Helmet SVGs are string-built in characters.js with self-closing tags, while
// DOM innerHTML serialises empty SVG elements with explicit closing tags.
// Normalise expected markup to the browser form before deep comparisons.
function domMarkup(markup) {
  return String(markup).replace(
    /<([a-zA-Z][\w:-]*)([^<>]*?)\/>/g,
    "<$1$2></$1>"
  );
}

function fmtTime(seconds) {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

function rgbCss(color) {
  return `rgb(${(color >> 16) & 255}, ${(color >> 8) & 255}, ${color & 255})`;
}

function gapText(time, leader) {
  const gap = time - leader;
  return gap < 60 ? `+${gap.toFixed(3)}` : `+${fmtTime(gap)}`;
}

function deepMismatches(expected, actual, path = "$", out = []) {
  if (out.length >= 8) return out;
  if (expected === null || expected === undefined || actual === null || actual === undefined) {
    if (!Object.is(expected, actual)) {
      out.push(`${path}: expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
    }
    return out;
  }
  if (typeof expected === "number" && typeof actual === "number") {
    const tolerance = 1e-9 * Math.max(1, Math.abs(expected), Math.abs(actual));
    if (
      !Number.isFinite(expected) ||
      !Number.isFinite(actual) ||
      (expected !== actual && Math.abs(expected - actual) > tolerance)
    ) {
      out.push(`${path}: expected ${expected} got ${actual}`);
    }
    return out;
  }
  if (typeof expected !== "object" || typeof actual !== "object") {
    if (!Object.is(expected, actual)) {
      out.push(`${path}: expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
    }
    return out;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      out.push(`${path}: expected array got ${typeof actual}`);
      return out;
    }
    if (expected.length !== actual.length) {
      out.push(`${path}.length: expected ${expected.length} got ${actual.length}`);
    }
    for (let i = 0; i < Math.min(expected.length, actual.length) && out.length < 8; i += 1) {
      deepMismatches(expected[i], actual[i], `${path}[${i}]`, out);
    }
    return out;
  }
  if (Array.isArray(actual)) {
    out.push(`${path}: expected object got array`);
    return out;
  }
  for (const key of Object.keys(expected)) {
    if (out.length >= 8) break;
    if (!(key in actual)) {
      out.push(`${path}.${key}: missing`);
      continue;
    }
    deepMismatches(expected[key], actual[key], `${path}.${key}`, out);
  }
  return out;
}

function checkDeep(name, expected, actual) {
  let ok = false;
  try {
    ok = isDeepStrictEqual(expected, actual);
  } catch {
    ok = false;
  }
  if (!ok) {
    const mismatches = deepMismatches(expected, actual);
    ok = mismatches.length === 0;
    results[name] = ok;
    if (!ok) failures.push(`${name}: ${mismatches.join(" | ")}`);
  } else {
    results[name] = true;
  }
  return ok;
}

function engineerEntry(id, event, ctx = {}) {
  return {
    id,
    kind: "engineer",
    speaker: `${ENGINEER.short} · ${ENGINEER.role}`,
    role: "TEAM",
    text: engineerLine(event, { name: "ACE TURBO", ...ctx }),
  };
}

function rivalEntry(id, event, driver, ctx = {}) {
  return {
    id,
    kind: "rival",
    speaker: `${driver.name} · ${driver.team}`,
    role: "RIVAL",
    text: rivalLine(event, driver, { player: "ACE TURBO", lap: 1, ...ctx }),
    teamCss: TEAMS[driver.teamId]?.css ?? null,
  };
}

function publicRadio(entries) {
  return entries.map((entry) => ({
    id: entry.id,
    kind: entry.kind,
    speaker: entry.speaker,
    role: entry.role,
    text: entry.text,
  }));
}

function expectedFeed(entries) {
  return entries.slice(-3).map((entry) => ({
    cls: `radio-msg ${entry.kind}`,
    style: entry.kind === "rival" && entry.teamCss ? `--team: ${entry.teamCss};` : null,
    head: [entry.speaker, entry.role],
    text: entry.text,
  }));
}

function playerIdentityFor(teamId) {
  if (!teamId) {
    return {
      name: "ACE TURBO",
      team: "TARMAC",
      number: 99,
      color: 0xe10600,
      helmet: FINAL_HELMET,
    };
  }
  const team = TEAMS[teamId] ?? TEAMS.arrow;
  return {
    name: "ACE TURBO",
    team: team.name,
    number: 99,
    color: team.color,
    helmet: FINAL_HELMET,
  };
}

function boardFrom(entries, { elapsed, retired = false, laps, length, player }) {
  const rivals = RIVAL_DRIVERS.map((driver, index) => {
    const entry = entries[index];
    return {
      name: driver.name,
      team: driver.team,
      driverId: driver.id,
      number: driver.number,
      helmet: driver.helmet,
      teamId: driver.teamId,
      color: entry.color,
      player: false,
      retired: false,
      time: entry.finished
        ? entry.finishTime
        : elapsed +
          Math.max(0, laps * length + RIVAL_OFFSETS[index] - entry.distance) /
            Math.max(entry.speed, 20),
      finished: entry.finished,
    };
  });
  const playerEntry = {
    name: player.name,
    team: player.team,
    driverId: "player",
    number: player.number,
    helmet: player.helmet,
    color: player.color,
    player: true,
    retired,
    time: retired ? Number.POSITIVE_INFINITY : elapsed,
    finished: !retired,
  };
  const list = retired
    ? [...rivals.sort((a, b) => a.time - b.time), playerEntry]
    : [...rivals, playerEntry].sort((a, b) => a.time - b.time);
  return list.map((entry, index) => ({ ...entry, position: index + 1 }));
}

function expectedRows(board) {
  return board.map((entry) => {
    const player = Boolean(entry.player);
    const retired = Boolean(entry.retired);
    return {
      cls: `result-row${player ? " player" : ""}${retired ? " retired" : ""}`,
      pos: `P${entry.position}`,
      dot: rgbCss(entry.color ?? 0x888888),
      av: domMarkup(helmetSvg(entry.helmet ?? DEFAULT_HELMET, { size: 24, decorative: true })),
      name: player ? entry.name || "YOU" : entry.name,
      team: player
        ? retired
          ? `${entry.team || "TARMAC"} · RETIRED`
          : entry.team || "TARMAC"
        : entry.team,
      time: retired
        ? "DNF"
        : entry.position === 1
          ? fmtTime(entry.time)
          : gapText(entry.time, board[0]?.time ?? 0),
    };
  });
}

function expectedPodium(board) {
  const podium = (board ?? []).filter((entry) => !entry.retired).slice(0, 3);
  return podium.map((entry) => {
    const player = Boolean(entry.player);
    return {
      cls: `podium-card p${entry.position}${player ? " player" : ""}`,
      style: `--team: ${TEAMS[entry.teamId]?.css ?? hexToCss(entry.color ?? 0x888888)};`,
      pos: `P${entry.position}`,
      av: domMarkup(helmetSvg(entry.helmet ?? DEFAULT_HELMET, { size: 48, decorative: true })),
      name: player ? entry.name || "YOU" : entry.name,
      teamName: player ? entry.team || "TARMAC" : entry.team ?? "",
      time:
        entry.position === 1
          ? fmtTime(entry.time)
          : gapText(entry.time, podium[0].time),
    };
  });
}

function expectedResults({ eyebrow, title, subtitle, stats, board, againLabel, garageLabel }) {
  const podium = expectedPodium(board);
  return {
    eyebrow,
    title,
    subtitle,
    stats,
    rows: expectedRows(board),
    podium,
    podiumHidden: podium.length === 0,
    againLabel,
    garageLabel,
    resultsVisible: true,
    resultsHidden: false,
    shareHidden: false,
  };
}

function expectedDriverPanel(driver, storage = {}) {
  const helmet = driver.helmet;
  const meta = `TARMAC · #${driver.number}`;
  return {
    driver,
    chip: {
      helmet: domMarkup(helmetSvg(helmet, { size: 25, decorative: true })),
      name: driver.name,
      meta,
    },
    stage: {
      helmet: domMarkup(helmetSvg(helmet, { size: 40, decorative: true })),
      name: driver.name,
      meta,
    },
    preview: {
      helmet: domMarkup(helmetSvg(helmet, { size: 78, decorative: true })),
      name: driver.name,
      meta,
    },
    patterns: HELMET_PATTERN_ORDER.map((id) => {
      const active = id === helmet.pattern;
      const pattern = HELMET_PATTERNS[id];
      return {
        id,
        text: pattern.label,
        title: pattern.blurb,
        cls: `helmet-pattern${active ? " active" : ""}`,
        pressed: String(active),
        inner: `${domMarkup(helmetSvg({ ...helmet, pattern: id }, { size: 26, decorative: true }))}<span>${pattern.label}</span>`,
      };
    }),
    visors: HELMET_VISOR_ORDER.map((id) => {
      const active = id === helmet.visor;
      const visor = HELMET_VISORS[id];
      return {
        id,
        text: visor.label,
        title: visor.blurb,
        cls: `helmet-visor${active ? " active" : ""}`,
        pressed: String(active),
        swatch: `--visor: ${visor.css};`,
      };
    }),
    inputs: {
      primary: hexToCss(helmet.paint),
      secondary: hexToCss(helmet.secondary),
      accent: hexToCss(helmet.accent),
      hexPrimary: hexToCss(helmet.paint).toUpperCase(),
      hexSecondary: hexToCss(helmet.secondary).toUpperCase(),
      hexAccent: hexToCss(helmet.accent).toUpperCase(),
      name: driver.name,
      number: String(driver.number),
    },
    storage: {
      driver: storage.driver ?? null,
      helmet: storage.helmet ?? null,
      career: storage.career ?? null,
    },
  };
}

function expectedHub(state, { mode = "TARMAC" } = {}) {
  const team = TEAMS[state.teamId] ?? TEAMS.arrow;
  const objective = teamObjective(state);
  const ranked = rankedStandings(state, "ACE TURBO");
  const me = ranked.find((entry) => entry.player);
  const position = me?.position ?? 12;
  const pct = Math.min(
    100,
    Math.round((objective.points / Math.max(1, objective.target)) * 100)
  );
  const rounds = careerRounds(state.season);
  const offers = contractOffers(state);
  const summary = state.lastSeasonSummary;
  return {
    modalHidden: false,
    profile: {
      span: `SEASON ${state.season} · ${team.name} · #99`,
      name: "ACE TURBO",
      helmet: domMarkup(helmetSvg(FINAL_HELMET, { size: 72, decorative: true })),
    },
    chips: [
      { cls: "career-chip team", text: team.name, team: `--team: ${team.css};` },
      { cls: "career-chip", text: `${state.points} PTS`, team: null },
      { cls: "career-chip", text: `P${position} IN CHAMPIONSHIP`, team: null },
      { cls: "career-chip", text: `${state.wins} WINS`, team: null },
      { cls: "career-chip", text: `${state.podiums} PODIUMS`, team: null },
      { cls: "career-chip", text: `${state.championships} TITLES`, team: null },
    ],
    objective: {
      team: `--team: ${team.css};`,
      head: `${team.name} · TIER ${team.tier}`,
      label: objective.label,
      status: objective.met ? "OBJECTIVE MET" : `${objective.points} / ${objective.target} PTS`,
      met: objective.met,
      width: `${pct}%`,
      note: summary
        ? `Season ${summary.season}: P${summary.position} · ${summary.points} pts · ${summary.wins} wins · ${summary.podiums} podiums.`
        : team.blurb,
    },
    offers: offers.length
      ? {
          buttons: offers.map((id) => {
            const offerTeam = TEAMS[id];
            return {
              id,
              cls: `career-offer${id === state.teamId ? " current" : ""}`,
              team: `--team: ${offerTeam.css};`,
              name: offerTeam.name,
              tier: `TIER ${offerTeam.tier}`,
              blurb: offerTeam.blurb,
              label: offerTeam.objective.label,
              action: id === state.teamId ? "CURRENT TEAM" : "SIGN CONTRACT",
              disabled: false,
            };
          }),
          note: null,
        }
      : {
          buttons: [],
          note: `Complete all ${CAREER_ROUND_COUNT} rounds to open contract talks. ${team.blurb}`,
        },
    standings: ranked.map((entry) => ({
      cls: `career-standing${entry.player ? " player" : ""}`,
      team: `--team: ${TEAMS[entry.teamId]?.css ?? "#888888"};`,
      pos: `P${entry.position}`,
      dot: rgbCss(TEAMS[entry.teamId]?.color ?? 0x888888),
      name: entry.name,
      teamName: entry.team,
      meta: `${entry.wins}W · ${entry.podiums}P`,
      points: String(entry.points),
    })),
    rivalries: RIVAL_DRIVERS.map((driver) => ({
      driver,
      heat: Math.max(0, Math.min(100, Number(state.rivalries?.[driver.id]) || 0)),
    }))
      .sort((a, b) => b.heat - a.heat)
      .slice(0, 6)
      .map(({ driver, heat }) => ({
        cls: "career-rivalry",
        team: `--team: ${TEAMS[driver.teamId]?.css ?? "#888888"};`,
        name: driver.name,
        teamName: driver.team,
        heat: String(heat),
        width: `${heat}%`,
      })),
    calendar: rounds.map((info, index) => {
      const stateClass =
        index < state.round
          ? "done"
          : index === state.round && !state.seasonComplete
            ? "next"
            : "upcoming";
      const history = state.history.find(
        (entry) => entry.season === state.season && entry.round === index
      );
      return {
        cls: `career-round ${stateClass}`,
        no: String(index + 1).padStart(2, "0"),
        gp: info.gp,
        cond: `${weatherFor(info.weatherId).label} · ${tyreFor(info.tyreId).name}`,
        state: history
          ? `${history.retired ? "DNF" : `P${history.position}`} · ${history.points}`
          : stateClass === "next"
            ? "NEXT"
            : "--",
      };
    }),
    startLabel: state.seasonComplete
      ? "SEASON COMPLETE · CHOOSE A TEAM"
      : state.round > 0 && rounds[state.round]
        ? `START ROUND ${state.round + 1} · ${rounds[state.round].gp}`
        : state.season > 1 && rounds[0]
          ? `START SEASON ${state.season} · ${rounds[0].gp}`
          : "START CAREER",
    startDisabled: Boolean(state.seasonComplete),
    chipMeta: `${mode} · #99`,
  };
}

// Browser-side readers. Each is passed straight to page.evaluate, so it must
// stay self-contained (no closures over Node variables).

function readDriverPanel() {
  const t = window.__tarmac;
  const text = (id) => document.getElementById(id)?.textContent ?? "";
  const html = (id) => document.getElementById(id)?.innerHTML ?? "";
  const input = (id) => document.getElementById(id);
  return {
    driver: t.driver,
    chip: {
      helmet: html("driver-chip-helmet"),
      name: text("driver-chip-name"),
      meta: text("driver-chip-meta"),
    },
    stage: {
      helmet: html("stage-driver-helmet"),
      name: text("stage-driver-name"),
      meta: text("stage-driver-meta"),
    },
    preview: {
      helmet: html("helmet-preview"),
      name: text("helmet-preview-name"),
      meta: text("helmet-preview-meta"),
    },
    patterns: Array.from(
      document.querySelectorAll("#helmet-pattern-picker [data-helmet-pattern]")
    ).map((button) => ({
      id: button.dataset.helmetPattern,
      text: button.textContent,
      title: button.title,
      cls: button.className,
      pressed: button.getAttribute("aria-pressed"),
      inner: button.innerHTML,
    })),
    visors: Array.from(
      document.querySelectorAll("#helmet-visor-picker [data-helmet-visor]")
    ).map((button) => ({
      id: button.dataset.helmetVisor,
      text: button.textContent,
      title: button.title,
      cls: button.className,
      pressed: button.getAttribute("aria-pressed"),
      swatch: button.querySelector("i")?.getAttribute("style") ?? null,
    })),
    inputs: {
      primary: input("helmet-primary")?.value ?? "",
      secondary: input("helmet-secondary")?.value ?? "",
      accent: input("helmet-accent")?.value ?? "",
      hexPrimary: text("hex-helmet-primary"),
      hexSecondary: text("hex-helmet-secondary"),
      hexAccent: text("hex-helmet-accent"),
      name: input("driver-name")?.value ?? "",
      number: input("driver-number")?.value ?? "",
    },
    storage: {
      driver: localStorage.getItem("tarmac.driver"),
      helmet: localStorage.getItem("tarmac.helmet"),
      career: localStorage.getItem("tarmac.career"),
    },
  };
}

function readChrome() {
  const text = (id) => document.getElementById(id)?.textContent ?? "";
  const html = (id) => document.getElementById(id)?.innerHTML ?? "";
  const feed = document.getElementById("radio-feed");
  return {
    chipHelmet: html("driver-chip-helmet"),
    chipName: text("driver-chip-name"),
    chipMeta: text("driver-chip-meta"),
    stageHelmet: html("stage-driver-helmet"),
    stageName: text("stage-driver-name"),
    stageMeta: text("stage-driver-meta"),
    modeBadge: text("mode-badge"),
    modeBadgeCls: document.getElementById("mode-badge")?.className ?? "",
    lapTotalHidden: Boolean(document.getElementById("lap-total")?.hidden),
    lapTotal: text("lap-total"),
    positionHidden: Boolean(document.getElementById("position")?.hidden),
    position: text("position"),
    difficultyHidden: Boolean(document.getElementById("difficulty-badge")?.hidden),
    difficulty: text("difficulty-badge"),
    startLabel: text("start-label"),
    startDisabled: Boolean(document.getElementById("start-button")?.disabled),
    feedHidden: feed ? feed.hidden : true,
    feed: feed
      ? Array.from(feed.querySelectorAll(".radio-msg")).map((node) => ({
          cls: node.className,
          style: node.getAttribute("style"),
          head: [
            node.querySelector(".radio-head span")?.textContent ?? "",
            node.querySelector(".radio-head em")?.textContent ?? "",
          ],
          text: node.querySelector(".radio-text")?.textContent ?? "",
        }))
      : [],
    resultsVisible: !document.getElementById("results").hidden,
    modalHidden: Boolean(document.getElementById("career-modal")?.hidden),
  };
}

function readCareerHub() {
  const text = (el) => el?.textContent ?? "";
  const qa = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const profileRoot = document.getElementById("career-profile");
  const copy = profileRoot?.querySelector(".career-profile-copy") ?? null;
  const copyKids = copy ? Array.from(copy.children) : [];
  const objectiveRoot = document.getElementById("career-objective");
  const objHead = objectiveRoot?.querySelector(".career-objective-head") ?? null;
  const objEm = objectiveRoot?.querySelector(".career-objective-head em") ?? null;
  const objNote = objectiveRoot?.querySelector(".career-objective-note") ?? null;
  const offersRoot = document.getElementById("career-offers");
  const hubStart = document.getElementById("career-start");
  return {
    modalHidden: Boolean(document.getElementById("career-modal")?.hidden),
    profile: {
      span: text(copyKids[0]),
      name: text(copyKids[1]),
      helmet: profileRoot?.querySelector(".career-profile-helmet")?.innerHTML ?? "",
    },
    chips: qa(".career-chip", profileRoot ?? document).map((chip) => ({
      cls: chip.className,
      text: text(chip),
      team: chip.getAttribute("style"),
    })),
    objective: {
      team:
        objectiveRoot?.querySelector(".career-objective-card")?.getAttribute("style") ?? null,
      head: text(objHead?.querySelector("b")),
      label: text(objHead?.querySelector("span")),
      status: text(objEm),
      met: Boolean(objEm?.classList.contains("met")),
      width: objectiveRoot?.querySelector(".career-objective-track b")?.style.width ?? "",
      note: text(objNote),
    },
    offers: {
      buttons: qa(".career-offer", offersRoot ?? document).map((button) => ({
        id: button.dataset.careerOffer,
        cls: button.className,
        team: button.getAttribute("style"),
        name: text(button.querySelector(".career-offer-head b")),
        tier: text(button.querySelector(".career-offer-head em")),
        blurb: text(button.querySelector("p")),
        label: text(button.querySelector(".career-offer-foot span")),
        action: text(button.querySelector(".career-offer-foot strong")),
        disabled: Boolean(button.disabled),
      })),
      note:
        offersRoot?.querySelector(".career-objective-note")?.textContent ?? null,
    },
    standings: qa(".career-standing", document).map((row) => ({
      cls: row.className,
      team: row.getAttribute("style"),
      pos: text(row.querySelector(".career-standing-pos")),
      dot: getComputedStyle(row.querySelector(".career-standing-dot")).backgroundColor,
      name: text(row.querySelector(".career-standing-name")),
      teamName: text(row.querySelector(".career-standing-team")),
      meta: text(row.querySelector(".career-standing-meta")),
      points: text(row.querySelector(".career-standing-points")),
    })),
    rivalries: qa(".career-rivalry", document).map((row) => ({
      cls: row.className,
      team: row.getAttribute("style"),
      name: text(row.querySelector(".career-rivalry-name b")),
      teamName: text(row.querySelector(".career-rivalry-name em")),
      heat: text(row.querySelector("strong")),
      width: row.querySelector(".career-rivalry-track i")?.style.width ?? "",
    })),
    calendar: qa(".career-round", document).map((row) => ({
      cls: row.className,
      no: text(row.querySelector(".career-round-no")),
      gp: text(row.querySelector(".career-round-copy b")),
      cond: text(row.querySelector(".career-round-copy em")),
      state: text(row.querySelector(".career-round-state")),
    })),
    startLabel: text(document.getElementById("career-start-label")),
    startDisabled: Boolean(hubStart?.disabled),
    chipMeta: text(document.getElementById("driver-chip-meta")),
  };
}

function readResults() {
  const text = (id) => document.getElementById(id)?.textContent ?? "";
  const results = document.getElementById("results");
  return {
    eyebrow: text("results-eyebrow"),
    title: text("results-title"),
    subtitle: text("results-subtitle"),
    stats: Array.from(document.querySelectorAll("#results-stats .result-stat")).map(
      (stat) => Array.from(stat.children).map((child) => child.textContent)
    ),
    rows: Array.from(document.querySelectorAll("#results-list .result-row")).map((row) => ({
      cls: row.className,
      pos: row.querySelector(".result-pos")?.textContent ?? "",
      dot: getComputedStyle(row.querySelector(".result-dot")).backgroundColor,
      av: row.querySelector(".result-av")?.innerHTML ?? "",
      name: row.querySelector(".result-name b")?.textContent ?? "",
      team: row.querySelector(".result-name em")?.textContent ?? "",
      time: row.querySelector(".result-time")?.textContent ?? "",
    })),
    podium: Array.from(document.querySelectorAll("#results-podium .podium-card")).map(
      (card) => ({
        cls: card.className,
        style: card.getAttribute("style"),
        pos: card.querySelector(".podium-pos")?.textContent ?? "",
        av: card.querySelector(".podium-av")?.innerHTML ?? "",
        name: card.querySelector(".podium-copy b")?.textContent ?? "",
        teamName: card.querySelector(".podium-copy em")?.textContent ?? "",
        time: card.querySelector(".podium-time")?.textContent ?? "",
      })
    ),
    podiumHidden: Boolean(document.getElementById("results-podium")?.hidden),
    againLabel: text("results-again-label"),
    garageLabel: text("results-garage-label"),
    resultsVisible: !results.hidden,
    resultsHidden: results.hidden,
    shareHidden: Boolean(document.getElementById("results-share-row")?.hidden),
  };
}

function readShareCard() {
  const canvas = document.getElementById("share-canvas");
  const g = canvas.getContext("2d");
  const sample = (x0, y0, x1, y1, pred) => {
    let count = 0;
    const data = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    for (let y = 0; y < y1 - y0; y += 1) {
      for (let x = 0; x < x1 - x0; x += 1) {
        const i = (y * (x1 - x0) + x) * 4;
        if (pred(data[i], data[i + 1], data[i + 2])) count += 1;
      }
    }
    return count;
  };
  return {
    modalHidden: Boolean(document.getElementById("share-modal")?.hidden),
    width: canvas.width,
    height: canvas.height,
    driverBand: sample(170, 400, 520, 442, (r, gg, b) => r > 170 && gg > 170 && b > 170),
    helmetCyan: sample(900, 62, 1036, 196, (r, gg, b) => b > 190 && gg > 120 && r < 90),
    visorGold: sample(900, 100, 1040, 160, (r, gg, b) => r > 170 && gg > 110 && b < 90),
    redPanel: sample(1180, 590, 1190, 610, (r, gg, b) => r > 90 && gg < 60 && b < 60),
    note: document.getElementById("share-note").textContent,
    dataLength: canvas.toDataURL("image/png").length,
  };
}

async function reloadPage() {
  await page.goto(baseUrl, { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page
    .waitForFunction(
      () => {
        const status = window.__tarmac?.modelStatus;
        return status && status !== "loading";
      },
      null,
      { timeout: 60000 }
    )
    .catch(() => {});
  await page.waitForTimeout(700);
}

// Drives the full share-card flow for the visible results screen: opens the
// modal, checks the rendered canvas (driver band, cyan helmet, gold visor, red
// panel), downloads the PNG and verifies the filename + status note, then
// closes the modal so the underlying results remain interactive.
async function runShareCheck(name, expectedFilename) {
  await page.click("#results-card-button");
  await page.waitForSelector("#share-modal:not([hidden])");
  await page.waitForTimeout(150);
  const card = await page.evaluate(readShareCard);
  check(
    `${name}Card`,
    card.modalHidden === false &&
      card.width === 1200 &&
      card.height === 630 &&
      card.driverBand > 300 &&
      card.helmetCyan > 1000 &&
      card.visorGold > 300 &&
      card.redPanel >= 100 &&
      card.note === "" &&
      card.dataLength > 5000,
    JSON.stringify(card)
  );
  await page.waitForTimeout(150);
  const downloadPromise = page
    .waitForEvent("download", { timeout: 15000 })
    .catch(() => null);
  await page.click("#share-download");
  const download = await downloadPromise;
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => ({
    note: document.getElementById("share-note").textContent,
    modalHidden: document.getElementById("share-modal").hidden,
  }));
  check(
    `${name}Download`,
    Boolean(download) &&
      download.suggestedFilename() === expectedFilename &&
      after.note === "PNG DOWNLOADED" &&
      after.modalHidden === false,
    JSON.stringify({
      download: Boolean(download),
      suggested: download ? download.suggestedFilename() : null,
      expectedFilename,
      after,
    })
  );
  await page.click("#share-close");
  await page.waitForFunction(
    () => document.getElementById("share-modal").hidden === true,
    null,
    { timeout: 5000 }
  );
}

const failures = [];
const results = {};
let baseUrl = "";
let browser = null;
let context = null;
let page = null;
let viteServer = null;
let relayServer = null;
let collector = null;
let errors = [];
function check(name, value, detail) {
  results[name] = Boolean(value);
  if (!value) failures.push(detail ?? name);
}

// ---------------------------------------------------------------- pure data

const CAR_IDS = [
  "f26",
  "f25",
  "lmdh",
  "bmw",
  "amg",
  "porsche",
  "ferrari",
  "supercar",
  "electricgt",
  "muscle",
  "omni",
  "coupe",
];
// The complete 24-round 2026 calendar in calendar order: the five original
// venues first, then the nineteen added circuits, each normalised to its
// official lap length.
const EXPECTED_LAYOUT_IDS = [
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
const CIRCUIT_SPECS = {
  monza: { length: 5793, surface: "ROAD", spec: "5.793 km · 11 turns · Road" },
  monaco: { length: 3337, surface: "STREET", spec: "3.337 km · 19 turns · Street" },
  silverstone: { length: 5891, surface: "ROAD", spec: "5.891 km · 18 turns · Road" },
  spa: { length: 7004, surface: "ROAD", spec: "7.004 km · 19 turns · Road" },
  interlagos: { length: 4309, surface: "ROAD", spec: "4.309 km · 15 turns · Road" },
  melbourne: { length: 5278, surface: "PARK", spec: "5.278 km · 14 turns · Park" },
  shanghai: { length: 5451, surface: "ROAD", spec: "5.451 km · 16 turns · Road" },
  suzuka: { length: 5807, surface: "ROAD", spec: "5.807 km · 18 turns · Road" },
  bahrain: { length: 5412, surface: "ROAD", spec: "5.412 km · 15 turns · Road" },
  jeddah: { length: 6174, surface: "STREET", spec: "6.174 km · 27 turns · Street" },
  miami: { length: 5412, surface: "ROAD", spec: "5.412 km · 19 turns · Road" },
  montreal: { length: 4361, surface: "PARK", spec: "4.361 km · 14 turns · Park" },
  barcelona: { length: 4657, surface: "ROAD", spec: "4.657 km · 14 turns · Road" },
  austria: { length: 4318, surface: "ROAD", spec: "4.318 km · 10 turns · Road" },
  hungaroring: { length: 4381, surface: "ROAD", spec: "4.381 km · 14 turns · Road" },
  zandvoort: { length: 4259, surface: "ROAD", spec: "4.259 km · 14 turns · Road" },
  madrid: { length: 5474, surface: "ROAD", spec: "5.474 km · 22 turns · Road" },
  baku: { length: 6003, surface: "STREET", spec: "6.003 km · 20 turns · Street" },
  singapore: { length: 4940, surface: "STREET", spec: "4.940 km · 19 turns · Street" },
  austin: { length: 5513, surface: "ROAD", spec: "5.513 km · 20 turns · Road" },
  mexico: { length: 4304, surface: "ROAD", spec: "4.304 km · 17 turns · Road" },
  vegas: { length: 6201, surface: "STREET", spec: "6.201 km · 17 turns · Street" },
  qatar: { length: 5419, surface: "ROAD", spec: "5.419 km · 16 turns · Road" },
  abudhabi: { length: 5281, surface: "ROAD", spec: "5.281 km · 16 turns · Road" },
};
const layoutEntries = Object.entries(LAYOUTS);
const layoutIds = layoutEntries.map(([id]) => id);
const expectedOrder = EXPECTED_LAYOUT_IDS.join(",");
const layoutGeometry = layoutEntries.map(([id, layout]) => {
  const N = layout.segments;
  const pts = [];
  for (let i = 0; i < N; i += 1) pts.push(layout.pathAt(i / N));
  let length = 0;
  let minSegment = Infinity;
  let maxSegment = 0;
  for (let i = 0; i < N; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % N];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    length += d;
    minSegment = Math.min(minSegment, d);
    maxSegment = Math.max(maxSegment, d);
  }
  // createTrack() derives each tangent from the two neighbouring samples, so a
  // run of duplicate samples (zero-length segments) yields a zero tangent and
  // collapses anything offset from that normal onto the racing line.
  let minTangent = Infinity;
  for (let i = 0; i < N; i += 1) {
    const prev = pts[(i - 1 + N) % N];
    const next = pts[(i + 1) % N];
    minTangent = Math.min(minTangent, Math.hypot(next.x - prev.x, next.z - prev.z));
  }
  const gap = Math.ceil(N * 0.12);
  let minSep = Infinity;
  for (let i = 0; i < N; i += 1) {
    for (let j = i + gap; j < N; j += 1) {
      if (N - (j - i) < gap) continue;
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
      if (d < minSep) minSep = d;
    }
  }
  let minRadius = Infinity;
  for (let i = 0; i < N; i += 1) {
    const a = pts[(i - 3 + N) % N];
    const b = pts[i];
    const c = pts[(i + 3) % N];
    const ab = Math.hypot(b.x - a.x, b.z - a.z);
    const bc = Math.hypot(c.x - b.x, c.z - b.z);
    const ca = Math.hypot(a.x - c.x, a.z - c.z);
    const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    const radius = cross > 1e-9 ? (ab * bc * ca) / (2 * cross) : Infinity;
    if (radius < minRadius) minRadius = radius;
  }
  const p0 = layout.pathAt(0);
  const p1 = layout.pathAt(1);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 64; i += 1) {
    const y = layout.elevationAt(i / 64);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return {
    id,
    length,
    closed: Math.hypot(p1.x - p0.x, p1.z - p0.z),
    minSep,
    minRadius,
    elevationRange: maxY - minY,
    minSegment,
    maxSegment,
    minTangent,
  };
});

// Trackside furniture (barriers, pit wall, tyre walls, ad boards, gantry and
// bridge posts, flags, marshal huts, pit building, timing tower, grandstands,
// pit lane) is placed by offsetting from one segment's normal. On a winding
// lap that point can land on another part of the road, so audit every
// structure against the whole centreline. Mirrors createTrack()'s geometry
// math in pure Node; before the arc-length fix collapsed grandstands sat on
// the racing line at the start of several circuits.
function tracksideIssues(layout) {
  const HALF = 7;
  const BARRIER = HALF + 4.4;
  const N = layout.segments;
  const points = [];
  const tangents = [];
  for (let i = 0; i < N; i += 1) {
    const path = layout.pathAt(i / N);
    points.push({ x: path.x, z: path.z });
  }
  for (let i = 0; i < N; i += 1) {
    const prev = points[(i - 1 + N) % N];
    const next = points[(i + 1) % N];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    tangents.push({ x: dx / len, z: dz / len });
  }
  const cum = new Float32Array(N + 1);
  for (let i = 0; i < N; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % N];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const length = cum[N];
  const pitSide = layout.pitSide ?? -1;
  const standsSide = -pitSide;
  const ringPoint = (i, offset) => {
    const idx = ((i % N) + N) % N;
    const p = points[idx];
    const t = tangents[idx];
    return { x: p.x + t.z * offset, z: p.z - t.x * offset };
  };
  const nearest = (x, z) => {
    let best = Infinity;
    let bi = 0;
    let bt = 0;
    for (let i = 0; i < N; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % N];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const t = Math.max(
        0,
        Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz || 1))
      );
      const dx = x - (a.x + abx * t);
      const dz = z - (a.z + abz * t);
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        bi = i;
        bt = t;
      }
    }
    return { index: bi, distance: Math.sqrt(best), s: cum[bi] + bt * (cum[bi + 1] - cum[bi]) };
  };
  const sdist = (s1, s2) => {
    const d = Math.abs(s1 - s2) % length;
    return Math.min(d, length - d);
  };
  // Nearest road point that is not the stretch that owns the structure.
  const roadHit = (x, z, ownerS, exclude) => {
    const hit = nearest(x, z);
    return sdist(hit.s, ownerS) < exclude ? null : hit;
  };
  const circularDistance = (a, b) => {
    const d = Math.abs(a - b) % N;
    return Math.min(d, N - d);
  };
  const issues = [];
  const pitSegments = 200 / (length / N);
  const pitI1 = Math.round(pitSegments * 0.47);
  const pitI0 = -Math.round(pitSegments * 0.53);

  // Offset ring walls: sample four extra points along every segment.
  const checkWall = (label, i0, i1, off) => {
    let worst = null;
    for (let i = i0; i <= i1; i += 1) {
      const a = ringPoint(i, off);
      const b = ringPoint(i + 1, off);
      const ownerS = cum[((i % N) + N) % N];
      for (let k = 0; k <= 4; k += 1) {
        const f = k / 4;
        const hit = roadHit(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, ownerS, 25);
        if (hit && hit.distance < HALF + 0.5 && (!worst || hit.distance < worst.distance)) {
          worst = { i, distance: hit.distance, index: hit.index };
        }
      }
    }
    if (worst) {
      issues.push(
        `${label}: road hit at seg ${worst.i} (${worst.distance.toFixed(1)} m, idx ${worst.index})`
      );
    }
  };
  for (const side of [-1, 1]) {
    if (side !== pitSide) checkWall(`barrier side ${side}`, 0, N, side * BARRIER);
    else checkWall(`barrier pit gap ${side}`, pitI1, N + pitI0, side * BARRIER);
  }
  checkWall("pitWall", pitI0, pitI1, pitSide * (HALF + 2.7));
  const zone = (from, to) => [Math.round(N * from), Math.round(N * to)];
  const tyreZones = [
    [...zone(0.061, 0.096), 1],
    [...zone(0.271, 0.307), -1],
    [...zone(0.425, 0.457), 1],
    [...zone(0.589, 0.621), -1],
    [...zone(0.768, 0.798), 1],
    [...zone(0.902, 0.93), -1],
  ];
  for (const [a, b, side] of tyreZones) {
    checkWall(`tyreWall ${a}-${b} side ${side}`, a, b, side * (HALF + 2.6));
  }

  // Ad boards: 5.8 m wide x 0.14 m thick, centred on the barrier top.
  const adStep = Math.max(18, Math.round(N * 0.0464));
  for (let i = 3; i < N; i += adStep) {
    for (const side of [-1, 1]) {
      if (side === pitSide && (i < pitI1 || i > N + pitI0)) continue;
      const p = ringPoint(i, side * (BARRIER + 0.3));
      const nx = tangents[i].z;
      const nz = -tangents[i].x;
      let hitWorst = null;
      for (const along of [-2.9, 0, 2.9]) {
        for (const thick of [-0.07, 0.07]) {
          const hit = roadHit(
            p.x + tangents[i].x * along + nx * thick,
            p.z + tangents[i].z * along + nz * thick,
            cum[i],
            15
          );
          if (hit && hit.distance < HALF + 0.2 && (!hitWorst || hit.distance < hitWorst.distance)) {
            hitWorst = hit;
          }
        }
      }
      if (hitWorst) {
        issues.push(
          `adBoard seg ${i} side ${side}: ${hitWorst.distance.toFixed(1)} m from road (idx ${hitWorst.index})`
        );
      }
    }
  }

  // Start gantry posts, sponsor bridge posts and start-line flag poles.
  const postHit = (label, x, z, ownerS, radius) => {
    const hit = roadHit(x, z, ownerS, 15);
    if (hit && hit.distance < HALF - radius) {
      issues.push(`${label}: ${hit.distance.toFixed(1)} m from road (idx ${hit.index})`);
    }
  };
  const bridgeIndex = Math.round(N * 0.414);
  for (const side of [-1, 1]) {
    const gantry = ringPoint(0, side * (HALF + 1.3));
    postHit(`gantry post side ${side}`, gantry.x, gantry.z, cum[0], 0);
    const bridge = ringPoint(bridgeIndex, side * (HALF + 4.9));
    postHit(`bridge post side ${side}`, bridge.x, bridge.z, cum[bridgeIndex], 0);
    const flag = ringPoint(6, side * (HALF + 6.2));
    postHit(`start flag side ${side}`, flag.x, flag.z, cum[6], 0);
  }

  // Marshal huts (2.0 x 2.2 m) placed just outside the barrier.
  const grandstandDefs = [
    { index: Math.round(N * 0.0214), rows: 6, lengthZ: 74, offset: 9 },
    { index: Math.round(N * 0.3821), rows: 4, lengthZ: 46, offset: 9 },
    { index: Math.round(N * 0.9018), rows: 5, lengthZ: 56, offset: 10 },
  ];
  const nearGrandstand = (i, radius) =>
    grandstandDefs.some((stand) => circularDistance(i, stand.index) < radius);
  const marshalStart = Math.round(N * 0.079);
  const marshalStep = Math.max(30, Math.round(N * 0.093));
  for (let i = marshalStart; i < N; i += marshalStep) {
    for (const side of [-1, 1]) {
      if (side === pitSide && (i < pitI1 + 8 || i > N + pitI0 - 8)) continue;
      if (side === standsSide && nearGrandstand(i, Math.round(N * 0.045))) continue;
      const p = ringPoint(i, side * (BARRIER + 3.2));
      const hit = roadHit(p.x, p.z, cum[i], 15);
      if (hit && hit.distance < HALF + 1.2) {
        issues.push(`marshal hut seg ${i} side ${side}: ${hit.distance.toFixed(1)} m (idx ${hit.index})`);
      }
    }
  }

  // Pit lane ribbon edges must not run across another stretch of road.
  let pitWorst = null;
  for (let i = pitI0; i <= pitI1; i += 1) {
    for (const off of [HALF + 3.4, HALF + 11.5]) {
      const p = ringPoint(i, pitSide * off);
      const hit = roadHit(p.x, p.z, cum[((i % N) + N) % N], 25);
      if (hit && hit.distance < HALF && (!pitWorst || hit.distance < pitWorst.distance)) {
        pitWorst = { i, off, ...hit };
      }
    }
  }
  if (pitWorst) {
    issues.push(
      `pit lane ribbon seg ${pitWorst.i} off ${pitWorst.off}: ${pitWorst.distance.toFixed(1)} m from road (idx ${pitWorst.index})`
    );
  }

  // Rotated rectangle footprint: sample a grid and return the closest point to
  // a non-owner stretch of road.
  const footprintWorst = (cx, cz, ry, x0, x1, z0, z1, ownerS, exclude) => {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    let worst = null;
    for (let a = 0; a <= 12; a += 1) {
      for (let b = 0; b <= 16; b += 1) {
        const lx = x0 + ((x1 - x0) * a) / 12;
        const lz = z0 + ((z1 - z0) * b) / 16;
        const hit = roadHit(cx + lx * c + lz * s, cz - lx * s + lz * c, ownerS, exclude);
        if (hit && (!worst || hit.distance < worst.distance)) {
          worst = { distance: hit.distance, index: hit.index };
        }
      }
    }
    return worst;
  };

  // Pit building (74 x 10 m shell), roof overhang and timing tower.
  const startHeading = Math.atan2(tangents[0].x, tangents[0].z);
  const pitCentre = ringPoint(0, pitSide * (HALF + 20));
  const pitRy = startHeading + (pitSide === 1 ? Math.PI : 0);
  const shell = footprintWorst(pitCentre.x, pitCentre.z, pitRy, -10.8, 0.8, -38, 38, 0, 0);
  if (shell && shell.distance < HALF + 1) {
    issues.push(`pit building: ${shell.distance.toFixed(1)} m from road (idx ${shell.index})`);
  }
  const tower = footprintWorst(pitCentre.x, pitCentre.z, pitRy, -9.5, -2.5, 18.5, 29.5, 0, 0);
  if (tower && tower.distance < HALF + 1) {
    issues.push(`timing tower: ${tower.distance.toFixed(1)} m from road (idx ${tower.index})`);
  }

  // Grandstands: tiers plus roof, checked against every non-owner stretch.
  for (const st of grandstandDefs) {
    const sp = ringPoint(st.index, standsSide * (HALF + st.offset));
    const sry = Math.atan2(tangents[st.index].x, tangents[st.index].z) + (standsSide === 1 ? 0 : Math.PI);
    const c = Math.cos(sry);
    const s = Math.sin(sry);
    const x0 = -1.3;
    const x1 = 1.5 + st.rows * 2.6 + 1.3;
    const z0 = -(st.lengthZ + 2) / 2;
    const z1 = (st.lengthZ + 2) / 2;
    let worst = null;
    for (let a = 0; a <= 16; a += 1) {
      for (let b = 0; b <= 24; b += 1) {
        const lx = x0 + ((x1 - x0) * a) / 16;
        const lz = z0 + ((z1 - z0) * b) / 24;
        const hit = nearest(sp.x + lx * c + lz * s, sp.z - lx * s + lz * c);
        if (hit.distance < HALF + 1 && sdist(hit.s, cum[st.index]) > 20) {
          if (!worst || hit.distance < worst.distance) worst = hit;
        }
      }
    }
    if (worst) {
      issues.push(
        `grandstand seg ${st.index}: ${worst.distance.toFixed(1)} m from road at idx ${worst.index}`
      );
    }
  }

  return issues;
}
const layoutTrackside = layoutEntries.map(([id, layout]) => ({
  id,
  issues: tracksideIssues(layout),
}));
check(
  "circuits",
  DEFAULT_LAYOUT === "monza" &&
    layoutIds.join(",") === expectedOrder &&
    layoutEntries.length === 24 &&
    Object.keys(CIRCUIT_SPECS).length === 24 &&
    layoutEntries.every(([id, layout]) => {
      const spec = CIRCUIT_SPECS[id];
      return (
        Boolean(spec) &&
        layout.id === id &&
        layout.length === spec.length &&
        layout.surface === spec.surface &&
        layout.spec === spec.spec &&
        layout.spec.includes(`${(spec.length / 1000).toFixed(3)} km`) &&
        layout.spec.toLowerCase().includes(spec.surface.toLowerCase()) &&
        layout.name.length >= 3 &&
        layout.label.length >= 6 &&
        /^[A-Z]{3,6}$/.test(layout.abbr) &&
        [1, -1].includes(layout.pitSide)
      );
    }) &&
    layoutEntries.filter(([, layout]) => layout.surface === "ROAD").length === 17 &&
    layoutEntries.filter(([, layout]) => layout.surface === "STREET").length === 5 &&
    layoutEntries.filter(([, layout]) => layout.surface === "PARK").length === 2 &&
    new Set(layoutEntries.map(([, layout]) => layout.abbr)).size === 24 &&
    new Set(layoutEntries.map(([, layout]) => layout.name)).size === 24 &&
    layoutGeometry.every(
      (g) =>
        // The raw sketch chords sit at most 0.04% under the official length
        // (they are straight segments sampled off the smooth curve);
        // createTrack() rescales them to the exact official distance, which
        // the browser sweep asserts.
        Math.abs(g.length - CIRCUIT_SPECS[g.id].length) / CIRCUIT_SPECS[g.id].length < 0.0005 &&
        g.closed < 0.01 &&
        // Arc-length sampling must be uniform: no duplicate samples, no
        // collapsed tangents (both were zero on runs of up to ~190 segments).
        g.minSegment > 0.5 * (g.length / LAYOUTS[g.id].segments) &&
        g.maxSegment / g.minSegment < 1.5 &&
        g.minTangent > 1 &&
        // Shanghai's inner spiral brings two sections to ~125 m, still eight
        // times the road + gravel + barrier envelope.
        g.minSep > 110 &&
        g.minRadius > 20
    ) &&
    layoutGeometry.find((g) => g.id === "spa").elevationRange > 25 &&
    layoutGeometry.find((g) => g.id === "monza").elevationRange < 10 &&
    layoutGeometry.find((g) => g.id === "austria").elevationRange > 25
);
check(
  "tracksideClearance",
  layoutTrackside.every((entry) => entry.issues.length === 0),
  `tracksideClearance: ${JSON.stringify(layoutTrackside.filter((entry) => entry.issues.length))}`
);

// ------------------------------------------------------ weather and tyres
// Clear + medium on fresh tyres is the neutral baseline: every multiplier is
// exactly 1 so a fresh profile handles identically to its tuned stats.
const clearMedium = conditionFactors("clear", "medium", 0);
check(
  "weatherDefaults",
  DEFAULT_WEATHER === "clear" &&
    DEFAULT_TYRE === "medium" &&
    WEATHER_ORDER.join(",") === "clear,overcast,light_rain,heavy_rain" &&
    TYRE_ORDER.join(",") === "soft,medium,hard,intermediate,wet" &&
    WEATHER_ORDER.every(
      (id) =>
        WEATHERS[id].id === id &&
        WEATHERS[id].label === WEATHERS[id].label.toUpperCase() &&
        WEATHERS[id].detail.length > 20
    ) &&
    TYRE_ORDER.every(
      (id) =>
        TYRES[id].id === id &&
        TYRES[id].name === TYRES[id].name.toUpperCase() &&
        /^#[0-9a-f]{6}$/i.test(TYRES[id].color) &&
        TYRES[id].detail.length > 20
    ) &&
    weatherFor("nope").id === "clear" &&
    tyreFor("nope").id === "medium" &&
    clearMedium.grip === 1 &&
    clearMedium.power === 1 &&
    clearMedium.brakes === 1 &&
    clearMedium.steering === 1 &&
    Math.abs(clearMedium.gripRatio - 1 / 1.06) < 1e-12 &&
    Math.abs(clearMedium.wearPerLap - 1 / 3) < 1e-12 &&
    formatWeatherGrip(clearMedium.grip) === "100%" &&
    formatWeatherGrip(0.852) === "85%" &&
    formatWeatherGrip(0.936) === "94%"
);
const WEATHER_STEPS = [
  { id: "clear", wetness: 0, rain: 0, gripScale: 1, rivalPace: 1 },
  { id: "overcast", wetness: 0.08, rain: 0, gripScale: 0.985, rivalPace: 0.992 },
  { id: "light_rain", wetness: 0.55, rain: 0.45, gripScale: 0.9, rivalPace: 0.945 },
  { id: "heavy_rain", wetness: 0.95, rain: 1, gripScale: 0.8, rivalPace: 0.88 },
];
check(
  "weatherModel",
  WEATHER_STEPS.every((step, i) => {
    const w = WEATHERS[step.id];
    if (
      w.wetness !== step.wetness ||
      w.rain !== step.rain ||
      w.gripScale !== step.gripScale ||
      w.rivalPace !== step.rivalPace
    ) {
      return false;
    }
    if (i === 0) return true;
    const prev = WEATHERS[WEATHER_STEPS[i - 1].id];
    return (
      w.powerScale <= prev.powerScale &&
      w.brakeScale <= prev.brakeScale &&
      w.steerScale <= prev.steerScale &&
      w.palette.sunIntensity < prev.palette.sunIntensity &&
      w.palette.exposure <= prev.palette.exposure &&
      w.palette.fogNear < prev.palette.fogNear &&
      w.palette.fogFar < prev.palette.fogFar
    );
  }) &&
    WEATHERS.light_rain.powerScale < WEATHERS.clear.powerScale &&
    WEATHERS.heavy_rain.brakeScale < WEATHERS.light_rain.brakeScale
);
// Wet-weather tyres peak at their design wetness; slicks fade smoothly.
const bestTyreAt = (wetness) =>
  TYRE_ORDER.slice().sort(
    (a, b) => tyreGripAtWetness(b, wetness) - tyreGripAtWetness(a, wetness)
  )[0];
check(
  "tyreWetCurves",
  bestTyreAt(WEATHERS.clear.wetness) === "soft" &&
    bestTyreAt(WEATHERS.overcast.wetness) === "soft" &&
    bestTyreAt(WEATHERS.light_rain.wetness) === "intermediate" &&
    bestTyreAt(WEATHERS.heavy_rain.wetness) === "wet" &&
    Math.abs(tyreGripAtWetness("intermediate", 0.55) - TYRES.intermediate.peakGrip) < 1e-12 &&
    Math.abs(tyreGripAtWetness("wet", 0.9) - TYRES.wet.peakGrip) < 1e-12 &&
    Math.abs(bestTyreGripAtWetness(0.55) - 1.04) < 1e-12 &&
    Math.abs(bestTyreGripAtWetness(0.95) - 1.065) < 1e-12 &&
    tyreGripAtWetness("soft", 0) > tyreGripAtWetness("medium", 0) &&
    tyreGripAtWetness("medium", 0) > tyreGripAtWetness("hard", 0) &&
    tyreGripAtWetness("soft", 0.95) < 0.5 &&
    tyreGripAtWetness("intermediate", 0.95) < tyreGripAtWetness("wet", 0.95) &&
    tyreGripAtWetness("intermediate", 0) < tyreGripAtWetness("hard", 0)
);
check(
  "tyreStatus",
  tyreStatus("soft", "clear").label === "OPTIMAL" &&
    tyreStatus("soft", "clear").tone === "optimal" &&
    tyreStatus("medium", "clear").label === "MATCHED" &&
    tyreStatus("medium", "clear").tone === "matched" &&
    tyreStatus("hard", "clear").label === "MATCHED" &&
    tyreStatus("intermediate", "clear").label === "OFF PACE" &&
    tyreStatus("intermediate", "clear").tone === "warn" &&
    tyreStatus("wet", "clear").label === "WRONG TYRE" &&
    tyreStatus("wet", "clear").tone === "bad" &&
    tyreStatus("intermediate", "overcast").label === "OFF PACE" &&
    tyreStatus("wet", "overcast").label === "WRONG TYRE" &&
    tyreStatus("soft", "light_rain").label === "OFF PACE" &&
    tyreStatus("medium", "light_rain").label === "WRONG TYRE" &&
    tyreStatus("hard", "light_rain").label === "WRONG TYRE" &&
    tyreStatus("intermediate", "light_rain").label === "OPTIMAL" &&
    tyreStatus("wet", "light_rain").label === "MATCHED" &&
    tyreStatus("soft", "heavy_rain").label === "WRONG TYRE" &&
    tyreStatus("medium", "heavy_rain").label === "WRONG TYRE" &&
    tyreStatus("hard", "heavy_rain").label === "WRONG TYRE" &&
    tyreStatus("intermediate", "heavy_rain").label === "OFF PACE" &&
    tyreStatus("wet", "heavy_rain").label === "OPTIMAL"
);
const heavyWet = conditionFactors("heavy_rain", "wet", 0);
const lightInter = conditionFactors("light_rain", "intermediate", 0);
const heavySoft = conditionFactors("heavy_rain", "soft", 0);
const clearSoft = conditionFactors("clear", "soft", 0);
const clearHard = conditionFactors("clear", "hard", 0);
check(
  "conditionFactors",
  Math.abs(heavyWet.grip - 0.852) < 1e-12 &&
    Math.abs(heavyWet.power - 0.816) < 1e-12 &&
    Math.abs(heavyWet.brakes - 0.74) < 1e-12 &&
    Math.abs(heavyWet.steering - 0.93) < 1e-12 &&
    heavyWet.gripRatio === 1 &&
    Math.abs(heavyWet.wearPerLap - 0.9 / 2.6) < 1e-12 &&
    Math.abs(lightInter.grip - 0.936) < 1e-12 &&
    Math.abs(lightInter.power - 0.9021) < 1e-12 &&
    Math.abs(lightInter.brakes - 0.86) < 1e-12 &&
    Math.abs(lightInter.steering - 0.97) < 1e-12 &&
    lightInter.gripRatio === 1 &&
    Math.abs(lightInter.wearPerLap - 1 / 2.4) < 1e-12 &&
    // A slick in standing water loses most of its grip and spins up / locks up.
    Math.abs(heavySoft.gripRatio - 0.462832) < 1e-5 &&
    Math.abs(heavySoft.grip - 0.394333) < 1e-5 &&
    Math.abs(heavySoft.power - 0.450073) < 1e-5 &&
    Math.abs(heavySoft.brakes - 0.448846) < 1e-5 &&
    Math.abs(clearSoft.grip - 1.06) < 1e-12 &&
    Math.abs(clearSoft.power - 1.02) < 1e-12 &&
    clearSoft.gripRatio === 1 &&
    Math.abs(clearSoft.wearPerLap - 1 / 1.8) < 1e-12 &&
    Math.abs(clearHard.grip - 0.965) < 1e-12 &&
    Math.abs(clearHard.power - 0.995) < 1e-12 &&
    Math.abs(clearHard.wearPerLap - 1 / 4.8) < 1e-12 &&
    // Wear trims grip only, in a curve that steepens past 60%.
    Math.abs(conditionFactors("clear", "medium", 0.5).grip - 0.92) < 1e-12 &&
    conditionFactors("clear", "medium", 0.5).power === 1 &&
    Math.abs(conditionFactors("clear", "medium", 0.9).grip - 0.82144) < 1e-12
);
check(
  "tyreWearModel",
  wearGripFactor("medium", 0) === 1 &&
    Math.abs(wearGripFactor("soft", 1) - 0.736) < 1e-12 &&
    Math.abs(wearGripFactor("medium", 1) - 0.7888) < 1e-12 &&
    Math.abs(wearGripFactor("hard", 1) - 0.868) < 1e-12 &&
    Math.abs(wearGripFactor("medium", 0.5) - 0.92) < 1e-12 &&
    wearGripFactor("soft", 1) < wearGripFactor("medium", 1) &&
    wearGripFactor("medium", 1) < wearGripFactor("hard", 1) &&
    weatherWearFactor("soft", "clear") === 1 &&
    weatherWearFactor("soft", "overcast") === 1 &&
    weatherWearFactor("soft", "light_rain") === 1.5 &&
    weatherWearFactor("soft", "heavy_rain") === 1.7 &&
    weatherWearFactor("intermediate", "clear") === 2.3 &&
    weatherWearFactor("intermediate", "light_rain") === 1 &&
    weatherWearFactor("intermediate", "heavy_rain") === 1.15 &&
    weatherWearFactor("wet", "clear") === 3 &&
    weatherWearFactor("wet", "light_rain") === 1.15 &&
    weatherWearFactor("wet", "heavy_rain") === 0.9
);

const pools = { layouts: ["monza", "monaco"], cars: ["f26", "lmdh"] };
const defaultLayouts = new Set();
// 400 consecutive days is enough for every seeded circuit to come up at least
// once, so a circuit missing from the daily pool fails this check.
for (let i = 0; i < 400; i += 1) {
  defaultLayouts.add(challengeFor("daily", new Date(2026, 0, 1 + i)).layoutId);
}
check(
  "challengeCircuits",
  [...defaultLayouts].sort().join(",") === layoutIds.slice().sort().join(",") &&
    !defaultLayouts.has("oval")
);
const dailyA = challengeFor("daily", "2026-12-14", pools);
const dailyB = challengeFor("daily", "2026-12-14", pools);
check(
  "challengeDeterministic",
  JSON.stringify(dailyA) === JSON.stringify(dailyB) &&
    dailyA.id === "daily-2026-12-14" &&
    dailyA.laps === 3 &&
    dailyA.layoutId &&
    dailyA.carId
);
check(
  "challengeSeeded",
  challengeFor("daily", "2026-12-15", pools).id !== dailyA.id &&
    challengeFor("weekly", "2026-W51", pools).kind === "weekly"
);
check(
  "challengeTune",
  describeTune(dailyA.tune).includes("PWR") &&
    dailyA.tune.power >= 0.8 &&
    dailyA.tune.power <= 1.3
);
const shareUrl = shareUrlFor(
  { href: "https://example.com/tarmac/?daily=2026-12-01#card" },
  dailyA
);
check(
  "challengeShareUrl",
  shareUrl.includes("daily=2026-12-14") &&
    !shareUrl.includes("2026-12-01") &&
    !shareUrl.includes("#card")
);
check(
  "challengeSearch",
  challengeFromSearch("?daily=2026-12-14", pools)?.id === dailyA.id &&
    challengeFromSearch("?weekly=2026-W51", pools)?.id === "weekly-2026-W51" &&
    challengeFromSearch("", pools) === null
);
// Conditions are drawn after the tune so the original layout/car/setup picks
// are unchanged. Wet events fit the matching tyre; dry events rotate slicks.
const weatherChallenges = [];
for (let i = 0; i < 60; i += 1) {
  weatherChallenges.push(challengeFor("daily", new Date(2026, 0, 1 + i)));
}
check(
  "challengeWeather",
  weatherChallenges.every(
    (c) =>
      WEATHER_ORDER.includes(c.weatherId) &&
      TYRE_ORDER.includes(c.tyreId) &&
      (c.weatherId === "light_rain"
        ? c.tyreId === "intermediate"
        : c.weatherId === "heavy_rain"
          ? c.tyreId === "wet"
          : ["soft", "medium", "hard"].includes(c.tyreId))
  ) &&
    new Set(weatherChallenges.map((c) => c.weatherId)).size === 4 &&
    new Set(weatherChallenges.map((c) => c.tyreId)).size === 5 &&
    dailyA.layoutId === "monza" &&
    dailyA.carId === "f26" &&
    dailyA.tune.power === 0.92 &&
    dailyA.tune.grip === 1.06 &&
    dailyA.tune.brakes === 0.98 &&
    dailyA.tune.steering === 0.98 &&
    dailyA.weatherId === "clear" &&
    dailyA.tyreId === "soft"
);

const targets = medalTargets(80);
check(
  "medalTargets",
  targets.gold < targets.silver &&
    targets.silver < targets.bronze &&
    medalFor(80, targets) === "gold" &&
    medalFor(85, targets) === "silver" &&
    medalFor(95, targets) === "bronze" &&
    medalFor(120, targets) === null &&
    nextMedalFor(null, targets) === "gold" &&
    nextMedalFor(85, targets) === "gold" &&
    nextMedalFor(95, targets) === "silver" &&
    formatDelta(-1.234) === "-1.234"
);

const ghostSamples = [
  [0, 0, 1, 2, 0],
  [1, 20, 3, 4, 0.1],
  [2, 40, 5, 6, 0.2],
  [3, 60, 7, 8, 0.3],
];
const ghost = decodeGhost(encodeGhost({ time: 3, carId: "f26", layoutId: "monza", samples: ghostSamples }));
check(
  "ghostRoundTrip",
  ghost?.time === 3 &&
    ghost.samples.length === 4 &&
    Math.abs(deltaAtDistance(ghost.samples, 20, 1.5) - 0.5) < 1e-6 &&
    deltaAtDistance(ghost.samples, 999, 1.5) === 1.5 - 3
);
check("ghostRejectsBadPayload", decodeGhost("not json") === null && decodeGhost("{\"v\":1}") === null);

const replay = createReplayBuffer({ hz: 10, limit: 5 });
for (let i = 0; i < 6; i += 1) {
  replay.record(0.1, { x: i, y: 0, z: 0, heading: 0, speed: 30 });
}
const pose = replay.poseAt(0.25);
check(
  "replayInterpolation",
  replay.frames.length >= 5 &&
    replay.duration > 0.4 &&
    pose &&
    pose.x > 1 &&
    pose.x < 3 &&
    replay.poseAt(999).x === replay.frames.at(-1).x
);

const standings = rankStandings([
  { name: "B", distance: 90, finishTime: null },
  { name: "A", distance: 80, finishTime: null },
  { name: "C", distance: 100, finishTime: 12.5 },
  { name: "D", distance: 100, finishTime: 11.9 },
]);
check(
  "standings",
  standings.map((entry) => entry.name).join(",") === "D,C,B,A"
);

// Oriented-box car contact: separated boxes return null, overlapping boxes
// return the shortest push (normal from b towards a) plus a finite contact point.
const boxAt = (x, z, heading = 0) => ({ x, z, heading });
const center = boxAt(0, 0);
check(
  "obbContactSeparated",
  obbContact(center, boxAt(0, 6)) === null &&
    obbContact(center, boxAt(2.2, 0)) === null &&
    obbContact(center, boxAt(0, -CAR_COLLIDER.halfLength * 2 - 0.05)) === null
);
const rearEnd = obbContact(center, boxAt(0, 4.4));
const sideRub = obbContact(center, boxAt(1.7, 0));
const flipped = obbContact(boxAt(0, 4.4), center);
check(
  "obbContactNormals",
  rearEnd &&
    Math.abs(rearEnd.depth - (CAR_COLLIDER.halfLength * 2 - 4.4)) < 1e-6 &&
    Math.abs(rearEnd.nx) < 1e-6 &&
    Math.abs(rearEnd.nz + 1) < 1e-6 &&
    sideRub &&
    Math.abs(sideRub.depth - (CAR_COLLIDER.halfWidth * 2 - 1.7)) < 1e-6 &&
    Math.abs(sideRub.nx + 1) < 1e-6 &&
    Math.abs(sideRub.nz) < 1e-6 &&
    flipped &&
    Math.abs(flipped.depth - rearEnd.depth) < 1e-6 &&
    Math.abs(flipped.nx + rearEnd.nx) < 1e-6 &&
    Math.abs(flipped.nz + rearEnd.nz) < 1e-6
);
// A 90-degree-rotated car (length along x) touching a sideways car at x=3.2
// overlaps 2.42 + 1.0 - 3.2 = 0.22 m and must be pushed towards -x.
const rotated = obbContact(boxAt(0, 0, Math.PI / 2), boxAt(3.2, 0, 0));
check(
  "obbContactRotated",
  rotated &&
    Math.abs(rotated.depth - 0.22) < 1e-6 &&
    Math.abs(rotated.nx + 1) < 1e-6 &&
    Math.abs(rotated.nz) < 1e-6 &&
    Number.isFinite(rotated.cx) &&
    Number.isFinite(rotated.cz) &&
    rotated.cx > -CAR_COLLIDER.halfLength &&
    rotated.cx < 3.2
);

// ----------------------------------------------------- characters and career
const normalisedDefault = normaliseHelmet(DEFAULT_HELMET);
check(
  "characterHelmetModel",
  hexToCss(0xe10600) === "#e10600" &&
    hexToCss(0x00aaff) === "#00aaff" &&
    helmetHex("#abc") === 0xaabbcc &&
    helmetHex("#00AAFF") === 0x00aaff &&
    helmetHex("0x123456") === 0x123456 &&
    helmetHex("nope") === 0x111317 &&
    HELMET_PATTERN_ORDER.join(",") === "stripes,split,chevron,band,solid" &&
    HELMET_PATTERN_ORDER.every(
      (id) =>
        HELMET_PATTERNS[id]?.id === id &&
        HELMET_PATTERNS[id].label === id.toUpperCase() &&
        HELMET_PATTERNS[id].blurb.length > 10
    ) &&
    HELMET_VISOR_ORDER.join(",") === "smoke,gold,mirror,blue,red" &&
    HELMET_VISOR_ORDER.every(
      (id) =>
        HELMET_VISORS[id]?.id === id &&
        /^#[0-9a-f]{6}$/i.test(HELMET_VISORS[id].css) &&
        Number.isInteger(HELMET_VISORS[id].color)
    ) &&
    JSON.stringify(normalisedDefault) === JSON.stringify(DEFAULT_HELMET) &&
    DEFAULT_HELMET.pattern === "stripes" &&
    DEFAULT_HELMET.visor === "smoke" &&
    JSON.stringify(
      normaliseHelmet({
        paint: "#00aaff",
        secondary: "bogus",
        accent: 0x111111,
        pattern: "nope",
        visor: "nope",
      })
    ) ===
      JSON.stringify({
        paint: 0x00aaff,
        secondary: DEFAULT_HELMET.secondary,
        accent: 0x111111,
        pattern: "stripes",
        visor: "smoke",
      }) &&
    JSON.stringify(normaliseDriver({})) ===
      JSON.stringify({ name: "YOU", number: 7, helmet: DEFAULT_HELMET }) &&
    DEFAULT_DRIVER.name === "YOU" &&
    DEFAULT_DRIVER.number === 7 &&
    normaliseDriver(" bob ").name === "BOB" &&
    normaliseDriver({ name: "  ace  ", number: 44 }).name === "ACE" &&
    normaliseDriver({ name: "abcdefghijklmnop", number: 44 }).name ===
      "ABCDEFGHIJKLMN" &&
    normaliseDriver({ name: "x", number: 0 }).number === 1 &&
    normaliseDriver({ name: "x", number: 150 }).number === 99 &&
    normaliseDriver({ name: "x", number: "abc" }).number === 7 &&
    normaliseDriver({ name: "x", number: "44" }).number === 44
);
const helmetSvgs = [];
let helmetSvgOk = true;
for (const pattern of HELMET_PATTERN_ORDER) {
  for (const visor of HELMET_VISOR_ORDER) {
    const helmet = { ...DEFAULT_HELMET, pattern, visor };
    const svg = helmetSvg(helmet, { size: 40 });
    helmetSvgs.push(svg);
    const h = normaliseHelmet(helmet);
    if (
      !svg.startsWith("<svg ") ||
      !svg.endsWith("</svg>") ||
      !svg.includes('viewBox="0 0 64 64"') ||
      !svg.includes('width="40"') ||
      !svg.includes(`fill="${hexToCss(h.paint)}"`) ||
      !svg.includes(`fill="${HELMET_VISORS[visor].css}"`) ||
      svg.includes("id=") ||
      svg.includes("<clipPath") ||
      !svg.includes('role="img"') ||
      !svg.includes('aria-label="Driver helmet"')
    ) {
      helmetSvgOk = false;
    }
  }
}
const patternSvgs = HELMET_PATTERN_ORDER.map((pattern) =>
  helmetSvg({ ...DEFAULT_HELMET, pattern })
);
check(
  "characterHelmetSvg",
  helmetSvgOk &&
    new Set(patternSvgs).size === HELMET_PATTERN_ORDER.length &&
    new Set(helmetSvgs).size === HELMET_PATTERN_ORDER.length * HELMET_VISOR_ORDER.length &&
    helmetSvg(DEFAULT_HELMET, { decorative: true }).includes('aria-hidden="true"') &&
    !helmetSvg(DEFAULT_HELMET, { decorative: true }).includes('role="img"') &&
    helmetSvg(DEFAULT_HELMET, { label: 'A "quote" <x>', size: 8 }).includes(
      'aria-label="A &quot;quote&quot; &lt;x&gt;"'
    ) &&
    helmetSvg(DEFAULT_HELMET, { size: 8 }).includes('width="12"') &&
    RIVAL_DRIVERS.every((driver) => {
      const svg = helmetSvg(driver.helmet, { decorative: true });
      return (
        svg.includes('aria-hidden="true"') &&
        svg.includes(`fill="${hexToCss(driver.helmet.paint)}"`) &&
        svg.includes(`fill="${HELMET_VISORS[driver.helmet.visor].css}"`)
      );
    })
);
const canvasCalls = [];
const canvasStub = {
  fillStyle: "",
  strokeStyle: "",
  lineWidth: 0,
  lineCap: "",
  save() {
    canvasCalls.push("save");
  },
  restore() {
    canvasCalls.push("restore");
  },
  translate(x, y) {
    canvasCalls.push(["translate", x, y]);
  },
  scale(x, y) {
    canvasCalls.push(["scale", x, y]);
  },
  beginPath() {},
  closePath() {},
  ellipse() {},
  fill() {
    canvasCalls.push(["fill", this.fillStyle]);
  },
  stroke() {},
  fillRect(...args) {
    canvasCalls.push(["fillRect", ...args, this.fillStyle]);
  },
  moveTo() {},
  lineTo() {},
  quadraticCurveTo() {},
  bezierCurveTo() {},
};
drawHelmetCanvas(
  canvasStub,
  { ...DEFAULT_HELMET, pattern: "chevron", visor: "gold" },
  100,
  80,
  64
);
let drawNullOk = true;
try {
  drawHelmetCanvas(null, DEFAULT_HELMET, 0, 0, 64);
} catch {
  drawNullOk = false;
}
const canvasFills = canvasCalls.filter((call) => Array.isArray(call) && call[0] === "fill");
check(
  "characterHelmetCanvas",
  drawNullOk &&
    canvasCalls.filter((call) => call === "save").length === 1 &&
    canvasCalls.filter((call) => call === "restore").length === 1 &&
    canvasCalls.some(
      (call) =>
        Array.isArray(call) &&
        call[0] === "translate" &&
        call[1] === 100 - 32 &&
        call[2] === 80 - 32
    ) &&
    canvasCalls.some(
      (call) => Array.isArray(call) && call[0] === "scale" && call[1] === 1 && call[2] === 1
    ) &&
    canvasFills.some((call) => call[1] === hexToCss(DEFAULT_HELMET.paint)) &&
    canvasFills.some((call) => call[1] === hexToCss(DEFAULT_HELMET.secondary)) &&
    canvasFills.some((call) => call[1] === hexToCss(DEFAULT_HELMET.accent)) &&
    canvasFills.some((call) => call[1] === HELMET_VISORS.gold.css)
);
check(
  "characterTeamsRivals",
  TEAM_ORDER.length === 11 &&
    TEAM_ORDER.every(
      (id, index) =>
        TEAMS[id]?.id === id &&
        TEAMS[id].name === id.toUpperCase() &&
        /^#[0-9a-f]{6}$/i.test(TEAMS[id].css) &&
        Number.isInteger(TEAMS[id].color) &&
        TEAMS[id].blurb.length > 20 &&
        TEAMS[id].objective.points > 0 &&
        TEAMS[id].objective.label.includes(String(TEAMS[id].objective.points)) &&
        (index === 0 ||
          TEAM_ORDER[index - 1] === id ||
          TEAMS[TEAM_ORDER[index - 1]].requiredScore > TEAMS[id].requiredScore)
    ) &&
    TEAMS.arrow.requiredScore === 0 &&
    RIVAL_DRIVERS.length === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.id)).size === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.name)).size === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.number)).size === 11 &&
    new Set(RIVAL_DRIVERS.map((driver) => driver.teamId)).size === 11 &&
    RIVAL_DRIVERS.every(
      (driver) =>
        driver.team === TEAMS[driver.teamId].name &&
        driver.teamColor === TEAMS[driver.teamId].color &&
        driver.tier === TEAMS[driver.teamId].tier &&
        driver.country.length === 3 &&
        driver.bio.length > 20 &&
        driver.personality.length > 2 &&
        driver.rivalry >= 0 &&
        driver.rivalry <= 100 &&
        Array.isArray(driver.taunt) &&
        driver.taunt.length >= 2 &&
        Array.isArray(driver.radio) &&
        driver.radio.length >= 2 &&
        HELMET_PATTERNS[driver.helmet.pattern]?.id === driver.helmet.pattern &&
        HELMET_VISORS[driver.helmet.visor]?.id === driver.helmet.visor &&
        RIVAL_BY_ID[driver.id] === driver
    ) &&
    Object.keys(RIVAL_BY_ID).length === 11 &&
    RIVAL_DRIVERS.map((driver) => driver.teamId).sort().join(",") ===
      [...TEAM_ORDER].sort().join(",")
);
const ENGINEER_EVENTS = [
  "lights",
  "go",
  "contact",
  "wall",
  "offtrack",
  "lap",
  "finalLap",
  "position",
  "wear",
  "weather",
  "finish",
  "retire",
];
const RIVAL_EVENTS = [
  "go",
  "contact",
  "pass",
  "win",
  "lose",
  "finish",
  "retire",
  "taunt",
  "radio",
  "general",
  "unknown",
];
const cleanLine = (line) =>
  typeof line === "string" &&
  line.length > 8 &&
  !/[{}]/.test(line) &&
  !/undefined|NaN/.test(line) &&
  line === line.replace(/\s+/g, " ").trim();
check(
  "characterRadioLines",
  ENGINEER.id === "engineer" &&
    ENGINEER.name === "MAYA CHEN" &&
    ENGINEER.role === "RACE ENGINEER" &&
    ENGINEER_EVENTS.every((event) =>
      cleanLine(
        engineerLine(event, {
          name: "ACE TURBO",
          lap: 2,
          total: 3,
          time: "1:02.345",
          position: 4,
          gap: "+0.8S",
          wear: "62%",
          weather: "LIGHT RAIN",
          count: 3,
        })
      )
    ) &&
    engineerLine("lights", { name: "ACE TURBO", lap: 1, total: 3 }) ===
      "ACE TURBO, all systems green. Lights out shortly, target a clean launch." &&
    engineerLine("go", { name: "ACE TURBO", lap: 1, total: 3 }) ===
      "Go go go! Good launch, keep your nose clean into turn one." &&
    engineerLine("wear", { wear: 37 }) ===
      "Tyres are at 37% life. Grip is dropping, bring it home smoothly." &&
    engineerLine("position", { position: 2, gap: "+1.2S" }) ===
      "Position gained, now P2. Heads down, gap is +1.2S." &&
    engineerLine("lights", { name: "ACE TURBO", lap: 1, total: 3 }) ===
      engineerLine("lights", { name: "ACE TURBO", lap: 1, total: 3 }) &&
    engineerLine("nonsense", { name: "ACE" }) === engineerLine("lap", { name: "ACE" }) &&
    cleanLine(engineerLine("lap", { lap: 2, total: 3, time: "1:02.345", count: 2 })) &&
    engineerLine("lap", { lap: 2, total: 3, time: "1:02.345", count: 0 }).includes(
      "Lap 2 of 3"
    ) &&
    RIVAL_DRIVERS.every((driver) =>
      RIVAL_EVENTS.every((event) =>
        cleanLine(
          rivalLine(event, driver, {
            player: "ACE TURBO",
            lap: 2,
            position: 3,
            count: 5,
          })
        )
      )
    ) &&
    RIVAL_DRIVERS.every((driver) =>
      driver.taunt.includes(rivalLine("taunt", driver, { player: "ACE", lap: 1 })) &&
      driver.radio.includes(rivalLine("radio", driver, { player: "ACE", lap: 1 }))
    ) &&
    rivalLine("taunt", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }) ===
      "The title stays with AURORA. Enjoy second place." &&
    rivalLine("taunt", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }) ===
      rivalLine("taunt", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }) &&
    rivalLine("pass", RIVAL_DRIVERS[0], { player: "ACE TURBO", lap: 1 }).length > 8
);

const freshCareer = createCareer({ name: "ace turbo", number: 44 });
check(
  "careerDefaults",
  CAREER_STORAGE_KEY === "tarmac.career" &&
    DRIVER_STORAGE_KEY === "tarmac.driver" &&
    HELMET_STORAGE_KEY === "tarmac.helmet" &&
    CAREER_LAPS === 3 &&
    CAREER_ROUND_COUNT === 24 &&
    CALENDAR.length === 24 &&
    CALENDAR.map((event) => event.layoutId).join(",") ===
      Object.keys(LAYOUTS).join(",") &&
    new Set(CALENDAR.map((event) => event.gp)).size === 24 &&
    CALENDAR.every(
      (event) => event.gp.endsWith("GP") && event.country.length > 2 && event.city.length > 2
    ) &&
    POINTS_TABLE.join(",") === "25,18,15,12,10,8,6,4,2,1" &&
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(pointsForPosition).join(",") ===
      "25,18,15,12,10,8,6,4,2,1,0,0" &&
    pointsForPosition(0) === 0 &&
    pointsForPosition(13) === 0 &&
    careerRounds(1).length === 24 &&
    JSON.stringify(careerRounds(3)) === JSON.stringify(careerRounds(3)) &&
    JSON.stringify(careerRounds(1)) !== JSON.stringify(careerRounds(2)) &&
    careerRounds(1).every(
      (round, index) =>
        round.season === 1 &&
        round.round === index &&
        round.number === index + 1 &&
        round.laps === CAREER_LAPS &&
        round.layoutId === CALENDAR[index].layoutId &&
        round.gp === CALENDAR[index].gp &&
        Boolean(WEATHERS[round.weatherId]) &&
        Boolean(TYRES[round.tyreId])
    ) &&
    careerRounds(1)[0].layoutId === "monza" &&
    careerRounds(1)[0].weatherId === "clear" &&
    careerRounds(1)[0].tyreId === "medium" &&
    freshCareer.driverName === "ACE TURBO" &&
    freshCareer.teamId === "arrow" &&
    freshCareer.season === 1 &&
    freshCareer.round === 0 &&
    freshCareer.points === 0 &&
    freshCareer.wins === 0 &&
    freshCareer.podiums === 0 &&
    freshCareer.championships === 0 &&
    freshCareer.seasonComplete === false &&
    freshCareer.offers.length === 0 &&
    freshCareer.lastSeasonSummary === null &&
    freshCareer.history.length === 0 &&
    freshCareer.seasons.length === 0 &&
    Object.keys(freshCareer.standings).length === 12 &&
    Object.values(freshCareer.standings).every(
      (entry) => entry.points === 0 && entry.wins === 0 && entry.podiums === 0 && entry.starts === 0
    ) &&
    RIVAL_DRIVERS.every((driver) => freshCareer.rivalries[driver.id] === driver.rivalry) &&
    createCareer({ name: "x" }, "aurora").teamId === "aurora" &&
    createCareer({ name: "x" }, "not-a-team").teamId === "arrow" &&
    normaliseCareer({}).teamId === "arrow" &&
    normaliseCareer({ season: -3, round: 99 }).season === 1 &&
    normaliseCareer({ season: -3, round: 99 }).round === 24 &&
    decodeCareer("not json") === null &&
    decodeCareer("[]") === null &&
    decodeCareer(JSON.stringify({ v: 99 })) === null &&
    decodeCareer(null) === null &&
    decodeDriver("not json") === null &&
    decodeDriver("[]") === null &&
    decodeHelmet("not json") === null &&
    decodeHelmet("[1]") === null &&
    JSON.stringify(decodeDriver(JSON.stringify(freshCareerDriver()))) ===
      JSON.stringify(freshCareerDriver()) &&
    decodeDriver(JSON.stringify({ name: "ace", number: 44 })).name === "ACE" &&
    decodeDriver(JSON.stringify({ name: "ace", number: 44 })).number === 44 &&
    decodeHelmet(JSON.stringify({ pattern: "band", visor: "red", paint: "#00aaff" })).pattern ===
      "band" &&
    decodeHelmet(JSON.stringify({ pattern: "band", visor: "red", paint: "#00aaff" })).visor ===
      "red" &&
    decodeHelmet(JSON.stringify({ pattern: "band", visor: "red", paint: "#00aaff" })).paint ===
      0x00aaff &&
    decodeCareer(JSON.stringify(freshCareer))?.driverName === "ACE TURBO"
);
function freshCareerDriver() {
  return {
    name: "ACE",
    number: 44,
    helmet: { ...DEFAULT_HELMET, pattern: "chevron", visor: "gold" },
  };
}

const careerRound1 = recordRound(freshCareer, {
  position: 1,
  contacts: [],
  cleanPasses: [],
  bestLap: 80.5,
  time: 245.1,
  weatherId: "clear",
  tyreId: "medium",
});
const formOne = formOrder(1, 0);
const bumpOut = recordRound(careerRound1, {
  position: 5,
  contacts: [2, 2, 99, -1, "x"],
  cleanPasses: [3],
  bestLap: 0,
  time: 0,
  weatherId: "bogus",
  tyreId: "bogus",
});
const retiredRound = recordRound(careerRound1, {
  position: 12,
  retired: true,
  contacts: [],
  cleanPasses: [],
});
const lastPlace = recordRound(freshCareer, { position: 12 });
let clampedRivalry = createCareer({ name: "x" });
for (let i = 0; i < 8; i += 1) {
  clampedRivalry = recordRound(clampedRivalry, { position: 12, contacts: [0] });
}
check(
  "careerRecordRound",
  careerRound1.round === 1 &&
    careerRound1.points === 25 &&
    careerRound1.wins === 1 &&
    careerRound1.podiums === 1 &&
    careerRound1.starts === 1 &&
    careerRound1.championships === 0 &&
    careerRound1.seasonComplete === false &&
    careerRound1.offers.length === 0 &&
    careerRound1.history.length === 1 &&
    JSON.stringify(careerRound1.history[0]) ===
      JSON.stringify({
        season: 1,
        round: 0,
        layoutId: "monza",
        position: 1,
        points: 25,
        weatherId: "clear",
        tyreId: "medium",
        retired: false,
        bestLap: 80.5,
        time: 245.1,
        teamId: "arrow",
      }) &&
    JSON.stringify(careerRound1.standings.player) ===
      JSON.stringify({ points: 25, wins: 1, podiums: 1, starts: 1 }) &&
    Object.values(careerRound1.standings).reduce((sum, entry) => sum + entry.points, 0) ===
      POINTS_TABLE.reduce((sum, value) => sum + value, 0) &&
    formOne.length === 11 &&
    new Set(formOne).size === 11 &&
    formOne.every((id) => Boolean(RIVAL_BY_ID[id])) &&
    formOne.forEach((id, index) => {
      const expected = pointsForPosition(index + 2);
      if (careerRound1.standings[id].points !== expected) return false;
      if (index === 0 && careerRound1.standings[id].wins !== 0) return false;
      return true;
    }) !== false &&
    formOne.every(
      (id, index) =>
        careerRound1.standings[id].points === pointsForPosition(index + 2) &&
        careerRound1.standings[id].starts === 1
    ) &&
    freshCareer.round === 0 &&
    freshCareer.points === 0 &&
    freshCareer.history.length === 0 &&
    freshCareer.standings.player.points === 0 &&
    careerRound1 !== freshCareer &&
    bumpOut.round === 2 &&
    bumpOut.points === 35 &&
    bumpOut.wins === 1 &&
    bumpOut.podiums === 1 &&
    bumpOut.starts === 2 &&
    bumpOut.history.length === 2 &&
    bumpOut.history[1].weatherId === "overcast" &&
    bumpOut.history[1].tyreId === "medium" &&
    bumpOut.history[1].bestLap === null &&
    bumpOut.history[1].time === null &&
    bumpOut.history[1].points === 10 &&
    bumpOut.rivalries[RIVAL_DRIVERS[2].id] === 60 &&
    bumpOut.rivalries[RIVAL_DRIVERS[3].id] === 34 &&
    clampedRivalry.rivalries[RIVAL_DRIVERS[0].id] === 100 &&
    retiredRound.round === 2 &&
    retiredRound.points === 25 &&
    retiredRound.wins === 1 &&
    retiredRound.podiums === 1 &&
    retiredRound.starts === 2 &&
    retiredRound.history[1].position === 12 &&
    retiredRound.history[1].points === 0 &&
    retiredRound.history[1].retired === true &&
    lastPlace.round === 1 &&
    lastPlace.points === 0 &&
    lastPlace.wins === 0 &&
    lastPlace.podiums === 0 &&
    lastPlace.starts === 1 &&
    lastPlace.standings.player.points === 0 &&
    recordRound(freshCareer, {}).round === 1 &&
    formOrder(1, 0).join(",") === formOne.join(",") &&
    formOrder(1, 1).join(",") !== formOne.join(",") &&
    formOrder(2, 0).join(",") !== formOne.join(",")
);

let seasonRun = createCareer({ name: "ace turbo", number: 44 });
for (let i = 0; i < 23; i += 1) {
  seasonRun = recordRound(seasonRun, { position: 1, contacts: [], cleanPasses: [] });
}
const after23 = {
  round: seasonRun.round,
  points: seasonRun.points,
  seasonComplete: seasonRun.seasonComplete,
  offers: seasonRun.offers.length,
  history: seasonRun.history.length,
};
const seasonDone = recordRound(seasonRun, { position: 1, contacts: [], cleanPasses: [] });
const acceptedAurora = acceptContract(seasonDone, "aurora");
let lowSeason = createCareer({ name: "backmarker" });
for (let i = 0; i < 24; i += 1) {
  lowSeason = recordRound(lowSeason, { position: 12 });
}
const rankedOne = rankedStandings(careerRound1, "ACE TURBO");
const globalOrder = rankedOne.map((entry) => entry.points);
check(
  "careerSeasonAndContracts",
  after23.round === 23 &&
    after23.points === 575 &&
    after23.seasonComplete === false &&
    after23.offers === 0 &&
    after23.history === 23 &&
    seasonDone.round === 24 &&
    seasonDone.points === 600 &&
    seasonDone.wins === 24 &&
    seasonDone.podiums === 24 &&
    seasonDone.starts === 24 &&
    seasonDone.seasonComplete === true &&
    seasonDone.championships === 1 &&
    seasonDone.seasons.length === 1 &&
    seasonDone.lastSeasonSummary !== null &&
    seasonDone.lastSeasonSummary.season === 1 &&
    seasonDone.lastSeasonSummary.teamId === "arrow" &&
    seasonDone.lastSeasonSummary.driverName === "ACE TURBO" &&
    seasonDone.lastSeasonSummary.points === 600 &&
    seasonDone.lastSeasonSummary.position === 1 &&
    seasonDone.lastSeasonSummary.champion === "player" &&
    seasonDone.lastSeasonSummary.championName === "ACE TURBO" &&
    seasonDone.lastSeasonSummary.championship === true &&
    seasonDone.lastSeasonSummary.objectiveMet === true &&
    seasonDone.lastSeasonSummary.rounds === 24 &&
    seasonDone.offers.join(",") === TEAM_ORDER.join(",") &&
    seasonDone.lastSeasonSummary.offers.join(",") === TEAM_ORDER.join(",") &&
    contractOffers(seasonDone).join(",") === TEAM_ORDER.join(",") &&
    contractOffers(freshCareer).length === 0 &&
    contractOffers(careerRound1).length === 0 &&
    contractScore(seasonDone) > contractScore(careerRound1) &&
    contractScore(careerRound1) > contractScore(freshCareer) &&
    recordRound(seasonDone, { position: 1 }) === seasonDone &&
    acceptContract(seasonDone, "nope") === seasonDone &&
    acceptContract(freshCareer, "arrow") === freshCareer &&
    lowSeason.points === 0 &&
    lowSeason.seasonComplete === true &&
    lowSeason.championships === 0 &&
    lowSeason.offers.join(",") === "arrow" &&
    lowSeason.lastSeasonSummary.champion !== "player" &&
    lowSeason.lastSeasonSummary.championship === false &&
    lowSeason.lastSeasonSummary.objectiveMet === false &&
    acceptContract(lowSeason, "aurora") === lowSeason &&
    acceptContract(lowSeason, "arrow").season === 2 &&
    acceptedAurora.season === 2 &&
    acceptedAurora.round === 0 &&
    acceptedAurora.teamId === "aurora" &&
    acceptedAurora.points === 0 &&
    acceptedAurora.wins === 0 &&
    acceptedAurora.podiums === 0 &&
    acceptedAurora.starts === 0 &&
    acceptedAurora.championships === 1 &&
    acceptedAurora.seasons.length === 1 &&
    acceptedAurora.history.length === 24 &&
    acceptedAurora.driverName === "ACE TURBO" &&
    acceptedAurora.seasonComplete === false &&
    acceptedAurora.offers.length === 0 &&
    acceptedAurora.lastSeasonSummary === null &&
    JSON.stringify(acceptedAurora.rivalries) === JSON.stringify(seasonDone.rivalries) &&
    Object.values(acceptedAurora.standings).every(
      (entry) => entry.points === 0 && entry.starts === 0
    ) &&
    teamObjective(freshCareer).met === false &&
    teamObjective(freshCareer).target === 18 &&
    teamObjective(freshCareer).points === 0 &&
    teamObjective(careerRound1).met === true &&
    teamObjective({ teamId: "aurora", points: 164 }).met === false &&
    teamObjective({ teamId: "aurora", points: 165 }).met === true &&
    teamObjective({ teamId: "aurora", points: 165 }).label === "Score 165 points" &&
    rankedOne.length === 12 &&
    rankedOne[0].player === true &&
    rankedOne[0].name === "ACE TURBO" &&
    rankedOne[0].points === 25 &&
    rankedOne[0].team === "ARROW" &&
    rankedOne.findIndex((entry) => entry.player) === 0 &&
    rankedOne.every(
      (entry, index) =>
        entry.position === index + 1 &&
        (index === 0 || globalOrder[index - 1] >= entry.points)
    ) &&
    rankedStandings(careerRound1)[0].name === "ACE TURBO" &&
    acceptedAurora.teamId !== freshCareer.teamId
);
const nextSeason = recordRound(acceptedAurora, { position: 2 });
check(
  "careerNextSeason",
  nextSeason.season === 2 &&
    nextSeason.round === 1 &&
    nextSeason.points === 18 &&
    nextSeason.wins === 0 &&
    nextSeason.podiums === 1 &&
    nextSeason.starts === 1 &&
    nextSeason.championships === 1 &&
    nextSeason.seasons.length === 1 &&
    nextSeason.history.length === 25 &&
    nextSeason.history[24].season === 2 &&
    nextSeason.history[24].round === 0 &&
    nextSeason.history[24].layoutId === "monza" &&
    nextSeason.history[24].teamId === "aurora" &&
    nextSeason.history[24].points === 18 &&
    careerRounds(2)[0].season === 2 &&
    nextSeason.seasonComplete === false
);

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
const requiredIds = [
  "mode-badge",
  "difficulty-badge",
  "difficulty-toggle",
  "track-label",
  "circuit-name",
  "circuit-spec",
  "lap-total",
  "position",
  "delta-label",
  "medals",
  "mode-toggle",
  "challenges-button",
  "challenge-modal",
  "challenge-grid",
  "pause-replay",
  "pause-photo",
  "results",
  "results-stats",
  "results-list",
  "results-again",
  "results-garage",
  "results-card-button",
  "results-copy-button",
  "replay-ui",
  "replay-scrub",
  "photo-ui",
  "photo-shot",
  "share-modal",
  "share-canvas",
  "damage",
  "damage-fill",
  "damage-value",
  "damage-vignette",
  "hud-phone",
  "hud-phone-dot",
  "hud-phone-label",
  "pause-phone",
  "phone-connect-label",
  "phone-new-code",
  "weather-badge",
  "weather-label",
  "weather-grip",
  "tyre-row",
  "tyre-dot",
  "tyre-name",
  "tyre-fill",
  "tyre-life",
  "tyre-picker",
  "tyre-note",
  "tyre-dry-fill",
  "tyre-dry-val",
  "tyre-wet-fill",
  "tyre-wet-val",
  "tyre-life-fill",
  "tyre-life-val",
  "weather-picker",
  "weather-note",
  "driver-chip",
  "driver-chip-helmet",
  "driver-chip-name",
  "driver-chip-meta",
  "radio-feed",
  "stage-driver-helmet",
  "stage-driver-name",
  "stage-driver-meta",
  "helmet-preview",
  "helmet-preview-name",
  "helmet-preview-meta",
  "helmet-pattern-picker",
  "helmet-visor-picker",
  "helmet-primary",
  "helmet-secondary",
  "helmet-accent",
  "hex-helmet-primary",
  "hex-helmet-secondary",
  "hex-helmet-accent",
  "driver-name",
  "driver-number",
  "career-button",
  "career-modal",
  "career-close",
  "career-profile",
  "career-objective",
  "career-offers",
  "career-standings",
  "career-rivalries",
  "career-calendar",
  "career-start",
  "career-start-label",
  "results-podium",
  "results-again-label",
  "results-garage-label",
];
const radioFeedIndex = html.indexOf('id="radio-feed"');
const helpBarIndex = html.indexOf('<div class="help-bar"');
const resultsPodiumIndex = html.indexOf('id="results-podium"');
const resultsStatsIndex = html.indexOf('id="results-stats"');
check(
  "markup",
  requiredIds.every((id) => html.includes(`id="${id}"`)) &&
    html.includes('data-medal="gold"') &&
    html.includes('data-mode="race"') &&
    ["easy", "moderate", "hard"].every((id) =>
      html.includes(`data-difficulty="${id}"`)
    ) &&
    html.includes('data-tab="tyres"') &&
    html.includes('data-panel="tyres"') &&
    html.includes('data-tab="driver"') &&
    html.includes('data-panel="driver"') &&
    radioFeedIndex !== -1 &&
    helpBarIndex !== -1 &&
    radioFeedIndex < helpBarIndex &&
    html.includes('class="map-meta"') &&
    resultsPodiumIndex !== -1 &&
    resultsStatsIndex !== -1 &&
    resultsPodiumIndex < resultsStatsIndex &&
    html.includes("Autodromo Nazionale Monza") &&
    !html.includes("Tarmadrome") &&
    !html.includes("TARMADROME")
);
check(
  "styles",
  [
    ".medals",
    ".challenge-grid",
    ".results-card",
    ".replay-bar",
    ".photo-toolbar",
    ".share-card",
    ".damage-row",
    ".damage-row.retired",
    ".damage-track",
    ".damage-value",
    ".result-row.retired",
    ".difficulty-toggle",
    ".badge.difficulty",
    ".hud-phone",
    ".phone-start:disabled",
    ".tyre-row",
    ".tyre-row.worn",
    ".tyre-dot",
    ".tyre-track",
    ".tyre-life.low",
    ".tyre-option",
    ".tyre-badge",
    ".tyre-note[data-tone=\"optimal\"]",
    ".tyre-note[data-tone=\"matched\"]",
    ".tyre-note[data-tone=\"warn\"]",
    ".tyre-note[data-tone=\"bad\"]",
    ".weather-chip[data-weather=\"heavy_rain\"]",
    ".weather-option[data-weather=\"heavy_rain\"] .weather-swatch",
    ".weather-option[data-weather=\"clear\"] .weather-swatch",
    ".map-meta",
    ".driver-chip",
    ".driver-chip-helmet",
    ".radio-feed",
    ".radio-msg.engineer",
    ".radio-msg.rival",
    ".stage-driver",
    ".helmet-preview",
    ".helmet-pattern-grid",
    ".helmet-visor-grid",
    ".helmet-pattern.active",
    ".driver-field",
    ".career-modal",
    ".career-profile",
    ".career-objective-card",
    ".career-offer",
    ".career-standings",
    ".career-standing.player",
    ".career-rivalries",
    ".career-calendar",
    ".career-round.done",
    ".career-round.next",
    ".career-round.upcoming",
    ".results-podium",
    ".podium-card.p1",
    ".podium-card.p2",
    ".podium-card.p3",
    ".podium-card.player",
    ".result-av",
  ].every((selector) => css.includes(selector))
);

// The damage HUD, phone pill and 3-up pause tools are part of the collision /
// phone-controller feature set. The controls modal must sit at body level so
// it can open over the pause screen without inheriting overlay styles.
const pauseToolsMarkup = html.slice(
  html.indexOf('<div class="pause-tools">'),
  html.indexOf('class="pause-actions"')
);
const modalIndex = html.indexOf('id="controls-modal"');
const modalTagStart = modalIndex === -1 ? -1 : html.lastIndexOf("<div", modalIndex);
const markupBeforeModal = modalTagStart === -1 ? "" : html.slice(0, modalTagStart);
const openDivsBeforeModal = (markupBeforeModal.match(/<div\b/gi) ?? []).length;
const closeDivsBeforeModal = (markupBeforeModal.match(/<\/div>/gi) ?? []).length;
check(
  "collisionUiMarkup",
  ["pause-replay", "pause-photo", "pause-phone"].every((id) =>
    pauseToolsMarkup.includes(`id="${id}"`)
  ) &&
    (pauseToolsMarkup.match(/<button/g) ?? []).length === 3 &&
    modalIndex !== -1 &&
    openDivsBeforeModal === closeDivsBeforeModal &&
    modalIndex < html.indexOf('<script type="module"')
);
check(
  "damageStyles",
  css.includes("#damage-vignette") &&
    css.includes(".damage-row.warn") &&
    css.includes(".damage-row.critical") &&
    css.includes(".hud-phone i.online") &&
    css.includes("body.racing .hud-phone") &&
    /\.pause-tools\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(css)
);

// ---------------------------------------------------------------- browser

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
try {
  viteServer = await startViteDevServer({ root: REPO_ROOT });
  baseUrl = viteServer.baseUrl;
  relayServer = await startRelay({
    root: REPO_ROOT,
    allowedOrigins: [viteServer.baseUrl.replace(/\/$/, "")],
  });
  browser = await launchChromium(chromium);
  context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await applyPageConfig(context, {
    relayPort: relayServer.port,
    relayHttpsPort: relayServer.httpsPort,
  });
  page = await context.newPage();
  collector = attachErrorCollector(page);

  await page.goto(baseUrl, { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page.waitForTimeout(700);

  const boot = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    garageMode: window.__tarmac.garageMode,
    targets: window.__tarmac.medals.targets,
    medals: Array.from(document.querySelectorAll("#medals [data-medal]")).map((row) => ({
      medal: row.dataset.medal,
      time: row.querySelector("b")?.textContent,
    })),
    badge: document.getElementById("mode-badge").textContent,
    label: document.getElementById("start-label").textContent,
    daily: window.__tarmac.daily(),
    weekly: window.__tarmac.weekly(),
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
    difficulty: window.__tarmac.difficulty,
    difficulties: window.__tarmac.difficulties,
    difficultyBadge: document.getElementById("difficulty-badge").textContent,
    difficultyHidden: document.getElementById("difficulty-badge").hidden,
    difficultyButtons: Array.from(
      document.querySelectorAll("#difficulty-toggle [data-difficulty]")
    ).map((button) => ({
      id: button.dataset.difficulty,
      active: button.classList.contains("active"),
      pressed: button.getAttribute("aria-pressed"),
      disabled: button.disabled,
    })),
    circuitName: document.getElementById("circuit-name").textContent,
    circuitSpec: document.getElementById("circuit-spec").textContent,
    trackLabel: document.getElementById("track-label").textContent,
    layoutButtons: Array.from(
      document.querySelectorAll("#layout-picker [data-layout]")
    ).map((button) => button.dataset.layout),
    storedDifficulty: window.localStorage.getItem("tarmac.difficulty"),
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
    tyreWear: window.__tarmac.tyreWear,
    snapshotWeather: window.__tarmac.snapshot().weather,
    snapshotTyre: window.__tarmac.snapshot().tyre,
    snapshotWear: window.__tarmac.snapshot().tyreWear,
    handling: window.__tarmac.handling,
    stats: window.__tarmac.stats,
    weatherInfo: window.__tarmac.weatherInfo,
    storedWeather: window.localStorage.getItem("tarmac.weather"),
    storedTyre: window.localStorage.getItem("tarmac.tyre"),
    weathers: window.__tarmac.weathers,
    tyres: window.__tarmac.tyres,
    chip: document.getElementById("weather-badge").dataset.weather,
    chipTitle: document.getElementById("weather-badge").title,
    weatherLabel: document.getElementById("weather-label").textContent,
    weatherGrip: document.getElementById("weather-grip").textContent,
    tyreRow: document.getElementById("tyre-row").dataset.tyre,
    tyreDot: document.getElementById("tyre-dot").textContent,
    tyreName: document.getElementById("tyre-name").textContent,
    tyreLife: document.getElementById("tyre-life").textContent,
    tyreFill: document.getElementById("tyre-fill").style.width,
    tyreNote: document.getElementById("tyre-note").textContent,
    tyreTone: document.getElementById("tyre-note").dataset.tone,
    tyreOptions: Array.from(
      document.querySelectorAll("#tyre-picker [data-tyre]")
    ).map((button) => button.dataset.tyre),
    weatherOptions: Array.from(
      document.querySelectorAll("#weather-picker [data-weather]")
    ).map((button) => button.dataset.weather),
    weatherSwatches: document.querySelectorAll("#weather-picker .weather-swatch").length,
    tyreBadges: Array.from(document.querySelectorAll("#tyre-picker .tyre-badge")).map(
      (badge) => badge.textContent
    ),
    activeTyre: document.querySelector("#tyre-picker .active")?.dataset.tyre,
    activeWeather: document.querySelector("#weather-picker .active")?.dataset.weather,
    tabs: Array.from(document.querySelectorAll(".config-tabs [data-tab]")).map(
      (button) => button.dataset.tab
    ),
    tyresPanel: Boolean(document.querySelector('.tab-panel[data-panel="tyres"]')),
  }));
  check(
    "bootHotlap",
    boot.mode === "hotlap" &&
      boot.garageMode === "hotlap" &&
      boot.badge === "PRACTICE" &&
      boot.label === "START ENGINE" &&
      boot.medals.length === 3 &&
      boot.medals.every((row) => /^\d:\d{2}\.\d{3}$/.test(row.time ?? ""))
  );
  check(
    "bootTargets",
    boot.targets.gold < boot.targets.silver &&
      boot.targets.silver < boot.targets.bronze &&
      boot.daily.id.startsWith("daily-") &&
      boot.weekly.id.startsWith("weekly-")
  );
  check(
    "bootCircuits",
    boot.layout === "monza" &&
      boot.layoutButtons.length === 24 &&
      boot.layoutButtons.join(",") === expectedOrder &&
      boot.circuitName === "Autodromo Nazionale Monza" &&
      boot.circuitSpec === "5.793 km · 11 turns · Road" &&
      boot.circuitSpec === CIRCUIT_SPECS.monza.spec &&
      boot.trackLabel === "MONZA · ROAD"
  );
  check(
    "bootConditions",
    boot.weather === "clear" &&
      boot.tyre === "medium" &&
      boot.tyreWear === 0 &&
      boot.snapshotWeather === "clear" &&
      boot.snapshotTyre === "medium" &&
      boot.snapshotWear === 0 &&
      boot.storedWeather === null &&
      boot.storedTyre === null &&
      boot.weathers.join(",") === "clear,overcast,light_rain,heavy_rain" &&
      boot.tyres.join(",") === "soft,medium,hard,intermediate,wet" &&
      boot.chip === "clear" &&
      boot.chipTitle === WEATHERS.clear.detail &&
      boot.weatherLabel === "CLEAR" &&
      boot.weatherGrip === "100% GRIP" &&
      boot.tyreRow === "medium" &&
      boot.tyreDot === "M" &&
      boot.tyreName === "MEDIUM" &&
      boot.tyreLife === "100%" &&
      boot.tyreFill === "100%" &&
      boot.tyreNote === "MEDIUM · MATCHED · Balanced pace · race default" &&
      boot.tyreTone === "matched" &&
      boot.tyreOptions.join(",") === "soft,medium,hard,intermediate,wet" &&
      boot.weatherOptions.join(",") === "clear,overcast,light_rain,heavy_rain" &&
      boot.weatherSwatches === 4 &&
      boot.tyreBadges.join("") === "SMHIW" &&
      boot.activeTyre === "medium" &&
      boot.activeWeather === "clear" &&
      boot.tabs.join(",") === "paint,wheels,tune,tyres,driver" &&
      boot.tyresPanel &&
      JSON.stringify(boot.handling) === JSON.stringify(boot.stats) &&
      boot.weatherInfo.weather === "clear" &&
      boot.weatherInfo.tyre === "medium" &&
      boot.weatherInfo.gripFactor === 1 &&
      Math.abs(boot.weatherInfo.gripRatio - 1 / 1.06) < 1e-12 &&
      boot.weatherInfo.grip === boot.stats.grip &&
      boot.weatherInfo.baseGrip === boot.stats.grip &&
      boot.weatherInfo.wear === 0 &&
      boot.weatherInfo.wetness === 0 &&
      boot.weatherInfo.rain === 0 &&
      boot.weatherInfo.rainVisible === false &&
      boot.weatherInfo.rainCount === 0 &&
      boot.weatherInfo.appliedWetness === 0 &&
      boot.weatherInfo.exposure === 1 &&
      boot.weatherInfo.sunIntensity === WEATHERS.clear.palette.sunIntensity &&
      boot.weatherInfo.skyTop === WEATHERS.clear.palette.skyTop &&
      boot.weatherInfo.fogColor === WEATHERS.clear.palette.fogColor &&
      boot.weatherInfo.fogNear === 520 &&
      Math.abs(boot.weatherInfo.wearPerLap - 1 / 3) < 1e-12,
    `bootConditions: ${JSON.stringify(boot)}`
  );

  // Every circuit is playable from the picker, and no instanced tree, bush or
  // grass tuft sits inside the track / gravel / barrier / pit envelope. The
  // vegetation generators tag their base meshes `veg:*`; reading each instance
  // matrix's translation and measuring it against the whole centreline catches
  // scenery that lands on another section of a winding lap.
  const circuitSweep = [];
  for (const id of EXPECTED_LAYOUT_IDS) {
    await page.click(`#layout-picker [data-layout="${id}"]`);
    await page.waitForFunction((layoutId) => window.__tarmac.track.id === layoutId, id, {
      timeout: 30000,
    });
    circuitSweep.push(
      await page.evaluate(() => {
        const t = window.__tarmac.track;
        let minDistance = Infinity;
        let worst = null;
        const counts = {};
        t.group.traverse((obj) => {
          if (!obj.isInstancedMesh || !obj.name.startsWith("veg:")) return;
          const arr = obj.instanceMatrix.array;
          counts[obj.name] = (counts[obj.name] ?? 0) + obj.count;
          for (let i = 0; i < obj.count; i += 1) {
            const x = arr[i * 16 + 12];
            const z = arr[i * 16 + 14];
            const d = t.nearest(x, z).distance;
            if (d < minDistance) {
              minDistance = d;
              worst = { mesh: obj.name, x: Math.round(x), z: Math.round(z), d: Math.round(d * 10) / 10 };
            }
          }
        });
        // Built-track sanity: every tangent is a unit vector and the mountain
        // ridge rings enclose the whole centreline instead of cutting across it.
        let minSegment = Infinity;
        let polyLength = 0;
        for (let i = 0; i < t.segments; i += 1) {
          const a = t.points[i];
          const b = t.points[(i + 1) % t.segments];
          const segment = Math.hypot(b.x - a.x, b.z - a.z);
          minSegment = Math.min(minSegment, segment);
          polyLength += segment;
        }
        const unitTangents = t.tangents.every(
          (v) => Math.abs(Math.hypot(v.x, v.z) - 1) < 1e-6
        );
        let trackReach = 0;
        for (const p of t.points) trackReach = Math.max(trackReach, Math.hypot(p.x, p.z));
        const ridges = [];
        t.group.traverse((obj) => {
          if (!obj.isMesh || obj.name !== "ridge") return;
          const pos = obj.geometry.getAttribute("position");
          ridges.push(Math.round(Math.hypot(pos.getX(0), pos.getZ(0)) * 10) / 10);
        });
        ridges.sort((a, b) => a - b);
        return {
          id: t.id,
          length: t.length,
          spec: t.spec,
          abbr: t.abbr,
          name: t.name,
          label: t.label,
          surface: t.surface,
          halfWidth: t.halfWidth,
          minDistance: Math.round(minDistance * 100) / 100,
          worst,
          minSegment: Math.round(minSegment * 100) / 100,
          polyLength: Math.round(polyLength * 1000) / 1000,
          cumEnd: Math.round(t.cum[t.segments] * 1000) / 1000,
          unitTangents,
          trackReach: Math.round(trackReach),
          ridges,
          counts,
          title: document.querySelector(`#layout-picker [data-layout="${t.id}"]`)?.title ?? "",
          nameText: document.getElementById("circuit-name").textContent,
          specText: document.getElementById("circuit-spec").textContent,
          trackLabel: document.getElementById("track-label").textContent,
        };
      })
    );
  }
  check(
    "circuitSweep",
    circuitSweep.length === 24 &&
      circuitSweep.every((entry, index) => {
        const spec = CIRCUIT_SPECS[entry.id];
        return (
          entry.id === EXPECTED_LAYOUT_IDS[index] &&
          spec &&
          // The driven lap, the sampled polyline and the distance table all
          // equal the real official length to the metre (not rounded).
          entry.length === spec.length &&
          Math.abs(entry.polyLength - spec.length) < 0.01 &&
          entry.cumEnd === spec.length &&
          entry.surface === spec.surface &&
          entry.spec === spec.spec &&
          entry.spec.toLowerCase().includes(spec.surface.toLowerCase()) &&
          entry.nameText === LAYOUTS[entry.id].label &&
          entry.specText === spec.spec &&
          entry.specText === entry.spec &&
          entry.trackLabel === `${entry.name} · ${entry.surface}` &&
          entry.title.includes(entry.label) &&
          entry.abbr.length >= 3 &&
          // Tufts keep the tightest clearance (halfWidth + 15); assert a
          // 14 m margin beyond the road edge for every vegetation instance.
          entry.minDistance >= entry.halfWidth + 14 &&
          entry.unitTangents &&
          entry.minSegment > 2 &&
          // Three ridge rings, each at least 400 m outside the furthest
          // centreline point and spaced 400 m apart (the pre-fix inner ring sat
          // 0-2 m from the track on Spa, Jeddah, Baku and Las Vegas).
          entry.ridges.length === 3 &&
          entry.ridges[0] >= entry.trackReach + 400 &&
          entry.ridges[1] >= entry.ridges[0] + 400 &&
          entry.ridges[2] >= entry.ridges[1] + 400 &&
          ["veg:conifer", "veg:broadleaf", "veg:belt", "veg:bush", "veg:tuft"].every(
            (mesh) => entry.counts[mesh] > 0
          )
        );
      }),
    `circuitSweep: ${JSON.stringify(
      circuitSweep.map(({ counts, ...rest }) => rest)
    )}`
  );
  await page.click('#layout-picker [data-layout="monza"]');
  await page.waitForFunction(() => window.__tarmac.track.id === "monza", null, { timeout: 30000 });
  check(
    "difficultyDefault",
    boot.difficulty === "moderate" &&
      boot.difficulties.join(",") === "easy,moderate,hard" &&
      boot.storedDifficulty === null &&
      boot.difficultyBadge === "MODERATE" &&
      boot.difficultyHidden &&
      boot.difficultyButtons.length === 3 &&
      boot.difficultyButtons.every((button) => button.disabled === false) &&
      boot.difficultyButtons.filter((button) => button.active).map((button) => button.id).join(",") ===
        "moderate" &&
      boot.difficultyButtons.find((button) => button.id === "moderate").pressed === "true"
  );

  await page.click('#mode-toggle [data-mode="race"]');
  const raceMode = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    label: document.getElementById("start-label").textContent,
    stored: window.localStorage.getItem("tarmac.mode"),
    active: document.querySelector('#mode-toggle [data-mode="race"]').classList.contains("active"),
  }));
  check(
    "modeToggle",
    raceMode.mode === "race" &&
      raceMode.label === "START RACE" &&
      raceMode.stored === "race" &&
      raceMode.active
  );
  await page.click('#mode-toggle [data-mode="hotlap"]');

  await page.click('#difficulty-toggle [data-difficulty="easy"]');
  const diffEasy = await page.evaluate(() => ({
    value: window.__tarmac.difficulty,
    snapshot: window.__tarmac.snapshot().difficulty,
    stored: window.localStorage.getItem("tarmac.difficulty"),
    badge: document.getElementById("difficulty-badge").textContent,
    badgeHidden: document.getElementById("difficulty-badge").hidden,
    active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
    pressed: document.querySelector('#difficulty-toggle [data-difficulty="easy"]').getAttribute("aria-pressed"),
    otherPressed: document.querySelector('#difficulty-toggle [data-difficulty="moderate"]').getAttribute("aria-pressed"),
    pressedCount: document.querySelectorAll('#difficulty-toggle [aria-pressed="true"]').length,
  }));
  await page.click('#difficulty-toggle [data-difficulty="moderate"]');
  const diffBack = await page.evaluate(() => ({
    value: window.__tarmac.difficulty,
    stored: window.localStorage.getItem("tarmac.difficulty"),
    badge: document.getElementById("difficulty-badge").textContent,
    active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
  }));
  check(
    "difficultyToggle",
    diffEasy.value === "easy" &&
      diffEasy.snapshot === "easy" &&
      diffEasy.stored === "easy" &&
      diffEasy.badge === "EASY" &&
      diffEasy.badgeHidden &&
      diffEasy.active === "easy" &&
      diffEasy.pressed === "true" &&
      diffEasy.otherPressed === "false" &&
      diffEasy.pressedCount === 1 &&
      diffBack.value === "moderate" &&
      diffBack.stored === "moderate" &&
      diffBack.badge === "MODERATE" &&
      diffBack.active === "moderate"
  );

  const beforeChallenge = await page.evaluate(() => ({
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
  }));

  await page.click("#challenges-button");
  await page.waitForSelector("#challenge-modal:not([hidden])");
  const challengeSheet = await page.evaluate(() => ({
    tiles: document.querySelectorAll(".challenge-tile").length,
    dailyKind: document.querySelector(".challenge-tile.daily .challenge-kind")?.textContent,
    meta: document.querySelector(".challenge-tile.daily .challenge-meta")?.textContent,
    daily: window.__tarmac.daily(),
    tune: document.querySelector(".challenge-tile.daily .challenge-tune")?.textContent,
    targets: document.querySelectorAll(".challenge-tile.daily .tier").length,
    startButtons: document.querySelectorAll(".challenge-tile .challenge-start").length,
  }));
  check(
    "challengeSheet",
    challengeSheet.tiles >= 2 &&
      challengeSheet.dailyKind === "daily" &&
      challengeSheet.meta.includes(weatherFor(challengeSheet.daily.weatherId).label) &&
      challengeSheet.meta.includes(`${tyreFor(challengeSheet.daily.tyreId).name} TYRES`) &&
      challengeSheet.meta.includes("3 LAPS") &&
      challengeSheet.targets === 3 &&
      challengeSheet.startButtons >= 2 &&
      challengeSheet.tune.includes("PWR"),
    `challengeSheet: ${JSON.stringify(challengeSheet)}`
  );

  await page.click(".challenge-tile.daily .challenge-start");
  await page.waitForFunction(() => window.__tarmac.snapshot().mode === "challenge", null, {
    timeout: 15000,
  });
  const challengeState = await page.evaluate(() => ({
    snapshot: window.__tarmac.snapshot(),
    challenge: window.__tarmac.challenge,
    modalHidden: document.getElementById("challenge-modal").hidden,
    badge: document.getElementById("mode-badge").textContent,
    label: document.getElementById("start-label").textContent,
    storedMode: window.localStorage.getItem("tarmac.mode"),
    difficulty: window.__tarmac.difficulty,
    difficultyDisabled: Array.from(
      document.querySelectorAll("#difficulty-toggle button")
    ).every((button) => button.disabled),
    difficultyBadgeHidden: document.getElementById("difficulty-badge").hidden,
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
    tyreWear: window.__tarmac.tyreWear,
    conditionsDisabled: Array.from(
      document.querySelectorAll("#tyre-picker [data-tyre], #weather-picker [data-weather]")
    ).every((button) => button.disabled),
    conditionButtons: document.querySelectorAll(
      "#tyre-picker [data-tyre], #weather-picker [data-weather]"
    ).length,
  }));
  check(
    "challengeStart",
    challengeState.challenge &&
      challengeState.snapshot.mode === "challenge" &&
      challengeState.snapshot.layout === challengeState.challenge.layoutId &&
      challengeState.snapshot.car === challengeState.challenge.carId &&
      challengeState.snapshot.weather === challengeState.challenge.weatherId &&
      challengeState.snapshot.tyre === challengeState.challenge.tyreId &&
      challengeState.weather === challengeState.challenge.weatherId &&
      challengeState.tyre === challengeState.challenge.tyreId &&
      challengeState.tyreWear === 0 &&
      challengeState.conditionButtons === 9 &&
      challengeState.conditionsDisabled &&
      challengeState.modalHidden &&
      challengeState.badge === "DAILY" &&
      challengeState.label === "START CHALLENGE" &&
      challengeState.storedMode === "hotlap" &&
      challengeState.difficulty === "moderate" &&
      challengeState.difficultyDisabled &&
      challengeState.difficultyBadgeHidden,
    `challengeStart: ${JSON.stringify(challengeState)}`
  );

  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.keyboard.down("w");
  // The replay buffer samples at 10 Hz off rendered frames. Under software
  // rendering a fixed wall-clock wait can miss the second sample, so hold the
  // throttle until the buffer actually unlocks, then pause.
  await page.waitForFunction(() => window.__tarmac.replayInfo.frames >= 2, null, {
    timeout: 30000,
    polling: 100,
  });
  await page.keyboard.up("w");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__tarmac.snapshot().paused, null, { timeout: 15000 });

  await page.click("#pause-replay");
  await page.waitForFunction(() => window.__tarmac.replayActive, null, { timeout: 10000 });
  const replayOpen = await page.evaluate(() => ({
    info: window.__tarmac.replayInfo,
    visible: !document.getElementById("replay-ui").hidden,
    camera: document.getElementById("replay-camera").textContent,
  }));
  check(
    "replayOpen",
    replayOpen.info.frames >= 2 &&
      replayOpen.info.duration > 0 &&
      replayOpen.visible &&
      replayOpen.camera === "CHASE"
  );

  await page.click("#replay-camera");
  const replayCamera = await page.evaluate(() => ({
    button: document.getElementById("replay-camera").textContent,
  }));
  await page.evaluate(() => {
    const scrub = document.getElementById("replay-scrub");
    scrub.value = String(Number(scrub.max) / 2);
    scrub.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const replaySeek = await page.evaluate(() => window.__tarmac.replayInfo);
  check(
    "replayControls",
    replayCamera.button === "TV" &&
      replaySeek.clock > 0 &&
      replaySeek.clock < replaySeek.duration
  );
  await page.click("#replay-exit");
  const replayClosed = await page.evaluate(() => ({
    active: window.__tarmac.replayActive,
    pause: !document.getElementById("pause-view").hidden,
    hidden: document.getElementById("replay-ui").hidden,
  }));
  check("replayExit", !replayClosed.active && replayClosed.pause && replayClosed.hidden);

  await page.click("#pause-photo");
  await page.waitForFunction(() => window.__tarmac.photoActive, null, { timeout: 10000 });
  const photoOpen = await page.evaluate(() => ({
    visible: !document.getElementById("photo-ui").hidden,
    note: document.getElementById("photo-note").textContent,
  }));
  const photoDownload = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.click("#photo-shot");
  const photoFile = await photoDownload;
  const photoDone = await page.evaluate(() => ({
    active: window.__tarmac.photoActive,
    note: document.getElementById("photo-note").textContent,
  }));
  check(
    "photoMode",
    photoOpen.visible &&
      photoOpen.note.includes("ORBIT") &&
      photoDone.active &&
      photoDone.note === "PHOTO SAVED" &&
      photoFile?.suggestedFilename().startsWith("tarmac-")
  );
  await page.click("#photo-exit");
  await page.click("#quit-button");
  await page.waitForFunction(
    () => !window.__tarmac.snapshot().running && !document.getElementById("menu-view").hidden,
    null,
    { timeout: 15000 }
  );
  const challengeExit = await page.evaluate(() => ({
    mode: window.__tarmac.snapshot().mode,
    layout: window.__tarmac.snapshot().layout,
    car: window.__tarmac.snapshot().car,
    weather: window.__tarmac.weather,
    tyre: window.__tarmac.tyre,
    tyreWear: window.__tarmac.tyreWear,
    chip: document.getElementById("weather-badge").dataset.weather,
    tyreRow: document.getElementById("tyre-row").dataset.tyre,
    badge: document.getElementById("mode-badge").textContent,
    conditionsEnabled: Array.from(
      document.querySelectorAll("#tyre-picker [data-tyre], #weather-picker [data-weather]")
    ).every((button) => !button.disabled),
  }));
  check(
    "challengeExit",
    challengeExit.mode === "hotlap" &&
      challengeExit.layout === beforeChallenge.layout &&
      challengeExit.car === beforeChallenge.car &&
      challengeExit.weather === beforeChallenge.weather &&
      challengeExit.tyre === beforeChallenge.tyre &&
      challengeExit.tyreWear === 0 &&
      challengeExit.chip === beforeChallenge.weather &&
      challengeExit.tyreRow === beforeChallenge.tyre &&
      challengeExit.conditionsEnabled &&
      challengeExit.badge === "PRACTICE",
    `challengeExit: ${JSON.stringify({ challengeExit, beforeChallenge })}`
  );

  await page.click('#mode-toggle [data-mode="race"]');
  await page.click("#start-button");
  await page.waitForFunction(
    () => window.__tarmac.snapshot().running && window.__tarmac.snapshot().mode === "race",
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.waitForFunction(
    () =>
      window.__tarmac.rivalEntries.length === 11 &&
      window.__tarmac.rivalEntries.every((entry) => entry.modelStatus === "ready"),
    null,
    { timeout: 120000 }
  );
  await page.waitForTimeout(250);
  const raceHud = await page.evaluate(() => ({
    rivals: window.__tarmac.rivalEntries.length,
    entries: window.__tarmac.rivalEntries.map((entry) => ({
      carId: entry.carId,
      car: entry.car,
      name: entry.name,
      team: entry.team,
      modelStatus: entry.modelStatus,
      pace: entry.pace,
      difficulty: entry.difficulty,
    })),
    playerCar: window.__tarmac.snapshot().car,
    position: document.getElementById("position").textContent,
    hidden: document.getElementById("position").hidden,
    lapTotal: document.getElementById("lap-total").textContent,
    badge: document.getElementById("mode-badge").textContent,
    difficultyBadge: document.getElementById("difficulty-badge").textContent,
    difficultyHidden: document.getElementById("difficulty-badge").hidden,
    difficultyClass: document.getElementById("difficulty-badge").className,
    difficultyActive: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
    difficultyDisabled: Array.from(
      document.querySelectorAll("#difficulty-toggle button")
    ).every((button) => button.disabled),
  }));
  check(
    "raceGrid",
    raceHud.rivals === 11 &&
      raceHud.entries.every((entry) => entry.modelStatus === "ready") &&
      /^P\d+ \/ 12$/.test(raceHud.position) &&
      !raceHud.hidden &&
      raceHud.badge === "RACE" &&
      raceHud.lapTotal.includes("3") &&
      raceHud.difficultyBadge === "MODERATE" &&
      !raceHud.difficultyHidden &&
      /difficulty moderate/.test(raceHud.difficultyClass) &&
      raceHud.difficultyActive === "moderate" &&
      raceHud.difficultyDisabled
  );
  const rivalCarIds = raceHud.entries.map((entry) => entry.carId);
  check(
    "raceRivalsOfficial",
    raceHud.rivals === 11 &&
      rivalCarIds.length === 11 &&
      new Set(rivalCarIds).size === 11 &&
      rivalCarIds.every((id) => CAR_IDS.includes(id) && id !== raceHud.playerCar) &&
      !rivalCarIds.includes(raceHud.playerCar) &&
      raceHud.entries.every(
        (entry) =>
          entry.difficulty === "moderate" &&
          entry.modelStatus === "ready" &&
          typeof entry.car === "string" &&
          entry.car.length > 0 &&
          entry.name.length > 0 &&
          entry.team.length > 0 &&
          Number.isFinite(entry.pace)
      ) &&
      raceHud.entries.every(
        (entry, index, list) => index === 0 || list[index - 1].pace > entry.pace
      ) &&
      raceHud.entries[0].pace === 0.97
  );

  // Car-to-car clash: armRivalClash puts a faster player right behind a slower
  // rival. Poll every animation frame inside the page so the transient FX and
  // damage HUD are captured on the first frame the hit lands.
  const clash = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const t = window.__tarmac;
        const pre = t.armRivalClash();
        const baseStats = { ...t.stats };
        let frames = 0;
        let maxSparks = 0;
        let maxSmoke = 0;
        const started = performance.now();

        function readHud() {
          const row = document.getElementById("damage");
          const fill = document.getElementById("damage-fill");
          const value = document.getElementById("damage-value");
          const vignette = document.getElementById("damage-vignette");
          return {
            rowHidden: row.hidden,
            value: value.textContent,
            fillWidth: fill.style.width,
            fillColor: getComputedStyle(fill).backgroundColor,
            vignette: Number(vignette.style.opacity),
            warn: row.classList.contains("warn"),
            critical: row.classList.contains("critical"),
          };
        }

        function poll() {
          frames += 1;
          const fx = t.fx;
          maxSparks = Math.max(maxSparks, fx.sparks);
          maxSmoke = Math.max(maxSmoke, fx.smoke);
          const damage = t.damage;
          if (damage > 0) {
            const entries = t.rivalEntries;
            const rival = entries[0];
            const snap = t.snapshot();
            resolve({
              pre,
              baseStats,
              frames,
              maxSparks,
              maxSmoke,
              captured: {
                damage,
                rivalDamage: rival?.damage ?? 0,
                entriesDamage: entries.map((entry) => entry.damage),
                rival: {
                  x: rival?.x,
                  z: rival?.z,
                  speed: rival?.speed,
                  heading: rival?.heading,
                },
                handling: t.handling,
                snapshot: { damage: snap.damage, handling: snap.handling },
                player: { x: t.carState.x, z: t.carState.z, speed: t.carState.speed },
                hud: readHud(),
                fx: { sparks: fx.sparks, smoke: fx.smoke },
              },
            });
            return;
          }
          if (performance.now() - started > 5000) {
            reject(new Error("rival clash did not register damage within 5s"));
            return;
          }
          requestAnimationFrame(poll);
        }
        requestAnimationFrame(poll);
      })
  );

  const clashDamage = clash.captured.damage;
  const clashRounded = Math.round(clashDamage);
  const clashWear = Math.min(1, Math.max(0, clashDamage / 100));
  const damageLoss = { power: 0.24, grip: 0.22, brakes: 0.2, steering: 0.18 };
  const handlingFormula = Object.entries(damageLoss).every(
    ([key, loss]) =>
      Math.abs(clash.captured.handling[key] - clash.baseStats[key] * (1 - loss * clashWear)) < 1e-9
  );
  const handlingLower = Object.keys(damageLoss).every(
    (key) => clash.captured.handling[key] < clash.baseStats[key]
  );
  const separation = Math.hypot(
    clash.captured.player.x - clash.captured.rival.x,
    clash.captured.player.z - clash.captured.rival.z
  );
  const expectedDamageColor =
    clashRounded >= 65
      ? "rgb(255, 74, 66)"
      : clashRounded >= 30
        ? "rgb(255, 179, 71)"
        : "rgb(61, 220, 132)";
  const expectedVignette =
    clashRounded <= 0 ? 0 : Math.min(0.9, 0.16 + (clashRounded / 100) * 0.74);

  check(
    "raceClashPreState",
    clash.pre &&
      clash.pre.damage === 0 &&
      clash.pre.rivalDamage === 0 &&
      clash.pre.damages.player === 0 &&
      clash.pre.damages.rival === 0 &&
      clash.pre.playerSpeed === 30 &&
      clash.pre.rivalSpeed === 12 &&
      clash.pre.speeds.player === 30 &&
      clash.pre.speeds.rival === 12 &&
      clash.pre.gap > 4 &&
      Number.isFinite(clash.pre.positions.player.x) &&
      Number.isFinite(clash.pre.positions.rival.x)
  );
  check(
    "raceClashDamage",
    clashDamage > 5 &&
      clashDamage < 100 &&
      clash.captured.rivalDamage > 0.05 &&
      clash.captured.rivalDamage < 1 &&
      clash.captured.entriesDamage.length === 11 &&
      clash.captured.entriesDamage[0] === clash.captured.rivalDamage &&
      clash.captured.entriesDamage.slice(1).every((value) => value === 0) &&
      Number.isFinite(clash.captured.rival.x) &&
      Number.isFinite(clash.captured.rival.z)
  );
  check(
    "raceClashReaction",
    separation >= 4.4 &&
      clash.captured.player.speed < clash.pre.playerSpeed - 2 &&
      clash.captured.rival.speed > clash.pre.rivalSpeed + 3 &&
      Math.abs(clash.captured.rival.heading - clash.pre.positions.rival.heading) > 1e-4
  );
  check(
    "raceClashHandling",
    handlingFormula &&
      handlingLower &&
      clash.captured.snapshot.damage === clashDamage &&
      JSON.stringify(clash.captured.snapshot.handling) ===
        JSON.stringify(clash.captured.handling)
  );
  check(
    "raceClashHud",
    !clash.captured.hud.rowHidden &&
      clash.captured.hud.value === `${clashRounded}%` &&
      clash.captured.hud.fillWidth === `${clashRounded}%` &&
      clash.captured.hud.fillColor === expectedDamageColor &&
      Math.abs(clash.captured.hud.vignette - expectedVignette) < 0.011 &&
      clash.captured.hud.warn === (clashRounded >= 30 && clashRounded < 65) &&
      clash.captured.hud.critical === (clashRounded >= 65)
  );
  check(
    "raceClashFx",
    clash.captured.fx.sparks > 0 &&
      clash.captured.fx.smoke > 0 &&
      clash.maxSparks > 0 &&
      clash.maxSmoke > 0
  );

  const clashReset = await page.evaluate(() => {
    const t = window.__tarmac;
    t.startEngine();
    const mode = t.snapshot().mode;
    const running = t.snapshot().running;
    const reset = {
      damage: t.damage,
      handling: t.handling,
      stats: t.stats,
      fx: t.fx,
      rivalDamages: t.rivalEntries.map((entry) => entry.damage),
      snapshot: t.snapshot(),
      hud: {
        value: document.getElementById("damage-value").textContent,
        fillWidth: document.getElementById("damage-fill").style.width,
        vignette: document.getElementById("damage-vignette").style.opacity,
      },
    };
    t.skipCountdown();
    return { mode, running, reset };
  });
  check(
    "raceClashReset",
    clashReset.mode === "race" &&
      clashReset.running &&
      clashReset.reset.damage === 0 &&
      clashReset.reset.snapshot.damage === 0 &&
      clashReset.reset.rivalDamages.length === 11 &&
      clashReset.reset.rivalDamages.every((value) => value === 0) &&
      JSON.stringify(clashReset.reset.handling) === JSON.stringify(clashReset.reset.stats) &&
      JSON.stringify(clashReset.reset.snapshot.handling) === JSON.stringify(clashReset.reset.stats) &&
      clashReset.reset.fx.sparks === 0 &&
      clashReset.reset.fx.smoke === 0 &&
      clashReset.reset.hud.value === "0%" &&
      clashReset.reset.hud.fillWidth === "0%" &&
      clashReset.reset.hud.vignette === "0"
  );

  // 100% damage retires the car: throttle is ignored, brakes bring it to a stop
  // without reversing, and the race ends with a DNF classification.
  await page.keyboard.down("w");
  const retire = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const t = window.__tarmac;
        const index = 6;
        t.parkAt(index);
        const tan = t.track.tangents[index];
        const heading = Math.atan2(tan.x, tan.z);
        const speed = 38;
        t.carState.heading = heading;
        t.carState.vx = tan.x * speed;
        t.carState.vz = tan.z * speed;
        t.carState.speed = speed;
        t.carState.vF = speed;
        t.carState.vR = 0;
        const damage = t.setDamage(100);
        const immediate = {
          damage,
          retired: t.retired,
          snapshot: t.snapshot(),
          damageValue: document.getElementById("damage-value").textContent,
          damageClasses: document.getElementById("damage").className,
          fillColor: getComputedStyle(document.getElementById("damage-fill")).backgroundColor,
          fillInline: document.getElementById("damage-fill").style.backgroundColor,
        };
        const samples = [];
        const started = performance.now();
        function poll() {
          const snap = t.snapshot();
          samples.push({
            speed: snap.speed,
            vF: t.carState.vF,
            retired: snap.retired,
            raceFinished: snap.raceFinished,
            damage: snap.damage,
            position: snap.position,
            raceClock: snap.raceClock,
          });
          if (t.resultsVisible) {
            const rows = Array.from(document.querySelectorAll("#results-list .result-row"));
            const lastRow = rows.at(-1);
            resolve({
              immediate,
              samples,
              final: {
                speed: snap.speed,
                vF: t.carState.vF,
                retired: snap.retired,
                raceFinished: snap.raceFinished,
                position: snap.position,
                running: snap.running,
                paused: snap.paused,
                damage: snap.damage,
              },
              results: {
                eyebrow: document.getElementById("results-eyebrow").textContent,
                title: document.getElementById("results-title").textContent,
                subtitle: document.getElementById("results-subtitle").textContent,
                rows: rows.length,
                playerRows: document.querySelectorAll("#results-list .result-row.player").length,
                retiredRows: document.querySelectorAll("#results-list .result-row.retired").length,
                lastRowText: lastRow?.textContent ?? "",
                lastRowClass: lastRow?.className ?? "",
                stats: Array.from(document.querySelectorAll("#results-stats .result-stat")).map(
                  (item) => item.textContent
                ),
                shareHidden: document.getElementById("results-share-row").hidden,
              },
            });
            return;
          }
          if (performance.now() - started > 20000) {
            reject(new Error("retired car did not finish within 20s"));
            return;
          }
          requestAnimationFrame(poll);
        }
        requestAnimationFrame(poll);
      })
  );
  await page.keyboard.up("w");
  check(
    "retireTrigger",
    retire.immediate.damage === 100 &&
      retire.immediate.retired &&
      retire.immediate.snapshot.retired &&
      retire.immediate.snapshot.damage === 100 &&
      retire.immediate.damageValue === "RETIRED" &&
      retire.immediate.damageClasses.includes("critical") &&
      retire.immediate.damageClasses.includes("retired") &&
      retire.immediate.fillInline === "rgb(255, 74, 66)",
    `retireTrigger: ${JSON.stringify(retire.immediate)}`
  );
  const retireSpeeds = retire.samples.map((sample) => sample.speed);
  check(
    "retireStopsCar",
    retire.samples.length >= 2 &&
      retire.samples[0].speed > 20 &&
      retire.samples[0].retired === true &&
      retireSpeeds.every((speed, i) => i === 0 || speed <= retireSpeeds[i - 1] + 0.05) &&
      retireSpeeds.some((speed) => speed < 12) &&
      retireSpeeds.at(-1) < 0.45 &&
      retire.samples.every((sample) => sample.vF > -0.75 && sample.raceClock >= 0) &&
      retire.final.speed < 0.45 &&
      retire.final.vF > -0.6 &&
      retire.final.retired &&
      retire.final.raceFinished &&
      retire.final.paused &&
      retire.final.position === 12
  );
  check(
    "retireResults",
    retire.results.eyebrow === "RETIRED · RACE OVER" &&
      retire.results.title === "DNF" &&
      retire.results.subtitle.includes("DAMAGE 100%") &&
      retire.results.subtitle.includes("MODERATE") &&
      retire.results.rows === 12 &&
      retire.results.playerRows === 1 &&
      retire.results.retiredRows === 1 &&
      retire.results.lastRowClass.includes("player") &&
      retire.results.lastRowClass.includes("retired") &&
      retire.results.lastRowText.includes("P12") &&
      retire.results.lastRowText.includes("DNF") &&
      retire.results.lastRowText.includes("TARMAC · RETIRED") &&
      retire.results.stats.length === 4 &&
      retire.results.stats.some((text) => text.includes("YOUR TIME") && text.includes("DNF")) &&
      retire.results.stats.some(
        (text) =>
          text.includes("FIELD") && text.includes("12 CARS") && text.includes("MODERATE")
      ) &&
      retire.results.stats.some((text) => text.includes("MEDAL") && text.includes("—")) &&
      !retire.results.shareHidden
  );

  await page.click("#results-garage");
  await page.waitForFunction(
    () => !window.__tarmac.snapshot().running && !document.getElementById("menu-view").hidden,
    null,
    { timeout: 15000 }
  );

  // Three difficulty modes: selecting one persists, locks once the race starts,
  // and scales every rival's target pace from easy through moderate to hard.
  const difficultyRuns = [];
  for (const id of ["easy", "moderate", "hard"]) {
    await page.click(`#difficulty-toggle [data-difficulty="${id}"]`);
    const garage = await page.evaluate(() => ({
      value: window.__tarmac.difficulty,
      snapshot: window.__tarmac.snapshot().difficulty,
      stored: window.localStorage.getItem("tarmac.difficulty"),
      active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
      pressed: Array.from(
        document.querySelectorAll("#difficulty-toggle [data-difficulty]")
      )
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.dataset.difficulty),
      disabled: Array.from(
        document.querySelectorAll("#difficulty-toggle button")
      ).some((button) => button.disabled),
      badge: document.getElementById("difficulty-badge").textContent,
    }));
    await page.click("#start-button");
    await page.waitForFunction(
      () =>
        window.__tarmac.snapshot().running && window.__tarmac.snapshot().mode === "race",
      null,
      { timeout: 15000 }
    );
    const running = await page.evaluate(() => {
      const t = window.__tarmac;
      const other = t.difficulty === "hard" ? "easy" : "hard";
      const before = t.difficulty;
      const locked = t.setDifficulty(other);
      const entries = t.rivalEntries;
      return {
        value: t.difficulty,
        snapshot: t.snapshot().difficulty,
        badge: document.getElementById("difficulty-badge").textContent,
        badgeHidden: document.getElementById("difficulty-badge").hidden,
        badgeClass: document.getElementById("difficulty-badge").className,
        disabled: Array.from(
          document.querySelectorAll("#difficulty-toggle button")
        ).every((button) => button.disabled),
        active: document.querySelector("#difficulty-toggle .active")?.dataset.difficulty,
        locked: locked === false && t.difficulty === before,
        count: entries.length,
        entriesDifficulty: entries.every((entry) => entry.difficulty === before),
        paces: entries.map((entry) => entry.pace),
      };
    });
    await page.evaluate(() => window.__tarmac.quitToMenu());
    await page.waitForFunction(() => !window.__tarmac.snapshot().running, null, {
      timeout: 15000,
    });
    difficultyRuns.push({ id, garage, running });
  }
  await page.click('#difficulty-toggle [data-difficulty="moderate"]');
  const DIFFICULTY_SPECS = [
    ["easy", 0.88, 0.009],
    ["moderate", 0.97, 0.008],
    ["hard", 1.035, 0.006],
  ];
  check(
    "difficultyScaling",
    difficultyRuns.length === 3 &&
      difficultyRuns.every((run, index) => {
        const [id, base, step] = DIFFICULTY_SPECS[index];
        const paces = run.running.paces;
        return (
          run.id === id &&
          run.garage.value === id &&
          run.garage.snapshot === id &&
          run.garage.stored === id &&
          run.garage.active === id &&
          run.garage.pressed.join(",") === id &&
          run.garage.disabled === false &&
          run.garage.badge === id.toUpperCase() &&
          run.running.value === id &&
          run.running.snapshot === id &&
          run.running.badge === id.toUpperCase() &&
          !run.running.badgeHidden &&
          run.running.badgeClass.includes(`difficulty ${id}`) &&
          run.running.disabled &&
          run.running.active === id &&
          run.running.locked &&
          run.running.count === 11 &&
          run.running.entriesDifficulty &&
          paces.length === 11 &&
          Math.abs(paces[0] - base) < 1e-9 &&
          paces.every((pace, i) => Math.abs(pace - (base - step * i)) < 1e-9)
        );
      }) &&
      difficultyRuns[0].running.paces.every(
        (pace, i) =>
          pace < difficultyRuns[1].running.paces[i] &&
          difficultyRuns[1].running.paces[i] < difficultyRuns[2].running.paces[i]
      )
  );

  // Switching the player's car in race mode rebuilds the field from the other
  // eleven official bodies, so the new player car is excluded and the old one
  // joins the grid.
  const beforeCar = await page.evaluate(() => window.__tarmac.snapshot().car);
  await page.click('[data-car="bmw"]');
  await page.waitForFunction(
    (prev) =>
      window.__tarmac.snapshot().car === "bmw" &&
      window.__tarmac.snapshot().car !== prev &&
      window.__tarmac.modelStatus !== "loading",
    beforeCar,
    { timeout: 90000 }
  );
  await page.click("#start-button");
  await page.waitForFunction(() => window.__tarmac.snapshot().running, null, {
    timeout: 15000,
  });
  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.waitForFunction(
    () =>
      window.__tarmac.rivalEntries.length === 11 &&
      window.__tarmac.rivalEntries.every((entry) => entry.modelStatus === "ready"),
    null,
    { timeout: 120000 }
  );
  const swapField = await page.evaluate(() => ({
    car: window.__tarmac.snapshot().car,
    modelStatus: window.__tarmac.modelStatus,
    carIds: window.__tarmac.rivalEntries.map((entry) => entry.carId),
    statuses: window.__tarmac.rivalEntries.map((entry) => entry.modelStatus),
    difficulty: window.__tarmac.difficulty,
    badge: document.getElementById("difficulty-badge").textContent,
  }));
  check(
    "raceCarSwap",
    beforeCar === "f26" &&
      swapField.car === "bmw" &&
      swapField.modelStatus === "ready" &&
      swapField.carIds.length === 11 &&
      new Set(swapField.carIds).size === 11 &&
      !swapField.carIds.includes("bmw") &&
      swapField.carIds.includes(beforeCar) &&
      swapField.statuses.every((status) => status === "ready") &&
      swapField.difficulty === "moderate" &&
      swapField.badge === "MODERATE"
  );

  await page.evaluate(() => window.__tarmac.finishRace());
  await page.waitForFunction(() => window.__tarmac.resultsVisible, null, { timeout: 15000 });
  const raceResult = await page.evaluate(() => ({
    eyebrow: document.getElementById("results-eyebrow").textContent,
    title: document.getElementById("results-title").textContent,
    rows: document.querySelectorAll("#results-list .result-row").length,
    playerRows: document.querySelectorAll("#results-list .result-row.player").length,
    retiredRows: document.querySelectorAll("#results-list .result-row.retired").length,
    stats: document.querySelectorAll("#results-stats .result-stat").length,
    shareHidden: document.getElementById("results-share-row").hidden,
    retired: window.__tarmac.snapshot().retired,
  }));
  check(
    "raceResults",
    raceResult.eyebrow === "RACE COMPLETE" &&
      /^P(?:[1-9]|1[0-2])$/.test(raceResult.title) &&
      raceResult.rows === 12 &&
      raceResult.playerRows === 1 &&
      raceResult.retiredRows === 0 &&
      raceResult.stats === 4 &&
      !raceResult.shareHidden &&
      raceResult.retired === false
  );

  await page.click("#results-card-button");
  await page.waitForSelector("#share-modal:not([hidden])");
  const card = await page.evaluate(() => {
    const canvas = document.getElementById("share-canvas");
    const pixel = canvas.getContext("2d").getImageData(2, 2, 1, 1).data;
    return {
      width: canvas.width,
      height: canvas.height,
      alpha: pixel[3],
      data: canvas.toDataURL("image/png").length,
    };
  });
  const shareDownload = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.click("#share-download");
  const shareFile = await shareDownload;
  check(
    "shareCard",
    card.width === 1200 &&
      card.height === 630 &&
      card.alpha === 255 &&
      card.data > 5000 &&
      shareFile?.suggestedFilename().endsWith(".png")
  );
  await page.click("#share-close");
  await page.click("#results-garage");
  await page.waitForFunction(() => !document.getElementById("menu-view").hidden, null, {
    timeout: 15000,
  });

  // Weather reaches the AI field: switching the garage to heavy rain and wets
  // rebuilds the cached rival grid under the wet pace profile, and the race
  // HUD shows the conditions.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("heavy_rain");
    t.setTyre("wet");
  });
  await page.click("#start-button");
  await page.waitForFunction(
    () => window.__tarmac.snapshot().running && window.__tarmac.snapshot().mode === "race",
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.waitForFunction(
    () =>
      window.__tarmac.rivalEntries.length === 11 &&
      window.__tarmac.rivalEntries.every((entry) => entry.modelStatus === "ready"),
    null,
    { timeout: 120000 }
  );
  const wetRace = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      weather: t.weather,
      tyre: t.tyre,
      rivalWeather: t.rivalWeather,
      info: t.weatherInfo,
      handling: t.handling,
      stats: t.stats,
      rivals: t.rivalEntries.length,
      paces: t.rivalEntries.map((entry) => entry.pace),
      chip: document.getElementById("weather-badge").dataset.weather,
      weatherLabel: document.getElementById("weather-label").textContent,
      weatherGrip: document.getElementById("weather-grip").textContent,
      tyreRow: document.getElementById("tyre-row").dataset.tyre,
      tyreDot: document.getElementById("tyre-dot").textContent,
      tyreName: document.getElementById("tyre-name").textContent,
      tyreLife: document.getElementById("tyre-life").textContent,
    };
  });
  check(
    "raceWeather",
    wetRace.weather === "heavy_rain" &&
      wetRace.tyre === "wet" &&
      wetRace.rivalWeather === "heavy_rain" &&
      wetRace.rivals === 11 &&
      wetRace.paces.every((pace, i) => Math.abs(pace - (0.97 - 0.008 * i)) < 1e-9) &&
      wetRace.info.wetness === 0.95 &&
      wetRace.info.appliedWetness === 0.95 &&
      wetRace.info.rainVisible === true &&
      wetRace.info.rainCount === 1100 &&
      Math.abs(wetRace.info.gripFactor - 0.852) < 1e-12 &&
      Math.abs(wetRace.handling.grip - wetRace.stats.grip * 0.852) < 1e-9 &&
      Math.abs(wetRace.handling.power - wetRace.stats.power * 0.816) < 1e-9 &&
      Math.abs(wetRace.handling.brakes - wetRace.stats.brakes * 0.74) < 1e-9 &&
      Math.abs(wetRace.handling.steering - wetRace.stats.steering * 0.93) < 1e-9 &&
      wetRace.chip === "heavy_rain" &&
      wetRace.weatherLabel === "HEAVY RAIN" &&
      wetRace.weatherGrip === "85% GRIP" &&
      wetRace.tyreRow === "wet" &&
      wetRace.tyreDot === "W" &&
      wetRace.tyreName === "WET" &&
      wetRace.tyreLife === "100%",
    `raceWeather: ${JSON.stringify(wetRace)}`
  );
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.quitToMenu();
    t.setWeather("clear");
    t.setTyre("medium");
  });
  await page.waitForFunction(
    () =>
      !window.__tarmac.snapshot().running &&
      window.__tarmac.weather === "clear" &&
      window.__tarmac.tyre === "medium",
    null,
    { timeout: 15000 }
  );

  // Ghost + medal round trip in hotlap.
  await page.click('#mode-toggle [data-mode="hotlap"]');
  const syntheticTime = await page.evaluate(() => {
    const t = window.__tarmac.track;
    const car = window.__tarmac.snapshot().car;
    const n = 120;
    const samples = [];
    for (let i = 0; i <= n; i += 1) {
      const index = Math.min(t.segments - 1, Math.round((t.segments * i) / n));
      const point = t.points[index];
      const tangent = t.tangents[index];
      samples.push([
        Number((i * 0.7).toFixed(3)),
        Number(((t.length * i) / n).toFixed(1)),
        point.x,
        point.z,
        Math.atan2(tangent.x, tangent.z),
      ]);
    }
    window.localStorage.setItem(
      `tarmac.ghost.hotlap.${t.id}.${car}`,
      JSON.stringify({ v: 1, time: n * 0.7, car, layout: t.id, samples })
    );
    return n * 0.7;
  });
  await page.click("#start-button");
  await page.waitForFunction(() => window.__tarmac.snapshot().running, null, { timeout: 15000 });
  const ghostLoaded = await page.evaluate(() => window.__tarmac.ghostInfo);
  check(
    "ghostLoaded",
    ghostLoaded &&
      Math.abs(ghostLoaded.time - syntheticTime) < 0.01 &&
      ghostLoaded.samples === 121
  );

  await page.evaluate(() => window.__tarmac.skipCountdown());
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.__tarmac.snapshot().progress > 12, null, {
    timeout: 90000,
  });
  const ghostLive = await page.evaluate(() => ({
    visible: window.__tarmac.ghostVisible,
    label: document.getElementById("delta-label").textContent,
    delta: document.getElementById("delta").textContent,
  }));
  await page.keyboard.up("w");
  check(
    "liveDelta",
    ghostLive.visible && ghostLive.label === "LIVE" && /^[+-]\d+\.\d{3}$/.test(ghostLive.delta)
  );

  await page.evaluate(() => window.__tarmac.armLap());
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.__tarmac.snapshot().lap === 2, null, { timeout: 60000 });
  await page.keyboard.up("w");
  const medalState = await page.evaluate(() => ({
    earned: window.__tarmac.medals.earned,
    row: document.querySelector('#medals [data-medal="gold"]').classList.contains("earned"),
    stored: window.localStorage.getItem(`tarmac.medals.${window.__tarmac.track.id}`),
  }));
  check(
    "medalSaved",
    medalState.earned === "gold" && medalState.row && medalState.stored === "gold"
  );

  // Shared challenge link boots straight into the fixed event.
  const sharedDailyKey = await page.evaluate(() => window.__tarmac.daily().key);
  await page.goto(`${baseUrl}?daily=${sharedDailyKey}`, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__tarmac?.snapshot().mode === "challenge",
    null,
    { timeout: 30000 }
  );
  const shared = await page.evaluate(() => {
    const daily = window.__tarmac.daily();
    return {
      id: window.__tarmac.challenge?.id,
      layout: window.__tarmac.snapshot().layout,
      car: window.__tarmac.snapshot().car,
      expectedId: daily.id,
      expectedLayout: daily.layoutId,
      expectedCar: daily.carId,
      storedMode: window.localStorage.getItem("tarmac.mode"),
    };
  });
  check(
    "sharedChallenge",
    shared.id === `daily-${sharedDailyKey}` &&
      shared.id === shared.expectedId &&
      shared.layout === shared.expectedLayout &&
      shared.car === shared.expectedCar &&
      shared.storedMode === "hotlap"
  );

  // ----------------------------------------------- weather and tyres (UI)
  // The shared challenge just ran on a clean profile, so clear the two stored
  // condition keys and reload to prove a fresh profile opens on clear/medium.
  function readConditions() {
    const t = window.__tarmac;
    const chip = document.getElementById("weather-badge");
    const row = document.getElementById("tyre-row");
    const note = document.getElementById("tyre-note");
    const life = document.getElementById("tyre-life");
    const dot = document.getElementById("tyre-dot");
    const fill = document.getElementById("tyre-fill");
    const lifeFill = document.getElementById("tyre-life-fill");
    const weatherNote = document.getElementById("weather-note");
    const buttons = Array.from(
      document.querySelectorAll(
        "#tyre-picker [data-tyre], #weather-picker [data-weather]"
      )
    );
    const snapshot = t.snapshot();
    return {
      mode: snapshot.mode,
      running: snapshot.running,
      paused: snapshot.paused,
      layout: snapshot.layout,
      car: snapshot.car,
      weather: t.weather,
      tyre: t.tyre,
      tyreWear: t.tyreWear,
      storedWeather: window.localStorage.getItem("tarmac.weather"),
      storedTyre: window.localStorage.getItem("tarmac.tyre"),
      snapshot: {
        weather: snapshot.weather,
        tyre: snapshot.tyre,
        tyreWear: snapshot.tyreWear,
      },
      handling: t.handling,
      stats: t.stats,
      info: t.weatherInfo,
      trackFogFar: t.track.fogFar,
      trackLength: t.track.length,
      chip: chip.dataset.weather,
      chipTitle: chip.title,
      weatherLabel: document.getElementById("weather-label").textContent,
      weatherGrip: document.getElementById("weather-grip").textContent,
      weatherNote: weatherNote.textContent,
      tyreRow: row.dataset.tyre,
      tyreWorn: row.classList.contains("worn"),
      tyreDot: dot.textContent,
      tyreDotColor: dot.style.getPropertyValue("--tyre"),
      tyreName: document.getElementById("tyre-name").textContent,
      tyreLife: life.textContent,
      tyreLifeLow: life.classList.contains("low"),
      tyreLifeColor: getComputedStyle(life).color,
      keyColor: getComputedStyle(row.querySelector(".tyre-head .key")).color,
      tyreFill: fill.style.width,
      tyreFillColor: fill.style.backgroundColor,
      tyreNote: note.textContent,
      tyreTone: note.dataset.tone,
      tyreNoteTitle: note.title,
      dryVal: document.getElementById("tyre-dry-val").textContent,
      wetVal: document.getElementById("tyre-wet-val").textContent,
      lifeVal: document.getElementById("tyre-life-val").textContent,
      lifeFill: lifeFill.style.width,
      lifeFillColor: lifeFill.style.backgroundColor,
      activeTyre: document.querySelector("#tyre-picker .active")?.dataset.tyre ?? null,
      activeWeather:
        document.querySelector("#weather-picker .active")?.dataset.weather ?? null,
      pressedTyres: Array.from(document.querySelectorAll("#tyre-picker [data-tyre]"))
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.dataset.tyre),
      pressedWeather: Array.from(
        document.querySelectorAll("#weather-picker [data-weather]")
      )
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.dataset.weather),
      enabledConditions: buttons.every((button) => !button.disabled),
      disabledConditions: buttons.filter((button) => button.disabled).length,
      conditionButtons: buttons.length,
    };
  }
  const hexToRgb = (hex) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  // Handling multipliers must sit exactly on top of the tuned base stats, and
  // the HUD/garage readouts must agree with the pure model for the same wear.
  function matchesFactors(state, weatherId, tyreId, wear) {
    const f = conditionFactors(weatherId, tyreId, wear);
    return (
      state.weather === weatherId &&
      state.tyre === tyreId &&
      Math.abs(state.handling.grip - state.stats.grip * f.grip) < 1e-9 &&
      Math.abs(state.handling.power - state.stats.power * f.power) < 1e-9 &&
      Math.abs(state.handling.brakes - state.stats.brakes * f.brakes) < 1e-9 &&
      Math.abs(state.handling.steering - state.stats.steering * f.steering) < 1e-9 &&
      Math.abs(state.info.gripFactor - f.grip) < 1e-12 &&
      Math.abs(state.info.gripRatio - f.gripRatio) < 1e-12 &&
      Math.abs(state.info.wearPerLap - f.wearPerLap) < 1e-12 &&
      Math.abs(state.info.grip - state.stats.grip * f.grip) < 1e-9 &&
      Math.abs(state.info.baseGrip - state.stats.grip) < 1e-12 &&
      state.weatherGrip === `${formatWeatherGrip(f.grip)} GRIP`
    );
  }
  function matchesConditionUi(state, weatherId, tyreId, wear = 0) {
    const weather = WEATHERS[weatherId];
    const tyre = TYRES[tyreId];
    const status = tyreStatus(tyreId, weatherId);
    const factors = conditionFactors(weatherId, tyreId, wear);
    const life = Math.max(0, Math.min(100, Math.round((1 - wear) * 100)));
    const worn = wear >= 0.85;
    const rgb = hexToRgb(tyre.color);
    return (
      state.snapshot.weather === weatherId &&
      state.snapshot.tyre === tyreId &&
      state.chip === weatherId &&
      state.chipTitle === weather.detail &&
      state.weatherLabel === weather.label &&
      state.weatherGrip === `${formatWeatherGrip(factors.grip)} GRIP` &&
      state.weatherNote === weather.detail &&
      state.tyreRow === tyreId &&
      state.tyreWorn === worn &&
      state.tyreDot === tyre.code &&
      state.tyreDotColor === tyre.color &&
      state.tyreName === tyre.name &&
      state.tyreLife === `${life}%` &&
      state.tyreLifeLow === worn &&
      state.tyreFill === `${life}%` &&
      state.tyreFillColor === rgb &&
      state.tyreNote === `${tyre.name} · ${status.label} · ${tyre.blurb}` &&
      state.tyreTone === status.tone &&
      state.tyreNoteTitle === tyre.detail &&
      state.dryVal === formatWeatherGrip(tyreGripAtWetness(tyreId, 0)) &&
      state.wetVal === formatWeatherGrip(tyreGripAtWetness(tyreId, 1)) &&
      state.lifeVal === `${life}%` &&
      state.lifeFill === `${life}%` &&
      state.lifeFillColor === rgb &&
      state.activeTyre === tyreId &&
      state.activeWeather === weatherId &&
      state.pressedTyres.join(",") === tyreId &&
      state.pressedWeather.join(",") === weatherId &&
      state.tyreLifeColor === (worn ? "rgb(255, 140, 132)" : "rgb(217, 221, 226)") &&
      (!worn || state.keyColor === "rgb(255, 140, 132)")
    );
  }
  function matchesScene(state, weatherId) {
    const p = WEATHERS[weatherId].palette;
    return (
      state.info.sunStrength === p.sunStrength &&
      state.info.skyTop === p.skyTop &&
      state.info.sunIntensity === p.sunIntensity &&
      state.info.fogColor === p.fogColor &&
      Math.abs(state.info.fogNear - 520 * p.fogNear) < 1e-9 &&
      Math.abs(state.info.fogFar - state.trackFogFar * p.fogFar) < 1e-9 &&
      state.info.exposure === p.exposure
    );
  }
  function matchesWeatherBody(state, weatherId) {
    const w = WEATHERS[weatherId];
    return (
      state.info.weather === weatherId &&
      state.info.weatherLabel === w.label &&
      state.info.wetness === w.wetness &&
      state.info.rain === w.rain &&
      state.info.rainVisible === w.rain > 0 &&
      state.info.rainCount === Math.round(1100 * w.rain) &&
      Math.abs(state.info.appliedWetness - w.wetness) < 1e-9
    );
  }
  function matchesTyreBody(state, tyreId, wear) {
    const tyre = TYRES[tyreId];
    return (
      state.info.tyre === tyreId &&
      state.info.tyreName === tyre.name &&
      state.info.tyreCode === tyre.code &&
      state.info.wear === wear &&
      state.tyreWear === wear &&
      state.snapshot.tyreWear === wear
    );
  }

  await page.evaluate(() => {
    window.localStorage.removeItem("tarmac.weather");
    window.localStorage.removeItem("tarmac.tyre");
  });
  await page.goto(baseUrl, { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page
    .waitForFunction(
      () => {
        const status = window.__tarmac?.modelStatus;
        return status && status !== "loading";
      },
      null,
      { timeout: 60000 }
    )
    .catch(() => {});
  await page.waitForTimeout(700);

  const wxSetup = await page.evaluate(() => ({
    tyreOptions: Array.from(document.querySelectorAll("#tyre-picker [data-tyre]")).map(
      (button) => button.dataset.tyre
    ),
    weatherOptions: Array.from(
      document.querySelectorAll("#weather-picker [data-weather]")
    ).map((button) => button.dataset.weather),
    swatches: document.querySelectorAll("#weather-picker .weather-swatch").length,
    badges: Array.from(document.querySelectorAll("#tyre-picker .tyre-badge")).map(
      (badge) => badge.textContent
    ),
    tabs: Array.from(document.querySelectorAll(".config-tabs [data-tab]")).map(
      (button) => button.dataset.tab
    ),
    tabLabels: Array.from(document.querySelectorAll(".config-tabs [data-tab]")).map(
      (button) => button.textContent.trim()
    ),
    panels: Array.from(document.querySelectorAll(".tab-panel")).map(
      (panel) => panel.dataset.panel
    ),
    weatherBlurbs: Array.from(
      document.querySelectorAll("#weather-picker [data-weather] em")
    ).map((node) => node.textContent),
    tyreBlurbs: Array.from(document.querySelectorAll("#tyre-picker [data-tyre] em")).map(
      (node) => node.textContent
    ),
  }));
  const wxBoot = await page.evaluate(readConditions);
  check(
    "wxBoot",
    wxSetup.tyreOptions.join(",") === TYRE_ORDER.join(",") &&
      wxSetup.weatherOptions.join(",") === WEATHER_ORDER.join(",") &&
      wxSetup.swatches === 4 &&
      wxSetup.badges.join("") === "SMHIW" &&
      wxSetup.tabs.join(",") === "paint,wheels,tune,tyres,driver" &&
      wxSetup.tabLabels.join(",") === "PAINT,WHEELS,TUNE,TYRES,DRIVER" &&
      wxSetup.panels.join(",") === "paint,wheels,tune,tyres,driver" &&
      wxSetup.weatherBlurbs.join("|") ===
        WEATHER_ORDER.map((id) => WEATHERS[id].blurb).join("|") &&
      wxSetup.tyreBlurbs.join("|") === TYRE_ORDER.map((id) => TYRES[id].blurb).join("|") &&
      wxBoot.mode === "hotlap" &&
      wxBoot.running === false &&
      wxBoot.storedWeather === null &&
      wxBoot.storedTyre === null &&
      wxBoot.tyreWear === 0 &&
      JSON.stringify(wxBoot.handling) === JSON.stringify(wxBoot.stats) &&
      wxBoot.enabledConditions &&
      wxBoot.conditionButtons === 9 &&
      matchesFactors(wxBoot, "clear", "medium", 0) &&
      matchesConditionUi(wxBoot, "clear", "medium", 0) &&
      matchesScene(wxBoot, "clear") &&
      matchesWeatherBody(wxBoot, "clear") &&
      matchesTyreBody(wxBoot, "medium", 0) &&
      wxBoot.info.gripFactor === 1 &&
      Math.abs(wxBoot.info.gripRatio - 1 / 1.06) < 1e-12 &&
      wxBoot.weatherGrip === "100% GRIP" &&
      wxBoot.tyreNote === "MEDIUM · MATCHED · Balanced pace · race default" &&
      wxBoot.tyreTone === "matched",
    `wxBoot: ${JSON.stringify({ wxSetup, wxBoot })}`
  );

  // The TYRES tab reveals both condition pickers; its panel animates in.
  await page.click('.config-tabs [data-tab="tyres"]');
  await page.waitForFunction(
    () => {
      const panel = document.querySelector('.tab-panel[data-panel="tyres"]');
      return panel && !panel.hidden && Number(getComputedStyle(panel).opacity) > 0.99;
    },
    null,
    { timeout: 15000 }
  );
  const tyresTab = await page.evaluate(() => ({
    panelsVisible: Array.from(document.querySelectorAll(".tab-panel"))
      .filter((node) => !node.hidden)
      .map((node) => node.dataset.panel),
    opacity: Number(
      getComputedStyle(document.querySelector('.tab-panel[data-panel="tyres"]')).opacity
    ),
    tab: document.querySelector(".config-tabs .active")?.dataset.tab,
    selected: Array.from(document.querySelectorAll(".config-tabs [data-tab]"))
      .filter((button) => button.getAttribute("aria-selected") === "true")
      .map((button) => button.dataset.tab),
  }));
  check(
    "tyresTab",
    tyresTab.panelsVisible.join(",") === "tyres" &&
      tyresTab.opacity > 0.99 &&
      tyresTab.tab === "tyres" &&
      tyresTab.selected.join(",") === "tyres",
    `tyresTab: ${JSON.stringify(tyresTab)}`
  );

  // Real clicks on the pickers: heavy rain + full wets, visibly stored.
  await page.click('#weather-picker [data-weather="heavy_rain"]');
  await page.click('#tyre-picker [data-tyre="wet"]');
  const heavy = await page.evaluate(readConditions);
  check(
    "wxHeavyUI",
    heavy.storedWeather === "heavy_rain" &&
      heavy.storedTyre === "wet" &&
      heavy.tyreWear === 0 &&
      heavy.enabledConditions &&
      matchesFactors(heavy, "heavy_rain", "wet", 0) &&
      matchesConditionUi(heavy, "heavy_rain", "wet", 0) &&
      matchesScene(heavy, "heavy_rain") &&
      matchesWeatherBody(heavy, "heavy_rain") &&
      matchesTyreBody(heavy, "wet", 0) &&
      heavy.info.wetness === 0.95 &&
      heavy.info.rain === 1 &&
      heavy.info.rainVisible === true &&
      heavy.info.rainCount === 1100 &&
      heavy.info.appliedWetness === 0.95 &&
      heavy.info.sunStrength === 0 &&
      heavy.info.skyTop === 0x2b333d &&
      heavy.info.sunIntensity === 0.45 &&
      heavy.info.fogColor === 0x6b7580 &&
      Math.abs(heavy.info.fogNear - 520 * 0.38) < 1e-9 &&
      Math.abs(heavy.info.fogFar - heavy.trackFogFar * 0.48) < 1e-9 &&
      heavy.info.exposure === 0.82 &&
      Math.abs(heavy.info.gripFactor - 0.852) < 1e-12 &&
      heavy.weatherLabel === "HEAVY RAIN" &&
      heavy.weatherGrip === "85% GRIP" &&
      heavy.tyreName === "WET" &&
      heavy.tyreNote === "WET · OPTIMAL · Heavy rain · standing water" &&
      heavy.tyreTone === "optimal" &&
      heavy.dryVal === "64%" &&
      heavy.wetVal === "105%" &&
      heavy.lifeVal === "100%" &&
      Math.abs(heavy.handling.power - heavy.stats.power * 0.816) < 1e-9 &&
      Math.abs(heavy.handling.brakes - heavy.stats.brakes * 0.74) < 1e-9 &&
      Math.abs(heavy.handling.steering - heavy.stats.steering * 0.93) < 1e-9 &&
      Math.abs(heavy.info.wearPerLap - 0.9 / 2.6) < 1e-12,
    `wxHeavyUI: ${JSON.stringify(heavy)}`
  );

  // Light rain + intermediates through the dev hooks: the middle compound
  // peaks in exactly these conditions.
  const lightSet = await page.evaluate(() => {
    const t = window.__tarmac;
    return { weather: t.setWeather("light_rain"), tyre: t.setTyre("intermediate") };
  });
  const light = await page.evaluate(readConditions);
  check(
    "wxLightRain",
    lightSet.weather === true &&
      lightSet.tyre === true &&
      light.storedWeather === "light_rain" &&
      light.storedTyre === "intermediate" &&
      light.tyreWear === 0 &&
      matchesFactors(light, "light_rain", "intermediate", 0) &&
      matchesConditionUi(light, "light_rain", "intermediate", 0) &&
      matchesScene(light, "light_rain") &&
      matchesWeatherBody(light, "light_rain") &&
      matchesTyreBody(light, "intermediate", 0) &&
      light.info.wetness === 0.55 &&
      light.info.rain === 0.45 &&
      light.info.rainVisible === true &&
      light.info.rainCount === 495 &&
      light.info.appliedWetness === 0.55 &&
      Math.abs(light.info.gripFactor - 0.936) < 1e-12 &&
      Math.abs(light.handling.power - light.stats.power * 0.9021) < 1e-9 &&
      Math.abs(light.handling.brakes - light.stats.brakes * 0.86) < 1e-9 &&
      Math.abs(light.handling.steering - light.stats.steering * 0.97) < 1e-9 &&
      light.weatherGrip === "94% GRIP" &&
      light.weatherLabel === "LIGHT RAIN" &&
      light.tyreDot === "I" &&
      light.tyreName === "INTERMEDIATE" &&
      light.tyreNote === "INTERMEDIATE · OPTIMAL · Light rain · wet track" &&
      light.tyreTone === "optimal" &&
      light.dryVal === "80%" &&
      light.wetVal === "88%" &&
      Math.abs(light.info.wearPerLap - 1 / 2.4) < 1e-12,
    `wxLightRain: ${JSON.stringify({ lightSet, light })}`
  );

  // Every weather x tyre pairing drives the scene, handling, HUD and garage
  // metres from the same pure model. Ends on heavy rain + wets.
  const badCombos = [];
  for (const w of WEATHER_ORDER) {
    for (const k of TYRE_ORDER) {
      const flags = await page.evaluate(
        ([weatherId, tyreId]) => {
          const t = window.__tarmac;
          return { weather: t.setWeather(weatherId), tyre: t.setTyre(tyreId) };
        },
        [w, k]
      );
      const state = await page.evaluate(readConditions);
      const comboOk =
        flags.weather === true &&
        flags.tyre === true &&
        state.mode === "hotlap" &&
        state.running === false &&
        state.tyreWear === 0 &&
        state.storedWeather === w &&
        state.storedTyre === k &&
        state.enabledConditions &&
        matchesFactors(state, w, k, 0) &&
        matchesConditionUi(state, w, k, 0) &&
        matchesScene(state, w) &&
        matchesWeatherBody(state, w) &&
        matchesTyreBody(state, k, 0);
      if (!comboOk) badCombos.push({ w, k, flags, state });
    }
  }
  check(
    "wxCombos",
    WEATHER_ORDER.length * TYRE_ORDER.length === 20 && badCombos.length === 0,
    `wxCombos: ${JSON.stringify(badCombos)}`
  );

  // Wear steps handling only once the 0.5% quantum moves: the default setup
  // stays byte-identical to its tuned stats below that, then loses grip
  // smoothly while keeping power and brakes untouched.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("clear");
    t.setTyre("medium");
  });
  const setWear = (value) =>
    page.evaluate((next) => {
      const t = window.__tarmac;
      const returned = t.setTyreWear(next);
      return { returned, wear: t.tyreWear };
    }, value);

  const wearLowSet = await setWear(0.004);
  const wearLow = await page.evaluate(readConditions);
  check(
    "wxWearLow",
    wearLowSet.returned === 0.004 &&
      wearLowSet.wear === 0.004 &&
      wearLow.tyreWear === 0.004 &&
      wearLow.info.wear === 0.004 &&
      wearLow.info.gripFactor === 1 &&
      JSON.stringify(wearLow.handling) === JSON.stringify(wearLow.stats) &&
      matchesFactors(wearLow, "clear", "medium", 0) &&
      matchesConditionUi(wearLow, "clear", "medium", 0) &&
      wearLow.tyreLife === "100%" &&
      wearLow.tyreFill === "100%" &&
      wearLow.tyreWorn === false &&
      wearLow.tyreLifeLow === false &&
      wearLow.weatherGrip === "100% GRIP",
    `wxWearLow: ${JSON.stringify({ wearLowSet, wearLow })}`
  );

  const wearHalfSet = await setWear(0.5);
  const wearHalf = await page.evaluate(readConditions);
  const halfQ = Math.floor(0.5 * 200) / 200;
  check(
    "wxWearHalf",
    wearHalfSet.returned === 0.5 &&
      wearHalf.tyreWear === 0.5 &&
      wearHalf.info.wear === 0.5 &&
      Math.abs(conditionFactors("clear", "medium", halfQ).grip - 0.92) < 1e-12 &&
      matchesFactors(wearHalf, "clear", "medium", halfQ) &&
      matchesConditionUi(wearHalf, "clear", "medium", halfQ) &&
      Math.abs(wearHalf.handling.grip - wearHalf.stats.grip * 0.92) < 1e-9 &&
      wearHalf.handling.power === wearHalf.stats.power &&
      wearHalf.handling.brakes === wearHalf.stats.brakes &&
      wearHalf.handling.steering === wearHalf.stats.steering &&
      wearHalf.tyreLife === "50%" &&
      wearHalf.tyreFill === "50%" &&
      wearHalf.lifeVal === "50%" &&
      wearHalf.lifeFill === "50%" &&
      wearHalf.weatherGrip === "92% GRIP" &&
      wearHalf.tyreWorn === false &&
      wearHalf.tyreLifeLow === false &&
      wearHalf.tyreTone === "matched" &&
      wearHalf.tyreLifeColor === "rgb(217, 221, 226)",
    `wxWearHalf: ${JSON.stringify({ wearHalfSet, wearHalf })}`
  );

  const wearHighSet = await setWear(0.9);
  const wearHigh = await page.evaluate(readConditions);
  const highQ = Math.floor(0.9 * 200) / 200;
  check(
    "wxWearHigh",
    wearHighSet.returned === 0.9 &&
      wearHigh.tyreWear === 0.9 &&
      wearHigh.info.wear === 0.9 &&
      Math.abs(conditionFactors("clear", "medium", highQ).grip - 0.82144) < 1e-12 &&
      matchesFactors(wearHigh, "clear", "medium", highQ) &&
      matchesConditionUi(wearHigh, "clear", "medium", highQ) &&
      wearHigh.tyreLife === "10%" &&
      wearHigh.tyreFill === "10%" &&
      wearHigh.lifeVal === "10%" &&
      wearHigh.lifeFill === "10%" &&
      wearHigh.weatherGrip === "82% GRIP" &&
      wearHigh.tyreWorn === true &&
      wearHigh.tyreLifeLow === true &&
      wearHigh.tyreLifeColor === "rgb(255, 140, 132)" &&
      wearHigh.keyColor === "rgb(255, 140, 132)",
    `wxWearHigh: ${JSON.stringify({ wearHighSet, wearHigh })}`
  );

  const wearFullSet = await setWear(2);
  const wearFull = await page.evaluate(readConditions);
  check(
    "wxWearClamp",
    wearFullSet.returned === 1 &&
      wearFullSet.wear === 1 &&
      wearFull.tyreWear === 1 &&
      wearFull.info.wear === 1 &&
      matchesFactors(wearFull, "clear", "medium", 1) &&
      matchesConditionUi(wearFull, "clear", "medium", 1) &&
      Math.abs(wearFull.info.gripFactor - 0.7888) < 1e-12 &&
      wearFull.tyreLife === "0%" &&
      wearFull.tyreFill === "0%" &&
      wearFull.lifeVal === "0%" &&
      wearFull.lifeFill === "0%" &&
      wearFull.weatherGrip === "79% GRIP" &&
      wearFull.tyreWorn === true &&
      wearFull.tyreLifeLow === true,
    `wxWearClamp: ${JSON.stringify({ wearFullSet, wearFull })}`
  );

  const wearZeroSet = await setWear(-1);
  const wearZero = await page.evaluate(readConditions);
  check(
    "wxWearZero",
    wearZeroSet.returned === 0 &&
      wearZero.tyreWear === 0 &&
      JSON.stringify(wearZero.handling) === JSON.stringify(wearZero.stats) &&
      matchesFactors(wearZero, "clear", "medium", 0) &&
      matchesConditionUi(wearZero, "clear", "medium", 0) &&
      wearZero.tyreWorn === false &&
      wearZero.tyreLifeLow === false &&
      wearZero.tyreLife === "100%" &&
      wearZero.weatherGrip === "100% GRIP",
    `wxWearZero: ${JSON.stringify({ wearZeroSet, wearZero })}`
  );

  const wearIgnored = await page.evaluate(() => {
    const t = window.__tarmac;
    const set = t.setTyreWear(0.4);
    const ignored = t.setTyreWear("abc");
    return { set, ignored, wear: t.tyreWear };
  });
  const wearMid = await page.evaluate(readConditions);
  const midQ = Math.floor(0.4 * 200) / 200;
  check(
    "wxWearIgnoreInvalid",
    wearIgnored.set === 0.4 &&
      wearIgnored.ignored === 0.4 &&
      wearIgnored.wear === 0.4 &&
      wearMid.tyreWear === 0.4 &&
      matchesFactors(wearMid, "clear", "medium", midQ) &&
      matchesConditionUi(wearMid, "clear", "medium", midQ),
    `wxWearIgnoreInvalid: ${JSON.stringify({ wearIgnored, wearMid })}`
  );

  // Fitting a new set of tyres always starts on fresh rubber.
  const refit = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      result: t.setTyre("medium"),
      wear: t.tyreWear,
      infoWear: t.weatherInfo.wear,
      handling: t.handling,
      stats: t.stats,
      storedTyre: window.localStorage.getItem("tarmac.tyre"),
      life: document.getElementById("tyre-life").textContent,
      note: document.getElementById("tyre-note").textContent,
    };
  });
  check(
    "wxFreshTyre",
    refit.result === true &&
      refit.wear === 0 &&
      refit.infoWear === 0 &&
      refit.storedTyre === "medium" &&
      JSON.stringify(refit.handling) === JSON.stringify(refit.stats) &&
      refit.life === "100%" &&
      refit.note === "MEDIUM · MATCHED · Balanced pace · race default",
    `wxFreshTyre: ${JSON.stringify(refit)}`
  );

  // Driving on softs accrues wear per metre: the HUD life bar and the
  // quantised handling both track the live number, and quitting resets it.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("clear");
    t.setTyre("soft");
    t.startEngine();
    t.skipCountdown();
  });
  await page.waitForFunction(() => window.__tarmac.snapshot().running, null, {
    timeout: 15000,
  });
  await page.keyboard.down("w");
  try {
    await page.waitForFunction(() => window.__tarmac.tyreWear > 0.0002, null, {
      timeout: 30000,
    });
  } finally {
    await page.keyboard.up("w");
  }
  // Pause right away so the snapshot is not racing a still-rolling car.
  await page.keyboard.press("Escape");
  await page
    .waitForFunction(() => window.__tarmac.snapshot().paused, null, { timeout: 5000 })
    .catch(() => {});
  await page.waitForTimeout(150);
  const driveWear = await page.evaluate(readConditions);
  const driveQ = Math.floor(driveWear.tyreWear * 200) / 200;
  const driveLife = Math.max(
    0,
    Math.min(100, Math.round((1 - driveWear.tyreWear) * 100))
  );
  const driveFactors = conditionFactors("clear", "soft", driveQ);
  check(
    "wxDriveWear",
    driveWear.mode === "hotlap" &&
      driveWear.running === true &&
      driveWear.weather === "clear" &&
      driveWear.tyre === "soft" &&
      driveWear.tyreWear > 0.0002 &&
      driveWear.tyreWear < 0.05 &&
      driveWear.info.wear === driveWear.tyreWear &&
      driveWear.snapshot.tyreWear === driveWear.tyreWear &&
      Math.abs(driveWear.info.wearPerLap - 1 / 1.8) < 1e-12 &&
      driveQ === Math.floor(driveWear.info.wear * 200) / 200 &&
      matchesFactors(driveWear, "clear", "soft", driveQ) &&
      driveWear.tyreLife === `${driveLife}%` &&
      driveWear.tyreFill === `${driveLife}%` &&
      driveWear.lifeVal === `${driveLife}%` &&
      driveWear.lifeFill === `${driveLife}%` &&
      driveWear.weatherGrip === `${formatWeatherGrip(driveFactors.grip)} GRIP` &&
      driveWear.tyreNote === "SOFT · OPTIMAL · Maximum grip · short life" &&
      driveWear.tyreTone === "optimal" &&
      driveWear.tyreRow === "soft" &&
      driveWear.tyreDot === "S" &&
      driveWear.enabledConditions,
    `wxDriveWear: ${JSON.stringify(driveWear)}`
  );

  await page.evaluate(() => window.__tarmac.quitToMenu());
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.mode === "hotlap" && !snap.running;
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(180);
  const afterQuit = await page.evaluate(readConditions);
  check(
    "wxQuitResetsWear",
    afterQuit.mode === "hotlap" &&
      afterQuit.running === false &&
      afterQuit.weather === "clear" &&
      afterQuit.tyre === "soft" &&
      afterQuit.tyreWear === 0 &&
      afterQuit.info.wear === 0 &&
      matchesFactors(afterQuit, "clear", "soft", 0) &&
      matchesConditionUi(afterQuit, "clear", "soft", 0) &&
      afterQuit.tyreLife === "100%" &&
      afterQuit.tyreFill === "100%",
    `wxQuitResetsWear: ${JSON.stringify(afterQuit)}`
  );

  // Challenge events lock the conditions to the seeded weather and tyre,
  // refuse edits without touching stored garage preferences, and restore the
  // player's own setup (fresh tyres) on exit.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.setWeather("overcast");
    t.setTyre("hard");
    t.setTyreWear(0.25);
  });
  const beforeLock = await page.evaluate(readConditions);
  await page.evaluate(() => window.__tarmac.openChallenges());
  await page.waitForFunction(
    () => !document.getElementById("challenge-modal").hidden,
    null,
    { timeout: 10000 }
  );
  const dailyTile = await page.evaluate(() => {
    const daily = window.__tarmac.daily();
    return {
      daily,
      meta:
        document.querySelector(".challenge-tile.daily .challenge-meta")?.textContent ?? null,
      tiles: document.querySelectorAll(".challenge-tile").length,
    };
  });
  const dailyWeatherLabel = WEATHERS[dailyTile.daily.weatherId].label;
  const dailyTyreName = TYRES[dailyTile.daily.tyreId].name;
  check(
    "wxChallengeTile",
    dailyTile.tiles >= 2 &&
      typeof dailyTile.meta === "string" &&
      dailyTile.meta.includes(`${dailyTile.daily.laps} LAPS`) &&
      dailyTile.meta.includes(` · ${dailyWeatherLabel} · ${dailyTyreName} TYRES`) &&
      dailyTile.daily.weatherId === dailyWeatherLabel.toLowerCase().replace(" ", "_") &&
      dailyTile.daily.tyreId === dailyTyreName.toLowerCase() &&
      beforeLock.weather === "overcast" &&
      beforeLock.tyre === "hard" &&
      beforeLock.tyreWear === 0.25 &&
      beforeLock.storedWeather === "overcast" &&
      beforeLock.storedTyre === "hard" &&
      beforeLock.tyreNote === "HARD · MATCHED · Most durable · longer stints" &&
      beforeLock.tyreTone === "matched",
    `wxChallengeTile: ${JSON.stringify(dailyTile)}`
  );

  await page.evaluate(() => window.__tarmac.startChallenge(window.__tarmac.daily()));
  await page.waitForFunction(() => window.__tarmac.snapshot().mode === "challenge", null, {
    timeout: 15000,
  });
  await page.waitForTimeout(250);
  const locked = await page.evaluate(() => {
    const t = window.__tarmac;
    const challenge = t.challenge;
    const before = {
      weather: t.weather,
      tyre: t.tyre,
      wear: t.tyreWear,
      storedWeather: window.localStorage.getItem("tarmac.weather"),
      storedTyre: window.localStorage.getItem("tarmac.tyre"),
    };
    const refusedWeather = t.setWeather("clear");
    const refusedTyre = t.setTyre("soft");
    const buttons = Array.from(
      document.querySelectorAll(
        "#tyre-picker [data-tyre], #weather-picker [data-weather]"
      )
    );
    return {
      mode: t.snapshot().mode,
      running: t.snapshot().running,
      challenge: challenge
        ? {
            id: challenge.id,
            weatherId: challenge.weatherId,
            tyreId: challenge.tyreId,
            layoutId: challenge.layoutId,
            carId: challenge.carId,
            tune: challenge.tune,
          }
        : null,
      layout: t.track.id,
      car: t.carId,
      before,
      after: {
        weather: t.weather,
        tyre: t.tyre,
        wear: t.tyreWear,
        storedWeather: window.localStorage.getItem("tarmac.weather"),
        storedTyre: window.localStorage.getItem("tarmac.tyre"),
      },
      refusedWeather,
      refusedTyre,
      buttonCount: buttons.length,
      disabledCount: buttons.filter((button) => button.disabled).length,
      chip: document.getElementById("weather-badge").dataset.weather,
      tyreRow: document.getElementById("tyre-row").dataset.tyre,
      weatherLabel: document.getElementById("weather-label").textContent,
      weatherGrip: document.getElementById("weather-grip").textContent,
      tyreName: document.getElementById("tyre-name").textContent,
      tyreNote: document.getElementById("tyre-note").textContent,
      tyreTone: document.getElementById("tyre-note").dataset.tone,
      tyreLife: document.getElementById("tyre-life").textContent,
      tyreDot: document.getElementById("tyre-dot").textContent,
      info: t.weatherInfo,
      stats: t.stats,
      handling: t.handling,
    };
  });
  const lockedW = locked.challenge?.weatherId;
  const lockedT = locked.challenge?.tyreId;
  const lockedFactors = conditionFactors(lockedW, lockedT, 0);
  const lockedStatus = tyreStatus(lockedT, lockedW);
  check(
    "wxChallengeLock",
    locked.mode === "challenge" &&
      locked.running === true &&
      Boolean(locked.challenge) &&
      locked.before.weather === lockedW &&
      locked.before.tyre === lockedT &&
      locked.before.wear === 0 &&
      locked.before.storedWeather === "overcast" &&
      locked.before.storedTyre === "hard" &&
      locked.refusedWeather === false &&
      locked.refusedTyre === false &&
      locked.after.weather === lockedW &&
      locked.after.tyre === lockedT &&
      locked.after.wear === 0 &&
      locked.after.storedWeather === "overcast" &&
      locked.after.storedTyre === "hard" &&
      locked.buttonCount === 9 &&
      locked.disabledCount === 9 &&
      locked.chip === lockedW &&
      locked.tyreRow === lockedT &&
      locked.weatherLabel === WEATHERS[lockedW].label &&
      locked.weatherGrip === `${formatWeatherGrip(lockedFactors.grip)} GRIP` &&
      locked.tyreName === TYRES[lockedT].name &&
      locked.tyreNote ===
        `${TYRES[lockedT].name} · ${lockedStatus.label} · ${TYRES[lockedT].blurb}` &&
      locked.tyreTone === lockedStatus.tone &&
      locked.tyreLife === "100%" &&
      locked.tyreDot === TYRES[lockedT].code &&
      locked.info.weather === lockedW &&
      locked.info.tyre === lockedT &&
      locked.info.wetness === WEATHERS[lockedW].wetness &&
      locked.info.rainVisible === WEATHERS[lockedW].rain > 0 &&
      Math.abs(locked.info.gripFactor - lockedFactors.grip) < 1e-12 &&
      Math.abs(locked.info.wearPerLap - lockedFactors.wearPerLap) < 1e-12 &&
      // A challenge applies its own fixed tune, so handling scales the
      // event's tuned base stats, not the plain garage `stats` (default tune).
      Math.abs(locked.handling.grip - locked.info.baseGrip * lockedFactors.grip) < 1e-9 &&
      Math.abs(
        locked.handling.grip - locked.stats.grip * locked.challenge.tune.grip * lockedFactors.grip
      ) < 1e-9 &&
      Math.abs(
        locked.handling.power - locked.stats.power * locked.challenge.tune.power * lockedFactors.power
      ) < 1e-9 &&
      Math.abs(
        locked.handling.brakes - locked.stats.brakes * locked.challenge.tune.brakes * lockedFactors.brakes
      ) < 1e-9 &&
      Math.abs(
        locked.handling.steering -
          locked.stats.steering * locked.challenge.tune.steering * lockedFactors.steering
      ) < 1e-9,
    `wxChallengeLock: ${JSON.stringify(locked)}`
  );

  await page.evaluate(() => window.__tarmac.quitToMenu());
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.mode === "hotlap" && !snap.running;
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(180);
  const restored = await page.evaluate(readConditions);
  check(
    "wxChallengeRestore",
    restored.mode === "hotlap" &&
      restored.running === false &&
      restored.layout === beforeLock.layout &&
      restored.car === beforeLock.car &&
      restored.weather === "overcast" &&
      restored.tyre === "hard" &&
      restored.tyreWear === 0 &&
      restored.storedWeather === "overcast" &&
      restored.storedTyre === "hard" &&
      restored.enabledConditions &&
      restored.info.wetness === 0.08 &&
      matchesFactors(restored, "overcast", "hard", 0) &&
      matchesConditionUi(restored, "overcast", "hard", 0) &&
      matchesScene(restored, "overcast") &&
      matchesWeatherBody(restored, "overcast") &&
      matchesTyreBody(restored, "hard", 0),
    `wxChallengeRestore: ${JSON.stringify({ beforeLock, restored })}`
  );

  // Persistence: the stored overcast/hard garage setup survives a reload.
  await page.goto(baseUrl, { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.__tarmac), null, { timeout: 30000 });
  await page
    .waitForFunction(
      () => {
        const status = window.__tarmac?.modelStatus;
        return status && status !== "loading";
      },
      null,
      { timeout: 60000 }
    )
    .catch(() => {});
  await page.waitForTimeout(700);
  const reloaded = await page.evaluate(readConditions);
  const overcastHard = conditionFactors("overcast", "hard", 0);
  check(
    "wxPersist",
    reloaded.mode === "hotlap" &&
      reloaded.running === false &&
      reloaded.weather === "overcast" &&
      reloaded.tyre === "hard" &&
      reloaded.tyreWear === 0 &&
      reloaded.storedWeather === "overcast" &&
      reloaded.storedTyre === "hard" &&
      reloaded.enabledConditions &&
      matchesFactors(reloaded, "overcast", "hard", 0) &&
      matchesConditionUi(reloaded, "overcast", "hard", 0) &&
      matchesScene(reloaded, "overcast") &&
      matchesWeatherBody(reloaded, "overcast") &&
      matchesTyreBody(reloaded, "hard", 0) &&
      reloaded.weatherLabel === "OVERCAST" &&
      reloaded.weatherGrip === `${formatWeatherGrip(overcastHard.grip)} GRIP` &&
      reloaded.weatherGrip === "92% GRIP" &&
      reloaded.info.wetness === 0.08 &&
      reloaded.info.rain === 0 &&
      reloaded.info.rainVisible === false &&
      reloaded.info.rainCount === 0 &&
      reloaded.info.sunStrength === 0.35 &&
      reloaded.info.sunIntensity === 1.45 &&
      reloaded.info.exposure === 0.98 &&
      reloaded.info.skyTop === 0x4a5d73 &&
      reloaded.info.fogColor === 0xb2bcc6 &&
      Math.abs(reloaded.info.fogNear - 520 * 0.85) < 1e-9 &&
      Math.abs(reloaded.info.fogFar - reloaded.trackFogFar * 0.84) < 1e-9 &&
      reloaded.tyreNote === "HARD · MATCHED · Most durable · longer stints" &&
      reloaded.tyreTone === "matched",
    `wxPersist: ${JSON.stringify(reloaded)}`
  );

  // ---------------------------------------- assists, realism and car profiles
  // Phase 2: the TUNE panel preset buttons and sliders, condition severity /
  // wear scaling, assist locks during challenges and career rounds, analog
  // steering and pedal bypasses, and per-car profile hooks. The section
  // snapshots and restores localStorage so the character/career checks that
  // follow still see exactly the garage state they expect.
  const P2_KEYS = ASSIST_KEYS;
  const P2_ZERO = { tc: 0, abs: 0, steering: 0, pedals: 0 };
  const p2Hint = (locked) =>
    locked
      ? "Assists are locked to the event rules during challenges and career rounds."
      : "Presets set all four channels; sliders fine-tune one at a time and save to this browser.";
  const p2PresetCopy = (id) => ({
    ...REALISM_PRESETS[id],
    assists: { ...REALISM_PRESETS[id].assists },
  });
  const p2PresetList = REALISM_ORDER.map((id) => p2PresetCopy(id));
  const p2AssistsEqual = (actual, expected) =>
    Boolean(actual) &&
    Object.keys(actual).join(",") === P2_KEYS.join(",") &&
    P2_KEYS.every((key) => Math.abs(actual[key] - expected[key]) < 1e-12);

  function readP2State() {
    const t = window.__tarmac;
    const snap = t.snapshot();
    return {
      mode: snap.mode,
      running: snap.running,
      car: snap.car,
      layout: snap.layout,
      weather: t.weather,
      tyre: t.tyre,
      tyreWear: t.tyreWear,
      assists: t.assists,
      assistPreset: t.assistPreset,
      assistPresets: t.assistPresets,
      assistsLocked: t.assistsLocked,
      realism: t.realism,
      snapshotAssists: snap.assists,
      snapshotRealism: snap.realism,
      storedRealism: localStorage.getItem("tarmac.realism"),
      storedAssists: localStorage.getItem("tarmac.assists"),
      storedWeather: localStorage.getItem("tarmac.weather"),
      storedTyre: localStorage.getItem("tarmac.tyre"),
      storedCareer: localStorage.getItem("tarmac.career"),
      storedMode: localStorage.getItem("tarmac.mode"),
      stats: t.stats,
      handling: t.handling,
      info: t.weatherInfo,
      weatherGrip: document.getElementById("weather-grip").textContent,
    };
  }

  function readAssistUi() {
    const panel = document.querySelector('.tab-panel[data-panel="tune"]');
    const picker = document.getElementById("realism-picker");
    const buttons = picker
      ? Array.from(picker.querySelectorAll("[data-realism]")).map((button) => ({
          id: button.dataset.realism,
          text: button.textContent.trim(),
          tag: button.tagName,
          type: button.getAttribute("type"),
          finish: button.classList.contains("finish"),
          active: button.classList.contains("active"),
          pressed: button.getAttribute("aria-pressed"),
          disabled: button.disabled,
        }))
      : [];
    const sliders = ["tc", "abs", "steering", "pedals"].map((key) => {
      const input = document.getElementById(`assist-${key}`);
      const output = document.getElementById(`assist-${key}-value`);
      const label = document.querySelector(`label[for="assist-${key}"]`);
      return {
        key,
        tag: input?.tagName ?? null,
        type: input?.getAttribute("type") ?? null,
        min: input?.getAttribute("min") ?? null,
        max: input?.getAttribute("max") ?? null,
        step: input?.getAttribute("step") ?? null,
        value: input?.value ?? null,
        disabled: input?.disabled ?? null,
        outputTag: output?.tagName ?? null,
        outputFor: output?.getAttribute("for") ?? null,
        outputText: output?.textContent ?? null,
        labelText: label?.textContent ?? null,
      };
    });
    const hint = document.getElementById("assist-hint");
    return {
      panelFound: Boolean(panel),
      panelHidden: panel?.hidden ?? null,
      panelOpacity: panel ? Number(getComputedStyle(panel).opacity) : null,
      headers: panel
        ? Array.from(panel.querySelectorAll(".control-block > header > span")).map(
            (node) => node.textContent.trim()
          )
        : [],
      pickerFound: Boolean(picker),
      pickerTag: picker?.tagName ?? null,
      pickerRole: picker?.getAttribute("role") ?? null,
      pickerLabel: picker?.getAttribute("aria-label") ?? null,
      pickerClass: picker?.className ?? null,
      buttons,
      active: buttons.filter((button) => button.active).map((button) => button.id),
      pressed: buttons
        .filter((button) => button.pressed === "true")
        .map((button) => button.id),
      sliders,
      hintFound: Boolean(hint),
      hintText: hint?.textContent.trim() ?? null,
      hintClass: hint?.className ?? null,
    };
  }

  const p2UiMatches = (ui, presetId, assists, locked, visible = true) => {
    const percents = P2_KEYS.map((key) => Math.round(assists[key] * 100));
    const visibleOk = visible
      ? ui.panelHidden === false && ui.panelOpacity > 0.99
      : true;
    return (
      ui.panelFound &&
      visibleOk &&
      ui.headers.join(",") === "PERFORMANCE,SETUP,ASSISTS & REALISM" &&
      ui.pickerFound &&
      ui.pickerTag === "DIV" &&
      ui.pickerRole === "group" &&
      ui.pickerLabel === "Realism preset" &&
      ui.pickerClass === "realism-grid" &&
      ui.buttons.length === 3 &&
      ui.buttons.map((button) => button.id).join(",") === REALISM_ORDER.join(",") &&
      ui.buttons.every(
        (button, index) =>
          button.text === REALISM_PRESETS[REALISM_ORDER[index]].label &&
          button.tag === "BUTTON" &&
          button.type === "button" &&
          button.finish &&
          button.disabled === locked
      ) &&
      ui.active.join(",") === presetId &&
      ui.pressed.join(",") === presetId &&
      ui.sliders.length === 4 &&
      ui.sliders.every((slider, index) => {
        const key = P2_KEYS[index];
        return (
          slider.key === key &&
          slider.tag === "INPUT" &&
          slider.type === "range" &&
          slider.min === "0" &&
          slider.max === "100" &&
          slider.step === "1" &&
          slider.value === String(percents[index]) &&
          slider.disabled === locked &&
          slider.outputTag === "OUTPUT" &&
          slider.outputFor === `assist-${key}` &&
          slider.outputText === `${percents[index]}%` &&
          slider.labelText === ASSIST_LABELS[key]
        );
      }) &&
      ui.hintFound &&
      ui.hintClass === "panel-hint" &&
      ui.hintText === p2Hint(locked)
    );
  };

  const p2MatchesFactors = (state, weatherId, tyreId, wear, presetId) => {
    const preset = presetFor(presetId);
    const factors = conditionFactors(weatherId, tyreId, wear, preset.weatherSeverity);
    const stats = state.stats;
    return (
      state.weather === weatherId &&
      state.tyre === tyreId &&
      Math.abs(state.handling.grip - stats.grip * factors.grip) < 1e-9 &&
      Math.abs(state.handling.power - stats.power * factors.power) < 1e-9 &&
      Math.abs(state.handling.brakes - stats.brakes * factors.brakes) < 1e-9 &&
      Math.abs(state.handling.steering - stats.steering * factors.steering) < 1e-9 &&
      Math.abs(state.info.gripFactor - factors.grip) < 1e-12 &&
      Math.abs(state.info.gripRatio - factors.gripRatio) < 1e-12 &&
      Math.abs(state.info.wearPerLap - factors.wearPerLap * preset.wearScale) < 1e-12 &&
      Math.abs(state.info.grip - stats.grip * factors.grip) < 1e-9 &&
      Math.abs(state.info.baseGrip - stats.grip) < 1e-12 &&
      state.weatherGrip === `${formatWeatherGrip(factors.grip)} GRIP`
    );
  };

  async function p2OpenTuneTab() {
    await page.click('.config-tabs [data-tab="tune"]');
    await page.waitForFunction(
      () => {
        const panel = document.querySelector('.tab-panel[data-panel="tune"]');
        return (
          panel &&
          !panel.hidden &&
          Number(getComputedStyle(panel).opacity) > 0.99 &&
          document.querySelector(".config-tabs .active")?.dataset.tab === "tune"
        );
      },
      null,
      { timeout: 15000 }
    );
  }
  async function p2WaitTunePanel() {
    await page.waitForFunction(
      () => {
        const panel = document.querySelector('.tab-panel[data-panel="tune"]');
        return panel && !panel.hidden && Number(getComputedStyle(panel).opacity) > 0.99;
      },
      null,
      { timeout: 15000 }
    );
  }

  const p2Baseline = await page.evaluate(() => {
    const t = window.__tarmac;
    const snap = t.snapshot();
    const storage = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null) storage[key] = localStorage.getItem(key);
    }
    return {
      storage,
      mode: snap.mode,
      running: snap.running,
      car: snap.car,
      layout: snap.layout,
      weather: t.weather,
      tyre: t.tyre,
      tyreWear: t.tyreWear,
      custom: t.custom,
      tune: snap.tune,
      career: t.career,
      storedWeather: localStorage.getItem("tarmac.weather"),
      storedTyre: localStorage.getItem("tarmac.tyre"),
      storedRealism: localStorage.getItem("tarmac.realism"),
      storedAssists: localStorage.getItem("tarmac.assists"),
      storedCareer: localStorage.getItem("tarmac.career"),
    };
  });
  check(
    "p2BaselineClean",
    p2Baseline.mode === "hotlap" &&
      p2Baseline.running === false &&
      p2Baseline.weather === "overcast" &&
      p2Baseline.tyre === "hard" &&
      p2Baseline.tyreWear === 0 &&
      p2Baseline.storedWeather === "overcast" &&
      p2Baseline.storedTyre === "hard" &&
      p2Baseline.storedRealism === null &&
      p2Baseline.storedAssists === null &&
      p2Baseline.storedCareer === null &&
      p2Baseline.career === null,
    `p2Baseline: ${JSON.stringify(p2Baseline)}`
  );

  // TUNE tab starts on Standard with zeroed sliders and unlocked controls.
  await p2OpenTuneTab();
  const p2Initial = await page.evaluate(readP2State);
  const p2InitialUi = await page.evaluate(readAssistUi);
  checkDeep("p2AssistPresets", p2PresetList, p2Initial.assistPresets);
  checkDeep("p2InitialRealism", p2PresetCopy(DEFAULT_REALISM), p2Initial.realism);
  checkDeep(
    "p2InitialSnapshotRealism",
    p2PresetCopy(DEFAULT_REALISM),
    p2Initial.snapshotRealism
  );
  checkDeep("p2InitialInfoRealism", p2PresetCopy(DEFAULT_REALISM), p2Initial.info.realism);
  check(
    "p2InitialDefaults",
    p2Initial.mode === "hotlap" &&
      p2Initial.running === false &&
      p2Initial.weather === "overcast" &&
      p2Initial.tyre === "hard" &&
      p2Initial.tyreWear === 0 &&
      p2Initial.assistPreset === DEFAULT_REALISM &&
      p2Initial.assistPreset === "standard" &&
      p2AssistsEqual(p2Initial.assists, P2_ZERO) &&
      p2AssistsEqual(p2Initial.snapshotAssists, P2_ZERO) &&
      p2Initial.assistsLocked === false &&
      p2Initial.storedRealism === null &&
      p2Initial.storedAssists === null &&
      p2Initial.storedWeather === "overcast" &&
      p2Initial.storedTyre === "hard" &&
      p2Initial.storedMode === "hotlap" &&
      matchesFactors(p2Initial, "overcast", "hard", 0) &&
      p2MatchesFactors(p2Initial, "overcast", "hard", 0, "standard") &&
      p2UiMatches(p2InitialUi, "standard", P2_ZERO, false),
    `p2Initial: ${JSON.stringify({ p2Initial, p2InitialUi })}`
  );

  // Clicking CASUAL applies the preset, persists both keys and raises grip,
  // power and brakes through the preset's 0.7 weather severity.
  await page.click('#realism-picker [data-realism="casual"]');
  await page.waitForFunction(() => window.__tarmac.assistPreset === "casual", null, {
    timeout: 5000,
  });
  const p2Casual = await page.evaluate(readP2State);
  const p2CasualUi = await page.evaluate(readAssistUi);
  const casualAssists = assistsForPreset("casual");
  const casualPreset = p2PresetCopy("casual");
  const casualFactors = conditionFactors(
    "overcast",
    "hard",
    0,
    casualPreset.weatherSeverity
  );
  const standardFactors = conditionFactors("overcast", "hard", 0, 1);
  checkDeep("p2CasualRealism", casualPreset, p2Casual.realism);
  checkDeep("p2CasualSnapshotRealism", casualPreset, p2Casual.snapshotRealism);
  checkDeep("p2CasualInfoRealism", casualPreset, p2Casual.info.realism);
  check(
    "p2CasualPreset",
    p2Casual.assistPreset === "casual" &&
      p2AssistsEqual(p2Casual.assists, casualAssists) &&
      p2AssistsEqual(p2Casual.snapshotAssists, casualAssists) &&
      p2Casual.assistsLocked === false &&
      p2Casual.storedRealism === encodeRealismPreset("casual") &&
      p2Casual.storedRealism === "casual" &&
      p2Casual.storedAssists === encodeAssists(casualAssists) &&
      p2Casual.storedAssists ===
        '{"tc":0.82,"abs":0.82,"steering":0.65,"pedals":0.7}' &&
      p2Casual.storedWeather === "overcast" &&
      p2Casual.storedTyre === "hard" &&
      p2Casual.mode === "hotlap" &&
      p2Casual.running === false &&
      p2UiMatches(p2CasualUi, "casual", casualAssists, false),
    `p2Casual: ${JSON.stringify({ p2Casual, p2CasualUi })}`
  );
  check(
    "p2CasualWeather",
    p2MatchesFactors(p2Casual, "overcast", "hard", 0, "casual") &&
      Math.abs(casualFactors.grip - standardFactors.grip) > 1e-6 &&
      Math.abs(casualFactors.power - standardFactors.power) > 1e-6 &&
      Math.abs(casualFactors.brakes - standardFactors.brakes) > 1e-6 &&
      casualFactors.steering === standardFactors.steering &&
      Math.abs(casualFactors.wearPerLap - standardFactors.wearPerLap) < 1e-12 &&
      Math.abs(
        casualFactors.grip - (1 - (1 - standardFactors.grip) * 0.7)
      ) < 1e-12 &&
      Math.abs(p2Casual.info.wearPerLap - standardFactors.wearPerLap * 0.65) < 1e-12 &&
      p2Casual.weatherGrip !== `${formatWeatherGrip(standardFactors.grip)} GRIP` &&
      p2Casual.info.grip > p2Initial.info.grip,
    `p2CasualWeather: ${JSON.stringify({
      casual: p2Casual.info,
      initial: p2Initial.info,
      casualFactors,
      standardFactors,
    })}`
  );

  // Direct slider input fine-tunes one channel and keeps the preset.
  await page.evaluate(() => {
    const input = document.getElementById("assist-tc");
    input.value = "42";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const p2Slider = await page.evaluate(readP2State);
  const p2SliderUi = await page.evaluate(readAssistUi);
  const p2SliderAssists = { ...casualAssists, tc: 0.42 };
  check(
    "p2SliderTc",
    p2Slider.assistPreset === "casual" &&
      p2AssistsEqual(p2Slider.assists, p2SliderAssists) &&
      p2AssistsEqual(p2Slider.snapshotAssists, p2SliderAssists) &&
      p2Slider.storedRealism === "casual" &&
      p2Slider.storedAssists ===
        '{"tc":0.42,"abs":0.82,"steering":0.65,"pedals":0.7}' &&
      p2UiMatches(p2SliderUi, "casual", p2SliderAssists, false) &&
      p2SliderUi.sliders[0].value === "42" &&
      p2SliderUi.sliders[0].outputText === "42%" &&
      p2MatchesFactors(p2Slider, "overcast", "hard", 0, "casual"),
    `p2SliderTc: ${JSON.stringify({ p2Slider, p2SliderUi })}`
  );

  // Dev setters clamp numeric input and reject malformed values without
  // mutating state or storage.
  const p2Setters = await page.evaluate(() => {
    const t = window.__tarmac;
    const snapshot = () => ({
      assists: t.assists,
      preset: t.assistPreset,
      storedAssists: localStorage.getItem("tarmac.assists"),
      storedRealism: localStorage.getItem("tarmac.realism"),
    });
    const before = snapshot();
    const absClamp = t.setAssist("abs", 1.7);
    const afterAbs = snapshot();
    const pedalsClamp = t.setAssist("pedals", -0.3);
    const afterPedals = snapshot();
    const rejects = [
      ["empty", "tc", ""],
      ["spaces", "tc", "   "],
      ["abc", "tc", "abc"],
      ["null", "tc", null],
      ["true", "tc", true],
      ["nan", "tc", Number.NaN],
      ["infinity", "tc", Number.POSITIVE_INFINITY],
      ["unknown", "nope", 0.5],
      ["undefined", "tc", undefined],
      ["object", "tc", {}],
    ].map(([name, key, value]) => [name, key, t.setAssist(key, value)]);
    const presetRejects = [
      ["unknown", t.setAssistPreset("nope")],
      ["number", t.setAssistPreset(3)],
      ["null", t.setAssistPreset(null)],
      ["empty", t.setAssistPreset("")],
    ];
    return {
      before,
      absClamp,
      afterAbs,
      pedalsClamp,
      afterPedals,
      rejects,
      presetRejects,
      after: snapshot(),
    };
  });
  const p2ClampedAssists = { tc: 0.42, abs: 1, steering: 0.65, pedals: 0 };
  check(
    "p2SetterClamp",
    p2Setters.absClamp === true &&
      p2Setters.pedalsClamp === true &&
      p2AssistsEqual(p2Setters.afterAbs.assists, {
        tc: 0.42,
        abs: 1,
        steering: 0.65,
        pedals: 0.7,
      }) &&
      p2AssistsEqual(p2Setters.afterPedals.assists, p2ClampedAssists) &&
      p2Setters.afterPedals.preset === "casual" &&
      p2Setters.afterPedals.storedRealism === "casual" &&
      p2Setters.afterPedals.storedAssists ===
        '{"tc":0.42,"abs":1,"steering":0.65,"pedals":0}' &&
      p2Setters.rejects.length === 10 &&
      p2Setters.rejects.every(([, , result]) => result === false) &&
      p2Setters.presetRejects.length === 4 &&
      p2Setters.presetRejects.every(([, result]) => result === false) &&
      JSON.stringify(p2Setters.after) === JSON.stringify(p2Setters.afterPedals),
    `p2Setters: ${JSON.stringify(p2Setters)}`
  );

  // Reload keeps both the preset and the fine-tuned values.
  await reloadPage();
  await p2OpenTuneTab();
  const p2Reloaded = await page.evaluate(readP2State);
  const p2ReloadedUi = await page.evaluate(readAssistUi);
  check(
    "p2AssistPersist",
    p2Reloaded.mode === "hotlap" &&
      p2Reloaded.running === false &&
      p2Reloaded.car === p2Baseline.car &&
      p2Reloaded.layout === p2Baseline.layout &&
      p2Reloaded.weather === "overcast" &&
      p2Reloaded.tyre === "hard" &&
      p2Reloaded.tyreWear === 0 &&
      p2Reloaded.storedWeather === "overcast" &&
      p2Reloaded.storedTyre === "hard" &&
      p2Reloaded.assistPreset === "casual" &&
      p2AssistsEqual(p2Reloaded.assists, p2ClampedAssists) &&
      p2AssistsEqual(p2Reloaded.snapshotAssists, p2ClampedAssists) &&
      p2Reloaded.assistsLocked === false &&
      p2Reloaded.storedRealism === "casual" &&
      p2Reloaded.storedAssists ===
        '{"tc":0.42,"abs":1,"steering":0.65,"pedals":0}' &&
      p2UiMatches(p2ReloadedUi, "casual", p2ClampedAssists, false) &&
      p2MatchesFactors(p2Reloaded, "overcast", "hard", 0, "casual"),
    `p2AssistPersist: ${JSON.stringify({ p2Reloaded, p2ReloadedUi })}`
  );

  // Malformed stored preset/assists fall back to Standard without rewriting
  // the raw player data.
  await page.evaluate(() => {
    localStorage.setItem("tarmac.realism", "hypercasual");
    localStorage.setItem("tarmac.assists", "{broken json");
  });
  await reloadPage();
  await p2OpenTuneTab();
  const p2Malformed = await page.evaluate(readP2State);
  const p2MalformedUi = await page.evaluate(readAssistUi);
  check(
    "p2MalformedFallback",
    p2Malformed.mode === "hotlap" &&
      p2Malformed.running === false &&
      p2Malformed.assistPreset === DEFAULT_REALISM &&
      p2AssistsEqual(p2Malformed.assists, P2_ZERO) &&
      p2AssistsEqual(p2Malformed.snapshotAssists, P2_ZERO) &&
      p2Malformed.storedRealism === "hypercasual" &&
      p2Malformed.storedAssists === "{broken json" &&
      p2Malformed.assistsLocked === false &&
      p2UiMatches(p2MalformedUi, "standard", P2_ZERO, false) &&
      matchesFactors(p2Malformed, "overcast", "hard", 0) &&
      p2MatchesFactors(p2Malformed, "overcast", "hard", 0, "standard"),
    `p2Malformed: ${JSON.stringify({ p2Malformed, p2MalformedUi })}`
  );

  // Partial assist blobs inherit the preset's per-field fallbacks, and a
  // legacy paint/tune save without assist/profile fields still loads.
  const p2LegacyCustom = {
    colors: { primary: 0x112233, secondary: 0x445566, accent: 0x778899 },
    rims: 0xabcdef,
    calipers: 0x123456,
    tint: 0.25,
    finish: "satin",
    wheelScale: 1.1,
    stance: -0.04,
    tune: { power: 1.2, grip: 0.9, brakes: 1.05 },
    preset: null,
  };
  const p2ExpectedLegacyCustom = {
    ...p2LegacyCustom,
    colors: { ...p2LegacyCustom.colors },
    tune: { power: 1.2, grip: 0.9, brakes: 1.05, steering: 1 },
  };
  const p2RawAssists = JSON.stringify({
    tc: 0.25,
    abs: null,
    steering: "0.4",
    pedals: "oops",
  });
  await page.evaluate(
    ({ carId, rawAssists, legacyCustom }) => {
      localStorage.setItem("tarmac.realism", "casual");
      localStorage.setItem("tarmac.assists", rawAssists);
      localStorage.setItem(`tarmac.custom.${carId}`, JSON.stringify(legacyCustom));
    },
    { carId: p2Baseline.car, rawAssists: p2RawAssists, legacyCustom: p2LegacyCustom }
  );
  await reloadPage();
  await p2OpenTuneTab();
  const p2Legacy = await page.evaluate(readP2State);
  const p2LegacyUi = await page.evaluate(readAssistUi);
  const p2LegacyCustomState = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      custom: t.custom,
      tune: t.snapshot().tune,
      sliders: {
        power: document.getElementById("tune-power").value,
        grip: document.getElementById("tune-grip").value,
        brakes: document.getElementById("tune-brakes").value,
        steering: document.getElementById("tune-steering").value,
      },
    };
  });
  const p2PartialAssists = { tc: 0.25, abs: 0.82, steering: 0.4, pedals: 0.7 };
  check(
    "p2PartialAssistDecode",
    p2Legacy.assistPreset === "casual" &&
      p2AssistsEqual(p2Legacy.assists, p2PartialAssists) &&
      p2AssistsEqual(p2Legacy.snapshotAssists, p2PartialAssists) &&
      p2Legacy.storedRealism === "casual" &&
      p2Legacy.storedAssists === p2RawAssists &&
      p2Legacy.storedWeather === "overcast" &&
      p2Legacy.storedTyre === "hard" &&
      p2Legacy.weather === "overcast" &&
      p2Legacy.tyre === "hard" &&
      p2Legacy.tyreWear === 0 &&
      p2UiMatches(p2LegacyUi, "casual", p2PartialAssists, false) &&
      p2MatchesFactors(p2Legacy, "overcast", "hard", 0, "casual"),
    `p2Legacy: ${JSON.stringify({ p2Legacy, p2LegacyUi })}`
  );
  checkDeep("p2LegacyCustom", p2ExpectedLegacyCustom, p2LegacyCustomState.custom);
  checkDeep(
    "p2LegacyTune",
    { power: 1.2, grip: 0.9, brakes: 1.05, steering: 1 },
    p2LegacyCustomState.tune
  );
  check(
    "p2LegacyTuneUi",
    p2LegacyCustomState.sliders.power === "120" &&
      p2LegacyCustomState.sliders.grip === "90" &&
      p2LegacyCustomState.sliders.brakes === "105" &&
      p2LegacyCustomState.sliders.steering === "100",
    `p2LegacyTuneUi: ${JSON.stringify(p2LegacyCustomState.sliders)}`
  );

  // Every car exposes its frozen profile and unknown/prototype-named ids fall
  // back to the procedural profile.
  const p2Profiles = await page.evaluate(() => {
    const t = window.__tarmac;
    const ids = Array.from(t.cars);
    return {
      ids,
      profiles: Object.fromEntries(ids.map((id) => [id, t.carProfileFor(id)])),
      unknown: t.carProfileFor("not-a-car"),
      proto: t.carProfileFor("__proto__"),
      nil: t.carProfileFor(null),
      currentProfile: t.carProfile,
      currentId: t.carId,
      hookType: typeof t.carProfileFor,
    };
  });
  check(
    "p2ProfileHookIds",
    p2Profiles.hookType === "function" &&
      p2Profiles.ids.join(",") === CAR_IDS.join(",") &&
      p2Profiles.ids.join(",") === CAR_PROFILE_IDS.join(",") &&
      p2Profiles.currentId === p2Baseline.car,
    `p2ProfileHookIds: ${JSON.stringify(p2Profiles.ids)}`
  );
  for (const id of CAR_PROFILE_IDS) {
    checkDeep(`p2Profile_${id}`, CAR_PROFILES[id], p2Profiles.profiles[id]);
  }
  checkDeep("p2ProfileCurrent", CAR_PROFILES[p2Profiles.currentId], p2Profiles.currentProfile);
  checkDeep("p2ProfileUnknown", PROCEDURAL_PROFILE, p2Profiles.unknown);
  checkDeep("p2ProfileProto", PROCEDURAL_PROFILE, p2Profiles.proto);
  checkDeep("p2ProfileNull", PROCEDURAL_PROFILE, p2Profiles.nil);
  const p2F26Factors = profileFactors("f26", 0);
  check(
    "p2ProfileDistinct",
    Object.keys(p2F26Factors).length === 9 &&
      Object.values(p2F26Factors).every((value) => value === 1) &&
      new Set(CAR_PROFILE_IDS.map((id) => JSON.stringify(CAR_PROFILES[id]))).size === 12 &&
      new Set(
        CAR_PROFILE_IDS.map((id) => JSON.stringify(profileFactors(CAR_PROFILES[id], 60)))
      ).size === 12 &&
      PROCEDURAL_PROFILE.procedural === true &&
      CAR_PROFILE_IDS.every((id) => CAR_PROFILES[id].procedural === undefined),
    "p2ProfileDistinct"
  );

  // Challenge rounds lock all four sliders and preset buttons, ignore dev
  // setters, leave stored preferences alone and restore them on quit.
  await page.evaluate(() => {
    window.__tarmac.startChallenge(window.__tarmac.daily());
  });
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac?.snapshot();
      return snap && snap.mode === "challenge" && snap.running === true;
    },
    null,
    { timeout: 15000 }
  );
  const p2Challenge = await page.evaluate(readP2State);
  const p2ChallengeUi = await page.evaluate(readAssistUi);
  check(
    "p2ChallengeLock",
    p2Challenge.mode === "challenge" &&
      p2Challenge.running === true &&
      p2Challenge.assistsLocked === true &&
      p2Challenge.assistPreset === "casual" &&
      p2AssistsEqual(p2Challenge.assists, p2PartialAssists) &&
      p2AssistsEqual(p2Challenge.snapshotAssists, p2PartialAssists) &&
      p2UiMatches(p2ChallengeUi, "casual", p2PartialAssists, true, false) &&
      p2Challenge.storedRealism === "casual" &&
      p2Challenge.storedAssists === p2RawAssists &&
      p2Challenge.storedWeather === "overcast" &&
      p2Challenge.storedTyre === "hard",
    `p2ChallengeLock: ${JSON.stringify({ p2Challenge, p2ChallengeUi })}`
  );
  const p2ChallengeRejects = await page.evaluate(() => {
    const t = window.__tarmac;
    const snapshot = () => ({
      assists: t.assists,
      preset: t.assistPreset,
      storedAssists: localStorage.getItem("tarmac.assists"),
      storedRealism: localStorage.getItem("tarmac.realism"),
    });
    const before = snapshot();
    const results = [
      t.setAssist("tc", 0.9),
      t.setAssist("abs", 0.5),
      t.setAssistPreset("casual"),
      t.setAssistPreset("standard"),
    ];
    return { before, results, after: snapshot() };
  });
  check(
    "p2ChallengeRejects",
    p2ChallengeRejects.results.length === 4 &&
      p2ChallengeRejects.results.every((result) => result === false) &&
      JSON.stringify(p2ChallengeRejects.before) === JSON.stringify(p2ChallengeRejects.after),
    `p2ChallengeRejects: ${JSON.stringify(p2ChallengeRejects)}`
  );
  await page.evaluate(() => window.__tarmac.quitToMenu());
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac?.snapshot();
      return snap && snap.mode === "hotlap" && snap.running === false;
    },
    null,
    { timeout: 15000 }
  );
  await p2WaitTunePanel();
  const p2AfterChallenge = await page.evaluate(readP2State);
  const p2AfterChallengeUi = await page.evaluate(readAssistUi);
  check(
    "p2ChallengeRestore",
    p2AfterChallenge.mode === "hotlap" &&
      p2AfterChallenge.running === false &&
      p2AfterChallenge.car === p2Baseline.car &&
      p2AfterChallenge.layout === p2Baseline.layout &&
      p2AfterChallenge.weather === "overcast" &&
      p2AfterChallenge.tyre === "hard" &&
      p2AfterChallenge.storedWeather === "overcast" &&
      p2AfterChallenge.storedTyre === "hard" &&
      p2AfterChallenge.assistsLocked === false &&
      p2AfterChallenge.assistPreset === "casual" &&
      p2AssistsEqual(p2AfterChallenge.assists, p2PartialAssists) &&
      p2AfterChallenge.storedRealism === "casual" &&
      p2AfterChallenge.storedAssists === p2RawAssists &&
      p2UiMatches(p2AfterChallengeUi, "casual", p2PartialAssists, false) &&
      p2MatchesFactors(p2AfterChallenge, "overcast", "hard", 0, "casual"),
    `p2ChallengeRestore: ${JSON.stringify({ p2AfterChallenge, p2AfterChallengeUi })}`
  );

  // Race mode stays editable; FULL lowers grip and raises wear through its
  // 1.2 weather severity / 1.25 wear scale, and slider edits persist.
  await page.evaluate(() => window.__tarmac.setMode("race"));
  await page.waitForFunction(
    () => {
      const t = window.__tarmac;
      return t?.snapshot().mode === "race" && t.assistsLocked === false;
    },
    null,
    { timeout: 5000 }
  );
  await p2WaitTunePanel();
  const p2Race = await page.evaluate(readP2State);
  const p2RaceUi = await page.evaluate(readAssistUi);
  check(
    "p2RaceEditable",
    p2Race.mode === "race" &&
      p2Race.storedMode === "race" &&
      p2Race.running === false &&
      p2Race.assistsLocked === false &&
      p2Race.assistPreset === "casual" &&
      p2AssistsEqual(p2Race.assists, p2PartialAssists) &&
      p2UiMatches(p2RaceUi, "casual", p2PartialAssists, false),
    `p2RaceEditable: ${JSON.stringify({ p2Race, p2RaceUi })}`
  );
  const p2RaceEdits = await page.evaluate(() => {
    const t = window.__tarmac;
    const read = () => ({
      preset: t.assistPreset,
      assists: t.assists,
      storedRealism: localStorage.getItem("tarmac.realism"),
      storedAssists: localStorage.getItem("tarmac.assists"),
      realism: t.realism,
      handling: t.handling,
      stats: t.stats,
      info: t.weatherInfo,
      weatherGrip: document.getElementById("weather-grip").textContent,
    });
    const presetResult = t.setAssistPreset("full");
    const afterPreset = read();
    const assistResult = t.setAssist("pedals", 0.45);
    const afterAssist = read();
    return { presetResult, assistResult, afterPreset, afterAssist };
  });
  const p2RaceUiAfter = await page.evaluate(readAssistUi);
  const p2FullPreset = p2PresetCopy("full");
  const p2FullAssists = { tc: 0, abs: 0, steering: 0, pedals: 0 };
  const p2FullPedals = { tc: 0, abs: 0, steering: 0, pedals: 0.45 };
  const p2FullFactors = conditionFactors("overcast", "hard", 0, p2FullPreset.weatherSeverity);
  const p2RaceAfterPresetState = {
    weather: "overcast",
    tyre: "hard",
    stats: p2RaceEdits.afterPreset.stats,
    handling: p2RaceEdits.afterPreset.handling,
    info: p2RaceEdits.afterPreset.info,
    weatherGrip: p2RaceEdits.afterPreset.weatherGrip,
  };
  const p2RaceAfterAssistState = {
    weather: "overcast",
    tyre: "hard",
    stats: p2RaceEdits.afterAssist.stats,
    handling: p2RaceEdits.afterAssist.handling,
    info: p2RaceEdits.afterAssist.info,
    weatherGrip: p2RaceEdits.afterAssist.weatherGrip,
  };
  check(
    "p2RacePresetEdit",
    p2RaceEdits.presetResult === true &&
      p2RaceEdits.assistResult === true &&
      p2RaceEdits.afterPreset.preset === "full" &&
      p2AssistsEqual(p2RaceEdits.afterPreset.assists, p2FullAssists) &&
      p2RaceEdits.afterPreset.storedRealism === "full" &&
      p2RaceEdits.afterPreset.storedAssists === encodeAssists(p2FullAssists) &&
      p2RaceEdits.afterPreset.storedAssists ===
        '{"tc":0,"abs":0,"steering":0,"pedals":0}' &&
      isDeepStrictEqual(p2RaceEdits.afterPreset.realism, p2FullPreset) &&
      isDeepStrictEqual(p2RaceEdits.afterPreset.info.realism, p2FullPreset) &&
      p2MatchesFactors(p2RaceAfterPresetState, "overcast", "hard", 0, "full") &&
      Math.abs(p2FullFactors.grip - standardFactors.grip) > 1e-6 &&
      p2FullFactors.grip < standardFactors.grip &&
      Math.abs(
        p2FullFactors.grip - (1 - (1 - standardFactors.grip) * 1.2)
      ) < 1e-12 &&
      p2RaceEdits.afterPreset.info.gripFactor < p2AfterChallenge.info.gripFactor &&
      p2RaceEdits.afterAssist.preset === "full" &&
      p2AssistsEqual(p2RaceEdits.afterAssist.assists, p2FullPedals) &&
      p2RaceEdits.afterAssist.storedRealism === "full" &&
      p2RaceEdits.afterAssist.storedAssists === encodeAssists(p2FullPedals) &&
      p2RaceEdits.afterAssist.storedAssists ===
        '{"tc":0,"abs":0,"steering":0,"pedals":0.45}' &&
      isDeepStrictEqual(p2RaceEdits.afterAssist.info.realism, p2FullPreset) &&
      p2MatchesFactors(p2RaceAfterAssistState, "overcast", "hard", 0, "full") &&
      Math.abs(
        p2RaceEdits.afterAssist.info.wearPerLap - standardFactors.wearPerLap * 1.25
      ) < 1e-12 &&
      p2UiMatches(p2RaceUiAfter, "full", p2FullPedals, false),
    `p2RaceEdits: ${JSON.stringify({ p2RaceEdits, p2RaceUiAfter })}`
  );
  await page.evaluate(() => window.__tarmac.setMode("hotlap"));
  await page.waitForFunction(
    () => {
      const t = window.__tarmac;
      return t?.snapshot().mode === "hotlap" && t.assistsLocked === false;
    },
    null,
    { timeout: 5000 }
  );
  await p2WaitTunePanel();
  const p2BackHotlap = await page.evaluate(readP2State);
  check(
    "p2BackToHotlap",
    p2BackHotlap.mode === "hotlap" &&
      p2BackHotlap.storedMode === "hotlap" &&
      p2BackHotlap.running === false &&
      p2BackHotlap.assistPreset === "full" &&
      p2AssistsEqual(p2BackHotlap.assists, p2FullPedals) &&
      p2BackHotlap.storedRealism === "full" &&
      p2BackHotlap.storedAssists === encodeAssists(p2FullPedals) &&
      p2MatchesFactors(p2BackHotlap, "overcast", "hard", 0, "full"),
    `p2BackToHotlap: ${JSON.stringify(p2BackHotlap)}`
  );

  // Career rounds lock the same controls, leave stored prefs/weather/tyre
  // untouched and restore them on quit.
  const p2CareerStart = await page.evaluate(() => ({
    result: window.__tarmac.startCareerRound(0),
  }));
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac?.snapshot();
      return snap && snap.mode === "career" && snap.running === true;
    },
    null,
    { timeout: 15000 }
  );
  const p2Career = await page.evaluate(readP2State);
  const p2CareerUi = await page.evaluate(readAssistUi);
  check(
    "p2CareerLock",
    p2CareerStart.result === true &&
      p2Career.mode === "career" &&
      p2Career.running === true &&
      p2Career.assistsLocked === true &&
      p2Career.assistPreset === "full" &&
      p2AssistsEqual(p2Career.assists, p2FullPedals) &&
      p2UiMatches(p2CareerUi, "full", p2FullPedals, true, false) &&
      p2Career.storedRealism === "full" &&
      p2Career.storedAssists === encodeAssists(p2FullPedals) &&
      p2Career.storedWeather === "overcast" &&
      p2Career.storedTyre === "hard" &&
      p2Career.storedCareer !== null &&
      p2Career.storedCareer !== p2Baseline.storedCareer,
    `p2CareerLock: ${JSON.stringify({ p2CareerStart, p2Career, p2CareerUi })}`
  );
  const p2CareerRejects = await page.evaluate(() => {
    const t = window.__tarmac;
    const snapshot = () => ({
      assists: t.assists,
      preset: t.assistPreset,
      storedAssists: localStorage.getItem("tarmac.assists"),
      storedRealism: localStorage.getItem("tarmac.realism"),
    });
    const before = snapshot();
    const results = [t.setAssist("tc", 0.5), t.setAssistPreset("casual")];
    return { before, results, after: snapshot() };
  });
  check(
    "p2CareerRejects",
    p2CareerRejects.results.length === 2 &&
      p2CareerRejects.results.every((result) => result === false) &&
      JSON.stringify(p2CareerRejects.before) === JSON.stringify(p2CareerRejects.after),
    `p2CareerRejects: ${JSON.stringify(p2CareerRejects)}`
  );
  await page.evaluate(() => window.__tarmac.quitToMenu());
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac?.snapshot();
      return snap && snap.mode === "hotlap" && snap.running === false;
    },
    null,
    { timeout: 15000 }
  );
  await p2WaitTunePanel();
  const p2AfterCareer = await page.evaluate(readP2State);
  const p2AfterCareerUi = await page.evaluate(readAssistUi);
  check(
    "p2CareerRestore",
    p2AfterCareer.mode === "hotlap" &&
      p2AfterCareer.running === false &&
      p2AfterCareer.car === p2Baseline.car &&
      p2AfterCareer.layout === p2Baseline.layout &&
      p2AfterCareer.weather === "overcast" &&
      p2AfterCareer.tyre === "hard" &&
      p2AfterCareer.storedWeather === "overcast" &&
      p2AfterCareer.storedTyre === "hard" &&
      p2AfterCareer.assistsLocked === false &&
      p2AfterCareer.assistPreset === "full" &&
      p2AssistsEqual(p2AfterCareer.assists, p2FullPedals) &&
      p2AfterCareer.storedRealism === "full" &&
      p2AfterCareer.storedAssists === encodeAssists(p2FullPedals) &&
      p2UiMatches(p2AfterCareerUi, "full", p2FullPedals, false) &&
      p2MatchesFactors(p2AfterCareer, "overcast", "hard", 0, "full"),
    `p2CareerRestore: ${JSON.stringify({ p2AfterCareer, p2AfterCareerUi })}`
  );

  // Driving probes: remote analog steering/throttle bypasses steering assist
  // and pedal modulation, while keyboard KeyD/KeyW steering ramps and gets
  // steering assist + pedal modulation telemetry.
  const p2ProbePreset = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      result: t.setAssistPreset("casual"),
      preset: t.assistPreset,
      assists: t.assists,
    };
  });
  check(
    "p2ProbePreset",
    p2ProbePreset.result === true &&
      p2ProbePreset.preset === "casual" &&
      p2AssistsEqual(p2ProbePreset.assists, casualAssists),
    `p2ProbePreset: ${JSON.stringify(p2ProbePreset)}`
  );

  const p2AnalogProbe = await page.evaluate(async () => {
    const t = window.__tarmac;
    document.activeElement?.blur?.();
    t.input.clearRemoteState();
    t.armLap();
    const s = t.carState;
    const heading = s.heading;
    s.vx = Math.sin(heading) * 55;
    s.vz = Math.cos(heading) * 55;
    s.speed = 55;
    s.vF = 55;
    s.vR = 0;
    s.steer = 0;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const rows = [];
    for (let i = 0; i < 12; i += 1) {
      t.input.setRemoteState({ steer: 0.9, throttle: 1, brake: 0 });
      await frame();
      t.input.setRemoteState({ steer: 0.9, throttle: 1, brake: 0 });
      const controls = t.controls;
      rows.push({
        steer: s.steer,
        speed: s.speed,
        vF: s.vF,
        steerAssist: s.steerAssist,
        steerAssistActive: s.steerAssistActive,
        pedalThrottle: s.pedalThrottle,
        pedalThrottleKey: s.pedalThrottleKey,
        pedalBrake: s.pedalBrake,
        mergedSteer: controls.merged.steer,
        steerAnalog: controls.merged.steerAnalog,
        mergedThrottle: controls.merged.throttle,
        keyboard: controls.keyboard,
        running: t.snapshot().running,
      });
    }
    t.input.clearRemoteState();
    return rows;
  });
  const p2AnalogTail = p2AnalogProbe.slice(-4);
  check(
    "p2AnalogBypass",
    p2AnalogProbe.length === 12 &&
      p2AnalogTail.every(
        (row) =>
          row.running === true &&
          row.steerAnalog === true &&
          Math.abs(row.mergedSteer - 0.9) < 1e-9 &&
          Math.abs(row.steer - 0.9) < 1e-9 &&
          row.steerAssistActive === false &&
          row.steerAssist === 0 &&
          row.mergedThrottle === 1 &&
          row.pedalThrottle === 1 &&
          row.pedalThrottleKey === false &&
          row.keyboard.steer === 0 &&
          row.keyboard.throttle === 0
      ),
    `p2AnalogBypass: ${JSON.stringify(p2AnalogProbe)}`
  );

  const p2KeyboardProbe = await page.evaluate(async () => {
    const t = window.__tarmac;
    document.activeElement?.blur?.();
    t.input.clearRemoteState();
    t.armLap();
    const s = t.carState;
    const heading = s.heading;
    s.vx = Math.sin(heading) * 55;
    s.vz = Math.cos(heading) * 55;
    s.speed = 55;
    s.vF = 55;
    s.vR = 0;
    s.steer = 0;
    const fire = (type, code, key) =>
      window.dispatchEvent(
        new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true })
      );
    fire("keydown", "KeyD", "d");
    fire("keydown", "KeyW", "w");
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const rows = [];
    for (let i = 0; i < 60; i += 1) {
      await frame();
      const controls = t.controls;
      rows.push({
        steer: s.steer,
        speed: s.speed,
        vF: s.vF,
        steerAssist: s.steerAssist,
        steerAssistActive: s.steerAssistActive,
        pedalThrottle: s.pedalThrottle,
        pedalThrottleKey: s.pedalThrottleKey,
        mergedSteer: controls.merged.steer,
        steerAnalog: controls.merged.steerAnalog,
        mergedThrottle: controls.merged.throttle,
        keyboard: controls.keyboard,
        running: t.snapshot().running,
      });
      if (
        s.steer >= 0.899 &&
        s.steerAssistActive === true &&
        s.steerAssist > 0 &&
        s.pedalThrottle >= 0.99
      ) {
        break;
      }
    }
    fire("keyup", "KeyD", "d");
    fire("keyup", "KeyW", "w");
    const activeTag = document.activeElement?.tagName ?? null;
    t.quitToMenu();
    return { rows, activeTag };
  });
  const p2KeyboardRows = p2KeyboardProbe.rows;
  const p2KeyboardFirst = p2KeyboardRows.find((row) => row.steer > 0);
  const p2KeyboardLast = p2KeyboardRows[p2KeyboardRows.length - 1];
  check(
    "p2KeyboardAssist",
    p2KeyboardRows.length >= 2 &&
      p2KeyboardProbe.activeTag !== "INPUT" &&
      p2KeyboardProbe.activeTag !== "BUTTON" &&
      Boolean(p2KeyboardFirst) &&
      p2KeyboardFirst.steer < 0.9 &&
      p2KeyboardFirst.steerAnalog === false &&
      p2KeyboardFirst.mergedSteer === 1 &&
      p2KeyboardFirst.keyboard.steer === 1 &&
      p2KeyboardFirst.keyboard.throttle === 1 &&
      p2KeyboardFirst.pedalThrottleKey === true &&
      p2KeyboardFirst.pedalThrottle > 0 &&
      p2KeyboardFirst.pedalThrottle < 1 &&
      p2KeyboardFirst.running === true &&
      p2KeyboardLast.steer >= 0.899 &&
      p2KeyboardLast.steerAssistActive === true &&
      p2KeyboardLast.steerAssist > 0 &&
      p2KeyboardLast.steerAnalog === false &&
      p2KeyboardLast.keyboard.steer === 1 &&
      p2KeyboardLast.keyboard.throttle === 1 &&
      p2KeyboardLast.pedalThrottle >= 0.99 &&
      p2KeyboardLast.pedalThrottleKey === true &&
      p2KeyboardLast.running === true,
    `p2KeyboardAssist: ${JSON.stringify({
      activeTag: p2KeyboardProbe.activeTag,
      count: p2KeyboardRows.length,
      first: p2KeyboardFirst,
      last: p2KeyboardLast,
    })}`
  );
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac?.snapshot();
      return snap && snap.mode === "hotlap" && snap.running === false;
    },
    null,
    { timeout: 15000 }
  );
  const p2AfterProbe = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      keyboard: t.controls.keyboard,
      merged: t.controls.merged,
      assists: t.assists,
      preset: t.assistPreset,
      storedAssists: localStorage.getItem("tarmac.assists"),
      storedRealism: localStorage.getItem("tarmac.realism"),
      mode: t.snapshot().mode,
      running: t.snapshot().running,
    };
  });
  check(
    "p2ProbeReleased",
    p2AfterProbe.mode === "hotlap" &&
      p2AfterProbe.running === false &&
      p2AfterProbe.keyboard.steer === 0 &&
      p2AfterProbe.keyboard.throttle === 0 &&
      p2AfterProbe.keyboard.brake === 0 &&
      p2AfterProbe.merged.steer === 0 &&
      p2AfterProbe.merged.throttle === 0 &&
      p2AfterProbe.merged.steerAnalog === false &&
      p2AfterProbe.preset === "casual" &&
      p2AssistsEqual(p2AfterProbe.assists, casualAssists) &&
      p2AfterProbe.storedRealism === "casual" &&
      p2AfterProbe.storedAssists === encodeAssists(casualAssists),
    `p2ProbeReleased: ${JSON.stringify(p2AfterProbe)}`
  );

  // Restore the exact pre-Phase-2 storage snapshot and verify the condition
  // helpers and defaults still read the overcast/hard garage state.
  await page.evaluate((storage) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(storage)) {
      localStorage.setItem(key, value);
    }
  }, p2Baseline.storage);
  await reloadPage();
  const p2CleanupState = await page.evaluate(() => {
    const t = window.__tarmac;
    const snap = t.snapshot();
    const storage = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null) storage[key] = localStorage.getItem(key);
    }
    return {
      mode: snap.mode,
      running: snap.running,
      car: snap.car,
      layout: snap.layout,
      weather: t.weather,
      tyre: t.tyre,
      tyreWear: t.tyreWear,
      storedWeather: localStorage.getItem("tarmac.weather"),
      storedTyre: localStorage.getItem("tarmac.tyre"),
      storedRealism: localStorage.getItem("tarmac.realism"),
      storedAssists: localStorage.getItem("tarmac.assists"),
      storedCareer: localStorage.getItem("tarmac.career"),
      storedMode: localStorage.getItem("tarmac.mode"),
      storedDriver: localStorage.getItem("tarmac.driver"),
      storedHelmet: localStorage.getItem("tarmac.helmet"),
      career: t.career,
      assistPreset: t.assistPreset,
      assists: t.assists,
      assistsLocked: t.assistsLocked,
      custom: t.custom,
      tune: snap.tune,
      storage,
    };
  });
  const p2CleanupConditions = await page.evaluate(readConditions);
  await p2OpenTuneTab();
  const p2CleanupUi = await page.evaluate(readAssistUi);
  const p2CleanupInfo = await page.evaluate(readP2State);
  check(
    "p2CleanupState",
    p2CleanupState.mode === "hotlap" &&
      p2CleanupState.mode === p2Baseline.mode &&
      p2CleanupState.running === false &&
      p2CleanupState.car === p2Baseline.car &&
      p2CleanupState.layout === p2Baseline.layout &&
      p2CleanupState.weather === "overcast" &&
      p2CleanupState.tyre === "hard" &&
      p2CleanupState.tyreWear === 0 &&
      p2CleanupState.storedWeather === "overcast" &&
      p2CleanupState.storedTyre === "hard" &&
      p2CleanupState.storedRealism === null &&
      p2CleanupState.storedAssists === null &&
      p2CleanupState.storedCareer === null &&
      p2CleanupState.storedMode === "hotlap" &&
      p2CleanupState.storedDriver === null &&
      p2CleanupState.storedHelmet === null &&
      p2CleanupState.career === null &&
      p2CleanupState.assistPreset === DEFAULT_REALISM &&
      p2AssistsEqual(p2CleanupState.assists, P2_ZERO) &&
      p2CleanupState.assistsLocked === false &&
      isDeepStrictEqual(p2CleanupState.storage, p2Baseline.storage) &&
      isDeepStrictEqual(p2CleanupState.custom, p2Baseline.custom) &&
      isDeepStrictEqual(p2CleanupState.tune, p2Baseline.tune) &&
      p2MatchesFactors(p2CleanupInfo, "overcast", "hard", 0, "standard") &&
      p2UiMatches(p2CleanupUi, "standard", P2_ZERO, false),
    `p2CleanupState: ${JSON.stringify({ p2Baseline, p2CleanupState, p2CleanupUi })}`
  );
  check(
    "p2CleanupConditions",
    p2CleanupConditions.mode === "hotlap" &&
      p2CleanupConditions.running === false &&
      p2CleanupConditions.car === p2Baseline.car &&
      p2CleanupConditions.layout === p2Baseline.layout &&
      p2CleanupConditions.weather === "overcast" &&
      p2CleanupConditions.tyre === "hard" &&
      p2CleanupConditions.tyreWear === 0 &&
      p2CleanupConditions.weatherLabel === "OVERCAST" &&
      p2CleanupConditions.weatherGrip === "92% GRIP" &&
      matchesFactors(p2CleanupConditions, "overcast", "hard", 0) &&
      matchesConditionUi(p2CleanupConditions, "overcast", "hard", 0) &&
      matchesScene(p2CleanupConditions, "overcast") &&
      matchesWeatherBody(p2CleanupConditions, "overcast") &&
      matchesTyreBody(p2CleanupConditions, "hard", 0),
    `p2CleanupConditions: ${JSON.stringify(p2CleanupConditions)}`
  );

  // ------------------------------------------- characters, radio and career
  // The browser checks below drive the driver studio, the engineer/rival
  // radio feed, race results and the full contract-driven career ladder. Each
  // DOM snapshot is compared against the same pure functions the page renders
  // from, and stored state is verified across reloads.
  const careerChromeExpected = (meta) => ({
    chipHelmet: finalHelmetSvg25,
    chipName: "ACE TURBO",
    chipMeta: meta,
    stageHelmet: finalHelmetSvg40,
    stageName: "ACE TURBO",
    stageMeta: meta,
    modeBadge: "CAREER",
    modeBadgeCls: "badge career",
    lapTotalHidden: false,
    lapTotal: "/ 3",
    positionHidden: false,
    difficultyHidden: false,
    difficulty: "MODERATE",
    startLabel: "START CAREER",
    startDisabled: false,
    feedHidden: false,
    resultsVisible: false,
    modalHidden: true,
  });
  const hotlapChromeExpected = () => ({
    chipHelmet: finalHelmetSvg25,
    chipName: "ACE TURBO",
    chipMeta: "TARMAC · #99",
    stageHelmet: finalHelmetSvg40,
    stageName: "ACE TURBO",
    stageMeta: "TARMAC · #99",
    modeBadge: "PRACTICE",
    modeBadgeCls: "badge hotlap",
    lapTotalHidden: true,
    positionHidden: true,
    difficultyHidden: true,
    startLabel: "START ENGINE",
    startDisabled: false,
    feedHidden: true,
    resultsVisible: false,
  });

  const startState = await page.evaluate(() => ({
    snapshot: window.__tarmac.snapshot(),
    driver: window.__tarmac.driver,
    helmet: window.__tarmac.helmet,
    career: window.__tarmac.career,
    radio: window.__tarmac.radio,
    resultsVisible: !document.getElementById("results").hidden,
    stored: {
      weather: window.localStorage.getItem("tarmac.weather"),
      tyre: window.localStorage.getItem("tarmac.tyre"),
      driver: window.localStorage.getItem("tarmac.driver"),
      helmet: window.localStorage.getItem("tarmac.helmet"),
      career: window.localStorage.getItem("tarmac.career"),
    },
  }));
  const startLayout = startState.snapshot.layout;
  const startLayoutLabel = LAYOUTS[startLayout]?.label.toUpperCase() ?? "";
  const startBest = startState.snapshot.bestLap;
  const playerCar = startState.snapshot.car;
  const finalHelmetSvg25 = domMarkup(helmetSvg(FINAL_HELMET, { size: 25, decorative: true }));
  const finalHelmetSvg40 = domMarkup(helmetSvg(FINAL_HELMET, { size: 40, decorative: true }));
  checkDeep(
    "charStart",
    {
      snapshot: {
        mode: "hotlap",
        running: false,
        layout: startLayout,
        car: playerCar,
        weather: "overcast",
        tyre: "hard",
        tyreWear: 0,
        difficulty: "moderate",
        career: null,
        driver: { name: "YOU", number: 7 },
        helmet: DEFAULT_HELMET,
      },
      driver: DEFAULT_DRIVER,
      helmet: DEFAULT_HELMET,
      career: null,
      radio: [],
      resultsVisible: false,
      stored: {
        weather: "overcast",
        tyre: "hard",
        driver: null,
        helmet: null,
        career: null,
      },
    },
    startState
  );

  // Driver studio: default livery -> pattern/visor/paint edit -> name/number
  // edit -> reload persistence.
  await page.click('.config-tab[data-tab="driver"]');
  await page.waitForTimeout(150);
  checkDeep(
    "charDriverDefault",
    expectedDriverPanel(DEFAULT_DRIVER),
    await page.evaluate(readDriverPanel)
  );

  await page.click('#helmet-pattern-picker [data-helmet-pattern="chevron"]');
  await page.click('#helmet-visor-picker [data-helmet-visor="gold"]');
  await page.evaluate(() => {
    const input = document.getElementById("helmet-primary");
    input.value = "#00aaff";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  checkDeep(
    "charHelmetEdit",
    expectedDriverPanel(HELMET_EDITED_DRIVER, {
      driver: JSON.stringify(HELMET_EDITED_DRIVER),
      helmet: JSON.stringify(FINAL_HELMET),
      career: null,
    }),
    await page.evaluate(readDriverPanel)
  );

  await page.fill("#driver-name", "ace turbo");
  await page.evaluate(() => {
    document
      .getElementById("driver-name")
      .dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.fill("#driver-number", "99");
  await page.evaluate(() => {
    document
      .getElementById("driver-number")
      .dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForTimeout(80);
  checkDeep(
    "charDriverFinal",
    expectedDriverPanel(FINAL_DRIVER, {
      driver: JSON.stringify(FINAL_DRIVER),
      helmet: JSON.stringify(FINAL_HELMET),
      career: null,
    }),
    await page.evaluate(readDriverPanel)
  );

  await reloadPage();
  await page.click('.config-tab[data-tab="driver"]');
  await page.waitForTimeout(150);
  checkDeep(
    "charDriverPersist",
    expectedDriverPanel(FINAL_DRIVER, {
      driver: JSON.stringify(FINAL_DRIVER),
      helmet: JSON.stringify(FINAL_HELMET),
      career: null,
    }),
    await page.evaluate(readDriverPanel)
  );

  // Race mode: the garage chrome carries the custom driver and helmet, the
  // fixed overcast/hard setup stays editable and the 12-car grid carries the
  // named rival drivers.
  await page.click('#mode-toggle [data-mode="race"]');
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.mode === "race" && !snap.running;
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(200);
  const raceMenu = await page.evaluate(readConditions);
  check(
    "charRaceMenuConditions",
    raceMenu.mode === "race" &&
      raceMenu.running === false &&
      raceMenu.layout === startLayout &&
      raceMenu.car === playerCar &&
      raceMenu.weather === "overcast" &&
      raceMenu.tyre === "hard" &&
      raceMenu.tyreWear === 0 &&
      raceMenu.storedWeather === "overcast" &&
      raceMenu.storedTyre === "hard" &&
      raceMenu.enabledConditions === true &&
      raceMenu.weatherLabel === "OVERCAST" &&
      matchesFactors(raceMenu, "overcast", "hard", 0) &&
      matchesConditionUi(raceMenu, "overcast", "hard", 0) &&
      matchesScene(raceMenu, "overcast") &&
      matchesWeatherBody(raceMenu, "overcast") &&
      matchesTyreBody(raceMenu, "hard", 0),
    `charRaceMenuConditions: ${JSON.stringify(raceMenu)}`
  );
  checkDeep(
    "charRaceMenuChrome",
    {
      chipHelmet: finalHelmetSvg25,
      chipName: "ACE TURBO",
      chipMeta: "TARMAC · #99",
      stageHelmet: finalHelmetSvg40,
      stageName: "ACE TURBO",
      stageMeta: "TARMAC · #99",
      modeBadge: "RACE",
      modeBadgeCls: "badge race",
      lapTotalHidden: false,
      lapTotal: "/ 3",
      positionHidden: false,
      difficultyHidden: false,
      difficulty: "MODERATE",
      startLabel: "START RACE",
      startDisabled: false,
      feedHidden: true,
      resultsVisible: false,
      modalHidden: true,
    },
    await page.evaluate(readChrome)
  );

  await page.click("#start-button");
  const grid = await page
    .waitForFunction(
      () => {
        const t = window.__tarmac;
        const snap = t.snapshot();
        const radio = t.radio;
        if (
          !(
            snap.running &&
            snap.mode === "race" &&
            snap.countdown <= 0 &&
            radio.length >= 4
          )
        ) {
          return false;
        }
        const feed = document.getElementById("radio-feed");
        return {
          snap,
          entries: t.rivalEntries,
          radio,
          rivalWeather: t.rivalWeather,
          feedHidden: feed.hidden,
          feed: Array.from(feed.querySelectorAll(".radio-msg")).map((node) => ({
            cls: node.className,
            style: node.getAttribute("style"),
            head: [
              node.querySelector(".radio-head span")?.textContent ?? "",
              node.querySelector(".radio-head em")?.textContent ?? "",
            ],
            text: node.querySelector(".radio-text")?.textContent ?? "",
          })),
        };
      },
      null,
      { timeout: 180000, polling: 50 }
    )
    .then((handle) => handle.jsonValue());
  checkDeep(
    "charRaceGridSnapshot",
    {
      running: true,
      mode: "race",
      layout: startLayout,
      car: playerCar,
      weather: "overcast",
      tyre: "hard",
      tyreWear: 0,
      difficulty: "moderate",
      raceFinished: false,
      retired: false,
      paused: false,
      countdown: 0,
      driver: { name: "ACE TURBO", number: 99 },
      helmet: FINAL_HELMET,
      career: null,
    },
    grid.snap
  );
  const otherCarIds = CAR_IDS.filter((id) => id !== playerCar);
  check(
    "charRaceGrid",
    grid.rivalWeather === "overcast" &&
      grid.entries.length === 11 &&
      new Set(grid.entries.map((entry) => entry.carId)).size === 11 &&
      grid.entries.every(
        (entry) => entry.carId !== playerCar && CAR_IDS.includes(entry.carId)
      ) &&
      grid.entries
        .map((entry) => entry.carId)
        .sort()
        .join(",") === otherCarIds.slice().sort().join(","),
    JSON.stringify({
      rivalWeather: grid.rivalWeather,
      entries: grid.entries.map((entry) => ({
        carId: entry.carId,
        driverId: entry.driverId,
        name: entry.name,
        team: entry.team,
        number: entry.number,
        color: entry.color,
        teamId: entry.teamId,
        difficulty: entry.difficulty,
      })),
    })
  );
  const gridEntriesExpected = RIVAL_DRIVERS.map((driver) => ({
    name: driver.name,
    team: driver.team,
    driverId: driver.id,
    number: driver.number,
    color: driver.teamColor,
    teamId: driver.teamId,
    helmet: driver.helmet,
    driver,
    difficulty: "moderate",
  }));
  checkDeep("charRaceGridEntries", gridEntriesExpected, grid.entries);
  const raceRadioExpected = [
    engineerEntry(1, "lights", { lap: 1, total: 3 }),
    engineerEntry(2, "weather", { weather: "OVERCAST" }),
    rivalEntry(3, "taunt", RIVAL_DRIVERS[0], { lap: 1 }),
    engineerEntry(4, "go", { lap: 1, total: 3 }),
  ];
  checkDeep("charRaceRadio", publicRadio(raceRadioExpected), grid.radio);
  checkDeep("charRaceFeed", expectedFeed(raceRadioExpected), grid.feed);
  check("charRaceFeedShown", grid.feedHidden === false);

  // Race finish: engineer finish call + runner-up losing radio, results with
  // driver helmet/team identity, and the share card.
  const raceDone = await page.evaluate(() => {
    const t = window.__tarmac;
    t.quitToMenu();
    t.startEngine();
    t.skipCountdown();
    const before = {
      snap: t.snapshot(),
      entries: t.rivalEntries,
      radio: t.radio,
    };
    t.finishRace();
    return { before, radio: t.radio, snap: t.snapshot() };
  });
  checkDeep(
    "charRaceStartSnapshot",
    {
      running: true,
      mode: "race",
      layout: startLayout,
      car: playerCar,
      weather: "overcast",
      tyre: "hard",
      raceFinished: false,
      retired: false,
      countdown: 0,
      raceClock: 0,
      driver: { name: "ACE TURBO", number: 99 },
      helmet: FINAL_HELMET,
      career: null,
    },
    raceDone.before.snap
  );
  checkDeep(
    "charRaceStartRadio",
    publicRadio([
      engineerEntry(5, "lights", { lap: 1, total: 3 }),
      engineerEntry(6, "weather", { weather: "OVERCAST" }),
    ]),
    raceDone.before.radio
  );
  checkDeep(
    "charRaceFinishSnapshot",
    {
      running: true,
      mode: "race",
      raceFinished: true,
      retired: false,
      countdown: 0,
      raceClock: 0,
      position: 1,
      damage: 0,
      driver: { name: "ACE TURBO", number: 99 },
      helmet: FINAL_HELMET,
      career: null,
    },
    raceDone.snap
  );
  checkDeep(
    "charRaceFinishRadio",
    publicRadio([
      engineerEntry(5, "lights", { lap: 1, total: 3 }),
      engineerEntry(6, "weather", { weather: "OVERCAST" }),
      engineerEntry(7, "finish", { position: 1, count: 7 }),
      rivalEntry(8, "lose", RIVAL_DRIVERS[0], { position: 2, count: 8 }),
    ]),
    raceDone.radio
  );
  const raceBoard = boardFrom(raceDone.before.entries, {
    elapsed: raceDone.before.snap.raceClock,
    retired: false,
    laps: 3,
    length: LAYOUTS[startLayout].length,
    player: playerIdentityFor(null),
  });
  const raceTargets = await page.evaluate(() => window.__tarmac.medals.targets);
  const raceBest = raceDone.before.snap.bestLap;
  const raceMedal = raceBest ? medalFor(raceBest, raceTargets) : null;
  checkDeep(
    "charRaceResults",
    expectedResults({
      eyebrow: "RACE COMPLETE",
      title: "P1",
      subtitle: `3 LAPS · ${startLayoutLabel}`,
      stats: [
        ["YOUR TIME", fmtTime(raceDone.before.snap.raceClock)],
        ["BEST LAP", raceBest ? fmtTime(raceBest) : "--:--.---"],
        ["FIELD", "12 CARS · MODERATE"],
        ["MEDAL", raceMedal ? raceMedal.toUpperCase() : "—"],
      ],
      board: raceBoard,
      againLabel: "RACE AGAIN",
      garageLabel: "BACK TO GARAGE",
    }),
    await page.evaluate(readResults)
  );
  await runShareCheck("charRaceShare", "tarmac-race.png");

  await page.click("#results-garage");
  await page.waitForFunction(
    () => {
      const t = window.__tarmac;
      const snap = t.snapshot();
      return !snap.running && snap.mode === "race" && !t.resultsVisible;
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(200);
  checkDeep(
    "charRaceGarageChrome",
    {
      modeBadge: "RACE",
      modeBadgeCls: "badge race",
      startLabel: "START RACE",
      startDisabled: false,
      chipMeta: "TARMAC · #99",
      stageMeta: "TARMAC · #99",
      feedHidden: true,
      resultsVisible: false,
      modalHidden: true,
    },
    await page.evaluate(readChrome)
  );
  const racePodiumAfter = await page.evaluate(() => {
    const podium = document.getElementById("results-podium");
    return { hidden: podium.hidden, children: podium.children.length };
  });
  check(
    "charRacePodiumCleared",
    racePodiumAfter.hidden === true && racePodiumAfter.children === 0,
    JSON.stringify(racePodiumAfter)
  );

  // Career: fresh hub on hotlap, then round 1 (Monza, clear/medium, Arrow).
  await page.click('#mode-toggle [data-mode="hotlap"]');
  await page.waitForFunction(
    () => {
      const snap = window.__tarmac.snapshot();
      return snap.mode === "hotlap" && !snap.running;
    },
    null,
    { timeout: 15000 }
  );
  await page.click("#career-button");
  await page.waitForSelector("#career-modal:not([hidden])");
  await page.waitForTimeout(150);
  const c0 = createCareer(FINAL_DRIVER);
  const hubFresh = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      career: t.career,
      stored: window.localStorage.getItem("tarmac.career"),
      snap: t.snapshot(),
    };
  });
  checkDeep("charCareerFreshState", c0, hubFresh.career);
  checkDeep("charCareerFreshStored", c0, JSON.parse(hubFresh.stored));
  checkDeep(
    "charCareerFreshSnapshot",
    {
      mode: "hotlap",
      running: false,
      career: { season: 1, round: 0, points: 0, teamId: "arrow", seasonComplete: false },
    },
    hubFresh.snap
  );
  checkDeep("charCareerHubFresh", expectedHub(c0), await page.evaluate(readCareerHub));

  await page.click("#career-start");
  const careerStart1 = await page
    .waitForFunction(
      () => {
        const t = window.__tarmac;
        const snap = t.snapshot();
        const radio = t.radio;
        if (
          !(
            snap.running &&
            snap.mode === "career" &&
            snap.layout === "monza" &&
            t.career?.season === 1 &&
            t.career?.round === 0 &&
            radio.length >= 1
          )
        ) {
          return false;
        }
        return { snap, radio, career: t.career };
      },
      null,
      { timeout: 30000, polling: 50 }
    )
    .then((handle) => handle.jsonValue());
  checkDeep(
    "charCareerStartRadio",
    publicRadio([engineerEntry(9, "lights", { lap: 1, total: 3 })]),
    careerStart1.radio
  );
  checkDeep(
    "charCareerStartSnapshot",
    {
      running: true,
      mode: "career",
      layout: "monza",
      car: playerCar,
      weather: "clear",
      tyre: "medium",
      tyreWear: 0,
      raceFinished: false,
      retired: false,
      driver: { name: "ACE TURBO", number: 99 },
      helmet: FINAL_HELMET,
      career: { season: 1, round: 0, points: 0, teamId: "arrow", seasonComplete: false },
    },
    careerStart1.snap
  );
  checkDeep("charCareerStartState", c0, careerStart1.career);
  const startCond1 = await page.evaluate(readConditions);
  check(
    "charCareerStartConditions",
    startCond1.mode === "career" &&
      startCond1.running === true &&
      startCond1.layout === "monza" &&
      startCond1.car === playerCar &&
      startCond1.weather === "clear" &&
      startCond1.tyre === "medium" &&
      startCond1.tyreWear === 0 &&
      startCond1.storedWeather === "overcast" &&
      startCond1.storedTyre === "hard" &&
      startCond1.enabledConditions === false &&
      startCond1.disabledConditions === 9 &&
      matchesFactors(startCond1, "clear", "medium", 0) &&
      matchesConditionUi(startCond1, "clear", "medium", 0) &&
      matchesScene(startCond1, "clear") &&
      matchesWeatherBody(startCond1, "clear") &&
      matchesTyreBody(startCond1, "medium", 0),
    `charCareerStartConditions: ${JSON.stringify(startCond1)}`
  );
  checkDeep(
    "charCareerStartChrome",
    careerChromeExpected("ARROW · #99"),
    await page.evaluate(readChrome)
  );

  // Round 1: clean pass (radio), offtrack + wall contact (rate-limited radio),
  // tyre wear call, then finish with a P1 classification.
  await page.evaluate(() => {
    const t = window.__tarmac;
    t.skipCountdown();
    t.parkAt(188);
    const tan = t.track.tangents[188];
    const heading = Math.atan2(tan.x, tan.z) + Math.PI / 2;
    const speed = 60;
    t.carState.heading = heading;
    t.carState.vx = Math.sin(heading) * speed;
    t.carState.vz = Math.cos(heading) * speed;
    t.carState.speed = speed;
    t.carState.vF = speed;
    t.carState.vR = 0;
    t.carState.steer = 0;
  });
  const parkRadio = await page
    .waitForFunction(
      () => {
        const t = window.__tarmac;
        const radio = t.radio;
        if (!radio.some((msg) => msg.id === 12)) return false;
        return { radio, snap: t.snapshot() };
      },
      null,
      { timeout: 120000, polling: 50 }
    )
    .then((handle) => handle.jsonValue());
  const careerRadioAfterPark = [
    engineerEntry(9, "lights", { lap: 1, total: 3 }),
    rivalEntry(10, "pass", RIVAL_DRIVERS[0], { count: 10 }),
    engineerEntry(11, "offtrack", { count: 11 }),
    engineerEntry(12, "wall", { count: 12 }),
  ];
  checkDeep("charCareerParkRadio", publicRadio(careerRadioAfterPark), parkRadio.radio);
  checkDeep(
    "charCareerParkSnapshot",
    {
      running: true,
      mode: "career",
      layout: "monza",
      weather: "clear",
      tyre: "medium",
      retired: false,
      raceFinished: false,
      career: { season: 1, round: 0, points: 0, teamId: "arrow", seasonComplete: false },
    },
    parkRadio.snap
  );
  check(
    "charCareerParkClock",
    parkRadio.snap.raceClock > 0 && parkRadio.snap.lap === 1,
    JSON.stringify({
      raceClock: parkRadio.snap.raceClock,
      lap: parkRadio.snap.lap,
      progress: parkRadio.snap.progress,
    })
  );

  await page.evaluate(() => {
    window.__tarmac.setTyreWear(0.75);
  });
  const wearRadio = await page
    .waitForFunction(
      () => {
        const t = window.__tarmac;
        const radio = t.radio;
        if (!radio.some((msg) => msg.id === 13)) return false;
        return { radio, snap: t.snapshot(), wear: t.tyreWear };
      },
      null,
      { timeout: 30000, polling: 50 }
    )
    .then((handle) => handle.jsonValue());
  checkDeep(
    "charCareerWearRadio",
    publicRadio([
      ...careerRadioAfterPark,
      engineerEntry(13, "wear", { wear: "25%", count: 13 }),
    ]),
    wearRadio.radio
  );
  check(
    "charCareerWear",
    Math.abs(wearRadio.wear - 0.75) <= 1e-3 &&
      Math.abs(wearRadio.snap.tyreWear - wearRadio.wear) < 1e-9 &&
      wearRadio.snap.tyre === "medium",
    JSON.stringify({ wear: wearRadio.wear, snapWear: wearRadio.snap.tyreWear })
  );
  const career1Done = await page.evaluate(() => {
    const t = window.__tarmac;
    const before = {
      snap: t.snapshot(),
      entries: t.rivalEntries,
      radio: t.radio,
    };
    t.finishCareer();
    return {
      before,
      radio: t.radio,
      snap: t.snapshot(),
      career: t.career,
      stored: window.localStorage.getItem("tarmac.career"),
    };
  });
  checkDeep(
    "charCareer1BeforeRadio",
    publicRadio([
      ...careerRadioAfterPark,
      engineerEntry(13, "wear", { wear: "25%", count: 13 }),
    ]),
    career1Done.before.radio
  );
  checkDeep(
    "charCareer1FinishRadio",
    publicRadio([
      ...careerRadioAfterPark,
      engineerEntry(13, "wear", { wear: "25%", count: 13 }),
      engineerEntry(14, "finish", { position: 1, count: 14 }),
      rivalEntry(15, "lose", RIVAL_DRIVERS[0], { position: 2, count: 15 }),
    ]),
    career1Done.radio
  );
  checkDeep(
    "charCareer1Snapshot",
    {
      running: true,
      mode: "career",
      raceFinished: true,
      retired: false,
      career: { season: 1, round: 1, points: 25, teamId: "arrow", seasonComplete: false },
    },
    career1Done.snap
  );
  const career1Board = boardFrom(career1Done.before.entries, {
    elapsed: career1Done.before.snap.raceClock,
    retired: false,
    laps: 3,
    length: LAYOUTS.monza.length,
    player: playerIdentityFor("arrow"),
  });
  const c1 = recordRound(c0, {
    position: career1Board.find((entry) => entry.player).position,
    retired: false,
    contacts: [],
    cleanPasses: [0],
    bestLap: career1Done.before.snap.bestLap,
    time: career1Done.before.snap.raceClock,
    weatherId: "clear",
    tyreId: "medium",
  });
  checkDeep("charCareer1State", c1, career1Done.career);
  checkDeep("charCareer1Stored", c1, JSON.parse(career1Done.stored));
  const c1Rank = rankedStandings(c1, "ACE TURBO").find((entry) => entry.player).position;
  checkDeep(
    "charCareer1Results",
    expectedResults({
      eyebrow: "ROUND 1 · ITALIAN GP",
      title: "P1",
      subtitle: "3 LAPS · AUTODROMO NAZIONALE MONZA · ITALIAN GP",
      stats: [
        ["YOUR TIME", fmtTime(career1Done.before.snap.raceClock)],
        [
          "BEST LAP",
          career1Done.before.snap.bestLap
            ? fmtTime(career1Done.before.snap.bestLap)
            : "--:--.---",
        ],
        ["POINTS", "+25 PTS"],
        ["SEASON", `${c1.points} PTS · P${c1Rank}`],
      ],
      board: career1Board,
      againLabel: "NEXT ROUND",
      garageLabel: "CAREER HUB",
    }),
    await page.evaluate(readResults)
  );
  await runShareCheck("charCareerShare", "tarmac-career-s1-r1.png");

  // Round 2 (Monaco, overcast/medium): the fixed event conditions replace the
  // garage setup without overwriting the stored preferences.
  await page.click("#results-again");
  const round2 = await page
    .waitForFunction(
      () => {
        const t = window.__tarmac;
        const snap = t.snapshot();
        const radio = t.radio;
        if (
          !(
            snap.running &&
            snap.mode === "career" &&
            snap.layout === "monaco" &&
            t.career?.round === 1 &&
            radio.length >= 2
          )
        ) {
          return false;
        }
        return {
          snap,
          radio,
          career: t.career,
          storedLayout: window.localStorage.getItem("tarmac.layout"),
          storedWeather: window.localStorage.getItem("tarmac.weather"),
          storedTyre: window.localStorage.getItem("tarmac.tyre"),
        };
      },
      null,
      { timeout: 30000, polling: 50 }
    )
    .then((handle) => handle.jsonValue());
  checkDeep(
    "charCareer2StartRadio",
    publicRadio([
      engineerEntry(16, "lights", { lap: 1, total: 3 }),
      engineerEntry(17, "weather", { weather: "OVERCAST" }),
    ]),
    round2.radio
  );
  checkDeep(
    "charCareer2StartSnapshot",
    {
      running: true,
      mode: "career",
      layout: "monaco",
      car: playerCar,
      weather: "overcast",
      tyre: "medium",
      tyreWear: 0,
      raceFinished: false,
      retired: false,
      damage: 0,
      career: { season: 1, round: 1, points: 25, teamId: "arrow", seasonComplete: false },
    },
    round2.snap
  );
  checkDeep("charCareer2StartState", c1, round2.career);
  check(
    "charCareer2StartStorage",
    round2.storedLayout === "monaco" &&
      round2.storedWeather === "overcast" &&
      round2.storedTyre === "hard",
    JSON.stringify({
      layout: round2.storedLayout,
      weather: round2.storedWeather,
      tyre: round2.storedTyre,
    })
  );
  checkDeep(
    "charCareer2StartChrome",
    careerChromeExpected("ARROW · #99"),
    await page.evaluate(readChrome)
  );

  // Retirement: 100% damage retires the car, the engineer calls retirement and
  // the rival winner takes the radio, then the DNF results render.
  const career2Done = await page.evaluate(() => {
    const t = window.__tarmac;
    t.skipCountdown();
    const before = {
      snap: t.snapshot(),
      entries: t.rivalEntries,
      radio: t.radio,
    };
    t.setDamage(100);
    t.finishCareer();
    return {
      before,
      radio: t.radio,
      snap: t.snapshot(),
      career: t.career,
      stored: window.localStorage.getItem("tarmac.career"),
    };
  });
  const round2StartRadio = [
    engineerEntry(16, "lights", { lap: 1, total: 3 }),
    engineerEntry(17, "weather", { weather: "OVERCAST" }),
  ];
  checkDeep("charCareer2BeforeRadio", publicRadio(round2StartRadio), career2Done.before.radio);
  checkDeep(
    "charCareer2FinishRadio",
    publicRadio([
      ...round2StartRadio,
      engineerEntry(18, "retire", { count: 18 }),
      rivalEntry(19, "win", RIVAL_DRIVERS[0], { position: 1, count: 19 }),
    ]),
    career2Done.radio
  );
  checkDeep(
    "charCareer2Snapshot",
    {
      running: true,
      mode: "career",
      raceFinished: true,
      retired: true,
      damage: 100,
      raceClock: 0,
      career: { season: 1, round: 2, points: 25, teamId: "arrow", seasonComplete: false },
    },
    career2Done.snap
  );
  const careerRetireBoard = boardFrom(career2Done.before.entries, {
    elapsed: career2Done.before.snap.raceClock,
    retired: true,
    laps: 3,
    length: LAYOUTS.monaco.length,
    player: playerIdentityFor("arrow"),
  });
  const c2 = recordRound(c1, {
    position: careerRetireBoard.find((entry) => entry.player).position,
    retired: true,
    contacts: [],
    cleanPasses: [],
    bestLap: career2Done.before.snap.bestLap,
    time: career2Done.before.snap.raceClock,
    weatherId: "overcast",
    tyreId: "medium",
  });
  checkDeep("charCareer2State", c2, career2Done.career);
  checkDeep("charCareer2Stored", c2, JSON.parse(career2Done.stored));
  const c2Rank = rankedStandings(c2, "ACE TURBO").find((entry) => entry.player).position;
  checkDeep(
    "charCareer2Results",
    expectedResults({
      eyebrow: "RETIRED · ROUND 2 · MONACO GP",
      title: "DNF",
      subtitle: "DAMAGE 100% · 3 LAPS · MODERATE · CIRCUIT DE MONACO",
      stats: [
        ["YOUR TIME", "DNF"],
        [
          "BEST LAP",
          career2Done.before.snap.bestLap
            ? fmtTime(career2Done.before.snap.bestLap)
            : "--:--.---",
        ],
        ["POINTS", "+0 PTS"],
        ["SEASON", `${c2.points} PTS · P${c2Rank}`],
      ],
      board: careerRetireBoard,
      againLabel: "NEXT ROUND",
      garageLabel: "CAREER HUB",
    }),
    await page.evaluate(readResults)
  );

  // Returning to the garage from career results restores the stored garage
  // setup (Monza, overcast, hard) and opens the career hub over it.
  await page.click("#results-garage");
  await page.waitForFunction(
    (layout) => {
      const t = window.__tarmac;
      const snap = t.snapshot();
      return (
        snap.mode === "hotlap" &&
        !snap.running &&
        snap.layout === layout &&
        t.career?.round === 2 &&
        document.getElementById("career-modal").hidden === false
      );
    },
    startLayout,
    { timeout: 30000, polling: 50 }
  );
  await page.waitForTimeout(200);
  const hubAfterRetire = await page.evaluate(() => {
    const t = window.__tarmac;
    const podium = document.getElementById("results-podium");
    return {
      snap: t.snapshot(),
      radio: t.radio,
      career: t.career,
      stored: {
        weather: window.localStorage.getItem("tarmac.weather"),
        tyre: window.localStorage.getItem("tarmac.tyre"),
        layout: window.localStorage.getItem("tarmac.layout"),
        career: window.localStorage.getItem("tarmac.career"),
      },
      podium: { hidden: podium.hidden, children: podium.children.length },
    };
  });
  checkDeep(
    "charCareerHubAfterRetireSnapshot",
    {
      mode: "hotlap",
      layout: startLayout,
      weather: "overcast",
      tyre: "hard",
      tyreWear: 0,
      running: false,
      raceFinished: false,
      retired: false,
      damage: 0,
      raceClock: 0,
      lap: 1,
      progress: 0,
      speed: 0,
      paused: false,
      countdown: 0,
      bestLap: startBest,
      car: playerCar,
      career: { season: 1, round: 2, points: 25, teamId: "arrow", seasonComplete: false },
    },
    hubAfterRetire.snap
  );
  checkDeep("charCareerHubAfterRetireState", c2, hubAfterRetire.career);
  checkDeep("charCareerHubAfterRetireStored", c2, JSON.parse(hubAfterRetire.stored.career));
  checkDeep("charCareerHubAfterRetireRadio", [], hubAfterRetire.radio);
  check(
    "charCareerHubAfterRetireGarage",
    hubAfterRetire.stored.weather === "overcast" &&
      hubAfterRetire.stored.tyre === "hard" &&
      hubAfterRetire.stored.layout === startLayout &&
      hubAfterRetire.podium.hidden === true &&
      hubAfterRetire.podium.children === 0,
    JSON.stringify({ stored: hubAfterRetire.stored, podium: hubAfterRetire.podium })
  );
  checkDeep(
    "charCareerHubAfterRetireChrome",
    { ...hotlapChromeExpected(), modalHidden: false },
    await page.evaluate(readChrome)
  );
  checkDeep(
    "charCareerHubAfterRetire",
    expectedHub(c2),
    await page.evaluate(readCareerHub)
  );

  // Late-season state: seed a 23-round season into storage and reload. The
  // page must decode it, keep the driver profile and land on the final round.
  const roundList = careerRounds(1);
  let state23 = createCareer(FINAL_DRIVER);
  for (let index = 0; index < 23; index += 1) {
    state23 = recordRound(state23, {
      position: 1,
      retired: false,
      contacts: [],
      cleanPasses: [],
      bestLap: null,
      time: 60 + index,
      weatherId: roundList[index].weatherId,
      tyreId: roundList[index].tyreId,
    });
  }
  await page.evaluate((state) => {
    window.localStorage.setItem("tarmac.career", JSON.stringify(state));
  }, state23);
  await reloadPage();
  const reloadHub = await page.evaluate(() => {
    const t = window.__tarmac;
    const feed = document.getElementById("radio-feed");
    return {
      career: t.career,
      stored: window.localStorage.getItem("tarmac.career"),
      snap: t.snapshot(),
      radio: t.radio,
      feedHidden: feed.hidden,
      feedChildren: feed.children.length,
      storedDriver: window.localStorage.getItem("tarmac.driver"),
      storedHelmet: window.localStorage.getItem("tarmac.helmet"),
    };
  });
  checkDeep("charReloadCareerState", state23, reloadHub.career);
  checkDeep("charReloadCareerStored", state23, JSON.parse(reloadHub.stored));
  checkDeep(
    "charReloadSnapshot",
    {
      mode: "hotlap",
      layout: startLayout,
      weather: "overcast",
      tyre: "hard",
      tyreWear: 0,
      running: false,
      car: playerCar,
      career: { season: 1, round: 23, points: 575, teamId: "arrow", seasonComplete: false },
    },
    reloadHub.snap
  );
  checkDeep("charReloadRadio", [], reloadHub.radio);
  check(
    "charReloadProfile",
    reloadHub.feedHidden === true &&
      reloadHub.feedChildren === 0 &&
      reloadHub.storedDriver === JSON.stringify(FINAL_DRIVER) &&
      reloadHub.storedHelmet === JSON.stringify(FINAL_HELMET),
    JSON.stringify({
      feedHidden: reloadHub.feedHidden,
      feedChildren: reloadHub.feedChildren,
      storedDriver: reloadHub.storedDriver,
      storedHelmet: reloadHub.storedHelmet,
    })
  );
  checkDeep(
    "charReloadChrome",
    { ...hotlapChromeExpected(), modalHidden: true },
    await page.evaluate(readChrome)
  );

  await page.click("#career-button");
  await page.waitForSelector("#career-modal:not([hidden])");
  await page.waitForTimeout(150);
  checkDeep(
    "charCareerHubState23",
    expectedHub(state23),
    await page.evaluate(readCareerHub)
  );

  // Round 24 on Abu Dhabi decides the title, unlocks all contract offers and
  // moves the career into the season-complete hub.
  await page.click("#career-start");
  const round24 = await page
    .waitForFunction(
      () => {
        const t = window.__tarmac;
        const snap = t.snapshot();
        const radio = t.radio;
        if (
          !(
            snap.running &&
            snap.mode === "career" &&
            snap.layout === "abudhabi" &&
            t.career?.round === 23 &&
            radio.length >= 1
          )
        ) {
          return false;
        }
        return {
          snap,
          radio,
          career: t.career,
          storedLayout: window.localStorage.getItem("tarmac.layout"),
          storedWeather: window.localStorage.getItem("tarmac.weather"),
          storedTyre: window.localStorage.getItem("tarmac.tyre"),
        };
      },
      null,
      { timeout: 30000, polling: 50 }
    )
    .then((handle) => handle.jsonValue());
  checkDeep(
    "charRound24StartRadio",
    publicRadio([engineerEntry(1, "lights", { lap: 1, total: 3 })]),
    round24.radio
  );
  checkDeep(
    "charRound24StartSnapshot",
    {
      running: true,
      mode: "career",
      layout: "abudhabi",
      car: playerCar,
      weather: "clear",
      tyre: "medium",
      tyreWear: 0,
      raceFinished: false,
      retired: false,
      career: { season: 1, round: 23, points: 575, teamId: "arrow", seasonComplete: false },
    },
    round24.snap
  );
  checkDeep("charRound24StartState", state23, round24.career);
  check(
    "charRound24StartStorage",
    round24.storedLayout === "abudhabi" &&
      round24.storedWeather === "overcast" &&
      round24.storedTyre === "hard",
    JSON.stringify({
      layout: round24.storedLayout,
      weather: round24.storedWeather,
      tyre: round24.storedTyre,
    })
  );
  const startCond24 = await page.evaluate(readConditions);
  check(
    "charRound24Conditions",
    startCond24.mode === "career" &&
      startCond24.running === true &&
      startCond24.layout === "abudhabi" &&
      startCond24.car === playerCar &&
      startCond24.weather === "clear" &&
      startCond24.tyre === "medium" &&
      startCond24.tyreWear === 0 &&
      startCond24.storedWeather === "overcast" &&
      startCond24.storedTyre === "hard" &&
      startCond24.enabledConditions === false &&
      startCond24.disabledConditions === 9 &&
      matchesFactors(startCond24, "clear", "medium", 0) &&
      matchesConditionUi(startCond24, "clear", "medium", 0) &&
      matchesScene(startCond24, "clear") &&
      matchesWeatherBody(startCond24, "clear") &&
      matchesTyreBody(startCond24, "medium", 0),
    `charRound24Conditions: ${JSON.stringify(startCond24)}`
  );
  checkDeep(
    "charRound24Chrome",
    careerChromeExpected("ARROW · #99"),
    await page.evaluate(readChrome)
  );

  const season1Done = await page.evaluate(() => {
    const t = window.__tarmac;
    t.skipCountdown();
    const before = {
      snap: t.snapshot(),
      entries: t.rivalEntries,
      radio: t.radio,
    };
    t.finishCareer();
    return {
      before,
      radio: t.radio,
      snap: t.snapshot(),
      career: t.career,
      stored: window.localStorage.getItem("tarmac.career"),
    };
  });
  const round24StartRadio = [engineerEntry(1, "lights", { lap: 1, total: 3 })];
  checkDeep("charSeasonBeforeRadio", publicRadio(round24StartRadio), season1Done.before.radio);
  checkDeep(
    "charSeasonFinishRadio",
    publicRadio([
      ...round24StartRadio,
      engineerEntry(2, "finish", { position: 1, count: 2 }),
      rivalEntry(3, "lose", RIVAL_DRIVERS[0], { position: 2, count: 3 }),
    ]),
    season1Done.radio
  );
  checkDeep(
    "charSeasonSnapshot",
    {
      running: true,
      mode: "career",
      raceFinished: true,
      retired: false,
      raceClock: 0,
      career: { season: 1, round: 24, points: 600, teamId: "arrow", seasonComplete: true },
    },
    season1Done.snap
  );
  const seasonBoard = boardFrom(season1Done.before.entries, {
    elapsed: season1Done.before.snap.raceClock,
    retired: false,
    laps: 3,
    length: LAYOUTS.abudhabi.length,
    player: playerIdentityFor("arrow"),
  });
  const c24 = recordRound(state23, {
    position: seasonBoard.find((entry) => entry.player).position,
    retired: false,
    contacts: [],
    cleanPasses: [],
    bestLap: season1Done.before.snap.bestLap,
    time: season1Done.before.snap.raceClock,
    weatherId: "clear",
    tyreId: "medium",
  });
  checkDeep("charSeasonState", c24, season1Done.career);
  checkDeep("charSeasonStored", c24, JSON.parse(season1Done.stored));
  check(
    "charSeason24Summary",
    c24.seasonComplete === true &&
      c24.round === 24 &&
      c24.points === 600 &&
      c24.wins === 24 &&
      c24.podiums === 24 &&
      c24.championships === 1 &&
      c24.seasons.length === 1 &&
      c24.lastSeasonSummary?.championship === true &&
      c24.lastSeasonSummary?.champion === "player" &&
      c24.lastSeasonSummary?.championName === "ACE TURBO" &&
      c24.lastSeasonSummary?.objectiveMet === true &&
      c24.lastSeasonSummary?.position === 1 &&
      c24.offers.length === 11 &&
      isDeepStrictEqual(c24.offers, TEAM_ORDER),
    JSON.stringify({
      round: c24.round,
      points: c24.points,
      wins: c24.wins,
      podiums: c24.podiums,
      championships: c24.championships,
      seasons: c24.seasons.length,
      summary: c24.lastSeasonSummary,
      offers: c24.offers,
    })
  );
  const c24Rank = rankedStandings(c24, "ACE TURBO").find((entry) => entry.player).position;
  checkDeep(
    "charSeasonResults",
    expectedResults({
      eyebrow: "SEASON 1 COMPLETE · ABU DHABI GP",
      title: "P1",
      subtitle: "SEASON 1 COMPLETE · ABU DHABI GP",
      stats: [
        ["YOUR TIME", fmtTime(season1Done.before.snap.raceClock)],
        [
          "BEST LAP",
          season1Done.before.snap.bestLap
            ? fmtTime(season1Done.before.snap.bestLap)
            : "--:--.---",
        ],
        ["POINTS", "+25 PTS"],
        ["SEASON", `${c24.points} PTS · P${c24Rank}`],
      ],
      board: seasonBoard,
      againLabel: "CAREER HUB",
      garageLabel: "CAREER HUB",
    }),
    await page.evaluate(readResults)
  );
  await runShareCheck("charCareerCompleteShare", "tarmac-career-s1-r24.png");

  // Season complete: results-again opens the hub with all offers unlocked and
  // the start button disabled until a contract is signed.
  await page.click("#results-again");
  await page.waitForFunction(
    (layout) => {
      const t = window.__tarmac;
      const snap = t.snapshot();
      return (
        snap.mode === "hotlap" &&
        !snap.running &&
        snap.layout === layout &&
        t.career?.seasonComplete === true &&
        document.getElementById("career-modal").hidden === false
      );
    },
    startLayout,
    { timeout: 30000, polling: 50 }
  );
  await page.waitForTimeout(200);
  const hubComplete = await page.evaluate(() => {
    const t = window.__tarmac;
    const podium = document.getElementById("results-podium");
    return {
      snap: t.snapshot(),
      radio: t.radio,
      career: t.career,
      stored: {
        weather: window.localStorage.getItem("tarmac.weather"),
        tyre: window.localStorage.getItem("tarmac.tyre"),
        layout: window.localStorage.getItem("tarmac.layout"),
        career: window.localStorage.getItem("tarmac.career"),
      },
      podium: { hidden: podium.hidden, children: podium.children.length },
    };
  });
  checkDeep(
    "charHubCompleteSnapshot",
    {
      mode: "hotlap",
      layout: startLayout,
      weather: "overcast",
      tyre: "hard",
      tyreWear: 0,
      running: false,
      raceFinished: false,
      retired: false,
      damage: 0,
      raceClock: 0,
      lap: 1,
      progress: 0,
      speed: 0,
      paused: false,
      countdown: 0,
      bestLap: startBest,
      car: playerCar,
      career: { season: 1, round: 24, points: 600, teamId: "arrow", seasonComplete: true },
    },
    hubComplete.snap
  );
  checkDeep("charHubCompleteState", c24, hubComplete.career);
  checkDeep("charHubCompleteStored", c24, JSON.parse(hubComplete.stored.career));
  checkDeep("charHubCompleteRadio", [], hubComplete.radio);
  check(
    "charHubCompleteGarage",
    hubComplete.stored.weather === "overcast" &&
      hubComplete.stored.tyre === "hard" &&
      hubComplete.stored.layout === startLayout &&
      hubComplete.podium.hidden === true &&
      hubComplete.podium.children === 0,
    JSON.stringify({ stored: hubComplete.stored, podium: hubComplete.podium })
  );
  checkDeep(
    "charHubCompleteChrome",
    { ...hotlapChromeExpected(), modalHidden: false },
    await page.evaluate(readChrome)
  );
  const hubCompleteUi = await page.evaluate(readCareerHub);
  checkDeep("charCareerHubComplete", expectedHub(c24), hubCompleteUi);
  const offerButtons = hubCompleteUi.offers.buttons;
  check(
    "charCareerHubCompleteOffers",
    offerButtons.length === 11 &&
      hubCompleteUi.offers.note === null &&
      offerButtons[0].id === "aurora" &&
      offerButtons[0].cls === "career-offer" &&
      offerButtons[0].action === "SIGN CONTRACT" &&
      offerButtons[offerButtons.length - 1].id === "arrow" &&
      offerButtons[offerButtons.length - 1].cls === "career-offer current" &&
      offerButtons[offerButtons.length - 1].action === "CURRENT TEAM" &&
      hubCompleteUi.startDisabled === true &&
      hubCompleteUi.startLabel === "SEASON COMPLETE · CHOOSE A TEAM" &&
      hubCompleteUi.objective.met === true &&
      hubCompleteUi.objective.status === "OBJECTIVE MET" &&
      hubCompleteUi.objective.width === "100%" &&
      hubCompleteUi.calendar.length === 24 &&
      hubCompleteUi.calendar.every(
        (row) => row.cls === "career-round done" && row.state === "P1 · 25"
      ) &&
      isDeepStrictEqual(
        offerButtons.map((button) => button.id),
        TEAM_ORDER
      ),
    JSON.stringify({
      buttons: offerButtons.map((button) => [button.id, button.cls, button.action]),
      note: hubCompleteUi.offers.note,
      startDisabled: hubCompleteUi.startDisabled,
      startLabel: hubCompleteUi.startLabel,
      objective: hubCompleteUi.objective,
      calendar: hubCompleteUi.calendar.map((row) => [row.cls, row.state]),
    })
  );

  // Accepting a rival team's contract starts season 2 with a fresh standings
  // table while keeping the championships, history and garage setup.
  await page.click('#career-offers [data-career-offer="aurora"]');
  await page.waitForFunction(
    () => {
      const c = window.__tarmac.career;
      return c?.season === 2 && c?.round === 0 && c?.teamId === "aurora";
    },
    null,
    { timeout: 15000 }
  );
  const acceptedState = await page.evaluate(() => {
    const t = window.__tarmac;
    return {
      career: t.career,
      stored: window.localStorage.getItem("tarmac.career"),
      snap: t.snapshot(),
      radio: t.radio,
      storedWeather: window.localStorage.getItem("tarmac.weather"),
      storedTyre: window.localStorage.getItem("tarmac.tyre"),
      storedLayout: window.localStorage.getItem("tarmac.layout"),
      chipMeta: document.getElementById("driver-chip-meta").textContent,
      modalHidden: document.getElementById("career-modal").hidden,
    };
  });
  const accepted = acceptContract(c24, "aurora");
  checkDeep("charAcceptedState", accepted, acceptedState.career);
  checkDeep("charAcceptedStored", accepted, JSON.parse(acceptedState.stored));
  checkDeep(
    "charAcceptedSnapshot",
    {
      mode: "hotlap",
      running: false,
      career: { season: 2, round: 0, points: 0, teamId: "aurora", seasonComplete: false },
    },
    acceptedState.snap
  );
  check(
    "charAcceptedPreservesGarage",
    acceptedState.modalHidden === false &&
      acceptedState.radio.length === 0 &&
      acceptedState.storedWeather === "overcast" &&
      acceptedState.storedTyre === "hard" &&
      acceptedState.storedLayout === startLayout &&
      acceptedState.chipMeta === "TARMAC · #99" &&
      accepted.championships === 1 &&
      accepted.history.length === 24 &&
      accepted.seasons.length === 1 &&
      accepted.lastSeasonSummary === null &&
      accepted.offers.length === 0 &&
      accepted.teamId === "aurora" &&
      accepted.season === 2,
    JSON.stringify({
      modalHidden: acceptedState.modalHidden,
      radio: acceptedState.radio.length,
      storedWeather: acceptedState.storedWeather,
      storedTyre: acceptedState.storedTyre,
      storedLayout: acceptedState.storedLayout,
      chipMeta: acceptedState.chipMeta,
      championships: accepted.championships,
      history: accepted.history.length,
      seasons: accepted.seasons.length,
      lastSeasonSummary: accepted.lastSeasonSummary,
      offers: accepted.offers,
      teamId: accepted.teamId,
      season: accepted.season,
    })
  );
  checkDeep(
    "charCareerHubAccepted",
    expectedHub(accepted),
    await page.evaluate(readCareerHub)
  );

  // Season 2 round 1 at Monza on softs: fixed event conditions, Aurora team
  // identity on the HUD, then the first points of the new campaign.
  await page.click("#career-start");
  const season2Start = await page
    .waitForFunction(
      () => {
        const t = window.__tarmac;
        const snap = t.snapshot();
        const radio = t.radio;
        if (
          !(
            snap.running &&
            snap.mode === "career" &&
            t.career?.season === 2 &&
            t.career?.round === 0 &&
            snap.layout === "monza" &&
            radio.length >= 1
          )
        ) {
          return false;
        }
        return {
          snap,
          radio,
          career: t.career,
          storedLayout: window.localStorage.getItem("tarmac.layout"),
          storedWeather: window.localStorage.getItem("tarmac.weather"),
          storedTyre: window.localStorage.getItem("tarmac.tyre"),
        };
      },
      null,
      { timeout: 30000, polling: 50 }
    )
    .then((handle) => handle.jsonValue());
  checkDeep(
    "charSeason2StartRadio",
    publicRadio([engineerEntry(4, "lights", { lap: 1, total: 3 })]),
    season2Start.radio
  );
  checkDeep(
    "charSeason2StartSnapshot",
    {
      running: true,
      mode: "career",
      layout: "monza",
      car: playerCar,
      weather: "clear",
      tyre: "soft",
      tyreWear: 0,
      raceFinished: false,
      retired: false,
      career: { season: 2, round: 0, points: 0, teamId: "aurora", seasonComplete: false },
    },
    season2Start.snap
  );
  checkDeep("charSeason2StartState", accepted, season2Start.career);
  check(
    "charSeason2StartStorage",
    season2Start.storedLayout === "monza" &&
      season2Start.storedWeather === "overcast" &&
      season2Start.storedTyre === "hard",
    JSON.stringify({
      layout: season2Start.storedLayout,
      weather: season2Start.storedWeather,
      tyre: season2Start.storedTyre,
    })
  );
  const season2Cond = await page.evaluate(readConditions);
  check(
    "charSeason2StartConditions",
    season2Cond.mode === "career" &&
      season2Cond.running === true &&
      season2Cond.layout === "monza" &&
      season2Cond.car === playerCar &&
      season2Cond.weather === "clear" &&
      season2Cond.tyre === "soft" &&
      season2Cond.tyreWear === 0 &&
      season2Cond.storedWeather === "overcast" &&
      season2Cond.storedTyre === "hard" &&
      season2Cond.enabledConditions === false &&
      season2Cond.disabledConditions === 9 &&
      matchesFactors(season2Cond, "clear", "soft", 0) &&
      matchesConditionUi(season2Cond, "clear", "soft", 0) &&
      matchesScene(season2Cond, "clear") &&
      matchesWeatherBody(season2Cond, "clear") &&
      matchesTyreBody(season2Cond, "soft", 0),
    `charSeason2StartConditions: ${JSON.stringify(season2Cond)}`
  );
  checkDeep(
    "charSeason2StartChrome",
    careerChromeExpected("AURORA · #99"),
    await page.evaluate(readChrome)
  );

  const season2Done = await page.evaluate(() => {
    const t = window.__tarmac;
    t.skipCountdown();
    const before = {
      snap: t.snapshot(),
      entries: t.rivalEntries,
      radio: t.radio,
    };
    t.finishCareer();
    return {
      before,
      radio: t.radio,
      snap: t.snapshot(),
      career: t.career,
      stored: window.localStorage.getItem("tarmac.career"),
    };
  });
  const season2StartRadio = [engineerEntry(4, "lights", { lap: 1, total: 3 })];
  checkDeep("charSeason2BeforeRadio", publicRadio(season2StartRadio), season2Done.before.radio);
  checkDeep(
    "charSeason2FinishRadio",
    publicRadio([
      ...season2StartRadio,
      engineerEntry(5, "finish", { position: 1, count: 5 }),
      rivalEntry(6, "lose", RIVAL_DRIVERS[0], { position: 2, count: 6 }),
    ]),
    season2Done.radio
  );
  checkDeep(
    "charSeason2Snapshot",
    {
      running: true,
      mode: "career",
      raceFinished: true,
      retired: false,
      raceClock: 0,
      career: { season: 2, round: 1, points: 25, teamId: "aurora", seasonComplete: false },
    },
    season2Done.snap
  );
  const season2Board = boardFrom(season2Done.before.entries, {
    elapsed: season2Done.before.snap.raceClock,
    retired: false,
    laps: 3,
    length: LAYOUTS.monza.length,
    player: playerIdentityFor("aurora"),
  });
  const c25 = recordRound(accepted, {
    position: season2Board.find((entry) => entry.player).position,
    retired: false,
    contacts: [],
    cleanPasses: [],
    bestLap: season2Done.before.snap.bestLap,
    time: season2Done.before.snap.raceClock,
    weatherId: "clear",
    tyreId: "soft",
  });
  checkDeep("charSeason2Round1State", c25, season2Done.career);
  checkDeep("charSeason2Round1Stored", c25, JSON.parse(season2Done.stored));
  const c25Rank = rankedStandings(c25, "ACE TURBO").find((entry) => entry.player).position;
  checkDeep(
    "charSeason2Round1Results",
    expectedResults({
      eyebrow: "ROUND 1 · ITALIAN GP",
      title: "P1",
      subtitle: "3 LAPS · AUTODROMO NAZIONALE MONZA · ITALIAN GP",
      stats: [
        ["YOUR TIME", fmtTime(season2Done.before.snap.raceClock)],
        [
          "BEST LAP",
          season2Done.before.snap.bestLap
            ? fmtTime(season2Done.before.snap.bestLap)
            : "--:--.---",
        ],
        ["POINTS", "+25 PTS"],
        ["SEASON", `${c25.points} PTS · P${c25Rank}`],
      ],
      board: season2Board,
      againLabel: "NEXT ROUND",
      garageLabel: "CAREER HUB",
    }),
    await page.evaluate(readResults)
  );

  // Season 2 hub: the Aurora objective, 25 points logged and the next round
  // (Monaco) highlighted; closing the modal returns to the hotlap garage.
  await page.click("#results-garage");
  await page.waitForFunction(
    (layout) => {
      const t = window.__tarmac;
      const snap = t.snapshot();
      return (
        snap.mode === "hotlap" &&
        !snap.running &&
        snap.layout === layout &&
        t.career?.season === 2 &&
        t.career?.round === 1 &&
        document.getElementById("career-modal").hidden === false
      );
    },
    startLayout,
    { timeout: 30000, polling: 50 }
  );
  await page.waitForTimeout(200);
  const season2Hub = await page.evaluate(() => {
    const t = window.__tarmac;
    const podium = document.getElementById("results-podium");
    return {
      snap: t.snapshot(),
      radio: t.radio,
      career: t.career,
      stored: {
        weather: window.localStorage.getItem("tarmac.weather"),
        tyre: window.localStorage.getItem("tarmac.tyre"),
        layout: window.localStorage.getItem("tarmac.layout"),
        career: window.localStorage.getItem("tarmac.career"),
      },
      podium: { hidden: podium.hidden, children: podium.children.length },
    };
  });
  checkDeep(
    "charCareerHubSeason2Snapshot",
    {
      mode: "hotlap",
      layout: startLayout,
      weather: "overcast",
      tyre: "hard",
      tyreWear: 0,
      running: false,
      raceFinished: false,
      retired: false,
      damage: 0,
      raceClock: 0,
      lap: 1,
      progress: 0,
      speed: 0,
      paused: false,
      countdown: 0,
      bestLap: startBest,
      car: playerCar,
      career: { season: 2, round: 1, points: 25, teamId: "aurora", seasonComplete: false },
    },
    season2Hub.snap
  );
  checkDeep("charCareerHubSeason2State", c25, season2Hub.career);
  checkDeep("charCareerHubSeason2Stored", c25, JSON.parse(season2Hub.stored.career));
  checkDeep("charCareerHubSeason2Radio", [], season2Hub.radio);
  check(
    "charCareerHubSeason2Garage",
    season2Hub.stored.weather === "overcast" &&
      season2Hub.stored.tyre === "hard" &&
      season2Hub.stored.layout === startLayout &&
      season2Hub.podium.hidden === true &&
      season2Hub.podium.children === 0,
    JSON.stringify({ stored: season2Hub.stored, podium: season2Hub.podium })
  );
  checkDeep(
    "charCareerHubSeason2Chrome",
    { ...hotlapChromeExpected(), modalHidden: false },
    await page.evaluate(readChrome)
  );
  const hubSeason2Ui = await page.evaluate(readCareerHub);
  checkDeep("charCareerHubSeason2", expectedHub(c25), hubSeason2Ui);
  check(
    "charCareerHubSeason2Objective",
    hubSeason2Ui.objective.head === "AURORA · TIER 1" &&
      hubSeason2Ui.objective.label === "Score 165 points" &&
      hubSeason2Ui.objective.status === "25 / 165 PTS" &&
      hubSeason2Ui.objective.met === false &&
      hubSeason2Ui.objective.width === "15%" &&
      hubSeason2Ui.objective.note === TEAMS.aurora.blurb &&
      hubSeason2Ui.profile.span === "SEASON 2 · AURORA · #99" &&
      hubSeason2Ui.startLabel === "START ROUND 2 · MONACO GP" &&
      hubSeason2Ui.calendar[0]?.cls === "career-round done" &&
      hubSeason2Ui.calendar[0]?.state === "P1 · 25" &&
      hubSeason2Ui.calendar[1]?.cls === "career-round next" &&
      hubSeason2Ui.calendar[1]?.state === "NEXT" &&
      hubSeason2Ui.offers.buttons.length === 0 &&
      hubSeason2Ui.offers.note ===
        `Complete all 24 rounds to open contract talks. ${TEAMS.aurora.blurb}` &&
      hubSeason2Ui.chipMeta === "TARMAC · #99",
    JSON.stringify({
      objective: hubSeason2Ui.objective,
      profile: hubSeason2Ui.profile.span,
      startLabel: hubSeason2Ui.startLabel,
      calendar0: hubSeason2Ui.calendar[0],
      calendar1: hubSeason2Ui.calendar[1],
      offers: hubSeason2Ui.offers,
      chipMeta: hubSeason2Ui.chipMeta,
    })
  );
  await page.click("#career-close");
  await page.waitForFunction(
    () => document.getElementById("career-modal").hidden === true,
    null,
    { timeout: 5000 }
  );
  checkDeep(
    "charCareerModalClosed",
    { ...hotlapChromeExpected(), modalHidden: true },
    await page.evaluate(readChrome)
  );
} catch (error) {
  failures.push(`script: ${error.stack ?? error.message}`);
} finally {
  errors = collector ? collector.unexpected().map((entry) => `${entry.kind}: ${entry.text}`) : [];
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await relayServer?.close().catch(() => {});
  await viteServer?.close().catch(() => {});
}

const ok = failures.length === 0 && errors.length === 0;
console.log(
  JSON.stringify(
    {
      ok,
      results,
      failures,
      errors,
    },
    null,
    2
  )
);
process.exit(ok ? 0 : 1);
