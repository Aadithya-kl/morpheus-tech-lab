// SPDX-License-Identifier: Apache-2.0
//
// The sandpile's reference engine (#219): deliberately simple and slow, for the tests only. Grains
// are kept as nested arrays of plain numbers, and settling topples one cell once at a time, the
// first unstable cell in a chosen order, scanning the whole pile again after each toppling. The
// engine in pile.js must settle every pile to exactly what this one gives.

/** A pile with `size` cells a side in `dims` (2 or 3) dimensions, every cell empty. */
export function referencePile(size, dims) {
  return { size, dims, cells: new Array(size ** dims).fill(0), lost: 0 };
}

/** The (x, y[, z]) of cell `i`. */
function coords(pile, i) {
  const { size, dims } = pile;
  const c = [i % size, Math.floor(i / size) % size];
  if (dims === 3) c.push(Math.floor(i / (size * size)));
  return c;
}

/** The cell at `c`, or null past the edge. */
function cellAt(pile, c) {
  if (c.some((v) => v < 0 || v >= pile.size)) return null;
  return c.reduce((sum, v, k) => sum + v * pile.size ** k, 0);
}

/** Topples cell `i` once: one grain to each neighbour, or off the edge. */
function toppleOnce(pile, i) {
  const c = coords(pile, i);
  pile.cells[i] -= 2 * pile.dims;
  for (let axis = 0; axis < pile.dims; axis++) {
    for (const step of [-1, 1]) {
      const n = c.slice();
      n[axis] += step;
      const j = cellAt(pile, n);
      if (j === null) pile.lost++;
      else pile.cells[j]++;
    }
  }
}

/**
 * Settles `pile`, toppling one cell at a time. `order` lists the cells in the order they are
 * looked at (every cell, once); it defaults to index order.
 * @returns {number} the topplings
 */
export function referenceSettle(pile, order = null) {
  const cells = order ?? pile.cells.map((_, i) => i);
  const threshold = 2 * pile.dims;
  let topplings = 0;
  for (;;) {
    const i = cells.find((k) => pile.cells[k] >= threshold);
    if (i === undefined) return topplings;
    toppleOnce(pile, i);
    topplings++;
  }
}
