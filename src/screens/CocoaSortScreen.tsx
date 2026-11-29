/**
 * v1.7 winter mini-game «Какао-сорт» (Water Sort with drinks), look C «Лавка Жужи» from
 * design/concepts/minigames/cocoa-sort/ui-options-v3. Rules and levels live in src/logic/cocoaSort.ts.
 * Mugs and drinks are plain Views (no canvas / Skia): layers are stacked boxes clipped by the glass. A pour lifts a copy of
 * the mug over the target, tilts it, drains the top block while the target fills, then puts it back; the liquid inside the
 * tilted mug is counter-rotated so its surface stays level. Progress (the current level) lives in the game save (GameState.cocoa).
 * Art: assets/art/cocoa (interface C): the glass is an image drawn over the liquid, the liquid box comes from vessel_layout.json.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { t, tx } from "../i18n";
import { Board, CAP, Cup, TRAY, complete, isWon, levelAt, pour, shape, stars, twists } from "../logic/cocoaSort";
import { addBackListener } from "../platform/back";
import { useInsets } from "../platform/insets";
import { ART } from "../ui/art";
import { Mascot } from "../ui/BeeSprite";
import { GameButton, Overlay, Press, Stars, Txt } from "../ui/components";
import { useReduceMotion } from "../ui/EventCine";
import { hError, hLight, hSuccess } from "../ui/haptics";
import { C, F, isNight, K, shadow, themed } from "../ui/theme";

/* eslint-disable @typescript-eslint/no-require-imports */
const BG = require("../../assets/art/cocoa/background_cafe_winter.webp");
const MUG = require("../../assets/art/cocoa/mug_glass.webp");
const SHELF = require("../../assets/art/cocoa/shelf_wood.webp");
const UNDO = require("../../assets/art/cocoa/icon_undo.webp");
const ADD = require("../../assets/art/cocoa/icon_add_mug.webp");
/** side light over the drink (scripts/cocoa_liquid_light.py): dark at the walls, a highlight at 30 % */
const LIGHT = require("../../assets/art/cocoa/liquid_light.webp");
/** a finished drink gets its topping (cocoa, sbiten, mint tea, berry morse, honey milk; the two extra drinks have none) */
const TOPPER = [
  require("../../assets/art/cocoa/topper_marshmallow.webp"), require("../../assets/art/cocoa/topper_cinnamon.webp"),
  require("../../assets/art/cocoa/topper_mint.webp"), require("../../assets/art/cocoa/topper_berries.webp"), require("../../assets/art/cocoa/topper_honeycomb.webp"),
];
/** drink colours (the first five from vessel_layout.json). No glyphs, so the closest pair must still read with
 *  deuteranopia / protanopia: blue tea (was hibiscus #9C2F3C, next to cocoa) keeps the worst pair at ΔE ≈ 21 */
const DRINK = ["#824529", "#F3AA24", "#659E57", "#B94769", "#F4DCA7", "#5FB7E5", "#5B5BB0"];
const FOAM = "#FFFFFF"; // whipped cream: whiter than honey milk, with a grey "?"
const mixHex = (a: string, b: string, w: number) => {
  const c = (h: string, k: number) => parseInt(h.slice(1 + 2 * k, 3 + 2 * k), 16);
  return `#${[0, 1, 2].map((k) => Math.round(c(a, k) + (c(b, k) - c(a, k)) * w).toString(16).padStart(2, "0")).join("")}`;
};
/** the visible drink surface (design/art/cocoa-liquid-v2): lit top, darker rim, a light glint in front; boundaries bend a little */
const paint = (color: number, hidden: boolean) => (hidden ? FOAM : DRINK[color]);
const SURF = { top: (c: string) => mixHex(c, "#FFF1CC", 0.36), rim: (c: string) => mixHex(c, "#2A1208", 0.34), seam: (c: string) => mixHex(c, "#FFF1CC", 0.4) };
const DEPTH = 0.09, BEND = 0.034; // surface half-height and boundary bend, as a share of the drink's width
const UNDOS = 3;
const LIFT = 16; // a picked mug rises this much; the pour starts from there

interface Play { board: Board; par: number; moves: number; undos: number; added: boolean; history: { board: Board; moves: number }[] }
const fresh = (n: number): Play => { const { n: _n, par, colors: _c, ...board } = levelAt(n); return { board, par, moves: 0, undos: UNDOS, added: false, history: [] }; };
/** the first level of each twist explains it once */
const TWIST_CARD = { orders: "cs.newOrders", recipes: "cs.newRecipe", foam: "cs.newFoam", ice: "cs.newIce", oneEmpty: "cs.newOneEmpty" } as const;
const INTRO: Record<number, string> = {};
{
  const seen = new Set<string>();
  for (let n = 0; n < 120; n++) {
    const tw = twists(shape(n));
    for (const k of Object.keys(TWIST_CARD) as (keyof typeof TWIST_CARD)[]) if (tw[k] && !seen.has(k)) { seen.add(k); INTRO[n] = TWIST_CARD[k]; }
  }
}

/** no legal pour at all (ice may still melt only by pouring, so a frozen board with no pours is stuck too) */
const stuck = (b: Board) => !b.cups.some((_, f) => [TRAY, ...b.cups.keys()].some((to) => pour(b, f, to)));

interface Geo { cw: number; ch: number; pos: { x: number; y: number }[]; shelves: { y: number; x: number; w: number }[]; h: number; w: number; tray: { x: number; y: number } | null }
/** vessel_layout.json (1024 space): liquid box x 234–716, fill 165–898, the mug stands on y 969, topping anchor (473, 142),
 *  rim centre y 111, pour spouts (230 | 714, 114) */
const V = {
  x0: 234 / 1024, x1: 716 / 1024, top: 165 / 1024, bottom: 898 / 1024, foot: 969 / 1024, topX: 473 / 1024, topY: 142 / 1024,
  rimY: 111 / 1024, spL: 230 / 1024, spR: 714 / 1024, spY: 114 / 1024,
};
/** mugs in rows of 3 or 4 on shelves, centred; a mug cell is square (the image has transparent margins).
 *  With orders, Zhuzha's counter (her mug in the middle) is the top row. */
function layout(n: number, W: number, maxH: number, withTray: boolean): Geo {
  const cols = n <= 3 ? n : n <= 6 ? 3 : n === 9 ? 3 : 4;
  const rows = Math.ceil(n / cols) + (withTray ? 1 : 0);
  const r0 = withTray ? 1 : 0;
  const gap = 2;
  let cw = Math.min(124, (W - gap * (cols + 1)) / cols);
  cw = Math.min(cw, maxH / rows - 10);
  const ch = cw, rowH = ch + 10;
  const shelfH = Math.min((W - 16) / 4, ch * 0.42);
  const pos: Geo["pos"] = [], shelves: Geo["shelves"] = [];
  if (withTray) shelves.push({ y: 14 + ch * V.foot - shelfH * 0.35, x: W * 0.22, w: W * 0.56 });
  for (let r = r0; r < rows; r++) {
    const inRow = Math.min(cols, n - (r - r0) * cols);
    const rowW = inRow * cw + (inRow - 1) * gap;
    const x0 = (W - rowW) / 2;
    for (let c = 0; c < inRow; c++) pos.push({ x: x0 + c * (cw + gap), y: r * rowH + 14 });
    // the plank top (35% of the shelf picture, ui_layout cupBaselineY) under the mugs' foot
    shelves.push({ y: r * rowH + 14 + ch * V.foot - shelfH * 0.35, x: 8, w: W - 16 });
  }
  return { cw, ch, pos, shelves, h: rows * rowH + 14, w: W, tray: withTray ? { x: (W - cw) / 2, y: 14 } : null };
}

/** liquid box inside a mug cell of size w × h (square) */
const inner = (w: number, h: number) => ({ left: w * V.x0, right: w * (1 - V.x1), top: h * V.top, bottom: h * (1 - V.bottom), u: (h * (V.bottom - V.top)) / CAP });

type Num = number | Animated.AnimatedInterpolation<number> | Animated.AnimatedAddition<number>;
/** a flat ellipse (a circle squashed vertically), centred on (cx, cy); size d is the base circle, w × 2h the ellipse */
function Ellipse({ cx, cy, w, h, d, color, opacity }: { cx: Num; cy: Num; w: Num; h: Num; d: number; color: string; opacity?: Num }) {
  const sc = (v: Num) => (typeof v === "number" ? v / d : Animated.multiply(v, 1 / d));
  return (
    <Animated.View pointerEvents="none" style={{
      position: "absolute", left: 0, top: 0, width: d, height: d, borderRadius: d / 2, backgroundColor: color, opacity: opacity ?? 1,
      transform: [{ translateX: typeof cx === "number" ? cx - d / 2 : Animated.add(cx, -d / 2) }, { translateY: typeof cy === "number" ? cy - d / 2 : Animated.add(cy, -d / 2) },
        { scaleX: sc(w) }, { scaleY: typeof h === "number" ? (2 * h) / d : Animated.multiply(h, 2 / d) }],
    }} />
  );
}
/** the free surface of the top drink: rim, lit top, front glint */
function Surface({ cx, cy, w, d, color, opacity }: { cx: Num; cy: Num; w: Num; d: number; color: string; opacity?: Num }) {
  const k = (f: number) => (typeof w === "number" ? w * f : Animated.multiply(w, f));
  const dx = (f: number) => (typeof cx === "number" && typeof w === "number" ? cx + w * f : Animated.add(cx, Animated.multiply(w, f)));
  const dy = (f: number) => (typeof cy === "number" && typeof w === "number" ? cy + w * f : Animated.add(cy, Animated.multiply(w, f)));
  return (<>
    <Ellipse cx={cx} cy={cy} w={w} h={k(DEPTH)} d={d} color={SURF.rim(color)} opacity={opacity} />
    <Ellipse cx={cx} cy={dy(DEPTH * 0.12)} w={k(0.96)} h={k(DEPTH * 0.86)} d={d} color={SURF.top(color)} opacity={opacity} />
    <Ellipse cx={dx(-0.12)} cy={dy(DEPTH * 0.3)} w={k(0.5)} h={k(DEPTH * 0.34)} d={d} color="rgba(255,244,214,0.75)" opacity={opacity} />
  </>);
}

/** the drinks in an upright mug: bands from the bottom, bent seams, side light, the visible surface on top.
 *  `extra` is a block being poured in (animated height) */
function Liquid({ cup, hidden, u, W, extra }: { cup: Cup; hidden: number; u: number; W: number; extra?: { color: number; h: Animated.AnimatedInterpolation<number> | Animated.Value } }) {
  const n = cup.length;
  if (!n && !extra) return null;
  const H = CAP * u, d = W; // the liquid box is W × H; surface y counts from its top
  const y = (k: number) => H - k * u;
  const top = extra ? Animated.subtract(y(n), extra.h) : y(n);
  return (
    <View style={StyleSheet.absoluteFill}>
      {cup.map((c, k) => (
        <View key={k} style={{ position: "absolute", left: 0, right: 0, top: y(k + 1), height: u, backgroundColor: paint(c, k < hidden), alignItems: "center", justifyContent: "center" }}>
          {k < hidden ? <Text style={[F.black, { fontSize: 13, color: "#9A8F86", opacity: 0.85 }]}>?</Text> : null}
        </View>
      ))}
      {extra ? (
        <Animated.View style={{ position: "absolute", left: 0, right: 0, top, height: extra.h, backgroundColor: DRINK[extra.color] }} />
      ) : null}
      {/* seams: the upper drink bulges a little into the lower one, with a light line */}
      {cup.slice(1).map((c, j) => (
        <React.Fragment key={`s${j}`}>
          <Ellipse cx={W / 2} cy={y(j + 1) + 0.8} w={W} h={W * BEND} d={d} color={SURF.seam(paint(cup[j], j < hidden))} />
          <Ellipse cx={W / 2} cy={y(j + 1)} w={W} h={W * BEND} d={d} color={paint(c, j + 1 < hidden)} />
        </React.Fragment>
      ))}
      {extra && n ? <Ellipse cx={W / 2} cy={y(n)} w={W} h={W * BEND} d={d} color={DRINK[extra.color]} opacity={extra.h.interpolate({ inputRange: [0, 2], outputRange: [0, 1], extrapolate: "clamp" })} /> : null}
      <Animated.Image source={LIGHT} resizeMode="stretch" style={{ position: "absolute", left: 0, width: W, top, bottom: 0 }} />
      {n ? <Surface cx={W / 2} cy={y(n)} w={W} d={d} color={paint(cup[n - 1], n - 1 < hidden)} /> : null}
      {extra ? <Surface cx={W / 2} cy={top} w={W} d={d} color={DRINK[extra.color]} opacity={extra.h.interpolate({ inputRange: [0, 2], outputRange: [0, 1], extrapolate: "clamp" })} /> : null}
    </View>
  );
}

/** the glass picture over the liquid; liquid is passed as children, clipped to the liquid box */
function Glass({ w, h, children }: { w: number; h: number; children?: React.ReactNode }) {
  const i = inner(w, h);
  // the clip reaches a little above the liquid box, so a full mug still shows the back of its surface
  const e = (w - i.left - i.right) * DEPTH * 1.3;
  return (
    <View style={{ width: w, height: h }}>
      <View style={{ position: "absolute", left: i.left, right: i.right, top: i.top - e, bottom: i.bottom, overflow: "hidden", borderBottomLeftRadius: w * 0.07, borderBottomRightRadius: w * 0.07 }}>
        <View style={{ position: "absolute", left: 0, right: 0, top: e, bottom: 0 }}>{children}</View>
      </View>
      <Image source={MUG} style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} />
    </View>
  );
}

/** a mug on the shelf. `extra` is a block of drink being poured in (animated height). */
function Mug({ cup, hidden, ice, w, h, selected, extra, onPress, index, shake, want, label }: {
  cup: Cup; hidden: number; ice: number; w: number; h: number; selected: boolean; index: number; shake: number;
  extra?: { color: number; h: Animated.AnimatedInterpolation<number> | Animated.Value }; onPress: () => void;
  /** Zhuzha's mug: the order it waits for, drawn faintly under what's already in */
  want?: Cup; label?: string;
}) {
  const i = inner(w, h);
  const done = complete(cup);
  const lift = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(lift, { toValue: selected ? -LIFT : 0, useNativeDriver: true, speed: 22, bounciness: 7 }).start(); }, [selected, lift]);
  // a drink that just got finished: its topping drops in and the mug hops
  const pop = useRef(new Animated.Value(done ? 1 : 0)).current;
  const wasDone = useRef(done);
  useEffect(() => {
    if (done && !wasDone.current) { pop.setValue(0); Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5, tension: 90 }).start(); }
    if (!done) pop.setValue(0);
    wasDone.current = done;
  }, [done, pop]);
  // that won't fit: a short head shake
  const sx = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!shake) return;
    sx.setValue(0);
    Animated.timing(sx, { toValue: 1, duration: 320, easing: Easing.linear, useNativeDriver: true }).start();
  }, [shake, sx]);
  const shakeX = sx.interpolate({ inputRange: [0, 0.15, 0.35, 0.55, 0.75, 1], outputRange: [0, -6, 5, -4, 2, 0] });
  const hop = pop.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: [0, -10, 0, 0], extrapolate: "clamp" });
  const a11y = cup.length ? cup.map((c, k) => (k < hidden ? t("cs.hidden") : tx(`cs.d${c}`))).join(", ") : t("cs.empty");
  return (
    <Press onPress={onPress} scaleTo={0.97} haptic={false} accessibilityRole="button" accessibilityLabel={label ?? t("cs.mugA11y", { i: index + 1, layers: a11y })} accessibilityState={{ selected }}>
      <Animated.View style={{ transform: [{ translateX: shakeX }, { translateY: Animated.add(lift, hop) }] }}>
        <Glass w={w} h={h}>
          {/* the layers still to pour: the drink's colour in a dashed white frame, readable on day and night backdrops */}
          {want ? want.map((c, k) => (k < cup.length ? null : (
            <View key={`g${k}`} style={{ position: "absolute", left: 2, right: 2, top: (CAP - k - 1) * i.u + 1, height: i.u - 2, borderRadius: 4, backgroundColor: DRINK[c], opacity: 0.62, borderWidth: 1.5, borderStyle: "dashed", borderColor: "#FFFFFF" }} />
          ))) : null}
          <Liquid cup={cup} hidden={hidden} u={i.u} W={w - i.left - i.right} extra={extra} />
          {ice > 0 ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(200,232,255,0.62)", alignItems: "center", justifyContent: "center" }]}>
              <Text style={[F.black, { fontSize: w * 0.26, color: "#2E6E9E" }]}>❄</Text>
              <Text style={[F.black, { fontSize: 15, color: "#2E6E9E" }]}>{ice}</Text>
            </View>
          ) : null}
        </Glass>
        {done ? (
          <Animated.View pointerEvents="none" style={{
            position: "absolute", left: 0, top: 0, width: w, height: h, opacity: pop.interpolate({ inputRange: [0, 0.25], outputRange: [0, 1], extrapolate: "clamp" }),
            transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [-h * 0.3, 0] }) }],
          }}>
            {TOPPER[cup[0]]
              ? <Animated.Image source={TOPPER[cup[0]]} style={{ position: "absolute", left: w * V.topX - w * 0.2, top: h * V.topY - w * 0.3, width: w * 0.4, height: w * 0.4, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }} />
              : <Image source={ART.check} style={{ position: "absolute", top: 0, left: w / 2 - 12, width: 24, height: 24 }} />}
          </Animated.View>
        ) : null}
      </Animated.View>
    </Press>
  );
}

interface Pouring { from: number; to: number; count: number; color: number; before: Board; after: Board }

/** level: the saved current level; onWin: the level was solved with these stars (App credits it and moves the save on);
 *  flakes: snowflakes a solved level pays (shown on the win card) */
export default function CocoaSortScreen({ level, onWin, onExit, flakes }: { level: number; onWin: (level: number, stars: number) => void; onExit: () => void; flakes: (stars: number) => number }) {
  const insets = useInsets();
  const reduce = useReduceMotion();
  const [n, setN] = useState<number | null>(level);
  const [play, setPlay] = useState<Play | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [msg, setMsg] = useState(t("cs.hintPick"));
  const [pouring, setPouring] = useState<Pouring | null>(null);
  const [intro, setIntro] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [shk, setShk] = useState({ i: -1, n: 0 });
  const shakeMug = (i: number) => setShk((v) => ({ i, n: v.n + 1 }));
  const p = useRef(new Animated.Value(0)).current;
  const levelRef = useRef(0);
  levelRef.current = n ?? 0;
  const playRef = useRef<Play | null>(null);
  playRef.current = play;

  useEffect(() => {
    if (n === null) return;
    setPlay(fresh(n)); setSel(null); setMsg(t("cs.hintPick"));
    setIntro(INTRO[n] ?? null);
  }, [n]);

  const leave = useCallback(() => { if (!pouring) onExit(); }, [onExit, pouring]);
  useEffect(() => { const sub = addBackListener(() => { leave(); return true; }); return () => sub.remove(); }, [leave]);

  const board = play?.board;
  const hasOrders = n !== null && shape(n).orders.length > 0;
  const geo = useMemo(() => (board && size.w ? layout(board.cups.length, size.w, size.h, hasOrders) : null), [board, size, hasOrders]);

  const finishPour = useCallback((pr: Pouring) => {
    setPlay((pl) => pl && { ...pl, board: pr.after, moves: pl.moves + 1, history: [...pl.history, { board: pr.before, moves: pl.moves }] });
    setPouring(null);
    if (isWon(pr.after)) {
      hSuccess(); setMsg(t("cs.win"));
      const pl = playRef.current;
      if (pl) onWin(levelRef.current, stars(pl.moves + 1, pl.par));
      return;
    }
    if (stuck(pr.after)) { setMsg(t("cs.stuck")); return; }
    const served = pr.after.orders.length < pr.before.orders.length;
    if (served) hSuccess();
    setMsg(served ? t("cs.served") : t("cs.hintPick"));
  }, [onWin]);

  const choose = (i: number) => {
    if (!play || pouring || isWon(play.board)) return;
    const b = play.board;
    if (i !== TRAY && b.ice[i] > 0) { hError(); shakeMug(i); setMsg(t("cs.hintIce", { n: b.ice[i] })); return; }
    const need = b.orders[0]?.[b.recipe.length];
    if (sel === null) {
      if (i === TRAY) { setMsg(b.orders.length ? t("cs.hintTray", { d: tx(`cs.d${need}`) }) : t("cs.ordersDone")); return; }
      if (!b.cups[i].length) { setMsg(t("cs.hintPick")); return; }
      // a finished drink stays on the shelf, but Zhuzha may still want it
      if (complete(b.cups[i]) && !pour(b, i, TRAY)) { setMsg(t("cs.hintDone")); return; }
      hLight(); setSel(i); setMsg(t("cs.hintTarget")); return;
    }
    if (sel === i) { setSel(null); setMsg(t("cs.hintPick")); return; }
    const m = pour(b, sel, i);
    if (!m && i === TRAY) { hError(); shakeMug(TRAY); setMsg(b.orders.length ? t("cs.hintRecipe", { d: tx(`cs.d${need}`) }) : t("cs.ordersDone")); return; }
    if (!m) {
      // tapping another pourable mug switches the selection
      if (b.cups[i].length && !complete(b.cups[i])) { hLight(); setSel(i); setMsg(t("cs.hintTarget")); return; }
      hError(); shakeMug(i); setMsg(t("cs.hintNo")); return;
    }
    setSel(null); setMsg(t("cs.hintPick"));
    // the board shows the cups as they were while the copy pours; the target's top shows the source's colour block growing
    const pr: Pouring = { from: sel, to: i, count: m.count, color: m.color, before: b, after: m.board };
    if (reduce) { finishPour(pr); return; }
    setPouring(pr);
    p.setValue(0);
    // easing is baked into the pour track (usePourTrack), the clock runs linearly
    Animated.sequence([
      Animated.timing(p, { toValue: 1, duration: 420, easing: Easing.linear, useNativeDriver: false }),
      Animated.timing(p, { toValue: 2, duration: 480 + 170 * m.count, easing: Easing.linear, useNativeDriver: false }),
      Animated.timing(p, { toValue: 3, duration: 380, easing: Easing.linear, useNativeDriver: false }),
    ]).start(() => finishPour(pr));
  };

  const undo = () => {
    if (!play || pouring || !play.undos || !play.history.length) return;
    const last = play.history[play.history.length - 1];
    setPlay({ ...play, board: last.board, moves: last.moves, undos: play.undos - 1, history: play.history.slice(0, -1) });
    setSel(null);
  };
  const addMug = () => {
    if (!play || pouring || play.added || isWon(play.board)) return;
    const b = play.board;
    setPlay({ ...play, added: true, history: [], board: { ...b, cups: [...b.cups, []], hidden: [...b.hidden, 0], ice: [...b.ice, 0] } });
    setSel(null);
  };
  const next = () => { if (n !== null) setN(n + 1); };
  const restart = () => { if (n !== null && !pouring) { setPlay(fresh(n)); setSel(null); setMsg(t("cs.hintPick")); } };

  // the win card waits a moment so the last topping can land
  const wonNow = !!board && isWon(board);
  const [winUp, setWinUp] = useState(false);
  useEffect(() => {
    if (!wonNow || pouring) { setWinUp(false); return; }
    const id = setTimeout(() => setWinUp(true), reduce ? 0 : 800);
    return () => clearTimeout(id);
  }, [wonNow, pouring, reduce]);

  if (n === null || !play || !board) return <View style={{ flex: 1, backgroundColor: "#3B2418" }} />;
  const won = isWon(board);
  const st = stars(play.moves, play.par);

  return (
    <View style={{ flex: 1 }}>
      <Image source={BG} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} resizeMode="cover" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(40,22,14,0.12)" }]} />
      <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12, paddingHorizontal: 12 }}>
        {/* top bar: the same panel as the puzzle (GameScreen): exit · title and level · moves; stars and what keeps them */}
        <View style={ui.hud}>
          <View style={ui.top}>
            <Press onPress={leave} style={ui.iconBtn} accessibilityRole="button" accessibilityLabel={t("game.exit")}>
              <Image source={ART.close} style={{ width: 16, height: 16, tintColor: C.brown }} />
            </Press>
            <View style={{ flex: 1, alignItems: "center" }}>
              <Txt v="tiny" color={C.dim}>{t("cs.title").toUpperCase()}</Txt>
              <Text style={[F.black, { fontSize: 26, lineHeight: 30, color: C.text }]} numberOfLines={1}>{t("cs.level", { n: n + 1 })}</Text>
            </View>
            <View style={ui.moves} accessibilityLabel={t("cs.moves", { n: play.moves })}>
              <Text style={[F.black, { fontSize: 22, lineHeight: 25, color: isNight() ? "#4A2C12" : "#fff" }]}>{play.moves}</Text>
              <Text style={[F.xbold, { fontSize: 9, lineHeight: 11, color: isNight() ? "#4A2C12" : "#fff", opacity: 0.9 }]}>{t("game.movesCaps")}</Text>
            </View>
          </View>
          <View style={ui.starRow}>
            <Stars n={st} size={20} />
            <Txt v="tiny" color={C.dim}>{st > 1 ? t("cs.starsKeep", { s: st, n: play.par + (st === 3 ? 3 : 8) }) : t("cs.starsLast")}</Txt>
          </View>
        </View>

        {/* shelves with mugs */}
        <View style={{ flex: 1, justifyContent: "center" }} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {geo ? (
            <View style={{ height: geo.h }}>
              {geo.shelves.map((s, k) => (
                <Image key={k} source={SHELF} resizeMode="stretch" style={{ position: "absolute", left: s.x, top: s.y, width: s.w, height: Math.min(s.w / 4, geo.ch * 0.42) }} />
              ))}
              {board.cups.map((cup, i) => {
                const pr = pouring;
                const shown = pr ? pr.before : board;
                const full = pr ? pr.count * inner(geo.cw, geo.ch).u : 0;
                // the target's new block grows a moment after the stream starts (same timing as the stream in usePourTrack)
                const extra = pr && pr.to === i ? { color: pr.color, h: p.interpolate({ inputRange: [0, 1.08, 1.95, 3], outputRange: [0, 0, full, full], extrapolate: "clamp" }) } : undefined;
                return (
                  <View key={i} style={{ position: "absolute", left: geo.pos[i].x, top: geo.pos[i].y, opacity: pr && pr.from === i ? 0 : 1 }}>
                    <Mug cup={shown.cups[i]} hidden={shown.hidden[i]} ice={shown.ice[i]} w={geo.cw} h={geo.ch} index={i}
                      selected={sel === i} extra={extra} onPress={() => choose(i)} shake={shk.i === i ? shk.n : 0} />
                  </View>
                );
              })}
              {geo.tray ? (() => {
                const pr = pouring;
                const shown = pr ? pr.before : board;
                const extra = pr && pr.to === TRAY ? { color: pr.color, h: p.interpolate({ inputRange: [0, 1.08, 1.95, 3], outputRange: [0, 0, pr.count * inner(geo.cw, geo.ch).u, pr.count * inner(geo.cw, geo.ch).u], extrapolate: "clamp" }) } : undefined;
                const want = shown.orders[0];
                const ms = Math.min(56, geo.cw * 0.62);
                return (
                  <>
                    <View pointerEvents="none" style={{ position: "absolute", left: geo.tray.x - ms - 4, top: geo.tray.y + geo.ch * 0.5 - ms / 2 }}><Mascot size={ms} /></View>
                    <View style={{ position: "absolute", left: geo.tray.x, top: geo.tray.y }}>
                      <Mug cup={shown.recipe} hidden={0} ice={0} w={geo.cw} h={geo.ch} index={TRAY} selected={false} extra={extra} want={want}
                        onPress={() => choose(TRAY)} shake={shk.i === TRAY ? shk.n : 0}
                        label={want ? t("cs.trayA11y", { want: want.map((c) => tx(`cs.d${c}`)).join(", "), have: shown.recipe.length }) : t("cs.ordersDone")} />
                    </View>
                    <OrderList orders={shown.orders} recipe={shown.recipe} total={shape(n).orders.length} left={geo.tray.x + geo.cw + 4} top={geo.tray.y + geo.ch * 0.2} />
                  </>
                );
              })() : null}
              {pouring ? <Flying pr={pouring} geo={geo} p={p} /> : null}
            </View>
          ) : null}
        </View>

        {/* fixed height: a longer hint must not change the shelf area (its height sizes the mugs) */}
        <View style={{ height: 52, alignItems: "center", justifyContent: "center" }}>
          <View style={ui.chip}><Txt v="small" center numberOfLines={2}>{msg}</Txt></View>
        </View>
        {/* tools: cards like the puzzle's hint card, restart as the small white button (like shuffle) */}
        <View style={ui.dock}>
          <Tool icon={UNDO} title={t("cs.undoT")} sub={t("cs.left", { n: play.undos })} color={K.bg("#E8E2FF")} label={t("cs.undo", { n: play.undos })}
            off={!play.undos || !play.history.length || !!pouring} onPress={undo} />
          <Tool icon={ADD} title={t("cs.addMugT")} sub={t("cs.left", { n: play.added ? 0 : 1 })} color={K.bg("#FFE3B0")} label={t("cs.addMug", { n: play.added ? 0 : 1 })}
            off={play.added || won || !!pouring} onPress={addMug} />
        </View>
        <GameButton small color="white" title={`↻  ${t("cs.restart")}`} onPress={restart} style={{ alignSelf: "center", marginTop: 10 }} />
      </View>

      <Overlay visible={won && !pouring && winUp} dismissable={false} glow>
        <View style={{ alignItems: "center", gap: 10 }}>
          <Mascot size={88} />
          <Txt v="h2" center>{t("cs.win")}</Txt>
          <Stars n={st} size={36} animate />
          <Txt v="small" center>{t("cs.winSub", { n: play.moves })}</Txt>
          {flakes(st) ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Image source={ART.flake} style={{ width: 28, height: 24 }} resizeMode="contain" />
              <Txt v="h2" color="#2E6FA8">+{flakes(st)}</Txt>
            </View>
          ) : null}
          <GameButton title={t("cs.next")} color="green" onPress={next} style={{ alignSelf: "stretch", marginTop: 6 }} />
          <GameButton title={t("cs.restart")} color="white" small onPress={restart} style={{ alignSelf: "stretch" }} />
        </View>
      </Overlay>
      <Overlay visible={!!intro && !won} onClose={() => setIntro(null)}>
        <View style={{ alignItems: "center", gap: 12 }}>
          <Mascot size={72} />
          <Txt v="body" center>{intro ? tx(intro) : ""}</Txt>
          <GameButton title={t("cs.ok")} onPress={() => setIntro(null)} style={{ alignSelf: "stretch" }} />
        </View>
      </Overlay>
    </View>
  );
}

/* ── the pour ──────────────────────────────────────────────────────────────────────────────────────────────────────
 * Everything is a function of the progress q: 0–1 the lifted mug flies over the target on a small arc and starts tilting,
 * 1–2 it pours, 2–3 it flies back. Poses are computed in JS and sampled into keyframes for Animated.
 * The liquid keeps its volume: the surface in the tilted glass is the horizontal line under which the glass box holds the
 * drink (polygon clipping), and while pouring the tilt is the one at which the remaining drink just reaches the lip, so
 * the stream always leaves from the drink's surface. The spout (vessel_layout pourSpoutLeft/Right) stays over the target. */
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const span = (a: number, b: number, q: number) => clamp01((q - a) / (b - a));
const easeIO = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
const rotP = (x: number, y: number, th: number) => ({ x: x * Math.cos(th) - y * Math.sin(th), y: x * Math.sin(th) + y * Math.cos(th) });
type Pt = { x: number; y: number };
/** area of the polygon below the horizontal line y = c (screen y grows down) */
function areaBelow(poly: Pt[], c: number) {
  const out: Pt[] = [];
  poly.forEach((a, k) => {
    const b = poly[(k + 1) % poly.length];
    if (a.y >= c) out.push(a);
    if (a.y >= c !== b.y >= c) out.push({ x: a.x + ((c - a.y) / (b.y - a.y)) * (b.x - a.x), y: c });
  });
  let s = 0;
  out.forEach((a, k) => { const b = out[(k + 1) % out.length]; s += a.x * b.y - b.x * a.y; });
  return Math.abs(s) / 2;
}
const STEPS = 20; // keyframes per phase

function usePourTrack(pr: Pouring, geo: Geo) {
  return useMemo(() => {
    const s = geo.cw; // a mug cell is square
    const src = geo.pos[pr.from], dst = pr.to === TRAY ? geo.tray! : geo.pos[pr.to];
    const i = inner(s, s);
    const hw = (s * (V.x1 - V.x0)) / 2, hh = (CAP * i.u) / 2; // the liquid box, centred on its own centre
    const W = 2 * hw;
    const box = (th: number) => [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => rotP(x, y, th));
    /** the surface (relative to the box centre) under which the tilted box holds `vol` layers */
    const level = (th: number, vol: number) => {
      const poly = box(th), ys = poly.map((q) => q.y), need = vol * i.u * W;
      let lo = Math.min(...ys), hi = Math.max(...ys);
      if (vol <= 0) return hi;
      for (let k = 0; k < 16; k++) { const m = (lo + hi) / 2; if (areaBelow(poly, m) > need) lo = m; else hi = m; }
      return (lo + hi) / 2;
    };
    /** where the horizontal line y crosses the tilted box: left and right x (relative to the box centre) */
    const chord = (th: number, y: number) => {
      const poly = box(th), xs: number[] = [];
      poly.forEach((a, k) => {
        const b = poly[(k + 1) % poly.length];
        if ((a.y - y) * (b.y - y) <= 0 && a.y !== b.y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      });
      return xs.length ? { l: Math.min(...xs), r: Math.max(...xs) } : { l: 0, r: 0 };
    };
    /** the tilt at which `vol` layers just reach the lip on the pouring side */
    const reach = (vol: number, dir: number) => {
      let lo = 0, hi = 1.45;
      for (let k = 0; k < 16; k++) {
        const m = (lo + hi) / 2, th = dir * m;
        if (areaBelow(box(th), rotP(dir * hw, -hh, th).y) > vol * i.u * W) lo = m; else hi = m;
      }
      return (lo + hi) / 2;
    };
    const cup = pr.before.cups[pr.from], keep = cup.length - pr.count;
    const aS = Math.max(0.5, reach(cup.length, -1)), aE = Math.max(aS + 0.15, reach(keep, -1));
    // the spout stays over the target's mouth, a bit above its rim
    const P = { x: dst.x + (s * (V.x0 + V.x1)) / 2, y: dst.y + s * (V.rimY - 0.07) };
    const spout = (dir: number) => ({ x: s * ((dir < 0 ? V.spL : V.spR) - 0.5), y: s * (V.spY - 0.5) });
    const pose = (a: number, dir: number) => { const r = rotP(spout(dir).x, spout(dir).y, dir * a); return { x: P.x - r.x, y: P.y - r.y }; };
    // pour over the left rim (the handle side goes up, the mug hangs right of the target); mirrored when there's no room
    const dir = Math.max(pose(aS, -1).x, pose(aE, -1).x) + s * 0.42 > geo.w ? 1 : -1;
    const a0 = dir < 0 ? aS : Math.max(0.5, reach(cup.length, 1));
    const a1 = Math.min(1.45, Math.max(a0, reach(keep, dir))); // the tilt the pour ends with, where the way back starts
    const rest = { x: src.x + s / 2, y: src.y + s / 2 }, lifted = { x: rest.x, y: rest.y - LIFT };
    const vol = (q: number) => (q <= 1 ? cup.length : q <= 2 ? keep + pr.count * (1 - span(1, 1.9, q)) : keep);
    const tilt = (q: number) => q <= 1 ? a0 * easeIO(span(0.15, 1, q))
      : q <= 2 ? Math.min(1.45, Math.max(a0, reach(vol(q), dir)))
      : a1 * (1 - easeIO(span(2, 2.7, q)));
    const centre = (q: number, a: number) => {
      if (q > 1 && q <= 2) return pose(a, dir);
      const [from, to, e, arc] = q <= 1 ? [lifted, pose(a0, dir), easeIO(q), s * 0.22] : [pose(a1, dir), rest, easeIO(q - 2), s * 0.12];
      return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - arc * Math.sin(Math.PI * e) };
    };
    // the target: its new block grows a moment after the stream starts; surface in board coordinates
    const nTo = pr.to === TRAY ? pr.before.recipe.length : pr.before.cups[pr.to].length;
    const fillAt = (q: number) => pr.count * i.u * span(1.08, 1.95, q);
    const surface = (q: number) => dst.y + s - i.bottom - nTo * i.u - fillAt(q);

    const qs = Array.from({ length: 3 * STEPS + 1 }, (_, k) => k / STEPS);
    const frames = qs.map((q) => {
      const a = tilt(q), th = dir * a, c = centre(q, a), v = vol(q), sf = surface(q);
      const tops = [level(th, v), ...Array.from({ length: keep }, (_, j) => level(th, keep - j))];
      return {
        rot: (th * 180) / Math.PI, x: c.x - rest.x, y: c.y - rest.y,
        // layer tops (relative to the box centre): the poured block, then the kept ones from the top down; and their chords
        tops, chords: tops.map((y) => chord(th, y)), poured: clamp01((v - keep) / 0.12),
        streamTop: P.y + (sf - P.y) * span(1.9, 1.98, q), streamBot: P.y + (sf - P.y) * span(1, 1.08, q), surface: sf,
      };
    });
    const track = (get: (f: (typeof frames)[number]) => number) => ({ inputRange: qs, outputRange: frames.map(get), extrapolate: "clamp" as const });
    const deg = (get: (f: (typeof frames)[number]) => number) => ({ inputRange: qs, outputRange: frames.map((f) => `${get(f)}deg`), extrapolate: "clamp" as const });
    return { s, hw, hh, P, keep, cup, track, deg };
  }, [pr, geo]);
}

/** the lifted copy of the source mug and the stream */
function Flying({ pr, geo, p }: { pr: Pouring; geo: Geo; p: Animated.Value }) {
  const { s, hw, hh, P, keep, cup, track, deg } = usePourTrack(pr, geo);
  const src = geo.pos[pr.from];
  const sw = Math.max(5, s * 0.065);
  const sTop = p.interpolate(track((f) => f.streamTop));
  const sH = p.interpolate(track((f) => Math.max(0, f.streamBot - f.streamTop)));
  const on = p.interpolate({ inputRange: [0, 0.98, 1, 2, 2.02, 3], outputRange: [0, 0, 1, 1, 0, 0], extrapolate: "clamp" });
  const ripple = p.interpolate({ inputRange: [0, 1.08, 1.2, 1.85, 1.98, 3], outputRange: [0, 0, 1, 1, 0, 0], extrapolate: "clamp" });
  // the liquid box inside the counter-rotated frame: its centre sits at (s, s + hh) of the oversized frame
  const top = (k: number) => p.interpolate(track((f) => s + hh + f.tops[k]));
  // surface ellipses: centre and width of each level's chord, in the counter-rotated frame
  const cx = (k: number) => p.interpolate(track((f) => s + hw + (f.chords[k].l + f.chords[k].r) / 2));
  const cw = (k: number) => p.interpolate(track((f) => Math.max(0.01, f.chords[k].r - f.chords[k].l)));
  const D = 4 * hw;
  const colorOf = (c: number) => (c < pr.before.hidden[pr.from] ? FOAM : DRINK[cup[c]]);
  return (
    <>
      <Animated.View pointerEvents="none" style={{ position: "absolute", left: P.x - sw / 2, top: sTop, width: sw, height: sH, borderRadius: sw / 2, backgroundColor: DRINK[pr.color], opacity: on, overflow: "hidden" }}>
        <View style={{ position: "absolute", left: sw * 0.22, top: 0, bottom: 0, width: sw * 0.22, borderRadius: sw, backgroundColor: "rgba(255,255,255,0.4)" }} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={{ position: "absolute", left: P.x - s * 0.17, width: s * 0.34, height: s * 0.07, borderRadius: s, backgroundColor: "rgba(255,255,255,0.4)", opacity: ripple, transform: [{ translateY: p.interpolate(track((f) => f.surface - s * 0.035)) }] }} />
      <Animated.View pointerEvents="none" style={{
        position: "absolute", left: src.x, top: src.y, ...shadow, shadowOpacity: 0.3, shadowRadius: 14,
        transform: [{ translateX: p.interpolate(track((f) => f.x)) }, { translateY: p.interpolate(track((f) => f.y)) }, { rotate: p.interpolate(deg((f) => f.rot)) }],
      }}>
        <Glass w={s} h={s}>
          {/* screen-aligned frame (counter-rotated about the liquid box centre): horizontal bands, each from its top down */}
          <Animated.View style={{ position: "absolute", left: -s, right: -s, top: -s, bottom: -s, transform: [{ rotate: p.interpolate(deg((f) => -f.rot)) }] }}>
            <Animated.View style={{ position: "absolute", left: 0, right: 0, bottom: 0, top: top(0), backgroundColor: DRINK[pr.color] }} />
            {Array.from({ length: keep }, (_, j) => {
              const c = keep - 1 - j; // kept layer index from the bottom
              return <Animated.View key={j} style={{ position: "absolute", left: 0, right: 0, bottom: 0, top: top(j + 1), backgroundColor: colorOf(c) }} />;
            })}
            {/* seams between the kept layers (and under the poured block), on the same horizontal lines */}
            {Array.from({ length: keep }, (_, j) => {
              const k = j + 1, c = keep - 1 - j; // the seam on top of kept layer c
              const upper = k === 1 ? DRINK[pr.color] : colorOf(c + 1);
              const op = k === 1 ? p.interpolate(track((f) => f.poured)) : undefined;
              return (
                <React.Fragment key={`s${j}`}>
                  <Ellipse cx={cx(k)} cy={Animated.add(top(k), 0.8)} w={cw(k)} h={Animated.multiply(cw(k), BEND)} d={D} color={SURF.seam(colorOf(c))} opacity={op} />
                  <Ellipse cx={cx(k)} cy={top(k)} w={cw(k)} h={Animated.multiply(cw(k), BEND)} d={D} color={upper} opacity={op} />
                </React.Fragment>
              );
            })}
            {/* side light, in the mug's own frame, only where there's drink */}
            <Animated.View style={{ position: "absolute", left: 0, right: 0, bottom: 0, top: top(0), overflow: "hidden" }}>
              <Animated.View style={{ position: "absolute", left: 0, width: 2 * hw + 2 * s, height: 2 * hh + 2 * s, top: Animated.multiply(top(0), -1), transform: [{ rotate: p.interpolate(deg((f) => f.rot)) }] }}>
                <Image source={LIGHT} resizeMode="stretch" style={{ position: "absolute", left: s, top: s, width: 2 * hw, height: 2 * hh }} />
              </Animated.View>
            </Animated.View>
            {keep ? <Surface cx={cx(1)} cy={top(1)} w={cw(1)} d={D} color={colorOf(keep - 1)} opacity={p.interpolate(track((f) => 1 - f.poured))} /> : null}
            <Surface cx={cx(0)} cy={top(0)} w={cw(0)} d={D} color={DRINK[pr.color]} opacity={p.interpolate(track((f) => f.poured))} />
          </Animated.View>
        </Glass>
      </Animated.View>
    </>
  );
}

/** Zhuzha's orders beside her mug: "Order 1 / 2" and every order still to come as a small layered column (bottom → top);
 *  the current one shows what's poured already, the rest of it faded */
function OrderList({ orders, recipe, total, left, top }: { orders: Cup[]; recipe: Cup; total: number; left: number; top: number }) {
  return (
    <View pointerEvents="none" style={[ui.chip, { position: "absolute", left, top, paddingHorizontal: 8, paddingVertical: 5, gap: 4, alignItems: "flex-start" }]}>
      <Txt v="tiny" style={{ fontWeight: "900" }} color={orders.length ? C.text : C.greenDark}>{orders.length ? t("cs.orderN", { i: total - orders.length + 1, n: total }) : t("cs.ordersDone")}</Txt>
      {orders.length ? (
        <View style={{ flexDirection: "row", gap: 5, alignItems: "flex-end" }}>
          {orders.slice(0, 3).map((o, j) => (
            <View key={j} style={{ width: j ? 11 : 20, borderRadius: 4, overflow: "hidden", borderWidth: 1.5, borderColor: j ? C.line : C.honeyDeep }}>
              {o.map((c, k) => ({ c, k })).reverse().map(({ c, k }) => (
                <View key={k} style={{ height: j ? 6 : 10, backgroundColor: DRINK[c], opacity: j || k < recipe.length ? 1 : 0.55 }} />
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** a tool card (undo / one more mug), the puzzle's dock card */
function Tool({ icon, title, sub, color, label, off, onPress }: { icon: number; title: string; sub: string; color: string; label: string; off: boolean; onPress: () => void }) {
  return (
    <Press onPress={off ? undefined : onPress} disabled={off} style={[ui.dockCard, off && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }}>
      <View style={[ui.dockIc, { backgroundColor: color }]}><Image source={icon} style={{ width: 26, height: 26, tintColor: C.brown }} /></View>
      <View style={{ flex: 1 }}>
        <Txt v="h3" style={{ fontSize: 14 }} numberOfLines={1}>{title}</Txt>
        <Txt v="tiny" color={C.dim} numberOfLines={1}>{sub}</Txt>
      </View>
    </Press>
  );
}

/** the puzzle's panels and cards (GameScreen styles), themed for the Midnight look */
const ui = themed(() => StyleSheet.create({
  hud: { backgroundColor: K.bg("rgba(255,250,238,0.95)"), borderRadius: 24, padding: 8, paddingBottom: 8, borderWidth: 2, borderColor: K.bd("rgba(255,255,255,0.9)"), ...shadow },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: K.bg("#FFF0D2"), alignItems: "center", justifyContent: "center" },
  moves: { width: 56, height: 48, borderRadius: 16, backgroundColor: C.honeyDeep, alignItems: "center", justifyContent: "center" },
  starRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 6 },
  chip: { backgroundColor: K.bg("#fff"), borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6, maxWidth: "100%", ...shadow, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  dock: { flexDirection: "row", gap: 10 },
  dockCard: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: K.bg("#fff"), borderRadius: 18, borderWidth: 2, borderColor: C.line, paddingHorizontal: 10, paddingVertical: 8, minHeight: 56 },
  dockIc: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" },
}));
