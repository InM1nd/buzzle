/**
 * Cocoa Sort (winter mini-game, v1.7): Water Sort with drinks in mugs. Pure logic, no UI.
 * Winter twists on top of the classic rules:
 *  - foam: the lower layers of some mugs are hidden under whipped cream until they reach the top;
 *  - ice: a frozen mug can't be poured from or into until N more pours have been made;
 *  - Zhuzha's orders: drinks poured bottom → top into Zhuzha's own mug (TRAY). An order is a full mug of one drink or a
 *    layered recipe (2+2, 3+1); her mug takes only the next layer of the current order and can't be poured from.
 *    A level is won when every order is served and the shelf is sorted. The shelf can't build a layered mug (a drink only
 *    goes onto the same drink), so recipes need her mug.
 */
import { Rng, hashString } from "./rng";
import FROZEN from "./cocoaLevels.json";

export const CAP = 4;
/** a mug: drink colours bottom → top */
export type Cup = number[];
export interface Board {
  cups: Cup[];
  /** per mug: how many bottom layers are still under foam */
  hidden: number[];
  /** per mug: pours left until the ice melts (0 = free) */
  ice: number[];
  /** drinks Zhuzha still wants (each CAP layers, bottom → top), the first one is being poured into her mug */
  orders: Cup[];
  /** what is already in Zhuzha's mug (a prefix of orders[0]) */
  recipe: Cup;
}
/** pour target: Zhuzha's mug */
export const TRAY = -1;
export interface Move { board: Board; count: number; color: number; served: boolean }

export const complete = (c: Cup) => c.length === CAP && c.every((x) => x === c[0]);
export const won = (cups: Cup[]) => cups.every((c) => !c.length || complete(c));

/** the same-colour block on top of a mug */
function topRun(c: Cup): number {
  let n = 1;
  while (n < c.length && c[c.length - n - 1] === c[c.length - 1]) n++;
  return n;
}

/** how many layers of the current order Zhuzha's mug takes now (0 = none of this drink is next) */
function trayRoom(b: Board, color: number): number {
  const want = b.orders[0];
  let k = b.recipe.length, n = 0;
  while (want && k < CAP && want[k] === color) { k++; n++; }
  return n;
}

/** Pour the top block of `from` into `to` (a mug or TRAY; as much as fits); null if the move is not allowed.
 *  A finished mug stays put on the shelf but may still go to Zhuzha (a recipe can need a drink that is already sorted). */
export function pour(b: Board, from: number, to: number): Move | null {
  const src = b.cups[from], dst = to === TRAY ? b.recipe : b.cups[to];
  if (!src || !dst || from === to || !src.length || b.ice[from] > 0) return null;
  const color = src[src.length - 1];
  let count: number;
  if (to === TRAY) {
    count = Math.min(topRun(src), trayRoom(b, color));
  } else {
    if (complete(src) || dst.length >= CAP || b.ice[to] > 0 || (dst.length && dst[dst.length - 1] !== color)) return null;
    count = Math.min(topRun(src), CAP - dst.length);
  }
  if (!count) return null;
  const cups = b.cups.map((c) => c.slice());
  const moved = cups[from].splice(-count);
  let recipe = b.recipe, orders = b.orders, served = false;
  if (to === TRAY) {
    recipe = [...recipe, ...moved];
    if (recipe.length === CAP) { recipe = []; orders = orders.slice(1); served = true; }
  } else cups[to].push(...moved);
  // the top layer is always visible: foam pops as soon as a hidden layer comes up
  const hidden = b.hidden.map((h, i) => (i === from ? Math.min(h, Math.max(0, cups[i].length - 1)) : i === to && complete(cups[i]) ? 0 : h));
  const ice = b.ice.map((n) => Math.max(0, n - 1));
  return { board: { cups, hidden, ice, orders, recipe }, count, color, served };
}

export const isWon = (b: Board) => !b.orders.length && won(b.cups);

/** Same position regardless of mug order (ice travels with its mug; foam doesn't change solvability; orders are a fixed
 *  sequence, so how many are left and what's in Zhuzha's mug say where we are). */
const key = (b: Board) => b.cups.map((c, i) => c.join("") + "/" + b.ice[i]).sort().join("|") + "#" + b.orders.length + ":" + b.recipe.join("");

/** Moves that can matter for a solver: skip pouring a single-colour mug into an empty one (pure shuffle). */
function* moves(b: Board) {
  for (let f = 0; f < b.cups.length; f++) {
    const a = b.cups[f];
    if (!a.length || b.ice[f]) continue;
    const tm = b.orders.length ? pour(b, f, TRAY) : null;
    if (tm) yield { from: f, to: TRAY, m: tm };
    if (complete(a)) continue;
    const solid = topRun(a) === a.length;
    let emptyTried = false;
    for (let t = 0; t < b.cups.length; t++) {
      if (!b.cups[t].length && !b.ice[t]) {
        if (solid || emptyTried) continue; // all free empty mugs are equivalent
        emptyTried = true;
      }
      const m = pour(b, f, t);
      if (m) yield { from: f, to: t, m };
    }
  }
}

/** A lower bound on the pours left (admissible, changes by at most 1 a pour, so A* stays exact): a pour removes at most
 *  one block from the shelf, and a sorted shelf has one block per drink; Zhuzha's mug needs a pour per block of her
 *  orders that is still missing. */
function lowerBound(b: Board): number {
  let blocks = 0;
  const drinks = new Set<number>();
  for (const c of b.cups) for (let k = 0; k < c.length; k++) { drinks.add(c[k]); if (k === 0 || c[k] !== c[k - 1]) blocks++; }
  let tray = 0;
  b.orders.forEach((o, j) => { for (let k = j ? 0 : b.recipe.length; k < CAP; k++) if (k === (j ? 0 : b.recipe.length) || o[k] !== o[k - 1]) tray++; });
  return Math.max(blocks - drinks.size, tray);
}

/** Shortest solution (pour count, TRAY pours included) by A*, or null if unsolvable / the search gets too big. */
export function solve(start: Board, limit = 300_000): { from: number; to: number }[] | null {
  if (isWon(start)) return [];
  type Node = { b: Board; k: string; g: number; f: number };
  const seen = new Map<string, { prev: string; from: number; to: number; g: number } | null>([[key(start), null]]);
  // binary heap on f, ties to the deeper node
  const heap: Node[] = [];
  const less = (x: Node, y: Node) => x.f < y.f || (x.f === y.f && x.g > y.g);
  const push = (x: Node) => { heap.push(x); for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m;
      }
    }
    return top;
  };
  const best = new Map<string, number>([[key(start), 0]]);
  push({ b: start, k: key(start), g: 0, f: lowerBound(start) });
  let expanded = 0;
  while (heap.length && expanded++ < limit) {
    const { b, k, g } = pop();
    if (g > best.get(k)!) continue; // a stale heap entry
    if (isWon(b)) {
      const path: { from: number; to: number }[] = [];
      for (let s = seen.get(k); s; s = seen.get(s.prev)) path.unshift({ from: s.from, to: s.to });
      return path;
    }
    for (const { from, to, m } of moves(b)) {
      const nk = key(m.board), ng = g + 1;
      if ((best.get(nk) ?? Infinity) <= ng) continue;
      best.set(nk, ng);
      seen.set(nk, { prev: k, from, to, g: ng });
      push({ b: m.board, k: nk, g: ng, f: ng + lowerBound(m.board) });
    }
  }
  return null;
}

export interface Level extends Board { n: number; par: number; colors: number }

/** an order: "p" a full mug of one drink, "h" a 2+2 layered drink, "c" a 3+1 drink with a different top */
type OrderKind = "p" | "h" | "c";
export interface Shape { colors: number; empty: number; foam: number; ice: number; orders: OrderKind[] }
const sh = (colors: number, o: { empty?: number; foam?: number; ice?: number; orders?: string } = {}): Shape =>
  ({ colors, empty: o.empty ?? 2, foam: o.foam ?? 0, ice: o.ice ?? 0, orders: [...(o.orders ?? "")] as OrderKind[] });

/** Levels 1–80 (1-based, by first level): chapters that bring one twist each — orders (11), foam (21), layered
 *  recipes (31), ice (41), 3+1 recipes (51), mixes (61), a single empty mug (71); every chapter starts easier than
 *  the last one ended. Up to 9 mugs on the shelf. */
const CHAPTERS: [number, Shape][] = [
  [1, sh(3)], [4, sh(4)], [7, sh(5)],
  [11, sh(4, { orders: "p" })], [14, sh(5, { orders: "p" })], [17, sh(5, { orders: "pp" })],
  [21, sh(4, { foam: 1 })], [24, sh(5, { foam: 2, orders: "p" })], [28, sh(6, { foam: 2 })],
  [31, sh(4, { orders: "h" })], [34, sh(5, { orders: "h", foam: 1 })], [38, sh(5, { orders: "hp" })],
  [41, sh(4, { ice: 1 })], [44, sh(5, { ice: 1, orders: "h" })], [48, sh(6, { ice: 1, foam: 2 })],
  [51, sh(4, { orders: "c" })], [54, sh(5, { orders: "hc" })], [58, sh(5, { orders: "h", ice: 1, foam: 2 })],
  [61, sh(7, { foam: 3 })], [64, sh(5, { orders: "hh", foam: 1 })], [68, sh(6, { orders: "c", ice: 1, foam: 2 })],
  [71, sh(4, { empty: 1 })], [74, sh(5, { empty: 1, orders: "p" })], [77, sh(5, { empty: 1, orders: "h", foam: 1 })],
];
/** from level 81: a 10-level saw (breathers at 1 and 6, a hard one at 5, the hardest at 10); foam +1 from 121, +2 from 161 */
const CYCLE: Shape[] = [
  sh(5, { orders: "p" }), sh(6, { foam: 2, orders: "p" }), sh(5, { orders: "hc", foam: 1 }), sh(6, { ice: 1, foam: 2, orders: "h" }),
  sh(5, { empty: 1, orders: "h" }), sh(4, { orders: "c", foam: 1 }), sh(7, { foam: 3, ice: 1 }), sh(5, { orders: "hh", ice: 1 }),
  sh(6, { empty: 1, foam: 2 }), sh(5, { orders: "hc", ice: 2, foam: 2 }),
];
export function shape(n: number): Shape {
  const lv = n + 1;
  if (lv <= 80) { let s = CHAPTERS[0][1]; for (const [from, x] of CHAPTERS) if (lv >= from) s = x; return s; }
  const s = CYCLE[(lv - 81) % CYCLE.length];
  const filled = s.colors + s.orders.length;
  return { ...s, foam: s.foam ? Math.min(filled - 2, s.foam + Math.min(2, Math.floor((lv - 81) / 40))) : 0 };
}

/** a level's twists, for the "new!" cards: the first level that has one */
export const twists = (s: Shape) => ({
  orders: s.orders.length > 0, recipes: s.orders.some((k) => k !== "p"), foam: s.foam > 0, ice: s.ice > 0, oneEmpty: s.empty < 2,
});

const shuffle = <T,>(rng: Rng, a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Deterministic, solvable level n — the same for every player. Every drink has CAP units for its own mug plus what the
 *  orders take, so once Zhuzha is served the shelf sorts out exactly. */
export function level(n: number, salt = "cocoa"): Level {
  const s = shape(n);
  const rng = new Rng(hashString(`${salt}:${n}`));
  for (let attempt = 0; ; attempt++) {
    if (attempt > 400) throw new Error(`cocoa level ${n}: no solvable layout in 400 tries`);
    const orders: Cup[] = [];
    for (const kind of s.orders) {
      for (;;) {
        const a = rng.int(s.colors);
        let b = rng.int(s.colors - 1); if (b >= a) b++;
        const o = kind === "p" ? [a, a, a, a] : kind === "h" ? [a, a, b, b] : [a, a, a, b];
        if (!orders.some((x) => x.join("") === o.join(""))) { orders.push(o); break; }
      }
    }
    const units: number[] = [];
    for (let c = 0; c < s.colors; c++) for (let i = 0; i < CAP; i++) units.push(c);
    units.push(...orders.flat());
    shuffle(rng, units);
    const cups: Cup[] = [];
    for (let k = 0; k < units.length / CAP; k++) cups.push(units.slice(k * CAP, k * CAP + CAP));
    if (cups.some((c) => topRun(c) >= 3)) continue; // no gifts at the start
    for (let k = 0; k < s.empty; k++) cups.push([]);
    const full = cups.map((_, i) => i).filter((i) => cups[i].length);
    // Fisher–Yates, not sort(random): engines sort differently and every player must get the same level
    const pick = (k: number) => shuffle(rng, full.slice()).slice(0, k);
    const hidden = cups.map(() => 0);
    for (const i of pick(s.foam)) hidden[i] = CAP - 1;
    const ice = cups.map(() => 0);
    for (const i of pick(s.ice)) ice[i] = 3 + rng.int(4);
    const board: Board = { cups, hidden, ice, orders, recipe: [] };
    const sol = solve(board);
    if (sol && sol.length >= s.colors + 2) return { ...board, n, par: sol.length, colors: s.colors };
  }
}

/** compact form for the frozen level list: "cups;hidden;ice;orders;par", cups and orders as digit strings joined by "," */
export function encodeLevel(l: Level): string {
  return [l.cups.map((c) => c.join("")).join(","), l.hidden.join(""), l.ice.join(""), l.orders.map((o) => o.join("")).join(","), l.par].join(";");
}
export function decodeLevel(n: number, s: string): Level {
  const [c, h, i, o, par] = s.split(";");
  const digits = (x: string) => [...x].map(Number);
  const cups = c.split(",").map(digits);
  return { cups, hidden: digits(h), ice: digits(i), orders: o ? o.split(",").map(digits) : [], recipe: [], n, par: Number(par), colors: new Set(cups.flat()).size };
}

/** Level n as shipped (scripts/gen_cocoa_levels.ts); past the list the last 100 repeat. */
export function levelAt(n: number): Level {
  const k = n < FROZEN.length ? n : FROZEN.length - 100 + ((n - FROZEN.length) % 100);
  return { ...decodeLevel(n, FROZEN[k]) };
}

/** 3 stars at par + 3 pours, 2 at par + 8 (as in the prototype). */
export const stars = (moves: number, par: number) => (moves <= par + 3 ? 3 : moves <= par + 8 ? 2 : 1);
