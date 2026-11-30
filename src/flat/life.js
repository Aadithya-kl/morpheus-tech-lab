// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's engine (#212): one generation of a bit-packed board (board.js), for any B/S
// rule, on a board that wraps around (a torus) or has walls (nothing lives beyond them). No DOM
// and no `state`, so it runs in Node, in a Web Worker or on the page.
//
// Each word holds 32 cells, and the step works on whole words: the eight neighbour rows are
// shifted words, and a tree of bitwise adders sums them, 32 cells at once, into four bit-planes
// (ones, twos, fours, eights) of each cell's count. The rule then picks the counts that are born
// and survive. The cells beyond a row's width stay 0. reference.js is the plain version the tests
// check this against, cell for cell.

import { Board } from './board.js';
import { validateRules, isConway } from './rules.js';

export const EDGES = Object.freeze(['wrap', 'walls']);

/** The smallest board side a run takes: below 3, a wrapped cell would be its own neighbour. */
export const MIN_SIDE = 3;

export class LifeError extends Error {}

/**
 * Steps boards of one size under one rule. It keeps two scratch boards of shifted rows, so make
 * one per run and reuse it.
 */
export class LifeStepper {
  /**
   * @param {{width: number, height: number, rules: {birth: number[], survival: number[]}, edge: 'wrap' | 'walls'}} options
   * @throws {LifeError | import('./rules.js').RuleError}
   */
  constructor({ width, height, rules, edge }) {
    if (!EDGES.includes(edge)) throw new LifeError(`The board's edge is "wrap" or "walls", not "${edge}".`);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_SIDE || height < MIN_SIDE) {
      throw new LifeError(`A board is at least ${MIN_SIDE} × ${MIN_SIDE} cells, not ${width} × ${height}.`);
    }
    this.width = width;
    this.height = height;
    this.rules = validateRules(rules);
    this.edge = edge;
    this.conway = isConway(this.rules);
    this.west = new Board(width, height); // bit x: the cell at x - 1
    this.east = new Board(width, height); // bit x: the cell at x + 1
    const stride = this.west.stride;
    this.stride = stride;
    // The live bits of a row's last word: the rest are past the board's edge
    const used = width - 32 * (stride - 1);
    this.lastMask = used === 32 ? 0xffffffff : ((1 << used) - 1) >>> 0;
    // For each count 0 to 8, whether it brings a cell to life, and whether it keeps one alive
    this.born = Array.from({ length: 9 }, (_, n) => this.rules.birth.includes(n));
    this.stays = Array.from({ length: 9 }, (_, n) => this.rules.survival.includes(n));
  }

  /**
   * Writes the generation after `from` into `to`. They must be different boards of this size.
   * @param {Board} from
   * @param {Board} to
   */
  step(from, to) {
    if (from === to) throw new LifeError('A step writes into a different board from the one it reads.');
    const { width, height, stride, edge } = this;
    if (from.width !== width || from.height !== height || to.width !== width || to.height !== height) {
      throw new LifeError(`This stepper steps ${width} × ${height} boards.`);
    }
    const wrap = edge === 'wrap';
    const src = from.words;
    const W = this.west.words;
    const E = this.east.words;
    const last = stride - 1;
    const lastBit = (width - 1) & 31;

    // Each row's west and east neighbours, as rows of their own
    for (let y = 0; y < height; y++) {
      const row = y * stride;
      const firstCell = src[row] & 1;
      const lastCell = (src[row + last] >>> lastBit) & 1;
      for (let i = 0; i < stride; i++) {
        const w = src[row + i];
        const before = i > 0 ? src[row + i - 1] >>> 31 : (wrap ? lastCell : 0);
        const after = i < last ? src[row + i + 1] << 31 : 0;
        W[row + i] = (w << 1) | before;
        E[row + i] = (w >>> 1) | after;
      }
      // The last cell's east neighbour is the first cell, across the wrap; the bit shifted into
      // its place came from past the edge, which is always 0
      if (wrap && firstCell) E[row + last] |= 1 << lastBit;
      W[row + last] &= this.lastMask;
    }

    const out = to.words;
    const { born, stays, conway, lastMask } = this;
    for (let y = 0; y < height; y++) {
      const up = y > 0 ? (y - 1) * stride : (wrap ? (height - 1) * stride : -1);
      const down = y < height - 1 ? (y + 1) * stride : (wrap ? 0 : -1);
      const row = y * stride;
      for (let i = 0; i < stride; i++) {
        // The eight neighbour rows
        const a = up < 0 ? 0 : W[up + i];
        const b = up < 0 ? 0 : src[up + i];
        const c = up < 0 ? 0 : E[up + i];
        const d = W[row + i];
        const e = E[row + i];
        const f = down < 0 ? 0 : W[down + i];
        const g = down < 0 ? 0 : src[down + i];
        const h = down < 0 ? 0 : E[down + i];

        // Sum them, 32 cells at once: three full adders and a half adder give the ones and four
        // carries of weight 2; those sum to the twos and two carries of weight 4
        const s0 = a ^ b ^ c, c0 = (a & b) | (c & (a ^ b));
        const s1 = d ^ e ^ f, c1 = (d & e) | (f & (d ^ e));
        const s2 = g ^ h, c2 = g & h;
        const ones = s0 ^ s1 ^ s2, c3 = (s0 & s1) | (s2 & (s0 ^ s1));
        const t = c0 ^ c1 ^ c2, c4 = (c0 & c1) | (c2 & (c0 ^ c1));
        const twos = t ^ c3, c5 = t & c3;
        const fours = c4 ^ c5, eights = c4 & c5;

        const alive = src[row + i];
        let next;
        if (conway) {
          // B3/S23: exactly 3 neighbours, or a live cell with exactly 2
          const twoOrThree = twos & ~fours & ~eights;
          next = twoOrThree & (ones | alive);
        } else {
          let birth = 0, survive = 0;
          for (let n = 0; n <= 8; n++) {
            if (!born[n] && !stays[n]) continue;
            const is = (n & 1 ? ones : ~ones) & (n & 2 ? twos : ~twos) & (n & 4 ? fours : ~fours) & (n & 8 ? eights : ~eights);
            if (born[n]) birth |= is;
            if (stays[n]) survive |= is;
          }
          next = (~alive & birth) | (alive & survive);
        }
        out[row + i] = i === last ? (next & lastMask) >>> 0 : next >>> 0;
      }
    }
  }
}
