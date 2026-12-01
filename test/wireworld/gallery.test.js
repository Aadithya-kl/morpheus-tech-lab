// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's parts and gallery (#237): each part's truth table, slot for slot at the lab's
// period, over random inputs, with no pulse ever running back up an input; the parts built from
// parts (AND, the half adder) the same way; and every gallery circuit, driven by its own clocks,
// checked at its probes against its truth table.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STENCILS, TRUTH, PERIOD, stencilSize } from '../../src/wireworld/parts.js';
import { Builder, clock, forwardPath, pulseTime } from '../../src/wireworld/builder.js';
import { GALLERY, placeAnd, placeHalfAdder } from '../../src/wireworld/gallery.js';
import { WireStepper, HEAD } from '../../src/wireworld/circuit.js';
import { seededRandom } from '../../src/guide/automata.js';

/**
 * Drives `inputs` (cells, each where a wire starts, with a skew: how many generations after slot
 * time its pulses go in) with random slots, and checks every output against `f`, slot for slot,
 * at one latency per output; and that no input's first cell ever fires but when driven.
 */
function checkTruth(sketch, inputs, outputs, f, { runs = 30, slots = 14, seed = 3 } = {}) {
  const { circuit, states } = sketch.build();
  const at = (c) => {
    const i = circuit.cells.indexOf(sketch.index(...c));
    assert.ok(i >= 0, `(${c}) conducts`);
    return i;
  };
  const starts = inputs.map(({ cell }) => at(cell));
  const outs = outputs.map(at);
  const random = seededRandom(seed);
  const latency = outputs.map(() => null);
  for (let run = 0; run < runs; run++) {
    // The first runs drive each input alone, then all together; the rest at random
    const bits = inputs.map((_, j) => Array.from({ length: slots }, () => (run < inputs.length ? Number(j === run) : run === inputs.length ? 1 : Number(random() < 0.5))));
    const stepper = new WireStepper(circuit, states);
    const hits = outputs.map(() => []);
    for (let g = 0; g < slots * PERIOD + 150; g++) {
      const s = stepper.states;
      let driven = false;
      inputs.forEach(({ skew = 0 }, j) => {
        const i = (g - 20 - skew) / PERIOD;
        if (Number.isInteger(i) && i >= 0 && i < slots && bits[j][i]) {
          s[starts[j]] = HEAD;
          driven = true;
        }
      });
      if (driven) stepper.load(s);
      stepper.step();
      outs.forEach((o, k) => stepper.states[o] === HEAD && hits[k].push(g + 1));
      starts.forEach((st, j) => assert.notEqual(stepper.states[st], HEAD, `a pulse ran back up input ${j} (run ${run}, generation ${g + 1})`));
    }
    outputs.forEach((_, k) => {
      const want = [];
      for (let i = 0; i < slots; i++) if (f(...bits.map((b) => b[i]))[k]) want.push(20 + i * PERIOD);
      if (latency[k] === null && want.length && hits[k].length) latency[k] = hits[k][0] - want[0];
      assert.deepEqual(hits[k], want.map((t) => t + latency[k]), `output ${k}, run ${run}`);
    });
  }
  return latency;
}

/** A part with straight wires 12 cells long into its inputs and out of its output. */
function onBench(name) {
  const [w, d] = stencilSize(STENCILS[name]);
  const b = new Builder(w + 28, 1, d + 2);
  const ports = b.part(name, [13, 0, 1]);
  const inputs = Object.entries(ports.inputs).map(([, p]) => {
    const [x, y, z] = p.cell;
    b.sketch.path([[x - 12, y, z], [x - 1, y, z]]);
    return { cell: [x - 12, y, z], skew: p.at };
  });
  const [x, y, z] = ports.output.cell;
  b.sketch.path([[x + 1, y, z], [x + 12, y, z]]);
  return { sketch: b.sketch, inputs, output: [x + 12, y, z], ports };
}

test('each part gives its truth table at the lab\'s period, and its latency is its width', () => {
  for (const name of Object.keys(STENCILS)) {
    const { sketch, inputs, output, ports } = onBench(name);
    const [latency] = checkTruth(sketch, inputs, [output], (...bits) => [TRUTH[name](...bits)]);
    // 12 cells in, the part, 12 out: a pulse at one cell a generation, as a forward wire carries it
    assert.equal(latency, 24 + ports.output.cell[0] - ports.inputs.A.cell[0], name);
    assert.equal(ports.output.at, ports.output.cell[0] - ports.inputs.A.cell[0], `${name}: its latency is its width`);
  }
});

test('a forward wire keeps a pulse\'s lag, and each step along z adds one', () => {
  for (const [dz, lag, side, lift] of [[0, 0, 1, 0], [5, 0, 1, 0], [-4, 3, 1, 0], [0, 2, -1, 0], [3, 1, 1, 2], [-6, 0, 1, 2]]) {
    const b = new Builder(40, 3, 20);
    const from = [2, 0, 9];
    const to = [30, 0, 9 + dz];
    b.sketch.set(...from);
    b.sketch.set(...to);
    b.route(from, to, { lag, side, lift });
    assert.equal(pulseTime(b.sketch, from, to), 28 + lag, `dz ${dz}, lag ${lag}, lift ${lift}`);
  }
  assert.throws(() => forwardPath([0, 0, 0], [3, 0, 5]), RangeError, 'too short to change 5 rows');
});

test('a searched wire keeps a pulse\'s lag, passing two layers over a wire in its way', () => {
  const b = new Builder(40, 5, 20);
  const across = b.sketch.path([[15, 0, 1], [15, 0, 18]]);
  const from = [2, 0, 9];
  const to = [30, 0, 9];
  b.sketch.set(...from);
  b.sketch.set(...to);
  const cells = b.wire(from, to);
  assert.equal(pulseTime(b.sketch, from, to), 28, 'one cell along x a generation');
  assert.ok(cells.filter(([x]) => Math.abs(x - 15) <= 1).every(([, y]) => y >= 2), 'two layers clear of the wire it crosses');
  // A pulse sent along it never wakes the wire it crosses
  const { circuit, states } = b.sketch.build();
  const at = (c) => circuit.cells.indexOf(b.sketch.index(...c));
  states[at(from)] = HEAD;
  const stepper = new WireStepper(circuit, states);
  const crossed = across.map(at);
  let arrived = false;
  for (let g = 0; g < 40; g++) {
    stepper.step();
    arrived ||= stepper.states[at(to)] === HEAD;
    assert.ok(crossed.every((i) => stepper.states[i] !== HEAD), 'the crossed wire stays quiet');
  }
  assert.ok(arrived);
  // With no layer to pass over in, there is no way through
  const flat = new Builder(40, 1, 20);
  flat.sketch.path([[15, 0, 0], [15, 0, 19]]);
  flat.sketch.set(...from);
  flat.sketch.set(...to);
  assert.throws(() => flat.wire(from, to), /No clear forward wire/);
});

test('the builder refuses a wire that would touch another', () => {
  const b = new Builder(30, 1, 10);
  b.sketch.path([[0, 0, 4], [29, 0, 4]]);
  b.sketch.set(2, 0, 6);
  b.route([2, 0, 6], [20, 0, 6]); // two rows away: it doesn't touch
  b.sketch.set(2, 0, 8);
  assert.throws(() => b.route([2, 0, 8], [26, 0, 5]), /touches the conductor/); // ends beside the first
  assert.throws(() => b.route([2, 0, 8], [26, 0, 2]), /runs into a conductor|touches/); // crosses it
});

test('AND, from two AND-NOTs, and a half adder give their truth tables', () => {
  {
    const b = new Builder(52, 1, 20);
    const fork = [14, 0, 6];
    b.sketch.path([[2, 0, 6], fork]);
    const and = placeAnd(b, [16, 0, 6], fork);
    b.sketch.path([[2, 0, 14], [and.B[0] - 1, 0, 14]]);
    const out = [50, 0, and.output[2]];
    b.sketch.path([[and.output[0] + 1, 0, out[2]], out]);
    // B goes in 2 generations before A's first branch reaches the first gate
    const skew = pulseTime(b.sketch, [2, 0, 6], and.A1) - pulseTime(b.sketch, [2, 0, 14], and.B) - 2;
    checkTruth(b.sketch, [{ cell: [2, 0, 6] }, { cell: [2, 0, 14], skew }], [out], (a, c) => [a & c]);
  }
  {
    const b = new Builder(70, 3, 30);
    const ha = placeHalfAdder(b, [14, 0, 4]);
    b.sketch.path([[2, 0, 4], [13, 0, 4]]);
    b.sketch.path([[2, 0, 23], [13, 0, 23]]);
    const sum = [68, 0, ha.sum[2]];
    const carry = [68, 0, ha.carry[2]];
    b.sketch.path([[ha.sum[0] + 1, 0, sum[2]], sum]);
    b.sketch.path([[ha.carry[0] + 1, 0, carry[2]], carry]);
    const [s, c] = checkTruth(b.sketch, [{ cell: [2, 0, 4] }, { cell: [2, 0, 23] }], [sum, carry], (a, d) => [a ^ d, a & d]);
    // The carry leaves 4 generations behind the sum, past their x
    assert.equal((c - carry[0]) - (s - sum[0]), 4);
  }
});

test('a clock plays its pattern from its tap, at any phase, whatever row the tap is on', () => {
  const pattern = [1, 0, 1, 1, 0, 0];
  for (const [w, h, tapRow] of [[8, 14, 1], [11, 11, 5], [14, 8, 6]]) {
    for (const phase of [0, 7, 23]) {
      const b = new Builder(40, 1, 20);
      const c = clock(b, [1, 0, 1], { w, h, pattern, tapRow });
      b.sketch.path([[c.tap[0] + 1, 0, c.tap[2]], [38, 0, c.tap[2]]]);
      try {
        c.setPhase(phase);
      } catch {
        continue; // a phase with no home on this ring
      }
      const { circuit, states } = b.sketch.build();
      const tap = circuit.cells.indexOf(b.sketch.index(...c.tap));
      const stepper = new WireStepper(circuit, states);
      const hits = [];
      for (let g = 1; g <= 3 * c.period; g++) {
        stepper.step();
        if (stepper.states[tap] === HEAD && g > c.period) hits.push(g % c.period);
      }
      const want = pattern.flatMap((bit, i) => (bit ? [(phase + PERIOD * i) % c.period] : []));
      assert.deepEqual([...new Set(hits)].sort((p, q) => p - q), want.sort((p, q) => p - q), `${w}×${h}, tap row ${tapRow}, phase ${phase}`);
    }
  }
});

// What reaches each probe of a demo, run long enough to settle, as slot bits from `from`
function probeBits(demo, gens) {
  const { sketch, probes } = demo;
  const { circuit, states } = sketch.build();
  const all = { ...(probes.inputs ?? {}), ...probes.outputs };
  const at = Object.fromEntries(Object.entries(all).map(([k, c]) => [k, circuit.cells.indexOf(sketch.index(...c))]));
  const times = Object.fromEntries(Object.keys(all).map((k) => [k, new Set()]));
  const silent = (probes.silent ?? []).map((c) => circuit.cells.indexOf(sketch.index(...c)));
  const stepper = new WireStepper(circuit, states);
  for (let g = 1; g <= gens; g++) {
    stepper.step();
    for (const k in at) if (stepper.states[at[k]] === HEAD) times[k].add(g);
    for (const s of silent) assert.notEqual(stepper.states[s], HEAD, 'a pulse passed the wrong way');
  }
  return times;
}

// Checks that `out`'s pulses, from generation `start`, are f of the inputs' slots, at one latency
function checkSlots(times, inputs, skews, out, f, start, slots) {
  const first = Math.min(...[...times[inputs[0]]].filter((t) => t >= start));
  const bitAt = (k, i) => Number(times[k].has(first + i * PERIOD + (skews[k] ?? 0)));
  const want = [];
  for (let i = 0; i < slots; i++) want.push(f(...inputs.map((k) => bitAt(k, i))));
  for (let latency = 1; latency < 400; latency++) {
    if (want.every((bit, i) => Number(times[out].has(first + i * PERIOD + latency)) === bit)) return latency;
  }
  return assert.fail(`${out} never matches ${want.join('')}`);
}

test('every gallery circuit does what its note says, driven by its clocks', () => {
  const byId = Object.fromEntries(GALLERY.map((g) => [g.id, g]));
  {
    const t = probeBits(byId.clock.demo(), 300);
    const hits = [...t.out].filter((g) => g > 100);
    assert.ok(hits.length > 20 && hits.every((g, i) => i === 0 || g - hits[i - 1] === 6), 'a pulse every 6 generations');
  }
  {
    const t = probeBits(byId.diode.demo(), 400);
    checkSlots(t, ['A'], {}, 'out', (a) => a, 200, 16);
  }
  for (const [id, f] of [['or', (a, b) => a | b], ['xor', (a, b) => a ^ b], ['andnot', (a, b) => a & (1 - b)], ['and', (a, b) => a & b]]) {
    const { probes } = byId[id].demo();
    const t = probeBits(byId[id].demo(), 400);
    checkSlots(t, ['A', 'B'], probes.skews ?? {}, 'out', f, 200, 16);
  }
  {
    const t = probeBits(byId['half-adder'].demo(), 400);
    checkSlots(t, ['A', 'B'], {}, 'sum', (a, b) => a ^ b, 200, 16);
    checkSlots(t, ['A', 'B'], {}, 'carry', (a, b) => a & b, 200, 16);
  }
  {
    const { probes } = byId['full-adder'].demo();
    const t = probeBits(byId['full-adder'].demo(), 600);
    checkSlots(t, ['A', 'B', 'C'], probes.skews, 'sum', (a, b, c) => a ^ b ^ c, 300, 24);
    checkSlots(t, ['A', 'B', 'C'], probes.skews, 'carry', (a, b, c) => Number(a + b + c >= 2), 300, 24);
  }
  {
    // Set at slot 0, reset at slot 16, of 24: the loop's 48-generation laps read 1, 1, 0
    const t = probeBits(byId.memory.demo(), 1100);
    const set = [...t.set].filter((g) => g > 300)[0];
    const laps = [0, 1, 2, 3, 4, 5].map((lap) => [...t.out].some((g) => g > set + 48 * lap && g <= set + 48 * (lap + 1)));
    assert.deepEqual(laps, [true, true, false, true, true, false]);
  }
});
