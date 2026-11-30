// SPDX-License-Identifier: Apache-2.0
//
// A Game of Life 2D run that can go backward (#212). Life can't be run backward, so the run
// keeps some generations and rebuilds the rest forward from them:
//
// - Keyframes: generation 0, always, and every K-th generation, under a byte budget. When they
//   pass it, every other one goes and K doubles, as unbounded/keyframes.js does.
// - Recent: the last generations the run passed through, as many as fit a second budget, so one
//   step back is usually a copy. A step back to a generation in neither rebuilds from the nearest
//   keyframe before it, keeping the generations on the way, so the steps back after it are
//   copies again: playing backward costs about one step per generation, like playing forward.
//
// The engine is deterministic, so a generation rebuilt is the same, bit for bit, as the first
// time. No DOM, so the tests run it in Node; run.worker.js serves one in a Worker.

import { Board } from './board.js';
import { LifeStepper } from './life.js';

/** Keyframes, at most, in bytes of board. */
export const KEYFRAME_BYTES = 192 * 1024 * 1024;
/** Recent generations, at most, in bytes of board. */
export const RECENT_BYTES = 64 * 1024 * 1024;
/** A keyframe every this many generations at first; it doubles as they thin. */
export const KEYFRAME_EVERY = 16;

export class FlatRun {
  /**
   * @param {object} options
   * @param {Board} options.seed - generation 0; copied
   * @param {{birth: number[], survival: number[]}} options.rules
   * @param {'wrap' | 'walls'} options.edge
   * @param {number} [options.keyframeBytes]
   * @param {number} [options.recentBytes]
   * @param {number} [options.every] - K at first
   */
  constructor({ seed, rules, edge, keyframeBytes = KEYFRAME_BYTES, recentBytes = RECENT_BYTES, every = KEYFRAME_EVERY }) {
    const { width, height } = seed;
    this.stepper = new LifeStepper({ width, height, rules, edge });
    this.board = copy(seed);
    this.spare = new Board(width, height);
    this.generation = 0;
    /** The furthest generation reached, so the furthest a scrub can go without new work. */
    this.reached = 0;
    this.frameBytes = seed.words.byteLength;
    this.keyframeBytes = keyframeBytes;
    this.every = every;
    this.keyframes = new Map([[0, seed.words.slice()]]); // generation -> words
    this.keyframeTotal = 0; // bytes, generation 0's not counted: it always stays
    this.recentLimit = Math.max(2, Math.floor(recentBytes / this.frameBytes));
    this.recent = new Map(); // generation -> words, oldest first
  }

  /** One generation forward. */
  forward() {
    this.goTo(this.generation + 1);
  }

  /** One generation back; false at generation 0. */
  back() {
    if (this.generation === 0) return false;
    this.goTo(this.generation - 1);
    return true;
  }

  /**
   * Goes to `target`: from the recent generations, or forward from here or from the nearest
   * keyframe before it, whichever is nearer.
   * @param {number} target - 0 or more
   */
  goTo(target) {
    if (!Number.isInteger(target) || target < 0) throw new RangeError(`A run goes to generation 0 or later, not ${target}.`);
    if (target === this.generation) return;
    const kept = this.recent.get(target) ?? this.keyframes.get(target);
    if (kept) {
      this.remember();
      this.load(target, kept);
      return;
    }
    const from = this.nearestKeyframe(target);
    if (this.generation > target || this.generation < from) {
      this.remember();
      this.load(from, this.keyframes.get(from));
    }
    while (this.generation < target) {
      this.remember();
      this.stepper.step(this.board, this.spare);
      [this.board, this.spare] = [this.spare, this.board];
      this.generation++;
      this.keep();
    }
    this.reached = Math.max(this.reached, this.generation);
  }

  /** The number of live cells now. */
  live() {
    return this.board.count();
  }

  // The latest keyframe at or before `target`
  nearestKeyframe(target) {
    let best = 0;
    for (const k of this.keyframes.keys()) if (k <= target && k > best) best = k;
    return best;
  }

  // Keeps the current generation among the recent ones, dropping the oldest past the limit
  remember() {
    const g = this.generation;
    if (this.recent.has(g)) return;
    this.recent.set(g, this.board.words.slice());
    if (this.recent.size > this.recentLimit) this.recent.delete(this.recent.keys().next().value);
  }

  // Keeps the current generation as a keyframe, if it falls on one, within the budget
  keep() {
    const g = this.generation;
    if (g % this.every !== 0 || this.keyframes.has(g)) return;
    this.keyframes.set(g, this.board.words.slice());
    this.keyframeTotal += this.frameBytes;
    while (this.keyframeTotal > this.keyframeBytes && this.keyframes.size > 1) {
      this.every *= 2;
      for (const k of [...this.keyframes.keys()]) {
        if (k !== 0 && k % this.every !== 0) {
          this.keyframes.delete(k);
          this.keyframeTotal -= this.frameBytes;
        }
      }
    }
  }

  load(generation, words) {
    this.board.words.set(words);
    this.generation = generation;
  }
}

function copy(board) {
  const out = new Board(board.width, board.height);
  out.words.set(board.words);
  return out;
}
