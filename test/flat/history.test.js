// SPDX-License-Identifier: Apache-2.0
//
// A Game of Life 2D run going backward (#212): every generation reached by stepping back, by a
// jump or by playing backward is the one stepping forward made, bit for bit, however few
// generations the budgets let it keep.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board } from '../../src/flat/board.js';
import { LifeStepper } from '../../src/flat/life.js';
import { FlatRun, CpuEngine } from '../../src/flat/history.js';
import { CONWAY } from '../../src/flat/rules.js';
import { seededRandom } from '../../src/guide/automata.js';

const WIDTH = 70;
const HEIGHT = 40;

function soup(seed) {
  const random = seededRandom(seed);
  const board = new Board(WIDTH, HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) if (random() < 0.3) board.set(x, y, 1);
  return board;
}

// Every generation 0 to n, stepped forward only
function truth(seed, edge, n) {
  const stepper = new LifeStepper({ width: WIDTH, height: HEIGHT, rules: CONWAY, edge });
  const out = [seed.words.slice()];
  let a = new Board(WIDTH, HEIGHT);
  a.words.set(seed.words);
  let b = new Board(WIDTH, HEIGHT);
  for (let g = 1; g <= n; g++) {
    stepper.step(a, b);
    [a, b] = [b, a];
    out.push(a.words.slice());
  }
  return out;
}

const FRAME = new Board(WIDTH, HEIGHT).words.byteLength;
const BUDGETS = [
  { name: 'roomy', keyframeBytes: 1e8, recentBytes: 1e8 },
  { name: 'tight', keyframeBytes: 5 * FRAME, recentBytes: 3 * FRAME, every: 4 },
  { name: 'none', keyframeBytes: 0, recentBytes: 0, every: 2 },
];

for (const budget of BUDGETS) {
  for (const edge of ['wrap', 'walls']) {
    test(`stepping back from 300 to 0 gives every generation again (${budget.name} budgets, ${edge})`, () => {
      const seed = soup(7);
      const expected = truth(seed, edge, 300);
      const run = new FlatRun({ seed, rules: CONWAY, edge, ...budget });
      for (let g = 1; g <= 300; g++) {
        run.forward();
        assert.deepEqual(run.board.words, expected[g], `forward to ${g}`);
      }
      while (run.back()) {
        assert.deepEqual(run.board.words, expected[run.generation], `back to ${run.generation}`);
      }
      assert.equal(run.generation, 0);
      assert.equal(run.back(), false);
    });

    test(`jumps anywhere give the same generations (${budget.name} budgets, ${edge})`, () => {
      const seed = soup(11);
      const expected = truth(seed, edge, 400);
      const run = new FlatRun({ seed, rules: CONWAY, edge, ...budget });
      const random = seededRandom(3);
      for (let i = 0; i < 60; i++) {
        const target = Math.floor(random() * 401);
        run.goTo(target);
        assert.equal(run.generation, target);
        assert.deepEqual(run.board.words, expected[target], `jump to ${target}`);
        if (random() < 0.5) {
          run.back();
          assert.deepEqual(run.board.words, expected[run.generation], `then back to ${run.generation}`);
        }
      }
      assert.ok(run.reached <= 400);
    });
  }
}

test('the keyframes stay within their budget, and generation 0 always stays', () => {
  const seed = soup(5);
  const run = new FlatRun({ seed, rules: CONWAY, edge: 'wrap', keyframeBytes: 6 * FRAME, recentBytes: 2 * FRAME, every: 2 });
  run.goTo(500);
  assert.ok(run.keyframeTotal <= 6 * FRAME);
  assert.ok(run.keyframes.has(0));
  assert.ok(run.every > 2, 'K doubled as they thinned');
  assert.ok(run.recent.size <= 2);
  assert.equal(run.reached, 500);
});

test('the seed is copied, so changing it later changes nothing', () => {
  const seed = soup(9);
  const before = seed.words.slice();
  const run = new FlatRun({ seed, rules: CONWAY, edge: 'walls' });
  seed.words.fill(0);
  run.goTo(10);
  run.goTo(0);
  assert.deepEqual(run.board.words, before);
});

// An engine like the GPU's (#213): its keyframes arrive later than they are taken, and its kept
// copies are tokens into storage it reuses, so a dropped token's copy is overwritten
class LateEngine extends CpuEngine {
  constructor(options) {
    super(options);
    this.waiting = [];
    this.slots = [];
    this.free = [];
  }

  capture() {
    const frame = { words: null };
    this.waiting.push([frame, this.board.words.slice()]);
    return frame;
  }

  // The keyframes taken so far arrive
  arrive() {
    for (const [frame, words] of this.waiting) frame.words = words;
    this.waiting = [];
  }

  keep() {
    const slot = this.free.length ? this.free.pop() : this.slots.length;
    this.slots[slot] = this.board.words.slice();
    return slot;
  }

  restore(slot) {
    this.board.words.set(this.slots[slot]);
  }

  drop(slot) {
    this.free.push(slot);
  }
}

for (const edge of ['wrap', 'walls']) {
  test(`keyframes that arrive late, and kept copies reused, still give every generation again (${edge})`, () => {
    const seed = soup(11);
    const expected = truth(seed, edge, 200);
    let engine;
    const run = new FlatRun({
      seed, rules: CONWAY, edge, keyframeBytes: 8 * FRAME, recentBytes: 3 * FRAME, every: 4,
      engine: (options) => (engine = new LateEngine(options)),
    });
    const random = seededRandom(13);
    for (let i = 0; i < 80; i++) {
      const target = Math.floor(random() * 201);
      run.goTo(target);
      assert.deepEqual(run.board.words, expected[target], `jump ${i} to ${target}`);
      if (i % 3 === 0) engine.arrive(); // some arrive in between, some not yet
    }
    for (let g = run.generation; g > 0; g--) {
      run.back();
      assert.deepEqual(run.board.words, expected[g - 1], `back to ${g - 1}`);
    }
    assert.ok(run.recent.size <= run.recentLimit);
  });
}
