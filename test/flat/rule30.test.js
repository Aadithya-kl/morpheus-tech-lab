// SPDX-License-Identifier: Apache-2.0
//
// Rule 30 on the flat view (#215): its centre column against the published sequence, the
// bit-packed steps against the plain reference, Rule 30 (1D)'s window of rows forward, backward
// and by jumps, the 2D variant going backward, the run loop, and the settings.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board } from '../../src/flat/board.js';
import { rule30Row, Rule30Stepper2D } from '../../src/flat/rule30.js';
import { LineRun } from '../../src/flat/line.js';
import { FlatRun } from '../../src/flat/history.js';
import { FlatLoop } from '../../src/flat/loop.js';
import { ReferenceRule30 } from '../../src/flat/reference.js';
import {
  defaultRule30Setup, readRule30Setup, rule30Board, rule30Automaton, rule30SeedBoard, rule30SeedText, withSeedCell, CELLS,
} from '../../src/flat/rule30Setup.js';
import { FlatSetupError } from '../../src/flat/setup.js';
import { seededRandom } from '../../src/guide/automata.js';

// OEIS A051023, "Middle column of rule-30 1-D cellular automaton, from a lone 1 cell": the terms
// in its data section, from generation 0
const A051023 = '110111001100010110010011101011100111010101100001100101011010101111110000111100010101110000010010110001';

// The cell at x in the current generation's row of a LineRun
function cellNow(run, x) {
  return run.board.get(x, Math.min(run.generation, run.height - 1));
}

for (const edge of ['walls', 'wrap']) {
  test(`Rule 30 from one cell: its centre column is OEIS A051023, ${A051023.length} terms (${edge})`, () => {
    // Wide enough that the triangle never reaches the edge, so the edge can't matter
    const width = 2 * A051023.length + 3;
    const middle = Math.floor(width / 2);
    const seed = new Board(width, 8);
    seed.set(middle, 0, 1);
    const run = new LineRun({ seed, edge });
    let column = '';
    for (let g = 0; g < A051023.length; g++) {
      if (g > 0) run.forward();
      column += cellNow(run, middle);
    }
    assert.equal(column, A051023);
  });
}

function randomRow(width, seed, density = 0.5) {
  const random = seededRandom(seed);
  const cells = [];
  for (let x = 0; x < width; x++) cells.push(random() < density ? 1 : 0);
  return cells;
}

for (const edge of ['wrap', 'walls']) {
  for (const width of [3, 5, 31, 32, 33, 63, 64, 65, 100]) {
    test(`Rule 30 (1D)'s row step gives the reference's cells, ${width} wide (${edge})`, () => {
      const reference = new ReferenceRule30({ width, height: 1, edge, line: true });
      const board = new Board(width, 2);
      randomRow(width, width * 7 + 1).forEach((v, x) => {
        reference.set(x, 0, v);
        board.set(x, 0, v);
      });
      for (let g = 1; g <= 60; g++) {
        rule30Row(board.words, 0, board.words, board.stride, width, edge);
        board.words.copyWithin(0, board.stride);
        reference.step();
        for (let x = 0; x < width; x++) assert.equal(board.get(x, 0), reference.get(x, 0), `generation ${g}, cell ${x}`);
        // The bits past the row's end stay 0
        assert.equal(board.words[board.stride - 1] >>> 0 & ~lastMask(width) >>> 0, 0);
      }
    });
  }
}

function lastMask(width) {
  const used = width - 32 * (Math.ceil(width / 32) - 1);
  return used === 32 ? 0xffffffff : ((1 << used) - 1) >>> 0;
}

function randomBoard(width, height, seed, density = 0.3) {
  const random = seededRandom(seed);
  const board = new Board(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (random() < density) board.set(x, y, 1);
  return board;
}

for (const edge of ['wrap', 'walls']) {
  for (const [width, height] of [[3, 3], [31, 7], [32, 9], [33, 4], [65, 20], [40, 40]]) {
    test(`Rule 30's 2D variant gives the reference's cells, ${width} × ${height} (${edge})`, () => {
      const stepper = new Rule30Stepper2D({ width, height, edge });
      const reference = new ReferenceRule30({ width, height, edge });
      let a = randomBoard(width, height, width * 31 + height);
      let b = new Board(width, height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) reference.set(x, y, a.get(x, y));
      for (let g = 1; g <= 25; g++) {
        stepper.step(a, b);
        [a, b] = [b, a];
        reference.step();
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) assert.equal(a.get(x, y), reference.get(x, y), `generation ${g}, cell (${x}, ${y})`);
        }
        assert.equal(a.count(), reference.cells.reduce((n, v) => n + v, 0));
      }
    });
  }
}

test("Rule 30's 2D variant, from one cell, keeps the classic Rule 30 row through its middle for one generation", () => {
  // The first step sees only the middle row: the rows either side are dead, so their results are 0
  const stepper = new Rule30Stepper2D({ width: 9, height: 9, edge: 'walls' });
  const a = new Board(9, 9);
  a.set(4, 4, 1);
  const b = new Board(9, 9);
  stepper.step(a, b);
  assert.deepEqual([3, 4, 5].map((x) => b.get(x, 4)), [1, 1, 1]);
});

// Every row of Rule 30 (1D) from `cells` up to generation n, from the reference
function diagram(cells, edge, n) {
  const reference = new ReferenceRule30({ width: cells.length, height: 1, edge, line: true });
  cells.forEach((v, x) => reference.set(x, 0, v));
  const rows = [reference.cells.slice()];
  for (let g = 1; g <= n; g++) {
    reference.step();
    rows.push(reference.cells.slice());
  }
  return rows;
}

// Checks that a LineRun's window at its generation holds the right rows, and nothing below them
function assertWindow(run, rows, label) {
  const g = run.generation;
  const top = Math.max(0, g - run.height + 1);
  for (let y = 0; y < run.height; y++) {
    const row = rows[top + y];
    for (let x = 0; x < run.width; x++) {
      const want = top + y <= g ? row[x] : 0;
      if (run.board.get(x, y) !== want) assert.fail(`${label}: generation ${g}, window row ${y}, cell ${x}`);
    }
  }
}

const LINE_BUDGETS = [
  { name: 'roomy', keyframeBytes: 1e8, every: 64 },
  { name: 'tight', keyframeBytes: 5 * 12, every: 4 }, // a 70-cell row is 12 bytes
  { name: 'none', keyframeBytes: 0, every: 2 },
];

for (const budget of LINE_BUDGETS) {
  for (const edge of ['wrap', 'walls']) {
    test(`Rule 30 (1D)'s window: forward to 300, then back to 0, every row as the reference made it (${budget.name} budgets, ${edge})`, () => {
      const width = 70;
      const cells = randomRow(width, 11, 0.4);
      const rows = diagram(cells, edge, 300);
      const seed = new Board(width, 25);
      cells.forEach((v, x) => seed.set(x, 0, v));
      const run = new LineRun({ seed, edge, keyframeBytes: budget.keyframeBytes, every: budget.every });
      assertWindow(run, rows, 'start');
      for (let g = 1; g <= 300; g++) {
        run.forward();
        assertWindow(run, rows, 'forward');
        assert.equal(run.live(), rows[g].reduce((n, v) => n + v, 0));
      }
      assert.equal(run.reached, 300);
      while (run.back()) assertWindow(run, rows, 'back');
      assert.equal(run.generation, 0);
      assert.equal(run.back(), false);
      assert.equal(run.reached, 300);
    });

    test(`Rule 30 (1D)'s window: jumps anywhere give the same rows (${budget.name} budgets, ${edge})`, () => {
      const width = 45;
      const cells = randomRow(width, 5, 0.5);
      const rows = diagram(cells, edge, 400);
      const seed = new Board(width, 16);
      cells.forEach((v, x) => seed.set(x, 0, v));
      const run = new LineRun({ seed, edge, keyframeBytes: budget.keyframeBytes, every: budget.every });
      const random = seededRandom(99);
      for (let i = 0; i < 80; i++) {
        const target = Math.floor(random() * 401);
        run.goTo(target);
        assert.equal(run.generation, target);
        assertWindow(run, rows, `jump ${i}`);
      }
      for (const target of [400, 399, 398, 380, 15, 16, 14, 0, 1, 17]) {
        run.goTo(target);
        assertWindow(run, rows, `jump to ${target}`);
      }
    });
  }
}

test("Rule 30 (1D)'s keyframes stay within their budget as they thin", () => {
  const seed = new Board(64, 10); // 8 bytes a row
  seed.set(32, 0, 1);
  const run = new LineRun({ seed, edge: 'wrap', keyframeBytes: 8 * 10, every: 2 });
  for (let g = 0; g < 1000; g++) run.forward();
  assert.ok(run.keyframeTotal <= 80, `${run.keyframeTotal} bytes`);
  assert.ok(run.every > 2);
  assert.ok(run.keyframes.has(0));
});

test("Rule 30's 2D variant goes backward through a FlatRun as it went forward", () => {
  const width = 40;
  const height = 30;
  for (const edge of ['wrap', 'walls']) {
    const seed = new Board(width, height);
    seed.set(20, 15, 1);
    const stepper = new Rule30Stepper2D({ width, height, edge });
    const truth = [seed.words.slice()];
    let a = new Board(width, height);
    a.words.set(seed.words);
    let b = new Board(width, height);
    for (let g = 1; g <= 120; g++) {
      stepper.step(a, b);
      [a, b] = [b, a];
      truth.push(a.words.slice());
    }
    const frame = seed.words.byteLength;
    const run = new FlatRun({ seed, rules: null, edge, automaton: 'rule30_2D', keyframeBytes: 4 * frame, recentBytes: 3 * frame, every: 4 });
    run.goTo(120);
    assert.deepEqual(run.board.words, truth[120]);
    while (run.back()) assert.deepEqual(run.board.words, truth[run.generation], `${edge}, generation ${run.generation}`);
    for (const g of [77, 3, 119, 50]) {
      run.goTo(g);
      assert.deepEqual(run.board.words, truth[g]);
    }
  }
});

test("the run loop runs Rule 30 (1D) as a window of rows, and steps it back", () => {
  const frames = [];
  const loop = new FlatLoop({ post: (m) => frames.push(m), now: () => 0, schedule: () => {} });
  const seed = new Board(41, 10);
  seed.set(20, 0, 1);
  loop.receive({ type: 'start', automaton: 'rule30', width: 41, height: 10, edge: 'wrap', rules: null, words: seed.words });
  assert.equal(frames.at(-1).generation, 0);
  assert.equal(frames.at(-1).live, 1);
  for (let i = 0; i < 3; i++) loop.receive({ type: 'step', direction: 1 });
  const at3 = frames.at(-1);
  assert.equal(at3.generation, 3);
  const window = new Board(41, 10);
  window.words.set(at3.words);
  // Rows 0 to 3 of the triangle: 1, 3, 3 and 6 cells
  assert.deepEqual([0, 1, 2, 3].map((y) => [...Array(41).keys()].filter((x) => window.get(x, y)).length), [1, 3, 3, 6]);
  assert.equal(at3.live, 6);
  loop.receive({ type: 'step', direction: -1 });
  assert.equal(frames.at(-1).generation, 2);
  loop.receive({ type: 'seek', generation: 50 });
  assert.equal(frames.at(-1).generation, 50);
  assert.equal(frames.at(-1).reached, 50);
});

test("Rule 30's settings: the defaults, and 1D and 3D each keep their own board", () => {
  const setup = defaultRule30Setup();
  assert.equal(setup.is3D, false);
  assert.equal(rule30Automaton(setup), 'rule30');
  assert.deepEqual([rule30Board(setup).width, rule30Board(setup).height], [1024, 512]);
  const on = readRule30Setup({ is3D: true, width: '100', height: '80', edge: 'walls', seed: 'random', density: '0.5' }, 7, setup);
  assert.equal(rule30Automaton(on), 'rule30_2D');
  assert.deepEqual(rule30Board(on), { width: 100, height: 80, edge: 'walls', seed: { key: 'random', density: 0.5, number: 7 } });
  assert.deepEqual(on.line, setup.line, "Rule 30 (1D)'s board stays as it was");
  const off = readRule30Setup({ is3D: false, width: '200', height: '50', edge: 'wrap', seed: 'single', density: '' }, 1, on);
  assert.deepEqual(off.layer, on.layer, "the 2D variant's board stays as it was");
  assert.equal(rule30SeedText(rule30Board(on).seed), 'Random, 50%');
  assert.equal(rule30SeedText(rule30Board(off).seed), 'One cell');
});

test("Rule 30's settings refuse a board too small or too big, a bad density and a missing seed", () => {
  const setup = defaultRule30Setup();
  const fields = { is3D: false, width: '100', height: '50', edge: 'wrap', seed: 'single', density: '0.5' };
  for (const bad of [{ width: '2' }, { width: '8193' }, { height: '1.5' }, { edge: 'round' }, { seed: 'glider' },
    { seed: 'random', density: '0' }, { seed: 'random', density: '1.5' }, { seed: CELLS }]) {
    assert.throws(() => readRule30Setup({ ...fields, ...bad }, 1, setup), FlatSetupError, JSON.stringify(bad));
  }
});

test("a click in Rule 30 (1D)'s top row switches that seed cell, kept from the middle", () => {
  let setup = defaultRule30Setup(); // 1,024 wide, one cell at 512
  setup = withSeedCell(setup, 500);
  assert.deepEqual(setup.line.seed, { key: CELLS, cells: [-12, 0] });
  setup = withSeedCell(setup, 512);
  assert.deepEqual(setup.line.seed.cells, [-12]);
  assert.equal(rule30SeedText(setup.line.seed), 'Your cells, 1');
  // On a board of another width, the cells stay where they were from the middle
  const narrow = readRule30Setup({ is3D: false, width: '30', height: '10', edge: 'wrap', seed: CELLS, density: '' }, 1, setup);
  const row = rule30SeedBoard(narrow);
  assert.deepEqual([...Array(30).keys()].filter((x) => row.get(x, 0)), [3]);
  assert.equal(row.count(), 1, 'only the top row is seeded');
  // ...and a board too narrow for them is refused
  assert.throws(() => readRule30Setup({ is3D: false, width: '20', height: '10', edge: 'wrap', seed: CELLS, density: '' }, 1, setup), FlatSetupError);
  assert.throws(() => withSeedCell(setup, 1024), RangeError);
});

test("Rule 30's seeds: one cell in the middle of the top row, or of the board with 3D on; random fills only the top row in 1D", () => {
  const setup = defaultRule30Setup();
  const line = rule30SeedBoard(setup);
  assert.equal(line.count(), 1);
  assert.equal(line.get(512, 0), 1);
  const layer = rule30SeedBoard({ ...setup, is3D: true });
  assert.equal(layer.count(), 1);
  assert.equal(layer.get(256, 256), 1);
  const random = readRule30Setup({ is3D: false, width: '64', height: '8', edge: 'wrap', seed: 'random', density: '0.5' }, 3, setup);
  const board = rule30SeedBoard(random);
  let below = 0;
  for (let y = 1; y < 8; y++) for (let x = 0; x < 64; x++) below += board.get(x, y);
  assert.equal(below, 0);
  assert.ok(board.count() > 10 && board.count() < 54);
});
