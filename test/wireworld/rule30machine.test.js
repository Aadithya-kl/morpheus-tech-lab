// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's Rule 30 machine (#238): lap by lap, its cells' outputs are the lab's own Rule 30
// with walls, from one seed or several; its display shows the seed's generation and those after
// it; and the parts' search finds the lab's diode again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rule30Machine } from '../../src/wireworld/rule30machine.js';
import { WireStepper, HEAD } from '../../src/wireworld/circuit.js';
import { ReferenceRule30 } from '../../src/flat/reference.js';
import { PERIOD } from '../../src/wireworld/parts.js';
import { searchParts } from '../../src/wireworld/search.js';
import { STENCILS } from '../../src/wireworld/parts.js';

// The machine's rows: for each lap, which cells' outputs carried pulses, and whether every slot did
function machineRows(cells, seed, generations) {
  const m = rule30Machine({ cells, seed, display: 0 });
  assert.equal(m.lap % PERIOD, 0, 'a lap is a whole number of slots');
  const { circuit, states } = m.sketch.build();
  const outs = m.outputs.map((c) => circuit.cells.indexOf(m.sketch.index(...c)));
  const stepper = new WireStepper(circuit, states);
  const hits = outs.map(() => []);
  for (let t = 1; t <= m.lap * (generations + 2); t++) {
    stepper.step();
    outs.forEach((o, i) => stepper.states[o] === HEAD && hits[i].push(t));
  }
  const first = Math.min(...hits.flat());
  const rows = [];
  for (let g = 0; g < generations; g++) {
    rows.push(hits.map((h) => {
      const n = h.filter((t) => t >= first + g * m.lap && t < first + (g + 1) * m.lap).length;
      assert.ok(n === 0 || n === m.lap / PERIOD, `a cell is all on or all off in a lap, not ${n} of ${m.lap / PERIOD} slots`);
      return n ? 1 : 0;
    }));
  }
  return rows;
}

function referenceRows(cells, seed, generations) {
  const ref = new ReferenceRule30({ width: cells, height: 1, edge: 'walls', line: true });
  for (const i of seed) ref.set(i, 0, 1);
  const rows = [];
  for (let g = 0; g < generations; g++) {
    ref.step();
    rows.push([...ref.cells]);
  }
  return rows;
}

test('the Rule 30 machine computes Rule 30, lap by lap, with walls', () => {
  assert.deepEqual(machineRows(9, [4], 12), referenceRows(9, [4], 12));
});

test('it takes any seed: several cells, and cells beside the walls', () => {
  assert.deepEqual(machineRows(7, [0, 3, 6], 9), referenceRows(7, [0, 3, 6], 9));
});

test('its display starts with the seed\'s generation, then each after it', () => {
  const cells = 9;
  const m = rule30Machine({ cells, seed: [4], display: 1 });
  const { circuit, states } = m.sketch.build();
  const ins = m.states.map((c) => circuit.cells.indexOf(m.sketch.index(...c)));
  assert.ok(ins.every((i) => i >= 0), 'each cell has a display');
  const stepper = new WireStepper(circuit, states);
  const hits = ins.map(() => []);
  const generations = 6;
  for (let t = 1; t <= m.lap * (generations + 2); t++) {
    stepper.step();
    ins.forEach((o, i) => stepper.states[o] === HEAD && hits[i].push(t));
  }
  const first = Math.min(...hits.flat());
  const shown = [];
  for (let g = 0; g < generations; g++) shown.push(hits.map((h) => (h.some((t) => t >= first + g * m.lap && t < first + (g + 1) * m.lap) ? 1 : 0)));
  const seedRow = Array.from({ length: cells }, (_, i) => (i === 4 ? 1 : 0));
  assert.deepEqual(shown, [seedRow, ...referenceRows(cells, [4], generations - 1)]);
});

test('the gallery\'s machine is framed from above, its display whole', () => {
  const m = rule30Machine({ cells: 5, display: 3 });
  assert.equal(m.camera.look, 'down');
  const { min, max } = m.camera.box;
  assert.ok(m.states.every(([x, , z]) => x >= min[0] && x <= max[0] && z >= min[2] && z <= max[2]));
  assert.equal(max[0], m.sketch.width - 1);
  assert.equal(max[2], m.sketch.depth - 1);
});

test('the search finds the lab\'s diode again', () => {
  const found = searchParts({ part: 'diode', width: 4, height: 3, a: 1, out: 1 });
  const smallest = found.filter((p) => p.cells === found[0].cells);
  const inWindow = (p) => p.rows.map((r) => r.slice(7, 12)).join('/');
  assert.ok(smallest.some((p) => inWindow(p) === STENCILS.diode.rows.join('/')), 'the lab\'s diode is among the smallest found');
});
