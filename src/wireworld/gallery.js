// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's gallery (#237): each part of a computer as a small circuit you can watch, driven
// by clocks that play its inputs' patterns so that every case comes round. Built with builder.js
// from the parts in parts.js. No DOM, no `state`: the tests run each one and check what reaches
// its output against its truth table, slot by slot.
//
// Each demo returns its sketch and its probes: the cells where its inputs reach the part, with the
// lag each input needs (AND-NOT's B comes 2 generations before A), and its outputs.

import { Builder, clock, pulseTime, PERIOD } from './builder.js';
import { rule30Machine } from './rule30machine.js';

// Patterns that bring every case round: A and B over 4 slots, three inputs over 8
const A4 = [1, 1, 0, 0];
const B4 = [1, 0, 1, 0];
const A8 = [1, 1, 1, 1, 0, 0, 0, 0];
const B8 = [1, 1, 0, 0, 1, 1, 0, 0];
const C8 = [1, 0, 1, 0, 1, 0, 1, 0];

/**
 * Sets each clock's phase so that slot 0 of its pattern reaches its port at generation `base` plus
 * the port's skew, every clock to the same slots.
 * @param {Builder} b
 * @param {{clock: object, port: number[], skew?: number}[]} feeds
 */
function phase(b, feeds, from = 60) {
  const times = feeds.map(({ clock: c, port }) => pulseTime(b.sketch, c.tap, port));
  if (!times.every(Number.isFinite)) throw new Error('A clock is not joined to its port.');
  // A ring has no home for a head at a few phases, beside its corners: try later bases until every
  // clock has its homes
  for (let base = from; base < from + 2 * PERIOD * 8; base++) {
    try {
      feeds.forEach(({ clock: c, skew = 0 }, i) => c.setPhase(base + skew - times[i]));
      return base;
    } catch {
      // the next base
    }
  }
  throw new Error('The clocks have no phase in common.');
}

/** A wire from a cell on to the box's right side, x = right. */
function outWire(b, [x, y, z], right) {
  b.sketch.path([[x + 1, y, z], [right, y, z]]);
  return [right, y, z];
}

function diodeDemo() {
  const b = new Builder(44, 1, 20);
  // Forward: a clock's pulses pass through the diode, left to right
  const c1 = clock(b, [1, 0, 1], { w: 8, h: 8, pattern: A4 });
  const d1 = b.part('diode', [20, 0, 3]);
  b.route(c1.tap, d1.inputs.A.cell);
  const out1 = outWire(b, d1.output.cell, 42);
  // Backward: the same clock's pattern runs right to left into a diode's output, and stops there
  const c2 = clock(b, [35, 0, 11], { w: 8, h: 8, pattern: A4, tapRow: 2 });
  const d2 = b.part('diode', [20, 0, 12]);
  b.sketch.path([[34, 0, 13], [d2.output.cell[0] + 1, 0, 13]]); // from the clock's left side, along -x
  b.sketch.set(34, 0, 13);
  const end2 = [2, 0, 13];
  b.sketch.path([[d2.inputs.A.cell[0] - 1, 0, 13], end2]);
  phase(b, [{ clock: c1, port: d1.inputs.A.cell }]);
  phase(b, [{ clock: c2, port: [34, 0, 13] }], 0);
  return { sketch: b.sketch, probes: { inputs: { A: d1.inputs.A.cell }, outputs: { out: out1 }, silent: [end2] } };
}

/** Two clocks into a two-input part, its output to the right. */
function gateDemo(name) {
  const b = new Builder(46, 1, 24);
  const ca = clock(b, [1, 0, 1], { w: 8, h: 8, pattern: A4 });
  const cb = clock(b, [1, 0, 14], { w: 8, h: 8, pattern: B4 });
  const g = b.part(name, [24, 0, 7]);
  b.route(ca.tap, g.inputs.A.cell);
  b.route(cb.tap, g.inputs.B.cell);
  const out = outWire(b, g.output.cell, 44);
  const skew = name === 'andnot' ? -2 : 0;
  phase(b, [{ clock: ca, port: g.inputs.A.cell }, { clock: cb, port: g.inputs.B.cell, skew }]);
  return { sketch: b.sketch, probes: { inputs: { A: g.inputs.A.cell, B: g.inputs.B.cell }, skews: { B: skew }, outputs: { out } } };
}

/**
 * AND, from two AND-NOTs: A AND NOT (A AND NOT B). The first gives X = A AND NOT B; A, 2
 * generations later than X, passes the second unless X stops it.
 * @returns {{A1: number[], B: number[], output: number[]}} A1, where A's first branch reaches the
 *   first gate, and B, where B must arrive 2 generations before it; and the output
 */
export function placeAnd(b, [x, y, z], fork) {
  const g1 = b.part('andnot', [x + 8, y, z + 4]);
  const g2 = b.part('andnot', [x + 18, y, z]);
  b.route(g1.output.cell, g2.inputs.B.cell);
  // A forks at `fork`, a cell on row z left of x: on to the second gate 2 generations late, and
  // down to the first
  b.route(fork, g2.inputs.A.cell, { lag: 2, side: -1 });
  b.route(fork, g1.inputs.A.cell, { branch: true });
  return { A1: g1.inputs.A.cell, B: g1.inputs.B.cell, output: g2.output.cell };
}

function andDemo() {
  const b = new Builder(52, 1, 24);
  const ca = clock(b, [1, 0, 1], { w: 8, h: 8, pattern: A4 });
  const cb = clock(b, [1, 0, 14], { w: 8, h: 8, pattern: B4 });
  const fork = [14, 0, 6];
  b.route(ca.tap, fork);
  b.sketch.set(...fork);
  const and = placeAnd(b, [16, 0, 6], fork);
  b.route(cb.tap, and.B);
  const out = outWire(b, and.output, 50);
  const skew = pulseTime(b.sketch, fork, and.A1) - 2; // B, 2 generations before A's first branch reaches the first gate
  phase(b, [{ clock: ca, port: fork }, { clock: cb, port: and.B, skew }]);
  return { sketch: b.sketch, probes: { inputs: { A: fork, B: and.B }, skews: { B: skew }, outputs: { out } } };
}

/**
 * A half adder: XOR gives the sum, AND the carry. A enters at (x, y, z) and B at (x, y, z + 19),
 * both going along +x, with equal lags. Each forks: A to the XOR and, 2 generations later, to the
 * AND, so B reaches the AND 2 generations before it; B to the AND and, lifted two layers over A's
 * branch, to the XOR. The sum leaves with the inputs' lag, the carry with 4 more.
 * @returns {{A: number[], B: number[], sum: number[], carry: number[]}} the entries and outputs
 */
export function placeHalfAdder(b, [x, y, z]) {
  const A = [x, y, z];
  const B = [x, y, z + 19];
  b.sketch.set(...A);
  b.sketch.set(...B);
  const xor = b.part('xor', [x + 29, y, z]);
  const fork = [x + 17, y, z + 12];
  b.route(A, xor.inputs.A.cell);
  b.route(A, fork, { branch: true, lag: 2 });
  b.sketch.set(...fork);
  const and = placeAnd(b, [x + 19, y, z + 12], fork);
  b.route(B, and.B);
  b.route(B, xor.inputs.B.cell, { branch: true, lift: 2 });
  return { A, B, sum: xor.output.cell, carry: and.output };
}

function halfAdderDemo() {
  const b = new Builder(70, 3, 34);
  const ca = clock(b, [1, 0, 1], { w: 8, h: 8, pattern: A4 });
  const cb = clock(b, [1, 0, 22], { w: 8, h: 8, pattern: B4 });
  const ha = placeHalfAdder(b, [14, 0, 4]);
  b.route(ca.tap, ha.A);
  b.route(cb.tap, ha.B);
  const sum = outWire(b, ha.sum, 68);
  const carry = outWire(b, ha.carry, 68);
  phase(b, [{ clock: ca, port: ha.A }, { clock: cb, port: ha.B }]);
  return { sketch: b.sketch, probes: { inputs: { A: ha.A, B: ha.B }, outputs: { sum, carry } } };
}

/**
 * A full adder: two half adders and an OR. The first adds A and B; the second adds their sum and
 * the carry in, which must reach it level with that sum; either carry is the carry out. Both
 * carries leave their half adders 4 generations late, so they reach the OR level. The first
 * carry crosses the first sum, then the second, lifted over each. A enters at (x, y, z) and B at
 * (x, y, z + 19), with equal lags, and the carry in at (x + 46, y, z + 22), with that lag too; the
 * sum leaves at (x + 83, y, z + 6) with the inputs' lag, the carry at (x + 102, y, z + 13) with
 * 4 more. It takes layers y to y + 2, and rows z to z + 23.
 * @returns {{A: number[], B: number[], C: number[], sum: number[], carry: number[]}} the
 *   entries, C the carry in, and the outputs
 */
export function placeFullAdder(b, [x, y, z]) {
  const ha1 = placeHalfAdder(b, [x, y, z]);
  const ha2 = placeHalfAdder(b, [x + 46, y, z + 3]);
  b.route(ha1.sum, ha2.A);
  const or = b.part('or', [x + 94, y, z + 11]);
  b.route(ha2.carry, or.inputs.B.cell);
  // The first carry: up over the first sum's wire to row z + 1, along above the second half
  // adder, and down over the second sum's wire into the OR
  b.via([ha1.carry, [x + 62, y, z + 1], or.inputs.A.cell], [{ lift: 2 }, { lift: 2 }]);
  return { A: ha1.A, B: ha1.B, C: ha2.B, sum: ha2.sum, carry: or.output.cell };
}

function fullAdderDemo() {
  const b = new Builder(134, 3, 50);
  const ca = clock(b, [1, 0, 1], { w: 14, h: 14, pattern: A8 });
  const cb = clock(b, [1, 0, 17], { w: 14, h: 14, pattern: B8 });
  const cc = clock(b, [1, 0, 33], { w: 14, h: 14, pattern: C8 });
  const fa = placeFullAdder(b, [22, 0, 4]);
  b.route(ca.tap, fa.A);
  b.route(cb.tap, fa.B);
  b.route(cc.tap, fa.C);
  const sum = outWire(b, fa.sum, 132);
  const carry = outWire(b, fa.carry, 132);
  // The carry in reaches the second half adder level with the first sum: as far behind A as the
  // half adders are apart
  phase(b, [{ clock: ca, port: fa.A }, { clock: cb, port: fa.B }, { clock: cc, port: fa.C, skew: fa.C[0] - fa.A[0] }]);
  return { sketch: b.sketch, probes: { inputs: { A: fa.A, B: fa.B, C: fa.C }, skews: { C: fa.C[0] - fa.A[0] }, outputs: { sum, carry } } };
}

/**
 * A memory cell: a loop that keeps a pulse going round, once every 48 generations. Set merges a
 * pulse into it through an OR; Reset, 2 generations ahead of the pulse, stops it at an AND-NOT; a
 * tap after the AND-NOT reads it. The demo sets it, leaves it for two whole laps, the second from
 * memory alone, and resets it for one.
 */
function memoryDemo() {
  const b = new Builder(104, 1, 40);
  const s = b.sketch;
  const pattern = (slot) => Array.from({ length: 24 }, (_, i) => (i === slot ? 1 : 0));
  const cs = clock(b, [1, 0, 1], { w: 60, h: 16, pattern: pattern(0), tapRow: 14 });
  const cr = clock(b, [1, 0, 21], { w: 60, h: 16, pattern: pattern(16) });
  const x0 = 72, z0 = 12;
  const or = b.part('or', [x0, 0, z0]);
  const an = b.part('andnot', [x0 + 10, 0, z0 + 2]);
  b.route(or.output.cell, an.inputs.A.cell);
  const [ox, , oz] = an.output.cell;
  s.set(ox + 1, 0, oz);
  // The tap reads the loop, on to the right; the loop goes back above, into OR's A, 48 generations round
  const out = [102, 0, oz];
  s.path([[ox + 2, 0, oz], out]);
  s.path([[ox + 2, 0, oz - 1], [ox + 3, 0, oz - 2], [ox + 3, 0, z0 - 3], [ox + 2, 0, z0 - 4], [x0 - 1, 0, z0 - 4],
    [x0 - 2, 0, z0 - 3], [x0 - 2, 0, z0 - 2], [x0 - 1, 0, z0 - 1]]);
  b.route(cs.tap, or.inputs.B.cell);
  b.route(cr.tap, an.inputs.B.cell);
  // Reset reaches the AND-NOT 2 generations before the pulse set 16 slots earlier comes round to it
  phase(b, [{ clock: cs, port: or.inputs.B.cell }, { clock: cr, port: an.inputs.B.cell, skew: an.inputs.A.cell[0] - or.inputs.B.cell[0] - 2 }]);
  return { sketch: s, probes: { inputs: { set: or.inputs.B.cell, reset: an.inputs.B.cell }, outputs: { out } } };
}

function clockDemo() {
  const b = new Builder(30, 1, 12);
  const c = clock(b, [1, 0, 1], { w: 5, h: 5, pattern: [1, 1] });
  const out = outWire(b, c.tap, 28);
  phase(b, [{ clock: c, port: c.tap }], 0);
  return { sketch: b.sketch, probes: { outputs: { out } } };
}

/**
 * The gallery's circuits, in the order the Circuit popover lists them, after Crossing. Each one's
 * demo() gives its sketch and its probes, for the tests; build() its sketch, as every example's does.
 */
export const GALLERY = [
  {
    id: 'clock',
    name: 'Clock',
    note: 'A ring of wire with one electron going round it sends a pulse down its tap each time round: here every 6 generations, the period every circuit in the gallery keeps.',
    demo: clockDemo,
  },
  {
    id: 'diode',
    name: 'Diode',
    note: 'Pulses pass a diode left to right (top), but those coming the other way stop at it (bottom): where the wire narrows to a corner, a pulse from the right meets cells that can\'t pass it on.',
    demo: diodeDemo,
  },
  {
    id: 'or',
    name: 'OR',
    note: 'Two clocks play 1100 and 1010 into OR, which sends out 1110: a pulse when either input, or both, has one. The blob after the merge stops each input\'s pulse from running back up the other.',
    demo: () => gateDemo('or'),
  },
  {
    id: 'xor',
    name: 'XOR',
    note: 'Two clocks play 1100 and 1010 into XOR, which sends out 0110: a pulse when exactly one input has one. Two pulses that arrive together meet in the ring and cancel.',
    demo: () => gateDemo('xor'),
  },
  {
    id: 'andnot',
    name: 'AND-NOT',
    note: 'A AND NOT B: A (1100) passes unless B (1010) came 2 generations before it, so out comes 0100. B reaches A\'s path as three heads at once, too many to wake a wire, and leaves that cell resting as A arrives.',
    demo: () => gateDemo('andnot'),
  },
  {
    id: 'and',
    name: 'AND',
    note: 'AND from two AND-NOTs: A AND NOT (A AND NOT B). The first stops A where B has no pulse; what gets through stops A again in the second, 2 generations later. A (1100) and B (1010) give 1000.',
    demo: andDemo,
  },
  {
    id: 'half-adder',
    name: 'Half adder',
    note: 'Adds two bits: XOR gives the sum, AND the carry. A (1100) and B (1010) give sum 0110 and carry 1000. B\'s wire to the XOR rises two layers to cross A\'s wire to the AND.',
    demo: halfAdderDemo,
  },
  {
    id: 'full-adder',
    name: 'Full adder',
    note: 'Adds three bits, two and a carry in: two half adders and an OR. A, B and the carry in play 11110000, 11001100 and 10101010; the sum is 10010110 and the carry out 11101000. The first carry rises over both sums\' wires to reach the OR.',
    demo: fullAdderDemo,
  },
  {
    id: 'memory',
    name: 'Memory cell',
    note: 'One bit, kept as a pulse going round a loop every 48 generations, read by the tap on the right. Set merges a pulse in through an OR; Reset stops it at an AND-NOT. Here it is set, holds for two laps, the second from memory alone, and is reset for one.',
    demo: memoryDemo,
  },
  {
    id: 'rule30',
    name: 'Rule 30 machine',
    note: 'Sixty-one of Rule 30\'s cells, each an OR and an XOR computing left XOR (centre OR right), its state a stream of pulses round a loop: one lap is a generation. The middle cell starts at 1, from a magazine of pulses. Each cell\'s state also climbs over the machine into a meander beyond it, one block a cell. Seen from above, as the view starts, the blocks draw Rule 30\'s triangle, the first generation at the top and each new one coming in at the bottom. It holds 30 generations, as many as the triangle takes to reach the walls.',
    demo: () => {
      const m = rule30Machine();
      return { sketch: m.sketch, probes: { outputs: Object.fromEntries(m.outputs.map((c, i) => [`cell${i}`, c])) }, lap: m.lap, camera: m.camera, wire: 0.35 };
    },
  },
].map((entry) => ({ ...entry, build: () => entry.demo().sketch, view: () => entry.demo() }));

export { A4, B4, A8, B8, C8, PERIOD };
