// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's engine (#212): the bit-packed step against the plain reference, cell for
// cell, on boards that wrap or have walls, of widths either side of a word, under Conway's rule
// and others; and against published facts about Life's patterns.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board, place } from '../../src/flat/board.js';
import { LifeStepper, LifeError } from '../../src/flat/life.js';
import { ReferenceLife } from '../../src/flat/reference.js';
import { CONWAY, parseRule, ruleText, validateRules, RuleError } from '../../src/flat/rules.js';
import { parseRle, PATTERNS, seededRandom } from '../../src/guide/automata.js';

// Steps a copy of a board `generations` times, swapping two boards; the board itself is left as it was
function run(board, stepper, generations) {
  let a = new Board(board.width, board.height);
  a.words.set(board.words);
  let b = new Board(board.width, board.height);
  for (let i = 0; i < generations; i++) {
    stepper.step(a, b);
    [a, b] = [b, a];
  }
  return a;
}

function cellsOf(board) {
  const cells = [];
  for (let y = 0; y < board.height; y++) for (let x = 0; x < board.width; x++) if (board.get(x, y)) cells.push([x, y]);
  return cells;
}

function boardWith(width, height, cells, x = 0, y = 0) {
  const board = new Board(width, height);
  place(board, cells, x, y);
  return board;
}

test('the engine matches the reference, cell for cell, wrapping or with walls', () => {
  const rules = [CONWAY, parseRule('B36/S23'), parseRule('B2/S'), parseRule('B3678/S34678'), parseRule('B1/S012345678')];
  const sizes = [[3, 3], [5, 4], [31, 7], [32, 6], [33, 9], [64, 5], [65, 11], [100, 13]];
  const random = seededRandom(212);
  for (const edge of ['wrap', 'walls']) {
    for (const rule of rules) {
      for (const [width, height] of sizes) {
        const board = new Board(width, height);
        const reference = new ReferenceLife({ width, height, rules: rule, edge });
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (random() < 0.35) {
              board.set(x, y, 1);
              reference.set(x, y, 1);
            }
          }
        }
        const stepper = new LifeStepper({ width, height, rules: rule, edge });
        let a = board;
        let b = new Board(width, height);
        for (let g = 1; g <= 12; g++) {
          stepper.step(a, b);
          [a, b] = [b, a];
          reference.step();
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (a.get(x, y) !== reference.cells[y * width + x]) {
                assert.fail(`${ruleText(rule)}, ${edge}, ${width} × ${height}: cell (${x}, ${y}) differs at generation ${g}`);
              }
            }
          }
        }
      }
    }
  }
});

test('a row keeps its bits past the board\'s width at 0', () => {
  const stepper = new LifeStepper({ width: 33, height: 5, rules: parseRule('B1/S012345678'), edge: 'wrap' });
  const board = boardWith(33, 5, [[32, 2]]);
  const after = run(board, stepper, 3);
  for (let y = 0; y < 5; y++) assert.equal(after.words[y * 2 + 1] >>> 1, 0);
});

test('a blinker repeats every 2 generations, and not every 1', () => {
  const stepper = new LifeStepper({ width: 16, height: 16, rules: CONWAY, edge: 'walls' });
  const start = boardWith(16, 16, parseRle(PATTERNS.blinker), 6, 7);
  assert.notDeepEqual(run(start, stepper, 1).words, start.words);
  assert.deepEqual(run(start, stepper, 2).words, start.words);
});

test('a glider moves one cell diagonally every 4 generations', () => {
  const stepper = new LifeStepper({ width: 40, height: 40, rules: CONWAY, edge: 'walls' });
  const glider = parseRle(PATTERNS.glider);
  const start = boardWith(40, 40, glider, 5, 5);
  assert.deepEqual(cellsOf(run(start, stepper, 4)), cellsOf(boardWith(40, 40, glider, 6, 6)));
  assert.deepEqual(cellsOf(run(start, stepper, 40)), cellsOf(boardWith(40, 40, glider, 15, 15)));
});

test('a glider on a wrapping board comes round to where it began', () => {
  const stepper = new LifeStepper({ width: 20, height: 20, rules: CONWAY, edge: 'wrap' });
  const start = boardWith(20, 20, parseRle(PATTERNS.glider), 3, 3);
  // 20 cells down and across at one per 4 generations
  assert.deepEqual(run(start, stepper, 80).words, start.words);
});

test('the R-pentomino settles at generation 1103 with 116 cells', () => {
  // Wide enough that none of its six gliders reaches a wall by generation 1200
  const side = 1024;
  const stepper = new LifeStepper({ width: side, height: side, rules: CONWAY, edge: 'walls' });
  let board = run(boardWith(side, side, parseRle(PATTERNS.rPentomino), 510, 510), stepper, 1103);
  assert.equal(board.count(), 116);
  // From then on its count stays: still lifes, blinkers and gliders flying off
  for (let g = 1104; g <= 1200; g++) {
    board = run(board, stepper, 1);
    assert.equal(board.count(), 116, `generation ${g}`);
  }
});

test('Gosper\'s gun fires a glider every 30 generations', () => {
  const stepper = new LifeStepper({ width: 200, height: 200, rules: CONWAY, edge: 'walls' });
  const start = boardWith(200, 200, parseRle(PATTERNS.gosperGun), 10, 10);
  // The gun is 36 cells; each glider adds 5, as long as none has reached a wall
  assert.equal(start.count(), 36);
  assert.equal(run(start, stepper, 120).count() - run(start, stepper, 30).count(), 15);
});

test('a stepper refuses a board under 3 a side, an unknown edge, B0, and stepping in place', () => {
  assert.throws(() => new LifeStepper({ width: 2, height: 5, rules: CONWAY, edge: 'wrap' }), LifeError);
  assert.throws(() => new LifeStepper({ width: 5, height: 5, rules: CONWAY, edge: 'open' }), LifeError);
  assert.throws(() => new LifeStepper({ width: 5, height: 5, rules: { birth: [0, 3], survival: [2] }, edge: 'wrap' }), RuleError);
  const stepper = new LifeStepper({ width: 5, height: 5, rules: CONWAY, edge: 'wrap' });
  const board = new Board(5, 5);
  assert.throws(() => stepper.step(board, board), LifeError);
  assert.throws(() => stepper.step(board, new Board(6, 5)), LifeError);
});

test('rules read and write as B…/S…', () => {
  assert.deepEqual(parseRule('B3/S23'), { birth: [3], survival: [2, 3] });
  assert.deepEqual(parseRule(' b36 / s32 '), { birth: [3, 6], survival: [2, 3] });
  assert.deepEqual(parseRule('B2/S'), { birth: [2], survival: [] });
  assert.equal(ruleText(parseRule('B36/S23')), 'B36/S23');
  for (const bad of ['', '3/23', 'B9/S23', 'B03/S23', 'B/S23', 'B3S23']) assert.throws(() => parseRule(bad), RuleError, bad);
  assert.throws(() => validateRules({ birth: [3], survival: [9] }), RuleError);
});
