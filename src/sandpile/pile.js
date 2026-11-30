// SPDX-License-Identifier: Apache-2.0
//
// The Abelian sandpile (#219): a pile of grains on a flat grid (2D) or in a cube (3D) whose edge
// sand falls off. A cell holding as many grains as it has neighbours, or more, topples: it gives
// one grain to each neighbour, and a grain given past the edge is lost. A pile with such an edge
// always settles, and, the model being abelian, to the same pile whatever order cells topple in.
//
// No DOM and no `state`: it runs in Node for the tests, as src/unbounded/ does. Counts are 32-bit,
// so no grain is ever lost to a cap. Settling works from a worklist of the cells at or over the
// threshold, toppling each as many times as it can at once, so it costs the topplings, not the
// grid's cells. reference.js is the plain engine the tests check this one against.

/** The most grains one cell's 32-bit count holds. */
export const MAX_COUNT = 0xffffffff;

export class Pile {
  /**
   * @param {number} size - cells a side
   * @param {2|3} dims - 2 for a flat pile (4 neighbours), 3 for a pile in the cube (6)
   */
  constructor(size, dims = 2) {
    if (!Number.isInteger(size) || size < 1) throw new RangeError('A pile is at least 1 cell a side.');
    if (dims !== 2 && dims !== 3) throw new RangeError('A pile is 2D or 3D.');
    this.size = size;
    this.dims = dims;
    /** A cell topples at this many grains: one for each neighbour. */
    this.threshold = 2 * dims;
    this.cellCount = size ** dims;
    this.counts = new Uint32Array(this.cellCount);
    // The worklist: every cell at or over the threshold is on it once, and only once
    this.stack = new Int32Array(this.cellCount);
    this.queued = new Uint8Array(this.cellCount);
    this.top = 0;
    /** Grains that fell off the edge, ever. */
    this.lost = 0;
    /** Topplings, ever (a cell toppling k times at once counts k). */
    this.topplings = 0;
  }

  /** The index of cell (x, y) or (x, y, z): x + y·size + z·size². */
  index(x, y, z = 0) {
    return x + y * this.size + z * this.size * this.size;
  }

  /** The centre cell's index, where grains are dropped. */
  centre() {
    const c = Math.floor(this.size / 2);
    return this.index(c, c, this.dims === 3 ? c : 0);
  }

  /** Adds `grains` to cell `i`. It settles only when settle() is called. */
  drop(i, grains) {
    if (!Number.isInteger(grains) || grains < 0) throw new RangeError('Grains are a whole number, 0 or more.');
    if (this.counts[i] + grains > MAX_COUNT) throw new RangeError('A cell holds at most 2³² − 1 grains.');
    this.counts[i] += grains;
    this.#queue(i);
  }

  /** Whether any cell is at or over the threshold. */
  isUnstable() {
    return this.top > 0;
  }

  /** Topples until no cell is at or over the threshold. Returns this settling's topplings. */
  settle() {
    const { size, dims, threshold, counts, stack, queued } = this;
    const sy = size;
    const sz = size * size;
    const last = size - 1;
    let top = this.top;
    let lost = 0;
    let topplings = 0;
    // Gives t grains to cell j, and puts it on the worklist if that makes it topple
    const give = (j, t) => {
      counts[j] += t;
      if (counts[j] >= threshold && !queued[j]) {
        queued[j] = 1;
        stack[top++] = j;
      }
    };
    while (top > 0) {
      const i = stack[--top];
      queued[i] = 0;
      const t = Math.floor(counts[i] / threshold);
      counts[i] -= t * threshold;
      topplings += t;
      const x = i % size;
      const y = Math.floor(i / size) % size;
      if (x > 0) give(i - 1, t); else lost += t;
      if (x < last) give(i + 1, t); else lost += t;
      if (y > 0) give(i - sy, t); else lost += t;
      if (y < last) give(i + sy, t); else lost += t;
      if (dims === 3) {
        const z = Math.floor(i / sz);
        if (z > 0) give(i - sz, t); else lost += t;
        if (z < last) give(i + sz, t); else lost += t;
      }
    }
    this.top = 0;
    this.lost += lost;
    this.topplings += topplings;
    return topplings;
  }

  /** The grains on the pile now. */
  grains() {
    let sum = 0;
    for (let i = 0; i < this.cellCount; i++) sum += this.counts[i];
    return sum;
  }

  /** Replaces the counts with `counts` (a pile's worth, any numbers), ready to settle. */
  load(counts) {
    if (counts.length !== this.cellCount) throw new RangeError('The counts are not this pile\'s size.');
    this.queued.fill(0);
    this.top = 0;
    for (let i = 0; i < this.cellCount; i++) {
      this.counts[i] = 0;
      this.drop(i, counts[i]);
    }
  }

  #queue(i) {
    if (this.counts[i] >= this.threshold && !this.queued[i]) {
      this.queued[i] = 1;
      this.stack[this.top++] = i;
    }
  }
}
