// SPDX-License-Identifier: Apache-2.0
//
// Rule 30 (1D) on the flat view (#215): each generation is a row down the plane, and the run
// goes on without end. The board the view draws is a window of the latest rows, `height` of them:
// generation g's window holds rows max(0, g - height + 1) to g, top to bottom, so it fills from
// the top and then scrolls up a row a generation. Only that window is kept whole.
//
// A row is cheap to make, so going backward keeps rows only:
// - Keyframes: row 0, always, and every K-th row, under a byte budget; when they pass it, every
//   other one goes and K doubles, as history.js and unbounded/keyframes.js do.
// - A step back needs the row scrolling in at the top again: it is made forward from the nearest
//   keyframe before it, keeping the rows on the way, so the steps back after it are copies.
// - A jump rebuilds the window from the row at its top.
// The step is deterministic, so a row made again is the same, bit for bit. LineRun takes the
// calls FlatRun takes, so the run loop (loop.js) plays it as it plays Game of Life 2D. No DOM, so
// the tests run it in Node.

import { Board } from './board.js';
import { rule30Row, checkRule30Board } from './rule30.js';

/** Keyframe rows, at most, in bytes. */
export const LINE_KEYFRAME_BYTES = 64 * 1024 * 1024;
/** A keyframe every this many rows at first; it doubles as they thin. */
export const LINE_KEYFRAME_EVERY = 64;
/** A jump back at most this far goes a row at a time; a longer one builds the window again. */
const BACK_STEPS = 16;

export class LineRun {
  /**
   * @param {object} options
   * @param {Board} options.seed - its first row is generation 0; the rest is not read
   * @param {'wrap' | 'walls'} options.edge
   * @param {number} [options.keyframeBytes]
   * @param {number} [options.every] - K at first
   */
  constructor({ seed, edge, keyframeBytes = LINE_KEYFRAME_BYTES, every = LINE_KEYFRAME_EVERY }) {
    const { width, height } = seed;
    checkRule30Board({ width, height, edge });
    this.width = width;
    this.height = height;
    this.edge = edge;
    this.stride = seed.stride;
    this.rowBytes = this.stride * 4;
    this.window = new Board(width, height);
    this.window.words.set(seed.words.subarray(0, this.stride));
    this.generation = 0;
    /** The furthest generation reached, so the furthest a scrub can go without new work. */
    this.reached = 0;
    this.keyframeBytes = keyframeBytes;
    this.every = every;
    this.keyframes = new Map([[0, seed.words.slice(0, this.stride)]]); // generation -> its row
    this.keyframeTotal = 0; // bytes, row 0's not counted: it always stays
    this.segment = null; // {from, rows}: the rows from `from` on, made last for a step back
  }

  /** The window the view draws. */
  get board() {
    return this.window;
  }

  /** One generation forward: a row is added below, or the window scrolls up. */
  forward() {
    const { stride, height, window: { words } } = this;
    const g = this.generation;
    const at = Math.min(g, height - 1) * stride; // the current row
    if (g + 1 < height) {
      rule30Row(words, at, words, at + stride, this.width, this.edge);
    } else {
      words.copyWithin(0, stride); // the top row goes, and the current one moves up a row
      rule30Row(words, at - stride, words, at, this.width, this.edge);
    }
    this.generation = g + 1;
    this.keep(this.generation, this.currentRow());
    this.reached = Math.max(this.reached, this.generation);
  }

  /** One generation back; false at generation 0. */
  back() {
    const g = this.generation;
    if (g === 0) return false;
    const { stride, height, window: { words } } = this;
    if (g < height) {
      words.fill(0, g * stride, (g + 1) * stride);
    } else {
      // The window scrolls down a row, and the row before its top comes back in
      words.copyWithin(stride, 0, (height - 1) * stride);
      words.set(this.rowAt(g - height), 0);
    }
    this.generation = g - 1;
    return true;
  }

  /**
   * Goes to `target`: forward or back a row at a time when it is near, else the window is built
   * again from the row at its top.
   * @param {number} target - 0 or more
   */
  goTo(target) {
    if (!Number.isInteger(target) || target < 0) throw new RangeError(`A run goes to generation 0 or later, not ${target}.`);
    const g = this.generation;
    if (target === g) return;
    if (target > g && target - g <= this.height) {
      while (this.generation < target) this.forward();
      return;
    }
    if (target < g && g - target <= BACK_STEPS) {
      while (this.generation > target) this.back();
      return;
    }
    const { stride, height, window: { words } } = this;
    const top = Math.max(0, target - height + 1);
    words.fill(0);
    words.set(this.rowAt(top), 0);
    this.generation = top;
    for (let n = top; n < target; n++) {
      const at = (n - top) * stride;
      rule30Row(words, at, words, at + stride, this.width, this.edge);
      this.generation = n + 1;
      this.keep(n + 1, words.subarray(at + stride, at + 2 * stride));
    }
    this.reached = Math.max(this.reached, this.generation);
  }

  /** The live cells in the current generation's row. */
  live() {
    let n = 0;
    for (const w of this.currentRow()) n += popcount(w);
    return n;
  }

  /** A copy of the window's words, to show. */
  frameWords() {
    return this.window.words.slice();
  }

  destroy() {
    this.segment = null;
    this.keyframes.clear();
  }

  // The current generation's row, in the window
  currentRow() {
    const at = Math.min(this.generation, this.height - 1) * this.stride;
    return this.window.words.subarray(at, at + this.stride);
  }

  /** Generation n's row, a copy: from the last segment made, or made forward from a keyframe. */
  rowAt(n) {
    const { segment } = this;
    if (segment && n >= segment.from && n < segment.from + segment.rows.length) return segment.rows[n - segment.from].slice();
    const from = this.nearestKeyframe(n);
    const rows = [this.keyframes.get(from).slice()];
    for (let k = from; k < n; k++) {
      const next = new Uint32Array(this.stride);
      rule30Row(rows[rows.length - 1], 0, next, 0, this.width, this.edge);
      rows.push(next);
      this.keep(k + 1, next);
    }
    this.segment = { from, rows };
    return rows[rows.length - 1].slice();
  }

  // The latest keyframe at or before `n`
  nearestKeyframe(n) {
    let best = 0;
    for (const k of this.keyframes.keys()) if (k <= n && k > best) best = k;
    return best;
  }

  // Keeps row n as a keyframe, if it falls on one, within the budget
  keep(n, row) {
    if (n % this.every !== 0 || this.keyframes.has(n)) return;
    this.keyframes.set(n, row.slice());
    this.keyframeTotal += this.rowBytes;
    while (this.keyframeTotal > this.keyframeBytes && this.keyframes.size > 1) {
      this.every *= 2;
      for (const k of [...this.keyframes.keys()]) {
        if (k !== 0 && k % this.every !== 0) {
          this.keyframes.delete(k);
          this.keyframeTotal -= this.rowBytes;
        }
      }
    }
  }
}

function popcount(w) {
  w -= (w >>> 1) & 0x55555555;
  w = (w & 0x33333333) + ((w >>> 2) & 0x33333333);
  return (((w + (w >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
