// SPDX-License-Identifier: Apache-2.0
//
// One cell of Wireworld 3D's Game of Life computer (#244): driven with all 512 cases of its 9
// inputs, one a slot at the lab's period, in a shuffled order so each case follows many others,
// its output is B3/S23 slot for slot, at the latency its lag says; no pulse ever runs back out of
// an entry; and it keeps to the size it states, so a board can place cells side by side.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifeCellBench, CELL_LAG } from '../../src/wireworld/lifeCell.js';
import { WireStepper, HEAD } from '../../src/wireworld/circuit.js';
import { PERIOD } from '../../src/wireworld/parts.js';
import { seededRandom } from '../../src/guide/automata.js';

/** B3/S23 for a case: bit i of `c` is entry i, `self` the cell's own state. */
function life(c, self) {
  let n = 0;
  for (let i = 0; i < 9; i++) if (i !== self && (c >> i) & 1) n++;
  return Number(n === 3 || (n === 2 && Boolean((c >> self) & 1)));
}

/** Runs `cases`, one a slot from generation `start`, and returns the generations the probe fired. */
function drive(bench, cases, start = 10) {
  const { sketch, entries, probe } = bench;
  const { circuit, states } = sketch.build();
  const at = (c) => circuit.cells.indexOf(sketch.index(...c));
  const ins = entries.map(at);
  const out = at(probe);
  assert.ok(out >= 0 && ins.every((i) => i >= 0));
  const stepper = new WireStepper(circuit, states);
  const hits = [];
  const end = start + cases.length * PERIOD + probe[0] + CELL_LAG + 20;
  for (let g = 0; g < end; g++) {
    const slot = (g - start) / PERIOD;
    if (Number.isInteger(slot) && slot >= 0 && slot < cases.length && cases[slot]) {
      const s = stepper.states;
      ins.forEach((i, k) => {
        if ((cases[slot] >> k) & 1) s[i] = HEAD;
      });
      stepper.load(s);
    }
    stepper.step();
    if (stepper.states[out] === HEAD) hits.push(g + 1);
    ins.forEach((i, k) => assert.notEqual(stepper.states[i], HEAD, `a pulse ran back out of entry ${k} at generation ${g + 1}`));
  }
  return hits;
}

test('a Life cell gives B3/S23 for all 512 cases of its inputs, slot for slot', () => {
  const bench = lifeCellBench();
  const random = seededRandom(239);
  const cases = Array.from({ length: 512 }, (_, i) => i);
  for (let i = cases.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cases[i], cases[j]] = [cases[j], cases[i]];
  }
  const start = 10;
  const hits = drive(bench, cases, start);
  // A pulse in at the entries' column at generation g leaves at the probe's column with CELL_LAG more lag
  const latency = bench.probe[0] - bench.entries[0][0] + CELL_LAG;
  const want = [];
  cases.forEach((c, k) => life(c, bench.self) && want.push(start + k * PERIOD + latency));
  assert.equal(want.length, 140, 'B3/S23 is alive in 140 of the 512 cases');
  assert.deepEqual(hits, want);
});

test('a cell keeps to its size, its entries on one column of its west face', () => {
  const { sketch, entries, self, output, size } = lifeCellBench();
  const [x, y, z] = [1, 0, 4]; // where the bench puts its corner
  assert.equal(entries.length, 9);
  assert.ok(self >= 0 && self < 9);
  assert.ok(entries.every(([ex]) => ex === x));
  assert.equal(output[0] - x + 1, size[0]);
  const { circuit } = sketch.build();
  for (const place of circuit.cells) {
    const [cx, cy, cz] = circuit.at(place);
    if (cx > output[0]) continue; // the bench's probe wire
    assert.ok(cx >= x && cy >= y && cy < y + size[1] && cz >= z && cz < z + size[2], `(${cx}, ${cy}, ${cz}) is outside the cell`);
  }
});
