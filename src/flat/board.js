// SPDX-License-Identifier: Apache-2.0
//
// A flat board's cells, bit-packed: 32 cells to a Uint32 word, one row after another (#211). Cell
// (x, y) is bit x & 31 of word y * stride + (x >> 5), and y grows downward, as in an image or an
// RLE pattern. A row's last word may have unused high bits; they stay 0. The flat view draws these
// words as they are, on either backend, and Game of Life 2D's engine steps them (#212). No DOM, so
// the tests run it in Node.

import { parseRle, PATTERNS } from '../guide/automata.js';

/** Words per row for a board `width` cells wide. */
export function wordsPerRow(width) {
  return Math.ceil(width / 32);
}

export class Board {
  /**
   * @param {number} width - cells across, at least 1
   * @param {number} height - cells down, at least 1
   */
  constructor(width, height) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new RangeError(`A board is at least 1 × 1 cells, in whole cells, not ${width} × ${height}.`);
    }
    this.width = width;
    this.height = height;
    this.stride = wordsPerRow(width);
    this.words = new Uint32Array(this.stride * height);
  }

  inside(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** 1 if cell (x, y) is alive, else 0; 0 off the board. */
  get(x, y) {
    if (!this.inside(x, y)) return 0;
    return (this.words[y * this.stride + (x >> 5)] >>> (x & 31)) & 1;
  }

  /** Sets cell (x, y) alive (1) or dead (0). A cell off the board is refused. */
  set(x, y, alive) {
    if (!this.inside(x, y)) throw new RangeError(`Cell (${x}, ${y}) is off the ${this.width} × ${this.height} board.`);
    const i = y * this.stride + (x >> 5);
    const bit = 1 << (x & 31);
    this.words[i] = alive ? this.words[i] | bit : this.words[i] & ~bit;
  }

  /** The number of live cells. */
  count() {
    let n = 0;
    for (const w of this.words) n += popcount(w);
    return n;
  }
}

function popcount(w) {
  w -= (w >>> 1) & 0x55555555;
  w = (w & 0x33333333) + ((w >>> 2) & 0x33333333);
  return (((w + (w >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Puts a pattern on the board with its top-left corner at (x, y). Cells off the board are
 * refused, so a pattern never lands clipped.
 * @param {Board} board
 * @param {[number, number][]} cells - as parseRle() gives them
 */
export function place(board, cells, x, y) {
  for (const [cx, cy] of cells) {
    if (!board.inside(x + cx, y + cy)) {
      throw new RangeError(`A pattern at (${x}, ${y}) runs off the ${board.width} × ${board.height} board.`);
    }
  }
  for (const [cx, cy] of cells) board.set(x + cx, y + cy, 1);
}

/** The test board's size: not a multiple of 32 across, so a row's last word is part used. */
export const TEST_BOARD = Object.freeze({ width: 1000, height: 600 });

/**
 * The fixed board the flat view shows until Game of Life 2D has an engine (#211). Each part checks
 * something by eye:
 * - Gosper's glider gun, a glider, the R-pentomino and a blinker: real patterns, at their true size.
 * - A checkerboard: one-cell detail, which must stay sharp, not blur, as the view zooms.
 * - The four corner cells and a frame one cell inside the edge: the board's extent, and its last
 *   column, which ends part way through a word.
 * - Cells either side of each 32-cell word boundary along one row: the packing's seams.
 * - A disc of cells at half density: the shading when zoomed out past one cell per pixel.
 */
export function testBoard() {
  const { width, height } = TEST_BOARD;
  const board = new Board(width, height);
  for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) board.set(x, y, 1);
  for (let x = 2; x < width - 2; x++) {
    board.set(x, 2, 1);
    board.set(x, height - 3, 1);
  }
  for (let y = 2; y < height - 2; y++) {
    board.set(2, y, 1);
    board.set(width - 3, y, 1);
  }
  place(board, parseRle(PATTERNS.gosperGun), 40, 40);
  place(board, parseRle(PATTERNS.glider), 120, 60);
  place(board, parseRle(PATTERNS.rPentomino), 500, 300);
  place(board, parseRle(PATTERNS.blinker), 200, 120);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) if ((x + y) % 2 === 0) board.set(40 + x, 160 + y, 1);
  }
  for (let x = 31; x < width; x += 32) {
    board.set(x, 100, 1);
    if (x + 1 < width - 2) board.set(x + 1, 100, 1);
  }
  // Half the cells of a disc, by a fixed hash of each cell, so the board is the same every time
  const cx = 780, cy = 360, r = 150;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && (Math.imul(x * 73856093 ^ y * 19349663, 0x9e3779b1) >>> 31)) {
        board.set(x, y, 1);
      }
    }
  }
  return board;
}
