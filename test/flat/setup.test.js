// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's settings (#212): the Board popover's fields read and checked, and the seed
// boards they make.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSetup, readSetup, seedBoard, seedText, SEEDS, MAX_SIDE, FlatSetupError, PATTERN, patternSeed, withSeed } from '../../src/flat/setup.js';
import { Board, place } from '../../src/flat/board.js';
import { parseRle, PATTERNS } from '../../src/guide/automata.js';
import { RuleError } from '../../src/flat/rules.js';
import { LifeStepper } from '../../src/flat/life.js';

const FIELDS = { width: '200', height: '120', edge: 'walls', rule: 'B36/S23', seed: 'random', density: '0.3' };

test('the fields read into settings', () => {
  const setup = readSetup(FIELDS, 42);
  assert.deepEqual(setup, {
    width: 200, height: 120, edge: 'walls', rules: { birth: [3, 6], survival: [2, 3] },
    seed: { key: 'random', density: 0.3, number: 42 },
  });
  assert.ok(Object.isFrozen(setup));
});

test('a bad field is refused, saying which', () => {
  const bad = [
    [{ width: '2' }, FlatSetupError, /width/],
    [{ height: String(MAX_SIDE + 1) }, FlatSetupError, /height/],
    [{ width: '10.5' }, FlatSetupError, /width/],
    [{ edge: 'open' }, FlatSetupError, /edge/],
    [{ rule: 'B0/S23' }, RuleError, /B0/],
    [{ rule: 'Conway' }, RuleError, /B3\/S23/],
    [{ seed: 'nothing' }, FlatSetupError, /seed/],
    [{ density: '0' }, FlatSetupError, /density/],
    [{ density: '1.5' }, FlatSetupError, /density/],
    [{ seed: 'gosperGun', width: '20' }, FlatSetupError, /36 × 9/],
  ];
  for (const [change, kind, message] of bad) {
    assert.throws(() => readSetup({ ...FIELDS, ...change }, 1), (err) => err instanceof kind && message.test(err.message), JSON.stringify(change));
  }
});

test('a soup is the same for the same number, and about as dense as asked', () => {
  const setup = readSetup({ ...FIELDS, width: '256', height: '256', density: '0.25' }, 7);
  const a = seedBoard(setup);
  assert.deepEqual(seedBoard(setup).words, a.words);
  assert.notDeepEqual(seedBoard(readSetup({ ...FIELDS, width: '256', height: '256', density: '0.25' }, 8)).words, a.words);
  const share = a.count() / (256 * 256);
  assert.ok(Math.abs(share - 0.25) < 0.01, `density ${share}`);
});

test('a pattern goes in the middle of the board, whole', () => {
  for (const kind of SEEDS.filter((s) => s.rle)) {
    const board = seedBoard(readSetup({ ...FIELDS, seed: kind.key }, 1));
    assert.ok(board.count() > 0, kind.key);
  }
  const glider = seedBoard(readSetup({ ...FIELDS, width: '10', height: '10', seed: 'glider' }, 1));
  // A 3 × 3 glider at (3, 3)
  assert.equal(glider.count(), 5);
  assert.equal(glider.get(4, 3), 1);
  assert.equal(glider.get(3, 5), 1);
});

test('the default settings make a run', () => {
  const setup = defaultSetup();
  const board = seedBoard(setup);
  assert.equal(board.width, 1024);
  assert.doesNotThrow(() => new LifeStepper({ width: setup.width, height: setup.height, rules: setup.rules, edge: setup.edge }));
  assert.equal(seedText(setup.seed), 'Random soup, 25%');
  assert.equal(seedText({ key: 'acorn' }), 'Acorn');
});

test('a painted pattern is a seed: in place on its own board, in the middle of another', () => {
  const painted = new Board(200, 120);
  place(painted, parseRle(PATTERNS.glider), 7, 90);
  place(painted, parseRle(PATTERNS.blinker), 20, 100);
  const seed = patternSeed(painted, 'Painted');
  assert.equal(seed.key, PATTERN);
  assert.deepEqual([seed.pattern.width, seed.pattern.height, seed.count], [16, 11, 8]);
  assert.equal(seedText(seed), 'Painted, 8 cells');

  const setup = withSeed(readSetup(FIELDS, 1), seed);
  assert.ok(Object.isFrozen(setup));
  assert.deepEqual(seedBoard(setup).words, painted.words);
  // Kept by the popover's fields, on a board of another size, where it goes in the middle
  const smaller = readSetup({ ...FIELDS, width: '50', height: '40', seed: PATTERN }, 2, setup);
  assert.equal(smaller.seed, seed);
  const board = seedBoard(smaller);
  assert.equal(board.count(), 8);
  assert.equal(board.get(17 + 1, 14), 1); // the glider's top cell, the 16 × 11 box at (17, 14)
  // A board too small for it, or a pattern seed when there is none, is refused
  assert.throws(() => readSetup({ ...FIELDS, width: '15', seed: PATTERN }, 2, setup), (err) => err instanceof FlatSetupError && /16 × 11/.test(err.message));
  assert.throws(() => readSetup({ ...FIELDS, seed: PATTERN }, 2, defaultSetup()), FlatSetupError);
  assert.throws(() => readSetup({ ...FIELDS, seed: PATTERN }, 2), FlatSetupError);
  // Rules can come with it, from an imported file
  assert.deepEqual(withSeed(setup, seed, { birth: [3, 6], survival: [2, 3] }).rules, { birth: [3, 6], survival: [2, 3] });
});

test('an empty board is a seed too', () => {
  const seed = patternSeed(new Board(30, 30), 'Painted');
  assert.equal(seed.pattern, null);
  assert.equal(seedText(seed), 'Painted, 0 cells');
  assert.equal(seedBoard(withSeed(readSetup(FIELDS, 1), seed)).count(), 0);
});
