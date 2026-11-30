import { t } from "../i18n";
import { shownDecos } from "../logic/game";
import { DecorSpots, Spot } from "../ui/DecorSpots";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Image, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { GameState, cap, canBuildAt, clockRolledBack, combActionCost, level, rate, upgradeCostFor } from "../logic/game";
import { capHours, combRate, MAX_COMB_LEVEL, msUntilFull, UPGRADES, UpgradeId } from "../logic/economy";
import { HIVE_SLOTS, hiveCenter } from "../logic/hex";
import { boostsFor } from "../logic/bees";
import { ART } from "../ui/art";
import { BeeSprite } from "../ui/BeeSprite";
import { sinRange, useAnimActive, useCycle } from "../ui/anim";
import { buildFlight } from "../logic/flight";
import { C, F, shadow, K, themed, activeCard } from "../ui/theme";
import { Bar, Card, CloseBtn, fmt, GameButton, Overlay, Press, Txt, useTopPad, useBottomPad, Glow } from "../ui/components";
import { centerOf, Pt } from "../ui/Fly";
import { duration, rateFmt } from "../ui/format";

const SQ3 = Math.sqrt(3);
const UP_ICON: Record<UpgradeId, React.ReactNode> = {
  workers: <BeeSprite id="zhuzha" size={44} flap={false} />,
  storage: <Image source={ART.honey} style={{ width: 40, height: 40 }} />,
  flowers: <Image source={ART.cells[2]} style={{ width: 40, height: 40 }} />,
  queen: <BeeSprite id="margo" size={44} flap={false} />,
};

interface Props {
  /** a dark scene (event night, winter evening): light text on the scene */
  night?: boolean;
  s: GameState;
  now: number;
  onCollect: (from: Pt | null) => void;
  onComb: (slot: number) => boolean;
  onUpgrade: (id: UpgradeId) => boolean;
  onToggleDeco: (id: string) => void;
  onShop: () => void;
  banner?: React.ReactNode;
  /** bumps on every honey collect: hive bees hop and spin */
  cheer?: number;
}

function CombTile({ slot, lvl, x, y, s, state, selected, onPress }: {
  slot: number; lvl: number; x: number; y: number; s: number; state: "built" | "open" | "locked"; selected: boolean; onPress: () => void;
}) {
  const sc = useRef(new Animated.Value(1)).current;
  const prev = useRef(lvl);
  const [plus, setPlus] = useState(0);
  const fl = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (lvl > prev.current) {
      sc.setValue(0.7);
      Animated.spring(sc, { toValue: 1, useNativeDriver: true, bounciness: 16, speed: 12 }).start();
      setPlus((p) => p + 1);
      fl.setValue(0);
      Animated.timing(fl, { toValue: 1, duration: 800, useNativeDriver: true, easing: Easing.out(Easing.cubic) }).start();
    }
    prev.current = lvl;
  }, [lvl, sc, fl]);
  const w = 2 * s * 0.96, h = SQ3 * s * 0.96;
  const src = state === "built" ? ART.comb : state === "open" ? ART.combEmpty : ART.combLocked;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={state === "built" ? t("hive.combLabel", { slot: slot + 1, lvl }) : state === "open" ? t("hive.emptyLabel", { slot: slot + 1 }) : t("hive.lockedLabel", { slot: slot + 1 })}
      style={{ position: "absolute", left: x - w / 2, top: y - h / 2, width: w, height: h }}
    >
      <Animated.View style={{ width: w, height: h, opacity: state === "locked" ? 0.45 : 1, transform: [{ scale: Animated.multiply(sc, selected ? 1.08 : 1) }] }}>
        <Image source={src} style={{ width: w, height: h }} />
        {state === "built" ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <View style={styles.lvlCenter}><Text style={[F.black, styles.lvlText, { fontSize: s * 0.5 }]}>{lvl}</Text></View>
          </View>
        ) : state === "open" ? (
          <View style={[StyleSheet.absoluteFill, styles.lvlCenter]} pointerEvents="none">
            <Text style={[F.black, { fontSize: s * 0.7, color: K.fg("#D9A54C"), lineHeight: s * 0.8 }]}>+</Text>
          </View>
        ) : null}
      </Animated.View>
      {plus ? (
        <Animated.View pointerEvents="none" style={{
          position: "absolute", left: 0, right: 0, top: -6, alignItems: "center",
          opacity: fl.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateY: fl.interpolate({ inputRange: [0, 1], outputRange: [0, -34] }) }],
        }}>
          <Text style={[F.black, styles.lvlText, { fontSize: 18, color: C.green }]}>{lvl === 1 ? t("hive.built") : t("hive.plusLvl")}</Text>
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

/** A bee flying a pre-computed curved loop around the hive, sometimes landing on a comb to work. */
function HiveBee({ id, seed, w, h, size, land, cheer, on, level, skin }: {
  id: string; seed: number; w: number; h: number; size: number; land: Pt | null; cheer: number; on: boolean; level: number; skin?: string;
}) {
  const path = useMemo(() => buildFlight({ w, h, seed, land, margin: size * 0.45, speed: 70 + (seed % 5) * 9 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w, h, seed, size, land?.x, land?.y]);
  const v = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  const hop = useRef(new Animated.Value(0)).current;
  useCycle(v, path.duration, on, (seed % 997) / 997);
  useCycle(bob, 780 + (seed % 7) * 70, on, (seed % 13) / 13);
  const firstCheer = useRef(cheer);
  useEffect(() => {
    if (cheer === firstCheer.current) return;
    hop.setValue(0);
    const a = Animated.timing(hop, { toValue: 1, duration: 950, delay: (seed % 6) * 70, easing: Easing.out(Easing.quad), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [cheer, hop, seed]);
  const anim = useMemo(() => {
    const t = path.t;
    const half = size / 2;
    const rest = v.interpolate({ inputRange: t, outputRange: path.rest });
    const flip = v.interpolate({ inputRange: t, outputRange: path.flip });
    return {
      x: v.interpolate({ inputRange: t, outputRange: path.x.map((p) => p - half) }),
      y: v.interpolate({ inputRange: t, outputRange: path.y.map((p) => p - half) }),
      rot: v.interpolate({ inputRange: t, outputRange: path.rot.map((r) => `${r}deg`) }),
      turn: v.interpolate({ inputRange: t, outputRange: path.yaw }),
      bobY: Animated.multiply(bob.interpolate(sinRange(size * 0.07)), Animated.subtract(1, rest)),
      rest,
      look: flip.interpolate({ inputRange: [-1, 1], outputRange: [-size * 0.035, size * 0.035] }),
      hopY: hop.interpolate({ inputRange: [0, 0.3, 0.55, 0.8, 1], outputRange: [0, -size * 0.55, -size * 0.1, -size * 0.25, 0] }),
      spin: hop.interpolate({ inputRange: [0, 0.55, 1], outputRange: ["0deg", "360deg", "360deg"] }),
      pop: hop.interpolate({ inputRange: [0, 0.3, 0.6, 1], outputRange: [1, 1.25, 0.95, 1] }),
    };
  }, [path, v, bob, hop, size]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: "absolute", left: 0, top: 0, width: size, height: size,
      transform: [
        { translateX: anim.x }, { translateY: anim.y }, { translateY: anim.bobY }, { translateY: anim.hopY },
        { rotate: anim.rot }, { rotate: anim.spin }, { scale: anim.pop },
      ],
    }}>
      <BeeSprite id={id} size={size} seed={seed} rest={anim.rest} face={{ lookX: anim.look }} turn={anim.turn} level={level} skin={skin} />
    </Animated.View>
  );
}

const hash = (str: string, i: number) => { let x = 2166136261 ^ i; for (let k = 0; k < str.length; k++) x = Math.imul(x ^ str.charCodeAt(k), 16777619); return (x >>> 0) % 100000 + 1; };

/** hive decorations stand in the free corners around the comb field */
const HIVE_SPOTS: Spot[] = [
  { id: "flags", x: 0.14, y: 0.19, h: 0.19 },
  { id: "lanterns", x: 0.87, y: 0.22, h: 0.22 },
  { id: "barrel", x: 0.11, y: 0.99, h: 0.22 },
  { id: "fountain", x: 0.88, y: 0.99, h: 0.24 },
  // v1.6 jack-o'-lanterns from garden pumpkins
  { id: "jack1", x: 0.27, y: 0.99, h: 0.16 },
  { id: "jack2", x: 0.73, y: 0.99, h: 0.16, flip: true },
  { id: "jack3", x: 0.28, y: 0.17, h: 0.12 },
  { id: "jack4", x: 0.72, y: 0.17, h: 0.12, flip: true },
];

// last measured layout survives remounts (switching Hive ⇄ Garden/other tabs), so the comb field
// is sized right on the very first frame instead of jumping when onLayout reports the real height
const lastLayout = { w: 0, h: 0, banner: 0 };

export default function HiveScreen({ s, now, onCollect, onComb, onUpgrade, onToggleDeco, onShop, banner, cheer = 0, night }: Props) {
  const { width: winW, height: winH } = useWindowDimensions();
  const [containerW, setContainerW] = useState(lastLayout.w || winW);
  const [containerH, setContainerH] = useState(lastLayout.h || winH);
  const [bannerRaw, setBannerH] = useState(lastLayout.banner);
  const bannerH = banner ? bannerRaw : 0;
  const topPad = useTopPad(), bottomPad = useBottomPad();
  const [sel, setSel] = useState<number | null>(null);
  const collectRef = useRef<View>(null);
  const areaW = Math.max(1, Math.min(containerW, 520) - 32);
  // the comb field shrinks on short screens so the honey meter and Collect stay on the first screen above the tab bar
  // (room: top/bottom pads, a banner, the level sign + bottom decorations (92), the meter (~96) and the gaps)
  const roomH = containerH - topPad - bottomPad - 16 - (bannerH ? bannerH + 14 : 0) - 92 - 96 - 14;
  const hs = Math.max(26, Math.min(areaW / 10.2, 40, (roomH - 24) / (SQ3 * 5)));
  const areaH = SQ3 * hs * 5 + 24;
  const r = rate(s), c = cap(s);
  const hours = capHours(s.upgrades.storage, boostsFor(s.bees, s.beeLevels).capHours);
  const full = msUntilFull(s.hive, r, hours);
  const stored = Math.floor(s.hive.stored);
  const isFull = stored >= c && c > 0;
  const rolled = clockRolledBack(s, now);

  const glow = useRef(new Animated.Value(0)).current;
  const activeNow = useAnimActive();
  useCycle(glow, 1200, isFull && activeNow);
  useEffect(() => { if (!isFull) glow.setValue(0); }, [isFull, glow]);

  const tiles = useMemo(() => HIVE_SLOTS.map((p, i) => {
    const { x, y } = hiveCenter(p.q, p.r, hs);
    const lvl = s.hive.combs[i];
    const st: "built" | "open" | "locked" = lvl > 0 ? "built" : canBuildAt(s, i) ? "open" : "locked";
    return { i, x: x + areaW / 2, y: y + areaH / 2, lvl, st };
  }), [s, hs, areaW, areaH]);

  const act = activeNow;
  const beeSize = Math.round(Math.max(34, Math.min(46, hs * 0.95)));
  const builtKey = tiles.filter((t) => t.st === "built").map((t) => t.i).join(",");
  const flyers = useMemo(() => {
    const owned = s.bees.length ? s.bees : ["zhuzha"];
    const built = tiles.filter((t) => t.st === "built");
    // web (Telegram) animates on the JS thread: fewer bees keep it smooth on mid-range phones
    const n = Math.min(Platform.OS === "web" ? 4 : 8, Math.max(3, built.length + 1));
    // land on distinct built combs, spread over the hive
    const order = built.map((t, k) => ({ t, h: hash("comb", t.i * 31 + k) })).sort((a, b) => a.h - b.h).map((o) => o.t);
    let li = 0;
    return Array.from({ length: n }, (_, i) => {
      const id = owned[i % owned.length];
      const seed = hash(id, i);
      const comb = i % 2 === 1 && li < order.length ? order[li++] : null;
      return { key: `${id}-${i}`, id, seed, land: comb ? { x: comb.x, y: comb.y - hs * 0.25 } : null };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.bees.join(","), builtKey, hs, areaW, areaH]);

  const top = useTopPad();

  const bottom = useBottomPad();
  return (
    <View style={{ flex: 1 }} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; lastLayout.w = width; lastLayout.h = height; setContainerW(width); setContainerH(height); }}>
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 16 + top, paddingBottom: bottom, gap: 14 }} showsVerticalScrollIndicator={false}>
      {rolled ? (
        <Card style={{ backgroundColor: K.bg("#FFE7DF"), padding: 12 }}>
          <Txt v="small" color={C.red}>{t("hive.rollback")}</Txt>
        </Card>
      ) : null}

      {banner ? <View onLayout={(e) => { lastLayout.banner = Math.round(e.nativeEvent.layout.height); setBannerH(lastLayout.banner); }}>{banner}</View> : null}
      {/* hive: free-standing comb field on the meadow */}
      <View style={[styles.hiveArea, { height: areaH + 64 + 28 }]}>{/* +28: the bottom decorations and their empty-spot rings stand below the field */}
        {/* level + production as one sign above the hive */}
        <View style={styles.plaque} accessibilityLabel={`${t("hv.level", { n: level(s) })} · ${t("hive.rate", { r: rateFmt(r) })}`}>
          <View style={styles.plaqueHex}>
            <Image source={ART.comb} style={{ position: "absolute", width: 40, height: 35 }} />
            <Text style={[F.black, styles.lvlText, { fontSize: 17 }]}>{level(s)}</Text>
          </View>
          <View>
            <Txt v="tiny" color={C.dim} style={F.xbold}>{t("hv.level", { n: level(s) })}</Txt>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <Txt v="h3" color={C.honeyDark} style={{ fontSize: 17 }}>+{rateFmt(r)}</Txt>
              <Image source={ART.honey} style={{ width: 16, height: 16 }} />
              <Txt v="small" color={C.honeyDark} style={F.xbold}>{t("hv.perHour")}</Txt>
            </View>
          </View>
        </View>
        <Pressable style={{ width: areaW, height: areaH }} onPress={() => setSel(null)} accessibilityLabel={t("hive.label")}>
          {tiles.map((t) => (
            <CombTile key={t.i} slot={t.i} lvl={t.lvl} x={t.x} y={t.y} s={hs} state={t.st} selected={sel === t.i}
              onPress={() => setSel(sel === t.i ? null : t.i)} />
          ))}
          <DecorSpots dark={night} s={s} place="hive" spots={HIVE_SPOTS} w={areaW} h={areaH} onToggle={onToggleDeco} onShop={onShop} />
          {flyers.map((b) => <HiveBee key={b.key} id={b.id} seed={b.seed} w={areaW} h={areaH} size={beeSize} land={b.land} cheer={cheer} on={act} level={s.beeLevels[b.id] ?? 1} skin={s.beeSkins[b.id]} />)}
        </Pressable>
      </View>

      {/* selected comb or storage */}
      {sel !== null ? (
        <CombPanel s={s} slot={sel} onAction={() => onComb(sel)} onClose={() => setSel(null)} />
      ) : null}

      {/* honey in the hive: how much, how full, when full, and the one big Collect */}
      <Animated.View style={[styles.meter, shadow, isFull && { borderColor: C.honeyDeep }, activeCard()]}>
        <Glow radius={26} />
        <View style={styles.jarBox}>
          <Image source={ART.honey} style={{ width: 46, height: 46, transform: isFull ? [{ rotate: glow.interpolate({ inputRange: [0, 0.25, 0.75, 1], outputRange: ["0deg", "-7deg", "7deg", "0deg"] }) }] : undefined }} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
            <Txt v="h2" style={{ fontSize: 21 }} numberOfLines={1}>{fmt(stored)}</Txt>
            <Txt v="small" color={C.dim} style={F.xbold} numberOfLines={1}>/ {fmt(c)}</Txt>
          </View>
          <Bar progress={c > 0 ? stored / c : 0} height={10} color={isFull ? C.honeyDeep : C.honey} style={{ marginTop: 5 }} />
        </View>
        <View ref={collectRef} collapsable={false}>
          <GameButton
            small
            title={t("hv.collect")}
            icon={ART.honey}
            disabled={stored < 1}
            onPress={async () => onCollect(await centerOf(collectRef.current))}
            label={t("hive.collect")}
            style={{ minWidth: 112 }}
          />
        </View>
      </Animated.View>
      <View style={[styles.when, isFull && { backgroundColor: K.bg("#FFE4DC") }]}>
        <Image source={ART.clock} style={{ width: 14, height: 14, tintColor: isFull ? C.red : C.honeyDark }} />
        <Txt v="tiny" color={isFull ? C.red : C.honeyDark} style={F.xbold} numberOfLines={1}>
          {isFull ? t("hv.fullNow") : full > 0 ? t("hv.fullIn", { d: duration(full) }) : t("hive.stored")}
        </Txt>
      </View>

      {/* upgrades right on the screen: icon, level, what the next level gives, price */}
      {/* #76: a title right on the scene art: it follows the backdrop (not the interface theme) and sits on a soft plate */}
      <View style={[styles.sceneTitle, { backgroundColor: night ? "rgba(28,18,48,0.55)" : "rgba(255,248,234,0.82)" }]}>
        <Txt v="h3" color={night ? "#FFE9C4" : "#4A2C12"}>{t("hive.upgrades")}</Txt>
      </View>
      <View style={styles.upGrid}>
        {UPGRADES.map((u) => {
          const lvl = s.upgrades[u.id];
          const cost = upgradeCostFor(s, u.id);
          const can = cost !== null && s.honey >= cost;
          return (
            <View key={u.id} style={[styles.upCard, shadow, can && { borderColor: K.bd("#BDE8C9") }]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={styles.upIcon}>{UP_ICON[u.id]}</View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  {/* #18: room for two lines of name and description at any level, so a card never changes height (no jumping) */}
                  <Txt v="small" style={[F.black, { minHeight: 34 }]} numberOfLines={2}>{u.name}</Txt>
                  <View style={styles.lvlChip} accessibilityLabel={t("hive.upLevel", { l: lvl, max: u.max })}>
                    <Txt v="tiny" color={C.honeyDark} style={F.black}>{lvl}/{u.max}</Txt>
                  </View>
                </View>
              </View>
              <Txt v="tiny" color={C.dim} numberOfLines={2} style={{ minHeight: 34, marginVertical: 6 }}>{cost !== null ? u.desc(lvl + 1) : u.desc(lvl)}</Txt>
              {cost !== null ? (
                <GameButton small title={fmt(cost)} icon={ART.honey} color={can ? "green" : "white"} disabled={!can} onPress={() => onUpgrade(u.id)} label={t("hive.buy", { name: u.name })} style={{ minWidth: 0 }} />
              ) : <View style={styles.maxChip}><Txt v="small" color={C.green} style={F.black}>{t("c.max")}</Txt></View>}
            </View>
          );
        })}
      </View>
    </ScrollView>
    </View>
  );
}

function CombPanel({ s, slot, onAction, onClose }: { s: GameState; slot: number; onAction: () => void; onClose: () => void }) {
  const lvl = s.hive.combs[slot];
  const cost = combActionCost(s, slot);
  const open = lvl === 0 && canBuildAt(s, slot);
  const locked = lvl === 0 && !open;
  const mult = rate(s) / Math.max(1e-9, s.hive.combs.reduce((a, l) => a + combRate(l), 0));
  const now = combRate(lvl) * (Number.isFinite(mult) && mult > 0 ? mult : 1);
  const next = combRate(lvl + 1) * (Number.isFinite(mult) && mult > 0 ? mult : 1);
  return (
    <Card warm style={{ borderWidth: 2, borderColor: C.honey }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Txt v="h3" style={{ flex: 1 }}>{lvl > 0 ? t("hive.combTitle", { n: lvl }) : locked ? t("hive.lockedCell") : t("hive.emptyCell")}</Txt>
        <Press onPress={onClose} hitSlop={10} accessibilityLabel={t("hive.deselect")}><Image source={ART.close} style={{ width: 14, height: 14, tintColor: C.dim }} /></Press>
      </View>
      <Txt v="small" color={C.dim} style={{ marginTop: 4, marginBottom: 10 }}>
        {locked ? t("hive.growsFromCenter")
          : lvl >= MAX_COMB_LEVEL ? t("hive.maxRate", { r: rateFmt(now) })
          : lvl > 0 ? t("hive.rateUp", { a: rateFmt(now), b: rateFmt(next) }) : t("hive.newComb", { r: rateFmt(next) })}
      </Txt>
      {!locked && cost !== null ? (
        <GameButton
          title={lvl > 0 ? t("hive.upgradeCost", { c: fmt(cost) }) : t("hive.buildCost", { c: fmt(cost) })}
          icon={ART.honey}
          color="green"
          disabled={s.honey < cost}
          sub={s.honey < cost ? t("c.short", { n: fmt(cost - s.honey) }) : undefined}
          onPress={onAction}
          label={lvl > 0 ? t("hive.upgradeLabel") : t("hive.buildLabel")}
        />
      ) : null}
    </Card>
  );
}

const styles = themed(() => StyleSheet.create({
  hiveArea: { alignItems: "center", paddingTop: 4, overflow: "hidden" },
  storeChip: { backgroundColor: K.bg("#FFFAEB"), borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  decoGrass: { flexDirection: "row", alignItems: "flex-end", minHeight: 90 },
  decoSpot: { width: 92, height: 56, borderRadius: 46, borderWidth: 2, borderStyle: "dashed", borderColor: K.bd("rgba(255,255,255,0.9)"), alignItems: "center", justifyContent: "center", alignSelf: "center", marginLeft: 8 },
  plaque: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "center", backgroundColor: K.bg("#FFFAEB"), borderRadius: 22, paddingVertical: 5, paddingLeft: 6, paddingRight: 14, borderWidth: 2, borderColor: K.bd("#F3C66B"), marginBottom: 8, ...shadow },
  plaqueHex: { width: 40, height: 36, alignItems: "center", justifyContent: "center" },
  when: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "center", marginTop: -8, backgroundColor: K.bg("#FFF8E4"), borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  meter: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: K.bg("#FFFBF0"), borderRadius: 24, padding: 12, borderWidth: 2, borderColor: K.bd("#F6DDA6") },
  jarBox: { width: 52, height: 52, borderRadius: 18, backgroundColor: K.bg("#FFF0C9"), alignItems: "center", justifyContent: "center" },
  upGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  upCard: { flexBasis: "47%", flexGrow: 1, backgroundColor: K.bg("#FFFBF0"), borderRadius: 20, padding: 10, borderWidth: 2, borderColor: "transparent" },
  lvlChip: { alignSelf: "flex-start", backgroundColor: K.bg("#FFF0C9"), borderRadius: 8, paddingHorizontal: 6, marginTop: 2 },
  maxChip: { height: 40, borderRadius: 14, backgroundColor: K.bg("#E4F7EA"), alignItems: "center", justifyContent: "center" },
  hiveHead: { flexDirection: "row", alignSelf: "stretch", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14, height: 34 },
  levelChip: { backgroundColor: C.honeyDeep, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4 },
  lvlCenter: { flex: 1, alignItems: "center", justifyContent: "center" },
  sceneTitle: { alignSelf: "flex-start", marginTop: 2, paddingHorizontal: 12, paddingVertical: 3, borderRadius: 12 },
  lvlText: { color: "#7A4300", textShadowColor: "rgba(255,255,255,0.8)", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  upRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  upIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: K.bg("#FFF3D6"), alignItems: "center", justifyContent: "center" },
}));
