// SPDX-License-Identifier: Apache-2.0
//
// A flat board's bit-packed cells (#211): where each cell's bit lies, the seams between words, a
// row's unused bits, and the test board the flat view shows.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board, wordsPerRow, place, testBoard, TEST_BOARD } from '../../src/flat/board.js';
import { parseRle, PATTERNS } from '../../src/guide/automata.js';

test('a row takes one word per 32 cells, rounded up', () => {
  assert.equal(wordsPerRow(1), 1);
  assert.equal(wordsPerRow(32), 1);
  assert.equal(wordsPerRow(33), 2);
  assert.equal(wordsPerRow(1000), 32);
});

test('cell (x, y) is bit x & 31 of word y * stride + (x >> 5)', () => {
  const board = new Board(70, 3);
  assert.equal(board.stride, 3);
  board.set(0, 0, 1);
  board.set(31, 0, 1);
  board.set(32, 1, 1);
  board.set(69, 2, 1);
  assert.equal(board.words[0], (1 | (1 << 31)) >>> 0);
  assert.equal(board.words[1 * 3 + 1], 1);
  assert.equal(board.words[2 * 3 + 2], 1 << (69 & 31));
  assert.equal(board.count(), 4);
  for (const [x, y] of [[0, 0], [31, 0], [32, 1], [69, 2]]) assert.equal(board.get(x, y), 1);
  assert.equal(board.get(30, 0), 0);
  assert.equal(board.get(32, 0), 0);
});

test('a cell can be set dead again, and a full row leaves its unused bits 0', () => {
  const board = new Board(40, 1);
  for (let x = 0; x < 40; x++) board.set(x, 0, 1);
  assert.equal(board.words[0], 0xffffffff);
  assert.equal(board.words[1], 0xff); // cells 32 to 39; bits 8 to 31 unused
  board.set(35, 0, 0);
  assert.equal(board.get(35, 0), 0);
  assert.equal(board.count(), 39);
});

test('off the board, get gives 0 and set refuses', () => {
  const board = new Board(10, 10);
  assert.equal(board.get(-1, 0), 0);
  assert.equal(board.get(10, 0), 0);
  assert.throws(() => board.set(10, 0, 1), RangeError);
  assert.throws(() => new Board(0, 5), RangeError);
  assert.throws(() => new Board(2.5, 5), RangeError);
});

test('a pattern goes on whole, or not at all', () => {
  const board = new Board(10, 10);
  const glider = parseRle(PATTERNS.glider);
  place(board, glider, 2, 3);
  assert.equal(board.count(), 5);
  assert.equal(board.get(3, 3), 1); // .o. at the top
  assert.throws(() => place(board, glider, 8, 8), RangeError);
  assert.equal(board.count(), 5);
});

test('the test board is the same every time, with its corners and last column alive', () => {
  const a = testBoard();
  const b = testBoard();
  assert.deepEqual(a.words, b.words);
  assert.equal(a.width, TEST_BOARD.width);
  assert.equal(a.width % 32 === 0, false, 'its last word is part used');
  const { width, height } = a;
  for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) assert.equal(a.get(x, y), 1);
  // The last word of every row has no bit set beyond the board's edge
  const spare = ~((1 << (width & 31)) - 1) >>> 0;
  for (let y = 0; y < height; y++) assert.equal(a.words[y * a.stride + a.stride - 1] & spare, 0);
  assert.ok(a.count() > 30000, 'the disc at half density is there');
});
