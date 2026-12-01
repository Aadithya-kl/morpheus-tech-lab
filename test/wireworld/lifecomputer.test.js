// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's Game of Life computer (#245): lap by lap, every cell's state is the lab's own
// Game of Life on an 8 × 8 torus, from a glider, a blinker and a random soup, every slot of a
// lap carrying the same board; at generation 0 the lamps show the seed; and the view looks at
// the screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifeComputer, LIFE_SEEDS, LIFE_EXAMPLES, SIDE } from '../../src/wireworld/lifeComputer.js';
import { WireStepper, HEAD } from '../../src/wireworld/circuit.js';
import { ReferenceLife } from '../../src/flat/reference.js';
import { PERIOD } from '../../src/wireworld/parts.js';
import { seededRandom } from '../../src/guide/automata.js';

/** Runs the machine `generations` laps and returns each lap's board, [column][row], as Life's. */
function machineBoards(m, generations) {
  const { circuit, states } = m.sketch.build();
  const at = (c) => circuit.cells.indexOf(m.sketch.index(...c));
  const outs = m.states.map((col) => col.map(at));
  const stepper = new WireStepper(circuit, states);
  const slots = m.lap / PERIOD;
  const boards = [];
  for (let g = 0; g < generations; g++) {
    const count = outs.map((col) => col.map(() => 0));
    for (let t = 0; t < m.lap; t++) {
      outs.forEach((col, i) => col.forEach((o, j) => stepper.states[o] === HEAD && count[i][j]++));
      stepper.step();
    }
    boards.push(count.map((col, i) => col.map((n, j) => {
      assert.ok(n === 0 || n === slots, `cell (${i}, ${j}) is all on or all off in lap ${g}, not ${n} of ${slots} slots`);
      return n ? 1 : 0;
    })));
  }
  return boards;
}

let gliderMachine = null;
const glider = () => (gliderMachine ??= lifeComputer({ seed: LIFE_SEEDS.glider }));

function referenceBoards(seed, generations) {
  const ref = new ReferenceLife({ width: SIDE, height: SIDE, rules: { birth: [3], survival: [2, 3] }, edge: 'wrap' });
  for (const [i, j] of seed) ref.set(i, j, 1);
  const boards = [];
  for (let g = 0; g < generations; g++) {
    ref.step();
    boards.push(Array.from({ length: SIDE }, (_, i) => Array.from({ length: SIDE }, (_, j) => ref.get(i, j))));
  }
  return boards;
}

test('the computer plays Life on an 8 × 8 torus: a glider, across the edges', () => {
  const m = glider();
  assert.equal(m.lap % PERIOD, 0, 'a lap is whole slots');
  // The glider starts at the top left and crosses the bottom and right edges by generation 8
  assert.deepEqual(machineBoards(m, 10), referenceBoards(LIFE_SEEDS.glider, 10));
});

test('it plays a blinker, and a random soup', () => {
  const blinker = lifeComputer({ seed: LIFE_SEEDS.blinker });
  assert.deepEqual(machineBoards(blinker, 3), referenceBoards(LIFE_SEEDS.blinker, 3));
  const random = seededRandom(245);
  const soup = [];
  for (let i = 0; i < SIDE; i++) for (let j = 0; j < SIDE; j++) if (random() < 0.4) soup.push([i, j]);
  const m = lifeComputer({ seed: soup });
  assert.deepEqual(machineBoards(m, 4), referenceBoards(soup, 4));
});

test('at generation 0 the lamps show the seed, on the screen the view looks at', () => {
  const seed = LIFE_SEEDS.glider;
  const m = glider();
  const { sketch, lamps, camera } = m;
  for (let i = 0; i < SIDE; i++) {
    for (let j = 0; j < SIDE; j++) {
      // A lamp is a square of 12 × 11 cells on the screen, from just left of its start, 3 deep
      const [x0, top, z] = lamps[i][j];
      let heads = 0;
      for (let x = x0 - 1; x <= x0 + 10; x++) for (let y = top - 10; y <= top; y++) for (let d = 0; d < 3; d++) heads += sketch.get(x, y, z + d) === HEAD ? 1 : 0;
      const alive = seed.some(([a, b]) => a === i && b === j);
      assert.equal(heads > 0, alive, `lamp (${i}, ${j})`);
      const { min, max } = camera.box;
      assert.ok(x0 - 1 >= min[0] && x0 + 10 <= max[0] && top - 10 >= min[1] && top <= max[1] && z === min[2]);
    }
  }
  // Seen from in front, Life's column 0 is on the left (larger x) and row 0 at the top (larger y)
  assert.ok(lamps[0][0][0] > lamps[1][0][0] && lamps[0][0][1] > lamps[0][1][1]);
  assert.equal(camera.look, 'front');
});

test('the gallery\'s note gives the lap the machine has', () => {
  const lap = glider().lap.toLocaleString('en');
  for (const entry of LIFE_EXAMPLES) assert.ok(entry.note.includes(`${lap} generations`), entry.id);
});

test('a seed cell must be on the board', () => {
  assert.throws(() => lifeComputer({ seed: [[8, 0]] }), RangeError);
});
