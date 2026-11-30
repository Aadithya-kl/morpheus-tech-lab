// SPDX-License-Identifier: Apache-2.0
//
// RLE (#214): patterns read in and write out unchanged, boards write out and read back cell for
// cell, the forms other programs write are read, and what can't be run here is refused, saying why.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board, place } from '../../src/flat/board.js';
import { readRle, writeRle, RleError, LINE_LENGTH } from '../../src/flat/rle.js';
import { CONWAY, parseRule } from '../../src/flat/rules.js';
import { parseRle, PATTERNS, seededRandom } from '../../src/guide/automata.js';

function cellsOf(board) {
  const cells = [];
  for (let y = 0; y < board.height; y++) for (let x = 0; x < board.width; x++) if (board.get(x, y)) cells.push([x, y]);
  return cells;
}

// Patterns as Life programs write them, each of which must come back out exactly as it went in
const WRITTEN = [
  'x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!\n',
  '#N Glider\n#C The smallest spaceship.\nx = 3, y = 3, rule = B3/S23\nbo$2bo$3o!\n',
  // Bill Gosper's glider gun, as LifeWiki gives it: its first line breaks at 70 characters
  'x = 36, y = 9, rule = B3/S23\n24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4b\nobo$10bo5bo7bo$11bo3bo$12b2o!\n',
  // Empty rows before and after, and a board wider than its cells: the header keeps the size
  'x = 5, y = 6\n3$4bo!\n',
  'x = 40, y = 3, rule = B36/S23\n2o36b2o2$o!\n',
  'x = 64, y = 2, rule = B3/S\n31b2o30bo$32o!\n',
];

test('patterns read in and write out unchanged', () => {
  for (const text of WRITTEN) {
    const read = readRle(text);
    assert.equal(writeRle(read.board, { rules: read.rules, comments: read.comments }), text, text);
  }
});

test('a pattern reads in cell for cell', () => {
  const { board, rules, name, comments } = readRle(WRITTEN[1]);
  assert.deepEqual([board.width, board.height], [3, 3]);
  assert.deepEqual(cellsOf(board), parseRle(PATTERNS.glider).sort(([ax, ay], [bx, by]) => ay - by || ax - bx));
  assert.deepEqual(rules, { birth: [3], survival: [2, 3] });
  assert.equal(name, 'Glider');
  assert.deepEqual(comments, ['#N Glider', '#C The smallest spaceship.']);

  const gun = readRle(WRITTEN[2]).board;
  assert.equal(gun.count(), 36);
  assert.deepEqual(cellsOf(gun).sort(), parseRle(PATTERNS.gosperGun).sort());
});

test('a board writes out and reads back cell for cell, its lines no longer than 70 characters', () => {
  const random = seededRandom(214);
  const sizes = [[1, 1], [3, 3], [31, 4], [32, 5], [33, 2], [70, 3], [100, 40], [257, 9]];
  for (const density of [0.05, 0.5, 0.95]) {
    for (const [width, height] of sizes) {
      const board = new Board(width, height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (random() < density) board.set(x, y, 1);
      board.set(width - 1, height - 1, 1); // so a reader doesn't need the header to know the size
      const text = writeRle(board, { rules: CONWAY });
      for (const line of text.split('\n')) assert.ok(line.length <= LINE_LENGTH, line);
      const back = readRle(text);
      assert.deepEqual([back.board.width, back.board.height], [width, height]);
      assert.deepEqual(back.board.words, board.words, `${width} × ${height} at ${density}`);
      assert.equal(writeRle(back.board, { rules: back.rules }), text);
    }
  }
});

test('the forms other programs write are read', () => {
  const glider = cellsOf(readRle(WRITTEN[0]).board);
  const same = [
    'bo$2bo$3o!', // no header
    'x = 3, y = 3, rule = b3/s23\nbo$2bo$3o!', // lower case, no newline at the end
    'x = 3, y = 3, rule = 23/3\nbo$2bo$3o!', // survival/birth, the older way round
    'x = 3, y = 3, rule = B3/S23:T64,64\nbo$2bo$3o!', // Golly's torus, which the board's edge stands in for
    'x=3,y=3,rule=B3/S23\r\nb\r\no$2bo$\r\n3o!\r\n', // CRLF, no spaces, rows broken anywhere
    '#C made by hand\n\nx = 3, y = 3\nbo3b$2bo$3o!\nAnything after the end is ignored: 9z$', // trailing dead cells, free text
    'x = 3, y = 3\nbo$2bo$3o', // no ! at the end
  ];
  for (const text of same) assert.deepEqual(cellsOf(readRle(text).board), glider, JSON.stringify(text));
  assert.deepEqual(readRle(same[2]).rules, { birth: [3], survival: [2, 3] });
  assert.deepEqual(readRle(same[3]).rules, CONWAY);
  assert.equal(readRle(same[0]).rules, null);
});

test("what can't run here is refused, saying why", () => {
  const bad = [
    ['x = 3, y = 3, rule = B03/S23\nbo$2bo$3o!', /B0/],
    ['x = 3, y = 3, rule = B2/S34H\nbo$2bo$3o!', /B\/S rule/],
    ['x = 3, y = 3, rule = Life\nbo$2bo$3o!', /B\/S rule/],
    ['x = 2, y = 1, rule = B3/S23\nAB!', /more than two states/],
    ['x = 2, y = 1\no*o!', /unexpected "\*"/],
    ['x = three, y = 3\n3o!', /header/],
    ['x = 3, y = 3\n3b$3b!', /no live cells/],
    ['#C nothing\n', /no live cells/],
    ['99999999999o!', /too large/],
    ['3000000000o!', /runs past/],
  ];
  for (const [text, message] of bad) {
    assert.throws(() => readRle(text), (err) => err instanceof RleError && message.test(err.message), text);
  }
  // A pattern larger than the largest board is refused before anything is made for it
  assert.throws(() => readRle('x = 100, y = 1\no!', { maxSide: 64 }), (err) => err instanceof RleError && /largest board/.test(err.message));
  assert.throws(() => readRle('9000o!', { maxSide: 8192 }), (err) => err instanceof RleError && /runs past 8,192/.test(err.message));
  assert.throws(() => readRle(42), RleError);
});

test('a rule written out is the one read', () => {
  const board = new Board(4, 4);
  place(board, [[1, 1], [2, 2]], 0, 0);
  for (const rule of ['B3/S23', 'B36/S23', 'B2/S', 'B3678/S34678']) {
    assert.deepEqual(readRle(writeRle(board, { rules: parseRule(rule) })).rules, parseRule(rule));
  }
  assert.match(writeRle(board), /^x = 4, y = 4\n/);
  assert.throws(() => writeRle(board, { comments: ['not a comment'] }), RleError);
});
