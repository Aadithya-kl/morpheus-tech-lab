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
   * A forward wire from `from` to `to` found by search (findWire()): it changes row and layer
   * where it must, to go round, over or under what is already drawn, and keeps a pulse's lag.
   * @param {number[]} from - [x, y, z], already conducting, as for route()
   * @param {number[]} to - [x, y, z], further along +x, any row and layer
   * @param {{branch?: boolean, early?: boolean, margin?: number}} [options] - as for findWire()
   * @returns {number[][]} the cells drawn
   */
  wire(from, to, options = {}) {
    const cells = findWire(this.sketch, from, to, options);
    this.draw(cells, from, to, options.branch ? 2 : 0);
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

// A step's direction, as (dy + 1) * 3 + (dz + 1); 4 is straight on along +x
const STRAIGHT = 4;
const BEND = 2; // what a change of direction costs, against 1 for each row or layer a step changes

/**
 * A forward wire found by search: the cells from `from` to `to`, exclusive, each one cell further
 * along +x than the last and at most one row and one layer aside, so that it keeps a pulse's lag
 * as route() does. Each cell is empty, and clear of every conductor but its neighbours on the
 * wire and its two ends: so it passes another wire two layers or two rows away, never closer. It
 * leaves `from` and arrives at `to` straight along +x, but a branch, which leaves the wire it
 * forks from aside at once, its first cell touching that wire's first two past the fork. Of all
 * such wires it takes one with the fewest rows and layers changed and bends made, so it runs
 * straight where it can; it turns as late as it can, or as early, with `early`.
 * @param {import('./sketch.js').Sketch} sketch
 * @param {number[]} from - [x, y, z]
 * @param {number[]} to - [x, y, z], at least 2 further along +x
 * @param {{branch?: boolean, early?: boolean, margin?: number}} [options] - margin: how far
 *   beyond the rows and layers of its ends the wire may stray to go round something
 * @returns {number[][]} the cells
 */
export function findWire(sketch, from, to, { branch = false, early = false, margin = 8 } = {}) {
  const [fx, fy, fz] = from;
  const [tx, ty, tz] = to;
  const n = tx - fx - 1; // the wire's cells, at x = fx + 1 .. tx - 1
  if (n < 1 || Math.abs(ty - fy) > n + 1 || Math.abs(tz - fz) > n + 1) {
    throw new RangeError(`No forward wire fits from (${from.join(', ')}) to (${to.join(', ')}).`);
  }
  const y0 = Math.max(0, Math.min(fy, ty) - margin);
  const y1 = Math.min(sketch.height - 1, Math.max(fy, ty) + margin);
  const z0 = Math.max(0, Math.min(fz, tz) - margin);
  const z1 = Math.min(sketch.depth - 1, Math.max(fz, tz) + margin);
  const H = y1 - y0 + 1;
  const D = z1 - z0 + 1;
  const plane = H * D;
  const states = plane * 9;
  const far = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
  // Whether the wire's i-th cell may be at (y, z): empty, and touching no conductor but its ends
  const clear = (i, y, z) => {
    const x = fx + 1 + i;
    if (sketch.get(x, y, z) !== EMPTY) return false;
    for (const [dx, dy, dz] of OFFSETS) {
      const c = [x + dx, y + dy, z + dz];
      if (!sketch.inBox(...c) || sketch.get(...c) === EMPTY) continue;
      if (i === 0 && far(c, from) <= (branch ? 2 : 0)) continue;
      if (i === n - 1 && far(c, to) === 0) continue;
      return false;
    }
    return true;
  };
  // Cheapest ways to each (y, z, direction), a column at a time, with the way back
  let cost = new Float64Array(states).fill(Infinity);
  let next = new Float64Array(states);
  const back = [];
  const s = (y, z, d) => ((y - y0) * D + (z - z0)) * 9 + d;
  const tie = (i) => 1e-6 * (early ? i : n - i);
  if (branch) {
    for (let d = 0; d < 9; d++) {
      if (d === STRAIGHT) continue;
      const y = fy + Math.floor(d / 3) - 1;
      const z = fz + (d % 3) - 1;
      if (y >= y0 && y <= y1 && z >= z0 && z <= z1 && clear(0, y, z)) cost[s(y, z, d)] = Math.abs(y - fy) + Math.abs(z - fz);
    }
  } else if (fy >= y0 && fz >= z0 && clear(0, fy, fz)) cost[s(fy, fz, STRAIGHT)] = 0;
  back.push(null);
  for (let i = 1; i < n; i++) {
    next.fill(Infinity);
    const from_ = new Int32Array(states).fill(-1);
    const left = n - 1 - i; // steps after this one
    const ok = new Int8Array(plane); // 0 unknown, 1 clear, -1 not
    for (let k = 0; k < states; k++) {
      const c0 = cost[k];
      if (c0 === Infinity) continue;
      const d0 = k % 9;
      const cell = (k - d0) / 9;
      const y = y0 + Math.floor(cell / D);
      const z = z0 + (cell % D);
      for (let d = 0; d < 9; d++) {
        const ny = y + Math.floor(d / 3) - 1;
        const nz = z + (d % 3) - 1;
        if (ny < y0 || ny > y1 || nz < z0 || nz > z1) continue;
        if (Math.abs(ty - ny) > left || Math.abs(tz - nz) > left) continue;
        const p = (ny - y0) * D + (nz - z0);
        if (!ok[p]) ok[p] = clear(i, ny, nz) ? 1 : -1;
        if (ok[p] < 0) continue;
        const turn = Math.abs(ny - y) + Math.abs(nz - z);
        const c = c0 + (turn ? turn + tie(i) : 0) + (d !== d0 ? BEND : 0);
        const j = p * 9 + d;
        if (c < next[j]) {
          next[j] = c;
          from_[j] = k;
        }
      }
    }
    back.push(from_);
    [cost, next] = [next, cost];
  }
  // It arrives at `to` straight on, from the cell just before it
  let best = -1;
  let bestCost = Infinity;
  if (ty >= y0 && tz >= z0) {
    for (let d = 0; d < 9; d++) {
      const k = s(ty, tz, d);
      const c = cost[k] + (d !== STRAIGHT ? BEND : 0);
      if (c < bestCost) {
        bestCost = c;
        best = k;
      }
    }
  }
  if (best < 0 || bestCost === Infinity) {
    throw new Error(`No clear forward wire from (${from.join(', ')}) to (${to.join(', ')}).`);
  }
  const cells = [];
  for (let i = n - 1, k = best; i >= 0; i--) {
    const cell = Math.floor(k / 9);
    cells.push([fx + 1 + i, y0 + Math.floor(cell / D), z0 + (cell % D)]);
    if (i > 0) k = back[i][k];
  }
  return cells.reverse();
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
