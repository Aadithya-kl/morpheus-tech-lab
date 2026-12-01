// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's run loop (#212), as its Web Worker runs it (run.worker.js): it holds one
// FlatRun, plays it forward or backward at a rate or flat out, steps it and jumps it to a
// generation, and posts frames for the page to draw. The clock and the scheduler are passed in,
// so the tests drive it in Node. On the GPU (#213) the page runs one itself, with a run whose
// engine queues GPU work: its frames carry no words, since the view draws the GPU's buffer, and
// the loop waits for the GPU to finish what was queued before it queues more.
//
// In:  {type: 'start', width, height, words, rules, edge, automaton}
//        automaton: 'life' (the default), 'rule30_2D' (a FlatRun with Rule 30's 2D variant), or
//        'rule30' (Rule 30 (1D), a LineRun, whose words are a window of rows, #215)
//      {type: 'play', direction: 1 | -1}   {type: 'pause'}
//      {type: 'step', direction: 1 | -1}   {type: 'seek', generation}
//      {type: 'rate', rate: number | null}  generations per second, or null for flat out
// Out: {type: 'frame', generation, reached, live, playing, direction, rate, words}
//      {type: 'error', message}
// A frame's words are a copy, transferred, or null on the GPU; at most about 60 frames a second
// go while playing, and one after every other command.

import { Board } from './board.js';
import { FlatRun } from './history.js';
import { LineRun } from './line.js';

/** The run for a start's options: Rule 30 (1D)'s rows, or a board's generations. */
export function makeFlatRun(options) {
  return options.automaton === 'rule30' ? new LineRun(options) : new FlatRun(options);
}

/** Generation 0 for a start message: a board, its words copied in. */
function boardSeed({ width, height, words }) {
  const seed = new Board(width, height);
  seed.words.set(words);
  return seed;
}

/** How long one turn of the loop works before it lets messages in, in milliseconds. */
const SLICE_MS = 12;
/** The least time between two frames while playing, in milliseconds. */
const FRAME_MS = 1000 / 60;

export class FlatLoop {
  /**
   * @param {object} host
   * @param {(message: object, transfer?: Transferable[]) => void} host.post
   * @param {() => number} host.now - milliseconds
   * @param {(fn: () => void, ms: number) => unknown} host.schedule
   * @param {(options: {seed: Board, rules: object, edge: string, automaton: string}) => FlatRun | LineRun} [host.makeRun] -
   *   makes the run for a start; makeFlatRun(), on the CPU, without it
   * @param {(message: object) => {words: ArrayBufferView}} [host.makeSeed] - makes generation 0 from
   *   a start message: a Board from its width, height and words without it; Wireworld 3D's
   *   circuit (wireworld/engine.js, #220) with it
   */
  constructor({ post, now, schedule, makeRun = makeFlatRun, makeSeed = boardSeed }) {
    this.post = post;
    this.now = now;
    this.schedule = schedule;
    this.makeRun = makeRun;
    this.makeSeed = makeSeed;
    this.run = null;
    this.playing = false;
    this.direction = 1;
    this.rate = 10; // generations per second, or null for flat out
    this.ticking = false;
    this.lastFrame = -Infinity;
    this.owed = 0; // generations due at the rate but not yet made
    this.lastTick = 0;
    // The last second's turns, [time, generations made], for the rate shown: one entry a turn,
    // not one a generation, since Rule 30 (1D) makes hundreds of thousands a second (#215)
    this.measured = [];
  }

  receive(message) {
    try {
      this.handle(message);
    } catch (err) {
      this.playing = false;
      this.post({ type: 'error', message: err?.message ?? String(err) });
    }
  }

  handle(message) {
    switch (message.type) {
      case 'start': {
        const seed = this.makeSeed(message);
        this.run?.destroy();
        this.run = this.makeRun({ seed, rules: message.rules, edge: message.edge, automaton: message.automaton ?? 'life' });
        this.playing = false;
        this.direction = 1;
        this.measured = [];
        this.frame();
        return;
      }
      case 'rate':
        this.rate = message.rate ?? null;
        return;
      case 'pause':
        this.playing = false;
        this.frame();
        return;
      case 'play':
        if (!this.run) return;
        this.direction = message.direction === -1 ? -1 : 1;
        if (this.direction === -1 && this.run.generation === 0) {
          this.frame(); // nothing before generation 0
          return;
        }
        this.playing = true;
        this.owed = 0;
        this.lastTick = this.now();
        this.frame();
        this.tickSoon();
        return;
      case 'step':
        if (!this.run || this.playing) return;
        this.direction = message.direction === -1 ? -1 : 1;
        if (this.direction === 1) this.run.forward();
        else this.run.back();
        this.frame();
        return;
      case 'seek':
        if (!this.run) return;
        this.playing = false;
        this.run.goTo(Math.max(0, Math.floor(message.generation)));
        this.frame();
        return;
      default:
        throw new Error(`The run doesn't know the command "${message.type}".`);
    }
  }

  /** Ends the loop and frees its run: the GPU's buffers, say. */
  stop() {
    this.playing = false;
    this.run?.destroy();
    this.run = null;
  }

  tickSoon() {
    if (this.ticking) return;
    this.ticking = true;
    const wait = this.rate === null ? 0 : Math.min(FRAME_MS, 1000 / this.rate);
    this.schedule(() => {
      this.ticking = false;
      this.tick();
    }, wait);
  }

  tick() {
    if (!this.playing || !this.run) return;
    const start = this.now();
    let budget;
    if (this.rate === null) {
      budget = Infinity;
    } else {
      this.owed = Math.min(this.owed + ((start - this.lastTick) * this.rate) / 1000, this.rate); // at most a second behind
      budget = Math.floor(this.owed);
    }
    this.lastTick = start;
    // A GPU run says how many generations one turn may queue, so the GPU keeps up
    budget = Math.min(budget, this.run.batchLimit ?? Infinity);
    let made = 0;
    while (made < budget && this.now() - start < SLICE_MS) {
      if (this.direction === 1) {
        this.run.forward();
      } else if (!this.run.back()) {
        this.playing = false; // back at generation 0
        break;
      }
      made++;
    }
    if (made) this.measured.push([this.now(), made]);
    if (this.rate !== null) this.owed -= made;
    const now = this.now();
    if (!this.playing || now - this.lastFrame >= FRAME_MS) this.frame();
    // A GPU run's queued work is sent now; the next turn waits until the GPU has done it
    const done = this.run.flush?.();
    if (!this.playing) return;
    if (done) done.then(() => this.tickSoon(), () => this.tickSoon());
    else this.tickSoon();
  }

  // The current generation, for the page
  frame() {
    if (!this.run) return;
    this.run.flush?.(); // what the frame shows is sent to the GPU before the view draws it
    const now = this.now();
    this.lastFrame = now;
    while (this.measured.length && now - this.measured[0][0] > 1000) this.measured.shift();
    const words = this.run.frameWords();
    this.post({
      type: 'frame',
      generation: this.run.generation,
      reached: this.run.reached,
      live: this.run.live(),
      playing: this.playing,
      direction: this.direction,
      rate: this.playing ? this.measured.reduce((n, [, made]) => n + made, 0) : 0,
      words,
    }, words ? [words.buffer] : []);
  }
}
