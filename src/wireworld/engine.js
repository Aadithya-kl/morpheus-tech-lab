// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's engine for a run that goes backward (#220): the flat modes' FlatRun
// (flat/history.js) keeps the keyframes and the latest generations, and asks its engine for the
// rest. A generation here is the conductors' states, one byte each, in the circuit's order (its
// `words`), so a keyframe costs a byte a conductor, never a byte a cell of the box.
//
// The start message (run.worker.js) carries the box, the conductors' places and their states;
// wireSeed() turns it into FlatRun's seed, and WireEngine steps it. No DOM, no `state`.

import { Circuit, WireStepper, HEAD } from './circuit.js';

/**
 * FlatRun's seed for a start message: generation 0's words, with the circuit they belong to.
 * @param {{width: number, height: number, depth: number, cells: Int32Array, states: Uint8Array}} message
 */
export function wireSeed({ width, height, depth, cells, states }) {
  const circuit = new Circuit({ width, height, depth, cells: Int32Array.from(cells) });
  if (states.length !== circuit.size) throw new RangeError('A circuit needs one state for each of its conductors.');
  return { circuit, words: Uint8Array.from(states) };
}

/** FlatRun's engine: see CpuEngine in flat/history.js for what each call does. */
export class WireEngine {
  constructor({ seed }) {
    this.stepper = new WireStepper(seed.circuit, seed.words);
  }

  step() {
    this.stepper.step();
  }

  keep() {
    return this.stepper.states.slice();
  }

  restore(words) {
    this.stepper.load(words);
  }

  drop() {}

  capture() {
    return { words: this.stepper.states.slice() };
  }

  load(words) {
    this.stepper.load(words);
  }

  /** The electrons now: the heads. */
  live() {
    return this.stepper.nHeads;
  }

  frameWords() {
    return this.stepper.states.slice();
  }

  destroy() {}
}

/** The number of heads in a generation's words. */
export function headCount(words) {
  let n = 0;
  for (let i = 0; i < words.length; i++) if (words[i] === HEAD) n++;
  return n;
}
