// SPDX-License-Identifier: Apache-2.0
//
// How Wireworld 3D's parts were found (#238): every way of filling a small window of cells, flat
// in one layer, between fixed input and output wires, kept when the part does its job at the lab's
// period. scripts/wireworld.mjs runs it; the tests run a small one. No DOM, no `state`.
//
// The window lies between WIDTH cells of input wire on the left and of output wire on the right.
// Input A comes in on row `a`, B on row `b`, and the output leaves on row `out`. Each candidate
// fills the window's cells with wire or nothing (with `mirror`, rows below the middle copy those
// above). It is kept when, over random sequences of slots PERIOD generations apart, its output
// is f(A, B) slot for slot with one latency, and no pulse ever comes back up an input; a diode,
// also when pulses sent in from its output's end never reach its input. B's pulses go in `skew`
// generations after A's.

import { Circuit, WireStepper, HEAD } from './circuit.js';
import { PERIOD } from './parts.js';

export const FUNCTIONS = Object.freeze({
  diode: (a) => a,
  or: (a, b) => a | b,
  xor: (a, b) => a ^ b,
  andnot: (a, b) => a & (1 - b),
  and: (a, b) => a & b,
});

const WIRE_LENGTH = 8;

/**
 * Searches a window for a part.
 * @param {object} options
 * @param {keyof FUNCTIONS} options.part
 * @param {number} options.width - the window's columns
 * @param {number} options.height - its rows
 * @param {number} options.a - input A's row
 * @param {number} [options.b] - input B's row; none for a diode
 * @param {number} options.out - the output's row
 * @param {boolean} [options.mirror]
 * @param {number} [options.skew] - generations B comes after A
 * @param {number} [options.period]
 * @param {number} [options.limit] - stop after this many finds
 * @returns {{rows: string[], cells: number, latency: number}[]} the parts found, fewest cells first,
 *   each drawn as rows of '#' and '.', wires included
 */
export function searchParts({ part, width, height, a, b = null, out, mirror = false, skew = 0, period = PERIOD, limit = Infinity }) {
  const f = FUNCTIONS[part];
  if (!f) throw new Error(`No part ${part}`);
  const inputs = b === null ? [a] : [a, b];
  const W = width + 2 * WIRE_LENGTH;
  const free = [];
  for (let z = 0; z < height; z++) {
    if (mirror && z > (height - 1) / 2) continue;
    for (let x = WIRE_LENGTH; x < WIRE_LENGTH + width; x++) free.push([x, z]);
  }
  if (free.length > 26) throw new RangeError(`A window of ${free.length} free cells is too big to search.`);
  const cases = sequences(inputs.length);
  const found = [];
  for (let mask = 0; mask < 2 ** free.length && found.length < limit; mask++) {
    const grid = new Uint8Array(W * height);
    for (const row of inputs) for (let x = 0; x < WIRE_LENGTH; x++) grid[x + W * row] = 1;
    for (let x = WIRE_LENGTH + width; x < W; x++) grid[x + W * out] = 1;
    free.forEach(([x, z], k) => {
      if (!(mask & (2 ** k))) return;
      grid[x + W * z] = 1;
      if (mirror) grid[x + W * (height - 1 - z)] = 1;
    });
    const latency = check(grid, W, height, inputs, out, f, skew, period, cases);
    if (latency === null) continue;
    const rows = [];
    for (let z = 0; z < height; z++) rows.push(Array.from({ length: W }, (_, x) => (grid[x + W * z] ? '#' : '.')).join(''));
    found.push({ rows, cells: grid.reduce((n, c) => n + c, 0), latency });
  }
  return found.sort((p, q) => p.cells - q.cells || p.latency - q.latency);
}

// Every input alone, all together, held for many slots, then random
function sequences(n) {
  let seed = 12345;
  const random = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
  const out = [];
  for (let k = 0; k <= n; k++) out.push(Array.from({ length: n }, (_, j) => [k === n || j === k ? 1 : 0]));
  for (let k = 0; k <= n; k++) out.push(Array.from({ length: n }, (_, j) => Array(10).fill(k === n || j === k ? 1 : 0)));
  for (let k = 0; k < 30; k++) out.push(Array.from({ length: n }, () => Array.from({ length: 12 }, () => (random() < 0.5 ? 1 : 0))));
  return out;
}

// The candidate's latency if it does its job in every case, else null
function check(grid, W, height, inputs, out, f, skew, period, cases) {
  let circuit;
  try {
    circuit = Circuit.fromGrid(W, 1, height, grid);
  } catch {
    return null;
  }
  const at = (x, z) => circuit.cells.indexOf(x + W * z);
  const starts = inputs.map((row) => at(0, row));
  const end = at(W - 1, out);
  // A diode's own test: pulses sent in from the output's end never reach the input
  if (inputs.length === 1) {
    const stepper = new WireStepper(circuit, new Uint8Array(circuit.size).fill(1));
    for (let g = 0; g < 80; g++) {
      if (g % period === 0 && g < 3 * period) {
        stepper.states[end] = HEAD;
        stepper.load(stepper.states.slice());
      }
      stepper.step();
      if (stepper.states[starts[0]] === HEAD) return null;
    }
  }
  let latency = null;
  for (const bits of cases) {
    const slots = bits[0].length;
    const stepper = new WireStepper(circuit, new Uint8Array(circuit.size).fill(1));
    const hits = [];
    for (let g = 0; g < slots * period + 60; g++) {
      let driven = false;
      bits.forEach((seq, j) => {
        const i = (g - 8 - (j === 1 ? skew : 0)) / period;
        if (Number.isInteger(i) && i >= 0 && i < slots && seq[i]) {
          stepper.states[starts[j]] = HEAD;
          driven = true;
        }
      });
      if (driven) stepper.load(stepper.states.slice());
      stepper.step();
      if (stepper.states[end] === HEAD) hits.push(g + 1);
      if (starts.some((s) => stepper.states[s] === HEAD)) return null; // a pulse came back up an input
    }
    const want = [];
    for (let i = 0; i < slots; i++) if (f(...bits.map((seq) => seq[i]))) want.push(8 + i * period);
    if (latency === null && want.length) {
      if (!hits.length) return null;
      latency = hits[0] - want[0];
    }
    if (hits.length !== want.length || hits.some((t, i) => t !== want[i] + latency)) return null;
  }
  return latency;
}
