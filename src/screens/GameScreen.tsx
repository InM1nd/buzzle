import { t } from "../i18n";
import { colorName } from "../logic/bees";
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Animated, Easing, Image, ImageSourcePropType, PanResponder, StyleSheet, Text, useWindowDimensions, View, ViewStyle } from "react-native";
import { useInsets } from "../platform/insets";
import { addBackListener } from "../platform/back";
import {
  applyPath, Board, Cell, createBoard, shuffleBoard, findBestPath, ICE_BONUS, isJoker, isValidPath, MoveResult, pathColor, PuzzleRules, stepPath,
} from "../logic/board";
import { POINTS } from "../logic/event";
import { boardSize, cellCenter, COLS, fitStretch, hitTest, Pos, ROWS, tileSize } from "../logic/hex";
import { DAILY_STARS, starsFor, WEEKEND_STARS } from "../logic/day";
import { BOX_INFO } from "../logic/loot";
import { boxArt } from "../ui/lootUi";
import { RoundMode, RoundReward, RoundSummary } from "../logic/game";
import { ART } from "../ui/art";
import { BeeSprite } from "../ui/BeeSprite";
import { C, F, shadow, K, themed, isNight, activeCard } from "../ui/theme";
import { Bar, CountUp, fmt, GameButton, Overlay, Press, Stars, Txt, Glow } from "../ui/components";
import { hError, hHeavy, hLight, hSuccess, hTick } from "../ui/haptics";
import { domOf, interp, useDomAnim, WEB } from "../ui/webAnim";
import { useTinted } from "../ui/tint";

const SQ3 = Math.sqrt(3);
const PATH_COLORS = ["#E39A00", "#E04585", "#7A4FD6", "#1F7FE0", "#25A35C"];
const MAX_HINTS = 3;

interface Props {
  mode: RoundMode;
  /** v1.3 free-play boosters */
  startBomb?: boolean;
  shuffles?: number;
  onShuffle?: () => boolean;
  seed: number;
  moves: number;
  rules: PuzzleRules;
  best: number;
  title: string;
  onFinish: (r: RoundSummary) => RoundReward;
  onExit: () => void;
  onReplay: () => void;
  /** owned bees: one of them zips across the board on big combos */
  beeIds?: string[];
  beeLevels?: Record<string, number>;
  /** colour of the day (×1.5) and whether the garden has switched its bonus on */
  dayColor?: { color: number; active: boolean };
  /** v1.6: dark Halloween backdrop behind the screen: light text where it sits right on the backdrop */
  night?: boolean;
}

// ---------- drag path store ----------
// web: the chain being drawn lives in a tiny store instead of screen state, so a step of the finger
// re-renders only the cells whose look changes, the line and the chip, not the whole screen.
interface PathSnap { path: Pos[]; sel: Set<number>; pc: number | null; flakes: number }
const EMPTY_SNAP: PathSnap = { path: [], sel: new Set(), pc: null, flakes: 0 };
function makePathStore() {
  let snap = EMPTY_SNAP;
  const ls = new Set<() => void>();
  return {
    get: () => snap,
    set(next: PathSnap) { snap = next; ls.forEach((l) => l()); },
    sub(l: () => void) { ls.add(l); return () => { ls.delete(l); }; },
  };
}
type PathStore = ReturnType<typeof makePathStore>;
const snapOf = (b: Board, path: Pos[], winterFlakeTile: boolean): PathSnap => {
  if (!path.length) return EMPTY_SNAP;
  let flakes = 0;
  for (const p of path) {
    const cell = b.cells[p.c][p.r];
    if (cell.mark || (winterFlakeTile && cell.kind === "pumpkin")) flakes++;
  }
  return { path, sel: new Set(path.map((p) => p.c * 100 + p.r)), pc: pathColor(b, path), flakes };
};
const noSub = () => () => {};
/** web: the snapshot from the store; native: the one the screen passed down (unchanged behaviour) */
function useSnap(store: PathStore, given: PathSnap): PathSnap {
  return useSyncExternalStore(WEB ? store.sub : noSub, WEB ? store.get : () => given);
}
const selDim = (snap: PathSnap, cell: Cell, key: number): number =>
  snap.sel.has(key) ? 1 : snap.pc !== null && !isJoker(cell) && cell.color !== snap.pc ? 2 : 0;

// ---------- cell ----------
const CellView = React.memo(function CellView(props: {
  cell: Cell; x: number; y: number; startY: number; delay: number; s: number; k: number; selected: boolean; dim: boolean; hint: boolean; pulse: number;
  store?: PathStore; pos?: number;
}) {
  // web: selected / dim come from the path store, read as one small number so only changed cells render
  const sd = useSyncExternalStore(
    WEB && props.store ? props.store.sub : noSub,
    () => (WEB && props.store ? selDim(props.store.get(), props.cell, props.pos ?? -1) : 0),
  );
  const p = WEB && props.store ? { ...props, selected: sd === 1, dim: sd === 2 } : props;
  const ty = useRef(new Animated.Value(p.startY)).current;
  const sc = useRef(new Animated.Value(1)).current;
  const hint = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.delay(p.delay),
      Animated.spring(ty, { toValue: p.y, useNativeDriver: true, speed: 13, bounciness: 7 }),
    ]).start();
  }, [p.y, p.delay, ty]);
  useEffect(() => {
    Animated.spring(sc, { toValue: p.selected ? 1.06 : 1, useNativeDriver: true, speed: 30, bounciness: 14 }).start();
  }, [p.selected, sc]);
  useEffect(() => {
    if (!p.pulse) return;
    sc.setValue(0.6);
    Animated.spring(sc, { toValue: 1, useNativeDriver: true, bounciness: 12 }).start();
  }, [p.pulse, sc]);
  useEffect(() => {
    if (!p.hint) { hint.stopAnimation(); hint.setValue(0); return; }
    const l = Animated.loop(Animated.sequence([
      Animated.timing(hint, { toValue: 1, duration: 420, useNativeDriver: true, easing: Easing.inOut(Easing.sin) }),
      Animated.timing(hint, { toValue: 0, duration: 420, useNativeDriver: true, easing: Easing.inOut(Easing.sin) }),
    ]));
    l.start();
    return () => l.stop();
  }, [p.hint, hint]);
  const { w, h } = tileSize(p.s, p.k);
  const src = cellArt(p.cell.kind, p.cell.color);
  // web: the white "selected" / "hint" glint as a pre-tinted bitmap instead of an SVG tint filter
  const glint = useTinted(src, "#fff", p.selected || p.hint);
  // web: the fall / select / hint motion is written straight to the element (no React render per frame)
  const box = useRef<View>(null);
  useDomAnim([ty, sc, hint], [p.startY, 1, 0], ([y, k, hv]) => {
    const el = domOf(box.current);
    if (el) el.style.transform = `translateY(${y}px) scale(${k + hv * 0.13})`;
  });
  const frame = { position: "absolute" as const, left: p.x - w / 2, top: -h / 2, width: w, height: h, opacity: p.dim ? 0.5 : 1 };
  const art = (
    <>
      <Image source={src} resizeMode="stretch" style={{ width: w, height: h }} />
      {p.cell.kind === "bomb" ? <Image source={ART.bomb} resizeMode="stretch" style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} /> : null}
      {p.cell.ghost ? <Ghost w={w} h={h} /> : null}
      {p.cell.ice ? <Image source={ART.ice} resizeMode="stretch" style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} /> : null}
      {p.cell.mark ? <Image source={ART.mark} resizeMode="contain" style={{ position: "absolute", right: w * 0.02, bottom: -h * 0.03, width: w * 0.34, height: w * 0.34 }} /> : null}
      {p.selected ? <Image source={glint ?? src} resizeMode="stretch" style={{ position: "absolute", left: 0, top: 0, width: w, height: h, tintColor: glint ? undefined : "#fff", opacity: 0.24 }} /> : null}
      {!p.selected && p.hint ? (
        WEB ? <Image source={glint ?? src} resizeMode="stretch" style={{ position: "absolute", left: 0, top: 0, width: w, height: h, opacity: 0.3 }} />
          : <Animated.Image source={src} resizeMode="stretch" style={{ position: "absolute", left: 0, top: 0, width: w, height: h, tintColor: "#FFF7CC", opacity: hint.interpolate({ inputRange: [0, 1], outputRange: [0.12, 0.44] }) }} />
      ) : null}
    </>
  );
  if (WEB) return <View ref={box} pointerEvents="none" style={frame}>{art}</View>;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        ...frame,
        transform: [{ translateY: ty }, { scale: Animated.add(sc, hint.interpolate({ inputRange: [0, 1], outputRange: [0, 0.13] })) }],
      }}
    >
      {art}
    </Animated.View>
  );
});

const cellArt = (kind: Cell["kind"], color: number) => (kind === "wild" ? ART.wild : kind === "pumpkin" ? ART.pumpkin : ART.cells[color]);

/** v1.6 event ghost: floats and sways over its cell */
function Ghost({ w, h }: { w: number; h: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const l = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 1, duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.sin) }),
      Animated.timing(a, { toValue: 0, duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.sin) }),
    ]));
    l.start();
    return () => l.stop();
  }, [a]);
  return (
    <Animated.Image source={ART.ghost} resizeMode="stretch" style={{
      position: "absolute", left: 0, top: 0, width: w, height: h,
      transform: [
        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [h * 0.03, -h * 0.07] }) },
        { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ["-5deg", "5deg"] }) },
      ],
    }} />
  );
}

// ---------- chain line and chip ----------
function PathLine({ store, given, s, k }: { store: PathStore; given: PathSnap; s: number; k: number }) {
  const { path, pc } = useSnap(store, given);
  const pathPts = path.map((p) => cellCenter(p.c, p.r, s, k));
  const lineColor = PATH_COLORS[pc ?? 0];
  return (
    <>
      {pathPts.slice(1).map((b, i) => {
        const a = pathPts[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        return (
          <View key={`s${i}`} pointerEvents="none" style={{
            position: "absolute", left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - 6, width: len, height: 12, borderRadius: 6,
            backgroundColor: lineColor, borderWidth: 2.5, borderColor: K.bd("#fff"), transform: [{ rotate: `${ang}rad` }],
          }} />
        );
      })}
      {pathPts.map((p, i) => (
        <View key={`d${i}`} pointerEvents="none" style={{
          position: "absolute", left: p.x - (i === pathPts.length - 1 ? 10 : 7), top: p.y - (i === pathPts.length - 1 ? 10 : 7),
          width: i === pathPts.length - 1 ? 20 : 14, height: i === pathPts.length - 1 ? 20 : 14, borderRadius: 10,
          backgroundColor: lineColor, borderWidth: 3, borderColor: "#fff",
        }} />
      ))}
    </>
  );
}

/** glowing pulsing guide line over the suggested chain so the Hint button's effect is unmistakable */
function HintLine({ path, run, s, k }: { path: Pos[]; run: number; s: number; k: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (path.length < 3) return;
    pulse.setValue(0);
    const l = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 480, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 480, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    l.start();
    return () => l.stop();
  }, [path, run, pulse]);
  if (path.length < 3) return null;
  const pts = path.map((p) => cellCenter(p.c, p.r, s, k));
  const op = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });
  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.24] });
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: op }]}>
      {pts.slice(1).map((b, i) => {
        const a = pts[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        return (
          <View key={`hs${i}`} style={{
            position: "absolute", left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - 5, width: len, height: 10, borderRadius: 5,
            backgroundColor: "#FFF5C0", borderWidth: 2, borderColor: "#E69500", transform: [{ rotate: `${ang}rad` }],
          }} />
        );
      })}
      {pts.map((p, i) => (
        <View key={`hd${i}`} style={{
          position: "absolute", left: p.x - (i === 0 ? 11 : 7), top: p.y - (i === 0 ? 11 : 7),
          width: i === 0 ? 22 : 14, height: i === 0 ? 22 : 14, borderRadius: 11,
          backgroundColor: i === 0 ? "#FFC94A" : "#FFFDF0", borderWidth: 3, borderColor: "#E69500",
        }} />
      ))}
      <Animated.View style={{
        position: "absolute", left: pts[0].x - 18, top: pts[0].y - 18, width: 36, height: 36, borderRadius: 18,
        borderWidth: 3, borderColor: "#FFF8D6", transform: [{ scale: ringScale }],
      }} />
    </Animated.View>
  );
}

function ChainChip({ store, given, bombAt, hintBanner }: { store: PathStore; given: PathSnap; bombAt: number; hintBanner: number }) {
  const { path, pc, flakes } = useSnap(store, given);
  const lineColor = PATH_COLORS[pc ?? 0];
  const chainLen = path.length;
  const preview = chainLen >= 3 ? `${chainLen}${chainLen >= bombAt ? t("game.bombTag") : ""}` : chainLen ? `${chainLen}` : "";
  const tooFew = chainLen > 0 && chainLen < 3;
  if (!preview && hintBanner >= 3) {
    return (
      <View style={[styles.chip, { backgroundColor: "#FFC94A", borderWidth: 1.5, borderColor: "#E09A12" }]}>
        <Txt v="small" color="#4A2C12">💡 {t("game.hintShown", { n: hintBanner })}</Txt>
      </View>
    );
  }
  return (
    <View style={[styles.chip, { opacity: preview ? 1 : 0, backgroundColor: tooFew ? "#FFF" : lineColor }]}>
      <Txt v="small" color={tooFew ? C.dim : "#fff"}>{tooFew ? t("game.more", { n: 3 - chainLen }) : t("game.chain", { p: preview })}</Txt>
      {chainLen >= 3 && flakes > 0 ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2, marginLeft: 4, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.24)" }}>
          <Image source={ART.flake} style={{ width: 14, height: 12 }} resizeMode="contain" />
          <Txt v="tiny" color="#fff" style={F.black}>+{flakes}</Txt>
        </View>
      ) : null}
    </View>
  );
}

/** one round stat in the top panel: icon and value over a small caption; counters with a telling icon go without one */
function Stat({ label, value, icon, dim, color, a11y, small }: { label?: string; value: string; icon?: ImageSourcePropType; dim?: boolean; color?: string; a11y: string; small?: boolean }) {
  const big = !label;
  return (
    <View style={[styles.stat, big && { flexGrow: 0, flexShrink: 0, flexBasis: "auto", paddingHorizontal: 3 }]} accessible accessibilityLabel={a11y}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
        {icon ? <Image source={icon} style={{ width: big ? 24 : 17, height: big ? 22 : 17, opacity: dim ? 0.45 : 1 }} resizeMode="contain" /> : null}
        <Txt v="h3" color={color ?? C.honeyDark} style={{ fontSize: big ? 17 : 15, lineHeight: big ? 22 : 19 }} numberOfLines={1}>{value}</Txt>
      </View>
      {label ? <Txt v="tiny" color={C.dim} numberOfLines={1} style={{ fontSize: small ? 8 : 9, lineHeight: 11, letterSpacing: small ? -0.2 : 0 }}>{label}</Txt> : null}
    </View>
  );
}

// ---------- effects ----------
interface PopFx { key: number; x: number; y: number; color: number; kind: Cell["kind"]; delay: number; s: number; k: number }
function Pop({ fx, onDone }: { fx: PopFx; onDone: (k: number) => void }) {
  const a = useRef(new Animated.Value(0)).current;
  const parts = useMemo(() => Array.from({ length: 5 }, (_, i) => {
    const ang = (i / 5) * Math.PI * 2 + Math.random() * 0.9;
    const d = fx.s * (0.9 + Math.random() * 0.9);
    return { dx: Math.cos(ang) * d, dy: Math.sin(ang) * d - fx.s * 0.3, r: 4 + Math.random() * 4 };
  }), [fx.s]);
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 520, delay: fx.delay, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => onDone(fx.key));
  }, [a, fx, onDone]);
  const { w, h } = tileSize(fx.s, fx.k);
  const col = C.pollen[fx.color];
  const img = useRef<Image>(null);
  const dots = useRef<(View | null)[]>([]);
  useDomAnim([a], [0], ([v]) => {
    const e = domOf(img.current);
    if (e) {
      e.style.opacity = `${interp(v, [0, 0.15, 1], [1, 1, 0])}`;
      e.style.transform = `scale(${interp(v, [0, 0.25, 1], [1, 1.25, 0.2])})`;
    }
    parts.forEach((pt, i) => {
      const d = domOf(dots.current[i]);
      if (!d) return;
      d.style.opacity = `${interp(v, [0, 0.2, 1], [0, 1, 0])}`;
      d.style.transform = `translateX(${pt.dx * v}px) translateY(${pt.dy * v}px)`;
    });
  });
  if (WEB) {
    return (
      <View pointerEvents="none" style={{ position: "absolute", left: fx.x, top: fx.y }}>
        <Image ref={img} resizeMode="stretch" source={cellArt(fx.kind, fx.color)} style={{ position: "absolute", left: -w / 2, top: -h / 2, width: w, height: h }} />
        {parts.map((pt, i) => (
          <View key={i} ref={(r) => { dots.current[i] = r; }} style={{
            position: "absolute", left: -pt.r, top: -pt.r, width: pt.r * 2, height: pt.r * 2, borderRadius: pt.r,
            backgroundColor: i % 2 ? col : "#FFE9A8",
          }} />
        ))}
      </View>
    );
  }
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: fx.x, top: fx.y }}>
      <Animated.Image
        resizeMode="stretch"
        source={cellArt(fx.kind, fx.color)}
        style={{
          position: "absolute", left: -w / 2, top: -h / 2, width: w, height: h,
          opacity: a.interpolate({ inputRange: [0, 0.15, 1], outputRange: [1, 1, 0] }),
          transform: [{ scale: a.interpolate({ inputRange: [0, 0.25, 1], outputRange: [1, 1.25, 0.2] }) }],
        }}
      />
      {parts.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute", left: -p.r, top: -p.r, width: p.r * 2, height: p.r * 2, borderRadius: p.r,
            backgroundColor: i % 2 ? col : "#FFE9A8",
            opacity: a.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }),
            transform: [
              { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
              { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, p.dy] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

function FloatText({ x, y, text, color, big, onDone, id }: { x: number; y: number; text: string; color: string; big?: boolean; id: number; onDone: (id: number) => void }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: big ? 1100 : 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => onDone(id));
  }, [a, big, id, onDone]);
  const box = useRef<View>(null);
  useDomAnim([a], [0], ([v]) => {
    const e = domOf(box.current);
    if (!e) return;
    e.style.opacity = `${interp(v, [0, 0.1, 0.7, 1], [0, 1, 1, 0])}`;
    e.style.transform = `translateY(${interp(v, [0, 1], [0, big ? -30 : -50])}px) scale(${interp(v, [0, 0.15, 0.3, 1], [0.4, big ? 1.25 : 1.15, 1, 1])})`;
  });
  const label = <Text style={[F.black, styles.floatText, { color, fontSize: big ? 34 : 24 }]}>{text}</Text>;
  if (WEB) return <View ref={box} pointerEvents="none" style={{ position: "absolute", left: x - 120, top: y - 20, width: 240, alignItems: "center" }}>{label}</View>;
  return (
    <Animated.View pointerEvents="none" style={{
      position: "absolute", left: x - 120, top: y - 20, width: 240, alignItems: "center",
      opacity: a.interpolate({ inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 1, 0] }),
      transform: [
        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, big ? -30 : -50] }) },
        { scale: a.interpolate({ inputRange: [0, 0.15, 0.3, 1], outputRange: [0.4, big ? 1.25 : 1.15, 1, 1] }) },
      ],
    }}>
      {label}
    </Animated.View>
  );
}

// ---------- screen ----------
/** A bee zipping across the board along a wavy line, leaving a sparkle trail (one native timing). */
function ZipBee({ id, w, h, dir, y0, big, level = 1, onEnd }: { id: string; w: number; h: number; dir: 1 | -1; y0: number; big: boolean; level?: number; onEnd: () => void }) {
  const a = useRef(new Animated.Value(0)).current;
  const size = Math.round(Math.min(64, Math.max(44, w * 0.13)));
  const end = useRef(onEnd);
  end.current = onEnd;
  const look = useRef(new Animated.Value(dir * size * 0.04)).current;
  useEffect(() => {
    const t = Animated.timing(a, { toValue: 1, duration: big ? 1250 : 1050, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    t.start(({ finished }) => { if (finished) end.current(); });
    return () => t.stop();
  }, [a, big]);
  const p = useMemo(() => {
    const N = 24, waves = big ? 2.5 : 1.5, amp = h * (big ? 0.16 : 0.1);
    const t: number[] = [], x: number[] = [], y: number[] = [], rot: string[] = [], rotN: number[] = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const px = dir > 0 ? -size + (w + 2 * size) * u : w + size - (w + 2 * size) * u;
      const ph = Math.PI * 2 * waves * u;
      t.push(u); x.push(px); y.push(y0 + Math.sin(ph) * amp);
      const slope = (Math.cos(ph) * amp * Math.PI * 2 * waves) / (w + 2 * size);
      const deg = +(Math.atan(slope) * 180 / Math.PI * dir * 0.8).toFixed(1);
      rot.push(`${deg}deg`); rotN.push(deg);
    }
    return { t, x, y, rot, rotN };
  }, [w, h, dir, y0, big, size]);
  const trail = [0.05, 0.1, 0.15, 0.2, 0.26];
  const body = useRef<View>(null);
  const sparks = useRef<(Image | null)[]>([]);
  useDomAnim([a], [0], ([v]) => {
    trail.forEach((d, k) => {
      const e = domOf(sparks.current[k]);
      if (!e) return;
      const tin = p.t.map((u) => u + d);
      e.style.opacity = `${interp(v, [0, d, d + 0.02, 0.92, 1], [0, 0, 0.9 - k * 0.14, 0.5, 0], true)}`;
      e.style.transform = `translateX(${interp(v, tin, p.x, true)}px) translateY(${interp(v, tin, p.y.map((q, i) => q + size * 0.12 + (i % 2 ? 4 : -4)), true)}px)`
        + ` scale(${1 - k * 0.13}) rotate(${v * dir * 300}deg)`;
    });
    const b = domOf(body.current);
    if (b) b.style.transform = `translateX(${interp(v, p.t, p.x)}px) translateY(${interp(v, p.t, p.y)}px) rotate(${interp(v, p.t, p.rotN)}deg)`;
  });
  if (WEB) {
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {trail.map((_, k) => (
          <Image key={k} ref={(r) => { sparks.current[k] = r; }} source={ART.star} style={{ position: "absolute", left: -8, top: -8, width: 16, height: 16 }} />
        ))}
        <View ref={body} style={{ position: "absolute", left: -size / 2, top: -size / 2, width: size, height: size }}>
          <BeeSprite id={id} size={size} seed={2} face={{ lookX: look }} turn={dir * 0.85} level={level} />
        </View>
      </View>
    );
  }
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {trail.map((d, k) => (
        <Animated.Image key={k} source={ART.star} style={{
          position: "absolute", left: -8, top: -8, width: 16, height: 16,
          opacity: a.interpolate({ inputRange: [0, d, d + 0.02, 0.92, 1], outputRange: [0, 0, 0.9 - k * 0.14, 0.5, 0], extrapolate: "clamp" }),
          transform: [
            { translateX: a.interpolate({ inputRange: p.t.map((u) => u + d), outputRange: p.x, extrapolate: "clamp" }) },
            { translateY: a.interpolate({ inputRange: p.t.map((u) => u + d), outputRange: p.y.map((v, i) => v + size * 0.12 + (i % 2 ? 4 : -4)), extrapolate: "clamp" }) },
            { scale: 1 - k * 0.13 },
            { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${dir * 300}deg`] }) },
          ],
        }} />
      ))}
      <Animated.View style={{
        position: "absolute", left: -size / 2, top: -size / 2, width: size, height: size,
        transform: [
          { translateX: a.interpolate({ inputRange: p.t, outputRange: p.x }) },
          { translateY: a.interpolate({ inputRange: p.t, outputRange: p.y }) },
          { rotate: a.interpolate({ inputRange: p.t, outputRange: p.rot }) },
        ],
      }}>
        <BeeSprite id={id} size={size} seed={2} face={{ lookX: look }} turn={dir * 0.85} level={level} />
      </Animated.View>
    </View>
  );
}

export default function GameScreen(props: Props) {
  const { width: winW, height } = useWindowDimensions();
  const [containerW, setContainerW] = useState(winW);
  const insets = useInsets();
  // board wrap adds 6px padding + 3px border on each side; keep 12px air to the screen edge
  const avail = Math.max(1, Math.min(containerW - 42, 560));
  const sByW = avail / (1.5 * COLS + 0.5);
  const availH = height - insets.top - insets.bottom - 292; // top panel + gap + full-width bottom hint button
  const sByH = availH / (SQ3 * (ROWS + 0.5));
  const s = Math.max(20, Math.min(sByW, sByH));
  // spare vertical room (tall phones) → stretch the lattice a little so the tiles are not squat
  const k = s < sByW ? 1 : fitStretch(s, availH);
  const size = boardSize(s, COLS, ROWS, k);
  const H = SQ3 * s * k;

  const [board, setBoard] = useState<Board>(() => {
    const b = createBoard(props.seed, props.rules);
    if (!props.startBomb) return b;
    const c = Math.floor(COLS / 2), r = Math.floor(ROWS / 2);
    const cells = b.cells.map((col) => col.slice());
    cells[c][r] = { ...cells[c][r], kind: "bomb" };
    return { ...b, cells };
  });
  const [path, setPathState] = useState<Pos[]>([]);
  const pathStore = useRef(makePathStore()).current;
  const [movesLeft, setMovesLeft] = useState(props.moves);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [zips, setZips] = useState<{ key: number; id: string; dir: 1 | -1; y0: number; big: boolean }[]>([]);
  const zipId = useRef(1);
  const [pops, setPops] = useState<PopFx[]>([]);
  const [texts, setTexts] = useState<{ id: number; x: number; y: number; text: string; color: string; big?: boolean }[]>([]);
  const [hint, setHint] = useState<Pos[]>([]);
  const [hintRun, setHintRun] = useState(0);
  const [hintBanner, setHintBanner] = useState(0);
  const [hintsLeft, setHintsLeft] = useState(MAX_HINTS);
  const [hintedThisMove, setHintedThisMove] = useState(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pulse, setPulse] = useState(0);
  const [quitAsk, setQuitAsk] = useState(false);
  const [result, setResult] = useState<{ reward: RoundReward; score: number } | null>(null);
  const [starsNow, setStarsNow] = useState(0);
  const [dockH, setDockH] = useState(0);
  const [barW, setBarW] = useState(0);
  const narrow = size.width < 335;
  const tile = tileSize(s, k);

  const summary = useRef<RoundSummary>({ mode: props.mode, score: 0, chains: [], bombs: 0, cellsByColor: [0, 0, 0, 0, 0], pumpkins: 0, ghosts: 0 });
  const [evPoints, setEvPoints] = useState(0);
  const eventOn = !!props.rules.ghost;
  // 1.7 winter: event tiles without the ghost are snowflakes (1 each), counted like the pumpkins
  const flakesOn = !eventOn && (props.rules.pumpkinChance ?? 0) > 0;
  const marksOn = !eventOn && (props.rules.markChance ?? 0) > 0;
  const prevPos = useRef(new Map<number, number>()); // cell id -> last y
  const first = useRef(true);
  const busy = useRef(false);
  const fxId = useRef(1);
  const shake = useRef(new Animated.Value(0)).current;
  const movesPulse = useRef(new Animated.Value(1)).current;
  const pathRef = useRef<Pos[]>([]);
  // web: the screen only re-renders when a drag starts or ends; every step goes to the store
  const setPath = useCallback((next: Pos[]) => {
    pathStore.set(snapOf(boardRef.current, next, flakesOn));
    if (next.length) setHintBanner(0);
    if (WEB) setPathState((prev) => (prev.length > 0 === next.length > 0 ? prev : next));
    else setPathState(next);
  }, [pathStore, flakesOn]);
  const boardRef = useRef(board);
  boardRef.current = board;
  const finished = movesLeft <= 0 || !!result;
  const finishedRef = useRef(false);
  finishedRef.current = finished || quitAsk;
  const offset = useRef({ x: 0, y: 0 });

  // ----- layout of cells (start positions for fall animation) -----
  const layout = useMemo(() => {
    const out: { cell: Cell; c: number; r: number; x: number; y: number; startY: number; delay: number }[] = [];
    for (let c = 0; c < COLS; c++) {
      let fresh = 0;
      for (let r = 0; r < ROWS; r++) if (!prevPos.current.has(board.cells[c][r].id)) fresh++;
      for (let r = 0; r < ROWS; r++) {
        const cell = board.cells[c][r];
        const { x, y } = cellCenter(c, r, s, k);
        const prev = prevPos.current.get(cell.id);
        let startY: number, delay: number;
        if (first.current) {
          startY = y - size.height - H;
          delay = c * 40 + (ROWS - r) * 25;
        } else if (prev === undefined) {
          startY = y - fresh * H - H * 0.6;
          delay = 90 + (ROWS - r) * 18;
        } else {
          startY = prev;
          delay = prev === y ? 0 : 60 + (ROWS - r) * 12;
        }
        out.push({ cell, c, r, x, y, startY, delay });
      }
    }
    return out;
  }, [board, s, k, size.height, H]);
  useEffect(() => {
    const m = new Map<number, number>();
    layout.forEach((l) => m.set(l.cell.id, l.y));
    prevPos.current = m;
    first.current = false;
  }, [layout]);

  // empty sockets under the tiles: the board keeps its honeycomb structure while tiles fall
  const slots = useMemo(() => {
    const out: { k: number; x: number; y: number }[] = [];
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) { const p = cellCenter(c, r, s, k); out.push({ k: c * 100 + r, x: p.x, y: p.y }); }
    return out;
  }, [s, k]);

  // web: one pre-tinted socket bitmap instead of 56 SVG tint filters; the layer only re-renders when the board size changes
  const slotArt = useTinted(ART.cells[0], C.boardEdge);
  const slotLayer = useMemo(() => (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {slots.map((sl) => (
        <Image key={`slot${sl.k}`} source={slotArt ?? ART.cells[0]} resizeMode="stretch"
          style={{ position: "absolute", left: sl.x - tile.w / 2, top: sl.y - tile.h / 2, width: tile.w, height: tile.h, tintColor: slotArt ? undefined : C.boardEdge, opacity: 0.35 }} />
      ))}
    </View>
  ), [slots, tile.w, tile.h, slotArt]);

  // clear active hint whenever the board changes (after a move or shuffle)
  useEffect(() => {
    setHint([]);
    setHintBanner(0);
    setHintedThisMove(false);
  }, [board]);

  const addText = useCallback((x: number, y: number, text: string, color: string, big?: boolean) => {
    const id = fxId.current++;
    setTexts((t) => [...t, { id, x, y, text, color, big }]);
  }, []);
  const removeText = useCallback((id: number) => setTexts((t) => t.filter((x) => x.id !== id)), []);
  const removePop = useCallback((k: number) => setPops((p) => p.filter((x) => x.key !== k)), []);

  // ----- commit a chain -----
  const commit = useCallback((p: Pos[]) => {
    const b = boardRef.current;
    if (!isValidPath(b, p)) {
      if (p.length > 0) hError();
      return;
    }
    const comboNow = combo;
    const res: MoveResult = applyPath(b, p, props.rules, comboNow);
    busy.current = true;
    setTimeout(() => { busy.current = false; }, 260);

    // effects
    const newPops: PopFx[] = res.removed.map((rm, i) => {
      const { x, y } = cellCenter(rm.pos.c, rm.pos.r, s, k);
      const idx = p.findIndex((q) => q.c === rm.pos.c && q.r === rm.pos.r);
      return { key: fxId.current++, x, y, color: rm.cell.color, kind: rm.cell.kind, s, k, delay: rm.blast ? 120 + (i % 6) * 15 : Math.max(0, idx) * 22 };
    });
    setPops((old) => [...old, ...newPops]);
    const last = p[p.length - 1];
    const lc = cellCenter(last.c, last.r, s, k);
    const col = res.color ?? 0;
    addText(lc.x, lc.y - H * 0.4, `+${res.score}`, PATH_COLORS[col]);
    const len = p.length;
    if (res.bombsExploded) {
      addText(size.width / 2, size.height * 0.42, res.bombsExploded > 1 ? t("game.boomN", { n: res.bombsExploded }) : t("game.boom"), "#B44DD8", true);
      hHeavy();
      Animated.sequence([6, -6, 4, -3, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 45, useNativeDriver: true }))).start();
    } else if (len >= 10) { addText(size.width / 2, size.height * 0.42, t("game.honeyBlast"), C.honeyDeep, true); hSuccess(); }
    else if (len >= 8) { addText(size.width / 2, size.height * 0.42, t("game.amazing"), C.honeyDeep, true); hSuccess(); }
    else if (len >= 6) { addText(size.width / 2, size.height * 0.42, t("game.great"), C.honeyDeep, true); hSuccess(); }
    else hLight();
    if (len >= 6 || res.bombsExploded) {
      const ids = props.beeIds?.length ? props.beeIds : ["zhuzha"];
      const z = { key: zipId.current++, id: ids[Math.floor(Math.random() * ids.length)], dir: (Math.random() < 0.5 ? 1 : -1) as 1 | -1, y0: size.height * (0.25 + Math.random() * 0.45), big: len >= 10 || res.bombsExploded > 1 };
      setTimeout(() => setZips((q) => [...q.slice(-1), z]), 180);
    }
    if (res.ghostCaught) {
      const g = res.removed.find((rm) => rm.cell.ghost)!;
      const gc = cellCenter(g.pos.c, g.pos.r, s, k);
      setTimeout(() => addText(gc.x, gc.y - H * 0.2, t("game.ghost"), "#3FA88C", true), 120);
      hSuccess();
    }
    if (res.newBomb) setTimeout(() => hTick(), 300);
    if (res.shuffled) {
      setTimeout(() => { addText(size.width / 2, size.height * 0.55, t("game.shuffling"), C.brown, true); setPulse((x) => x + 1); }, 450);
    }

    // stats
    const sm = summary.current;
    sm.score += res.score;
    sm.chains.push(len);
    sm.bombs += res.bombsExploded;
    res.removed.forEach((rm) => { if (rm.cell.kind === "n") sm.cellsByColor[rm.cell.color]++; });
    sm.pumpkins! += res.pumpkins;
    if (res.ghostCaught) sm.ghosts! += 1;
    if (eventOn) setEvPoints(sm.pumpkins! * POINTS.pumpkin + sm.ghosts! * POINTS.ghost);
    else if (flakesOn) setEvPoints(sm.pumpkins!);
    sm.marks = (sm.marks ?? 0) + res.marks;
    if (marksOn) setEvPoints(sm.marks);
    // snowflake marks / tiles: float +1 ❄ over each collected cell so the reward is unmistakable
    const flakeCells = res.removed.filter((rm) => rm.cell.mark || (flakesOn && rm.cell.kind === "pumpkin"));
    flakeCells.forEach((rm, j) => { const rc = cellCenter(rm.pos.c, rm.pos.r, s, k); setTimeout(() => addText(rc.x, rc.y - H * 0.25, "+1 ❄", "#2A82D9"), 110 + 55 * j); });
    // thawed ice: a light-blue bonus over each cell
    res.thawed.forEach((tp, j) => { const tc = cellCenter(tp.c, tp.r, s, k); setTimeout(() => addText(tc.x, tc.y - H * 0.2, `+${ICE_BONUS}`, "#3B8BD9"), 160 + 60 * j); });

    setCombo(len >= 5 ? comboNow + 1 : 0);
    setScore(sm.score);
    setStarsNow(starsFor(sm.score));
    setBoard(res.board);
    setMovesLeft((m) => {
      const n = m - 1;
      if (n <= 5 && n > 0) {
        Animated.sequence([
          Animated.timing(movesPulse, { toValue: 1.25, duration: 110, useNativeDriver: true }),
          Animated.spring(movesPulse, { toValue: 1, useNativeDriver: true, bounciness: 14 }),
        ]).start();
      }
      return n;
    });
  }, [combo, props.rules, props.beeIds, s, k, H, size.width, size.height, addText, shake, movesPulse, eventOn, flakesOn, marksOn]);

  // ----- end of round -----
  const onFinishRef = useRef(props.onFinish);
  onFinishRef.current = props.onFinish;
  const ended = useRef(false);
  const endRound = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    const reward = onFinishRef.current({ ...summary.current });
    setResult({ reward, score: summary.current.score });
    hSuccess();
  }, []);
  useEffect(() => {
    if (movesLeft > 0 || result) return;
    const t = setTimeout(endRound, 1100);
    return () => clearTimeout(t);
  }, [movesLeft, result, endRound]);

  // hardware back: ask before leaving a running round
  const onExitRef = useRef(props.onExit);
  onExitRef.current = props.onExit;
  useEffect(() => {
    const sub = addBackListener(() => {
      if (result || movesLeft <= 0) { if (result) onExitRef.current(); return true; }
      setQuitAsk((q) => !q);
      return true;
    });
    return () => sub.remove();
  }, [result, movesLeft]);

  // ----- touch -----
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const touch = useCallback((px: number, py: number) => {
    const pos = hitTest(px - offset.current.x, py - offset.current.y, s, 0.82, k);
    if (!pos) return;
    const cur = pathRef.current;
    const next = stepPath(boardRef.current, cur, pos);
    if (next !== cur) {
      pathRef.current = next;
      setPath(next);
      hTick();
    }
  }, [s, k]);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !finishedRef.current && !busy.current,
    onMoveShouldSetPanResponder: () => !finishedRef.current && !busy.current,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const ne = e.nativeEvent;
      offset.current = { x: ne.pageX - ne.locationX, y: ne.pageY - ne.locationY };
      pathRef.current = [];
      touch(ne.pageX, ne.pageY);
    },
    onPanResponderMove: (e) => touch(e.nativeEvent.pageX, e.nativeEvent.pageY),
    onPanResponderRelease: () => {
      const p = pathRef.current;
      pathRef.current = [];
      setPath([]);
      if (p.length) commitRef.current(p);
    },
    onPanResponderTerminate: () => { pathRef.current = []; setPath([]); },
  }), [touch]);

  // ----- derived render data -----
  const snap = WEB ? EMPTY_SNAP : pathStore.get();
  const { pc, sel: selected } = snap;
  const hintSet = useMemo(() => new Set(hint.map((p) => p.c * 100 + p.r)), [hint]);

  const isDaily = props.mode !== "free";
  const STARS = props.mode === "weekend" ? WEEKEND_STARS : DAILY_STARS;
  const showHint = () => {
    if (busy.current || finished || pathRef.current.length || (!hintedThisMove && hintsLeft <= 0)) { hError(); return; }
    const best = findBestPath(boardRef.current, 8, 5000);
    if (best.length >= 3) {
      const shown = best.slice(0, Math.min(best.length, 6));
      if (!hintedThisMove) {
        setHintsLeft((n) => Math.max(0, n - 1));
        setHintedThisMove(true);
      }
      hLight();
      setHint(shown);
      setHintRun((r) => r + 1);
      setHintBanner(shown.length);
      if (hintTimer.current) clearTimeout(hintTimer.current);
      hintTimer.current = setTimeout(() => setHintBanner(0), 2600);
    } else hError();
  };
  useEffect(() => () => { if (hintTimer.current) clearTimeout(hintTimer.current); }, []);
  const bestChain = summary.current.chains.reduce((m, n) => (n > m ? n : m), 0);
  const nextStar = isDaily ? STARS.find((x) => x > score) : undefined;
  const toGoal = isDaily ? (nextStar !== undefined ? nextStar - score : 0) : Math.max(0, props.best - score);
  const shuffle = () => {
    if (busy.current || finished || !props.onShuffle || !props.onShuffle()) { hError(); return; }
    hLight(); setPath([]); setHint([]);
    setBoard((b) => shuffleBoard(b));
  };
  const maxBar = isDaily ? STARS[2] * 1.12 : Math.max(props.best, 1000);

  return (
    <View onLayout={(e) => setContainerW(e.nativeEvent.layout.width)} style={[styles.root, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 8 }]}>
      {/* top bar: moves on the left, score in the middle, exit on the right (matches Cocoa Sort) */}
      <View style={[styles.hud, { width: size.width + 12 }]}>
        <View style={styles.top}>
          <Animated.View style={[styles.moves, movesLeft <= 5 && { backgroundColor: C.red }, { transform: [{ scale: movesPulse }] }]} accessibilityLabel={t("game.movesLeft", { n: movesLeft })}>
            <Text style={[F.black, { fontSize: 22, lineHeight: 25, color: isNight() && movesLeft > 5 ? "#4A2C12" : "#fff" }]}>{Math.max(0, movesLeft)}</Text>
            <Text style={[F.xbold, { fontSize: 9, lineHeight: 11, color: isNight() && movesLeft > 5 ? "#4A2C12" : "#fff", opacity: 0.9 }]}>{t("game.movesCaps")}</Text>
          </Animated.View>
          <View style={{ flex: 1, alignItems: "center" }}>
            <Txt v="tiny" color={C.dim}>{props.title.toUpperCase()}</Txt>
            <CountUp value={score} duration={450} style={[F.black, { fontSize: 30, lineHeight: 34, color: C.text }]} />
          </View>
          <View style={styles.topSide}>
            <Press onPress={() => (finished ? props.onExit() : setQuitAsk(true))} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={t("game.exit")}>
              <Image source={ART.close} style={{ width: 16, height: 16, tintColor: C.brown }} />
            </Press>
          </View>
        </View>
        {/* score bar */}
        <View style={{ marginTop: 8 }} onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
          <Bar progress={score / maxBar} height={12} color={C.honey} />
          {isDaily ? STARS.map((t, i) => (
            <View key={i} style={{ position: "absolute", left: (t / maxBar) * barW - 11, top: -5 }}>
              <Image source={starsNow > i ? ART.star : ART.starOff} style={{ width: 22, height: 22 }} />
            </View>
          )) : props.best > 0 ? (
            <View style={{ position: "absolute", right: 6, top: -2 }}><Txt v="tiny" color={C.honeyDark}>{t("game.best", { n: fmt(props.best) })}</Txt></View>
          ) : null}
        </View>
        {/* #76: the round stats, the event counter and the colour of the day in the top panel */}
        <View style={styles.stats}>
          <Stat small={narrow} label={t("game.statCombo")} icon={ART.flame} dim={!combo} value={`×${1 + 0.25 * combo}`} a11y={`${t("game.statCombo")}: ×${1 + 0.25 * combo}`} />
          <Stat small={narrow} label={t("game.statBest")} value={bestChain ? `${bestChain}` : "–"} a11y={`${t("game.statBest")}: ${bestChain}`} />
          <Stat small={narrow} label={isDaily ? t("game.statToStar") : t("game.statToBest")} icon={ART.starOff} value={isDaily && nextStar === undefined ? "✓" : fmt(toGoal)}
            a11y={`${isDaily ? t("game.statToStar") : t("game.statToBest")}: ${fmt(toGoal)}`} />
          {flakesOn || marksOn ? <Stat small={narrow} label={t("win.statFlakes")} icon={ART.flake} value={`${evPoints}`} color={K.fg("#2E6FA8")} a11y={`${t("win.flakes")}: ${evPoints}`} /> : null}
          {eventOn ? <Stat icon={ART.point} value={`${evPoints}`} color={K.fg("#C25E00")} a11y={t("ev.pointsLabel", { n: evPoints })} /> : null}
          {props.dayColor ? (
            <Stat icon={ART.cells[props.dayColor.color]} dim={!props.dayColor.active} value={props.dayColor.active ? "×1.5" : ""}
              a11y={props.dayColor.active ? `${t("pz.dayColor")}: ${colorName(props.dayColor.color)} ×1.5` : `${t("pz.dayColor")}: ${t("game.dayColorOff")}`} />
          ) : null}
        </View>
        {/* the chain being drawn floats in the breathing space between the panel and the board */}
        <View pointerEvents="none" style={styles.chainFloat}><ChainChip store={pathStore} given={snap} bombAt={props.rules.bombAt} hintBanner={hintBanner} /></View>
      </View>

      {/* board */}
      <Animated.View style={[styles.boardWrap, WEB_LAYER, { width: size.width + 12, height: size.height + 12, transform: [{ translateX: shake }] }]}>
        <View
          {...responder.panHandlers}
          accessibilityLabel={t("game.board")}
          nativeID="bzz-board"
          style={[{ width: size.width, height: size.height, overflow: "hidden" }, WEB_NO_GESTURES]}
        >
          {slotLayer}
          {layout.map((l) => (
            <CellView
              key={l.cell.id}
              cell={l.cell}
              x={l.x}
              y={l.y}
              startY={l.startY}
              delay={l.delay}
              s={s}
              k={k}
              selected={selected.has(l.c * 100 + l.r)}
              dim={pc !== null && !isJoker(l.cell) && l.cell.color !== pc && !selected.has(l.c * 100 + l.r)}
              hint={hintSet.has(l.c * 100 + l.r)}
              pulse={pulse}
              store={WEB ? pathStore : undefined}
              pos={l.c * 100 + l.r}
            />
          ))}
          {/* hint guide & drag path */}
          {hint.length >= 3 && path.length === 0 ? <HintLine path={hint} run={hintRun} s={s} k={k} /> : null}
          <PathLine store={pathStore} given={snap} s={s} k={k} />
          {pops.map((fx) => <Pop key={fx.key} fx={fx} onDone={removePop} />)}
          {texts.map((t) => <FloatText key={t.id} {...t} onDone={removeText} />)}
        </View>
        <View pointerEvents="none" style={{ position: "absolute", left: 6, top: 6, width: size.width, height: size.height }}>
          {zips.map((z) => (
            <ZipBee key={z.key} id={z.id} w={size.width} h={size.height} dir={z.dir} y0={z.y0} big={z.big} level={props.beeLevels?.[z.id] ?? 1}
              onEnd={() => setZips((q) => q.filter((x) => x.key !== z.key))} />
          ))}
        </View>
      </Animated.View>
      {/* bottom full-width actions: limited Hint button (and Shuffle in free play when in stock) */}
      {!finished ? (
        <View style={[styles.actions, { width: size.width + 12 }]}>
          <GameButton
            small
            title={t("game.hintN", { n: hintsLeft })}
            color="honey"
            disabled={hintsLeft <= 0 && !hintedThisMove}
            onPress={showHint}
            style={{ flex: 1 }}
            label={`${t("game.hintBtn")}: ${t("game.hintBtnSub")} (${hintsLeft})`}
          />
          {props.mode === "free" && (props.shuffles ?? 0) > 0 ? (
            <GameButton small title={t("game.shuffleN", { n: props.shuffles ?? 0 })} icon={ART.boostShuffle} color="white" onPress={shuffle} style={{ flex: 1 }} label={t("game.shuffleLabel", { n: props.shuffles ?? 0 })} />
          ) : null}
        </View>
      ) : null}
      {/* leftover screen space under the board: how to play, when there is room for it */}
      <View style={{ flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" }} onLayout={(e) => setDockH(e.nativeEvent.layout.height)}>
        {dockH >= 44 ? (
          <View style={[styles.howTo, { backgroundColor: props.night || isNight() ? "rgba(28,18,48,0.6)" : "rgba(255,248,234,0.85)" }]}>
            <Txt v="small" color={props.night ? NIGHT_DIM : C.dim} center>
              {isDaily ? t("game.hintDaily") : t("game.hintFree", { n: props.rules.bombAt })}
            </Txt>
          </View>
        ) : null}
      </View>

      {/* quit confirm */}
      <Overlay visible={quitAsk && !result} onClose={() => setQuitAsk(false)}>
        <Txt v="h2" center>{t("game.quitQ")}</Txt>
        <Txt v="body" color={C.dim} center style={{ marginTop: 6, marginBottom: 18 }}>
          {t("game.quitSub")}
        </Txt>
        <GameButton title={t("game.end")} color="honey" onPress={() => { setQuitAsk(false); endRound(); }} />
        <GameButton title={t("game.keep")} color="white" style={{ marginTop: 10 }} onPress={() => setQuitAsk(false)} />
      </Overlay>

      {/* results */}
      <Overlay visible={!!result} dismissable={false}
        footer={result ? <ResultButtons mode={props.mode} onExit={props.onExit} onReplay={props.onReplay} /> : null}>
        {result ? <ResultCard mode={props.mode} score={result.score} reward={result.reward} /> : null}
      </Overlay>
    </View>
  );
}

/** pinned under the result card (Overlay footer): always visible, however short the screen */
function ResultButtons({ mode, onExit, onReplay }: { mode: RoundMode; onExit: () => void; onReplay: () => void }) {
  const daily = mode !== "free";
  return (
    <View style={{ alignSelf: "stretch", gap: 10 }}>
      <GameButton title={daily ? t("game.done") : t("game.again")} color={daily ? "honey" : "green"} onPress={daily ? onExit : onReplay} />
      <GameButton title={daily ? t("game.replay") : t("game.menu")} color="white" onPress={daily ? onReplay : onExit} />
    </View>
  );
}

function ResultCard({ mode, score, reward }: { mode: RoundMode; score: number; reward: RoundReward }) {
  // short viewports (Telegram Mini App, small phones): a more compact card so it usually fits without scrolling
  const tight = useWindowDimensions().height < 760;
  const bee = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(bee, { toValue: 1, useNativeDriver: true, bounciness: 12, speed: 6 }).start(); }, [bee]);
  const daily = mode !== "free";
  const STARS = mode === "weekend" ? WEEKEND_STARS : DAILY_STARS;
  const title = daily
    ? reward.stars === 3 ? t("game.perfect") : reward.stars > 0 ? t("game.solved") : t("game.almost")
    : reward.record ? t("game.record") : t("game.over");
  return (
    <View style={{ alignItems: "center" }} accessibilityLabel={t("game.results")}>
      <Animated.Image source={ART.honey} style={{ width: tight ? 52 : 72, height: tight ? 52 : 72, transform: [{ scale: bee }] }} />
      <Txt v="h1" center style={{ marginTop: tight ? 2 : 6 }}>{title}</Txt>
      {daily ? <View style={{ marginTop: tight ? 6 : 10 }}><Stars n={reward.stars} size={tight ? 38 : 46} gap={8} animate /></View> : null}
      <Txt v="tiny" color={C.dim} style={{ marginTop: tight ? 8 : 14 }}>{t("game.points")}</Txt>
      <CountUp value={score} duration={900} style={[F.black, { fontSize: 40, lineHeight: 46, color: C.text }]} />
      {daily && reward.stars === 0 ? <Txt v="small" color={C.dim} center>{t("game.needForStar", { n: fmt(STARS[0]) })}</Txt> : null}
      <View style={styles.rewardRow}>
        <View style={styles.rewardItem}>
          <Image source={ART.honey} style={{ width: 34, height: 34 }} />
          <CountUp value={reward.honey} duration={1100} format={(n) => "+" + fmt(n)} style={[F.black, { fontSize: 22, color: C.honeyDark }]} />
        </View>
        {reward.jelly > 0 ? (
          <View style={styles.rewardItem}>
            <Image source={ART.jelly} style={{ width: 34, height: 34 }} />
            <Text style={[F.black, { fontSize: 22, color: C.jelly }]}>+{reward.jelly}</Text>
          </View>
        ) : null}
        {reward.flakes ? (
          <View style={styles.rewardItem} accessibilityLabel={`${t("win.flakes")}: +${reward.flakes}`}>
            <Image source={ART.flake} style={{ width: 34, height: 30 }} resizeMode="contain" />
            <Text style={[F.black, { fontSize: 22, color: K.fg("#2E6FA8") }]}>+{reward.flakes}</Text>
          </View>
        ) : null}
        {reward.points ? (
          <View style={styles.rewardItem} accessibilityLabel={t("ev.pointsLabel", { n: reward.points })}>
            <Image source={ART.point} style={{ width: 34, height: 34 }} />
            <Text style={[F.black, { fontSize: 22, color: K.fg("#C25E00") }]}>+{reward.points}</Text>
          </View>
        ) : null}
      </View>
      {reward.boxes.length ? (
        <View style={[styles.rewardRow, { marginTop: 10 }]} accessibilityLabel={t("game.combsLabel", { list: reward.boxes.map((b) => BOX_INFO[b].name).join(", ") })}>
          {reward.boxes.map((b, i) => (
            <View key={i} style={styles.rewardItem}><Image source={boxArt(b)} style={{ width: 38, height: 38 }} /><Txt v="small">{BOX_INFO[b].name}</Txt></View>
          ))}
        </View>
      ) : null}
      {reward.froze ? <Txt v="small" color={K.fg("#3B7CC4")} center style={{ marginTop: 6 }}>{t("game.froze")}</Txt> : null}
      {mode === "daily" && reward.stars > 0 && reward.streak > 0 ? (
        <View style={[styles.chip, { marginTop: 10 }]}>
          <Image source={ART.flame} style={{ width: 18, height: 18 }} />
          <Txt v="small" color={C.honeyDark}>{t("game.streak", { n: reward.streak })}</Txt>
        </View>
      ) : null}
    </View>
  );
}

const NIGHT_DIM = "#E4D8FF";
/** web: the board is its own compositing layer, so tile motion repaints only the board, not the scene art under it */
const WEB_LAYER = WEB ? ({ willChange: "transform" } as ViewStyle) : null;
/** web: drags on the board never pan / zoom / double-tap-zoom the page (the CSS rule in postprocess.py covers the export too) */
const WEB_NO_GESTURES = WEB ? ({ touchAction: "none" } as unknown as ViewStyle) : null;
const styles = themed(() => StyleSheet.create({
  root: { flex: 1, alignItems: "center" }, // background: App (C.bg, or the event backdrop)
  hud: { zIndex: 2, marginBottom: 14, backgroundColor: K.bg("rgba(255,250,238,0.95)"), borderRadius: 24, padding: 8, paddingBottom: 10, borderWidth: 2, borderColor: K.bd("rgba(255,255,255,0.9)"), ...shadow },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  topSide: { width: 56, alignItems: "flex-end", justifyContent: "center" },
  iconBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: K.bg("#FFF0D2"), alignItems: "center", justifyContent: "center" },
  moves: { width: 56, height: 48, borderRadius: 16, backgroundColor: C.honeyDeep, alignItems: "center", justifyContent: "center" },
  stats: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 10, paddingTop: 8, borderTopWidth: 1.5, borderTopColor: C.line },
  stat: { flex: 1, minWidth: 0, alignItems: "center" },
  actions: { flexDirection: "row", gap: 10, marginTop: 12 },
  howTo: { marginHorizontal: 24, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14 },
  chainFloat: { position: "absolute", left: 0, right: 0, bottom: -20, alignItems: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: K.bg("#FFF"), borderRadius: 14, paddingHorizontal: 10, height: 28, ...shadow, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  boardWrap: { backgroundColor: C.board, borderRadius: 26, padding: 6, borderWidth: 3, borderColor: C.boardEdge },
  floatText: { textShadowColor: "#fff", textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } },
  rewardRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 14, marginTop: 14 },
  rewardItem: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: K.bg("#FFF"), borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, ...shadow, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
}));
