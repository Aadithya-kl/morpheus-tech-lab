// SPDX-License-Identifier: Apache-2.0
//
// Drawing a Wireworld 3D circuit in code (#220): a box of cells, one byte each, with wires drawn
// as paths from point to point. The built-in circuits are drawn with it. No DOM, no `state`.
//
// A path goes from each point to the next one cell at a time, moving along every axis that still
// differs at once, so it runs straight, or diagonally, until it lines up. In Wireworld a diagonal
// step conducts just as a straight one does.

import { Circuit, EMPTY, WIRE, HEAD, TAIL, checkBox } from './circuit.js';

export class Sketch {
  constructor(width, height, depth) {
    checkBox(width, height, depth);
    this.width = width;
    this.height = height;
    this.depth = depth;
    this.grid = new Uint8Array(width * height * depth);
  }

  inBox(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.width && y < this.height && z < this.depth;
  }

  index(x, y, z) {
    if (!this.inBox(x, y, z)) throw new RangeError(`(${x}, ${y}, ${z}) is outside the ${this.width} × ${this.height} × ${this.depth} box.`);
    return x + this.width * (y + this.height * z);
  }

  get(x, y, z) {
    return this.inBox(x, y, z) ? this.grid[this.index(x, y, z)] : EMPTY;
  }

  set(x, y, z, state = WIRE) {
    this.grid[this.index(x, y, z)] = state;
    return this;
  }

  /** Wire along the points, each to the next; returns the cells drawn, in order. */
  path(points, state = WIRE) {
    const cells = [];
    let [x, y, z] = points[0];
    this.set(x, y, z, state);
    cells.push([x, y, z]);
    for (const [tx, ty, tz] of points.slice(1)) {
      while (x !== tx || y !== ty || z !== tz) {
        x += Math.sign(tx - x);
        y += Math.sign(ty - y);
        z += Math.sign(tz - z);
        this.set(x, y, z, state);
        cells.push([x, y, z]);
      }
    }
    return cells;
  }

  /** An electron: its head at `head`, its tail at `tail`, the cell it came from. */
  electron(head, tail) {
    this.set(...head, HEAD);
    this.set(...tail, TAIL);
    return this;
  }

  /** A copy of the grid shifted by (dx, dy, dz) into a bigger sketch, or this one. */
  stamp(other, dx = 0, dy = 0, dz = 0) {
    for (let z = 0; z < other.depth; z++) for (let y = 0; y < other.height; y++) for (let x = 0; x < other.width; x++) {
      const s = other.grid[x + other.width * (y + other.height * z)];
      if (s !== EMPTY) this.set(x + dx, y + dy, z + dz, s);
    }
    return this;
  }

  /** The circuit and its states, generation 0. */
  build() {
    const circuit = Circuit.fromGrid(this.width, this.height, this.depth, this.grid);
    return { circuit, states: circuit.statesFrom(this.grid) };
  }
}

export { EMPTY, WIRE, HEAD, TAIL };
