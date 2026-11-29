import { test } from "node:test";
import assert from "node:assert/strict";
import { Board, CAP, Cup, TRAY, complete, encodeLevel, isWon, level, levelAt, pour, shape, solve } from "../src/logic/cocoaSort";
import FROZEN from "../src/logic/cocoaLevels.json";

const B = (cups: Cup[], o: Partial<Board> = {}): Board => ({ cups, hidden: cups.map(() => 0), ice: cups.map(() => 0), orders: [], recipe: [], ...o });

const replay = (lv: Board, sol: { from: number; to: number }[]) => {
  let b: Board = lv;
  for (const m of sol) b = pour(b, m.from, m.to)!.board;
  return isWon(b);
};

test("cocoa sort: pour rules", () => {
  const b = B([[0, 1, 1], [1], [], [2, 2, 2, 2]]);
  assert.deepEqual(pour(b, 0, 1)?.board.cups[1], [1, 1, 1]); // whole top block moves
  assert.equal(pour(b, 0, 1)?.count, 2);
  assert.equal(pour(b, 3, 2), null); // a finished mug stays put
  assert.equal(pour(B([[0], [1]]), 0, 1), null); // different top colour
  assert.equal(pour(B([[0, 0, 0], [0, 0]]), 0, 1)?.count, 2); // only what fits
});

test("cocoa sort: foam pops when its layer reaches the top", () => {
  const b = B([[0, 1, 2], []], { hidden: [2, 0] });
  const m = pour(b, 0, 1)!;
  assert.equal(m.board.hidden[0], 1); // [0,1]: the 1 is now on top and visible
});

test("cocoa sort: ice blocks a mug and melts with pours", () => {
  const b = B([[0, 1], [1], [], [0]], { ice: [0, 0, 0, 2] });
  assert.equal(pour(b, 0, 3), null);
  const m1 = pour(b, 0, 1)!;
  assert.equal(m1.board.ice[3], 1);
  const m2 = pour(m1.board, 1, 2)!;
  assert.equal(m2.board.ice[3], 0);
  assert.ok(pour(m2.board, 0, 3));
  assert.equal(pour(B([[0]], { ice: [1], orders: [[0, 0, 0, 0]] }), 0, TRAY), null); // ice holds for Zhuzha too
});

test("cocoa sort: Zhuzha's mug takes only the next layer of the recipe, bottom → top", () => {
  const b = B([[1, 1, 0, 0], [0, 1, 1], []], { orders: [[0, 0, 1, 1]] });
  assert.equal(pour(b, 1, TRAY), null); // berry (1) on top, the recipe starts with cocoa (0)
  const m1 = pour(b, 0, TRAY)!;
  assert.equal(m1.count, 2);
  assert.deepEqual(m1.board.recipe, [0, 0]);
  assert.equal(pour(m1.board, 1, TRAY)?.count, 2); // then the berry layers
  const m2 = pour(m1.board, 1, TRAY)!;
  assert.ok(m2.served);
  assert.deepEqual(m2.board.orders, []);
  assert.deepEqual(m2.board.recipe, []);
});

test("cocoa sort: Zhuzha's mug takes only as much as the recipe needs and can't be poured from", () => {
  const b = B([[2, 0, 0, 0], []], { orders: [[0, 0, 1, 1]] });
  const m = pour(b, 0, TRAY)!;
  assert.equal(m.count, 2);
  assert.deepEqual(m.board.cups[0], [2, 0]);
  assert.equal(pour(B([[]], { orders: [[0, 0, 0, 0]] }), TRAY, 0), null);
  assert.equal(pour(B([[0]]), 0, TRAY), null); // no order, no pour
});

test("cocoa sort: a finished mug can still go to Zhuzha (no soft lock on a shared drink)", () => {
  const b = B([[0, 0, 0, 0], [1, 1, 1, 1]], { orders: [[0, 0, 1, 1]] });
  const m = pour(b, 0, TRAY)!;
  assert.equal(m.count, 2);
  assert.ok(pour(m.board, 1, TRAY));
});

test("cocoa sort: the level is won only when every order is served and the shelf is sorted", () => {
  assert.ok(!isWon(B([[0, 0, 0, 0], []], { orders: [[0, 0, 0, 0]] })));
  assert.ok(isWon(B([[0, 0, 0, 0], []])));
  const lv = B([[0, 1, 0, 1], [1, 0, 1, 0], [0, 1, 1, 0], [], []], { orders: [[0, 0, 1, 1]] });
  const sol = solve(lv)!;
  assert.ok(replay(lv, sol));
  assert.ok(sol.some((m) => m.to === TRAY));
});

test("cocoa sort: solver matches the prototype's reference solutions (14 and 17 pours)", () => {
  assert.equal(solve(B([[0, 1, 0, 1], [1, 0, 1, 0], [2, 4, 2, 4], [4, 2, 4, 2], [], []]))?.length, 14);
  assert.ok(solve(B([[0, 1, 0, 1], [1, 0, 1, 0], [2, 3, 2, 3], [3, 4, 3, 4], [4, 2, 4, 2], [], [], []]))!.length <= 17);
});

/** every drink has CAP units of its own plus what the orders take */
const counted = (lv: { cups: Cup[]; orders: Cup[]; colors: number }) => {
  const units = (c: number) => lv.cups.flat().filter((x) => x === c).length;
  return Array.from({ length: lv.colors }, (_, c) => units(c) === CAP + lv.orders.flat().filter((x) => x === c).length).every(Boolean);
};

test("cocoa sort: the curve brings one twist at a time and keeps the shelf at 9 mugs or fewer", () => {
  for (let n = 0; n < 300; n++) {
    const s = shape(n);
    assert.ok(s.colors + s.orders.length + s.empty <= 9, `level ${n + 1}: too many mugs`);
  }
  assert.equal(shape(9).orders.length, 0);
  assert.equal(shape(10).orders.length, 1);
  assert.equal(shape(20).foam, 1);
  assert.deepEqual(shape(30).orders, ["h"]);
  assert.equal(shape(40).ice, 1);
  assert.equal(shape(70).empty, 1);
});

test("cocoa sort: first 40 levels are deterministic, fair at the start and solvable by replay", () => {
  for (let n = 0; n < 40; n++) {
    const lv = level(n);
    assert.deepEqual(level(n), lv, `level ${n} not deterministic`);
    assert.ok(counted(lv), `level ${n}: drink counts`);
    assert.ok(!lv.cups.some(complete), `level ${n} starts with a finished mug`);
    const sol = solve(lv)!;
    assert.equal(sol.length, lv.par);
    assert.ok(replay(lv, sol), `level ${n} replay does not win`);
  }
});

test("cocoa sort: every shipped level decodes, is fair at the start and wins by replay of a par-long solution", () => {
  assert.equal(encodeLevel(levelAt(37)), FROZEN[37]);
  for (let n = 0; n < FROZEN.length; n++) {
    const lv = levelAt(n);
    assert.ok(counted(lv), `level ${n}: drink counts`);
    assert.ok(!lv.cups.some(complete), `level ${n} starts with a finished mug`);
    const sol = solve(lv);
    assert.ok(sol && sol.length === lv.par, `level ${n}: par ${lv.par}, solver ${sol?.length}`);
    assert.ok(replay(lv, sol), `level ${n} replay does not win`);
  }
  assert.deepEqual(levelAt(FROZEN.length).cups, levelAt(FROZEN.length - 100).cups); // the tail repeats
});
