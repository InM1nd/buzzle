import { t } from "./src/i18n";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, AppState, Dimensions, Image, Linking, Platform, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  GameState, adventTodayDue, assembleWinterBee, buyUpgrade, claimNySteps, cocoaFlakes, cocoaOpen, COCOA_LIVE, finishCocoa, buyWinterComb, buyWinterFragment, buyWinterSeed, openAdvent, canClaimLogin, claimBonus, claimLogin, claimTask, collectHive, combAction, finishRound, freeMoves,
  level, newState, nextLoginCycle, nextLoginIndex, RoundReward, RoundSummary, tick, unlockBee,
  RoundBoosters, RoundMode, startFreeRound, useShuffle, openBox, openAllBoxes, claimWeekly, buyFreeze, assembleNightBee,
  shopBuyItem, shopBuyBooster, shopBuyFragment, setSkin, toggleDeco, currentTasks,
  dayColorInfo, harvestAction, levelUpBee, renameBee, plantFlower, unlockBed, waterAllAction, waterBedAction,
  eventIntroDue, eventIntroSeen, eventView, eventCineDue, eventCineSeen, flightOpen,
} from "./src/logic/game";
import { canWater, isReady } from "./src/logic/garden";
import { boostsFor, rulesFor } from "./src/logic/bees";
import { dailySeed, DAILY_MOVES, weekendSeed, WEEKEND_MOVES } from "./src/logic/day";
import { BoxKind } from "./src/logic/loot";
import { adoptImported, decodeSave, encodeSave } from "./src/logic/saveCode";
import { inviteFriend } from "./src/platform/share";
import LootScreen from "./src/screens/LootScreen";
import BoxOpen from "./src/screens/BoxOpen";
import { loginReward, Reward } from "./src/logic/tasks";
import { UpgradeId } from "./src/logic/economy";
import { planNotifications } from "./src/logic/notifyPlan";
import { today as todayOf, cap as capOf } from "./src/logic/game";
import { flushCloud, loadState, saveState } from "./src/ui/store";
import { flushAnalytics, initAnalytics, track } from "./src/platform/analytics";
import { diffEvents } from "./src/logic/analytics";
/** a new session starts after 30 min in the background */
const SESSION_GAP = 30 * 60 * 1000;
import { addBackListener, dispatchBack } from "./src/platform/back";
import { useInsets } from "./src/platform/insets";
import { pinArt } from "./src/platform/pinArt";
import { hideBootScreen, initTelegram, NOTIFICATIONS_SUPPORTED, onHide, setBackButton, telegramLanguage } from "./src/platform/telegram";
import { applyPlan, ensureChannel, getPermission, requestPermission } from "./src/ui/notifications";
import { hError, hSuccess, setHaptics } from "./src/ui/haptics";
import { ART, sceneBg, seasonalTiles, setTileStyle } from "./src/ui/art";
import { SceneBg } from "./src/ui/SceneBg";
import { TabIcon } from "./src/ui/TabIcon";
import { Mascot } from "./src/ui/BeeSprite";
import { C, F, shadow, K, themed, resolveTheme, setTheme, themeName, isNight } from "./src/ui/theme";
import { Bar, BottomPad, GameButton, Pill, Press, TopPad, Txt } from "./src/ui/components";
import { centerOf, FlyProvider, Pt, useFly } from "./src/ui/Fly";
import HiveScreen from "./src/screens/HiveScreen";
import PuzzleScreen from "./src/screens/PuzzleScreen";
import BeesScreen from "./src/screens/BeesScreen";
import TasksScreen from "./src/screens/TasksScreen";
import { AdventSheet } from "./src/screens/Advent";
import { ICE_CHANCE, MARK_CHANCE, WINTER_BEE, winterId, winterLook } from "./src/logic/winter";
import GardenScreen from "./src/screens/GardenScreen";
import GameScreen from "./src/screens/GameScreen";
import { LoginModal, Tutorial, WhatsNew } from "./src/screens/Modals";
import { SettingsModal } from "./src/screens/Settings";
import LanguagePicker from "./src/screens/LanguagePicker";
import { Lang, setLang } from "./src/i18n";
import { chooseLanguage, setSetting, Settings } from "./src/logic/game";
import { compareVersions } from "./src/logic/update";
import { activeEvent, devForce, forceEvent, forceSeason, PUMPKIN_CHANCE } from "./src/logic/event";
import { clockPaused } from "./src/logic/clock";
import { CINE, EventCine, oldLayerOpacity, useReduceMotion } from "./src/ui/EventCine";
import { IntroVideo } from "./src/ui/IntroVideo";
import { INTRO_BG } from "./src/ui/introVideoShared";
import { EventUi } from "./src/screens/EventTrack";
import { claimTrackStep, finishFlight, flightRunsToday, treatGuest } from "./src/logic/game";
import { EventIntro, JackCarved, TrickBanner } from "./src/screens/EventTrack";
import { FLIGHT_PAID_RUNS } from "./src/logic/nightFlight";
import FlightScreen from "./src/screens/FlightScreen";
import CocoaSortScreen from "./src/screens/CocoaSortScreen";
import { useUpdater } from "./src/ui/useUpdater";
import { APP_VERSION, DEV_BUILD } from "./src/version";
import { webFlags } from "./src/logic/devFlags";
import { setDevDate } from "./src/logic/devClock";

SplashScreen.preventAutoHideAsync().catch(() => {});
// web previews / screenshots: `?event=1` / `?dev=1`, only on localhost or in the dev build (see src/logic/devFlags.ts)
const onWeb = Platform.OS === "web" && typeof window !== "undefined";
const FLAGS = webFlags(onWeb ? window.location?.search ?? "" : "", onWeb ? window.location?.hostname ?? "" : "", DEV_BUILD);
const WEB_EVENT = FLAGS.event;
const DEV = FLAGS.dev;
if (WEB_EVENT) forceEvent(true);
if (FLAGS.winter) forceSeason("winter");
pinArt();          // web: keep all art in memory so remounts never refetch (no-op on Android)
initTelegram(C.bg); // web inside Telegram: ready/expand/fullscreen, no swipe-to-close, header colour

type Tab = "hive" | "puzzle" | "bees" | "loot" | "tasks";
const TABS: { id: Tab; label: string; icon: number }[] = [
  { id: "hive", get label() { return t("tab.hive"); }, icon: ART.tabHive },
  { id: "puzzle", get label() { return t("tab.puzzle"); }, icon: ART.tabPuzzle },
  { id: "bees", get label() { return t("tab.bees"); }, icon: ART.tabBee },
  { id: "loot", get label() { return t("tab.loot"); }, icon: ART.tabBox },
  { id: "tasks", get label() { return t("tab.tasks"); }, icon: ART.tabTasks },
];

export default function App() {
  return (
    <SafeAreaProvider>
      <FlyProvider>
        <Main />
      </FlyProvider>
    </SafeAreaProvider>
  );
}

function Main() {
  const insets = useInsets();
  const { fly } = useFly();
  const [cheer, setCheer] = useState(0);
  const [s, setS] = useState<GameState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [tab, setTab] = useState<Tab>("hive");
  const [hiveView, setHiveView] = useState<"hive" | "garden">("hive");
  const [lootSeg, setLootSeg] = useState<"chests" | "shop" | "album">("chests");
  const [flight, setFlight] = useState<{ key: number; seed: number; bee: string } | null>(null);
  const [cocoa, setCocoa] = useState(false);
  const [game, setGame] = useState<{ mode: RoundMode; seed: number; key: number; extraMoves: number; bomb: boolean } | null>(null);
  const [boxOpen, setBoxOpen] = useState<BoxKind | null>(null);
  const [jack, setJack] = useState<string | null>(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  // 1.7 advent sheet; adventAuto = the game day it last opened by itself (once a day, after the login reward)
  const [showAdvent, setShowAdvent] = useState(false);
  const adventAuto = useRef(-1);
  const [showSettings, setShowSettings] = useState(false);
  const [topH, setTopH] = useState(0);
  // the Combs/Garden switcher always stays mounted (hidden off the Hive tab), so the header height never
  // changes between tabs; screens get a pad computed in the same render as the tab switch instead of a
  // late onLayout, which used to shift every screen by the switcher height for a frame or two
  const [segH, setSegH] = useState(0);
  const padTop = tab === "hive" ? topH : Math.max(0, topH - segH);
  const [tabH, setTabH] = useState(64);
  const [settingsPage, setSettingsPage] = useState<"main" | "update">("main");
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  /** night-falls transition: dir, `look` = whether the event look is shown right now. "prep" renders the old look (a replay
   *  may have to switch back to it first), "run" keeps that rendered interface (`from`) frozen on top and fades it out over
   *  the new one */
  const [cine, setCine] = useState<{ dir: "in" | "out"; key: number; look: boolean; replay?: boolean; phase: "video" | "prep" | "run"; from?: Layer; vid?: boolean } | null>(null);
  const busy = useRef({ cine: false, flight: false, game: false });
  busy.current = { cine: !!cine, flight: !!flight, game: Platform.OS === "web" && !!game };
  /** the intro clip failed once (codec, autoplay): later runs go straight to the transition */
  const videoFailed = useRef(false);
  /** the night falls with the intro clip first: "in", motion allowed, the clip has not failed */
  const firstPhase = (dir: "in" | "out"): "video" | "prep" => (dir === "in" && !reduced && !videoFailed.current ? "video" : "prep");
  const live = useRef<Layer | null>(null);
  const lastCine = useRef(0);
  const cineP = useRef(new Animated.Value(0)).current;
  const reduced = useReduceMotion();
  const oldOpacity = useMemo(() => oldLayerOpacity(cineP, !!reduced), [cineP, reduced]);
  const [notifBlocked, setNotifBlocked] = useState(false);
  const [hold, setHold] = useState<{ honey?: number; jelly?: number; nectar?: number }>({});
  const [bump, setBump] = useState({ honey: 0, jelly: 0, nectar: 0 });
  const sRef = useRef<GameState | null>(null);
  sRef.current = s;
  const writable = useRef(false);
  const lastSave = useRef(0);
  const honeyIcon = useRef<View | null>(null);
  const jellyIcon = useRef<View | null>(null);
  const nectarIcon = useRef<View | null>(null);
  // the Pills report their icon views; a null (unmount) is ignored, or the frozen layer of the night-falls transition would
  // clear the live icon when it goes away, after the new layer has set it
  const pendingFly = useRef<Reward | null>(null);
  const updater = useUpdater(s?.settings.autoUpdate ?? false, !!s);

  /** after the language is known: tutorial (new players) → "What's new" (after a version change) → login reward */
  const afterLanguage = (st: GameState) => {
    if (!st.settings.tutorialDone) { setShowTutorial(true); return; }
    if (compareVersions(st.settings.lastVersion, APP_VERSION) < 0) { setShowWhatsNew(true); return; }
    if (canClaimLogin(st, Date.now())) setShowLogin(true);
  };

  /** Replace state; persist now (actions) or at most every 15 s (ticks). */
  const anPrev = useRef<GameState | null>(null);
  const bgAt = useRef(0);
  const commit = useCallback((next: GameState, force = true) => {
    // analytics: events derived from the save change; (re)start when the id or the opt-out changes
    const pv = anPrev.current;
    anPrev.current = next;
    if (!pv || pv.aid !== next.aid || pv.settings.analytics !== next.settings.analytics) initAnalytics(next.aid, next.settings.analytics);
    else if (next !== pv) track(diffEvents(pv, next));
    setLang(next.settings.lang);
    // dev switches: Halloween always / off / calendar; a test date (winter presets turn Halloween off)
    if (DEV) setDevDate(next.settings.devDate);
    if (DEV && !WEB_EVENT) forceEvent(next.settings.devDate !== "now" ? false : devForce(next.settings.devEvent));
    setS(next);
    const t = Date.now();
    if (writable.current && (force || t - lastSave.current > 15000)) {
      lastSave.current = t;
      saveState(next);
    }
  }, []);

  // ----- boot -----
  useEffect(() => {
    loadState().then((l) => {
      writable.current = l.writable;
      const st = tick(l.state, Date.now());
      commit(st);
      track([...(l.fresh ? [{ event: "first_open" }] : []), { event: "session_start" }]);
      setHaptics(st.settings.haptics);
      if (st.settings.langPicked) afterLanguage(st);
      SplashScreen.hideAsync().catch(() => {});
      hideBootScreen();
    });
    ensureChannel().catch(() => {});
  }, [commit]);

  // ----- clock -----
  useEffect(() => {
    const id = setInterval(() => {
      if (clockPaused(busy.current)) return; // full-screen animation: no app-wide re-render (tick catches up after)
      const t = Date.now();
      setNow(t);
      const cur = sRef.current;
      if (cur) commit(tick(cur, t), false);
    }, 1000);
    return () => clearInterval(id);
  }, [commit]);

  // ----- app state: reschedule notifications on background, refresh on resume -----
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => {
      const cur = sRef.current;
      if (!cur) return;
      const t = Date.now();
      if (st === "background" || st === "inactive") {
        if (writable.current) saveState(cur);
        if (st === "background") { bgAt.current = t; flushAnalytics(); }
        applyPlan(planNotifications(cur, t)).catch(() => {});
      } else if (st === "active") {
        if (bgAt.current && t - bgAt.current > SESSION_GAP) track({ event: "session_start" });
        bgAt.current = 0;
        const n = tick(cur, t);
        commit(n);
        if (n.settings.tutorialDone && canClaimLogin(n, t)) setShowLogin(true);
        if (n.settings.notifications) getPermission().then((p) => setNotifBlocked(p === "blocked")).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [commit]);

  // web: Telegram pauses hidden webviews — write the save (local + cloud) right away
  useEffect(() => onHide(() => {
    const cur = sRef.current;
    if (cur && writable.current) saveState(cur);
    flushCloud();
    flushAnalytics();
  }), []);

  useEffect(() => {
    const sub = addBackListener(() => {
      if (game || flight || cocoa) return false; // GameScreen / FlightScreen / CocoaSortScreen handle their own back
      if (boxOpen) return false; // BoxOpen handles its own back
      if (showSettings) return false; // SettingsModal handles its own back (sub-page → main → close)
      if (showLogin) { setShowLogin(false); return true; }
      if (tab !== "hive") { setTab("hive"); return true; }
      if (hiveView !== "hive") { setHiveView("hive"); return true; }
      return false;
    });
    return () => sub.remove();
  }, [game, flight, cocoa, boxOpen, showSettings, showLogin, tab, hiveView]);
  // Telegram's BackButton mirrors in-app navigation (hidden on the home screen)
  const canBack = !!game || !!flight || cocoa || !!boxOpen || showSettings || showLogin || tab !== "hive" || hiveView !== "hive";
  useEffect(() => setBackButton(canBack, () => { dispatchBack(); }), [canBack]);

  // ----- reward flight to the currency pills -----
  const flyReward = useCallback(async (from: Pt | null, r: Reward & { nectar?: number }, prev: GameState, bees?: string[]) => {
    const tasks: Promise<void>[] = [];
    const run = async (kind: "honey" | "jelly" | "nectar", amount: number | undefined) => {
      if (!amount) return;
      setHold((h) => ({ ...h, [kind]: prev[kind] })); // keep the pill at the old value until the drops land
      const to = await centerOf((kind === "jelly" ? jellyIcon.current : kind === "nectar" ? nectarIcon.current : null) ?? honeyIcon.current);
      if (!from || !to) { setHold((h) => ({ ...h, [kind]: undefined })); setBump((b) => ({ ...b, [kind]: b[kind] + 1 })); return; }
      fly({
        from, to, n: kind === "honey" ? Math.min(12, 4 + Math.ceil(Math.log2(amount + 1))) : kind === "nectar" ? Math.min(8, 3 + Math.ceil(amount / 6)) : Math.min(8, 2 + amount),
        img: kind === "honey" ? ART.honey : kind === "jelly" ? ART.jelly : ART.nectar,
        bees: kind === "honey" || kind === "nectar" ? bees : undefined,
        onArrive: () => { setHold((h) => ({ ...h, [kind]: undefined })); setBump((b) => ({ ...b, [kind]: b[kind] + 1 })); },
      });
    };
    tasks.push(run("honey", r.honey), run("jelly", r.jelly), run("nectar", r.nectar));
    await Promise.all(tasks);
  }, [fly]);

  // ----- actions -----
  const act = {
    collect: (from: Pt | null) => {
      if (!s) return;
      const r = collectHive(s, Date.now());
      if (r.amount <= 0) return;
      commit(r.state); hSuccess();
      setCheer((c) => c + 1);
      const swarm = (s.bees.length ? s.bees : ["zhuzha"]);
      flyReward(from, { honey: r.amount }, s, [0, 1, 2].map((k) => swarm[k % swarm.length]));
    },
    comb: (slot: number) => {
      if (!s) return false;
      const n = combAction(s, slot, Date.now());
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    upgrade: (id: UpgradeId) => {
      if (!s) return false;
      const n = buyUpgrade(s, id, Date.now());
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    unlock: (id: string) => {
      if (!s) return false;
      const n = unlockBee(s, id, Date.now());
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    rename: (id: string, name: string) => {
      const cur = sRef.current;
      if (!cur) return false;
      const n = renameBee(cur, id, name);
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    levelUp: (id: string) => {
      if (!s) return false;
      const n = levelUpBee(s, id, Date.now());
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    plant: (bed: number, flower: string) => {
      if (!s) return false;
      const n = plantFlower(s, bed, flower, Date.now());
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    water: (bed: number) => {
      if (!s) return false;
      const n = waterBedAction(s, bed, Date.now());
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    waterAll: () => {
      if (!s) return false;
      const r = waterAllAction(s, Date.now());
      if (!r) { hError(); return false; }
      commit(r.state); hSuccess();
      return true;
    },
    harvest: (bed: number, from: Pt | null) => {
      if (!s) return false;
      const r = harvestAction(s, bed, Date.now());
      if (!r) return false;
      commit(r.state); hSuccess();
      flyReward(from, { nectar: r.nectar }, s, [s.bees[bed % s.bees.length] ?? "zhuzha"]);
      if (r.jack) setTimeout(() => setJack(r.jack!), 900);
      return true;
    },
    unlockBed: () => {
      if (!s) return false;
      const n = unlockBed(s, Date.now());
      if (!n) { hError(); return false; }
      commit(n); hSuccess();
      return true;
    },
    /** v1.4: language picker confirmed */
    pickLang: (l: Lang) => {
      const cur = sRef.current;
      if (!cur) return;
      const n = chooseLanguage(cur, l);
      commit(n);
      setTimeout(() => afterLanguage(n), 200);
    },
    lang: (l: Lang) => {
      const cur = sRef.current;
      if (cur && cur.settings.lang !== l) commit(chooseLanguage(cur, l));
    },
    setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => {
      const cur = sRef.current;
      if (!cur) return;
      if (k === "haptics") setHaptics(v as boolean);
      commit(setSetting(cur, k, v));
    },
    whatsNewDone: () => {
      setShowWhatsNew(false);
      const cur = sRef.current;
      if (cur) commit(setSetting(cur, "lastVersion", APP_VERSION));
      if (cur && canClaimLogin(cur, Date.now())) setTimeout(() => setShowLogin(true), 300);
    },
    gardenIntroDone: () => {
      const cur = sRef.current;
      if (cur) commit({ ...cur, settings: { ...cur.settings, gardenIntroDone: true } });
    },
    gardenReminders: (on: boolean) => {
      const cur = sRef.current;
      if (cur) commit({ ...cur, settings: { ...cur.settings, gardenReminders: on } });
    },
    login: (from: Pt | null) => {
      if (!s) return;
      const r = claimLogin(s, Date.now());
      setShowLogin(false);
      if (!r) return;
      commit(r.state); hSuccess();
      setTimeout(() => flyReward(from, r.reward, s), 120);
    },
    treat: (from: Pt | null) => {
      if (!s) return;
      const r = treatGuest(s, Date.now());
      if (!r) return;
      commit(r.state); hSuccess();
      if (r.reward.honey || r.reward.jelly) flyReward(from, { honey: r.reward.honey, jelly: r.reward.jelly }, s);
    },
    track: (from: Pt | null) => {
      if (!s) return;
      const r = claimTrackStep(s, Date.now());
      if (!r) return;
      commit(r.state); hSuccess();
      if (r.reward.honey || r.reward.jelly) flyReward(from, { honey: r.reward.honey, jelly: r.reward.jelly }, s);
    },
    task: (id: string, from: Pt | null) => {
      if (!s) return;
      const r = claimTask(s, id);
      if (!r) return;
      commit(r.state); hSuccess();
      flyReward(from, r.reward, s);
    },
    bonus: (from: Pt | null) => {
      if (!s) return;
      const r = claimBonus(s);
      if (!r) return;
      commit(r.state); hSuccess();
      flyReward(from, r.reward, s);
    },
    notifications: async (on: boolean) => {
      const cur = sRef.current;
      if (!cur) return;
      if (!on) {
        const n = { ...cur, settings: { ...cur.settings, notifications: false, notifPromptDismissed: true } };
        commit(n);
        applyPlan([]).catch(() => {});
        return;
      }
      let p: "granted" | "denied" | "blocked" = "denied";
      try { p = await requestPermission(); } catch { /* web / unsupported */ }
      setNotifBlocked(p === "blocked");
      if (p === "blocked") Linking.openSettings().catch(() => {});
      if (p !== "granted") return;
      const c2 = sRef.current!;
      commit({ ...c2, settings: { ...c2.settings, notifications: true, notifPromptDismissed: true } });
    },
    dismissNotifPrompt: () => {
      const cur = sRef.current;
      if (cur) commit({ ...cur, settings: { ...cur.settings, notifPromptDismissed: true } });
    },
    haptics: (on: boolean) => {
      const cur = sRef.current;
      if (!cur) return;
      setHaptics(on);
      commit({ ...cur, settings: { ...cur.settings, haptics: on } });
    },
    tutorialDone: () => {
      const cur = sRef.current;
      setShowTutorial(false);
      if (!cur) return;
      const n = { ...cur, settings: { ...cur.settings, tutorialDone: true } };
      commit(n);
      if (canClaimLogin(n, Date.now())) setTimeout(() => setShowLogin(true), 350);
    },
    reset: () => {
      const cur = sRef.current;
      const fresh = newState(Date.now());
      // a reset keeps the chosen language and the silent early-player mark
      const n = cur ? { ...fresh, early: cur.early, settings: { ...fresh.settings, lang: cur.settings.lang, langPicked: true } } : fresh;
      commit(n);
      setShowSettings(false);
      setTab("hive");
      setHaptics(true);
      applyPlan([]).catch(() => {});
      setTimeout(() => setShowTutorial(true), 300);
    },
    flight: () => {
      const cur = sRef.current;
      if (!cur || !flightOpen(cur, Date.now())) return; // Night Flight runs only during the Halloween event
      // a random bee of the player's flies each run
      setFlight({ key: Date.now(), seed: (Date.now() ^ 0x2c1b3c6d) >>> 0, bee: cur.bees[Math.floor(Math.random() * cur.bees.length)] ?? "zhuzha" });
    },
    finishFlight: (r: { passed: number; candies: number }) => {
      const res = finishFlight(sRef.current!, r, Date.now());
      commit(res.state);
      return res.reward;
    },
    play: (mode: RoundMode, boosters?: RoundBoosters) => {
      const cur = sRef.current;
      if (!cur) return;
      const d = todayOf(cur, Date.now());
      const seed = mode === "daily" ? dailySeed(d) : mode === "weekend" ? weekendSeed(d) : (Date.now() ^ 0x5bd1e995) >>> 0;
      let extraMoves = 0, bomb = false;
      if (mode === "free" && boosters && (boosters.moves || boosters.bomb)) {
        const r = startFreeRound(cur, boosters);
        commit(r.state); extraMoves = r.extraMoves; bomb = r.bomb;
      }
      setGame({ mode, seed, key: Date.now(), extraMoves, bomb });
    },
    shuffle: () => {
      const cur = sRef.current;
      const n = cur && useShuffle(cur);
      if (!n) return false;
      commit(n); return true;
    },
    openBox: (kind: BoxKind) => {
      const cur = sRef.current;
      const r = cur && openBox(cur, kind, Date.now());
      if (!r) { hError(); return null; }
      commit(r.state); return r.drops;
    },
    openAll: (kind: BoxKind) => {
      const cur = sRef.current;
      const r = cur && openAllBoxes(cur, kind, Date.now());
      if (!r) { hError(); return null; }
      commit(r.state); return r.drops;
    },
    simple: (f: (cur: GameState) => GameState | null) => {
      const cur = sRef.current;
      const n = cur && f(cur);
      if (!n) { hError(); return false; }
      commit(n); hSuccess(); return true;
    },
    weekly: (from: Pt | null) => {
      const cur = sRef.current;
      const n = cur && claimWeekly(cur, Date.now());
      if (!n) return;
      commit(n); hSuccess();
      flyReward(from, { jelly: n.jelly - cur!.jelly }, cur!);
    },
    importCode: (code: string): string | null => {
      const cur = sRef.current;
      if (!cur) return t("c.loading");
      const r = decodeSave(code, Date.now());
      if (!r.ok) { hError(); return r.error; }
      const n = tick(adoptImported(cur, r.state), Date.now());
      commit(n); hSuccess(); setHaptics(n.settings.haptics);
      return null;
    },
    finish: (r: RoundSummary): RoundReward => {
      const cur = sRef.current!;
      const res = finishRound(cur, r, Date.now());
      commit(res.state);
      if (r.mode === "free") track({ event: "free_play_round", props: { score: r.score, record: res.reward.record } });
      pendingFly.current = { honey: res.reward.honey, jelly: res.reward.jelly };
      setHold({ honey: cur.honey, jelly: cur.jelly });
      return res.reward;
    },
    exitGame: () => {
      setGame(null);
      const pf = pendingFly.current;
      pendingFly.current = null;
      const cur = sRef.current;
      if (!pf || !cur) { setHold({}); return; }
      const prev = { ...cur, honey: cur.honey - (pf.honey ?? 0), jelly: cur.jelly - (pf.jelly ?? 0) };
      setTimeout(() => flyReward({ x: Dimensions.get("window").width / 2, y: Dimensions.get("window").height * 0.45 }, pf, prev).then(() => {
        if (!pf.honey) setHold((h) => ({ ...h, honey: undefined }));
        if (!pf.jelly) setHold((h) => ({ ...h, jelly: undefined }));
      }), 250);
    },
  };

  useEffect(() => {
    if (s) setHaptics(s.settings.haptics);
  }, [s?.settings.haptics]); // eslint-disable-line react-hooks/exhaustive-deps

  // night-falls transition: starts once nothing else is on screen (tutorial, popups, settings, a round or a flight) and has
  // not been for a moment: popups follow each other with short gaps (What's new → login reward), and a transition started
  // in such a gap froze the closing popup on the old layer while the next one opened on the new one
  const dueNow = s ? eventCineDue(s, now) : null;
  const cineReady = !!s && !cine && !!dueNow && reduced !== null && s.settings.langPicked && s.settings.tutorialDone && !showTutorial && !showWhatsNew && !showLogin
    && !showSettings && !boxOpen && !jack && !game && !flight;
  useEffect(() => {
    if (!cineReady || !dueNow) return;
    const tm = setTimeout(() => setCine({ dir: dueNow, key: Date.now(), look: dueNow === "out", phase: firstPhase(dueNow) }), 900);
    return () => clearTimeout(tm);
  }, [cineReady, dueNow]);
  // the old look has been committed: freeze it and switch to the new look underneath
  useEffect(() => {
    if (cine?.phase !== "prep" || !live.current) return;
    // after the clip the screen is solid night: no frozen old layer, the dark cover fades off the new look instead
    setCine({ ...cine, phase: "run", look: cine.dir === "in", from: cine.vid ? undefined : live.current });
    if (!cine.replay) act.simple((c) => eventCineSeen(c, Date.now()));
  }, [cine]); // eslint-disable-line react-hooks/exhaustive-deps

  // 1.7 advent: once a day, when today's window waits and nothing else is on screen (after the login reward), the calendar opens by itself
  const adventReady = !!s && adventTodayDue(s, now) && s.settings.tutorialDone && !showTutorial && !showWhatsNew && !showLogin && !cine
    && !showSettings && !boxOpen && !jack && !game && !flight && adventAuto.current !== todayOf(s, now);
  useEffect(() => {
    if (!adventReady || !s) return;
    const tm = setTimeout(() => { adventAuto.current = todayOf(s, Date.now()); setShowAdvent(true); }, 700);
    return () => clearTimeout(tm);
  }, [adventReady]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  // event look: follows the calendar, except that a due transition keeps the old look until it starts
  const day = todayOf(s, now);
  const eventOn = !!activeEvent(day);
  const cineDue = eventCineDue(s, now);
  const look = cine ? cine.look : cineDue === "in" ? false : cineDue === "out" ? true : eventOn;
  // interface theme and tile set: set before any child renders (the keyed roots below remount on a change)
  setTheme(resolveTheme(s.settings.ui, look));
  // 1.7 winter: every style switches to its winter set, whose event tile is a snowflake (see finishRound)
  const winterOn = !look && !!winterId(day);
  setTileStyle(seasonalTiles(s.settings.tiles, look, winterOn));
  const themeKey = themeName();

  if (cocoa) {
    return (
      <View key={themeKey} style={{ flex: 1, backgroundColor: "#3B2418" }}>
        <StatusBar style="light" />
        <CocoaSortScreen level={s.cocoa.level} flakes={(st) => (winterId(todayOf(s, Date.now())) ? cocoaFlakes(st) : 0)}
          onWin={(lv, st) => act.simple((c) => finishCocoa(c, lv, st, Date.now()))} onExit={() => setCocoa(false)} />
      </View>
    );
  }
  if (flight) {
    return (
      <View key={themeKey} style={{ flex: 1, backgroundColor: K.bg("#2B1B3D") }}>
        <StatusBar style="light" />
        <FlightScreen key={flight.key} seed={flight.seed} beeId={flight.bee} skin={s.beeSkins[flight.bee]} level={s.beeLevels[flight.bee] ?? 1}
          best={s.flight.best} paidLeft={Math.max(0, FLIGHT_PAID_RUNS - flightRunsToday(s, now))} event={eventOn}
          onFinish={act.finishFlight} onExit={() => setFlight(null)} onReplay={act.flight} />
      </View>
    );
  }
  if (game) {
    const b = boostsFor(s.bees, s.beeLevels);
    const rules = rulesFor(game.mode === "free" ? "free" : "daily", b, dayColorInfo(s, now).active ? dayColorInfo(s, now).color : null);
    const puzzleNight = look;
    const halloween = game.mode === "free" && eventOn;
    return (
      <View key={themeKey} style={{ flex: 1, backgroundColor: C.bg }}>
        <StatusBar style={puzzleNight || isNight() ? "light" : "dark"} />
        <Image source={sceneBg("puzzle", day, puzzleNight)} resizeMode="cover" style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} />
        <GameScreen
          key={game.key}
          mode={game.mode}
          seed={game.seed}
          moves={game.mode === "daily" ? DAILY_MOVES : game.mode === "weekend" ? WEEKEND_MOVES : freeMoves(s) + game.extraMoves}
          startBomb={game.bomb}
          shuffles={game.mode === "free" ? s.loot.boosters.shuffle : 0}
          onShuffle={act.shuffle}
          rules={halloween ? { ...rules, pumpkinChance: PUMPKIN_CHANCE, ghost: true }
            // #76 winter: snowflake tiles in free play, snowflake marks in the daily / weekend, frozen cells in free play and weekend (not daily)
            : winterOn ? { ...rules, ...(game.mode !== "daily" ? { iceChance: ICE_CHANCE } : null), ...(game.mode === "free" ? { pumpkinChance: PUMPKIN_CHANCE } : { markChance: MARK_CHANCE }) } : rules}
          dayColor={game.mode === "free" ? dayColorInfo(s, now) : undefined}
          best={game.mode === "daily" ? s.daily.results[todayOf(s, now)]?.score ?? 0 : game.mode === "weekend" ? s.week.weekendBest : s.stats.bestScore}
          title={t(game.mode === "daily" ? "mode.daily" : game.mode === "weekend" ? "mode.weekend" : "mode.free")}
          onFinish={act.finish}
          onExit={act.exitGame}
          onReplay={() => { setHold({}); pendingFly.current = null; act.play(game.mode); }}
          beeIds={s.bees}
          beeLevels={s.beeLevels}
          night={puzzleNight}
        />
      </View>
    );
  }

  const loginIdx = nextLoginIndex(s, now);
  const tasksReady = taskBadge(s);
  const showNotifPrompt = NOTIFICATIONS_SUPPORTED && !s.settings.notifications && !s.settings.notifPromptDismissed && s.stats.rounds >= 1;
  const night = look;
  // #76: the scene is dark on the event night and on the winter evening backdrop (17:00–7:00): light text and outlines on it
  const darkScene = night || (winterOn && winterLook(day, new Date().getHours()).endsWith("evening"));
  // event UI (trick-or-treat banner, event card, Night Flight, event rules) only once the transition is over
  const eventUi = look && !cine && cineDue !== "in";
  const view = tab === "hive" && hiveView === "garden" ? "garden" : "hive";
  const gardenBadge = s.garden.beds.some((b) => isReady(b) || (canWater(b) && b.water <= 0));

  const main = (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <EventUi.Provider value={eventUi}>
      {/* status bar icons follow what is under them: light on the Midnight theme, a night scene or the transition / intro clip, dark on classic cream */}
      <StatusBar style={isNight() || !!cine || (darkScene && tab === "hive") ? "light" : "dark"} />
      {tab === "hive" ? (
        <SceneBg source={sceneBg(view, day, night)} />
      ) : null}
      <TopPad.Provider value={padTop}>
      <BottomPad.Provider value={tabH + Math.max(insets.bottom, 8) + 16}>
      <View style={{ flex: 1 }}>
        {tab === "hive" ? (
          <View style={{ flex: 1 }}>
          {hiveView === "garden" ? (
            <GardenScreen s={s} now={now} night={darkScene} onPlant={act.plant} onWater={act.water} onWaterAll={act.waterAll} onHarvest={act.harvest}
              onUnlockBed={act.unlockBed} onIntroDone={act.gardenIntroDone}
              onToggleDeco={(id) => act.simple((c) => toggleDeco(c, id))} onShop={() => { setLootSeg("shop"); setTab("loot"); }} />
          ) : (
          <HiveScreen
            s={s} now={now} night={darkScene}
            onCollect={act.collect} onComb={act.comb} onUpgrade={act.upgrade} cheer={cheer}
            onToggleDeco={(id) => act.simple((c) => toggleDeco(c, id))} onShop={() => { setLootSeg("shop"); setTab("loot"); }}
            banner={showNotifPrompt ? (
              <View style={[styles.banner, shadow]}>
                <Image source={ART.clock} style={{ width: 26, height: 26, tintColor: C.honeyDeep }} />
                <View style={{ flex: 1 }}>
                  <Txt v="h3">{t("prompt.title")}</Txt>
                  <Txt v="small" color={C.dim}>{t("prompt.sub")}</Txt>
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                    <GameButton small title={t("prompt.on")} color="green" onPress={() => act.notifications(true)} style={{ flex: 1 }} />
                    <GameButton small title={t("prompt.later")} color="white" onPress={act.dismissNotifPrompt} style={{ flex: 1 }} />
                  </View>
                </View>
              </View>
            ) : <TrickBanner s={s} now={now} onTreat={act.treat} />}
          />
          )}
          </View>
        ) : tab === "puzzle" ? (
          <PuzzleScreen s={s} now={now} onPlay={act.play} onBuyBooster={(bid) => act.simple((c) => shopBuyBooster(c, bid))} onClaimTrack={act.track} onFlight={act.flight} onCocoa={(COCOA_LIVE && cocoaOpen(s, now)) || DEV ? () => setCocoa(true) : undefined} />
        ) : tab === "bees" ? (
          <BeesScreen s={s} onSkin={(bee, k) => act.simple((c) => setSkin(c, bee, k))} onAssemble={(bee) => act.simple((c) => bee === WINTER_BEE ? assembleWinterBee(c, Date.now()) : assembleNightBee(c, Date.now()))} onUnlock={act.unlock} onLevelUp={act.levelUp} onRename={act.rename} onGarden={() => { setTab("hive"); setHiveView("garden"); }} />
        ) : tab === "loot" ? (
          <LootScreen key={lootSeg} initialSeg={lootSeg} s={s} now={now}
            onOpenBox={(k) => setBoxOpen(k)}
            onClaimWeekly={act.weekly}
            onBuyFreeze={() => act.simple((c) => buyFreeze(c, Date.now()))}
            onPlayWeekend={() => act.play("weekend")}
            onAssemble={() => act.simple((c) => assembleNightBee(c, Date.now()))}
            onBuyItem={(id) => act.simple((c) => shopBuyItem(c, id))}
            onBuyBooster={(bid) => act.simple((c) => shopBuyBooster(c, bid))}
            onBuyFragment={() => act.simple((c) => shopBuyFragment(c))}
            onToggleDeco={(id) => act.simple((c) => toggleDeco(c, id))}
            onWinterBuy={(what) => act.simple((c) => what.startsWith("seed:") ? buyWinterSeed(c, what.slice(5), Date.now())
              : what === "wax" || what === "gold" ? buyWinterComb(c, what, Date.now()) : buyWinterFragment(c, what === "fragPollen" ? "pollen" : "jelly", Date.now()))}
          />
        ) : (
          <TasksScreen s={s} now={now} onAdvent={() => setShowAdvent(true)} onClaimNy={() => act.simple((c) => claimNySteps(c, Date.now()))} onClaimTrack={act.track} onClaimWeekly={act.weekly} onBuyFreeze={() => act.simple((c) => buyFreeze(c, Date.now()))} onClaimLogin={act.login} onClaimTask={act.task} onClaimBonus={act.bonus} />
        )}
      </View>
      </BottomPad.Provider>
      </TopPad.Provider>

      {/* top bar: one currency bar + gear, floating over the scene like the tab bar */}
      <View style={[styles.top, { paddingTop: insets.top + 8 }]} onLayout={(e) => setTopH(Math.round(e.nativeEvent.layout.height))} pointerEvents="box-none">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }} pointerEvents="box-none">
          <View style={styles.cur}>
            <Pill icon={ART.honey} value={hold.honey ?? s.honey} bump={bump.honey} label={t("c.honey")} onLayoutIcon={(r) => { if (r) honeyIcon.current = r; }} />
            <Pill icon={ART.nectar} value={hold.nectar ?? s.nectar} bump={bump.nectar} label={t("c.nectar")} color={K.fg("#B03A68")} onLayoutIcon={(r) => { if (r) nectarIcon.current = r; }} />
            <Pill icon={ART.jelly} value={hold.jelly ?? s.jelly} bump={bump.jelly} label={t("c.jelly")} color={K.fg("#7B52C2")} onLayoutIcon={(r) => { if (r) jellyIcon.current = r; }} />
            <Pill icon={ART.pollen} value={s.loot.pollen} label={t("c.pollen")} color={K.fg("#B07A10")} />
            <Pill icon={ART.fragment} value={s.loot.fragments} label={t("c.fragments")} color={K.fg("#5B5FC7")} />
          </View>
          <Press onPress={() => { setSettingsPage("main"); setShowSettings(true); }} style={styles.gear} accessibilityRole="button" accessibilityLabel={updater.available ? `${t("c.settings")} · ${t("up.badge")}` : t("c.settings")}>
            <Image source={ART.gear} style={{ width: 22, height: 22, tintColor: C.brown }} />
            {updater.available ? <View style={[styles.badge, { top: -1, right: -1 }]} /> : null}
          </Press>
        </View>
        {(
          <View style={[styles.seg, tab !== "hive" && { opacity: 0 }]} accessibilityRole="tablist" pointerEvents={tab === "hive" ? "auto" : "none"}
            accessibilityElementsHidden={tab !== "hive"} importantForAccessibility={tab === "hive" ? "auto" : "no-hide-descendants"} aria-hidden={tab !== "hive"}
            onLayout={(e) => setSegH(Math.round(e.nativeEvent.layout.height) + 14)}>
            {(["hive", "garden"] as const).map((v) => (
              <Press key={v} onPress={() => setHiveView(v)} style={[styles.segBtn, hiveView === v && styles.segOn]} scaleTo={0.96}
                accessibilityRole="tab" accessibilityLabel={t(v === "hive" ? "seg.combs" : "seg.garden")} accessibilityState={{ selected: hiveView === v }}>
                <Image source={v === "hive" ? ART.tabHive : ART.seed} style={{ width: 18, height: 18, tintColor: hiveView === v ? "#fff" : "#C49A62" }} />
                <Text style={[F.black, { fontSize: 14, color: hiveView === v ? "#fff" : "#A07A4C" }]}>{t(v === "hive" ? "seg.combs" : "seg.garden")}</Text>
                {v === "garden" && (gardenBadge || !s.settings.gardenIntroDone) ? <View style={[styles.badge, { top: 4, right: 10 }]} /> : null}
              </Press>
            ))}
          </View>
        )}
      </View>

      {/* tab bar */}
      <View onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (Math.abs(h - tabH) > 1) setTabH(h); }} style={[styles.tabs, { position: "absolute", left: 0, right: 0, bottom: Math.max(insets.bottom, 8) }]}>
        {TABS.map((t) => {
          const on = tab === t.id;
          const badge = t.id === "loot" ? s.loot.boxes.wood + s.loot.boxes.wax + s.loot.boxes.gold > 0 || (!s.week.chest && s.week.tasks >= 15) : t.id === "tasks" ? tasksReady || canClaimLogin(s, now) : t.id === "puzzle" ? !s.daily.results[todayOf(s, now)]?.stars : t.id === "hive" ? (s.hive.stored >= 1 && s.hive.stored >= 0.999 * capOf(s)) || gardenBadge : false;
          return (
            <Press key={t.id} onPress={() => setTab(t.id)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: on }} scaleTo={0.9}>
              <View style={styles.tabIcon}>
                <TabIcon id={t.id} on={on} />
                {badge ? <View style={styles.badge} /> : null}
              </View>
              <Text style={[F.xbold, { fontSize: 11, color: on ? "#5A3200" : "#B08C5E", marginTop: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t.label}</Text>
            </Press>
          );
        })}
      </View>

      <Tutorial visible={showTutorial && s.settings.langPicked} onDone={act.tutorialDone} />
      <LoginModal visible={showLogin && !cine && !showTutorial && !showWhatsNew && s.settings.langPicked} index={loginIdx} reward={loginReward(loginIdx, nextLoginCycle(s))} streak={s.login.lastDay === todayOf(s, now) - 1 ? s.login.streak : 0}
        onClaim={act.login} onClose={() => setShowLogin(false)} />
      <AdventSheet visible={showAdvent && !showLogin && !cine && !showTutorial && !game} s={s} now={now} onClose={() => setShowAdvent(false)}
        onWindow={(n) => { const r = openAdvent(s, n, Date.now()); if (!r) return null; commit(r.state); hSuccess(); return r.reward; }}
        onPlay={() => setTab("puzzle")} />
      <SettingsModal
        visible={showSettings}
        startPage={settingsPage}
        s={s}
        notifBlocked={notifBlocked}
        updater={updater}
        onSet={act.setSetting}
        dev={DEV}
        onReplayCine={() => { setShowSettings(false); setTimeout(() => { videoFailed.current = false; setCine({ dir: eventOn ? "in" : "out", key: Date.now(), look: !eventOn, replay: true, phase: firstPhase(eventOn ? "in" : "out") }); }, 350); }}
        onLang={act.lang}
        onNotifications={act.notifications}
        onTutorial={() => { setShowSettings(false); setTimeout(() => setShowTutorial(true), 250); }}
        onWhatsNew={() => { setShowSettings(false); setTimeout(() => setShowWhatsNew(true), 250); }}
        onReset={act.reset}
        onInvite={() => { inviteFriend().catch(() => {}); }}
        onClose={() => setShowSettings(false)}
        getCode={() => encodeSave(sRef.current ?? s)}
        onImport={act.importCode}
      />
      <WhatsNew visible={showWhatsNew && !cine} version={APP_VERSION} onClose={act.whatsNewDone} />
      {!s.settings.langPicked ? (
        <LanguagePicker initial={s.settings.lang !== "en" ? s.settings.lang : telegramLanguage() ?? "en"} suggested={telegramLanguage()} onDone={act.pickLang} />
      ) : null}
      <JackCarved id={jack} onClose={() => setJack(null)} />
      <EventIntro visible={eventIntroDue(s, now) && !cine && !cineDue && s.settings.langPicked && s.settings.tutorialDone && !showTutorial && !showWhatsNew && !showLogin}
        daysLeft={eventView(s, now)?.daysLeft ?? 0}
        onClose={() => act.simple((c) => eventIntroSeen(c, Date.now()))}
        onGo={() => { act.simple((c) => eventIntroSeen(c, Date.now())); setTab("puzzle"); }} />
      {boxOpen ? (
        <BoxOpen key={boxOpen} kind={boxOpen} left={s.loot.boxes[boxOpen]} bees={s.bees} skins={s.beeSkins}
          onOpen={() => act.openBox(boxOpen)} onOpenAll={() => act.openAll(boxOpen)} onClose={() => setBoxOpen(null)} />
      ) : null}
      </EventUi.Provider>
    </View>
  );
  // the root remounts on a language / tile set / theme change; a running transition always gets a fresh one, so even with
  // the classic theme (same key) the old backdrops stay on the frozen layer and crossfade
  const liveKey = `${s.settings.lang}-${seasonalTiles(s.settings.tiles, night, winterOn)}-${themeKey}-${cine?.phase === "run" ? cine.key : lastCine.current}`;
  if (cine?.phase === "run") lastCine.current = cine.key;
  live.current = { key: liveKey, el: main };
  const old = cine?.phase === "run" && cine.from && cine.from.key !== liveKey ? cine.from : null;
  return (
    <View style={{ flex: 1 }}>
      {/* layers are keyed siblings of one parent and the same component, so the old one keeps its views when it becomes the
          frozen top layer (the same element object: React does not re-render it with the new theme) */}
      <Animated.View key={liveKey} style={StyleSheet.absoluteFill}>{main}</Animated.View>
      {old ? (
        <Animated.View key={old.key} pointerEvents="none" renderToHardwareTextureAndroid shouldRasterizeIOS
          style={[StyleSheet.absoluteFill, { opacity: oldOpacity }]}>{old.el}</Animated.View>
      ) : null}
      {cine?.vid && cine.phase !== "video" ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: INTRO_BG,
          opacity: cine.phase === "run" ? cineP.interpolate({ inputRange: [0, 0.12, 0.3, 0.5].map((x) => x * CINE.fade), outputRange: [1, 0.9, 0.45, 0], extrapolate: "clamp" }) : 1 }]} />
      ) : null}
      {cine?.phase === "run" ? <EventCine key={cine.key} dir={cine.dir} reduced={!!reduced} p={cineP} onDone={() => setCine(null)} /> : null}
      {cine?.phase === "video" ? (
        <IntroVideo muted={!s.settings.sound} bottomInset={insets.bottom}
          onEnd={(played) => { if (!played) videoFailed.current = true; cineP.setValue(0); setCine((c) => (c ? { ...c, phase: "prep", vid: played } : c)); }} />
      ) : null}
    </View>
  );
}
type Layer = { key: string; el: React.ReactElement };

function taskBadge(s: GameState) {
  const ts = currentTasks(s);
  const ready = ts.some((t) => !s.tasks.claimed.includes(t.id) && (s.tasks.progress[t.id] ?? 0) >= t.target);
  return ready || (!s.tasks.bonus && s.tasks.claimed.length >= 3);
}

const styles = themed(() => StyleSheet.create({
  zcard: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginBottom: 6, paddingVertical: 8, paddingLeft: 14, paddingRight: 8, borderRadius: 22, backgroundColor: K.bg("#FFF7E2") },
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 12, paddingBottom: 2 },
  cur: { flex: 1, flexDirection: "row", alignItems: "center", height: 40, paddingHorizontal: 6, gap: 2, borderRadius: 20, backgroundColor: K.bg("#FFFFFF"), ...shadow, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  lvl: { width: 36, height: 36, borderRadius: 12, backgroundColor: C.honeyDeep, alignItems: "center", justifyContent: "center", transform: [{ rotate: "45deg" }], marginRight: 4 },
  gear: { width: 40, height: 40, borderRadius: 20, backgroundColor: K.bg("#fff"), alignItems: "center", justifyContent: "center", ...shadow, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  tabs: { flexDirection: "row", backgroundColor: K.bg("#FFFFFF"), borderRadius: 26, marginHorizontal: 10, padding: 6, gap: 2, ...shadow, shadowOffset: { width: 0, height: 3 }, elevation: 12, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  tab: { flex: 1, alignItems: "center", borderRadius: 20, paddingVertical: 6 },
  tabOn: { backgroundColor: C.honey, ...shadow, elevation: 4 },
  tabIcon: { width: 40, height: 30, alignItems: "center", justifyContent: "center" },
  tabIconOn: { backgroundColor: C.honey },
  badge: { position: "absolute", top: 2, right: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: C.red, borderWidth: 2, borderColor: K.bd("#fff") },
  banner: { flexDirection: "row", gap: 12, backgroundColor: K.bg("#fff"), borderRadius: 22, padding: 14, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  seg: { flexDirection: "row", alignSelf: "center", width: 220, marginTop: 8, marginBottom: 6, backgroundColor: K.bg("#FFFFFF"), borderRadius: 20, padding: 4, gap: 4, ...shadow },
  segBtn: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", height: 36, borderRadius: 14 },
  segOn: { backgroundColor: C.honey },
}));
