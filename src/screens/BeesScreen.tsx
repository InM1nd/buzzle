import { t } from "../i18n";
import { EVENT_SKINS, SKIN_BY_ID, SKINS } from "../logic/loot";
import { ItemIcon } from "../ui/lootUi";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { GameState, beeDisplayName, beeLevel, beeLevelCost, fragmentsFor, graphemes, MAX_BEE_NAME } from "../logic/game";
import { WINTER_BEE } from "../logic/winter";
import { abilityAt, levelCost, BEES, BeeSpecies, LEVEL_HIVE_BONUS, MAX_BEE_LEVEL, Rarity } from "../logic/bees";
import { ART } from "../ui/art";
import { BeeSprite, Hover, Mascot, useFace } from "../ui/BeeSprite";
import { C, F, shadow, K, themed, isNight, activeCard } from "../ui/theme";
import { Bar, CloseBtn, fmt, GameButton, Overlay, Press, Txt, useTopPad, useBottomPad, Glow } from "../ui/components";
import { Text } from "react-native";

/** colours stay raw here (module level runs before the theme is set); K.fg / night tints are applied where they are drawn */
const RARITY: Record<Rarity, { name: string; color: string; bg: string; night: string }> = {
  common: { get name() { return t("rarityBee.common"); }, color: "#7A8A3A", bg: "#EEF5D8", night: "rgba(155,205,90,0.16)" },
  rare: { get name() { return t("rarityBee.rare"); }, color: "#2F7FD0", bg: "#E1EEFC", night: "rgba(90,160,255,0.18)" },
  epic: { get name() { return t("rarityBee.epic"); }, color: "#8A52D6", bg: "#EFE4FF", night: "rgba(167,123,234,0.2)" },
  legendary: { get name() { return t("rarityBee.legendary"); }, color: "#D27A00", bg: "#FFEBC2", night: "rgba(255,181,31,0.18)" },
};

interface Props { s: GameState; onSkin?: (bee: string, skin: string | null) => boolean; onAssemble?: (bee: string) => boolean; onUnlock: (id: string) => boolean; onLevelUp: (id: string) => boolean; onRename?: (id: string, name: string) => boolean; onGarden?: () => void }

export default function BeesScreen({ s, onSkin, onAssemble, onUnlock, onLevelUp, onRename, onGarden }: Props) {
  const [open, setOpen] = useState<BeeSpecies | null>(null);
  const [justUnlocked, setJust] = useState<string | null>(null);
  const [view, setView] = useState<"all" | "outfits">("all");
  const owned = new Set(s.bees);
  const top = useTopPad();
  const bottom = useBottomPad();
  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 16 + top, paddingBottom: bottom }} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Txt v="h1" style={{ flex: 1 }}>{t("bees.title")}</Txt>
          <Txt v="h3" color={C.dim}>{t("bees.count", { a: s.bees.length, b: BEES.length })}</Txt>
        </View>
        <View style={styles.seg}>
          {(["all", "outfits"] as const).map((k) => (
            <Press key={k} onPress={() => setView(k)} style={[styles.segBtn, view === k && styles.segOn]} accessibilityRole="tab" accessibilityState={{ selected: view === k }} accessibilityLabel={t(`bees.seg.${k}`)}>
              <Txt v="h3" color={view === k ? "#fff" : C.text}>{t(`bees.seg.${k}`)}</Txt>
            </Press>
          ))}
        </View>
        {view === "all" ? (
        <>
        <View style={styles.grid3}>
          {BEES.map((b, i) => {
            const has = owned.has(b.id);
            const can = !has && s.jelly >= b.cost;
            const lvl = beeLevel(s, b.id);
            const lc = has ? beeLevelCost(s, b.id) : null;
            const canLvl = !!lc && s.nectar >= lc.nectar && s.jelly >= lc.jelly;
            const custom = has && !!s.beeNames[b.id];
            const shown = beeDisplayName(s, b.id);
            return (
              <View key={b.id} style={styles.cell3}>
              <Press onPress={() => setOpen(b)} style={[styles.card3, shadow, { width: "100%" }, !has && { backgroundColor: isNight() ? C.cardWarm : "#F6EDDC" }, b.id === "zhuzha" && activeCard()]}
                accessibilityRole="button" accessibilityLabel={custom ? `${shown} (${b.name})` : (has ? b.name : t("bees.locked", { name: b.name }))}>
                <Glow on={b.id === "zhuzha"} radius={22} />
                <View style={{ height: 78, alignItems: "center", justifyContent: "center" }}>
                  {has ? <CardBee id={b.id} i={i} level={lvl} skin={s.beeSkins[b.id]} /> : <BeeSprite id={b.id} size={70} tint={isNight() ? "#32296D" : "#DCC7A3"} />}
                  {justUnlocked === b.id ? <Sparkle /> : null}
                </View>
                {canLvl ? <View style={styles.upDot}><Text style={[F.black, { color: "#fff", fontSize: 13, lineHeight: 16 }]}>↑</Text></View> : null}
                <Txt v="h3" numberOfLines={2} center style={{ marginTop: 4, fontSize: 14, minHeight: 36 }}>{has ? shown : b.name}</Txt>
                {has ? (
                  <View style={styles.lvlRow} accessibilityLabel={t("bees.levelOf", { a: lvl, b: MAX_BEE_LEVEL }).replace(" · ", "")}>
                    <Txt v="tiny" color={C.honeyDark} style={{ fontWeight: "900" }}>{t("bees.lvl", { n: lvl })}</Txt>
                    <Bar progress={lvl / MAX_BEE_LEVEL} height={6} color={lvl >= MAX_BEE_LEVEL ? "#E2A400" : C.honey} track="#EADBC2" style={{ flex: 1 }} />
                  </View>
                ) : b.track ? (
                  <View style={styles.costMini}><Image source={ART.flake} style={{ width: 16, height: 14 }} resizeMode="contain" /><Txt v="tiny" color={K.fg("#2E6FA8")}>{t("bees.trackShort")}</Txt></View>
                ) : b.fragments ? (
                  <View style={styles.costMini}><Image source={b.id === WINTER_BEE ? ART.winterFragment : ART.fragment} style={{ width: 14, height: 14 }} /><Txt v="tiny" color={K.fg(b.id === WINTER_BEE ? "#2E6FA8" : "#5B5FC7")}>{Math.min(fragmentsFor(s, b.id), b.fragments)}/{b.fragments}</Txt></View>
                ) : (
                  <View style={[styles.costMini, can && { backgroundColor: C.jelly }]}><Image source={ART.jelly} style={{ width: 14, height: 14 }} /><Txt v="tiny" color={can ? "#fff" : "#8C6FBF"}>{b.cost}</Txt></View>
                )}
              </Press>
              </View>
            );
          })}
        </View>
        </>
        ) : (
          <View style={styles.grid3}>
            {[...SKINS, ...EVENT_SKINS.filter((k) => s.loot.owned.includes(k.id))].filter((k) => k.id !== "headphones").map((k) => {
              const have = s.loot.owned.includes(k.id);
              const wearer = Object.keys(s.beeSkins).find((b) => s.beeSkins[b] === k.id);
              return (
                <View key={k.id} style={styles.cell3}>
                <View style={[styles.card3, shadow, { width: "100%" }, !have && { backgroundColor: K.bg("#F6EDDC") }]} accessibilityLabel={k.name}>
                  <ItemIcon id={k.id} size={58} locked={!have} />
                  <Txt v="h3" numberOfLines={1} style={{ marginTop: 6, fontSize: 14 }}>{have ? k.name : "???"}</Txt>
                  <Txt v="tiny" color={C.dim} numberOfLines={1}>{!have ? t("bees.outfitLocked") : wearer ? beeDisplayName(s, wearer) : t("bees.outfitFree")}</Txt>
                </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
      <Overlay visible={!!open} onClose={() => setOpen(null)}>
        {open ? (
          <BeeDetail bee={open} has={owned.has(open.id)} jelly={s.jelly} nectar={s.nectar} level={beeLevel(s, open.id)}
            skin={s.beeSkins[open.id] ?? null} skins={s.loot.owned.filter((x) => SKIN_BY_ID[x] && x !== "headphones")} fragments={fragmentsFor(s, open.id)}
            onSkin={onSkin ? (k) => onSkin(open.id, k) : undefined}
            onAssemble={() => { if (onAssemble?.(open.id)) { setJust(open.id); setTimeout(() => setJust(null), 1600); } }}
            name={beeDisplayName(s, open.id)} custom={!!s.beeNames[open.id]}
            onRename={onRename ? (n) => onRename(open.id, n) : undefined}
            onUnlock={() => { if (onUnlock(open.id)) { setJust(open.id); setTimeout(() => setJust(null), 1600); } }}
            onLevelUp={() => onLevelUp(open.id)}
            onClose={() => setOpen(null)} />
        ) : null}
      </Overlay>
    </>
  );
}

/** Collection portraits: three-quarter view, all facing right, hovering with flapping wings. */
function CardBee({ id, i, level, skin }: { id: string; i: number; level: number; skin?: string }) {
  return (
    <Hover amp={3} sway={2.5} period={1600 + (i % 5) * 140} phase={(i * 0.37) % 1}>
      <BeeSprite id={id} size={74} turn={0.5} seed={i * 13 + 5} level={level} skin={skin} />
    </Hover>
  );
}

const LOOK_TEXT: Record<number, string> = { get 5() { return t("bees.look5"); }, get 10() { return t("bees.look10"); } };
/** Big level-up burst over the bee in the detail sheet. */
function LevelBurst({ level }: { level: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    a.setValue(0);
    Animated.timing(a, { toValue: 1, duration: 1500, useNativeDriver: true }).start();
  }, [a, level]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
        const ang = (k / 8) * Math.PI * 2;
        return (
          <Animated.Image key={k} source={ART.star} style={{
            position: "absolute", left: 95 - 14, top: 95 - 14, width: 28, height: 28,
            opacity: a.interpolate({ inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(ang) * 96] }) },
              { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(ang) * 96] }) },
              { scale: a.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.3, 1.2, 0.6] }) },
            ],
          }} />
        );
      })}
    </View>
  );
}

function Sparkle() {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(a, { toValue: 1, duration: 1200, useNativeDriver: true }).start(); }, [a]);
  return (
    <Animated.Image source={ART.star} style={{
      position: "absolute", width: 120, height: 120,
      opacity: a.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.9, 0] }),
      transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1.6] }) }, { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "90deg"] }) }],
    }} />
  );
}

function BeeDetail({ bee, has, jelly, nectar, level, name, custom, onUnlock, onLevelUp, onRename, onClose, skin, skins, fragments, onSkin, onAssemble }: {
  skin: string | null; skins: string[]; fragments: number; onSkin?: (k: string | null) => boolean; onAssemble: () => void;
  bee: BeeSpecies; has: boolean; jelly: number; nectar: number; level: number; name: string; custom: boolean;
  onUnlock: () => void; onLevelUp: () => boolean; onRename?: (name: string) => boolean; onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const r = RARITY[bee.rarity];
  const pop = useRef(new Animated.Value(has ? 1 : 0.9)).current;
  const [wasLocked] = useState(!has);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (has && wasLocked) {
      pop.setValue(0.4);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, bounciness: 18, speed: 8 }).start();
    }
  }, [has, wasLocked, pop]);
  const lvlUp = () => {
    if (!onLevelUp()) return;
    setBurst((b) => b + 1);
    pop.setValue(0.75);
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, bounciness: 20, speed: 9 }).start();
  };
  const cost = has ? levelCost(level) : null;
  const enough = !!cost && nectar >= cost.nectar && jelly >= cost.jelly;
  const nextLook = level < 5 ? 5 : level < 10 ? 10 : null;
  return (
    <View style={{ alignItems: "center" }}>
      <View style={styles.sheetHead}>
        <Press onPress={onClose} hitSlop={10} scaleTo={0.88} accessibilityRole="button" accessibilityLabel={t("c.close")} style={styles.sheetClose}>
          <Image source={ART.close} style={{ width: 14, height: 14, tintColor: C.brown }} />
        </Press>
      </View>
      <View style={[styles.detailBg, { backgroundColor: !has ? K.bg("#F2E6D0") : isNight() ? r.night : r.bg }]}>
        {has && wasLocked ? <Sparkle /> : null}
        {burst ? <LevelBurst key={burst} level={level} /> : null}
        <Animated.View style={{ transform: [{ scale: pop }] }}>
          {has ? (
            <Hover amp={6} sway={3} period={1800}>
              <BeeSprite id={bee.id} size={176} turn={0.5} seed={bee.id.length * 7 + 1} level={level} skin={skin ?? undefined} />
            </Hover>
          ) : <BeeSprite id={bee.id} size={176} tint={isNight() ? "#32296D" : "#D8C29C"} />}
        </Animated.View>
      </View>
      {has && editing && onRename ? (
        <RenameBox species={bee.name} current={name} custom={custom}
          onSave={(n) => { if (onRename(n)) setEditing(false); }} onCancel={() => setEditing(false)} />
      ) : (
        <View style={styles.titleRow}>
          <Txt v="h1" center numberOfLines={1} style={{ flexShrink: 1 }}>{has ? name : t("bees.unknown")}</Txt>
          {has && onRename ? (
            <Press onPress={() => setEditing(true)} style={styles.pencil} accessibilityRole="button" accessibilityLabel={t("bees.rename")} scaleTo={0.85}>
              <Image source={ART.pencil} style={{ width: 22, height: 22 }} />
            </Press>
          ) : null}
        </View>
      )}
      <View style={[styles.rarity, { backgroundColor: isNight() ? r.night : r.bg }]}>
        <Txt v="tiny" color={K.fg(r.color)} center>{has && custom ? `${bee.name.toUpperCase()} · ` : ""}{r.name.toUpperCase()}</Txt>
      </View>
      {burst ? (
        <>
          <Txt v="h2" color={C.honeyDeep} center style={{ marginTop: 4 }}>{t("bees.levelUp", { n: level })}</Txt>
          {LOOK_TEXT[level] ? <Txt v="h3" color={C.honeyDark} center>{LOOK_TEXT[level]}</Txt> : null}
        </>
      ) : has && wasLocked ? (
        <Txt v="h2" color={C.greenDark} center style={{ marginTop: 4 }}>{t("bees.welcome")}</Txt>
      ) : null}
      {has ? (
        <View style={{ alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
          <Bar progress={level / MAX_BEE_LEVEL} height={12} color={C.honey} style={{ flex: 1 }} />
          <Txt v="small" color={C.honeyDark}>{level}/{MAX_BEE_LEVEL}</Txt>
        </View>
      ) : null}
      <View style={styles.ability}>
        <Txt v="h3" color={K.fg("#6B4CA8")} center>{has ? abilityAt(bee, level) : bee.ability}</Txt>
        {has && level > 1 ? <Txt v="small" color={K.fg("#6B4CA8")} center>{t("bees.levelsBonus", { p: Math.round(LEVEL_HIVE_BONUS * 100 * (level - 1)) })}</Txt> : null}
        {cost ? <Txt v="small" color={C.dim} center>{t("bees.next", { a: abilityAt(bee, level + 1) })}</Txt> : null}
      </View>
      {has && cost ? <Txt v="tiny" color={K.fg("#9C2F5C")} center style={{ marginTop: -4, marginBottom: 8 }}>{t("bees.nectarHint")}</Txt> : null}
      {has && onSkin ? (
        <View style={{ alignSelf: "stretch", marginBottom: 10 }} accessibilityLabel={t("bees.outfits")}>
          <Txt v="tiny" color={C.dim}>{t("bees.outfitCaps")}</Txt>
          {skins.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 6 }}>
              <Press onPress={() => onSkin(null)} style={[styles.skin, !skin && styles.skinOn]} accessibilityRole="radio" accessibilityState={{ selected: !skin }} accessibilityLabel={t("bees.noOutfit")}>
                <Txt v="tiny" color={C.dim} center>{t("bees.noOutfitCaps")}</Txt>
              </Press>
              {skins.map((k) => (
                <Press key={k} onPress={() => onSkin(k)} style={[styles.skin, skin === k && styles.skinOn]} accessibilityRole="radio" accessibilityState={{ selected: skin === k }} accessibilityLabel={SKIN_BY_ID[k].name}>
                  <BeeSprite id={bee.id} size={46} flap={false} skin={k} level={level} />
                  <Txt v="tiny" numberOfLines={2} center style={{ fontSize: 10, minHeight: 24 }}>{SKIN_BY_ID[k].name}</Txt>
                </Press>
              ))}
            </ScrollView>
          ) : <Txt v="small" color={C.dim}>{t("bees.outfitsHint")}</Txt>}
        </View>
      ) : null}
      <Txt v="body" color={C.dim} center style={{ marginBottom: 12 }}>
        {!has && bee.track ? t("bees.trackFlavor", { flavor: bee.flavor }) : !has && bee.fragments ? t(bee.id === WINTER_BEE ? "bees.fragFlavorWinter" : "bees.fragFlavor", { flavor: bee.flavor, n: bee.fragments }) : !has ? t("bees.unlockHint") : nextLook ? t(nextLook === 5 ? "bees.nextLook5" : "bees.nextLook10", { flavor: bee.flavor }) : bee.flavor}
      </Txt>
      {has ? (
        cost ? (
          <GameButton
            title={t("bees.levelBtn", { n: level + 1, cost: `${cost.nectar}${cost.jelly ? ` + ${cost.jelly}` : ""}` })}
            icon={ART.nectar}
            color="honey"
            disabled={!enough}
            sub={!enough ? (nectar < cost.nectar ? t("bees.needNectar", { n: cost.nectar - Math.floor(nectar) }) : t("bees.needJelly", { n: cost.jelly })) : cost.jelly ? t("bees.nectarJelly", { n: cost.jelly }) : t("bees.nectarGarden")}
            onPress={lvlUp}
            style={{ alignSelf: "stretch" }}
            label={t("bees.levelLabel", { n: level + 1 })}
          />
        ) : (
          // a state, not an action: a badge
          <View style={styles.maxBadge} accessibilityLabel={t("bees.maxLevel")}>
            <Txt v="h3" color={C.honeyDark} center>★ {t("bees.maxLevel")}</Txt>
          </View>
        )
      ) : bee.track ? null : bee.fragments ? (
        <GameButton title={t("bees.assemble", { a: Math.min(fragments, bee.fragments), b: bee.fragments })} icon={bee.id === WINTER_BEE ? ART.winterFragment : ART.fragment} color={fragments >= bee.fragments ? "purple" : "grey"}
          disabled={fragments < bee.fragments} onPress={onAssemble} style={{ alignSelf: "stretch" }} label={t("bees.assembleLabel")} />
      ) : (
        <GameButton
          title={t("bees.unlockBtn", { n: bee.cost })}
          icon={ART.jelly}
          color="purple"
          disabled={jelly < bee.cost}
          sub={jelly < bee.cost ? t("c.short", { n: bee.cost - jelly }) : undefined}
          onPress={onUnlock}
          style={{ alignSelf: "stretch" }}
          label={t("bees.unlockLabel", { n: bee.cost })}
        />
      )}
    </View>
  );
}

/** Inline name editor: up to MAX_BEE_NAME characters (emoji count as one), reset to the species name. */
function RenameBox({ species, current, custom, onSave, onCancel }: {
  species: string; current: string; custom: boolean; onSave: (name: string) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(custom ? current : "");
  const n = graphemes(draft.replace(/\s+/g, " ").trim()).length;
  const change = (t: string) => {
    const g = graphemes(t.replace(/[\r\n]/g, " "));
    setDraft(g.length > MAX_BEE_NAME ? g.slice(0, MAX_BEE_NAME).join("") : g.join(""));
  };
  return (
    <View style={styles.renameBox}>
      <Txt v="small" color={C.dim} center>{t("bees.askName")}</Txt>
      <TextInput
        value={draft}
        onChangeText={change}
        placeholder={species}
        placeholderTextColor="#C9AE86"
        autoFocus
        maxLength={64}
        returnKeyType="done"
        onSubmitEditing={() => onSave(draft)}
        accessibilityLabel={t("bees.nameLabel")}
        style={[F.black, styles.input]}
      />
      <Txt v="tiny" color={n >= MAX_BEE_NAME ? C.honeyDeep : C.faint} center>{n}/{MAX_BEE_NAME}</Txt>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 8, alignSelf: "stretch" }}>
        <GameButton small title={t("bees.cancel")} color="white" onPress={onCancel} style={{ flex: 1 }} label={t("bees.cancelLabel")} />
        <GameButton small title={t("bees.save")} color="green" onPress={() => onSave(draft)} style={{ flex: 1 }} label={t("bees.saveLabel")} />
      </View>
      {custom ? (
        <Press onPress={() => onSave("")} style={{ marginTop: 10 }} accessibilityRole="button" accessibilityLabel={t("bees.resetName", { name: species })}>
          <Txt v="small" color={C.honeyDark} center>{t("bees.resetName", { name: species })}</Txt>
        </Press>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  // the close button sits on the portrait's corner instead of taking its own row
  sheetHead: { position: "absolute", right: 8, top: 8, zIndex: 3 },
  rarity: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 2, marginTop: 2 },
  sheetClose: { width: 36, height: 36, borderRadius: 18, backgroundColor: K.bg("#fff"), borderWidth: 2, borderColor: K.bd("#F1DFC0"), alignItems: "center", justifyContent: "center" },
  seg: { flexDirection: "row", gap: 8, marginBottom: 12 },
  segBtn: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 20, backgroundColor: K.bg("#fff"), ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  segOn: { backgroundColor: C.honey },
  maxBadge: { alignSelf: "center", paddingHorizontal: 18, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: K.bd("#F2C66A"), backgroundColor: K.bg("#FFF4D6") },
  // 3 even columns from percentages, not a measured pixel width: a measured width can be stale or
  // fractional in the Telegram webview (viewport expands after load), which wrapped the grid to 2 columns.
  grid3: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -5, rowGap: 10 },
  cell3: { width: "33.3333%", paddingHorizontal: 5 },
  card3: { backgroundColor: K.bg("#fff"), borderRadius: 22, padding: 8, paddingBottom: 10, alignItems: "center", ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  lvlRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4, alignSelf: "stretch", paddingHorizontal: 6 },
  costMini: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: K.bg("#EFE6FA") },
  skin: { width: 70, borderRadius: 16, borderWidth: 3, borderColor: C.line, alignItems: "center", justifyContent: "center", padding: 4, minHeight: 72, backgroundColor: K.bg("#fff") },
  skinOn: { borderColor: C.honey, backgroundColor: K.bg("#FFE7A8") },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 8, maxWidth: "100%" },
  pencil: { width: 36, height: 36, borderRadius: 18, backgroundColor: K.bg("#FFF1D6"), alignItems: "center", justifyContent: "center" },
  renameBox: { alignSelf: "stretch", marginTop: 8, marginBottom: 2 },
  input: { marginTop: 6, fontSize: 24, color: C.text, textAlign: "center", backgroundColor: K.bg("#FFF8EA"), borderRadius: 16, borderWidth: 2, borderColor: C.honey, paddingVertical: 8, paddingHorizontal: 12 },
  head: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  nectarHint: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: K.bg("#FFE6F0"), borderRadius: 16, padding: 10, marginBottom: 10 },
  lvlBadge: { position: "absolute", left: 8, top: 8, backgroundColor: C.jelly, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
  upDot: { position: "absolute", right: 8, top: 8, width: 22, height: 22, borderRadius: 11, backgroundColor: C.green, alignItems: "center", justifyContent: "center" },
  jellyHint: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: K.bg("#F1E8FF"), borderRadius: 16, padding: 10, marginBottom: 14 },
  card: { backgroundColor: K.bg("#fff"), borderRadius: 22, padding: 12, ...(isNight() ? { borderWidth: 1.5, borderColor: C.cardEdge } : null) },
  beeBg: { height: 104, borderRadius: 16, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  ownedTag: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 },
  costTag: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6, alignSelf: "flex-start", backgroundColor: K.bg("#F1E8FF"), borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  detailBg: { alignSelf: "stretch", height: 210, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  ability: { alignSelf: "stretch", backgroundColor: K.bg("#F1E8FF"), borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, marginVertical: 10 },
}));
