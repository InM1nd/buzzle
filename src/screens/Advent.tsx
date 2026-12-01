/** 1.7 winter: the advent calendar (card on the Tasks tab + the 24-window sheet) and the winter shop block. */
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { t, tx } from "../i18n";
import {
  adventOpenWay, adventVisible, GameState, nyView, rewardReady, today, winterBeeHome, winterView,
} from "../logic/game";
import { BeeSprite } from "../ui/BeeSprite";
import { BannerArt } from "./EventTrack";
import { BOOSTERS, BoosterId, BOX_INFO } from "../logic/loot";
import { FLOWER_BY_ID } from "../logic/garden";
import type { Reward } from "../logic/tasks";
import { ADVENT, ADVENT_DAYS, ADVENT_POLLEN, AdventState, adventWindow, decemberDate, FLAKES_PER_FRAGMENT, NY_TRACK, WINTER_FLOWERS, WINTER_FRAGMENTS, WSHOP } from "../logic/winter";
import { GARDEN_ART } from "../ui/beeArt";
import { weekOf } from "../logic/day";
import { ART } from "../ui/art";
import { Bar, Bobbing, Card, CloseBtn, GameButton, Overlay, Press, Txt } from "../ui/components";
import { BOOSTER_ART, boxArt, ItemIcon } from "../ui/lootUi";
import { C, F, isNight, K, shadow, themed } from "../ui/theme";
import { useReduceMotion } from "../ui/EventCine";
import { addBackListener } from "../platform/back";
import { useInsets } from "../platform/insets";
import { hLight, hSuccess } from "../ui/haptics";

const BULBS = ["#E8463C", "#F5B82E", "#3FA65B", "#3D8BE0"];

/** the garland: one bulb per window, lit when opened */
function Garland({ opened, size = 9, off = K.bg("#E6DCC8") }: { opened: number[]; size?: number; off?: string }) {
  return (
    <View style={styles.garland} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: ADVENT_DAYS }, (_, i) => {
        const on = opened.includes(i + 1);
        return <View key={i} style={{ width: size, height: size, borderRadius: size / 2, marginTop: i % 2 ? 4 : 0, backgroundColor: on ? BULBS[i % 4] : off, opacity: on ? 1 : 0.8 }} />;
      })}
    </View>
  );
}

/** snowflakes and the winter-bee fragments (sheet header and the shop) */
function WinterProgress({ s, now }: { s: GameState; now: number }) {
  const w = winterView(s, now);
  if (!w) return null;
  const left = FLAKES_PER_FRAGMENT - (w.flakes % FLAKES_PER_FRAGMENT);
  return (
    <View style={styles.winterRow}>
      <View style={styles.flakes} accessibilityLabel={`${t("win.flakes")}: ${w.flakes}`}>
        <Image source={ART.flake} style={{ width: 26, height: 22 }} resizeMode="contain" />
        <Txt v="h3">{w.flakes}</Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Image source={ART.winterFragment} style={{ width: 18, height: 18 }} />
          <Txt v="tiny" style={F.black} numberOfLines={1}>{t("win.bee", { n: w.frags })}</Txt>
        </View>
        <Bar progress={w.frags / WINTER_FRAGMENTS} height={7} color="#7DB9E8" style={{ marginTop: 4 }} />
        {!winterBeeHome(s) && w.frags < WINTER_FRAGMENTS ? <Txt v="tiny" color={C.dim} numberOfLines={1} style={{ marginTop: 2 }}>{t("win.nextFrag", { n: left })}</Txt> : null}
      </View>
    </View>
  );
}

/** what a gift holds: one picture + name per part (items drawn like the album), the first part is the headline */
type Part = { icon: (size: number) => React.ReactNode; text: string; item?: boolean };
function giftParts(r: Reward): Part[] {
  const img = (src: number) => (z: number) => <Image source={src} style={{ width: z, height: z }} resizeMode="contain" />;
  const out: Part[] = [];
  for (const id of r.items ?? []) out.push({ icon: (z) => <ItemIcon id={id} size={z} />, text: tx(`item.${id}`), item: true });
  for (const k of r.boxes ?? []) out.push({ icon: img(boxArt(k)), text: BOX_INFO[k].name });
  if (r.frags) out.push({ icon: img(ART.winterFragment), text: r.frags > 1 ? `${t("win.frag")} ×${r.frags}` : t("win.frag") });
  for (const [f, n] of Object.entries(r.seeds ?? {})) out.push({ icon: img(ART.seed), text: `${FLOWER_BY_ID[f]?.name ?? f} ×${n}` });
  for (const [b, n] of Object.entries(r.boosters ?? {}) as [BoosterId, number][]) out.push({ icon: img(BOOSTER_ART[b]), text: `${BOOSTERS[b].name} ×${n}` });
  if (r.jelly) out.push({ icon: img(ART.jelly), text: t("drop.jelly", { n: r.jelly }) });
  if (r.pollen) out.push({ icon: img(ART.pollen), text: t("ls.pollenN", { n: r.pollen }) });
  return out;
}
/** headline (two costumes read as one gift: "hat + scarf") and the rest as a detail line */
function giftText(r: Reward): { title: string; detail: string } {
  const p = giftParts(r);
  const head = p.length > 1 && p[0].item && p[1].item ? 2 : 1;
  return { title: p.slice(0, head).map((x) => x.text).join(" + "), detail: p.slice(head).map((x) => x.text).join(", ") };
}

/** Tasks tab card (December): the garland and today's window */
export function AdventCard({ s, now, onOpen }: { s: GameState; now: number; onOpen: () => void }) {
  const w = winterView(s, now);
  if (!w || !adventVisible(s, now)) return null;
  const day = today(s, now);
  const dec = Math.min(ADVENT_DAYS, new Date(day * 86400000).getUTCDate());
  const todayOpen = w.advent.includes(dec);
  const missed = Array.from({ length: dec }, (_, i) => i + 1).filter((n) => adventWindow(w, n, day) === "catchup").length;
  const line = w.advent.length >= ADVENT_DAYS ? t("adv.allOpen")
    : !todayOpen && adventWindow(w, dec, day) === "today" ? t("adv.sub")
    : missed ? t("adv.catchUpLeft", { n: missed }) : dec < ADVENT_DAYS ? t("adv.doneToday", { n: dec + 1 }) : t("adv.sub");
  const due = adventWindow(w, dec, day) === "today";
  return (
    // a night card over Codex's banner (snowy honeycomb alcoves with lanterns, right-aligned), like the New Year track card
    <View style={[styles.nyCard, shadow, due && { borderColor: "#8BE7A0" }]}>
      <BannerArt style={styles.nyBanner} source={ART.adventBanner} fx={1} fy={0.6} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {due ? <Bobbing amp={3}><Image source={ART.adventClosed} style={styles.cardArt} resizeMode="contain" /></Bobbing>
          : <Image source={ART.adventOpen} style={styles.cardArt} resizeMode="contain" />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="h2" color="#fff" numberOfLines={1}>{t("adv.title")}</Txt>
          <Txt v="tiny" color="#CFE3FF" numberOfLines={2}>{line}</Txt>
        </View>
        <Txt v="h3" color="#FFC56B">{t("adv.count", { n: w.advent.length })}</Txt>
      </View>
      <Garland opened={w.advent} off="rgba(255,255,255,0.25)" />
      <GameButton small title={due ? t("adv.openToday", { n: dec }) : t("adv.show")} color={due ? "green" : "white"} onPress={onOpen}
        label={t("adv.label", { n: w.advent.length })} />
    </View>
  );
}

// ---------------------------------------------------------------- the calendar screen (design/art/winter-advent-hatches-v5)
const ADV = {
  hatch: require("../../assets/art/winter/advent/hatch.webp"),
  frame: require("../../assets/art/winter/advent/frame.webp"),
  giftClosed: require("../../assets/art/winter/advent/gift_closed.webp"),
  giftBase: require("../../assets/art/winter/advent/gift_base.webp"),
  giftLid: require("../../assets/art/winter/advent/gift_lid.webp"),
  sparkles: require("../../assets/art/winter/advent/sparkles.webp"),
  bgDay: require("../../assets/art/winter/advent/hive_day.webp"),
  bgNight: require("../../assets/art/winter/advent/hive_night.webp"),
  star: require("../../assets/art/winter/advent/star.webp"),
  glow: require("../../assets/art/winter/advent/glow.webp"),
  rays: require("../../assets/art/winter/advent/rays.webp"),
};
const HATCH_AR = 349 / 400;
const INK = "#4A2C12", MUTED = "#785F49";

type Look = "claimed" | "missed" | "available" | "future";
const lookOf = (st: AdventState): Look => (st === "open" ? "claimed" : st === "catchup" ? "missed" : st === "today" ? "available" : "future");
const TONE: Record<Look, { bg: string; fg: string; bd: string }> = {
  claimed: { bg: "#EDF2E4", fg: "#315D3B", bd: "#EDF2E4" },
  missed: { bg: "#F1E7F5", fg: "#684382", bd: "#F1E7F5" },
  available: { bg: "#FFE6A9", fg: "#563618", bd: "#D49A43" },
  future: { bg: "#F6EAD4", fg: "#705538", bd: "#F6EAD4" },
};
const MARK: Record<Look, string> = { claimed: "✓", missed: "↻", available: "✦", future: "" };
const stateLabel = (l: Look) => t(l === "claimed" ? "adv.stOpen" : l === "missed" ? "adv.stMissed" : l === "available" ? "adv.stToday" : "adv.stFuture");

/** the padlock: its own layer, exactly in the middle of the door */
function Lock({ z }: { z: number }) {
  const h = (z * 16) / 15, bw = z > 18 ? 2.5 : 2, kw = z > 18 ? 4 : 3, kh = z > 18 ? 5 : 4;
  const shape = (c: string, dy: number) => (
    <View style={{ position: "absolute", left: 0, top: dy, width: z, height: h }}>
      <View style={{ position: "absolute", left: z * 0.2, right: z * 0.2, top: 0, height: h * 0.61, borderWidth: bw, borderBottomWidth: 0, borderColor: c, borderTopLeftRadius: z * 0.6, borderTopRightRadius: z * 0.6 }} />
      <View style={{ position: "absolute", left: 0, right: 0, top: h * 0.39, bottom: 0, borderRadius: 2.5, backgroundColor: c }} />
    </View>
  );
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: "50%", top: "50%", width: z, height: h, marginLeft: -z / 2, marginTop: -h / 2 }}>
      {shape("#F8DFAB", 1)}
      {shape("#805024", 0)}
      <View style={{ position: "absolute", left: (z - kw) / 2, top: h * 0.39 + (h * 0.61 - kh) / 2, width: kw, height: kh, borderRadius: kw / 2, backgroundColor: "#FFDDA0" }} />
    </View>
  );
}

function Door({ w, locked }: { w: number; locked?: boolean }) {
  return (
    <View style={{ width: w, height: w * HATCH_AR }}>
      <Image source={ADV.hatch} style={{ width: w, height: w * HATCH_AR, opacity: locked ? 0.59 : 1 }} resizeMode="contain" />
      {locked ? <Lock z={w >= 60 ? 21 : 15} /> : null}
    </View>
  );
}

/** one window of the grid: a small cell, or a full-width row for 6, 12, 18 and 24 */
function DayTile({ n, st, cell, wide, onPress, hl }: { n: number; st: AdventState; cell: number; wide?: boolean; onPress: () => void; hl: Animated.Value }) {
  const l = lookOf(st), tone = TONE[l];
  const glow = l === "missed" ? { transform: [{ scale: hl.interpolate({ inputRange: [0, 1], outputRange: [1, wide ? 1.025 : 1.07] }) }] } : null;
  const final = n === ADVENT_DAYS && l === "future";
  const mark = MARK[l] ? <Txt style={[F.black, wide ? ui.markWide : ui.mark, { color: tone.fg }]}>{MARK[l]}</Txt> : null;
  const label = `${t("adv.window", { n })}, ${stateLabel(l)}`;
  if (!wide) {
    const art = l === "claimed" ? giftParts(ADVENT[n - 1])[0]?.icon(Math.min(41, cell - 8)) : <Door w={Math.min(47, cell - 8)} locked={l === "future"} />;
    return (
      <Animated.View style={glow}>
        <Press onPress={onPress} scaleTo={0.96} haptic={false} accessibilityRole="button" accessibilityLabel={label}
          style={[ui.day, { width: cell, backgroundColor: tone.bg, borderColor: l === "missed" ? "#A77BC4" : tone.bd }]}>
          <Txt style={[F.black, ui.dayNum, { color: tone.fg }]}>{n}</Txt>
          {mark}
          <View style={{ height: 41, justifyContent: "center", alignItems: "center" }}>{art}</View>
        </Press>
      </Animated.View>
    );
  }
  const heading = l === "claimed" ? giftText(ADVENT[n - 1]).title : l === "available" ? t("adv.dayGift") : n === ADVENT_DAYS ? t("adv.last") : t("adv.gift");
  const art = l === "claimed" ? <View style={{ width: 70, height: 62, alignItems: "center", justifyContent: "center" }}>{giftParts(ADVENT[n - 1])[0]?.icon(58)}</View>
    : final ? (
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3 }}>
        <Door w={64} locked />
        <Image source={ADV.giftClosed} style={{ width: 43, height: 46 }} resizeMode="contain" />
      </View>
    ) : <Door w={70} locked={l === "future"} />;
  return (
    <Animated.View style={glow}>
    <Press onPress={onPress} scaleTo={0.98} haptic={false} accessibilityRole="button" accessibilityLabel={label}
      style={[ui.feat, { backgroundColor: tone.bg, borderColor: l === "missed" ? "#A77BC4" : tone.bd },
        l === "claimed" && { backgroundColor: "#E8EFDA", borderColor: "#D4DFBF" },
        l === "future" && { backgroundColor: "#F4EAD8", borderColor: "#EADCC2" },
        l === "available" && { minHeight: 88, backgroundColor: "#FFE6A3" },
        final && { minHeight: 86, backgroundColor: "#F4E4D4", borderColor: "#E9D5BD", paddingRight: 16 }]}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Txt style={[F.black, { fontSize: 12, lineHeight: 15, color: final ? "#77503D" : tone.fg }]}>{t("adv.date", { n })}</Txt>
        <Txt numberOfLines={2} style={[F.black, { fontSize: l === "available" ? 20 : 16, lineHeight: l === "available" ? 24 : 20, color: final ? "#77503D" : tone.fg }]}>{heading}</Txt>
      </View>
      {art}
      {final ? null : mark}
    </Press>
    </Animated.View>
  );
}

/**
 * The window opening, one clock (ms) and every layer a pure function of it, sampled for the native driver:
 * 1. The door peeks (warm light leaks out), then swings wide around its brass hinge pin (pure matrix pivot, no slab artifacts).
 * 2. Once open, the gift box (composed from gift_base + gift_lid from frame 0, so there is zero angle/position jump) emerges
 *    from the glowing hollow to center stage while the doorway softly recedes into the background.
 * 3. The gift wiggles, its lid rattles and squashes down, then pops cleanly upward as rays, sparkles and the reward rise out
 *    of the open box mouth. A tap skips straight to the end.
 */
const T_END = 2360, T_POP = 1580, T_STEP = 20;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const prog = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const eOut = (x: number) => 1 - (1 - x) ** 3;
const eInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const back = (x: number, k = 1.7) => 1 + (k + 1) * (x - 1) ** 3 + k * (x - 1) ** 2;
function track(clock: Animated.Value, f: (t: number) => number, unit = "") {
  const inputRange: number[] = [], out: number[] = [];
  for (let t = 0; t <= T_END; t += T_STEP) { inputRange.push(t); out.push(Math.round(f(t) * 1000) / 1000); }
  return clock.interpolate({ inputRange, outputRange: unit ? out.map((v) => `${v}${unit}`) : out, extrapolate: "clamp" });
}

/** the hollow behind the door: a flat-top hexagon from a bar and two squashed diamonds (no clip-path in RN) */
function Recess({ w, h }: { w: number; h: number }) {
  const side = h / Math.SQRT2, kx = (0.48 * w) / h, c = "#3E1C10";
  const diamond = (cx: number) => (
    <View style={{ position: "absolute", left: cx - side / 2, top: (h - side) / 2, width: side, height: side, backgroundColor: c, transform: [{ scaleX: kx }, { rotate: "45deg" }] }} />
  );
  return (
    <View pointerEvents="none" style={{ width: w, height: h }}>
      <View style={{ position: "absolute", left: w * 0.24, width: w * 0.52, top: 0, height: h, backgroundColor: c }} />
      {diamond(w * 0.24)}
      {diamond(w * 0.76)}
    </View>
  );
}

function Scene({ w, h, r, run, closed, locked, reduced, onDone }: {
  w: number; h: number; r: Reward; run: number; closed?: boolean; locked?: boolean; reduced: boolean; onDone?: () => void;
}) {
  const k = useRef(new Animated.Value(closed || reduced ? T_END : 0)).current;
  const spin = useRef(new Animated.Value(0)).current, bob = useRef(new Animated.Value(0)).current;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const finished = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    timers.current.forEach(clearTimeout);
    doneRef.current?.();
  };
  useEffect(() => {
    if (closed) return;
    finished.current = false;
    if (reduced) { k.setValue(T_END); finish(); return; }
    k.setValue(0);
    const a = Animated.timing(k, { toValue: T_END, duration: T_END, easing: Easing.linear, useNativeDriver: true });
    a.start(({ finished: f }) => { if (f) finish(); });
    timers.current = [setTimeout(hLight, 280), setTimeout(hSuccess, T_POP)];
    const loops = [
      Animated.loop(Animated.timing(spin, { toValue: 1, duration: 16000, easing: Easing.linear, useNativeDriver: true })),
      Animated.loop(Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])),
    ];
    loops.forEach((l) => l.start());
    return () => { a.stop(); loops.forEach((l) => l.stop()); timers.current.forEach(clearTimeout); };
  }, [run, reduced, closed]); // eslint-disable-line react-hooks/exhaustive-deps
  const skip = () => { if (finished.current) return; k.stopAnimation(); k.setValue(T_END); finish(); };

  const cw = closed ? 125 : Math.min(w * 0.68, 212), frameH = (cw * 390) / 460, chH = frameH, top = closed ? 16 : 8;
  const dw = cw * 0.84, dh = chH * 0.87, rw = cw * 0.72, rh = chH * 0.75;
  // pivot around the brass hinge pin (13% from the door's left edge); perspective first so the far edge shrinks
  const hingeShift = dw / 2 - dw * 0.13;
  // #76: the door is a slab, not a card: darker copies behind its face slide out towards the hinge side as it turns
  // (by the slab thickness × sin of the angle), so a solid wooden edge shows while it swings
  const SLAB = 14, thick = dw * 0.11;
  // edge shades from the face colour (front) to the dark back
  const EDGE = Array.from({ length: SLAB }, (_, i) => {
    const f = i / (SLAB - 1), c = (a: number, b: number) => Math.round(a + (b - a) * f).toString(16).padStart(2, "0");
    return `#${c(0xe0, 0x6a)}${c(0xa1, 0x3c)}${c(0x3a, 0x10)}`;
  });
  const door = (deg?: (t: number) => number, shade?: Animated.AnimatedInterpolation<number>) => {
    const box = { position: "absolute" as const, left: (cw - dw) / 2, top: (chH - dh) / 2, width: dw, height: dh };
    const rot = deg ? [{ perspective: 560 }, { translateX: -hingeShift }, { rotateY: track(k, deg, "deg") }, { translateX: hingeShift }] : [];
    const layer = (i: number) => (
      <Animated.View key={i} style={[box, { transform: [{ translateX: track(k, (t) => (thick * (SLAB - i)) / SLAB * Math.sin((-deg!(t) * Math.PI) / 180)) }] }]}>
        <Animated.View style={{ width: dw, height: dh, transform: rot }}>
          <Image source={ADV.hatch} resizeMode="stretch" style={{ width: dw, height: dh, tintColor: EDGE[SLAB - 1 - i] }} />
        </Animated.View>
      </Animated.View>
    );
    return (<>
      {deg ? Array.from({ length: SLAB }, (_, i) => layer(i)) : null}
      <Animated.View style={[box, { transform: rot }]}>
        <Image source={ADV.hatch} style={{ width: dw, height: dh }} resizeMode="stretch" />
        {shade ? <Animated.Image source={ADV.hatch} resizeMode="stretch" style={{ position: "absolute", left: 0, top: 0, width: dw, height: dh, tintColor: "#2A120A", opacity: shade }} /> : null}
        {locked ? <Lock z={21} /> : null}
      </Animated.View>
    </>);
  };
  const chamber = (extra?: React.ReactNode, deg?: (t: number) => number, frame?: object, shade?: Animated.AnimatedInterpolation<number>) => (
    <Animated.View pointerEvents="none" style={[{ position: "absolute", top, left: (w - cw) / 2, width: cw, height: chH }, frame]}>
      <Image source={ADV.frame} style={{ position: "absolute", left: 0, top: 0, width: cw, height: frameH }} resizeMode="contain" />
      <View style={{ position: "absolute", left: (cw - rw) / 2, top: (chH - rh) / 2 }}><Recess w={rw} h={rh} /></View>
      {extra}
      {door(deg, shade)}
    </Animated.View>
  );
  if (closed) return <View style={{ height: h, width: w }}>{chamber()}</View>;

  // gift box geometry (420px art space): gift_base + gift_lid align seamlessly at lidOffset = 53/420 of boxW (zero swap/jump)
  const winY = top + chH * 0.5;
  const boxW = Math.min(w * 0.56, h * 0.56, 162);
  const baseH = (boxW * 335) / 420, lidH = (boxW * 295) / 420;
  const lidOffset = (boxW * 53) / 420;
  const stageH = baseH + lidOffset;
  const stageTop = h - stageH - 6;
  const stageCy = stageTop + stageH * 0.56; // center of the closed box for its arc out of the doorway
  const baseTopInStage = lidOffset;
  const rs = Math.min(boxW * 0.68, 108);
  const yR = Math.max(rs * 0.58 + 4, stageTop + baseTopInStage - rs * 0.24);
  const yFrom = stageTop + baseTopInStage + baseH * 0.22;
  const rays = Math.min(w * 1.05, 330), glow = Math.min(w * 0.92, 290);

  // 1) Door: brief suspense peek (0–260ms), then smooth wide swing (260–820ms) stopping at -74°, so the face and the edge still show (never mirror-flips)
  const doorDeg = (t: number) => (t < 260
    ? -14 * Math.sin(Math.PI * prog(t, 0, 260)) - 4 * prog(t, 0, 260) ** 2
    : -4 - 70 * eOut(prog(t, 260, 820)));
  // doorway softly recedes once the gift has emerged so the reveal stage stays clean
  const recede = (t: number) => eInOut(prog(t, 760, 1180));
  // 2) Gift emerges only after the door is open (660–1120ms), landing smoothly on center stage
  const outX = (t: number) => prog(t, 660, 1120);
  const land = (t: number) => Math.sin(Math.PI * prog(t, 1050, 1220)) * 0.06;
  const wiggle = (t: number) => (t < 1180 || t >= T_POP ? 0 : Math.sin(prog(t, 1180, T_POP) * Math.PI * 5) * 4.5 * (1 - 0.35 * prog(t, 1180, T_POP)));
  // continuous squash-into-stretch envelope across T_POP (zero discontinuity at pop)
  const env = (t: number) => {
    if (t < T_POP) return eInOut(prog(t, 1400, T_POP));
    const u = prog(t, T_POP, 2120);
    return Math.cos(u * Math.PI * 3.5) * Math.exp(-2.1 * u) * (1 - u);
  };
  const boxScale = (t: number) => 0.34 + 0.66 * eOut(outX(t));
  const boxSx = (t: number) => boxScale(t) * (1 + 0.09 * env(t) + land(t));
  const boxSy = (t: number) => boxScale(t) * (1 - 0.11 * env(t) - land(t));
  // 3) Lid rattles before T_POP, then pops upward on a smooth arc and fades out
  const rattle = (t: number) => prog(t, 1180, 1550);
  const lidU = (t: number) => prog(t, T_POP, 2140);
  const lidE = (t: number) => eOut(lidU(t));
  const lidY = (t: number) => (t < T_POP
    ? -Math.abs(Math.sin(rattle(t) * Math.PI * 3)) * 5 * (1 - 0.25 * rattle(t))
    : -1.2 * lidH * lidE(t) + 0.32 * lidH * lidU(t) ** 2);
  const lidX = (t: number) => (t < T_POP ? 0 : -0.3 * boxW * lidE(t));
  const lidRot = (t: number) => (t < T_POP
    ? Math.sin(rattle(t) * Math.PI * 3) * 3.2
    : -28 * lidE(t));
  const riseT = (t: number) => prog(t, T_POP + 50, 2240);
  const parts = giftParts(r);

  // shared gift group transform (kept on both base and lid so reward can layer cleanly BETWEEN base and lid)
  const giftTy = track(k, (t) => (winY - stageCy) * (1 - eOut(outX(t))) - 18 * Math.sin(Math.PI * outX(t)) + 4 * eOut(prog(t, T_POP, 2100)));
  const giftRot = track(k, (t) => -8 * (1 - eOut(outX(t))) + wiggle(t), "deg");
  const giftSx = track(k, boxSx);
  const giftSy = track(k, boxSy);
  const giftOp = track(k, (t) => prog(t, 660, 800));
  const giftTransform = [{ translateY: giftTy }, { rotate: giftRot }, { scaleX: giftSx }, { scaleY: giftSy }];

  return (
    <View style={{ height: h, width: w }}>
      {chamber(
        <Animated.Image source={ADV.glow} style={{
          position: "absolute", left: cw * 0.1, top: chH * 0.05, width: cw * 0.8, height: cw * 0.8,
          opacity: track(k, (t) => (t < 260 ? 0.55 * Math.sin(Math.PI * prog(t, 0, 260)) + 0.2 * prog(t, 0, 260) : 0.2 + 0.8 * eOut(prog(t, 260, 720)))),
        }} />,
        doorDeg,
        {
          opacity: track(k, (t) => 1 - 0.86 * recede(t)),
          transform: [
            { translateY: track(k, (t) => -16 * recede(t)) },
            { scale: track(k, (t) => 1 - 0.18 * recede(t)) },
          ],
        },
        track(k, (t) => 0.38 * eOut(prog(t, 260, 820))),
      )}
      {/* turning rays & golden flash behind the open box and reward */}
      <Animated.Image source={ADV.rays} style={{
        position: "absolute", left: (w - rays) / 2, top: yR - rays / 2, width: rays, height: rays,
        opacity: track(k, (t) => 0.62 * eOut(prog(t, T_POP + 60, 2260))),
        transform: [{ scale: track(k, (t) => 0.45 + 0.55 * back(prog(t, T_POP + 60, 2260), 1.15)) }, { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }],
      }} />
      <Animated.Image source={ADV.glow} style={{
        position: "absolute", left: (w - glow) / 2, top: yR - glow / 2, width: glow, height: glow,
        opacity: track(k, (t) => (t < T_POP ? 0.3 * prog(t, 980, T_POP) : 1 - 0.48 * eOut(prog(t, T_POP, 2100)))),
        transform: [{ scale: track(k, (t) => (t < T_POP ? 0.55 + 0.15 * prog(t, 1180, T_POP) : 0.7 + 0.55 * eOut(prog(t, T_POP, 1920)))) }],
      }} />
      {/* floor shadow under the gift box */}
      <Animated.Image source={ADV.glow} resizeMode="stretch" style={{
        position: "absolute", left: (w - boxW * 1.15) / 2, top: stageTop + stageH - 16, width: boxW * 1.15, height: 26, tintColor: "#0A0306",
        opacity: track(k, (t) => 0.68 * eOut(prog(t, 920, 1160))),
        transform: [{ scaleX: track(k, (t) => 0.45 + 0.55 * eOut(prog(t, 920, 1160)) * (1 + 0.08 * env(t))) }],
      }} />
      {/* gift base (behind the rising reward so the reward pops cleanly out of the box mouth) */}
      <Animated.View pointerEvents="none" style={{
        position: "absolute", left: (w - boxW) / 2, top: stageTop, width: boxW, height: stageH,
        opacity: giftOp, transform: giftTransform,
      }}>
        <Image source={ADV.giftBase} resizeMode="contain" style={{ position: "absolute", left: 0, top: baseTopInStage, width: boxW, height: baseH }} />
      </Animated.View>
      {/* reward icon: rises smoothly from inside the open box mouth to the lit center above it */}
      <Animated.View pointerEvents="none" style={{
        position: "absolute", left: (w - rs) / 2, top: yR - rs / 2, width: rs, height: rs, alignItems: "center", justifyContent: "center",
        opacity: track(k, (t) => prog(t, T_POP + 40, T_POP + 170)),
        transform: [
          { translateY: Animated.add(track(k, (t) => (yFrom - yR) * (1 - eOut(riseT(t)))), bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] })) },
          { scale: track(k, (t) => 0.35 + 0.65 * back(riseT(t), 1.9)) },
        ],
      }}>{parts[0]?.icon(rs)}</Animated.View>
      {/* gift lid (sits seamlessly on the base, rattles, then launches up and fades out) */}
      <Animated.View pointerEvents="none" style={{
        position: "absolute", left: (w - boxW) / 2, top: stageTop, width: boxW, height: stageH,
        opacity: giftOp, transform: giftTransform,
      }}>
        <Animated.Image source={ADV.giftLid} resizeMode="contain" style={{
          position: "absolute", left: 0, top: 0, width: boxW, height: lidH,
          opacity: track(k, (t) => 1 - prog(t, 1860, 2140)),
          transform: [
            { translateX: track(k, lidX) },
            { translateY: track(k, lidY) },
            { rotate: track(k, lidRot, "deg") },
          ],
        }} />
      </Animated.View>
      {/* foreground sparkle burst */}
      <Animated.Image source={ADV.sparkles} resizeMode="contain" style={{
        position: "absolute", left: (w - boxW * 1.35) / 2, top: yR - (boxW * 1.35 * 410) / 420 / 2, width: boxW * 1.35, height: (boxW * 1.35 * 410) / 420,
        opacity: track(k, (t) => (t < T_POP ? 0 : prog(t, T_POP, T_POP + 120) * (1 - prog(t, 1920, 2320)))),
        transform: [{ scale: track(k, (t) => 0.55 + 0.72 * eOut(prog(t, T_POP, 2320))) }],
      }} />
      <Pressable onPress={skip} style={StyleSheet.absoluteFill} accessible={false} />
    </View>
  );
}

type DlgMode = "open" | "got" | "missed" | "future" | "soon";
type Dlg = { n: number; mode: DlgMode; run: number; today: boolean } | null;

/** the window modal: the opening for an available window, otherwise what the date holds and how to get it */
function WindowDialog({ d, s, now, onClose, onOpen, onReplay, onPlay }: {
  d: NonNullable<Dlg>; s: GameState; now: number; onClose: () => void; onOpen: (n: number) => void; onReplay: () => void; onPlay: () => void;
}) {
  const { width: W, height: H } = useWindowDimensions();
  const ins = useInsets();
  const reduced = useReduceMotion() ?? false;
  const [shown, setShown] = useState(d.mode !== "open");
  const enter = useRef(new Animated.Value(0)).current;
  const card = useRef(new Animated.Value(d.mode === "open" ? 0 : 1)).current;
  useEffect(() => { Animated.timing(enter, { toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [enter]);
  useEffect(() => {
    if (d.mode !== "open") return;
    if (!shown) return card.setValue(0);
    Animated.spring(card, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }).start();
  }, [shown, d.mode, card]);
  const r = ADVENT[d.n - 1];
  const g = giftText(r);
  const dw = Math.min(W - 24, 370), sw = dw - 32;
  const info = d.mode !== "open";
  const sceneH = d.mode === "open" ? Math.max(208, Math.min(308, H * 0.42)) : 166;
  const res = d.mode === "open" ? (shown ? { title: g.title, detail: g.detail || t("adv.received"), art: true } : { title: d.today ? t("adv.dayGift") : t("adv.gift"), detail: t("adv.opening"), art: false })
    : d.mode === "got" ? { title: g.title, detail: g.detail || t("adv.received"), art: true }
    : d.mode === "missed" ? { title: t("adv.missedOne"), detail: t("adv.catchUp", { n: ADVENT_POLLEN }), art: false }
    : { title: t("adv.closedT"), detail: d.mode === "future" ? t("adv.future", { n: d.n }) : t("adv.soon"), art: false };
  const way = d.mode === "missed" ? adventOpenWay(s, d.n, now) : null;
  const done = (
    <Press onPress={onClose} accessibilityRole="button" accessibilityLabel={t("adv.done")} style={ui.done}>
      <Txt style={[F.black, { fontSize: 15, color: "#493018" }]}>{t("adv.done")}</Txt>
    </Press>
  );
  const replayOk = d.today && (d.mode === "got" || d.mode === "open");
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(32,19,33,0.6)", opacity: enter }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t("c.closeWindow")} />
      </Animated.View>
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", paddingTop: ins.top + 12, paddingBottom: ins.bottom + 12 }]}>
        <Animated.View accessibilityViewIsModal style={[ui.dlg, { width: dw, maxHeight: H - ins.top - ins.bottom - 24, opacity: enter, transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }, info && { backgroundColor: "#362738" }]}>
          {info ? null : (<>
            <Image source={ADV.bgNight} style={StyleSheet.absoluteFill} resizeMode="cover" />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(39,28,46,0.72)" }]} />
          </>)}
          <ScrollView bounces={false} contentContainerStyle={{ padding: 16, paddingTop: 19 }}>
            <View style={{ paddingHorizontal: 43, paddingBottom: 4, alignItems: "center" }}>
              <Txt style={[F.black, { fontSize: 11, lineHeight: 14, color: "#F8DCA0" }]}>{t("adv.date", { n: d.n })}</Txt>
              <Txt center style={[F.black, { fontSize: 24, lineHeight: 28, marginTop: 4, color: "#FFF2DB" }]}>{t("adv.window", { n: d.n })}</Txt>
            </View>
            {d.mode === "got" ? <View style={{ height: 16 }} />
              : <Scene key={d.mode} w={sw} h={sceneH} r={r} run={d.run} closed={info} locked={d.mode === "future"} reduced={reduced} onDone={() => setShown(true)} />}
            <Animated.View style={[ui.result, { opacity: card, transform: [{ translateY: card.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }, { scale: card.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }]} accessibilityLiveRegion="polite">
              {res.art ? <View style={{ width: 47, height: 42, alignItems: "center", justifyContent: "center" }}>{giftParts(r)[0]?.icon(42)}</View> : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt style={[F.black, { fontSize: 16, lineHeight: 20, color: "#FFF2DB" }]}>{res.title}</Txt>
                <Txt style={[F.xbold, { fontSize: 12, lineHeight: 16, marginTop: 2, color: "#F2D9C7" }]}>{res.detail}</Txt>
              </View>
            </Animated.View>
            <View style={{ marginTop: 12, gap: 8 }}>
              {d.mode !== "missed" ? done : way === "credit" ? (
                <GameButton title={t("adv.byRound")} color="green" onPress={() => onOpen(d.n)} label={t("adv.byRound")} />
              ) : (<>
                <GameButton title={t("adv.byPollen", { n: ADVENT_POLLEN })} icon={ART.pollen} color={way === "pollen" ? "green" : "white"} disabled={way !== "pollen"}
                  onPress={() => onOpen(d.n)} label={t("adv.byPollen", { n: ADVENT_POLLEN })} />
                <GameButton title={t("adv.playFirst")} color="honey" onPress={onPlay} label={t("adv.playFirst")} />
              </>)}
              {replayOk ? (
                <Press onPress={onReplay} disabled={!shown} accessibilityRole="button" accessibilityLabel={t("adv.replay")} style={[ui.replay, { opacity: shown ? 1 : 0 }]}>
                  <Txt style={[F.xbold, { fontSize: 12, color: "#ECD8DA" }]}>{t("adv.replay")}</Txt>
                </Press>
              ) : null}
            </View>
          </ScrollView>
          <Press onPress={onClose} hitSlop={6} accessibilityRole="button" accessibilityLabel={t("c.close")} style={ui.dlgX}>
            <Image source={ART.close} style={{ width: 16, height: 16, tintColor: "#FFF2D9" }} />
          </Press>
        </Animated.View>
      </View>
    </View>
  );
}

/** the 24 windows; opening goes through onWindow (App commits the state, a window opens once) */
export function AdventSheet({ visible, s, now, onClose, onWindow, onPlay }: {
  visible: boolean; s: GameState; now: number; onClose: () => void; onWindow: (n: number) => Reward | null; onPlay: () => void;
}) {
  const [dlg, setDlg] = useState<Dlg>(null);
  const dlgRef = useRef<Dlg>(null);
  dlgRef.current = dlg;
  const busy = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const { width: W } = useWindowDimensions();
  const ins = useInsets();
  useEffect(() => { busy.current = false; }, [s]);
  // #76: no separate panel for the missed windows: they pulse in the grid when the calendar opens (and on the header chip)
  const reduce = useReduceMotion();
  const hl = useRef(new Animated.Value(0)).current;
  const pulse = () => {
    if (reduce) return;
    hl.setValue(0);
    const one = [Animated.timing(hl, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }), Animated.timing(hl, { toValue: 0, duration: 320, easing: Easing.in(Easing.quad), useNativeDriver: true })];
    Animated.sequence([Animated.delay(450), ...one, ...one]).start();
  };
  useEffect(() => { if (visible) pulse(); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!visible) setDlg(null); }, [visible]);
  useEffect(() => {
    if (!visible) return;
    const sub = addBackListener(() => { if (dlgRef.current) setDlg(null); else closeRef.current(); return true; });
    return () => sub.remove();
  }, [visible]);
  const w = winterView(s, now);
  if (!w || !visible) return null;
  const day = today(s, now);
  const dec = decemberDate(day);
  const close = () => { setDlg(null); onClose(); };
  const open = (n: number) => {
    if (busy.current) return; // a second tap before the new state lands must not open it twice
    busy.current = true;
    const r = onWindow(n);
    if (r) setDlg({ n, mode: "open", run: Date.now(), today: n === dec });
    else busy.current = false;
  };
  const tap = (n: number) => {
    const st = adventWindow(w, n, day);
    if (st === "closed") return;
    const base = { n, run: 0, today: n === dec };
    if (st === "open") return setDlg({ ...base, mode: "got" });
    if (st === "future") return setDlg({ ...base, mode: "future" });
    if (!rewardReady(ADVENT[n - 1])) return setDlg({ ...base, mode: "soon" });
    if (st === "today") return open(n);
    setDlg({ ...base, mode: "missed" });
  };
  const pageW = Math.min(W, 440);
  const cell = (pageW - 20 - 16 - 24) / 5;
  const titleSize = Math.min(27, Math.max(21, pageW * 0.064));
  const missed = Array.from({ length: Math.min(dec - 1, ADVENT_DAYS) }, (_, i) => i + 1).filter((n) => adventWindow(w, n, day) === "catchup");
  const todayLabel = dec > ADVENT_DAYS ? t("adv.until") : w.advent.includes(dec) ? t("adv.todayGot") : t("adv.todayIs", { n: dec });
  const rows: React.ReactNode[] = [];
  for (let start = 1; start <= ADVENT_DAYS; start += 6) {
    rows.push(
      <View key={`w${start}`} style={ui.week}>
        {[0, 1, 2, 3, 4].map((i) => <DayTile key={start + i} n={start + i} st={adventWindow(w, start + i, day)} cell={cell} hl={hl} onPress={() => tap(start + i)} />)}
      </View>,
      <DayTile key={start + 5} n={start + 5} st={adventWindow(w, start + 5, day)} cell={cell} wide hl={hl} onPress={() => tap(start + 5)} />,
    );
  }
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={() => (dlgRef.current ? setDlg(null) : close())}>
      <View style={{ flex: 1, backgroundColor: "#F2E8D7" }}>
        <Image source={isNight() ? ADV.bgNight : ADV.bgDay} style={StyleSheet.absoluteFill} resizeMode="cover" />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(255,241,206,0.28)" }]} />
        <ScrollView contentContainerStyle={{ width: pageW, alignSelf: "center", paddingHorizontal: 10, paddingTop: Math.max(18, ins.top + 10), paddingBottom: ins.bottom + 38 }}>
          <View style={ui.mast}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <Txt accessibilityRole="header" style={[F.black, { flex: 1, fontSize: titleSize, lineHeight: titleSize * 1.15, color: INK }]}>{t("adv.title")}</Txt>
              <Image source={ADV.star} style={{ width: 31, height: 31 }} resizeMode="contain" />
              <Press onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("c.close")} style={ui.x}>
                <Image source={ART.close} style={{ width: 14, height: 14, tintColor: MUTED }} />
              </Press>
            </View>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10, marginTop: 10 }}>
              <Txt style={[F.black, ui.small, { color: MUTED }]}>{t("adv.dates")}</Txt>
              <Txt style={[F.black, ui.small, { color: "#855221" }]}>{t("adv.opened", { n: w.advent.length })}</Txt>
            </View>
            <View style={ui.bar} accessibilityLabel={t("adv.label", { n: w.advent.length })}>
              <View style={[ui.barFill, { width: `${(w.advent.length / ADVENT_DAYS) * 100}%` }]} />
            </View>
            {missed.length ? (
              <Press onPress={pulse} scaleTo={0.98} haptic={false} accessibilityRole="button" accessibilityLabel={t("adv.catchUpLeft", { n: missed.length })} style={ui.missChip}>
                <Txt style={[F.black, { fontSize: 15, lineHeight: 18, color: "#684382" }]}>↻</Txt>
                <Txt style={[F.black, { flexShrink: 1, fontSize: 12, lineHeight: 15, color: "#684382" }]}>{t("adv.catchUpLeft", { n: missed.length })}</Txt>
              </Press>
            ) : null}
          </View>
          <View style={ui.cal}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 7, paddingHorizontal: 6, paddingTop: 2, paddingBottom: 10 }}>
              <Txt style={[F.black, { fontSize: 21, lineHeight: 25, color: INK }]}>{t("adv.month")}</Txt>
              <Txt numberOfLines={1} style={[F.black, { flexShrink: 1, fontSize: 10.5, lineHeight: 13, color: "#785631", textAlign: "right" }]}>{todayLabel}</Txt>
            </View>
            <View style={{ gap: 7 }}>{rows}</View>
          </View>
        </ScrollView>
        {dlg ? (
          <WindowDialog key={`${dlg.n}-${dlg.mode}-${dlg.run}`} d={dlg} s={s} now={now} onClose={() => setDlg(null)} onOpen={open}
            onReplay={() => setDlg({ ...dlg, mode: "open", run: Date.now() })} onPlay={() => { close(); onPlay(); }} />
        ) : null}
      </View>
    </Modal>
  );
}

const ui = StyleSheet.create({
  mast: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 15, borderRadius: 20, backgroundColor: "#FFF8E8", ...shadow, shadowOpacity: 0.09 },
  x: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#F6E7CB", alignItems: "center", justifyContent: "center" },
  small: { fontSize: 12, lineHeight: 15 },
  bar: { height: 7, borderRadius: 9, marginTop: 8, backgroundColor: "#EFDFBF", overflow: "hidden" },
  barFill: { height: 7, borderRadius: 9, backgroundColor: "#F0A83A" },
  missChip: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 10, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 12, backgroundColor: "#F1E7F5" },
  cal: { marginTop: 15, paddingTop: 13, paddingHorizontal: 8, paddingBottom: 12, borderRadius: 20, backgroundColor: "#FFF9EB", ...shadow, shadowOpacity: 0.14 },
  week: { flexDirection: "row", gap: 6 },
  day: { minHeight: 76, paddingTop: 6, paddingHorizontal: 2, paddingBottom: 8, borderWidth: 1, borderRadius: 10, alignItems: "center", justifyContent: "flex-end", overflow: "hidden" },
  dayNum: { position: "absolute", top: 6, left: 7, fontSize: 13, lineHeight: 16 },
  mark: { position: "absolute", top: 5, right: 6, fontSize: 11, lineHeight: 14 },
  markWide: { position: "absolute", top: 9, right: 12, fontSize: 13, lineHeight: 16 },
  feat: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 7, paddingLeft: 14, paddingRight: 32, borderWidth: 1, borderRadius: 13 },
  dlg: { borderRadius: 23, borderWidth: 1, borderColor: "#765842", overflow: "hidden", backgroundColor: "#291C2E" },
  dlgX: { position: "absolute", top: 10, right: 10, width: 44, height: 44, borderRadius: 11, borderWidth: 1, borderColor: "rgba(255,255,255,0.28)", backgroundColor: "#392735", alignItems: "center", justifyContent: "center" },
  result: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 65, paddingVertical: 9, paddingHorizontal: 11, borderRadius: 13, backgroundColor: "#392A42" },
  done: { minHeight: 44, borderRadius: 13, backgroundColor: "#FFC474", alignItems: "center", justifyContent: "center" },
  replay: { minHeight: 44, alignSelf: "center", paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
});

/** one reward as a small picture + a short line (track rows) */
function RewardMini({ r }: { r: Reward }) {
  if (r.bee) return (<View style={styles.mini}><BeeSprite id={r.bee} size={44} flap={false} /><Txt v="small" style={F.black} numberOfLines={1}>{tx(`bee.${r.bee}.name`)}</Txt></View>);
  const img = (r.boxes?.length ? boxArt(r.boxes[0]) : r.seeds ? ART.seed : r.boosters ? BOOSTER_ART[Object.keys(r.boosters)[0] as BoosterId] : r.pollen ? ART.pollen : ART.jelly);
  const text = r.boxes?.length ? `${BOX_INFO[r.boxes[0]].name}${r.boxes.length > 1 ? ` ×${r.boxes.length}` : ""}`
    : r.seeds ? Object.entries(r.seeds).map(([f, n]) => `${FLOWER_BY_ID[f]?.name ?? f} ×${n}`).join(", ")
    : r.boosters ? (Object.entries(r.boosters) as [BoosterId, number][]).map(([b, n]) => `${BOOSTERS[b].name} ×${n}`).join(", ")
    : r.pollen ? `+${r.pollen}` : `+${r.jelly ?? 0}`;
  return (<View style={styles.mini}><Image source={img} style={{ width: 36, height: 36 }} resizeMode="contain" /><Txt v="small" style={F.black} numberOfLines={2}>{text}</Txt></View>);
}

/** Tasks tab card (25 Dec – 10 Jan): the New Year track */
export function NyCard({ s, now, onClaim }: { s: GameState; now: number; onClaim: () => void }) {
  const [open, setOpen] = useState(false);
  const v = nyView(s, now);
  if (!v) return null;
  const next = NY_TRACK[v.w.nyClaimed];
  const prevAt = v.w.nyClaimed > 0 ? NY_TRACK[v.w.nyClaimed - 1].at : 0;
  const progress = next ? Math.min(1, (v.points - prevAt) / (next.at - prevAt)) : 1;
  return (
    // a night card over Codex's banner (Ginger by the fir tree, right-aligned), like the Pumpkin Night card: light text on the calm left; Ginger is in the art, so no sprite
    <View style={[styles.nyCard, shadow, v.claimable > 0 && { borderColor: "#8BE7A0" }]}>
      <BannerArt style={styles.nyBanner} source={ART.nyBanner} fx={1} fy={0.6} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="h2" color="#fff" numberOfLines={1}>{t("ny.title")}</Txt>
          <Txt v="tiny" color="#CFE3FF" numberOfLines={2}>{v.running ? t("ny.sub") : t("ny.ended")}</Txt>
        </View>
        <View style={styles.nyFlakes}><Image source={ART.flake} style={{ width: 24, height: 20 }} resizeMode="contain" /><Txt v="h3" color="#fff">{v.points}</Txt></View>
      </View>
      <Bar progress={progress} height={9} color="#7DB9E8" track="rgba(255,255,255,0.18)" />
      <Txt v="tiny" color={v.claimable ? "#8BE7A0" : "#FFE2A3"}>{v.claimable ? t("ny.ready") : next ? t("ny.next", { n: next.at - v.points }) : t("ny.done")}</Txt>
      <GameButton small title={v.claimable ? t("ny.claimN", { n: v.claimable }) : t("ny.open")} color={v.claimable ? "green" : "white"}
        onPress={() => (v.claimable ? onClaim() : setOpen(true))} label={t("ny.title")} />
      <Overlay visible={open} onClose={() => setOpen(false)}>
        <CloseBtn onPress={() => setOpen(false)} />
        <Txt v="h2" style={{ paddingRight: 44 }}>{t("ny.title")}</Txt>
        {v.w.advent.length >= ADVENT_DAYS ? <Txt v="tiny" color={C.greenDark} style={{ marginTop: 2 }}>{t("ny.advent")}</Txt> : null}
        <View style={{ gap: 6, marginTop: 10 }}>
          {NY_TRACK.map((st, i) => {
            const done = i < v.w.nyClaimed, reached = v.points >= st.at;
            return (
              <View key={i} style={[styles.step, done && { opacity: 0.55 }, reached && !done && styles.stepReady]}>
                <View style={styles.stepAt}><Image source={ART.flake} style={{ width: 16, height: 14 }} resizeMode="contain" /><Txt v="tiny" style={F.black}>{st.at}</Txt></View>
                <View style={{ flex: 1, minWidth: 0 }}><RewardMini r={st.reward} /></View>
                {done ? <Image source={ART.check} style={{ width: 22, height: 22 }} /> : reached ? <Txt v="tiny" color={C.greenDark} style={F.black}>✓</Txt> : null}
              </View>
            );
          })}
        </View>
      </Overlay>
    </View>
  );
}

export type WinterBuy = "fragPollen" | "fragJelly" | "wax" | "gold" | `seed:${string}`;
/** the winter block at the top of the shop (1 Dec – 28 Feb) */
export function WinterShop({ s, now, onBuy }: { s: GameState; now: number; onBuy: (what: WinterBuy) => boolean }) {
  const w = winterView(s, now);
  if (!w) return null;
  const day = today(s, now);
  const fragsDone = winterBeeHome(s) || w.frags >= WINTER_FRAGMENTS;
  const CUR = [ART.pollen, ART.jelly, ART.nectar];
  const Row = ({ icon, title, price, cur, ok, what, done }: { icon: number; title: string; price: number; cur: number; ok: boolean; what: WinterBuy; done?: string }) => (
    <View style={styles.shopRow}>
      <Image source={icon} style={{ width: 40, height: 40 }} resizeMode="contain" />
      <Txt v="small" style={[F.black, { flex: 1 }]} numberOfLines={2}>{title}</Txt>
      {done ? <Txt v="tiny" color={C.green} style={F.black}>{done}</Txt> : (
        <GameButton small title={`${price}`} icon={CUR[cur]} color={ok ? "green" : "white"} disabled={!ok}
          onPress={() => onBuy(what)} label={`${title}: ${price}`} style={{ minWidth: 0, width: 72 }} />
      )}
    </View>
  );
  return (
    <Card style={{ marginBottom: 10, gap: 8, borderWidth: 2, borderColor: "#BFE0F7" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Image source={ART.flake} style={{ width: 30, height: 26 }} resizeMode="contain" />
        <View style={{ flex: 1 }}>
          <Txt v="h3">{t("wsh.title")}</Txt>
          <Txt v="tiny" color={C.dim}>{t("wsh.sub")}</Txt>
        </View>
      </View>
      <WinterProgress s={s} now={now} />
      <Row icon={ART.winterFragment} title={t("win.frag")} price={WSHOP.fragPollen} cur={0} ok={!fragsDone && s.loot.pollen >= WSHOP.fragPollen} what="fragPollen" done={fragsDone ? t("wsh.full") : undefined} />
      {!fragsDone ? <Row icon={ART.winterFragment} title={t("win.frag")} price={WSHOP.fragJelly} cur={1} ok={s.jelly >= WSHOP.fragJelly} what="fragJelly" /> : null}
      <Row icon={boxArt("wax")} title={t("wsh.wax")} price={WSHOP.waxJelly} cur={1} ok={s.jelly >= WSHOP.waxJelly && w.waxDay !== day} what="wax" done={w.waxDay === day ? t("wsh.bought") : undefined} />
      {WINTER_FLOWERS.map((f) => (
        <Row key={f} icon={GARDEN_ART[`${f}_bloom`]} title={t("wsh.seed", { name: FLOWER_BY_ID[f].name })} price={WSHOP.seedNectar} cur={2} ok={s.nectar >= WSHOP.seedNectar} what={`seed:${f}`} />
      ))}
      <Row icon={boxArt("gold")} title={t("wsh.gold")} price={WSHOP.goldJelly} cur={1} ok={s.jelly >= WSHOP.goldJelly && w.goldWeek !== weekOf(day)} what="gold" done={w.goldWeek === weekOf(day) ? t("wsh.bought") : undefined} />
    </Card>
  );
}

const styles = themed(() => StyleSheet.create({
  garland: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 2, marginVertical: 4 },
  cardArt: { width: 52, height: 58 },
  winterRow: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 8, padding: 8, borderRadius: 14, backgroundColor: K.bg("#EEF6FC") },
  nyCard: { gap: 8, backgroundColor: "#16234A", borderRadius: 24, padding: 16, borderWidth: 2, borderColor: "#2C3D78", overflow: "hidden" },
  nyBanner: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, opacity: 0.7 },
  nyFlakes: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: "rgba(22,35,74,0.75)" },
  flakes: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: K.bg("#fff") },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 4 },
  win: { width: 64, height: 70, alignItems: "center", justifyContent: "center" },
  winToday: { borderRadius: 18, backgroundColor: K.bg("#FFF1C9") },
  num: { position: "absolute", bottom: 2, minWidth: 22, paddingHorizontal: 4, borderRadius: 11, alignItems: "center", backgroundColor: K.bg("#FFF8EA"), borderWidth: 1.5, borderColor: K.bd("#E9D3A8") },
  numToday: { backgroundColor: C.green, borderColor: C.green },
  numOpen: { opacity: 0.7 },
  check: { position: "absolute", top: 4, right: 6, width: 20, height: 20 },
  panel: { alignItems: "center", paddingTop: 6 },
  giftRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 8, borderRadius: 14, backgroundColor: K.bg("#FFF6E3") },
  shopRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  mini: { flexDirection: "row", alignItems: "center", gap: 8 },
  step: { flexDirection: "row", alignItems: "center", gap: 10, padding: 6, borderRadius: 12, backgroundColor: K.bg("#F6F1E6") },
  stepReady: { backgroundColor: K.bg("#E4F6E9"), borderWidth: 1.5, borderColor: "#9ED7AE" },
  stepAt: { width: 46, flexDirection: "row", alignItems: "center", gap: 3 },
}));
