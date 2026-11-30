/**
 * Game state model + pure actions (no React Native imports → unit-testable with node:test).
 */
import { UI_STYLES, UiStyle } from "./uiStyle";
import { DEV_DATES, DevDate } from "./devClock";
import { Entry, isLang, Lang, LANGS } from "../i18n/core";
import { STRINGS } from "../i18n";
import { APP_VERSION } from "../version";
import { boostsFor, BEE_BY_ID, levelCost, MAX_BEE_LEVEL } from "./bees";
import { isAnalyticsId, newAnalyticsId } from "./analytics";
import { dayKey, dayNumber, isWeekend, starsFor, weekOf, WEEKEND_STARS } from "./day";
import {
  buildCost, builtCount, capHours, capacity, Hive, hiveLevel, MAX_COMB_LEVEL, newHive, productionPerHour, settle, UpgradeId,
  UPGRADE_BY_ID, upgradeCost,
} from "./economy";
import { HIVE_SLOTS } from "./hex";
import {
  bedCost, dayColor, FLOWER_BY_ID, Garden, gardenHiveBonus, harvest as harvestBed, hasColor, migrateGarden, newGarden,
  plant as plantBed, seedCost, settleGarden, water as waterBed, waterAll as waterAllBeds, emptyBed,
} from "./garden";
import { bonusReward, loginReward, Reward, TaskDef, TaskEvent, taskById, tasksForDay, taskReward, WEEKLY_TASKS } from "./tasks";
import {
  albumBonus, BoosterId, BoxKind, buyBooster, buyFragment, buyItem, Drop, DUP_POLLEN, FRAGMENTS_FOR_BEE, ITEM_BY_ID, Loot, migrateLoot,
  newLoot, NIGHT_BEE, openComb, SKIN_BY_ID, ALL_DECOS, EVENT_DECOS, RETIRED,
} from "./loot";
import { hashString } from "./rng";
import { FLIGHT_PAID_RUNS, flightNectar, flightPoints } from "./nightFlight";
import {
  ADVENT, ADVENT_DAYS, ADVENT_POLLEN, addFlakes, adventWindow, decemberDate, FLAKES, newWinter, WINTER_BEE, WINTER_FRAGMENTS, WinterState,
  winterId, winterProgress, WINTER_FLOWERS, WSHOP, NY_TRACK, nyActive, nyClaimable, nyPoints, nyTrackOpen,
} from "./winter";
import { activeEvent, DEV_EVENT_MODES, DevEventMode, EventState, eventProgress, newEventState, POINTS, TRACK, TrackReward, trackEvent } from "./event";

/** v2 (Buzzle 1.2): nectar, bee levels, garden. The storage key stays the same; v1 saves are migrated on load
 * (and backed up under bzz:backup:v1 by ui/store). */
export const STATE_VERSION = 5 as const;
export const STORAGE_KEY = "bzz:state:v1";

/** marks: 1.7 winter, the most snowflake marks cleared in one round that day (only a better round pays more) */
export interface DailyResult { stars: number; score: number; marks?: number }
/** v1.3 weekly layer (calendar week Mon–Sun, from the never-decreasing game day) */
export interface Week {
  id: number;
  /** tasks claimed this week → weekly chest at WEEKLY_TASKS */
  tasks: number;
  chest: boolean;
  weekendBest: number;
  /** 1.7 winter: the most snowflake marks cleared in one weekend round this week */
  weekendMarks?: number;
  weekendStars: number;
  freezeBought: boolean;
}
export const newWeek = (id: number): Week => ({ id, tasks: 0, chest: false, weekendBest: 0, weekendStars: 0, freezeBought: false, weekendMarks: 0 });
/** streak freeze price (royal jelly); one per week, at most one in stock (two with the snow bee, see maxFreeze) */
export const FREEZE_COST = 4;
export interface GameState {
  version: 5;
  honey: number;
  jelly: number;
  nectar: number;
  hive: Hive;
  upgrades: Record<UpgradeId, number>;
  bees: string[];
  /** level per owned bee (1..10); missing = 1 */
  beeLevels: Record<string, number>;
  /** v3 (1.2.1): player-given bee names; missing = species name */
  beeNames: Record<string, string>;
  /** v4 (1.3): skin worn by a bee (any owned skin, on any bee) */
  beeSkins: Record<string, string>;
  garden: Garden;
  /** freeze: streak freezes in stock (0..maxFreeze), one used up automatically per missed day */
  daily: { lastDay: number | null; streak: number; best: number; results: Record<string, DailyResult>; freeze: number };
  /** index: the last claimed calendar day (0..6, -1 = none yet); cycle: full weeks claimed (1.7: a missed day pauses, never resets) */
  login: { lastDay: number | null; index: number; streak: number; cycle: number };
  /** ids: today's three tasks (picked at the day change); missing in a migrated save = the v1.2 pick */
  tasks: { day: number; progress: Record<string, number>; claimed: string[]; bonus: boolean; ids?: string[] };
  loot: Loot;
  week: Week;
  stats: { rounds: number; bestScore: number; longestChain: number; totalHoney: number; bombs: number; collects: number; harvests: number; totalNectar: number; levelUps: number };
  settings: Settings;
  /** v5 (1.4): silent "early player" mark for future beta perks (first seen date + version); synced with the save */
  early: EarlyPlayer;
  /** v1.6 seasonal event progress (points + claimed track steps); reset when a new event starts */
  event: EventState;
  /** v1.6 Meadow mini-game «Ночной полёт»: runs today (the first few pay nectar) and the record */
  flight: { day: number; runs: number; best: number };
  /** anti clock-rollback bookkeeping */
  clock: { maxSeen: number; maxDay: number };
  /** 1.6.2: random anonymous install id for analytics (no personal data) */
  aid: string;
  /** 1.7 winter season: snowflakes, winter-bee fragments, advent, winter shop limits */
  winter: WinterState;
  /** 1.7 «Какао-сорт»: the current level (0-based) */
  cocoa: { level: number };
}

export interface Settings {
  notifications: boolean; haptics: boolean; tutorialDone: boolean; notifPromptDismissed: boolean; gardenReminders: boolean; gardenIntroDone: boolean;
  /** v1.4 */
  lang: Lang;
  /** the player confirmed a language on the picker (new players and, once, everyone updating from ≤1.3) */
  langPicked: boolean;
  /** placeholder until the game has sounds */
  sound: boolean;
  notifHive: boolean; notifDaily: boolean; notifChests: boolean;
  /** quiet hours: reminders that would ring between from:00 and to:00 move to to:00 */
  quietOn: boolean; quietFrom: number; quietTo: number;
  /** Android: quiet daily update check */
  autoUpdate: boolean;
  /** last app/web version this save has run on ("What's new" once after a change) */
  lastVersion: string;
  /** Owner-selected puzzle tile look; calmer bright glyphs are the default. */
  tiles: TileStyle;
  /** dev build only: Halloween always on, off, or by the calendar */
  devEvent: DevEventMode;
  /** 1.7 dev builds: the Halloween switch was reset to "by the calendar" once (it defaulted to always on and hid the winter) */
  devEvent17?: boolean;
  /** 1.7 dev build only: test date (DEV_DATES, src/logic/devClock.ts) */
  devDate: DevDate;
  /** v1.6 interface style: auto = violet "midnight" during the Halloween event, classic otherwise */
  ui: UiStyle;
  /** 1.6.2: anonymous retention analytics (opt-out) */
  analytics: boolean;
}
export { UI_STYLES };
export type { UiStyle };
export const TILE_STYLES = ["classic", "pastel", "wax", "balanced", "mellow"] as const;
export type TileStyle = (typeof TILE_STYLES)[number];
export interface EarlyPlayer { firstSeen: string; version: string; early: boolean }
/** everyone who starts before 2.0 is an early player */
export const isEarlyVersion = (v: string) => /^(0|1)\./.test(v) || v.startsWith("≤");
const isoDay = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function newState(now: number): GameState {
  const day = dayNumber(new Date(now));
  return {
    version: STATE_VERSION,
    honey: 50,
    jelly: 0,
    nectar: 0,
    hive: newHive(now),
    upgrades: { workers: 0, storage: 0, flowers: 0, queen: 0 },
    bees: ["zhuzha"],
    beeLevels: { zhuzha: 1 },
    beeNames: {},
    beeSkins: {},
    garden: newGarden(now),
    daily: { lastDay: null, streak: 0, best: 0, results: {}, freeze: 0 },
    login: { lastDay: null, index: -1, streak: 0, cycle: 0 },
    tasks: { day, progress: {}, claimed: [], bonus: false, ids: tasksForDay(day).map((t) => t.id) },
    loot: newLoot(hashString(`bzz-loot-${now}`)),
    week: newWeek(weekOf(day)),
    stats: { rounds: 0, bestScore: 0, longestChain: 0, totalHoney: 0, bombs: 0, collects: 0, harvests: 0, totalNectar: 0, levelUps: 0 },
    settings: {
      notifications: false, haptics: true, tutorialDone: false, notifPromptDismissed: false, gardenReminders: true, gardenIntroDone: false,
      lang: "en", langPicked: false, sound: true, notifHive: true, notifDaily: true, notifChests: true,
      quietOn: true, quietFrom: 22, quietTo: 9, autoUpdate: true, lastVersion: APP_VERSION, tiles: "mellow", devEvent: "calendar", devEvent17: true, devDate: "now", ui: "auto", analytics: true,
    },
    early: { firstSeen: isoDay(now), version: APP_VERSION, early: isEarlyVersion(APP_VERSION) },
    event: newEventState(),
    flight: { day, runs: 0, best: 0 },
    clock: { maxSeen: now, maxDay: day },
    aid: newAnalyticsId(),
    winter: newWinter(),
    cocoa: { level: 0 },
  };
}

const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});

/** Tolerant loader: fills missing fields with defaults, never throws. */
export function migrate(raw: unknown, now: number): GameState {
  const d = newState(now);
  const s = obj(raw);
  if (!Object.keys(s).length) return d;
  const hive = obj(s.hive);
  const combs = Array.isArray(hive.combs) ? HIVE_SLOTS.map((_, i) => Math.max(0, Math.min(MAX_COMB_LEVEL, num(hive.combs[i], 0) | 0))) : d.hive.combs;
  const up = obj(s.upgrades);
  const bees: string[] = Array.isArray(s.bees) ? Array.from(new Set(["zhuzha", ...s.bees.filter((b: unknown) => typeof b === "string" && BEE_BY_ID[b as string])])) : d.bees;
  const rawLv = obj(s.beeLevels);
  const beeLevels: Record<string, number> = {};
  for (const id of bees) beeLevels[id] = Math.max(1, Math.min(MAX_BEE_LEVEL, num(rawLv[id], 1) | 0));
  const rawNames = obj(s.beeNames);
  const beeNames: Record<string, string> = {};
  for (const id of Object.keys(rawNames)) {
    if (!BEE_BY_ID[id] || typeof rawNames[id] !== "string") continue;
    const n = cleanBeeName(rawNames[id]);
    if (n && !isSpeciesName(id, n)) beeNames[id] = n;
  }
  const clockMax = Math.max(num(obj(s.clock).maxSeen, 0), 0) || now;
  const maxDay = num(obj(s.clock).maxDay, d.clock.maxDay);
  const loot = migrateLoot(s.loot, hashString(`bzz-loot-${clockMax}-${bees.join(",")}`));
  const rawSkins = obj(s.beeSkins);
  const beeSkins: Record<string, string> = {};
  for (const id of bees) if (typeof rawSkins[id] === "string" && SKIN_BY_ID[rawSkins[id]] && loot.owned.includes(rawSkins[id]) && !RETIRED.includes(rawSkins[id])) beeSkins[id] = rawSkins[id];
  const w = obj(s.week);
  const week: Week = typeof w.id === "number"
    ? { id: w.id, tasks: Math.max(0, num(w.tasks, 0) | 0), chest: !!w.chest, weekendBest: Math.max(0, num(w.weekendBest, 0)), weekendStars: Math.max(0, Math.min(3, num(w.weekendStars, 0) | 0)), freezeBought: !!w.freezeBought, weekendMarks: Math.max(0, num(w.weekendMarks, 0) | 0) }
    : newWeek(weekOf(Math.max(maxDay, dayNumber(new Date(now)))));
  const rawTasks = obj(s.tasks);
  const ids = Array.isArray(rawTasks.ids) && rawTasks.ids.length === 3 && rawTasks.ids.every((x: unknown) => typeof x === "string" && taskById(x)) ? (rawTasks.ids as string[]) : undefined;
  return {
    version: STATE_VERSION,
    honey: Math.max(0, num(s.honey, d.honey)),
    jelly: Math.max(0, num(s.jelly, d.jelly)),
    nectar: Math.max(0, num(s.nectar, 0)),
    hive: { combs, stored: Math.max(0, num(hive.stored, 0)), lastTick: num(hive.lastTick, now) },
    upgrades: {
      workers: num(up.workers, 0), storage: num(up.storage, 0), flowers: num(up.flowers, 0), queen: num(up.queen, 0),
    },
    bees,
    beeLevels,
    beeNames,
    beeSkins,
    loot,
    week,
    // a v1 save has no garden: start it at the newest time the game has seen, so a rolled-back clock can't pre-grow it
    garden: s.garden ? migrateGarden(s.garden, now) : newGarden(Math.max(now, clockMax)),
    daily: { ...d.daily, ...obj(s.daily), results: { ...obj(obj(s.daily).results) }, freeze: Math.max(0, Math.min(2, num(obj(s.daily).freeze, 0) | 0)) },
    login: {
      lastDay: typeof obj(s.login).lastDay === "number" ? obj(s.login).lastDay : null,
      index: Math.max(-1, Math.min(6, num(obj(s.login).index, -1) | 0)), streak: Math.max(0, num(obj(s.login).streak, 0) | 0),
      cycle: Math.max(0, num(obj(s.login).cycle, 0) | 0),
    },
    tasks: { day: num(rawTasks.day, d.tasks.day), progress: { ...obj(rawTasks.progress) }, claimed: Array.isArray(rawTasks.claimed) ? rawTasks.claimed : [], bonus: !!rawTasks.bonus, ids },
    stats: { ...d.stats, ...obj(s.stats) },
    settings: migrateSettings(d.settings, obj(s.settings), s.version),
    early: migrateEarly(s, now),
    event: typeof obj(s.event).id === "string"
      ? { id: obj(s.event).id, points: Math.max(0, num(obj(s.event).points, 0) | 0), claimed: Math.max(0, Math.min(TRACK.length, num(obj(s.event).claimed, 0) | 0)), ...(typeof obj(s.event).trickDay === "number" ? { trickDay: obj(s.event).trickDay } : {}), ...(obj(s.event).intro === true ? { intro: true } : {}), ...(obj(s.event).cine === true ? { cine: true } : {}), ...(obj(s.event).cineOut === true ? { cineOut: true } : {}) }
      : newEventState(),
    flight: { day: num(obj(s.flight).day, d.flight.day), runs: Math.max(0, num(obj(s.flight).runs, 0) | 0), best: Math.max(0, num(obj(s.flight).best, 0) | 0) },
    clock: { maxSeen: clockMax, maxDay },
    aid: isAnalyticsId(s.aid) ? s.aid : d.aid,
    winter: migrateWinter(obj(s.winter)),
    cocoa: { level: Math.max(0, num(obj(s.cocoa).level, 0) | 0) },
  };
}
function migrateWinter(w: Record<string, any>): WinterState {
  const n = (v: unknown, def = 0) => Math.max(def, num(v, def) | 0);
  return {
    id: typeof w.id === "string" ? w.id : "",
    flakes: n(w.flakes), frags: Math.min(WINTER_FRAGMENTS, n(w.frags)), credits: n(w.credits),
    advent: Array.isArray(w.advent) ? Array.from(new Set(w.advent.filter((x: unknown) => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= ADVENT_DAYS))) as number[] : [],
    waxDay: n(w.waxDay, -1), goldWeek: n(w.goldWeek, -1),
    ny: n(w.ny), nyClaimed: Math.min(NY_TRACK.length, n(w.nyClaimed)),
  };
}

function migrateSettings(d: Settings, raw: Record<string, any>, version: unknown): Settings {
  const old = typeof version !== "number" || version < 5;
  const tiles = raw.tiles === "soft" ? "mellow" : raw.tiles === "faceted" ? "balanced" : raw.tiles;
  const b = (k: keyof Settings) => (typeof raw[k] === "boolean" ? raw[k] : d[k]) as boolean;
  const hour = (v: unknown, def: number) => (typeof v === "number" && v >= 0 && v < 24 ? Math.floor(v) : def);
  return {
    notifications: b("notifications"), haptics: b("haptics"), tutorialDone: b("tutorialDone"), notifPromptDismissed: b("notifPromptDismissed"),
    gardenReminders: b("gardenReminders"), gardenIntroDone: version === 1 || version === undefined ? false : b("gardenIntroDone"),
    // saves from ≤1.3 were played in Russian: keep it, but show the picker once
    lang: isLang(raw.lang) ? raw.lang : old ? "ru" : d.lang,
    langPicked: old ? false : b("langPicked"),
    sound: b("sound"), notifHive: b("notifHive"), notifDaily: b("notifDaily"), notifChests: b("notifChests"),
    quietOn: b("quietOn"), quietFrom: hour(raw.quietFrom, d.quietFrom), quietTo: hour(raw.quietTo, d.quietTo),
    autoUpdate: b("autoUpdate"),
    // a pre-1.4 save has seen 1.3 at most: "What's new" shows for 1.4
    lastVersion: typeof raw.lastVersion === "string" ? raw.lastVersion : old ? "1.3.0" : d.lastVersion,
    tiles: TILE_STYLES.includes(tiles) ? tiles : d.tiles,
    // #76: Halloween forced on by the old default kept the winter hidden in dev builds; reset it once to the calendar
    devEvent: raw.devEvent17 !== true ? "calendar" : DEV_EVENT_MODES.includes(raw.devEvent) ? raw.devEvent : d.devEvent,
    devEvent17: true,
    devDate: DEV_DATES.includes(raw.devDate) ? raw.devDate : d.devDate,
    ui: UI_STYLES.includes(raw.ui) ? raw.ui : d.ui,
    analytics: b("analytics"),
  };
}
function migrateEarly(s: Record<string, any>, now: number): EarlyPlayer {
  const e = obj(s.early);
  if (typeof e.firstSeen === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.firstSeen) && typeof e.version === "string")
    return { firstSeen: e.firstSeen, version: e.version, early: isEarlyVersion(e.version) };
  if (typeof s.version === "number" && s.version >= 5) return { firstSeen: isoDay(now), version: APP_VERSION, early: true };
  // a save from before 1.4: the oldest day we know about (daily results, login, tasks), version "≤1.3"
  const known = [
    ...Object.keys(obj(obj(s.daily).results)).map(Number),
    num(obj(s.login).lastDay, NaN), num(obj(s.tasks).day, NaN), num(obj(s.clock).maxDay, NaN),
  ].filter((x) => Number.isFinite(x) && x > 0);
  const first = known.length ? Math.min(...known) : dayNumber(new Date(now));
  return { firstSeen: dayKey(first), version: "≤1.3", early: true };
}

/** a "custom" name equal to the species name in any language is no custom name */
export function isSpeciesName(id: string, n: string): boolean {
  const e = STRINGS[`bee.${id}.name` as keyof typeof STRINGS] as Entry | undefined;
  return !!e && LANGS.some((l) => e[l] === n);
}

/** language-aware: pick the save's language and remember the confirmation */
export function chooseLanguage(s: GameState, lang: Lang): GameState {
  return { ...s, settings: { ...s.settings, lang, langPicked: true } };
}
export function setSetting<K extends keyof Settings>(s: GameState, k: K, v: Settings[K]): GameState {
  return { ...s, settings: { ...s.settings, [k]: v } };
}

// ---------- derived ----------
export const boosts = (s: GameState) => boostsFor(s.bees, s.beeLevels);
/** v1.3 permanent bonuses of completed album pages */
export const album = (s: GameState) => albumBonus(s.loot.owned, s.bees.includes(NIGHT_BEE));
/** hive production: combs × (workers + bee bonuses + bee levels + occupied garden beds + album) */
export const rate = (s: GameState) => productionPerHour(s.hive, s.upgrades.workers, boosts(s).prodMult + gardenHiveBonus(s.garden) + album(s).hiveProd);
const storeHours = (s: GameState) => capHours(s.upgrades.storage, boosts(s).capHours + album(s).capHours);
export const cap = (s: GameState) => capacity(rate(s), storeHours(s));
export const level = (s: GameState) => hiveLevel(s.hive);
/** Day used for daily keys: never goes back even if the device clock does. */
export const today = (s: GameState, now: number) => Math.max(dayNumber(new Date(now)), s.clock.maxDay);
export const clockRolledBack = (s: GameState, now: number) => now < s.clock.maxSeen - 10 * 60_000;
export const freeMoves = (s: GameState, base = 20) => base + s.upgrades.queen + boosts(s).extraMoves;
export const puzzleHoneyMult = (s: GameState) => 1 + 0.1 * s.upgrades.flowers + boosts(s).puzzleHoneyMult + album(s).puzzleHoney;
export const beeLevel = (s: GameState, id: string) => (s.bees.includes(id) ? Math.max(1, s.beeLevels[id] ?? 1) : 0);
/** colour of the day and whether the garden switches it on (a flower of that colour is planted) */
export function dayColorInfo(s: GameState, now: number): { color: number; active: boolean } {
  const color = dayColor(today(s, now));
  return { color, active: hasColor(s.garden, color) };
}

function add(s: GameState, r: { honey?: number; jelly?: number }): GameState {
  return { ...s, honey: s.honey + (r.honey ?? 0), jelly: s.jelly + (r.jelly ?? 0) };
}
/** 1.7: credit any reward. An owned skin / decoration becomes its duplicate pollen; an item or a flower that is not in the game yet
 * returns null so the caller keeps the reward waiting instead of burning it. */
export const rewardReady = (r: Reward) => !r.items?.some((id) => !ITEM_BY_ID[id]) && !Object.keys(r.seeds ?? {}).some((f) => !FLOWER_BY_ID[f]);
export function grant(s0: GameState, r: Reward): GameState | null {
  if (!rewardReady(r)) return null;
  let s = add(s0, r);
  const loot: Loot = { ...s.loot, owned: [...s.loot.owned], boosters: { ...s.loot.boosters }, seeds: { ...s.loot.seeds }, pollen: s.loot.pollen + (r.pollen ?? 0) };
  for (const id of r.items ?? []) {
    if (loot.owned.includes(id)) loot.pollen += DUP_POLLEN[ITEM_BY_ID[id].rarity];
    else loot.owned.push(id);
  }
  for (const [b, n] of Object.entries(r.boosters ?? {}) as [BoosterId, number][]) loot.boosters[b] += n;
  for (const [f, n] of Object.entries(r.seeds ?? {})) {
    loot.seeds[f] = (loot.seeds[f] ?? 0) + n;
    if (ITEM_BY_ID[f] && !loot.owned.includes(f)) loot.owned.push(f); // rare flower → album, like openComb
  }
  if (r.bee && BEE_BY_ID[r.bee]) {
    if (s.bees.includes(r.bee)) loot.pollen += 80;
    else s = { ...s, bees: [...s.bees, r.bee], beeLevels: { ...s.beeLevels, [r.bee]: 1 } };
  }
  if (r.frags) {
    const keep = Math.max(0, Math.min(r.frags, WINTER_FRAGMENTS - s.winter.frags));
    loot.pollen += (r.frags - keep) * 4;
    s = { ...s, winter: { ...s.winter, frags: s.winter.frags + keep } };
  }
  s = { ...s, loot };
  return r.boxes?.length ? addBoxes(s, r.boxes) : s;
}

// ---------- actions ----------
/** Advance time: clock bookkeeping, hive production, daily task reset. */
export function tick(s: GameState, now: number): GameState {
  const day = today(s, now);
  const hours = storeHours(s);
  let n: GameState = {
    ...s, hive: settle(s.hive, now, rate(s), hours), garden: settleGarden(s.garden, now),
    clock: { maxSeen: Math.max(s.clock.maxSeen, now), maxDay: day },
  };
  if (n.tasks.day !== day) n = { ...n, tasks: { day, progress: {}, claimed: [], bonus: false, ids: tasksForDay(day, taskPool(n)).map((t) => t.id) } };
  const wk = weekOf(day);
  if (n.week.id < wk) {
    n = { ...n, week: newWeek(wk) };
    // 1.7: the snow bee brings one free streak freeze every week
    if (n.bees.includes(WINTER_BEE) && n.daily.freeze < maxFreeze(n)) n = { ...n, daily: { ...n.daily, freeze: n.daily.freeze + 1 } };
  }
  // 1.7: a new winter starts its own snowflakes / advent here, so nothing written to the slice later lands on last winter's id
  const wid = winterId(day);
  if (wid && n.winter.id !== wid) n = { ...n, winter: winterProgress(n.winter, wid) };
  return n;
}

/** the daily task pool grows with the player (v1.3) */
export const taskPool = (s: GameState) => ({ garden: s.stats.harvests >= 2, levels: s.stats.levelUps >= 1 });
/** today's three tasks */
export function currentTasks(s: GameState): TaskDef[] {
  const ts = s.tasks.ids?.map(taskById).filter((t): t is TaskDef => !!t);
  return ts && ts.length === 3 ? ts : tasksForDay(s.tasks.day);
}

export function taskEvent(s: GameState, e: TaskEvent): GameState {
  const progress = { ...s.tasks.progress };
  for (const t of currentTasks(s)) {
    const inc = t.progress(e);
    if (inc > 0) progress[t.id] = Math.min(t.target, (progress[t.id] ?? 0) + inc);
  }
  return { ...s, tasks: { ...s.tasks, progress } };
}

export function collectHive(s0: GameState, now: number): { state: GameState; amount: number } {
  const s = tick(s0, now);
  const amount = Math.floor(s.hive.stored);
  if (amount <= 0) return { state: s, amount: 0 };
  let n: GameState = { ...s, honey: s.honey + amount, hive: { ...s.hive, stored: s.hive.stored - amount }, stats: { ...s.stats, collects: s.stats.collects + 1 } };
  n = taskEvent(n, { type: "collect" });
  return { state: n, amount };
}

export function combActionCost(s: GameState, slot: number): number | null {
  const l = s.hive.combs[slot];
  if (l >= MAX_COMB_LEVEL) return null;
  return l === 0 ? buildCost(builtCount(s.hive)) : upgradeCost(l);
}
/** Slot can be built only next to an existing comb (the hive grows outward). */
export function canBuildAt(s: GameState, slot: number): boolean {
  if (s.hive.combs[slot] > 0) return false;
  const a = HIVE_SLOTS[slot];
  return HIVE_SLOTS.some((b, i) => s.hive.combs[i] > 0 && Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r)) === 1);
}

export function combAction(s0: GameState, slot: number, now: number): GameState | null {
  const s = tick(s0, now); // settle at the old rate first
  const cost = combActionCost(s, slot);
  if (cost === null || s.honey < cost) return null;
  if (s.hive.combs[slot] === 0 && !canBuildAt(s, slot)) return null;
  const combs = s.hive.combs.slice();
  combs[slot] += 1;
  return taskEvent({ ...s, honey: s.honey - cost, hive: { ...s.hive, combs } }, { type: "build" });
}

export function upgradeCostFor(s: GameState, id: UpgradeId): number | null {
  const d = UPGRADE_BY_ID[id];
  const l = s.upgrades[id];
  return l >= d.max ? null : d.cost(l);
}
export function buyUpgrade(s0: GameState, id: UpgradeId, now: number): GameState | null {
  const s = tick(s0, now);
  const cost = upgradeCostFor(s, id);
  if (cost === null || s.honey < cost) return null;
  return { ...s, honey: s.honey - cost, upgrades: { ...s.upgrades, [id]: s.upgrades[id] + 1 } };
}

export function unlockBee(s0: GameState, id: string, now: number): GameState | null {
  const bee = BEE_BY_ID[id];
  if (!bee || bee.fragments || bee.track || s0.bees.includes(id) || s0.jelly < bee.cost) return null;
  const s = tick(s0, now); // production at the old rate up to now
  return { ...s, jelly: s.jelly - bee.cost, bees: [...s.bees, id], beeLevels: { ...s.beeLevels, [id]: 1 } };
}

// ---------- bee levels ----------
export function beeLevelCost(s: GameState, id: string) {
  return s.bees.includes(id) ? levelCost(beeLevel(s, id)) : null;
}
export function levelUpBee(s0: GameState, id: string, now: number): GameState | null {
  const cost = beeLevelCost(s0, id);
  if (!cost || s0.nectar < cost.nectar || s0.jelly < cost.jelly) return null;
  const s = tick(s0, now); // settle at the old rate first
  return taskEvent({
    ...s, nectar: s.nectar - cost.nectar, jelly: s.jelly - cost.jelly,
    beeLevels: { ...s.beeLevels, [id]: beeLevel(s, id) + 1 },
    stats: { ...s.stats, levelUps: s.stats.levelUps + 1 },
  }, { type: "levelup" });
}

// ---------- garden ----------
export const nextBedCost = (s: GameState) => bedCost(s.garden.beds.length);
export function unlockBed(s0: GameState, now: number): GameState | null {
  const cost = nextBedCost(s0);
  if (cost === null || s0.honey < cost) return null;
  const s = tick(s0, now);
  return { ...s, honey: s.honey - cost, garden: { ...s.garden, beds: [...s.garden.beds, emptyBed()] } };
}
export const seedPrice = (s: GameState, flower: string) => seedCost(FLOWER_BY_ID[flower], level(s));
/** seeds in the pocket (from the surprise combs) */
export const seedsOwned = (s: GameState, flower: string) => s.loot.seeds[flower] ?? 0;
export const flowerUnlocked = (s: GameState, flower: string) =>
  FLOWER_BY_ID[flower]?.rare ? seedsOwned(s, flower) > 0 : level(s) >= (FLOWER_BY_ID[flower]?.minLevel ?? Infinity) || seedsOwned(s, flower) > 0;
/** plant: a pocket seed is used first (free), otherwise the seed is bought; rare flowers only from pocket seeds */
export function plantFlower(s0: GameState, bed: number, flower: string, now: number): GameState | null {
  const f = FLOWER_BY_ID[flower];
  if (!f || !flowerUnlocked(s0, flower)) return null;
  const pocket = seedsOwned(s0, flower) > 0;
  const cost = pocket ? 0 : seedPrice(s0, flower);
  if (f.rare && !pocket) return null;
  if (s0.honey < cost) return null;
  const s = tick(s0, now); // settles hive at the old rate (the new bed raises the bonus from now on)
  const g = plantBed(s.garden, bed, flower);
  if (!g) return null;
  const seeds = { ...s.loot.seeds };
  if (pocket) { seeds[flower] -= 1; if (seeds[flower] <= 0) delete seeds[flower]; }
  return taskEvent({ ...s, honey: s.honey - cost, garden: g, loot: { ...s.loot, seeds } }, { type: "plant" });
}
export function waterBedAction(s0: GameState, bed: number, now: number): GameState | null {
  const s = tick(s0, now);
  const g = waterBed(s.garden, bed);
  return g ? taskEvent({ ...s, garden: g }, { type: "water", n: 1 }) : null;
}
export function waterAllAction(s0: GameState, now: number): { state: GameState; n: number } | null {
  const s = tick(s0, now);
  const r = waterAllBeds(s.garden);
  return r ? { state: taskEvent({ ...s, garden: r.garden }, { type: "water", n: r.n }), n: r.n } : null;
}
export function harvestAction(s0: GameState, bed: number, now: number): { state: GameState; nectar: number; flower: string; jack?: string } | null {
  const s = tick(s0, now);
  const r = harvestBed(s.garden, bed);
  if (!r) return null;
  const nectar = r.nectar + album(s).harvestNectar;
  // v1.6: a harvested pumpkin is carved into the next jack-o'-lantern for the hive
  const jack = r.flower === "pumpkin" ? EVENT_DECOS.find((d) => !s.loot.owned.includes(d.id))?.id : undefined;
  const loot = jack ? { ...s.loot, owned: [...s.loot.owned, jack] } : s.loot;
  return {
    state: taskEvent({ ...s, loot, garden: r.garden, nectar: s.nectar + nectar, stats: { ...s.stats, harvests: s.stats.harvests + 1, totalNectar: s.stats.totalNectar + nectar } }, { type: "harvest", nectar }),
    nectar, flower: r.flower, jack,
  };
}

export type RoundMode = "daily" | "free" | "weekend";
export interface RoundSummary {
  mode: RoundMode;
  score: number;
  chains: number[];
  bombs: number;
  cellsByColor: number[];
  /** v1.6 event: pumpkin tiles cleared and ghosts caught (free play) */
  pumpkins?: number;
  ghosts?: number;
  /** 1.7 winter daily / weekend: snowflake marks cleared */
  marks?: number;
}
export interface RoundReward {
  honey: number; stars: number; newStars: number; jelly: number; record: boolean; streak: number;
  /** v1.3: surprise combs earned by this round (3 stars, streak of 7, weekend stars) */
  boxes: BoxKind[];
  /** a streak freeze saved the daily streak */
  froze?: boolean;
  /** v1.6: event points earned by this round */
  points?: number;
  /** 1.7: snowflakes earned by this round (winter) */
  flakes?: number;
}

export function finishRound(s0: GameState, r: RoundSummary, now: number): { state: GameState; reward: RoundReward } {
  let s = tick(s0, now);
  // colour of the day: free play only (rulesFor scores that colour ×1.5); 1.7 (#18): the daily puzzle no longer shows it or pays for it
  const honey = Math.round((r.score / 10) * puzzleHoneyMult(s));
  const record = r.score > s.stats.bestScore;
  s = {
    ...s,
    honey: s.honey + honey,
    stats: {
      ...s.stats,
      rounds: s.stats.rounds + 1,
      bestScore: Math.max(s.stats.bestScore, r.score),
      longestChain: Math.max(s.stats.longestChain, ...r.chains, 0),
      totalHoney: s.stats.totalHoney + honey,
      bombs: s.stats.bombs + r.bombs,
    },
  };
  let stars = 0, newStars = 0, froze = false, newMarks = 0;
  const boxes: BoxKind[] = [];
  let extraJelly = 0;
  if (r.mode === "weekend" && isWeekend(today(s, now))) {
    stars = starsFor(r.score, WEEKEND_STARS);
    const prev = s.week.weekendStars;
    newStars = Math.max(0, stars - prev);
    if (prev < 1 && stars >= 1) boxes.push("wax");
    if (prev < 2 && stars >= 2) extraJelly += 2;
    if (prev < 3 && stars >= 3) boxes.push("gold");
    const prevMarks = s.week.weekendMarks ?? 0;
    newMarks = Math.max(0, (r.marks ?? 0) - prevMarks);
    s = { ...s, jelly: s.jelly + extraJelly, week: { ...s.week, weekendStars: Math.max(prev, stars), weekendBest: Math.max(s.week.weekendBest, r.score), weekendMarks: Math.max(prevMarks, r.marks ?? 0) } };
  } else if (r.mode === "daily") {
    const day = today(s, now);
    stars = starsFor(r.score);
    const prev = s.daily.results[day] ?? { stars: 0, score: 0 };
    newStars = Math.max(0, stars - prev.stars);
    newMarks = Math.max(0, (r.marks ?? 0) - (prev.marks ?? 0));
    const marks = Math.max(prev.marks ?? 0, r.marks ?? 0);
    const results: Record<string, DailyResult> = { ...s.daily.results, [day]: { stars: Math.max(prev.stars, stars), score: Math.max(prev.score, r.score), ...(marks ? { marks } : {}) } };
    // keep the last 60 days only
    for (const k of Object.keys(results)) if (Number(k) < day - 60) delete results[k];
    let { streak, lastDay, best, freeze } = s.daily;
    if (stars > 0 && lastDay !== day) {
      if (lastDay === day - 1) streak += 1;
      // missed days are covered one freeze each (two in stock with the snow bee)
      else if (lastDay !== null && streak > 0 && freeze >= day - lastDay - 1) { freeze -= day - lastDay - 1; streak += 1; froze = true; }
      else streak = 1;
      lastDay = day;
      best = Math.max(best, streak);
      if (streak % 7 === 0) boxes.push("gold");
    }
    if (prev.stars < 3 && stars === 3) boxes.push("wax");
    s = { ...s, jelly: s.jelly + newStars, daily: { lastDay, streak, best, results, freeze } };
    if (stars > 0) s = taskEvent(s, { type: "daily" });
  }
  for (const len of r.chains) s = taskEvent(s, { type: "chain", len });
  if (r.bombs) s = taskEvent(s, { type: "bomb", n: r.bombs });
  r.cellsByColor.forEach((n, color) => { if (n) s = taskEvent(s, { type: "cells", color, n }); });
  s = taskEvent(s, { type: "round", score: r.score, mode: r.mode === "daily" ? "daily" : "free", honey });
  if (boxes.length) s = addBoxes(s, boxes);
  let points = 0;
  const ev = activeEvent(today(s, now));
  if (ev) {
    points = r.mode === "free" ? (r.pumpkins ?? 0) * POINTS.pumpkin + (r.ghosts ?? 0) * POINTS.ghost : newStars * POINTS.star;
    const e = eventProgress(s.event, ev);
    s = { ...s, event: { ...e, points: e.points + points } };
  }
  // 1.7 winter: snowflakes for new stars and (free play) snowflake tiles — the event tile kind, drawn as a snowflake in winter;
  // every round played in December is a credit for catching up an advent window
  let flakes = 0;
  const day = today(s, now);
  if (winterId(day) && !ev) {
    // daily / weekend: the snowflake marks pay only what beats the best round of that day / week (replays don't farm them)
    flakes = r.mode === "free" ? (r.pumpkins ?? 0) * FLAKES.tile : newStars * FLAKES.star + newMarks * FLAKES.mark;
    s = giveFlakes(s, day, flakes);
    if (decemberDate(day)) s = { ...s, winter: { ...s.winter, credits: s.winter.credits + 1 } };
  }
  return { state: s, reward: { honey, stars, newStars, jelly: r.mode === "daily" ? newStars : extraJelly, record, streak: s.daily.streak, boxes, froze, points, flakes } };
}

export function claimTask(s: GameState, id: string): { state: GameState; reward: Reward } | null {
  const t = currentTasks(s).find((x) => x.id === id);
  if (!t || s.tasks.claimed.includes(id) || (s.tasks.progress[id] ?? 0) < t.target) return null;
  const reward = taskReward(level(s));
  return { state: add({ ...s, tasks: { ...s.tasks, claimed: [...s.tasks.claimed, id] }, week: { ...s.week, tasks: s.week.tasks + 1 } }, reward), reward };
}
/** all three tasks: the daily chest — honey, jelly and the free wooden comb of the day */
export function claimBonus(s: GameState): { state: GameState; reward: Reward; box: BoxKind } | null {
  if (s.tasks.bonus || s.tasks.claimed.length < 3) return null;
  const reward = bonusReward(level(s));
  return { state: addBoxes(add({ ...s, tasks: { ...s.tasks, bonus: true } }, reward), ["wood"]), reward, box: "wood" };
}

export const canClaimLogin = (s: GameState, now: number) => s.login.lastDay === null || today(s, now) > s.login.lastDay;
/** Index (0..6) of the reward that would be claimed next: a missed day pauses the calendar (1.7), it never resets */
export function nextLoginIndex(s: GameState, _now?: number): number {
  return (s.login.index + 1) % 7;
}
/** the cycle the next claim belongs to */
export const nextLoginCycle = (s: GameState) => s.login.cycle + (s.login.index === 6 ? 1 : 0);
export function claimLogin(s0: GameState, now: number): { state: GameState; reward: Reward; index: number } | null {
  const s = tick(s0, now);
  if (!canClaimLogin(s, now)) return null;
  const day = today(s, now);
  const index = nextLoginIndex(s, now);
  const streak = s.login.lastDay === day - 1 ? s.login.streak + 1 : 1;
  const cycle = nextLoginCycle(s);
  const reward = loginReward(index, cycle);
  return { state: grant({ ...s, login: { lastDay: day, index, streak, cycle } }, reward)!, reward, index };
}

/** Daily puzzle streak as shown today (0 if yesterday was missed). */
export function dailyStreak(s: GameState, now: number): number {
  const d = today(s, now);
  if (s.daily.lastDay === null) return 0;
  if (s.daily.lastDay >= d - 1) return s.daily.streak;
  // missed days are covered by streak freezes, one each (used when the next daily puzzle is solved)
  return s.daily.freeze >= d - s.daily.lastDay - 1 ? s.daily.streak : 0;
}

// ---------------------------------------------------------------- bee names (v1.2.1)
export const MAX_BEE_NAME = 16;
/** split into user-perceived characters (emoji with ZWJ / skin tones / flags count as one) */
export function graphemes(t: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(t), (x) => x.segment);
  // fallback (older Hermes): attach combining marks, variation selectors, skin tones, ZWJ sequences, tag chars and flag pairs
  const out: string[] = [];
  let joinNext = false;
  for (const ch of Array.from(t)) {
    const cp = ch.codePointAt(0)!;
    const extend = (cp >= 0x300 && cp <= 0x36f) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1f3fb && cp <= 0x1f3ff) || (cp >= 0xe0020 && cp <= 0xe007f) || cp === 0x20e3;
    const ri = cp >= 0x1f1e6 && cp <= 0x1f1ff;
    const last = out[out.length - 1];
    const lastRi = last !== undefined && Array.from(last).length === 1 && last.codePointAt(0)! >= 0x1f1e6 && last.codePointAt(0)! <= 0x1f1ff;
    if (out.length && (joinNext || extend || cp === 0x200d || (ri && lastRi))) out[out.length - 1] += ch;
    else out.push(ch);
    joinNext = cp === 0x200d;
  }
  return out;
}
/** trim, single spaces, no control / invisible line characters, at most MAX_BEE_NAME characters */
export function cleanBeeName(raw: string): string {
  const t = String(raw).replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029\u200B\uFEFF]/g, " ").replace(/\s+/g, " ").trim();
  const g = graphemes(t);
  return (g.length > MAX_BEE_NAME ? g.slice(0, MAX_BEE_NAME).join("") : t).trim();
}
export const beeNameLength = (raw: string) => graphemes(raw.replace(/\s+/g, " ").trim()).length;
/** the name shown for a bee: the player's name or the species name */
export const beeDisplayName = (s: GameState, id: string) => s.beeNames?.[id] || BEE_BY_ID[id]?.name || id;
/** rename an owned bee; an empty name or the species name resets to the default */
export function renameBee(s: GameState, id: string, name: string): GameState | null {
  if (!s.bees.includes(id) || !BEE_BY_ID[id]) return null;
  const n = cleanBeeName(name);
  const beeNames = { ...s.beeNames };
  if (!n || isSpeciesName(id, n)) delete beeNames[id];
  else beeNames[id] = n;
  return { ...s, beeNames };
}

// ---------------------------------------------------------------- v1.3: surprise combs, weekly layer, skins
export function addBoxes(s: GameState, kinds: BoxKind[]): GameState {
  const boxes = { ...s.loot.boxes };
  for (const k of kinds) boxes[k] += 1;
  return { ...s, loot: { ...s.loot, boxes } };
}
export const WEEKLY_REWARD = { wax: 2, jelly: 3 };
export const canClaimWeekly = (s: GameState) => !s.week.chest && s.week.tasks >= WEEKLY_TASKS;
export function claimWeekly(s0: GameState, now: number): GameState | null {
  const s = tick(s0, now);
  if (!canClaimWeekly(s)) return null;
  return addBoxes({ ...s, jelly: s.jelly + WEEKLY_REWARD.jelly, week: { ...s.week, chest: true } }, Array(WEEKLY_REWARD.wax).fill("wax"));
}
/** 1.7: the snow bee keeps two streak freezes in stock */
export const maxFreeze = (s: GameState) => (s.bees.includes(WINTER_BEE) ? 2 : 1);
export const canBuyFreeze = (s: GameState) => !s.week.freezeBought && s.daily.freeze < maxFreeze(s) && s.jelly >= FREEZE_COST;
export function buyFreeze(s0: GameState, now: number): GameState | null {
  const s = tick(s0, now);
  if (!canBuyFreeze(s)) return null;
  return { ...s, jelly: s.jelly - FREEZE_COST, daily: { ...s.daily, freeze: s.daily.freeze + 1 }, week: { ...s.week, freezeBought: true } };
}
/** the weekend puzzle is open on Saturday and Sunday (game day, never goes back) */
export const weekendOpen = (s: GameState, now: number) => isWeekend(today(s, now));

const openCtx = (s: GameState) => ({
  hiveLvl: level(s),
  flowers: FLOWERS_FOR_SEEDS.filter((f) => level(s) >= FLOWER_BY_ID[f].minLevel),
  hasNightBee: s.bees.includes(NIGHT_BEE),
});
const FLOWERS_FOR_SEEDS = Object.values(FLOWER_BY_ID).filter((f) => !f.rare).map((f) => f.id);
function credit(s: GameState, drops: Drop[]): GameState {
  let honey = 0, nectar = 0, jelly = 0;
  for (const d of drops) { if (d.t === "honey") honey += d.n; else if (d.t === "nectar") nectar += d.n; else if (d.t === "jelly") jelly += d.n; }
  return { ...s, honey: s.honey + honey, nectar: s.nectar + nectar, jelly: s.jelly + jelly, stats: { ...s.stats, totalNectar: s.stats.totalNectar + nectar } };
}
/** open one comb of a kind */
export function openBox(s0: GameState, kind: BoxKind, now: number): { state: GameState; drops: Drop[] } | null {
  const s = tick(s0, now);
  const r = openComb(s.loot, kind, openCtx(s));
  if (!r) return null;
  return { state: combFlakes(credit({ ...s, loot: r.loot }, r.drops), kind, 1, now), drops: r.drops };
}
/** «Открыть все»: every comb of that kind (bonus golden combs found inside stay for later) */
export function openAllBoxes(s0: GameState, kind: BoxKind, now: number, max = 60): { state: GameState; drops: Drop[][] } | null {
  let s = tick(s0, now);
  const all: Drop[][] = [];
  for (let i = 0; i < max && s.loot.boxes[kind] > 0; i++) {
    const r = openComb(s.loot, kind, openCtx(s));
    if (!r) break;
    s = credit({ ...s, loot: r.loot }, r.drops);
    all.push(r.drops);
  }
  return all.length ? { state: combFlakes(s, kind, all.length, now), drops: all } : null;
}
export const canAssembleNightBee = (s: GameState) => !s.bees.includes(NIGHT_BEE) && s.loot.fragments >= FRAGMENTS_FOR_BEE;
/** fragments in the pocket for a fragment bee: the night bee's from the surprise combs, the snow bee's from the winter */
export const fragmentsFor = (s: GameState, bee: string) => (bee === WINTER_BEE ? s.winter.frags : s.loot.fragments);
/** 1.7: the snow bee from 10 winter fragments (any time once they are collected, also after the winter) */
export function assembleWinterBee(s0: GameState, now: number): GameState | null {
  if (s0.bees.includes(WINTER_BEE) || s0.winter.frags < WINTER_FRAGMENTS) return null;
  const s = tick(s0, now);
  return { ...s, bees: [...s.bees, WINTER_BEE], beeLevels: { ...s.beeLevels, [WINTER_BEE]: 1 }, winter: { ...s.winter, frags: 0 } };
}
export function assembleNightBee(s0: GameState, now: number): GameState | null {
  if (!canAssembleNightBee(s0)) return null;
  const s = tick(s0, now); // production at the old rate up to now
  return { ...s, bees: [...s.bees, NIGHT_BEE], beeLevels: { ...s.beeLevels, [NIGHT_BEE]: 1 }, loot: { ...s.loot, fragments: 0 } };
}
export function shopBuyItem(s: GameState, id: string): GameState | null {
  const l = buyItem(s.loot, id); return l ? { ...s, loot: l } : null;
}
export function shopBuyBooster(s: GameState, b: BoosterId): GameState | null {
  const l = buyBooster(s.loot, b); return l ? { ...s, loot: l } : null;
}
export function shopBuyFragment(s: GameState): GameState | null {
  const l = buyFragment(s.loot, s.bees.includes(NIGHT_BEE)); return l ? { ...s, loot: l } : null;
}
/** put an owned skin on an owned bee (null = take it off); one skin can be worn by several bees */
export function setSkin(s: GameState, bee: string, skin: string | null): GameState | null {
  if (!s.bees.includes(bee)) return null;
  const beeSkins = { ...s.beeSkins };
  if (skin === null) delete beeSkins[bee];
  else { if (!SKIN_BY_ID[skin] || !s.loot.owned.includes(skin)) return null; beeSkins[bee] = skin; }
  return { ...s, beeSkins };
}
/** show / put away a decoration */
export function toggleDeco(s: GameState, id: string): GameState | null {
  if (!ALL_DECOS.some((d) => d.id === id) || !s.loot.owned.includes(id)) return null;
  const hidden = s.loot.hidden.includes(id) ? s.loot.hidden.filter((x) => x !== id) : [...s.loot.hidden, id];
  return { ...s, loot: { ...s.loot, hidden } };
}
export const shownDecos = (s: GameState, place: "hive" | "garden") =>
  ALL_DECOS.filter((d) => d.place === place && s.loot.owned.includes(d.id) && !s.loot.hidden.includes(d.id)).map((d) => d.id);

/** free play boosters, chosen before the round (the daily and weekend puzzles keep equal conditions: no boosters) */
export interface RoundBoosters { moves: boolean; bomb: boolean }
export function startFreeRound(s: GameState, use: RoundBoosters): { state: GameState; extraMoves: number; bomb: boolean } {
  const b = { ...s.loot.boosters };
  const m = use.moves && b.moves > 0; if (m) b.moves -= 1;
  const bomb = use.bomb && b.bomb > 0; if (bomb) b.bomb -= 1;
  return { state: { ...s, loot: { ...s.loot, boosters: b } }, extraMoves: m ? 3 : 0, bomb };
}
export function useShuffle(s: GameState): GameState | null {
  if (s.loot.boosters.shuffle <= 0) return null;
  return { ...s, loot: { ...s.loot, boosters: { ...s.loot.boosters, shuffle: s.loot.boosters.shuffle - 1 } } };
}

// ---------------------------------------------------------------- v1.6 seasonal event
/** the event track shown today (running or in the claim grace days) with the save's progress */
export function eventView(s: GameState, now: number) {
  const ev = trackEvent(today(s, now));
  if (!ev) return null;
  const day = today(s, now);
  return { def: ev, running: !!activeEvent(day), daysLeft: ev.end - day + 1, progress: eventProgress(s.event, ev) };
}
/** claim the next reached track step */
export function claimTrackStep(s0: GameState, now: number): { state: GameState; reward: TrackReward } | null {
  const s = tick(s0, now);
  const v = eventView(s, now);
  if (!v) return null;
  const e = v.progress;
  const step = TRACK[e.claimed];
  if (!step || e.points < step.at) return null;
  const r = step.reward;
  // a costume whose art is not in the game yet must not be burned: grant() refuses and the step waits;
  // 1.7: a costume the player already owns (Halloween 2027 veterans) pays its duplicate pollen
  const n = grant({ ...s, event: { ...e, claimed: e.claimed + 1 } }, {
    honey: r.honey, jelly: r.jelly, boxes: r.box ? [r.box] : undefined,
    seeds: r.seeds ? { [r.seeds.id]: r.seeds.n } : undefined, items: r.skin ? [r.skin] : undefined,
  });
  return n ? { state: n, reward: r } : null;
}

// ---------------------------------------------------------------- v1.6 Meadow: night flight
export interface FlightReward { nectar: number; points: number; record: boolean; paidLeft: number }
export const flightRunsToday = (s: GameState, now: number) => (s.flight.day === today(s, now) ? s.flight.runs : 0);
/** Night Flight is a Halloween mini-game: it can be started only while the event runs */
export const flightOpen = (s: GameState, now: number) => !!activeEvent(today(s, now));
export function finishFlight(s0: GameState, r: { passed: number; candies: number }, now: number): { state: GameState; reward: FlightReward } {
  let s = tick(s0, now);
  const day = today(s, now);
  const runs = flightRunsToday(s, now);
  // outside the event (a run that outlived the last event day): no nectar or points, the record still counts
  if (!activeEvent(day)) {
    const record = r.passed > s.flight.best;
    return { state: { ...s, flight: { ...s.flight, best: Math.max(s.flight.best, r.passed) } }, reward: { nectar: 0, points: 0, record, paidLeft: 0 } };
  }
  const nectar = runs < FLIGHT_PAID_RUNS ? flightNectar(r.passed, r.candies) : 0;
  const record = r.passed > s.flight.best;
  s = {
    ...s, nectar: s.nectar + nectar, flight: { day, runs: runs + 1, best: Math.max(s.flight.best, r.passed) },
    stats: { ...s.stats, totalNectar: s.stats.totalNectar + nectar },
  };
  let points = 0;
  const ev = activeEvent(day);
  if (ev) {
    points = flightPoints(r.candies);
    const e = eventProgress(s.event, ev);
    s = { ...s, event: { ...e, points: e.points + points } };
  }
  return { state: s, reward: { nectar, points, record, paidLeft: Math.max(0, FLIGHT_PAID_RUNS - runs - 1) } };
}

// ---------------------------------------------------------------- v1.6 start popup
/** the event runs and its start popup was not shown yet (once per event) */
export function eventIntroDue(s: GameState, now: number): boolean {
  const ev = activeEvent(today(s, now));
  return !!ev && !eventProgress(s.event, ev).intro;
}
export function eventIntroSeen(s: GameState, now: number): GameState {
  const ev = activeEvent(today(s, now));
  return ev ? { ...s, event: { ...eventProgress(s.event, ev), intro: true } } : s;
}

// ---------------------------------------------------------------- v1.6 night-falls transition
/** "in": the event runs and its transition was not played yet; "out": the last played event is over and its fade back is due */
export function eventCineDue(s: GameState, now: number): "in" | "out" | null {
  const ev = activeEvent(today(s, now));
  if (ev) return eventProgress(s.event, ev).cine ? null : "in";
  return s.event.cine && !s.event.cineOut ? "out" : null;
}
export function eventCineSeen(s: GameState, now: number): GameState {
  const ev = activeEvent(today(s, now));
  if (ev) return { ...s, event: { ...eventProgress(s.event, ev), cine: true, cineOut: false } };
  return s.event.cine ? { ...s, event: { ...s.event, cineOut: true } } : s;
}

// ---------------------------------------------------------------- v1.6 trick or treat
/** once a game day while the event runs a guest in a costume knocks at the hive */
export function trickGuest(s: GameState, now: number): { bee: string; skin: string } | null {
  const day = today(s, now);
  const ev = activeEvent(day);
  if (!ev || eventProgress(s.event, ev).trickDay === day) return null;
  const h = hashString(`bzz-trick-${day}`);
  const costumes = ["witchhat", "pumpkinhat", "pumpkinwreath", "batwings", "ghosthood", "vampcape"];
  return { bee: s.bees[h % s.bees.length] ?? "zhuzha", skin: costumes[(h >>> 8) % costumes.length] };
}
/** treat the guest: event points and a small sweet (the same for everyone on that day) */
export function treatGuest(s0: GameState, now: number): { state: GameState; reward: TrackReward; points: number } | null {
  const s = tick(s0, now);
  const day = today(s, now);
  const ev = activeEvent(day);
  if (!ev || !trickGuest(s, now)) return null;
  const k = (hashString(`bzz-trick-${day}`) >>> 16) % 3;
  const reward: TrackReward = k === 0 ? { jelly: 2 } : k === 1 ? { box: "wood" } : { honey: taskReward(level(s)).honey ?? 100 };
  const e = eventProgress(s.event, ev);
  let n: GameState = { ...add(s, reward), event: { ...e, points: e.points + POINTS.trick, trickDay: day } };
  if (reward.box) n = addBoxes(n, [reward.box]);
  return { state: n, reward, points: POINTS.trick };
}

// ---------------------------------------------------------------- 1.7 winter season
/** the save's winter progress for today (fresh numbers in a new winter), null outside winter */
export function winterView(s: GameState, now: number): WinterState | null {
  const id = winterId(today(s, now));
  return id ? winterProgress(s.winter, id) : null;
}
export const winterBeeHome = (s: GameState) => s.bees.includes(WINTER_BEE);
/** add snowflakes on a winter day (fragments / wax combs / pollen for every crossed 50) */
export function giveFlakes(s: GameState, day: number, n: number): GameState {
  const id = winterId(day);
  if (!id || n <= 0) return s;
  const r = addFlakes(winterProgress(s.winter, id), n, winterBeeHome(s));
  const w = nyActive(day) ? { ...r.w, ny: r.w.ny + n } : r.w;
  const n2: GameState = { ...s, winter: w, loot: { ...s.loot, pollen: s.loot.pollen + r.pollen } };
  return r.wax ? addBoxes(n2, Array(r.wax).fill("wax")) : n2;
}
/** wax, golden and royal combs opened in winter carry snowflakes */
function combFlakes(s: GameState, kind: BoxKind, count: number, now: number): GameState {
  return kind === "wood" ? s : giveFlakes(s, today(s, now), FLAKES.comb * count);
}

/** the advent calendar is shown from the player's second day (not during the first-day tutorial) */
export const adventVisible = (s: GameState, now: number) => !!decemberDate(today(s, now)) && s.early.firstSeen !== dayKey(today(s, now));
/** how a window can be opened now: free (today's), with a round credit, for pollen, or not at all */
export function adventOpenWay(s: GameState, n: number, now: number): "free" | "credit" | "pollen" | null {
  const w = winterView(s, now);
  if (!w || !adventVisible(s, now)) return null;
  const st = adventWindow(w, n, today(s, now));
  if (st === "today") return "free";
  if (st !== "catchup") return null;
  return w.credits > 0 ? "credit" : s.loot.pollen >= ADVENT_POLLEN ? "pollen" : null;
}
/** open an advent window; a gift whose art is not in the game yet keeps the window closed (null) */
export function openAdvent(s0: GameState, n: number, now: number): { state: GameState; reward: Reward } | null {
  const s = tick(s0, now);
  const way = adventOpenWay(s, n, now);
  if (!way) return null;
  const w = winterView(s, now)!;
  const paid: GameState = {
    ...s,
    winter: { ...w, advent: [...w.advent, n], credits: w.credits - (way === "credit" ? 1 : 0) },
    loot: { ...s.loot, pollen: s.loot.pollen - (way === "pollen" ? ADVENT_POLLEN : 0) },
  };
  const reward = ADVENT[n - 1];
  const state = grant(paid, reward);
  return state ? { state, reward } : null;
}

// winter shop (1 Dec – 28 Feb)
export function buyWinterFragment(s: GameState, pay: "pollen" | "jelly", now: number): GameState | null {
  const w = winterView(s, now);
  if (!w || winterBeeHome(s) || w.frags >= WINTER_FRAGMENTS) return null;
  const cost = pay === "pollen" ? WSHOP.fragPollen : WSHOP.fragJelly;
  if ((pay === "pollen" ? s.loot.pollen : s.jelly) < cost) return null;
  return {
    ...s, winter: { ...w, frags: w.frags + 1 },
    jelly: s.jelly - (pay === "jelly" ? cost : 0), loot: { ...s.loot, pollen: s.loot.pollen - (pay === "pollen" ? cost : 0) },
  };
}
/** winter flower seeds for nectar */
export function buyWinterSeed(s: GameState, flower: string, now: number): GameState | null {
  if (!winterView(s, now) || !WINTER_FLOWERS.includes(flower) || s.nectar < WSHOP.seedNectar) return null;
  return { ...s, nectar: s.nectar - WSHOP.seedNectar, loot: { ...s.loot, seeds: { ...s.loot.seeds, [flower]: (s.loot.seeds[flower] ?? 0) + 1 } } };
}
/** a wax comb once a day, a golden comb once a week, for royal jelly */
export function buyWinterComb(s0: GameState, kind: "wax" | "gold", now: number): GameState | null {
  const s = tick(s0, now);
  const w = winterView(s, now);
  if (!w) return null;
  const day = today(s, now), wk = weekOf(day);
  const cost = kind === "wax" ? WSHOP.waxJelly : WSHOP.goldJelly;
  if (s.jelly < cost || (kind === "wax" ? w.waxDay === day : w.goldWeek === wk)) return null;
  return addBoxes({ ...s, jelly: s.jelly - cost, winter: { ...w, ...(kind === "wax" ? { waxDay: day } : { goldWeek: wk }) } }, [kind]);
}
/** today's advent window is waiting (and its gift is in the game): the calendar opens by itself once a day */
export function adventTodayDue(s: GameState, now: number): boolean {
  const dec = decemberDate(today(s, now));
  return dec >= 1 && dec <= ADVENT_DAYS && adventOpenWay(s, dec, now) === "free" && rewardReady(ADVENT[dec - 1]);
}

// ---------------------------------------------------------------- 1.7 «Какао-сорт»
/** the winter mini-game opens with the advent invitation (20 Dec) and stays until the end of winter */
export const cocoaOpen = (s: GameState, now: number) => { const d = today(s, now); return !!winterId(d) && !(decemberDate(d) >= 1 && decemberDate(d) < COCOA_FROM); };
export const COCOA_FROM = 20;
/** off in 1.7.0: «Какао-сорт» ships with recipes and the new difficulty curve in 1.7.1; dev builds show it anyway */
export const COCOA_LIVE = false;
/** snowflakes for a solved level: one per star */
export const cocoaFlakes = (stars: number) => stars;
/** a level solved: snowflakes (in winter) and the next level; a stale level (already counted) changes nothing */
export function finishCocoa(s0: GameState, level: number, stars: number, now: number): GameState {
  if (level !== s0.cocoa.level) return s0;
  const s = tick(s0, now);
  return { ...giveFlakes(s, today(s, now), cocoaFlakes(stars)), cocoa: { level: level + 1 } };
}

// ---------------------------------------------------------------- 1.7 New Year track
/** the New Year track shown today (running or in the claim days) with the save's progress, null otherwise */
export function nyView(s: GameState, now: number) {
  const day = today(s, now);
  const w = winterView(s, now);
  if (!w || !nyTrackOpen(day)) return null;
  return { w, running: nyActive(day), points: nyPoints(w), claimable: nyClaimable(w) };
}
/** claim every reached step at once (stops at one whose reward is not in the game yet) */
export function claimNySteps(s0: GameState, now: number): GameState | null {
  let s: GameState | null = null;
  for (let r = claimNyStep(s0, now); r; r = claimNyStep(r.state, now)) s = r.state;
  return s;
}
/** claim the next reached step; a reward not in the game yet keeps it waiting */
export function claimNyStep(s0: GameState, now: number): { state: GameState; reward: Reward } | null {
  const s = tick(s0, now);
  const v = nyView(s, now);
  if (!v) return null;
  const step = NY_TRACK[v.w.nyClaimed];
  if (!step || v.points < step.at) return null;
  const state = grant({ ...s, winter: { ...v.w, nyClaimed: v.w.nyClaimed + 1 } }, step.reward);
  return state ? { state, reward: step.reward } : null;
}
