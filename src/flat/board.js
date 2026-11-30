// SPDX-License-Identifier: Apache-2.0
//
// A flat board's cells, bit-packed: 32 cells to a Uint32 word, one row after another (#211). Cell
// (x, y) is bit x & 31 of word y * stride + (x >> 5), and y grows downward, as in an image or an
// RLE pattern. A row's last word may have unused high bits; they stay 0. The flat view draws these
// words as they are, on either backend, and Game of Life 2D's engine (life.js) steps them. No DOM,
// so the tests run it in Node.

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
