// SPDX-License-Identifier: Apache-2.0
//
// A Game of Life 2D run that can go backward (#212), or one of Rule 30's 2D variant (#215). Life can't be run backward, so the run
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
// time. Where the cells live is the engine's business (#213): CpuEngine keeps them in a Board, and
// the GPU's engine (gpuEngine.js) in GPU buffers, with its recent generations on the GPU and its
// keyframes read back. A keyframe may arrive later than it was taken; until it has, the run
// rebuilds from an earlier one. No DOM, so the tests run it in Node; run.worker.js serves one
// on the CPU in a Worker.

import { Board, copyBoard } from './board.js';
import { LifeStepper } from './life.js';
import { Rule30Stepper2D } from './rule30.js';

/** Keyframes, at most, in bytes of board. */
export const KEYFRAME_BYTES = 192 * 1024 * 1024;
/** Recent generations, at most, in bytes of board. */
export const RECENT_BYTES = 64 * 1024 * 1024;
/** A keyframe every this many generations at first; it doubles as they thin. */
export const KEYFRAME_EVERY = 16;

/**
 * Where a run's cells live, and how they move. An engine holds the current generation and:
 * - step(): makes the next generation the current one.
 * - keep(): a copy of the current generation, as a token for restore() and drop().
 * - restore(token): makes a kept copy the current generation; drop(token): frees it.
 * - capture(): a keyframe of the current generation, {words}, whose words may be null until they
 *   arrive (the GPU's come back from the GPU).
 * - load(words): makes these words the current generation.
 * - live(): the live cells now, or the last count known; frameWords(): a copy of the current
 *   words to show, or null if the view draws them where they are.
 * The CPU's engine, below, holds them in a Board. It steps Game of Life 2D, or with `automaton`
 * 'rule30_2D', Rule 30's 2D variant (rule30.js, #215), which has no rules to set.
 */
export class CpuEngine {
  constructor({ seed, rules, edge, automaton = 'life' }) {
    const { width, height } = seed;
    this.stepper = automaton === 'rule30_2D'
      ? new Rule30Stepper2D({ width, height, edge })
      : new LifeStepper({ width, height, rules, edge });
    this.board = copyBoard(seed);
    this.spare = new Board(width, height);
  }

  step() {
    this.stepper.step(this.board, this.spare);
    [this.board, this.spare] = [this.spare, this.board];
  }

  keep() {
    return this.board.words.slice();
  }

  restore(words) {
    this.board.words.set(words);
  }

  drop() {}

  capture() {
    return { words: this.board.words.slice() };
  }

  load(words) {
    this.board.words.set(words);
  }

  live() {
    return this.board.count();
  }

  frameWords() {
    return this.board.words.slice();
  }

  destroy() {}
}

export class FlatRun {
  /**
   * @param {object} options
   * @param {Board} options.seed - generation 0; copied
   * @param {{birth: number[], survival: number[]} | null} options.rules - null for Rule 30
   * @param {'wrap' | 'walls'} options.edge
   * @param {'life' | 'rule30_2D'} [options.automaton] - what steps the board: Game of Life 2D by default
   * @param {number} [options.keyframeBytes]
   * @param {number} [options.recentBytes]
   * @param {number} [options.every] - K at first
   * @param {(options: {seed: Board, rules: object, edge: string, automaton: string, recentSlots: number}) => object} [options.engine] -
   *   makes the engine; a CpuEngine without it
   */
  constructor({ seed, rules, edge, automaton = 'life', keyframeBytes = KEYFRAME_BYTES, recentBytes = RECENT_BYTES, every = KEYFRAME_EVERY, engine = (o) => new CpuEngine(o) }) {
    this.frameBytes = seed.words.byteLength;
    this.recentLimit = Math.max(2, Math.floor(recentBytes / this.frameBytes));
    // One slot more than the limit: a generation is kept just before the oldest is dropped
    this.engine = engine({ seed, rules, edge, automaton, recentSlots: this.recentLimit + 1 });
    this.generation = 0;
    /** The furthest generation reached, so the furthest a scrub can go without new work. */
    this.reached = 0;
    this.keyframeBytes = keyframeBytes;
    this.every = every;
    this.keyframes = new Map([[0, { words: seed.words.slice() }]]); // generation -> {words}, words null until they arrive
    this.keyframeTotal = 0; // bytes, generation 0's not counted: it always stays
    this.recent = new Map(); // generation -> the engine's token, oldest first
  }

  /** The current generation's board, on the CPU's engine. */
  get board() {
    return this.engine.board;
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
    const { engine } = this;
    if (this.recent.has(target)) {
      const token = this.recent.get(target);
      this.remember(); // which may drop the oldest, `target` among them; its copy is used first
      engine.restore(token);
      this.generation = target;
      return;
    }
    const keyframe = this.keyframes.get(target);
    if (keyframe?.words) {
      this.remember();
      engine.load(keyframe.words);
      this.generation = target;
      return;
    }
    const from = this.nearestKeyframe(target);
    if (this.generation > target || this.generation < from) {
      this.remember();
      engine.load(this.keyframes.get(from).words);
      this.generation = from;
    }
    while (this.generation < target) {
      this.remember();
      engine.step();
      this.generation++;
      this.keep();
    }
    this.reached = Math.max(this.reached, this.generation);
  }

  /** The number of live cells now, or on the GPU, the last count known. */
  live() {
    return this.engine.live();
  }

  /** A copy of the current words to show, or null if the view draws them where they are (the GPU). */
  frameWords() {
    return this.engine.frameWords();
  }

  /** Sends the engine's queued work (the GPU's), resolving once it is done; nothing on the CPU. */
  flush() {
    return this.engine.flush?.();
  }

  /** How many generations one turn of the loop may queue (the GPU's), or undefined for no limit. */
  get batchLimit() {
    return this.engine.batchLimit;
  }

  /** Frees what the engine holds. */
  destroy() {
    this.engine.destroy();
  }

  // The latest keyframe at or before `target` whose words have arrived
  nearestKeyframe(target) {
    let best = 0;
    for (const [k, frame] of this.keyframes) if (k <= target && k > best && frame.words) best = k;
    return best;
  }

  // Keeps the current generation among the recent ones, dropping the oldest past the limit
  remember() {
    const g = this.generation;
    if (this.recent.has(g)) return;
    this.recent.set(g, this.engine.keep());
    if (this.recent.size > this.recentLimit) {
      const oldest = this.recent.keys().next().value;
      const token = this.recent.get(oldest);
      this.recent.delete(oldest);
      this.engine.drop(token);
    }
  }

  // Keeps the current generation as a keyframe, if it falls on one, within the budget
  keep() {
    const g = this.generation;
    if (g % this.every !== 0 || this.keyframes.has(g)) return;
    this.keyframes.set(g, this.engine.capture());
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
}
