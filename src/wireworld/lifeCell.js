// SPDX-License-Identifier: Apache-2.0
//
// One cell of Wireworld 3D's Game of Life computer (#239, #244): a circuit that takes a Life
// cell's 9 inputs, its 8 neighbours and itself, and gives its next state by B3/S23. Built with
// builder.js from the gallery's parts. No DOM, no `state`, so the tests run it on all 512 cases.
//
// Counting. Three full adders and a half adder count the neighbours: the first two take 3 each,
// the half adder 2, and a third full adder adds their sums, giving the count's lowest bit, c1. A
// fourth full adder adds the first three carries, and a half adder adds its sum and the last
// carry, giving c2; c4 is either of their carries. So (c4, c2, c1) is the count, but 8 reads as
// 0, which stays dead, as it should. The next state is (c2 AND NOT c4) AND (c1 OR self): alive
// with 3 neighbours, or with 2 if alive already.
//
// Timing. Every input comes in with the same lag (builder.js): a carry leaves its adder 4 later
// than the sum, so c2 has lag 4 and c4 lag 8. AND-NOT wants c4 2 generations before c2, so c2 is
// held back 6; and AND wants its B 2 before its A, so c1 OR self is held back 8. The next state
// leaves 12 generations after its inputs' lag.
//
// Layout. The cell's inputs enter on its west face, all on one column, and its logic runs east
// along +x. Its parts are stacked in bands of layers 4 apart (a part takes 3 layers, and two
// layers' gap is all a crossing needs), not spread over rows, so that a board of cells can sit
// close in both rows and layers: the first stage's two full adders and its half adder in bands
// 0, 1 and 2, the sums' adder and the carries' in bands 0 and 1, the rest after them. Wires
// between them are found by findWire(), which passes over and under what is in the way.

import { Builder } from './builder.js';
import { placeAnd, placeFullAdder, placeHalfAdder } from './gallery.js';

/** Layers between one band of parts and the next. */
export const BAND = 4;
/** How many generations after its inputs' lag a cell's next state leaves. */
export const CELL_LAG = 12;
/** A cell's layers and rows: three bands, the top one's crossings two layers up; 27 rows. */
export const CELL_LAYERS = 2 * BAND + 3;
export const CELL_ROWS = 27;

/**
 * Places a cell with its west face at x, its lowest band at layer y and its top row at z.
 * @returns {{entries: number[][], self: number, output: number[], size: number[]}} entries: where
 *   its 9 inputs enter, on its west face, all with one lag; self: which of them is the cell's own
 *   state; output: where its next state leaves, CELL_LAG later in lag; size: how far it reaches
 *   along x, to its output, and its layers and rows: CELL_LAYERS, CELL_ROWS
 */
export function placeLifeCell(b, [x, y, z]) {
  const band = (k) => y + BAND * k;
  // The first stage: 8 neighbours into two full adders and a half adder
  const x1 = x + 4;
  const fa1 = placeFullAdder(b, [x1, band(0), z]);
  const fa2 = placeFullAdder(b, [x1, band(1), z]);
  const ha1 = placeHalfAdder(b, [x1, band(2), z]);
  // The second: the sums into one full adder, the carries into another
  const x2 = x1 + 130;
  const fa3 = placeFullAdder(b, [x2, band(0), z]);
  const fa4 = placeFullAdder(b, [x2, band(1), z]);
  // The third: c2 and its carry from fa4's sum and fa3's carry; c4, either carry, a band up
  const x3 = x2 + 128;
  const ha2 = placeHalfAdder(b, [x3, band(1), z]);
  const or4 = b.part('or', [x3 + 60, band(2), z + 4]);
  const x5 = x3 + 84;
  const andNot = b.part('andnot', [x5, band(1), z + 8]);
  const orSelf = b.part('or', [x5, band(0), z + 2]);
  const x6 = x5 + 30;
  const andFork = [x6 - 2, band(0), z + 6];
  b.sketch.set(...andFork);
  const and = placeAnd(b, [x6, band(0), z + 6], andFork);

  // The entries, on the west face: A and B straight into each first-stage adder's, a carry in
  // below each full adder, and the cell's own state below the half adder
  const entries = [
    [x, band(0), z], [x, band(0), z + 19], [x, band(0), z + 26],
    [x, band(1), z], [x, band(1), z + 19], [x, band(1), z + 26],
    [x, band(2), z], [x, band(2), z + 19],
    [x, band(2), z + 26],
  ];
  const self = 8;
  for (const e of entries) b.sketch.set(...e);
  const ports = [fa1.A, fa1.B, fa1.C, fa2.A, fa2.B, fa2.C, ha1.A, ha1.B];
  ports.forEach((p, i) => b.wire(entries[i], p));

  // The sums into fa3, the carries into fa4: a full adder adds its three inputs alike
  b.wire(fa1.sum, fa3.A);
  b.wire(fa2.sum, fa3.B);
  b.wire(ha1.sum, fa3.C);
  b.wire(fa1.carry, fa4.A);
  b.wire(fa2.carry, fa4.B);
  b.wire(ha1.carry, fa4.C);
  // c2 = fa4's sum + fa3's carry; c4 = either carry
  b.wire(fa4.sum, ha2.A);
  b.wire(fa3.carry, ha2.B);
  b.wire(fa4.carry, or4.inputs.A.cell);
  b.wire(ha2.carry, or4.inputs.B.cell);
  // c2 AND NOT c4, c2 held back 6
  b.route(ha2.sum, andNot.inputs.A.cell, { lag: 6, side: 1 });
  b.wire(or4.output.cell, andNot.inputs.B.cell);
  // c1 OR self
  b.wire(fa3.sum, orSelf.inputs.A.cell);
  b.wire(entries[self], orSelf.inputs.B.cell);
  // (c2 AND NOT c4) AND (c1 OR self), the second held back 8
  b.wire(andNot.output.cell, andFork);
  const [sx, sy, sz] = orSelf.output.cell;
  const held = [sx + 4, sy, sz + 10];
  b.route(orSelf.output.cell, held, { lag: 8 });
  b.sketch.set(...held);
  b.wire(held, and.B);
  return { entries, self, output: and.output, size: [and.output[0] - x + 1, CELL_LAYERS, CELL_ROWS] };
}

/**
 * A cell on a bench, for the tests: in a box of its own with room around it, its output wire
 * running on 6 cells to `probe`.
 */
export function lifeCellBench() {
  const b = new Builder(412, CELL_LAYERS + 4, CELL_ROWS + 8);
  const cell = placeLifeCell(b, [1, 0, 4]);
  const [ox, oy, oz] = cell.output;
  const probe = [ox + 6, oy, oz];
  b.sketch.path([[ox + 1, oy, oz], probe]);
  return { sketch: b.sketch, ...cell, probe };
}
