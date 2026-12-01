// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's circuit (#220): the cells of a box that conduct, and which of them touch.
//
// Wireworld has four states: empty, wire, electron head and electron tail. Each generation a head
// becomes a tail, a tail becomes wire, and a wire becomes a head if 1 or 2 of its neighbours are
// heads. The lab's 3D rule counts all 26 neighbours: the 6 faces, 12 edges and 8 corners. In one
// layer with empty layers above and below, those are exactly 2D Wireworld's 8, so a 2D circuit
// runs unchanged in any layer.
//
// An empty cell stays empty forever, so a circuit is fixed once it is drawn: only its conductors'
// states change. A Circuit keeps those cells in a list, sorted by their place in the box, and for
// each one the conductors among its 26 neighbours, so a step never looks at empty space. The box
// has walls: nothing lies beyond it, and nothing wraps.
//
// A cell (x, y, z) sits at place x + width * (y + height * z); y is up, so a layer is a y plane.
// No DOM and no `state`, so Node runs it.

/** The four states, as a cell's byte. */
export const EMPTY = 0;
export const WIRE = 1;
export const HEAD = 2;
export const TAIL = 3;
export const STATE_NAMES = ['empty', 'wire', 'head', 'tail'];

/** The largest side a box may have, in cells. */
export const MAX_SIDE = 1024;
/** The most conductors a circuit may have. */
export const MAX_CONDUCTORS = 4_000_000;
/** Past this many cells in its box, a circuit finds neighbours with a Map, not an array as big as the box. */
const DENSE_LOOKUP = 1 << 24;

/** The 26 neighbours' offsets, as [dx, dy, dz]. */
export const OFFSETS = (() => {
  const out = [];
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dx || dy || dz) out.push([dx, dy, dz]);
  }
  return Object.freeze(out);
})();

/** Checks a box's sides, throwing a RangeError that says what is wrong. */
export function checkBox(width, height, depth) {
  for (const [name, side] of [['width', width], ['height', height], ['depth', depth]]) {
    if (!Number.isInteger(side) || side < 1 || side > MAX_SIDE) {
      throw new RangeError(`A circuit's ${name} is a whole number of cells from 1 to ${MAX_SIDE}, not ${side}.`);
    }
  }
}

export class Circuit {
  /**
   * @param {object} options
   * @param {number} options.width - x, in cells
   * @param {number} options.height - y, the layers
   * @param {number} options.depth - z
   * @param {Int32Array} options.cells - the conductors' places, in increasing order, each once
   */
  constructor({ width, height, depth, cells }) {
    checkBox(width, height, depth);
    if (cells.length > MAX_CONDUCTORS) {
      throw new RangeError(`A circuit holds at most ${MAX_CONDUCTORS.toLocaleString('en')} conductors, not ${cells.length.toLocaleString('en')}.`);
    }
    const volume = width * height * depth;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!Number.isInteger(c) || c < 0 || c >= volume || (i > 0 && c <= cells[i - 1])) {
        throw new RangeError('A circuit\'s cells are places in its box, in increasing order, each once.');
      }
    }
    this.width = width;
    this.height = height;
    this.depth = depth;
    this.cells = cells;
    this.size = cells.length;
    this.link();
  }

  /** The circuit of a box's conductors, given one byte a cell (any state but EMPTY conducts). */
  static fromGrid(width, height, depth, grid) {
    checkBox(width, height, depth);
    let n = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] !== EMPTY) n++;
    const cells = new Int32Array(n);
    for (let i = 0, k = 0; i < grid.length; i++) if (grid[i] !== EMPTY) cells[k++] = i;
    return new Circuit({ width, height, depth, cells });
  }

  /** The conductors' states, one byte each, read from a box's grid. */
  statesFrom(grid) {
    const states = new Uint8Array(this.size);
    for (let i = 0; i < this.size; i++) states[i] = grid[this.cells[i]];
    return states;
  }

  /** The box's grid, one byte a cell, with the conductors in `states`. */
  toGrid(states) {
    const grid = new Uint8Array(this.width * this.height * this.depth);
    for (let i = 0; i < this.size; i++) grid[this.cells[i]] = states[i];
    return grid;
  }

  /** The place of cell (x, y, z). */
  place(x, y, z) {
    return x + this.width * (y + this.height * z);
  }

  /** The cell at a place, as [x, y, z]. */
  at(place) {
    const { width, height } = this;
    return [place % width, Math.floor(place / width) % height, Math.floor(place / (width * height))];
  }

  // Each conductor's conducting neighbours, as offsets[i] .. offsets[i + 1] into `neighbours`
  link() {
    const { width, height, depth, cells, size } = this;
    const volume = width * height * depth;
    let indexOf;
    if (volume <= DENSE_LOOKUP) {
      const lookup = new Int32Array(volume).fill(-1);
      for (let i = 0; i < size; i++) lookup[cells[i]] = i;
      indexOf = (place) => lookup[place];
    } else {
      const lookup = new Map();
      for (let i = 0; i < size; i++) lookup.set(cells[i], i);
      indexOf = (place) => lookup.get(place) ?? -1;
    }
    const offsets = new Int32Array(size + 1);
    let list = new Int32Array(Math.max(16, size * 4));
    let k = 0;
    for (let i = 0; i < size; i++) {
      offsets[i] = k;
      const place = cells[i];
      const x = place % width;
      const y = Math.floor(place / width) % height;
      const z = Math.floor(place / (width * height));
      for (const [dx, dy, dz] of OFFSETS) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (nx < 0 || ny < 0 || nz < 0 || nx >= width || ny >= height || nz >= depth) continue; // the box's walls
        const j = indexOf(nx + width * (ny + height * nz));
        if (j < 0) continue;
        if (k === list.length) {
          const grown = new Int32Array(list.length * 2);
          grown.set(list);
          list = grown;
        }
        list[k++] = j;
      }
    }
    offsets[size] = k;
    this.offsets = offsets;
    this.neighbours = list.slice(0, k);
  }
}

/**
 * One generation of a circuit, stepping only the cells that can change: each head's neighbours
 * are counted, and only wires with a count become heads. Heads and tails are kept as lists, so a
 * step costs in proportion to the electrons, not to the circuit.
 */
export class WireStepper {
  /**
   * @param {Circuit} circuit
   * @param {Uint8Array} states - one byte a conductor; the stepper's own copy is made
   */
  constructor(circuit, states) {
    this.circuit = circuit;
    const n = circuit.size;
    this.states = new Uint8Array(n);
    this.heads = new Int32Array(n);
    this.tails = new Int32Array(n);
    this.spare = new Int32Array(n);
    this.count = new Uint8Array(n);
    this.nHeads = 0;
    this.nTails = 0;
    this.load(states);
  }

  /** Makes `states` the current generation. */
  load(states) {
    if (states.length !== this.circuit.size) throw new RangeError(`This circuit has ${this.circuit.size} conductors, not ${states.length}.`);
    this.states.set(states);
    let h = 0, t = 0;
    for (let i = 0; i < states.length; i++) {
      const s = states[i];
      if (s === HEAD) this.heads[h++] = i;
      else if (s === TAIL) this.tails[t++] = i;
      else if (s !== WIRE) throw new RangeError(`A conductor is wire, head or tail, not state ${s}.`);
    }
    this.nHeads = h;
    this.nTails = t;
  }

  step() {
    const { states, heads, tails, count } = this;
    const { offsets, neighbours } = this.circuit;
    const born = this.spare;
    let nBorn = 0;
    // Count each wire's head neighbours, from the generation as it is
    for (let a = 0; a < this.nHeads; a++) {
      const h = heads[a];
      for (let j = offsets[h], end = offsets[h + 1]; j < end; j++) {
        const c = neighbours[j];
        if (states[c] !== WIRE) continue;
        if (count[c] === 0) born[nBorn++] = c;
        count[c]++;
      }
    }
    for (let a = 0; a < this.nTails; a++) states[tails[a]] = WIRE;
    for (let a = 0; a < this.nHeads; a++) states[heads[a]] = TAIL;
    let n = 0;
    for (let a = 0; a < nBorn; a++) {
      const c = born[a];
      if (count[c] <= 2) {
        states[c] = HEAD;
        born[n++] = c;
      }
      count[c] = 0;
    }
    // The heads are the tails now, and the new heads the heads
    this.spare = tails;
    this.tails = heads;
    this.nTails = this.nHeads;
    this.heads = born;
    this.nHeads = n;
  }
}
