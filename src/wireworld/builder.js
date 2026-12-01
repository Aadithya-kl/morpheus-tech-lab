// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's circuit builder (#237, #238): parts placed in a box and joined by wires whose
// timing is exact. No DOM, no `state`, so Node runs it, and scripts/ and the gallery share it.
//
// Timing. A pulse moves one cell a generation, and in a wire it takes the shortest way through the
// wire's cells. A wire drawn forward, every step one cell along +x (straight on, or diagonally to
// change row or layer), therefore carries a pulse at one cell a generation along x, and so does
// every part (parts.js): their latencies equal their widths. So each signal has a lag, the
// generation a pulse is at a cell less the cell's x, which forward wires and parts keep. Two inputs
// that must arrive together need equal lags; AND-NOT's B needs a lag 2 less than its A.
//
// A step that doesn't move along x adds 1 to the lag. route() adds lag with such steps along z,
// each between two diagonal ones, never at a right angle: a right-angled corner is cut short,
// since its two neighbours touch. Every wire it draws touches nothing but itself and its two ends,
// or it throws, saying where.

import { Sketch } from './sketch.js';
import { placePart, PERIOD } from './parts.js';
import { Circuit, WireStepper, EMPTY, WIRE, HEAD, TAIL, OFFSETS } from './circuit.js';

export { PERIOD };

export class Builder {
  constructor(width, height, depth) {
    this.sketch = new Sketch(width, height, depth);
  }

  /** Places a part (parts.js) with its stencil's corner at `at`; returns its ports. */
  part(name, at, options) {
    return placePart(this.sketch, name, at, options);
  }

  /**
   * A forward wire in layer y from cell `from` to cell `to` (both already conducting, or about to:
   * a port, or the end of another wire), drawn between them, with `lag` extra generations.
   * @param {number[]} from - [x, y, z]
   * @param {number[]} to - [x, y, z], further along +x, in the same layer
   * @param {{lag?: number, side?: number, branch?: boolean}} [options] - side: which way along z
   *   a lag turns when the wire ends on the row it starts on, +1 or -1; branch: `from` is a cell
   *   of a wire that goes on, and this wire forks from it, turning at once, its first cell
   *   touching the other wire's first two after the fork; lift: rises that many layers to change
   *   row, passing over other wires, and comes back down
   * @returns {number[][]} the cells drawn
   */
  route(from, to, { lag = 0, side = 1, branch = false, lift = 0 } = {}) {
    const cells = forwardPath(from, to, lag, side, branch, lift);
    this.draw(cells, from, to, branch ? 2 : 0);
    return cells;
  }

  /**
   * A wire through waypoints, each leg a route() with its own options; the waypoints become wire.
   * @param {number[][]} points - the first already conducts, as for route()
   * @param {object[]} [legs] - each leg's options, in order
   */
  via(points, legs = []) {
    for (let i = 1; i < points.length; i++) {
      this.route(points[i - 1], points[i], legs[i - 1] ?? {});
      if (i < points.length - 1) this.sketch.set(...points[i], WIRE);
    }
  }

  /**
   * Draws `cells`, a path whose first cell touches `from` and last touches `to`, checking that
   * no cell touches any other conductor: anything but its neighbours on the path and the two ends.
   */
  draw(cells, from, to, fork = 0) {
    const { sketch } = this;
    const key = ([x, y, z]) => `${x},${y},${z}`;
    const own = new Set(cells.map(key));
    if (from) own.add(key(from));
    if (to) own.add(key(to));
    cells.forEach((cell, i) => {
      if (!sketch.inBox(...cell)) throw new RangeError(`A wire leaves the box at (${cell.join(', ')}).`);
      if (sketch.get(...cell) !== EMPTY) throw new Error(`A wire runs into a conductor at (${cell.join(', ')}).`);
      const allowed = new Set([i > 0 ? cells[i - 1] : from, i < cells.length - 1 ? cells[i + 1] : to].filter(Boolean).map(key));
      for (const [dx, dy, dz] of OFFSETS) {
        const n = [cell[0] + dx, cell[1] + dy, cell[2] + dz];
        const k = key(n);
        if (allowed.has(k) || !sketch.inBox(...n) || sketch.get(...n) === EMPTY) continue;
        // A branch's first cell touches the wire it forks from, just past the fork
        if (i === 0 && fork && from && Math.max(...n.map((c, a) => Math.abs(c - from[a]))) <= fork) continue;
        if (own.has(k)) throw new Error(`A wire touches itself at (${cell.join(', ')}).`);
        throw new Error(`A wire at (${cell.join(', ')}) touches the conductor at (${n.join(', ')}).`);
      }
    });
    for (const cell of cells) sketch.set(...cell, WIRE);
  }
}

/**
 * A clock that plays a pattern: a ring of wire in layer y, `w` cells along x and `h` along z, its
 * corner at (x, y, z), with a tap leaving its right side along +x at row z + tapRow. Electrons go
 * round it along +x on its top side, so its period is its cells less its 4 cut corners, which must
 * be `pattern.length` slots: w + h = 3 × pattern.length + 4. setPhase(p) puts electrons on it so
 * that the tap, the first cell outside the ring, carries a pulse at generations p + PERIOD × i,
 * round after round, for each slot i whose pattern bit is 1.
 * @returns {{tap: number[], period: number, setPhase: (phase: number) => void}} tap: the tap's
 *   first cell, outside the ring, where a wire starts
 */
export function clock(builder, [x, y, z], { w, h, pattern, tapRow = 1 }) {
  const period = pattern.length * PERIOD;
  if (w + h !== 3 * pattern.length + 4) throw new RangeError(`A ring of ${pattern.length} slots needs w + h = ${3 * pattern.length + 4}, not ${w + h}.`);
  if (w < 4 || h < 4 || tapRow < 1 || tapRow > h - 2) throw new RangeError('A clock is at least 4 × 4, its tap off its corners.');
  const { sketch } = builder;
  // The ring's cells in the order an electron passes them
  const ring = [];
  for (let i = 0; i < w; i++) ring.push([x + i, y, z]);
  for (let i = 1; i < h; i++) ring.push([x + w - 1, y, z + i]);
  for (let i = w - 2; i >= 0; i--) ring.push([x + i, y, z + h - 1]);
  for (let i = h - 2; i >= 1; i--) ring.push([x, y, z + i]);
  builder.draw(ring.slice(1, -1), ring[0], ring[ring.length - 1]);
  sketch.set(...ring[0]);
  sketch.set(...ring[ring.length - 1]);
  const tap = [x + w, y, z + tapRow];
  sketch.set(...tap);
  // For each place a head could start (its tail on the cell before), when the tap first fires,
  // measured by running a lone electron on the ring and its tap. A place is kept only if the ring
  // then carries that one electron and nothing else round a whole period: next to a corner, or to
  // the tap, a head can wake a cell behind it and send a second electron back
  const cells = [...ring, tap];
  const place = (c) => c[0] + sketch.width * (c[1] + sketch.height * c[2]);
  const order = cells.map((c, i) => [place(c), i]).sort((a, b) => a[0] - b[0]);
  const circuit = new Circuit({ width: sketch.width, height: sketch.height, depth: sketch.depth, cells: Int32Array.from(order.map(([p]) => p)) });
  const indexOf = new Map(order.map(([, i], j) => [i, j]));
  const tapIndex = indexOf.get(ring.length);
  const reach = new Map();
  for (let k = 0; k < ring.length; k++) {
    const states = new Uint8Array(cells.length).fill(WIRE);
    states[indexOf.get(k)] = HEAD;
    states[indexOf.get((k + ring.length - 1) % ring.length)] = TAIL;
    const stepper = new WireStepper(circuit, states);
    let first = -1;
    let clean = true;
    for (let t = 1; t <= 2 * period; t++) {
      stepper.step();
      const heads = [...stepper.heads.subarray(0, stepper.nHeads)].filter((i) => i !== tapIndex);
      if (heads.length > 2) clean = false; // a cut corner fires two cells at once, never more
      if (first < 0 && stepper.states[tapIndex] === HEAD) first = t;
    }
    if (!clean || first < 0 || stepper.nHeads === 0) continue;
    const when = ((first % period) + period) % period;
    if (!reach.has(when)) reach.set(when, k);
  }
  const setPhase = (phase) => {
    for (const c of ring) sketch.set(...c, WIRE);
    pattern.forEach((bit, i) => {
      if (!bit) return;
      const want = (((phase + PERIOD * i) % period) + period) % period;
      const k = reach.get(want);
      if (k === undefined) throw new Error(`No home on the ring for a pulse at generation ${want} of ${period}.`);
      sketch.set(...ring[k], HEAD);
      sketch.set(...ring[(k + ring.length - 1) % ring.length], TAIL);
    });
  };
  return { tap, period, setPhase };
}

/**
 * The cells of a forward wire from `from` to `to`, exclusive, with `lag` steps along z that don't
 * advance x. Every other step moves one cell along +x: straight on, or diagonally to change row
 * (z) or layer (y). It goes straight, then changes layer, then turns toward the row it ends on
 * (with a lag: diagonally, `lag` steps along z, diagonally), then diagonally the rest of the way,
 * then straight. With `lift`, it rises that many layers first and comes back down before its end,
 * so it can pass over other wires while it changes row. A branch rises, changes layer or turns as
 * it leaves, to part from the wire it forks from.
 */
export function forwardPath([fx, fy, fz], [tx, ty, tz], lag = 0, side = 1, branch = false, lift = 0) {
  const n = tx - fx; // the steps along x, the last onto `to`
  const dz = tz - fz;
  const dy = ty - fy;
  if (!Number.isInteger(lag) || lag < 0) throw new RangeError(`A lag is a whole number of generations, not ${lag}.`);
  const s = Math.sign(dz) || Math.sign(side) || 1;
  // A lag turns once, through `lag` steps along z between two diagonals, moving lag + 2 rows toward
  // s; the rest of dz is done diagonally, either way. Moves are [dx, dy, dz]
  const turn = [];
  if (lag > 0) turn.push([1, 0, s], ...Array(lag).fill([0, 0, s]), [1, 0, s]);
  const rest = dz - (lag > 0 ? lag + 2 : 0) * s;
  for (let i = 0; i < Math.abs(rest); i++) turn.push([1, 0, Math.sign(rest)]);
  const layer = Array(Math.abs(dy)).fill([1, Math.sign(dy), 0]);
  if (branch && !turn.length && !lift && !dy) throw new RangeError('A branch turns, rises or changes layer as it leaves: it needs a row or layer to change, a lag or a lift.');
  const up = Array(lift).fill([1, 1, 0]);
  const down = Array(lift).fill([1, -1, 0]);
  const advancing = turn.filter(([mx]) => mx).length + 2 * lift + layer.length;
  const straight = n - advancing;
  if (straight < 1) throw new RangeError(`A wire from x ${fx} to x ${tx} is too short to change ${Math.abs(dz)} rows${dy ? ` and ${Math.abs(dy)} layers` : ''} with a lag of ${lag}${lift ? ` and a lift of ${lift}` : ''}.`);
  const run = Array(straight - 1).fill([1, 0, 0]);
  // The wire leaves its start along +x and arrives along +x, but a branch, which leaves the wire
  // it forks from at once
  let all;
  if (branch) all = [...up, ...layer, ...turn, ...run, ...down, [1, 0, 0]];
  else if (lift) all = [...up, ...layer, ...run, ...turn, ...down, [1, 0, 0]];
  else all = [...run, ...layer, ...turn, [1, 0, 0]];
  const cells = [];
  let x = fx, y = fy, z = fz;
  for (const [mx, my, mz] of all.slice(0, -1)) {
    x += mx;
    y += my;
    z += mz;
    cells.push([x, y, z]);
  }
  if (x + 1 !== tx || y !== ty || z !== tz) throw new Error(`A wire missed its end: it reached (${x}, ${y}, ${z}) for (${tx}, ${ty}, ${tz}).`);
  return cells;
}

/**
 * The cells of a wire through `points`, each to the next one cell at a time (straight, or
 * diagonally until it lines up), the first and last points left out: for wires that don't go
 * forward, such as one that runs back along -x. Draw it with Builder.draw(), and time it with
 * pulseTime(): it isn't timed by lag.
 */
export function pathCells(points) {
  const cells = [];
  let [x, y, z] = points[0];
  for (const [tx, ty, tz] of points.slice(1)) {
    while (x !== tx || y !== ty || z !== tz) {
      x += Math.sign(tx - x);
      y += Math.sign(ty - y);
      z += Math.sign(tz - z);
      cells.push([x, y, z]);
    }
  }
  cells.pop();
  return cells;
}

/** The generations a pulse takes through conductors from cell `a` to cell `b`, or Infinity. */
export function pulseTime(sketch, a, b) {
  const key = (c) => sketch.index(...c);
  const target = key(b);
  let frontier = [a];
  const seen = new Set([key(a)]);
  for (let t = 0; frontier.length; t++) {
    if (seen.has(target)) return t;
    const next = [];
    for (const [x, y, z] of frontier) {
      for (const [dx, dy, dz] of OFFSETS) {
        const n = [x + dx, y + dy, z + dz];
        if (!sketch.inBox(...n) || sketch.get(...n) === EMPTY) continue;
        const k = key(n);
        if (seen.has(k)) continue;
        seen.add(k);
        next.push(n);
      }
    }
    frontier = next;
    if (seen.has(target)) return t + 1;
  }
  return Infinity;
}
