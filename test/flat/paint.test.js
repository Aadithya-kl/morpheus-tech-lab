// SPDX-License-Identifier: Apache-2.0
//
// Painting a board (#214): each tool changes the cells it should and no others, across the seams
// between words; undo and redo give back each board exactly; stamps turn, flip, wrap and move as
// the patterns do.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board } from '../../src/flat/board.js';
import { LifeStepper } from '../../src/flat/life.js';
import { CONWAY } from '../../src/flat/rules.js';
import {
  PaintModel, STAMPS, stampCells, orient, extent, boxBetween, lineCells, outlineCells, HISTORY_STEPS,
} from '../../src/flat/paint.js';
import { seededRandom } from '../../src/guide/automata.js';

function cellsOf(board) {
  const cells = [];
  for (let y = 0; y < board.height; y++) for (let x = 0; x < board.width; x++) if (board.get(x, y)) cells.push([x, y]);
  return cells;
}

function sorted(cells) {
  return [...cells].sort(([ax, ay], [bx, by]) => ay - by || ax - bx);
}

function randomBoard(width, height, seed, density = 0.4) {
  const random = seededRandom(seed);
  const board = new Board(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (random() < density) board.set(x, y, 1);
  return board;
}

test('a line is every cell from one end to the other, with no gaps', () => {
  assert.deepEqual(lineCells(0, 0, 3, 0), [[0, 0], [1, 0], [2, 0], [3, 0]]);
  assert.deepEqual(lineCells(2, 2, 2, 2), [[2, 2]]);
  assert.deepEqual(lineCells(0, 0, 3, 3), [[0, 0], [1, 1], [2, 2], [3, 3]]);
  for (const [x0, y0, x1, y1] of [[0, 0, 7, 3], [7, 3, 0, 0], [5, 0, 0, 9], [-3, 4, 6, -2]]) {
    const cells = lineCells(x0, y0, x1, y1);
    assert.deepEqual(cells[0], [x0, y0]);
    assert.deepEqual(cells.at(-1), [x1, y1]);
    assert.equal(cells.length, Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1);
    for (let i = 1; i < cells.length; i++) {
      assert.ok(Math.abs(cells[i][0] - cells[i - 1][0]) <= 1 && Math.abs(cells[i][1] - cells[i - 1][1]) <= 1);
    }
  }
});

test("a box is the same either way round, cut to the board, and its outline is each edge cell once", () => {
  const board = new Board(10, 8);
  assert.deepEqual(boxBetween([2, 5], [6, 1], board), { x: 2, y: 1, width: 5, height: 5 });
  assert.deepEqual(boxBetween([-4, -4], [20, 3], board), { x: 0, y: 0, width: 10, height: 4 });
  assert.equal(boxBetween([12, 0], [15, 3], board), null);
  const outline = outlineCells({ x: 1, y: 1, width: 4, height: 3 });
  assert.equal(outline.length, 10);
  assert.equal(new Set(outline.map(String)).size, 10);
  assert.equal(outlineCells({ x: 0, y: 0, width: 1, height: 1 }).length, 1);
  assert.equal(outlineCells({ x: 0, y: 0, width: 5, height: 1 }).length, 5);
  assert.equal(outlineCells({ x: 0, y: 0, width: 1, height: 5 }).length, 5);
});

test('drawing and erasing change only the cells drawn, and undo as one stroke', () => {
  const start = randomBoard(70, 6, 1);
  const model = new PaintModel(start);
  model.begin();
  model.put(31, 2, 1);
  model.put(32, 2, 1);
  model.put(0, 0, 0);
  model.put(69, 5, 1);
  model.put(-1, 2, 1); // off the board: nothing
  model.put(70, 2, 1);
  assert.equal(model.end(), true);
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < 70; x++) {
      const drawn = { '31,2': 1, '32,2': 1, '0,0': 0, '69,5': 1 }[`${x},${y}`];
      assert.equal(model.board.get(x, y), drawn ?? start.get(x, y), `${x}, ${y}`);
    }
  }
  assert.equal(model.past.length, 1);
  assert.ok(model.undo());
  assert.deepEqual(model.board.words, start.words);
  assert.ok(model.redo());
  assert.equal(model.board.get(32, 2), 1);
  assert.ok(!model.redo());
  // A stroke that changes nothing leaves nothing to undo
  model.begin();
  model.put(32, 2, 1);
  assert.equal(model.end(), false);
  assert.equal(model.past.length, 1);
  // The unused bits past a row's last cell stay 0
  const full = new PaintModel(new Board(33, 2));
  full.fill({ x: 0, y: 0, width: 33, height: 2 }, true);
  assert.equal(full.board.words[1], 1);
  assert.equal(full.board.count(), 66);
});

test('cancel takes back an open stroke', () => {
  const start = randomBoard(40, 5, 2);
  const model = new PaintModel(start);
  model.begin();
  for (const [x, y] of lineCells(0, 0, 39, 4)) model.put(x, y, 1);
  model.cancel();
  assert.deepEqual(model.board.words, start.words);
  assert.equal(model.canUndo, false);
});

test('lines and rectangles draw their cells, live or dead', () => {
  const model = new PaintModel(new Board(50, 20));
  model.line(2, 3, 40, 17);
  assert.deepEqual(cellsOf(model.board), sorted(lineCells(2, 3, 40, 17)));
  model.undo();
  const box = { x: 28, y: 2, width: 9, height: 6 };
  model.rectangle(box);
  assert.deepEqual(cellsOf(model.board), sorted(outlineCells(box)));
  model.rectangle(box, { filled: true });
  assert.equal(model.board.count(), 54);
  model.rectangle({ x: 29, y: 3, width: 7, height: 4 }, { filled: true, alive: false });
  assert.deepEqual(cellsOf(model.board), sorted(outlineCells(box)));
  assert.equal(model.past.length, 3);
  model.undo();
  model.undo();
  model.undo();
  assert.equal(model.board.count(), 0);
});

test('fill, clear and random fill change only the box, across the seams between words', () => {
  const start = randomBoard(100, 12, 3);
  const boxes = [
    { x: 0, y: 0, width: 100, height: 12 }, { x: 30, y: 2, width: 5, height: 3 }, { x: 31, y: 0, width: 1, height: 1 },
    { x: 1, y: 4, width: 95, height: 2 }, { x: 64, y: 7, width: 32, height: 5 }, { x: 63, y: 1, width: 34, height: 1 },
  ];
  for (const box of boxes) {
    const inside = (x, y) => x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
    for (const [what, act, expect] of [
      ['fill', (m) => m.fill(box, true), () => 1],
      ['clear', (m) => m.fill(box, false), () => 0],
      ['none', (m) => m.randomFill(box, 0, Math.random), () => 0],
      ['all', (m) => m.randomFill(box, 1, () => 0.999), () => 1],
    ]) {
      const model = new PaintModel(start);
      act(model);
      for (let y = 0; y < 12; y++) {
        for (let x = 0; x < 100; x++) {
          assert.equal(model.board.get(x, y), inside(x, y) ? expect() : start.get(x, y), `${what} ${JSON.stringify(box)} at ${x}, ${y}`);
        }
      }
      model.undo();
      assert.deepEqual(model.board.words, start.words, `${what} undone`);
    }
  }
  // At a density between, about that share of the box comes alive, and the same numbers give the same cells
  const a = new PaintModel(new Board(200, 200));
  const b = new PaintModel(new Board(200, 200));
  a.randomFill({ x: 0, y: 0, width: 200, height: 200 }, 0.3, seededRandom(9));
  b.randomFill({ x: 0, y: 0, width: 200, height: 200 }, 0.3, seededRandom(9));
  assert.deepEqual(a.board.words, b.board.words);
  assert.ok(Math.abs(a.board.count() / 40000 - 0.3) < 0.02, String(a.board.count()));
});

test('stamps wrap round a board that wraps, and are cut at walls', () => {
  const glider = stampCells('glider');
  const torus = new PaintModel(new Board(10, 10), { edge: 'wrap' });
  torus.stamp(glider, 8, 8);
  assert.equal(torus.board.count(), 5);
  assert.deepEqual(cellsOf(torus.board), sorted([[9, 8], [0, 9], [8, 0], [9, 0], [0, 0]]));
  const walled = new PaintModel(new Board(10, 10), { edge: 'walls' });
  walled.stamp(glider, 8, 8);
  assert.deepEqual(cellsOf(walled.board), [[9, 8]]);
  // A stamp keeps the cells already alive under it: it only brings cells to life
  const both = new PaintModel(new Board(10, 10));
  both.put(0, 0, 1);
  both.end();
  both.stamp(glider, 0, 0);
  assert.equal(both.board.count(), 6);
});

test('turning a stamp four times, or flipping it twice, gives it back', () => {
  for (const { key } of STAMPS) {
    const cells = sorted(stampCells(key));
    const [w, h] = extent(cells);
    assert.deepEqual(sorted(orient(cells, 4)), cells, key);
    assert.deepEqual(sorted(orient(cells, 0, false)), cells, key);
    assert.deepEqual(sorted(orient(orient(cells, 0, true), 0, true)), cells, key);
    assert.deepEqual(extent(orient(cells, 1)), [h, w], key);
    assert.deepEqual(sorted(orient(orient(cells, 1), 3)), cells, key);
  }
  // The glider, a quarter turn clockwise on the board
  assert.deepEqual(sorted(orient(stampCells('glider'), 1)), sorted([[0, 0], [0, 1], [2, 1], [0, 2], [1, 2]]));
});

test('the stamps are the patterns they say: the spaceships move as published, turned or flipped', () => {
  // A glider moves 1 cell diagonally every 4 generations; a lightweight spaceship 2 cells along
  // a row (c/2). Each, turned or flipped, still moves, along the turned or flipped heading.
  const moves = { glider: 1, lwss: 2 };
  for (const [key, shift] of Object.entries(moves)) {
    for (let turns = 0; turns < 4; turns++) {
      for (const flip of [false, true]) {
        const cells = orient(stampCells(key), turns, flip);
        const board = new Board(40, 40);
        for (const [x, y] of cells) board.set(x + 16, y + 16, 1);
        const stepper = new LifeStepper({ width: 40, height: 40, rules: CONWAY, edge: 'walls' });
        const before = cellsOf(board);
        let a = new Board(40, 40), b = new Board(40, 40);
        a.words.set(board.words);
        for (let g = 0; g < 4; g++) {
          stepper.step(a, b);
          [a, b] = [b, a];
        }
        const after = cellsOf(a);
        assert.equal(after.length, before.length, `${key} ${turns} ${flip}`);
        const dx = after[0][0] - before[0][0], dy = after[0][1] - before[0][1];
        assert.deepEqual(after, before.map(([x, y]) => [x + dx, y + dy]), `${key} ${turns} ${flip}: the same shape, moved`);
        assert.equal(Math.max(Math.abs(dx), Math.abs(dy)), shift, `${key} ${turns} ${flip}`);
        // The glider heads down and right; a quarter turn clockwise, down and left
        if (key === 'glider' && !flip && turns < 2) assert.deepEqual([dx, dy], turns === 0 ? [1, 1] : [-1, 1]);
      }
    }
  }
  assert.equal(stampCells('rPentomino').length, 5);
  assert.deepEqual(extent(stampCells('gosperGun')), [36, 9]);
  assert.throws(() => stampCells('nothing'), RangeError);
});

test('undo goes back through every change, and a new change drops what was undone', () => {
  const model = new PaintModel(new Board(64, 64));
  const boards = [model.board.words.slice()];
  const random = seededRandom(5);
  for (let i = 0; i < 20; i++) {
    const x = Math.floor(random() * 60), y = Math.floor(random() * 60);
    [
      () => model.line(x, y, 63 - y, x),
      () => model.rectangle({ x, y, width: 4, height: 4 }, { filled: i % 2 === 0 }),
      () => model.randomFill({ x, y, width: 4, height: 4 }, 0.5, random),
      () => model.stamp(stampCells('lwss'), x, y),
      () => model.fill({ x: 0, y, width: 64, height: 1 }, false),
    ][i % 5]();
    if (model.past.length === boards.length) boards.push(model.board.words.slice());
  }
  for (let i = boards.length - 1; i > 0; i--) {
    assert.deepEqual(model.board.words, boards[i]);
    model.undo();
  }
  assert.deepEqual(model.board.words, boards[0]);
  assert.equal(model.canUndo, false);
  for (let i = 1; i < boards.length; i++) {
    model.redo();
    assert.deepEqual(model.board.words, boards[i]);
  }
  model.undo();
  model.undo();
  model.put(0, 0, 1);
  model.end();
  assert.equal(model.canRedo, false);
});

test('undo keeps at most HISTORY_STEPS changes', () => {
  const model = new PaintModel(new Board(8, 8));
  for (let i = 0; i < HISTORY_STEPS + 20; i++) {
    model.put(0, 0, i % 2 === 0 ? 1 : 0);
    model.end();
  }
  assert.equal(model.past.length, HISTORY_STEPS);
});

test('a whole board can replace the one painted, undone as one change', () => {
  const start = randomBoard(40, 30, 6);
  const other = randomBoard(40, 30, 7);
  const model = new PaintModel(start);
  model.replace(other);
  assert.deepEqual(model.board.words, other.words);
  model.undo();
  assert.deepEqual(model.board.words, start.words);
  assert.throws(() => model.replace(new Board(41, 30)), RangeError);
});
