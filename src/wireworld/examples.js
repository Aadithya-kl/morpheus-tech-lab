// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's built-in circuits (#220), each drawn for the lab with sketch.js. No DOM, no
// `state`, so the tests build and run every one.

import { Sketch } from './sketch.js';
import { GALLERY } from './gallery.js';
import { LIFE_EXAMPLES } from './lifeComputer.js';

/**
 * A clock: a ring of wire in layer y over x0 .. x1, z0 .. z1, with one electron going round it in
 * +x along its z0 side. The electron starts in the middle of a side, never beside a corner, where
 * the ring's closing cell would touch its head and send a second electron back the other way.
 * Each corner is cut diagonally, so a ring of perimeter p has a period of p - 4.
 */
export function ring(sketch, y, x0, z0, x1, z1) {
  sketch.path([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, y, z0 + 1]]);
  sketch.electron([x0 + 3, y, z0], [x0 + 2, y, z0]);
  return sketch;
}

/**
 * Two clocks whose wires cross: one runs along x, the other along z, rising two layers to pass
 * over the first and coming back down. One layer up would be too close: the wires would touch,
 * and a signal would jump across.
 */
function crossing() {
  const s = new Sketch(40, 4, 30);
  ring(s, 0, 1, 10, 5, 14); // period 12
  s.path([[6, 0, 12], [38, 0, 12]]);
  ring(s, 0, 18, 1, 22, 4); // period 10
  s.path([[20, 0, 5], [20, 0, 9], [20, 1, 10], [20, 2, 11], [20, 2, 13], [20, 1, 14], [20, 0, 15], [20, 0, 28]]);
  return s;
}

/**
 * The built-in circuits, in the order the mode offers them; the first is the one it opens on. After
 * Crossing comes the gallery (gallery.js): a computer's parts, each driven by clocks; then the
 * Game of Life computer (lifeComputer.js), once for each of its seeds.
 */
export const EXAMPLES = [
  {
    id: 'crossing',
    name: 'Crossing',
    note: 'Two clocks, every 12 and every 10 generations. The second wire rises two layers to pass over the first and comes back down: in 3D, wires cross without touching.',
    build: crossing,
  },
  ...GALLERY,
  ...LIFE_EXAMPLES,
];

export function exampleById(id) {
  return EXAMPLES.find((example) => example.id === id) ?? EXAMPLES[0];
}
