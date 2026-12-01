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
// which empties into its loop in the first lap. Each cell's state, just past the seed OR, also
// rises four layers, runs east over the machine and comes down into a display, a meander on the
// floor, so that seen from above the lit blocks draw Rule 30's triangle: each cell's meander is
// about as long, a generation, as it is wide, a cell, the seed's generation furthest east and the
// newest by the machine.

import { Builder, pathCells, PERIOD } from './builder.js';
import { HEAD, TAIL, WireStepper } from './circuit.js';

/** Rows between one cell and the next. */
export const PITCH = 16;
const SWING = 7; // how many rows the display's meanders swing either side of their middle row
const DISPLAY_LAYER = 4; // the layer the display's wire crosses the machine in, clear of the loops

/** The gallery's machine: wide enough, and its display long enough, for Rule 30's triangles. */
export const DEFAULT_CELLS = 61;
export const DEFAULT_DISPLAY = 30;

/**
 * Builds the machine.
 * @param {{cells?: number, seed?: number[], display?: number}} [options] - cells: how many;
 *   seed: the cells that start at 1; display: how many generations the display holds, 0 for none
 * @returns {{sketch: import('./sketch.js').Sketch, lap: number, outputs: number[][],
 *   states: number[][], camera: object | null}} lap: a generation's length, in generations of
 *   Wireworld; outputs: where each cell's next state leaves its XOR, cell by cell; states: where
 *   each cell's state, the seed's generation first, enters its display, if it has one; camera:
 *   for the view, the display seen from above, the seed's generation at the top
 */
export function rule30Machine({ cells = DEFAULT_CELLS, seed = [Math.floor((cells ?? DEFAULT_CELLS) / 2)], display = DEFAULT_DISPLAY, tune = null } = {}) {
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
  const ox = xs + 34;
  const xx = ox + 10;
  const f2 = xx + 10; // where the XOR's output turns back round the loop
  const dx = f2 + 10; // where the display's wire reaches the floor, and its meander starts
  // A meander holds 4 × SWING cells of wire in 4 columns; the display holds `display` laps
  const loops = Math.ceil((display * slots * PERIOD) / (4 * SWING));
  const width = display ? dx + SWING + 4 * loops + 2 : f2 + 8;
  const depth = PITCH * cells + 2;
  const b = new Builder(width, 7, depth);
  const s = b.sketch;
  const rows = Array.from({ length: cells }, (_, i) => 2 + PITCH * i);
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
  // The display: each cell's state, from its way to its own OR, up, east over the machine, down,
  // and on east through a meander that swings SWING rows either side of the state's row
  const states = [];
  if (display) {
    parts.forEach((p) => {
      const [fx, , fz] = p.fork;
      const tap = [fx + 8, 0, fz];
      const up = DISPLAY_LAYER;
      const lo = fz - SWING;
      const hi = fz + SWING;
      const points = [tap, [tap[0] + up, up, fz], [dx - up, up, fz], [dx, 0, fz], [dx + SWING, 0, lo]];
      for (let k = 0, x = dx + SWING; k < loops; k++, x += 4) {
        points.push([x + 1, 0, lo + 1], [x + 1, 0, hi - 1], [x + 2, 0, hi], [x + 3, 0, hi - 1], [x + 3, 0, lo + 1], [x + 4, 0, lo]);
      }
      b.draw([...pathCells(points), points[points.length - 1]], tap, null, 2);
      states.push([dx, 0, fz]);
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
  // The view: the displays from straight above, +x up the screen, so the seed's generation, which
  // has gone furthest east, is at the top, and cell 0 on the left
  const camera = display ? { look: 'down', up: 'x', box: { min: [dx, 0, 0], max: [width - 1, 0, depth - 1] } } : null;
  return { sketch: s, lap: lapOf(s, parts[0]), outputs: parts.map((q) => q.out), states, camera };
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
