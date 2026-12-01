// SPDX-License-Identifier: Apache-2.0
//
// Deliberately simple Wireworld engines (#220), for the tests to check circuit.js against: every
// cell of the box, one byte each, every neighbour counted one by one.
//
// - stepReference3D(): the lab's 3D rule, 26 neighbours, in a box with walls.
// - stepReference2D(): 2D Wireworld, 8 neighbours, on a board with walls. It shares nothing with
//   the 3D code, so a test can check that a 2D circuit in one layer runs as 2D Wireworld does.

import { EMPTY, WIRE, HEAD, TAIL } from './circuit.js';

/** The next generation of a box's grid (x + width * (y + height * z)), as a new grid. */
export function stepReference3D(grid, width, height, depth) {
  const next = new Uint8Array(grid.length);
  for (let z = 0; z < depth; z++) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = x + width * (y + height * z);
    next[i] = nextState(grid[i], () => {
      let heads = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy && !dz) continue;
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (nx < 0 || ny < 0 || nz < 0 || nx >= width || ny >= height || nz >= depth) continue;
        if (grid[nx + width * (ny + height * nz)] === HEAD) heads++;
      }
      return heads;
    });
  }
  return next;
}

/** The next generation of a 2D board (x + width * y), as a new board. */
export function stepReference2D(board, width, height) {
  const next = new Uint8Array(board.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    next[x + width * y] = nextState(board[x + width * y], () => {
      let heads = 0;
      for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && board[nx + width * ny] === HEAD) heads++;
      }
      return heads;
    });
  }
  return next;
}

function nextState(state, heads) {
  if (state === HEAD) return TAIL;
  if (state === TAIL) return WIRE;
  if (state === WIRE) {
    const n = heads();
    return n === 1 || n === 2 ? HEAD : WIRE;
  }
  return EMPTY;
}
