// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's parts (#237): small circuits, each found for the lab by searching every way of
// filling a few cells between wires, and kept when it did its job at the lab's signal period. Each
// is a stencil, a few rows of cells drawn flat in one layer, with named ports. No DOM, no `state`.
//
// Signals: the lab's circuits carry pulses at most every PERIOD generations, each pulse a slot.
// A part's truth table holds slot for slot at that period, whatever came in the slots before, and
// no part ever sends a pulse back up an input. Every part takes its inputs from the left (-x) and
// sends its output to the right (+x); its rows run along z. A stencil is placed in a layer of a
// Sketch, facing +x, and can be mirrored in z.
//
// A port is a cell on the part's edge where a wire joins: an input's wire comes in along -x into
// it, an output's leaves along +x from it. `at` is the generation, counted from an input pulse at
// the part's reference input, A, when a pulse is at that port: an input's tells when its pulse
// must arrive, relative to A's (AND-NOT's inhibiting input B comes 2 generations early); the
// output's, when the result leaves.

/** The lab's signal period: a wire carries at most one pulse every PERIOD generations. */
export const PERIOD = 6;

/**
 * The parts: rows of '#' (wire) and '.' (empty), z increasing down the rows; ports as [x, z] in
 * the stencil, each with `at`, its timing.
 */
export const STENCILS = Object.freeze({
  // A pulse passes left to right; one coming back is stopped where the wire narrows to a corner
  diode: {
    rows: ['.##..', '##.##', '.##..'],
    inputs: { A: { cell: [0, 1], at: 0 } },
    output: { cell: [4, 1], at: 4 },
  },
  // Two wires merge; the blob after the merge stops either input's pulse from running back up the other
  or: {
    rows: ['###......', '...#.##..', '..###..##', '...#.##..', '###......'],
    inputs: { A: { cell: [0, 0], at: 0 }, B: { cell: [0, 4], at: 0 } },
    output: { cell: [8, 2], at: 8 },
  },
  // Two pulses that arrive together meet in the ring and cancel; one alone goes round and out
  xor: {
    rows: ['####.....', '....#....', '...####..', '...#..###', '...####..', '....#....', '####.....'],
    inputs: { A: { cell: [0, 0], at: 0 }, B: { cell: [0, 6], at: 0 } },
    output: { cell: [8, 3], at: 8 },
  },
  // A passes unless B came 2 generations before it: B's pulse reaches A's path as three heads at
  // once, too many to wake a wire, so B alone dies there, and leaves that cell resting as A arrives
  andnot: {
    rows: ['###.####', '...#....', '..###...', '...#....', '###.....'],
    inputs: { A: { cell: [0, 0], at: 0 }, B: { cell: [0, 4], at: -2 } },
    output: { cell: [7, 0], at: 7 },
  },
});

/** A stencil's width and depth, in cells. */
export function stencilSize(stencil) {
  return [stencil.rows[0].length, stencil.rows.length];
}

/**
 * Draws a part into a sketch, its stencil's (0, 0) at (x, y, z), mirrored in z if asked.
 * @returns {{inputs: Object<string, {cell: number[], at: number}>, output: {cell: number[], at: number}}}
 *   its ports in the sketch's cells, with their timing
 */
export function placePart(sketch, name, [x, y, z], { mirror = false } = {}) {
  const stencil = STENCILS[name];
  if (!stencil) throw new Error(`No part ${name}`);
  const depth = stencil.rows.length;
  const map = ([sx, sz]) => [x + sx, y, z + (mirror ? depth - 1 - sz : sz)];
  stencil.rows.forEach((row, sz) => {
    for (let sx = 0; sx < row.length; sx++) if (row[sx] === '#') sketch.set(...map([sx, sz]));
  });
  const port = ({ cell, at }) => ({ cell: map(cell), at });
  return {
    inputs: Object.fromEntries(Object.entries(stencil.inputs).map(([k, p]) => [k, port(p)])),
    output: port(stencil.output),
  };
}

/** The parts' truth tables, for the tests and the gallery's notes. */
export const TRUTH = Object.freeze({
  diode: (a) => a,
  or: (a, b) => a | b,
  xor: (a, b) => a ^ b,
  andnot: (a, b) => a & (1 - b),
});
