// SPDX-License-Identifier: Apache-2.0
//
// A flat board's cells, bit-packed: 32 cells to a Uint32 word, one row after another (#211). Cell
// (x, y) is bit x & 31 of word y * stride + (x >> 5), and y grows downward, as in an image or an
// RLE pattern. A row's last word may have unused high bits; they stay 0. The flat view draws these
// words as they are, on either backend, and Game of Life 2D's engine (life.js) steps them. The
// helpers below copy, crop and paste boards, for seeds and painting (#214). No DOM, so the tests
// run it in Node.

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

/** A copy of `board`. */
export function copyBoard(board) {
  const out = new Board(board.width, board.height);
  out.words.set(board.words);
  return out;
}

/** Calls fn(x, y) for every live cell, row by row, left to right. */
export function forEachLive(board, fn) {
  const { words, stride, height } = board;
  for (let y = 0; y < height; y++) {
    for (let j = 0; j < stride; j++) {
      let w = words[y * stride + j];
      while (w) {
        const bit = 31 - Math.clz32(w & -w);
        fn((j << 5) + bit, y);
        w &= w - 1;
      }
    }
  }
}

/**
 * The smallest box holding every live cell, or null if none is alive.
 * @returns {{x: number, y: number, width: number, height: number} | null}
 */
export function bounds(board) {
  const { words, stride, height } = board;
  let top = -1, bottom = -1, left = Infinity, right = -1;
  for (let y = 0; y < height; y++) {
    for (let j = 0; j < stride; j++) {
      const w = words[y * stride + j];
      if (!w) continue;
      if (top < 0) top = y;
      bottom = y;
      left = Math.min(left, (j << 5) + 31 - Math.clz32(w & -w));
      right = Math.max(right, (j << 5) + 31 - Math.clz32(w));
    }
  }
  if (top < 0) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** A new board holding the cells of `board` inside `box`, which must lie on it. */
export function crop(board, box) {
  const out = new Board(box.width, box.height);
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      if (board.get(box.x + x, box.y + y)) out.set(x, y, 1);
    }
  }
  return out;
}

/**
 * Brings `source`'s live cells to life on `target`, with the source's top-left corner at (x, y);
 * the cells already alive there stay alive. With `wrap`, cells off an edge come back on the
 * opposite one, as on a torus; without it, a cell off the board is refused, so nothing lands clipped.
 */
export function paste(target, source, x, y, { wrap = false } = {}) {
  const { width, height } = target;
  if (!wrap && (x < 0 || y < 0 || x + source.width > width || y + source.height > height)) {
    throw new RangeError(`A ${source.width} × ${source.height} pattern at (${x}, ${y}) runs off the ${width} × ${height} board.`);
  }
  forEachLive(source, (sx, sy) => {
    const tx = wrap ? mod(x + sx, width) : x + sx;
    const ty = wrap ? mod(y + sy, height) : y + sy;
    target.set(tx, ty, 1);
  });
}

function mod(n, m) {
  return ((n % m) + m) % m;
}
