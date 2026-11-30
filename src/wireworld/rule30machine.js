// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's Rule 30 machine (#238): a row of Rule 30's cells, each a few parts, computing
// left XOR (centre OR right) over and over, built with builder.js. No DOM, no `state`, so the
// tests run it against the lab's own Rule 30.
//
// The cells lie along z, PITCH rows apart, all alike. A cell's state is a stream: a pulse in every
// slot while it is 1, none while it is 0. It goes round a loop: out of the cell's XOR, back west
// five layers up over the logic, down and round, through an OR where the seed comes in, then
// three ways: to the cell's own OR (centre), to the next cell's XOR (its left) and, lifted over
// that, to the cell before's OR (its right). Every branch runs forward, so the three inputs
// of every cell arrive with one lag, and the loop takes the same time for every cell, a whole
// number of slots: one lap is one generation, for every slot at once. Beyond the first and last
// cells there is nothing: walls.
//
// The seed: a cell that starts at 1 has a magazine, a straight wire holding a pulse for each slot,
// which empties into its loop in the first lap. Each cell's stream also runs east into a display,
// a meander on the floor, so that seen from above the lit stretches draw Rule 30's triangle, the
// newest generation on the left.

import { Builder, pathCells, PERIOD } from './builder.js';
import { HEAD, TAIL, WireStepper } from './circuit.js';

/** Rows between one cell and the next. */
export const PITCH = 12;
const SWING = 5; // how many rows the display's meanders swing either side of a cell's row

/**
 * Builds the machine.
 * @param {{cells?: number, seed?: number[], display?: number}} [options] - cells: how many;
 *   seed: the cells that start at 1; display: how many generations the pillars hold
 * @returns {{sketch: import('./sketch.js').Sketch, lap: number, outputs: number[][]}} lap: a
 *   generation's length, in generations of Wireworld; outputs: where each cell's next state
 *   leaves its XOR, cell by cell
 */
export function rule30Machine({ cells = 15, seed = [Math.floor((cells ?? 15) / 2)], display = 12, tune = null } = {}) {
  // Laps are found by building the loop once and timing it, then the magazine, which holds a
  // pulse for each slot of a lap, is sized to fit
  if (tune === null) {
    for (let t = 0; t < PERIOD; t++) {
      const { lap } = layout({ cells: 1, seed: [], display: 0, tune: t, slots: 1 });
      if (lap % PERIOD === 0) return layout({ cells, seed, display, tune: t, slots: lap / PERIOD });
    }
    throw new Error('No loop of whole slots.');
  }
  return layout({ cells, seed, display, tune, slots: 1 });
}

function layout({ cells, seed, display, tune, slots }) {
  // x: the magazine, then each cell's seed OR at xs, its forks, its OR at ox, its XOR at xx
  const xs = PERIOD * slots + 8;
  const ox = xs + 28;
  const xx = ox + 10;
  const f2 = xx + 10; // where the XOR's output forks: on to the display, back round the loop
  // A meander holds 4 × SWING cells of wire in 4 columns
  const displayCols = display ? Math.ceil((display * slots * PERIOD) / (4 * SWING)) * 4 + 2 * SWING + 8 : 4;
  const width = f2 + 8 + displayCols;
  const depth = PITCH * cells + 2 * SWING;
  const b = new Builder(width, 7, depth);
  const s = b.sketch;
  const rows = Array.from({ length: cells }, (_, i) => SWING + PITCH * i);
  const parts = rows.map((Z) => ({
    seedOr: b.part('or', [xs, 0, Z + 4]),
    or: b.part('or', [ox, 0, Z + 4]),
    xor: b.part('xor', [xx, 0, Z]),
    fork: [xs + 10, 0, Z + 6],
    out: [f2, 0, Z + 3],
  }));
  // Inside each cell: the seed OR to the fork, the OR into the XOR, the XOR to its fork
  parts.forEach((p) => {
    b.route(p.seedOr.output.cell, p.fork, { lag: tune });
    s.set(...p.fork);
    b.route(p.or.output.cell, p.xor.inputs.B.cell);
    b.route(p.xor.output.cell, p.out);
    s.set(...p.out);
  });
  // Each fork: on to its own OR (centre), down to the next cell's XOR (left), and, three cells on
  // and lifted over that, up to the cell before's OR (right). A wire forks two ways at a cell,
  // never three: the cell after a three-way fork would see three heads, and stay quiet
  parts.forEach((p, i) => {
    b.route(p.fork, p.or.inputs.A.cell);
    if (i + 1 < cells) b.route(p.fork, parts[i + 1].xor.inputs.A.cell, { branch: true });
    if (i > 0) b.route([p.fork[0] + 3, 0, p.fork[2]], parts[i - 1].or.inputs.B.cell, { branch: true, lift: 2 });
  });
  // The display: each XOR's stream, on east through a meander that swings SWING rows either side
  // of its row, in the floor layer
  if (display) {
    parts.forEach((p) => {
      const [fx, , fz] = p.out;
      const lo = fz - SWING;
      const hi = fz + SWING;
      const points = [p.out, [fx + 6, 0, fz], [fx + 6 + SWING, 0, lo]];
      for (let x = fx + 6 + SWING; x + 4 <= width - 2; x += 4) {
        points.push([x + 1, 0, lo + 1], [x + 1, 0, hi - 1], [x + 2, 0, hi], [x + 3, 0, hi - 1], [x + 3, 0, lo + 1], [x + 4, 0, lo]);
      }
      b.draw([...pathCells(points), points[points.length - 1]], p.out, null, 2);
    });
  }
  // Each loop: from the XOR's fork up two layers, round up to layer 5, back west over the logic,
  // down and round at the west, and east into the seed OR's A
  parts.forEach((p) => {
    const [fx, , fz] = p.out;
    const west = xs - 6;
    const [ax, , az] = p.seedOr.inputs.A.cell;
    const points = [p.out, [fx + 2, 2, fz], [fx + 3, 3, fz], [fx + 3, 4, fz], [fx + 2, 5, fz], [west, 5, fz],
      [west - 1, 4, fz], [west - 1, 1, fz], [west, 0, fz], [west + 1, 0, fz], [ax - 2, 0, az - 1], [ax - 1, 0, az], [ax, 0, az]];
    b.draw(pathCells(points), p.out, p.seedOr.inputs.A.cell, 2);
  });
  // The magazines: a pulse for every slot of a lap, on a straight wire into the seed OR's B
  parts.forEach((p, i) => {
    const [bx, , bz] = p.seedOr.inputs.B.cell;
    s.path([[1, 0, bz], [bx - 1, 0, bz]]);
    if (!seed.includes(i)) return;
    for (let k = 0; k < slots; k++) {
      s.set(bx - 1 - PERIOD * k, 0, bz, HEAD);
      s.set(bx - 2 - PERIOD * k, 0, bz, TAIL);
    }
  });
  return { sketch: s, lap: lapOf(s, parts[0]), outputs: parts.map((q) => q.out) };
}

// A lap: a pulse put on a loop at the seed OR's A, its tail behind it, timed round to there again
function lapOf(sketch, part) {
  const a = part.seedOr.inputs.A.cell;
  const { circuit, states } = sketch.build();
  const at = (c) => circuit.cells.indexOf(sketch.index(...c));
  const start = states.slice();
  start.fill(1); // every conductor wire: the magazines' pulses would only get in the way
  start[at(a)] = HEAD;
  start[at([a[0] - 1, 0, a[2]])] = TAIL;
  const stepper = new WireStepper(circuit, start);
  for (let t = 1; t < 4000; t++) {
    stepper.step();
    if (stepper.states[at(a)] === HEAD) return t;
  }
  throw new Error('A pulse never came round the loop.');
}
