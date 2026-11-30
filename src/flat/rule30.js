// SPDX-License-Identifier: Apache-2.0
//
// Rule 30 on the flat view (#215), bit-packed as Game of Life 2D's boards are (board.js): 32
// cells to a Uint32 word, each step working on whole words. No DOM and no `state`, so it runs in
// Node, in a Web Worker or on the page.
//
// - rule30Row(): Rule 30 (1D). A cell's next state comes from its left, centre and right
//   neighbours: 100, 011, 010 and 001 give 1, the rest 0, which is left XOR (centre OR right).
// - Rule30Stepper2D: the lab's 2D variant, which Rule 30 with 3D on runs (evolveRule30_2D() in
//   matrixFunctions.js). Each row of a cell's 3 × 3 neighbourhood gives a Rule 30 result; the
//   middle row's is flipped by each of the rows above and below that gives 1. With activity in one
//   row only, it is Rule 30 (1D).
//
// The edge wraps around, or has walls with nothing alive beyond them. A dead row stays dead
// (Rule 30 of 000 is 0), so nothing is born from nothing. reference.js has the plain versions the
// tests check these against, cell for cell.

import { Board } from './board.js';
import { EDGES, MIN_SIDE, LifeError } from './life.js';

/** Rule 30's names for the flat run loop: Rule 30 (1D) and the lab's 2D variant. */
export const RULE30_AUTOMATA = Object.freeze(['rule30', 'rule30_2D']);

/** The live bits of a row's last word, for a row `width` cells wide. */
export function lastWordMask(width) {
  const used = width - 32 * (Math.ceil(width / 32) - 1);
  return used === 32 ? 0xffffffff : ((1 << used) - 1) >>> 0;
}

/**
 * Rule 30 (1D): writes the row after `src` into `out`, `stride` words from `at` each.
 * @param {Uint32Array} src
 * @param {number} from - the first word of the row read
 * @param {Uint32Array} out
 * @param {number} at - the first word of the row written; out may be src, at a different row
 * @param {number} width - cells in the row
 * @param {'wrap' | 'walls'} edge
 */
export function rule30Row(src, from, out, at, width, edge) {
  const stride = Math.ceil(width / 32);
  const last = stride - 1;
  const lastBit = (width - 1) & 31;
  const wrap = edge === 'wrap';
  const firstCell = src[from] & 1;
  const lastCell = (src[from + last] >>> lastBit) & 1;
  const mask = lastWordMask(width);
  let carry = wrap ? lastCell : 0; // the cell west of the word's first: the last word's top cell, before it is written
  for (let i = 0; i < stride; i++) {
    const c = src[from + i];
    const west = (c << 1) | carry;
    let east = (c >>> 1) | (i < last ? src[from + i + 1] << 31 : 0);
    // The last cell's east neighbour is the first cell, across the wrap
    if (i === last && wrap && firstCell) east |= 1 << lastBit;
    carry = c >>> 31;
    const next = west ^ (c | east);
    out[at + i] = i === last ? (next & mask) >>> 0 : next >>> 0;
  }
}

/** Checks a board's size and edge for a Rule 30 run. */
export function checkRule30Board({ width, height, edge }) {
  if (!EDGES.includes(edge)) throw new LifeError(`The board's edge is "wrap" or "walls", not "${edge}".`);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_SIDE || height < MIN_SIDE) {
    throw new LifeError(`A board is at least ${MIN_SIDE} × ${MIN_SIDE} cells, not ${width} × ${height}.`);
  }
}

/**
 * Steps boards of one size by the lab's 2D variant of Rule 30. It keeps one scratch board of each
 * row's own Rule 30 result, so make one per run and reuse it. Takes the same calls as LifeStepper.
 */
export class Rule30Stepper2D {
  /** @param {{width: number, height: number, edge: 'wrap' | 'walls'}} options */
  constructor({ width, height, edge }) {
    checkRule30Board({ width, height, edge });
    this.width = width;
    this.height = height;
    this.edge = edge;
    this.rows = new Board(width, height); // each row's Rule 30 result, as if it were alone
  }

  /**
   * Writes the generation after `from` into `to`. They must be different boards of this size.
   * @param {Board} from
   * @param {Board} to
   */
  step(from, to) {
    if (from === to) throw new LifeError('A step writes into a different board from the one it reads.');
    const { width, height, edge } = this;
    if (from.width !== width || from.height !== height || to.width !== width || to.height !== height) {
      throw new LifeError(`This stepper steps ${width} × ${height} boards.`);
    }
    const { stride } = from;
    const R = this.rows.words;
    for (let y = 0; y < height; y++) rule30Row(from.words, y * stride, R, y * stride, width, edge);
    const wrap = edge === 'wrap';
    const out = to.words;
    for (let y = 0; y < height; y++) {
      // Beyond a wall the rows are dead, and so is their Rule 30 result
      const up = y > 0 ? (y - 1) * stride : (wrap ? (height - 1) * stride : -1);
      const down = y < height - 1 ? (y + 1) * stride : (wrap ? 0 : -1);
      const row = y * stride;
      for (let i = 0; i < stride; i++) {
        out[row + i] = (R[row + i] ^ (up < 0 ? 0 : R[up + i]) ^ (down < 0 ? 0 : R[down + i])) >>> 0;
      }
    }
  }
}
