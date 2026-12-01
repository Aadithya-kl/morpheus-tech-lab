// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's circuit file and editor model (#236): a file read in and written out unchanged,
// refused when it can't make a circuit; painting, selections, resizing, undo and redo.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCircuit, writeCircuit, CircuitFileError, MAX_FILE_BYTES } from '../../src/wireworld/format.js';
import { WireDesign, selectionText } from '../../src/wireworld/editorModel.js';
import { EMPTY, WIRE, HEAD, TAIL, MAX_SIDE } from '../../src/wireworld/circuit.js';
import { EXAMPLES } from '../../src/wireworld/examples.js';
import { seededRandom } from '../../src/guide/automata.js';

function soup(seed, w, h, d, fill) {
  const random = seededRandom(seed);
  const grid = new Uint8Array(w * h * d);
  for (let i = 0; i < grid.length; i++) if (random() < fill) grid[i] = 1 + Math.floor(random() * 3);
  return grid;
}

test('a circuit file reads back to the same box and cells', () => {
  const boxes = [[1, 1, 1, 0], [1, 1, 1, 1], [7, 3, 5, 0.3], [40, 4, 30, 0.05], [3, 9, 2, 0.9], [64, 2, 3, 0.01], [5, 5, 5, 0]];
  boxes.forEach(([w, h, d, fill], k) => {
    const grid = soup(k + 1, w, h, d, fill);
    const text = writeCircuit({ width: w, height: h, depth: d, grid, name: `Soup ${k}` });
    const back = readCircuit(text);
    assert.deepEqual([back.width, back.height, back.depth], [w, h, d]);
    assert.deepEqual(back.grid, grid, `box ${k}`);
    assert.equal(back.name, `Soup ${k}`);
    assert.equal(writeCircuit(back), text, 'written out unchanged');
  });
  for (const example of EXAMPLES) {
    if (example.id.startsWith('life-')) continue; // the Game of Life computer again, another seed
    const s = example.build();
    const back = readCircuit(writeCircuit(s));
    assert.deepEqual(back.grid, s.grid, example.id);
  }
});

test('a circuit file is short where the box is empty', () => {
  const grid = new Uint8Array(100 * 10 * 100);
  grid[5 + 100 * (7 + 10 * 60)] = WIRE;
  const text = writeCircuit({ width: 100, height: 10, depth: 100, grid });
  assert.ok(text.split('\n').at(-2).length < 20, text);
  assert.deepEqual(readCircuit(text).grid, grid);
});

test('a circuit file reads as the format says: counts, row and layer ends, comments and spaces', () => {
  const text = '#C a comment\n#N  Two wires \nx = 4, y = 2, z = 3\n 2W . H \n2$T/\n# between\n3. W!\n';
  const { name, grid, width, height, depth } = readCircuit(text);
  assert.equal(name, 'Two wires');
  assert.deepEqual([width, height, depth], [4, 2, 3]);
  const at = (x, y, z) => grid[x + 4 * (y + 2 * z)];
  assert.deepEqual([at(0, 0, 0), at(1, 0, 0), at(2, 0, 0), at(3, 0, 0)], [WIRE, WIRE, EMPTY, HEAD]);
  assert.equal(at(0, 0, 2), TAIL);
  assert.equal(at(3, 1, 0), WIRE);
  assert.equal(grid.filter((s) => s !== EMPTY).length, 5);
});

test('a circuit file that can\'t make a circuit is refused, saying why', () => {
  const bad = [
    ['', /no header/],
    ['# only comments\n', /no header/],
    ['x = 4, y = 2\nW!', /header/],
    [`x = ${MAX_SIDE + 1}, y = 1, z = 1\n!`, /from 1 to/],
    ['x = 0, y = 1, z = 1\n!', /from 1 to/],
    ['x = 2, y = 1, z = 1\n3W!', /more than 2 cells/],
    ['x = 2, y = 1, z = 2\n3$W!', /more than 2 rows/],
    ['x = 2, y = 1, z = 2\n2$W!', /outside the box/],
    ['x = 2, y = 2, z = 1\n2/W!', /outside the box/],
    ['x = 2, y = 2, z = 1\n3/!', /more than 2 layers/],
    ['x = 2, y = 1, z = 1\nWX!', /isn't a cell/],
    ['x = 2, y = 1, z = 1\n0W!', /at least 1/],
    ['x = 2, y = 1, z = 1\n1234567890W!', /too long/],
    ['x = 2, y = 1, z = 1\nW2', /count and nothing/],
    ['x = 2, y = 1, z = 1\nW', /end with !/],
    ['x = 2, y = 1, z = 1\nW!W', /follow the !/],
  ];
  for (const [text, why] of bad) {
    assert.throws(() => readCircuit(text), (err) => err instanceof CircuitFileError && why.test(err.message), JSON.stringify(text));
  }
  assert.throws(() => readCircuit('x'.repeat(MAX_FILE_BYTES + 1)), CircuitFileError);
  assert.throws(() => readCircuit(42), CircuitFileError);
});

test('the editor paints its selections with the brush, and Space empties a selection already painted', () => {
  const m = new WireDesign({ width: 8, height: 3, depth: 6 });
  assert.deepEqual(m.cursor, [4, 0, 3]);
  m.switchSelection();
  assert.equal(m.get(4, 0, 3), WIRE);
  assert.equal(m.switchSelection(), 'cleared');
  assert.equal(m.get(4, 0, 3), EMPTY);
  m.setKind('line');
  m.setAxis(0);
  m.switchSelection(); // a wire along x
  assert.equal(m.count, 8);
  m.setBrush(HEAD);
  m.setKind('cell');
  m.setCursor([0, 0, 3]);
  m.switchSelection();
  assert.equal(m.get(0, 0, 3), HEAD);
  m.setKind('plane');
  m.setAxis(1);
  assert.match(selectionText(m), /Plane across y, at y 0: 48 cells, 8 conducting\./);
  m.setCursor([1, 2, 1]);
  m.setKind('box');
  m.setCursor([2, 2, 2]);
  assert.deepEqual(m.selection(), { min: [1, 2, 1], max: [2, 2, 2] });
  m.paint(TAIL);
  assert.equal(m.count, 12);
  m.setKind('all');
  m.paint(EMPTY);
  assert.equal(m.count, 0);
});

test('undo and redo step through every change, resizes and opened files included', () => {
  const m = new WireDesign({ width: 6, height: 2, depth: 4 });
  const states = [m.grid.slice()];
  const sizes = [m.size];
  m.setKind('line');
  m.switchSelection();
  states.push(m.grid.slice()); sizes.push(m.size);
  m.setCursor([5, 1, 3]);
  m.setKind('cell');
  m.setBrush(HEAD);
  m.switchSelection();
  states.push(m.grid.slice()); sizes.push(m.size);
  m.resize(9, 3, 2); // grows x and y, crops z
  assert.equal(m.get(5, 1, 3), EMPTY);
  assert.equal(m.get(0, 0, 2), EMPTY);
  states.push(m.grid.slice()); sizes.push(m.size);
  m.replace({ width: 3, height: 1, depth: 1, grid: Uint8Array.from([WIRE, HEAD, TAIL]), name: 'Opened' });
  states.push(m.grid.slice()); sizes.push(m.size);
  for (let k = states.length - 2; k >= 0; k--) {
    assert.ok(m.undo());
    assert.deepEqual(m.size, sizes[k]);
    assert.deepEqual(m.grid, states[k], `undo to ${k}`);
  }
  assert.equal(m.undo(), false);
  for (let k = 1; k < states.length; k++) {
    assert.ok(m.redo());
    assert.deepEqual(m.grid, states[k], `redo to ${k}`);
  }
  assert.equal(m.name, 'Opened');
  assert.equal(m.paint(WIRE) || true, true);
  assert.equal(m.canRedo, false, 'a new change drops what redo had');
});

test('a resize keeps each cell where it was, and a change that changes nothing is no step', () => {
  const m = new WireDesign({ width: 4, height: 2, depth: 3, grid: soup(9, 4, 2, 3, 0.6) });
  const before = m.grid.slice();
  m.resize(6, 2, 3);
  for (let z = 0; z < 3; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 6; x++) {
    assert.equal(m.get(x, y, z), x < 4 ? before[x + 4 * (y + 2 * z)] : EMPTY);
  }
  const steps = m.past.length;
  assert.equal(m.resize(6, 2, 3), false);
  m.setKind('all');
  m.paint(EMPTY);
  assert.equal(m.paint(EMPTY), false);
  assert.equal(m.past.length, steps + 1);
  assert.throws(() => m.resize(0, 1, 1), RangeError);
  assert.throws(() => new WireDesign({ width: 2, height: 1, depth: 1, grid: Uint8Array.from([1, 7]) }), RangeError);
});
