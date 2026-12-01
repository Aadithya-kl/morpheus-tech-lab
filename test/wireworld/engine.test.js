// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's engine (#220): the stepper against the simple reference, a 2D circuit in one
// layer against 2D Wireworld, a crossing that carries each signal with no leak, and a run going
// backward through FlatRun as it went forward.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Circuit, WireStepper, EMPTY, WIRE, HEAD, TAIL, MAX_SIDE } from '../../src/wireworld/circuit.js';
import { stepReference3D, stepReference2D } from '../../src/wireworld/reference.js';
import { wireSeed, WireEngine, headCount } from '../../src/wireworld/engine.js';
import { FlatRun } from '../../src/flat/history.js';
import { EXAMPLES, exampleById } from '../../src/wireworld/examples.js';
import { Sketch } from '../../src/wireworld/sketch.js';
import { seededRandom } from '../../src/guide/automata.js';

// A random box: about `fill` of its cells conduct, a few of them heads and tails
function soup(seed, width, height, depth, fill = 0.35) {
  const random = seededRandom(seed);
  const grid = new Uint8Array(width * height * depth);
  for (let i = 0; i < grid.length; i++) {
    if (random() >= fill) continue;
    const r = random();
    grid[i] = r < 0.1 ? HEAD : r < 0.2 ? TAIL : WIRE;
  }
  return grid;
}

test('the stepper gives exactly the reference\'s cells, walls included', () => {
  for (const [seed, w, h, d, fill] of [[1, 9, 7, 8, 0.35], [2, 12, 3, 10, 0.5], [3, 5, 5, 5, 0.8], [4, 16, 1, 16, 0.4], [5, 1, 1, 30, 0.9]]) {
    let grid = soup(seed, w, h, d, fill);
    const circuit = Circuit.fromGrid(w, h, d, grid);
    const stepper = new WireStepper(circuit, circuit.statesFrom(grid));
    for (let g = 1; g <= 60; g++) {
      grid = stepReference3D(grid, w, h, d);
      stepper.step();
      assert.deepEqual(circuit.toGrid(stepper.states), grid, `soup ${seed}, generation ${g}`);
    }
  }
});

test('a 2D circuit in one layer runs exactly as 2D Wireworld does', () => {
  const W = 24, D = 17, H = 5;
  for (const [seed, layer] of [[11, 0], [12, 2], [13, 4]]) {
    let board = soup(seed, W, 1, D, 0.45); // x + W * z, as a 2D board W × D
    const grid = new Uint8Array(W * H * D);
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) grid[x + W * (layer + H * z)] = board[x + W * z];
    const circuit = Circuit.fromGrid(W, H, D, grid);
    const stepper = new WireStepper(circuit, circuit.statesFrom(grid));
    for (let g = 1; g <= 80; g++) {
      board = stepReference2D(board, W, D);
      stepper.step();
      const now = circuit.toGrid(stepper.states);
      for (let z = 0; z < D; z++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const want = y === layer ? board[x + W * z] : EMPTY;
        if (now[x + W * (y + H * z)] !== want) assert.fail(`seed ${seed}, generation ${g}: (${x}, ${y}, ${z})`);
      }
    }
  }
});

// The crossing example's two wires: A along x at z = 12, B along z at x = 20, bridging over A
function crossingWires(sketch) {
  const a = [], b = [];
  for (let x = 6; x <= 38; x++) a.push(sketch.index(x, 0, 12));
  for (let z = 5; z <= 28; z++) for (let y = 0; y <= 2; y++) {
    if (z === 12 && y === 0) continue; // wire A's own cell, under the bridge
    if (sketch.get(20, y, z) !== EMPTY) b.push(sketch.index(20, y, z));
  }
  return { a, b };
}

function headsOn(sketch, places, generations) {
  const { circuit, states } = sketch.build();
  const stepper = new WireStepper(circuit, states);
  const at = places.map((p) => circuit.cells.indexOf(p));
  const hits = places.map(() => []);
  for (let g = 1; g <= generations; g++) {
    stepper.step();
    at.forEach((i, k) => stepper.states[i] === HEAD && hits[k].push(g));
  }
  return hits;
}

test('a crossing carries each signal through, with no leak either way', () => {
  const both = exampleById('crossing').build();
  const { a, b } = crossingWires(both);
  // Each clock alone: silence its electron, and the other wire never carries a head
  const onlyA = exampleById('crossing').build();
  onlyA.set(21, 0, 1, WIRE).set(20, 0, 1, WIRE); // clock B's electron
  const onlyB = exampleById('crossing').build();
  onlyB.set(4, 0, 10, WIRE).set(3, 0, 10, WIRE); // clock A's electron
  const sum = (hits) => hits.reduce((n, h) => n + h.length, 0);
  assert.equal(sum(headsOn(onlyA, b, 300)), 0, 'clock A leaks into wire B');
  assert.equal(sum(headsOn(onlyB, a, 300)), 0, 'clock B leaks into wire A');
  // Together, each wire's far end gets its clock's pulses, every 12 and every 10 generations
  const [endA, endB] = headsOn(both, [both.index(38, 0, 12), both.index(20, 0, 28)], 300);
  const gaps = (hits) => new Set(hits.slice(1).map((g, i) => g - hits[i]));
  assert.deepEqual([...gaps(endA)], [12]);
  assert.deepEqual([...gaps(endB)], [10]);
  assert.ok(endA.length > 20 && endB.length > 20);
});

test('one layer up is too close: the wires touch, and signals jump across', () => {
  const s = new Sketch(40, 4, 30);
  s.path([[1, 0, 12], [38, 0, 12]]);
  s.path([[20, 0, 2], [20, 0, 10], [20, 1, 11], [20, 1, 13], [20, 0, 14], [20, 0, 28]]);
  s.electron([2, 0, 12], [1, 0, 12]); // one electron, on A only
  const [endB] = headsOn(s, [s.index(20, 0, 28)], 80);
  assert.ok(endB.length > 0, 'the signal stayed on A');
});

test('every example builds, runs as the reference does, and has electrons', () => {
  for (const example of EXAMPLES) {
    // The Game of Life computer's entries are one machine with other seeds, in a box of 30 million
    // cells, which the reference counts one by one: it steps the first, for fewer generations.
    // lifecomputer.test.js checks the machine against Life from each seed
    if (example.id.startsWith('life-')) continue;
    const sketch = example.build();
    const { circuit, states } = sketch.build();
    assert.ok(headCount(states) > 0, example.id);
    const gens = sketch.width * sketch.height * sketch.depth > 1e7 ? 10 : 50;
    let grid = sketch.grid.slice();
    const stepper = new WireStepper(circuit, states);
    for (let g = 1; g <= gens; g++) {
      grid = stepReference3D(grid, sketch.width, sketch.height, sketch.depth);
      stepper.step();
    }
    assert.deepEqual(circuit.toGrid(stepper.states), grid, example.id);
  }
});

test('a run goes backward through FlatRun to exactly what it was going forward', () => {
  const W = 14, H = 6, D = 12;
  const grid = soup(21, W, H, D, 0.4);
  const circuit = Circuit.fromGrid(W, H, D, grid);
  const states = circuit.statesFrom(grid);
  const stepper = new WireStepper(circuit, states);
  const truth = [states.slice()];
  for (let g = 1; g <= 200; g++) {
    stepper.step();
    truth.push(stepper.states.slice());
  }
  const message = { width: W, height: H, depth: D, cells: circuit.cells, states };
  // Budgets so small that most generations are rebuilt from a keyframe
  const run = new FlatRun({
    seed: wireSeed(message), rules: null, edge: 'walls', automaton: 'wireworld',
    keyframeBytes: circuit.size * 6, recentBytes: circuit.size * 3, every: 4,
    engine: (o) => new WireEngine(o),
  });
  run.goTo(200);
  assert.deepEqual(run.frameWords(), truth[200]);
  const random = seededRandom(5);
  for (let k = 0; k < 60; k++) {
    const g = Math.floor(random() * 201);
    run.goTo(g);
    assert.deepEqual(run.frameWords(), truth[g], `generation ${g}`);
    assert.equal(run.live(), headCount(truth[g]));
  }
  for (let g = 200; g > 0; g--) {
    run.goTo(g);
    run.back();
    assert.deepEqual(run.frameWords(), truth[g - 1], `back from ${g}`);
  }
});

test('a circuit refuses a box or cells it can\'t hold', () => {
  assert.throws(() => new Circuit({ width: 0, height: 1, depth: 1, cells: new Int32Array() }), RangeError);
  assert.throws(() => new Circuit({ width: MAX_SIDE + 1, height: 1, depth: 1, cells: new Int32Array() }), RangeError);
  assert.throws(() => new Circuit({ width: 2, height: 2, depth: 2, cells: Int32Array.from([3, 1]) }), RangeError);
  assert.throws(() => new Circuit({ width: 2, height: 2, depth: 2, cells: Int32Array.from([1, 1]) }), RangeError);
  assert.throws(() => new Circuit({ width: 2, height: 2, depth: 2, cells: Int32Array.from([8]) }), RangeError);
  const circuit = new Circuit({ width: 2, height: 2, depth: 2, cells: Int32Array.from([0, 7]) });
  assert.throws(() => new WireStepper(circuit, Uint8Array.from([WIRE])), RangeError);
  assert.throws(() => new WireStepper(circuit, Uint8Array.from([WIRE, EMPTY])), RangeError);
  assert.throws(() => wireSeed({ width: 2, height: 2, depth: 2, cells: [0, 7], states: [WIRE] }), RangeError);
});

test('a big box finds neighbours without an array the size of the box', () => {
  // 1024 × 128 × 160 cells is past the dense lookup's limit: two wires and an electron
  const W = 1024, H = 128, D = 160;
  const place = (x, y, z) => x + W * (y + H * z);
  const cells = Int32Array.from([place(500, 64, 80), place(501, 65, 80), place(502, 65, 81)]);
  const circuit = new Circuit({ width: W, height: H, depth: D, cells });
  assert.deepEqual([...circuit.neighbours], [1, 0, 2, 1]);
  const stepper = new WireStepper(circuit, Uint8Array.from([HEAD, WIRE, WIRE]));
  stepper.step();
  assert.deepEqual([...stepper.states], [TAIL, HEAD, WIRE]);
  stepper.step();
  assert.deepEqual([...stepper.states], [WIRE, TAIL, HEAD]);
});

test('the Worker\'s loop runs a circuit: frames of its states, stepping both ways and jumping', async () => {
  const { FlatLoop } = await import('../../src/flat/loop.js');
  const frames = [];
  const errors = [];
  let queue = [];
  const loop = new FlatLoop({
    post: (m) => (m.type === 'frame' ? frames : errors).push(m),
    now: () => 0,
    schedule: (fn) => queue.push(fn),
    makeSeed: wireSeed,
    makeRun: (options) => new FlatRun({ ...options, engine: (o) => new WireEngine(o) }),
  });
  const { circuit, states } = exampleById('crossing').build().build();
  const stepper = new WireStepper(circuit, states);
  const truth = [states.slice()];
  for (let g = 1; g <= 40; g++) {
    stepper.step();
    truth.push(stepper.states.slice());
  }
  const last = () => frames[frames.length - 1];
  loop.receive({ type: 'start', width: circuit.width, height: circuit.height, depth: circuit.depth, cells: circuit.cells, states });
  assert.equal(last().generation, 0);
  assert.deepEqual(last().words, truth[0]);
  assert.equal(last().live, headCount(truth[0]));
  for (let g = 1; g <= 3; g++) loop.receive({ type: 'step', direction: 1 });
  assert.deepEqual(last().words, truth[3]);
  loop.receive({ type: 'step', direction: -1 });
  assert.deepEqual(last().words, truth[2]);
  loop.receive({ type: 'seek', generation: 40 });
  assert.equal(last().generation, 40);
  assert.deepEqual(last().words, truth[40]);
  assert.equal(last().reached, 40);
  loop.receive({ type: 'seek', generation: 17 });
  assert.deepEqual(last().words, truth[17]);
  assert.deepEqual(errors, []);
  queue = [];
});
