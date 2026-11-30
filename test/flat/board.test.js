// SPDX-License-Identifier: Apache-2.0
//
// A flat board's bit-packed cells (#211): where each cell's bit lies, the seams between words,
// and a row's unused bits.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board, wordsPerRow, place, copyBoard, forEachLive, bounds, crop, paste } from '../../src/flat/board.js';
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

test('the live cells come row by row, left to right, bit 31 included', () => {
  const board = new Board(70, 4);
  const cells = [[31, 0], [0, 1], [32, 1], [69, 1], [63, 3], [64, 3]];
  for (const [x, y] of cells) board.set(x, y, 1);
  const seen = [];
  forEachLive(board, (x, y) => seen.push([x, y]));
  assert.deepEqual(seen, cells);
});

test("bounds is the live cells' box, and crop and paste carry cells between boards", () => {
  const board = new Board(100, 20);
  assert.equal(bounds(board), null);
  place(board, parseRle(PATTERNS.gosperGun), 30, 6);
  assert.deepEqual(bounds(board), { x: 30, y: 6, width: 36, height: 9 });
  const gun = crop(board, bounds(board));
  assert.deepEqual([gun.width, gun.height, gun.count()], [36, 9, 36]);
  const again = new Board(100, 20);
  paste(again, gun, 30, 6);
  assert.deepEqual(again.words, board.words);
  // Off the board: refused, unless the board wraps, when the cells come round
  assert.throws(() => paste(new Board(100, 20), gun, 70, 0), RangeError);
  const torus = new Board(40, 10);
  paste(torus, gun, 20, 5, { wrap: true });
  assert.equal(torus.count(), 36);
  for (const [x, y] of parseRle(PATTERNS.gosperGun)) assert.equal(torus.get((20 + x) % 40, (5 + y) % 10), 1);
  const copy = copyBoard(board);
  assert.deepEqual(copy.words, board.words);
  copy.set(0, 0, 1);
  assert.equal(board.get(0, 0), 0);
});
