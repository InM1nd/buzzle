/**
 * v1.7 winter mini-game «Какао-сорт» (Water Sort with drinks), look C «Лавка Жужи» from
 * design/concepts/minigames/cocoa-sort/ui-options-v3. Rules and levels live in src/logic/cocoaSort.ts.
 * Mugs and drinks are plain Views (no canvas / Skia): layers are stacked boxes clipped by the glass. A pour lifts a copy of
 * the mug over the target, tilts it, drains the top block while the target fills, then puts it back; the liquid inside the
 * tilted mug is counter-rotated so its surface stays level. Progress (the current level) lives in the game save (GameState.cocoa).
 * Art: assets/art/cocoa (interface C): the glass is an image drawn over the liquid, the liquid box comes from vessel_layout.json.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { t, tx } from "../i18n";
import { Board, CAP, Cup, TRAY, complete, isWon, levelAt, pour, shape, stars, twists } from "../logic/cocoaSort";
import { addBackListener } from "../platform/back";
import { useInsets } from "../platform/insets";
import { ART } from "../ui/art";
import { BeeSprite, Hover, Mascot, useTurn } from "../ui/BeeSprite";
import { GameButton, Overlay, Press, Stars, Txt } from "../ui/components";
import { useReduceMotion } from "../ui/EventCine";
import { USE_NATIVE_DRIVER } from "../ui/anim";
import { hError, hLight, hSuccess } from "../ui/haptics";
import { C, F, isNight, K, shadow, themed } from "../ui/theme";

/* eslint-disable @typescript-eslint/no-require-imports */
const BG = require("../../assets/art/cocoa/background_cafe_winter.webp");
const MUG = require("../../assets/art/cocoa/mug_glass.webp");
const SHELF = require("../../assets/art/cocoa/shelf_wood.webp");
const UNDO = require("../../assets/art/cocoa/icon_undo.webp");
const ADD = require("../../assets/art/cocoa/icon_add_mug.webp");
/** design/art/cocoa-effects-v1 (scripts/import_cocoa_effects.py): steam over a finished drink, honey sparkles when one is done */
const STEAM = require("../../assets/art/cocoa/steam.webp");
const SPARKLES = require("../../assets/art/cocoa/sparkles.webp");
/** #76 (scripts/cocoa_chalk_art.py): a warm light in the middle of the cafe wall with darker edges, so the drinks and the
 *  glass read against the brown backdrop */
const WALL = require("../../assets/art/cocoa/wall_light.webp");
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
const FOAM = "#FFFFFF";
const GLASS_BACK = "rgba(255,246,228,0.42)"; // whipped cream: whiter than honey milk, with a grey "?"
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

interface Geo {
  cw: number; ch: number; pos: { x: number; y: number }[]; shelves: { y: number; x: number; w: number }[]; h: number; w: number;
  /** Zhuzha's counter at the bottom: plank top y, her size and spot, the speech bubble, her mug (ts = its size) */
  counter: { top: number; zs: number; zx: number; zy: number; bubble: { l: number; r: number; t: number; h: number } };
  tray: { x: number; y: number } | null; ts: number;
}
/** vessel_layout.json (1024 space): liquid box x 234–716, fill 165–898, the mug stands on y 969, topping anchor (473, 142),
 *  rim centre y 111, pour spouts (230 | 714, 114) */
const V = {
  x0: 234 / 1024, x1: 716 / 1024, top: 165 / 1024, bottom: 898 / 1024, foot: 969 / 1024, topX: 473 / 1024, topY: 142 / 1024,
  rimY: 111 / 1024, spL: 230 / 1024, spR: 714 / 1024, spY: 114 / 1024,
};
/** Mugs in rows of 3 or 4 on shelves spread over the height; Zhuzha's counter at the bottom (tools on its front, she and
 *  her speech bubble on top, her mug at the right end when the level has orders). A mug cell is square. */
const FRONT = 74; // the counter's wooden front panel with the tools
function layout(n: number, W: number, H: number, withTray: boolean): Geo {
  const gap = 2;
  const ts = Math.max(74, Math.min(100, W * 0.24));
  const top = H - FRONT; // the counter plank
  const shelfArea = top - ts - 10;
  // 3 or 4 a row, whichever gives bigger mugs on this screen (tall phones get 3 rows of 3)
  const fit = (k: number) => Math.min(124, (W - gap * (k + 1)) / k, shelfArea / Math.ceil(n / k) - 12);
  const cols = n <= 3 ? n : n <= 6 || fit(3) >= fit(4) ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const cw = fit(cols);
  const ch = cw;
  const rowH = Math.min(ch + 40, shelfArea / rows);
  const y0 = Math.max(0, (shelfArea - rows * rowH) / 2) + (rowH - ch - 10) / 2;
  const shelfH = Math.min((W - 16) / 4, ch * 0.42);
  const pos: Geo["pos"] = [], shelves: Geo["shelves"] = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, n - r * cols);
    const rowW = inRow * cw + (inRow - 1) * gap;
    const x0 = (W - rowW) / 2;
    const y = y0 + r * rowH;
    for (let c = 0; c < inRow; c++) pos.push({ x: x0 + c * (cw + gap), y });
    // the plank top (35% of the shelf picture, ui_layout cupBaselineY) under the mugs' foot
    shelves.push({ y: y + ch * V.foot - shelfH * 0.35, x: 8, w: W - 16 });
  }
  const zs = Math.round(ts * 0.98);
  const tray = withTray ? { x: W - ts - 2, y: top - ts * V.foot } : null;
  const bl = zs + 10, br = tray ? tray.x - 4 : W - 4;
  return {
    cw, ch, pos, shelves, h: H, w: W, ts, tray,
    counter: { top, zs, zx: 2, zy: top - zs + 4, bubble: { l: bl, r: br, t: top - ts + 2, h: ts - 12 } },
  };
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
function Liquid({ cup, hidden, u, W, extra }: { cup: Cup; hidden: number; u: number; W: number; extra?: Extra }) {
  const n = cup.length;
  if (!n && !extra) return null;
  const H = CAP * u, d = W; // the liquid box is W × H; surface y counts from its top
  const y = (k: number) => H - k * u;
  const top = extra ? Animated.subtract(y(n), extra.h) : y(n);
  const lightH = n * u + (extra?.full ?? 0); // the side light spans the drink, growing with the poured block (scaled, not resized)
  return (
    <View style={StyleSheet.absoluteFill}>
      {cup.map((c, k) => (
        <View key={k} style={{ position: "absolute", left: 0, right: 0, top: y(k + 1), height: u, backgroundColor: paint(c, k < hidden), alignItems: "center", justifyContent: "center" }}>
          {k < hidden ? <Text style={[F.black, { fontSize: 13, color: "#9A8F86", opacity: 0.85 }]}>?</Text> : null}
        </View>
      ))}
      {extra ? (
        <Animated.View style={{ position: "absolute", left: 0, right: 0, top: y(n) - extra.full, height: extra.full, backgroundColor: DRINK[extra.color],
          transformOrigin: "50% 100%", transform: [{ scaleY: Animated.multiply(extra.h, 1 / Math.max(1, extra.full)) }] }} />
      ) : null}
      {/* seams: the upper drink bulges a little into the lower one, with a light line */}
      {cup.slice(1).map((c, j) => (
        <React.Fragment key={`s${j}`}>
          <Ellipse cx={W / 2} cy={y(j + 1) + 0.8} w={W} h={W * BEND} d={d} color={SURF.seam(paint(cup[j], j < hidden))} />
          <Ellipse cx={W / 2} cy={y(j + 1)} w={W} h={W * BEND} d={d} color={paint(c, j + 1 < hidden)} />
        </React.Fragment>
      ))}
      {extra && n ? <Ellipse cx={W / 2} cy={y(n)} w={W} h={W * BEND} d={d} color={DRINK[extra.color]} opacity={extra.h.interpolate({ inputRange: [0, 2], outputRange: [0, 1], extrapolate: "clamp" })} /> : null}
      <Animated.Image source={LIGHT} resizeMode="stretch" style={{ position: "absolute", left: 0, width: W, top: H - lightH, height: lightH,
        transformOrigin: "50% 100%", transform: extra ? [{ scaleY: Animated.multiply(Animated.add(extra.h, n * u), 1 / lightH) }] : [] }} />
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
      {/* #76: the glass has a light inside, so an empty mug and the dark drinks don't sink into the brown wall */}
      <View style={{ position: "absolute", left: i.left, right: i.right, top: i.top - e, bottom: i.bottom, overflow: "hidden", borderBottomLeftRadius: w * 0.07, borderBottomRightRadius: w * 0.07, backgroundColor: GLASS_BACK }}>
        <View style={{ position: "absolute", left: 0, right: 0, top: e, bottom: 0 }}>{children}</View>
      </View>
      <Image source={MUG} style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} />
    </View>
  );
}

/** a mug on the shelf. `extra` is a block of drink being poured in (animated height). */
const Mug = React.memo(function Mug({ cup, hidden, ice, w, h, selected, extra, onPick, index, shake, want, label, burst }: {
  cup: Cup; hidden: number; ice: number; w: number; h: number; selected: boolean; index: number; shake: number;
  extra?: Extra; onPick: (index: number) => void;
  /** Zhuzha's mug: the order it waits for, drawn faintly under what's already in */
  want?: Cup; label?: string;
  /** a counter that, when it changes, sparkles the mug (Zhuzha's mug when an order is served) */
  burst?: number;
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
    if (done && !wasDone.current) spark();
    wasDone.current = done;
  }, [done, pop]);
  // honey sparkles when a drink is done (or an order served)
  const spk = useRef(new Animated.Value(1)).current;
  const [sparking, setSparking] = useState(false);
  const spark = () => {
    setSparking(true); spk.setValue(0);
    Animated.timing(spk, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => setSparking(false));
  };
  const lastBurst = useRef(burst);
  useEffect(() => { if (burst !== lastBurst.current) { lastBurst.current = burst; spark(); } }, [burst]);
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
    <Press onPress={() => onPick(index)} scaleTo={0.97} haptic={false} accessibilityRole="button" accessibilityLabel={label ?? t("cs.mugA11y", { i: index + 1, layers: a11y })} accessibilityState={{ selected }}>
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
        {done ? <Steam w={w} h={h} /> : null}
        {sparking ? <Animated.Image source={SPARKLES} style={{
          position: "absolute", left: 0, top: -h * 0.06, width: w, height: w, // inside the cell: nothing may stick out past the screen edge
          opacity: spk.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
          transform: [{ scale: spk.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.12] }) }],
        }} /> : null}
      </Animated.View>
    </Press>
  );
}, (a, b) => a.cup.join() === b.cup.join() && a.hidden === b.hidden && a.ice === b.ice && a.w === b.w && a.h === b.h && a.selected === b.selected
  && a.extra === b.extra && a.onPick === b.onPick && a.index === b.index && a.shake === b.shake && (a.want ?? []).join() === (b.want ?? []).join()
  && a.label === b.label && a.burst === b.burst);

/** slow steam over a finished drink (still and faint with reduced motion) */
function Steam({ w, h }: { w: number; h: number }) {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 2800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduce, v]);
  const sw = w * 0.5;
  return (
    <Animated.Image source={STEAM} style={{
      position: "absolute", left: w * V.topX - sw / 2, top: h * V.topY - sw * 0.95, width: sw, height: sw,
      opacity: reduce ? 0.45 : v.interpolate({ inputRange: [0, 0.3, 0.75, 1], outputRange: [0, 0.7, 0.45, 0] }),
      transform: [{ translateY: reduce ? 0 : v.interpolate({ inputRange: [0, 1], outputRange: [6, -10] }) }, { scale: reduce ? 1 : v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.08] }) }],
    }} />
  );
}

/** a block of drink being poured into a mug: its colour, its animated height and the height it ends with */
type Extra = { color: number; h: Animated.AnimatedInterpolation<number> | Animated.Value; full: number };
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
  const shakeMug = (i: number) => { setShk((v) => ({ i, n: v.n + 1 })); zhu.current?.sulk(); };
  // Zhuzha over the counter (her own animations, no re-render of the shop): flies to her mug, loops on a win, shakes her head
  const zhu = useRef<ZhuzhaHandle>(null);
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
      hSuccess(); zhu.current?.win(); setMsg(t("cs.win"));
      const pl = playRef.current;
      if (pl) onWin(levelRef.current, stars(pl.moves + 1, pl.par));
      return;
    }
    if (stuck(pr.after)) { setMsg(t("cs.stuck")); return; }
    const served = pr.after.orders.length < pr.before.orders.length;
    if (served) { hSuccess(); zhu.current?.serve(); }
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
      Animated.timing(p, { toValue: 1, duration: 420, easing: Easing.linear, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(p, { toValue: 2, duration: 480 + 170 * m.count, easing: Easing.linear, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(p, { toValue: 3, duration: 380, easing: Easing.linear, useNativeDriver: USE_NATIVE_DRIVER }),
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

  // stable for the memoized mugs: a tap goes to the latest choose(); the poured block is made once per pour
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  const pick = useCallback((i: number) => chooseRef.current(i), []);
  const pourExtra = useMemo<Extra | undefined>(() => {
    if (!pouring || !geo) return undefined;
    const full = pouring.count * (pouring.to === TRAY ? inner(geo.ts, geo.ts) : inner(geo.cw, geo.ch)).u;
    // the target's new block grows a moment after the stream starts (same timing as the stream in usePourTrack)
    return { color: pouring.color, full, h: p.interpolate({ inputRange: [0, 1.08, 1.95, 3], outputRange: [0, 0, full, full], extrapolate: "clamp" }) };
  }, [pouring, geo, p]);

  if (n === null || !play || !board) return <View style={{ flex: 1, backgroundColor: "#3B2418" }} />;
  const won = isWon(board);
  const st = stars(play.moves, play.par);

  return (
    <View style={{ flex: 1 }}>
      <Image source={BG} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} resizeMode="cover" />
      <Image source={WALL} resizeMode="stretch" style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} />
      <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 6, paddingHorizontal: 12 }}>
        {/* top bar: moves on the left, title & level in the middle, exit on the right (matches GameScreen) */}
        <View style={ui.hud}>
          <View style={ui.top}>
            <View style={ui.moves} accessibilityLabel={t("cs.moves", { n: play.moves })}>
              <Text style={[F.black, { fontSize: 22, lineHeight: 25, color: isNight() ? "#4A2C12" : "#fff" }]}>{play.moves}</Text>
              <Text style={[F.xbold, { fontSize: 9, lineHeight: 11, color: isNight() ? "#4A2C12" : "#fff", opacity: 0.9 }]}>{t("game.movesCaps")}</Text>
            </View>
            <View style={{ flex: 1, alignItems: "center" }}>
              <Txt v="tiny" color={C.dim}>{t("cs.title").toUpperCase()}</Txt>
              <Text style={[F.black, { fontSize: 26, lineHeight: 30, color: C.text }]} numberOfLines={1}>{t("cs.level", { n: n + 1 })}</Text>
            </View>
            <View style={ui.topSide}>
              <Press onPress={leave} style={ui.iconBtn} accessibilityRole="button" accessibilityLabel={t("game.exit")}>
                <Image source={ART.close} style={{ width: 16, height: 16, tintColor: C.brown }} />
              </Press>
            </View>
          </View>
          <View style={ui.starRow}>
            <Stars n={st} size={20} />
            <Txt v="tiny" color={C.dim}>{st > 1 ? t("cs.starsKeep", { s: st, n: play.par + (st === 3 ? 3 : 8) }) : t("cs.starsLast")}</Txt>
          </View>
        </View>

        {/* the shop: shelves with mugs over Zhuzha's counter (she talks in the bubble; her mug at the right; tools on the front) */}
        <View style={{ flex: 1, marginTop: 4 }} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {geo ? (
            <View style={StyleSheet.absoluteFill}>
              {geo.shelves.map((s, k) => (
                <Image key={k} source={SHELF} resizeMode="stretch" style={{ position: "absolute", left: s.x, top: s.y, width: s.w, height: Math.min(s.w / 4, geo.ch * 0.42) }} />
              ))}
              {board.cups.map((cup, i) => {
                const pr = pouring;
                const shown = pr ? pr.before : board;
                // the target's new block grows a moment after the stream starts (same timing as the stream in usePourTrack)
                const extra = pr && pr.to === i ? pourExtra : undefined;
                return (
                  <View key={i} style={{ position: "absolute", left: geo.pos[i].x, top: geo.pos[i].y, opacity: pr && pr.from === i ? 0 : 1 }}>
                    <Mug cup={shown.cups[i]} hidden={shown.hidden[i]} ice={shown.ice[i]} w={geo.cw} h={geo.ch} index={i}
                      selected={sel === i} extra={extra} onPick={pick} shake={shk.i === i ? shk.n : 0} />
                  </View>
                );
              })}

              {/* the counter: warm wooden plank and carved cedar front panel matching the cafe */}
              <View style={[ui.counterFront, { top: geo.counter.top, height: FRONT + insets.bottom + 12 }]}>
                <View style={ui.counterShadow} />
                <View style={ui.counterInset} />
              </View>
              <View style={[ui.counterTop, { top: geo.counter.top - 7 }]}>
                <View style={ui.counterHighlight} />
              </View>
              <View style={[ui.bubble, { left: geo.counter.bubble.l, width: geo.counter.bubble.r - geo.counter.bubble.l, top: geo.counter.bubble.t, minHeight: Math.min(54, geo.counter.bubble.h), maxHeight: geo.counter.bubble.h }]}>
                <View style={ui.bubbleTail} />
                <Txt v="small" numberOfLines={3} style={{ fontSize: 13, lineHeight: 17 }}>{msg}</Txt>
              </View>
              {geo.tray ? (() => {
                const pr = pouring;
                const shown = pr ? pr.before : board;
                const extra = pr && pr.to === TRAY ? pourExtra : undefined;
                const want = shown.orders[0];
                const total = shape(n).orders.length;
                return (
                  <>
                    <View style={{ position: "absolute", left: geo.tray.x, top: geo.tray.y }}>
                      <Mug cup={shown.recipe} hidden={0} ice={0} w={geo.ts} h={geo.ts} index={TRAY} selected={false} extra={extra} want={want}
                        onPick={pick} shake={shk.i === TRAY ? shk.n : 0} burst={total - board.orders.length}
                        label={want ? t("cs.trayA11y", { want: want.map((c) => tx(`cs.d${c}`)).join(", "), have: shown.recipe.length }) : t("cs.ordersDone")} />
                    </View>
                    <TrayBadge orders={shown.orders} total={total} x={geo.tray.x + geo.ts / 2} y={geo.tray.y - 4} />
                  </>
                );
              })() : null}
              <Zhuzha ref={zhu} x={geo.counter.zx} y={geo.counter.zy} size={geo.counter.zs} reduce={!!reduce}
                toX={geo.tray ? geo.tray.x + geo.ts / 2 - geo.counter.zs / 2 : null} toY={geo.tray ? geo.tray.y - geo.counter.zs * 0.75 : null} w={geo.w} top={geo.counter.top} />
              <View style={[ui.tools, { top: geo.counter.top + 11 }]}>
                <CafeTool tone="cream" icon={UNDO} badge={play.undos} caption={t("cs.undoT")} label={t("cs.undo", { n: play.undos })} off={!play.undos || !play.history.length || !!pouring} onPress={undo} />
                <CafeTool tone="honey" icon={ADD} badge={play.added ? 0 : 1} caption={t("cs.mugT")} label={t("cs.addMug", { n: play.added ? 0 : 1 })} off={play.added || won || !!pouring} onPress={addMug} />
                <CafeTool tone="cream" glyph="↻" caption={t("cs.againT")} label={t("cs.restart")} off={!!pouring} onPress={restart} />
              </View>
              {pouring ? <Flying pr={pouring} geo={geo} p={p} /> : null}
            </View>
          ) : null}
        </View>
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

/* ── Zhuzha ──────────────────────────────────────────────────────────────────────────────────────────────────────
 * Hovers over the counter with flapping wings and looks around (BeeSprite flap + Hover + useTurn, all native timing).
 * serve(): flies up to her mug, circles over it and comes back; win(): a loop over the shelves; sulk(): shakes her head.
 * Paths are sampled into keyframes (like the pour) and run on the native driver. */
interface ZhuzhaHandle { serve: () => void; win: () => void; sulk: () => void }
const ZN = 40; // keyframes per flight
const Zhuzha = React.memo(forwardRef<ZhuzhaHandle, { x: number; y: number; size: number; toX: number | null; toY: number | null; w: number; top: number; reduce: boolean }>(
  function Zhuzha({ x, y, size, toX, toY, w, top, reduce }, ref) {
    const to = toX === null || toY === null ? null : { x: toX, y: toY };
    const idle = useTurn(!reduce, 5);
    const fly = useRef(new Animated.Value(0)).current;
    const shake = useRef(new Animated.Value(0)).current;
    const [path, setPath] = useState<"serve" | "win">("serve");
    const run = useRef<Animated.CompositeAnimation | null>(null);
    const tracks = useMemo(() => {
      const qs = Array.from({ length: ZN + 1 }, (_, k) => k / ZN);
      const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
      const facing = (pts: { x: number; y: number }[]) => pts.map((p, k) => {
        const dx = pts[Math.min(ZN, k + 1)].x - pts[Math.max(0, k - 1)].x;
        return { ...p, turn: Math.max(-0.95, Math.min(0.95, dx / (size * 0.12))) };
      });
      // serve: out on an arc (0–0.4), a small circle over her mug (0.4–0.7), back (0.7–1)
      const tx = to ? to.x - x : 0, ty = to ? to.y - y : 0;
      const serve = facing(qs.map((q) => {
        if (q <= 0.4) { const e = ease(q / 0.4); return { x: tx * e, y: ty * e - size * 0.5 * Math.sin(Math.PI * e) }; }
        if (q <= 0.7) { const a = ((q - 0.4) / 0.3) * Math.PI * 2; return { x: tx + Math.sin(a) * size * 0.22, y: ty - (1 - Math.cos(a)) * size * 0.12 }; }
        const e = ease((q - 0.7) / 0.3); return { x: tx * (1 - e), y: ty * (1 - e) - size * 0.35 * Math.sin(Math.PI * e) };
      }));
      // win: up to the middle of the shop, a loop over the shelves, back down; never past the screen edges
      const cx = w / 2 - size / 2 - x, rx = Math.min(w / 2 - size * 0.6, size * 1.6), h0 = top * 0.5, ry = top * 0.2;
      const win = facing(qs.map((q) => {
        const e = Math.min(1, Math.sin(Math.PI * q) * 1.6), a = 2 * Math.PI * q;
        const px = e * (cx + rx * Math.sin(a));
        return { x: Math.max(-x, Math.min(w - size - x, px)), y: -e * (h0 + ry * Math.cos(a)) };
      }));
      const tr = (f: { x: number; y: number; turn: number }[], k: "x" | "y" | "turn") => ({ inputRange: qs, outputRange: f.map((p) => p[k]), extrapolate: "clamp" as const });
      return { serve: { x: tr(serve, "x"), y: tr(serve, "y"), turn: tr(serve, "turn") }, win: { x: tr(win, "x"), y: tr(win, "y"), turn: tr(win, "turn") } };
    }, [toX, toY, x, y, size, w, top]); // eslint-disable-line react-hooks/exhaustive-deps
    const go = (kind: "serve" | "win") => {
      if (reduce || (kind === "serve" && !to)) return;
      run.current?.stop();
      setPath(kind); fly.setValue(0);
      run.current = Animated.timing(fly, { toValue: 1, duration: kind === "serve" ? 1500 : 2200, easing: Easing.linear, useNativeDriver: true });
      run.current.start();
    };
    useImperativeHandle(ref, () => ({
      serve: () => go("serve"), win: () => go("win"),
      sulk: () => { shake.setValue(0); Animated.timing(shake, { toValue: 1, duration: 380, easing: Easing.linear, useNativeDriver: true }).start(); },
    }));
    const tk = tracks[path];
    const flying = fly.interpolate({ inputRange: [0, 0.02, 0.98, 1], outputRange: [0, 1, 1, 0] });
    // while flying the flight decides where she faces, otherwise she looks around by herself
    const turn = Animated.add(Animated.multiply(idle, Animated.subtract(1, flying)), Animated.multiply(fly.interpolate(tk.turn), flying));
    return (
      <Animated.View pointerEvents="none" style={{
        position: "absolute", left: x, top: y,
        transform: [{ translateX: Animated.add(fly.interpolate(tk.x), shake.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: [0, -5, 5, -4, 3, 0] })) }, { translateY: fly.interpolate(tk.y) }],
      }}>
        <Hover amp={reduce ? 0 : 4} sway={reduce ? 0 : 3} period={1900}>
          {reduce ? <Mascot size={size} /> : <BeeSprite id="zhuzha" size={size} turn={turn} seed={2} />}
        </Hover>
      </Animated.View>
    );
  }));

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
    const ds = pr.to === TRAY ? geo.ts : s, di = inner(ds, ds); // Zhuzha's mug is drawn at its own size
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
    const P = { x: dst.x + (ds * (V.x0 + V.x1)) / 2, y: dst.y + ds * (V.rimY - 0.07) };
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
    const fillAt = (q: number) => pr.count * di.u * span(1.08, 1.95, q);
    const surface = (q: number) => dst.y + ds - di.bottom - nTo * di.u - fillAt(q);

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
      {/* the stream: a 100 px column moved and stretched (transforms only: the pour runs on the native driver) */}
      <Animated.View pointerEvents="none" style={{ position: "absolute", left: P.x - sw / 2, top: 0, width: sw, height: 100, borderRadius: sw / 2, backgroundColor: DRINK[pr.color], opacity: on, overflow: "hidden",
        transformOrigin: "50% 0%", transform: [{ translateY: sTop }, { scaleY: Animated.multiply(sH, 0.01) }] }}>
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
            <Animated.View style={{ position: "absolute", left: 0, right: 0, top: 0, height: 3 * s, backgroundColor: DRINK[pr.color], transform: [{ translateY: top(0) }] }} />
            {Array.from({ length: keep }, (_, j) => {
              const c = keep - 1 - j; // kept layer index from the bottom
              return <Animated.View key={j} style={{ position: "absolute", left: 0, right: 0, top: 0, height: 3 * s, backgroundColor: colorOf(c), transform: [{ translateY: top(j + 1) }] }} />;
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
            <Animated.View style={{ position: "absolute", left: 0, right: 0, top: 0, height: 3 * s, overflow: "hidden", transform: [{ translateY: top(0) }] }}>
              <Animated.View style={{ position: "absolute", left: 0, top: 0, width: 2 * hw + 2 * s, height: 2 * hh + 2 * s, transform: [{ translateY: Animated.multiply(top(0), -1) }, { rotate: p.interpolate(deg((f) => f.rot)) }] }}>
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

/** over Zhuzha's mug: "1 / 2" and the orders after this one as small layered columns (bottom → top) */
function TrayBadge({ orders, total, x, y }: { orders: Cup[]; total: number; x: number; y: number }) {
  if (total < 2 && orders.length) return null;
  return (
    <View pointerEvents="none" style={[ui.badge, { position: "absolute", left: x, top: y, transform: [{ translateX: "-50%" as unknown as number }] }]}>
      <Txt v="tiny" style={{ fontWeight: "900" }} color={orders.length ? C.text : C.greenDark}>{orders.length ? `${total - orders.length + 1}/${total}` : "✓"}</Txt>
      {orders.slice(1, 3).map((o, j) => (
        <View key={j} style={{ width: 8, borderRadius: 2, overflow: "hidden", borderWidth: 1, borderColor: C.line }}>
          {o.slice().reverse().map((c, k) => <View key={k} style={{ height: 4, backgroundColor: DRINK[c] }} />)}
        </View>
      ))}
    </View>
  );
}

const CAFE_TONE = {
  cream: { face: "#FFF5DF", depth: "#C58948", border: "#E9BF80", sheen: "rgba(255,255,255,0.7)", ink: "#4E2A12", badge: "#E97E24" },
  honey: { face: "#FFC94A", depth: "#C97A0C", border: "#F2A922", sheen: "rgba(255,250,224,0.5)", ink: "#4A260C", badge: "#3BA359" },
  off: { face: "#977356", depth: "#6E5039", border: "#AC8769", sheen: "rgba(255,255,255,0.12)", ink: "#E0CCB8", badge: "#7B5D46" },
};

/** chunky tactile 3D cafe tool button (matches Buzzle's GameButton language and the warm wooden counter) */
function CafeTool({ tone, icon, glyph, badge, caption, label, off, onPress }: {
  tone: "cream" | "honey"; icon?: number; glyph?: string; badge?: number; caption: string; label: string; off: boolean; onPress: () => void;
}) {
  const pal = off ? CAFE_TONE.off : CAFE_TONE[tone];
  const y = useRef(new Animated.Value(0)).current;
  const depth = 4;
  const to = (v: number) => Animated.timing(y, { toValue: v, duration: 65, useNativeDriver: true }).start();
  return (
    <Pressable
      onPress={() => { if (!off) { hLight(); onPress(); } }}
      onPressIn={() => !off && to(depth - 1)}
      onPressOut={() => to(0)}
      disabled={off}
      style={ui.toolWrap}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
    >
      <View style={[ui.toolLip, { top: depth, backgroundColor: pal.depth }]} />
      <Animated.View style={[ui.toolFace, { backgroundColor: pal.face, borderColor: pal.border, transform: [{ translateY: y }] }]}>
        <View pointerEvents="none" style={[ui.toolSheen, { backgroundColor: pal.sheen }]} />
        {icon ? <Image source={icon} style={{ width: 21, height: 21, tintColor: pal.ink }} /> : <Text style={[F.black, { fontSize: 20, lineHeight: 21, color: pal.ink }]}>{glyph}</Text>}
        <Text style={[F.black, { fontSize: 11.5, lineHeight: 14, color: pal.ink, marginTop: 1 }]} numberOfLines={1}>{caption}</Text>
      </Animated.View>
      {badge !== undefined ? (
        <Animated.View pointerEvents="none" style={[ui.toolBadge, { backgroundColor: pal.badge, transform: [{ translateY: y }] }]}>
          <Text style={[F.black, { fontSize: 11, lineHeight: 13, color: "#FFFDF8" }]}>{badge}</Text>
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

/** the puzzle's panels and cards (GameScreen styles), themed for the Midnight look */
const ui = themed(() => StyleSheet.create({
  hud: { backgroundColor: K.bg("rgba(255,250,238,0.95)"), borderRadius: 24, padding: 8, paddingBottom: 8, borderWidth: 2, borderColor: K.bd("rgba(255,255,255,0.9)"), ...shadow },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  topSide: { width: 56, alignItems: "flex-end", justifyContent: "center" },
  iconBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: K.bg("#FFF0D2"), alignItems: "center", justifyContent: "center" },
  moves: { width: 56, height: 48, borderRadius: 16, backgroundColor: C.honeyDeep, alignItems: "center", justifyContent: "center" },
  starRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 6 },
  chip: { backgroundColor: K.bg("#fff"), borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6, maxWidth: "100%", ...shadow, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  counterTop: { position: "absolute", left: -12, right: -12, height: 15, borderRadius: 6, backgroundColor: "#C57C3C", borderBottomWidth: 4, borderBottomColor: "#78401B", overflow: "hidden", ...shadow },
  counterHighlight: { position: "absolute", left: 0, right: 0, top: 0, height: 3, backgroundColor: "rgba(255,226,176,0.45)" },
  counterFront: { position: "absolute", left: -12, right: -12, overflow: "hidden", backgroundColor: isNight() ? "#4A2717" : "#6A391E", borderTopWidth: 2, borderTopColor: "#502914" },
  counterShadow: { position: "absolute", left: 0, right: 0, top: 0, height: 9, backgroundColor: "rgba(32,14,5,0.34)" },
  counterInset: { position: "absolute", left: 10, right: 10, top: 10, bottom: 8, borderRadius: 14, backgroundColor: "rgba(42,19,8,0.22)", borderWidth: 1, borderColor: "rgba(244,196,132,0.16)" },
  tools: { position: "absolute", left: 10, right: 10, flexDirection: "row", justifyContent: "center", gap: 10 },
  toolWrap: { flex: 1, maxWidth: 118, height: 53 },
  toolLip: { position: "absolute", left: 0, right: 0, bottom: 0, borderRadius: 16 },
  toolFace: { height: 49, borderRadius: 16, borderWidth: 1.5, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, overflow: "hidden", ...shadow, shadowOpacity: 0.14 },
  toolSheen: { position: "absolute", left: 6, right: 6, top: 2, height: 7, borderRadius: 4 },
  toolBadge: { position: "absolute", right: -4, top: -5, minWidth: 21, height: 21, borderRadius: 11, paddingHorizontal: 5, borderWidth: 2, borderColor: "#FFF8EA", alignItems: "center", justifyContent: "center", ...shadow, shadowOpacity: 0.18 },
  bubble: { position: "absolute", justifyContent: "center", backgroundColor: K.bg("#FFFDF7"), borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 2, borderColor: K.bd("#F0D9B5"), ...shadow },
  bubbleTail: { position: "absolute", left: -7, top: "50%", marginTop: -6, width: 12, height: 12, backgroundColor: K.bg("#FFFDF7"), borderLeftWidth: 2, borderBottomWidth: 2, borderColor: K.bd("#F0D9B5"), transform: [{ rotate: "45deg" }] },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10, backgroundColor: K.bg("#FFFDF7"), borderWidth: 1.5, borderColor: K.bd("#F0D9B5") },
}));
