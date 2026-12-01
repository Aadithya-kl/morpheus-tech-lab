// SPDX-License-Identifier: Apache-2.0
//
// A deliberately plain Game of Life 2D (#212): one byte a cell, each cell's eight neighbours
// counted one by one. It is slow, and simple enough to check by reading; the tests check the
// bit-packed engine (life.js) against it, cell for cell. ReferenceRule30, below, does the same
// for Rule 30 on the flat view (rule30.js, #215).

export class ReferenceLife {
  /**
   * @param {{width: number, height: number, rules: {birth: number[], survival: number[]}, edge: 'wrap' | 'walls'}} options
   */
  constructor({ width, height, rules, edge }) {
    this.width = width;
    this.height = height;
    this.birth = new Set(rules.birth);
    this.survival = new Set(rules.survival);
    this.wrap = edge === 'wrap';
    this.cells = new Uint8Array(width * height);
  }

  get(x, y) {
    if (this.wrap) {
      x = (x + this.width) % this.width;
      y = (y + this.height) % this.height;
    } else if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
      return 0; // beyond a wall
    }
    return this.cells[y * this.width + x];
  }

  set(x, y, alive) {
    this.cells[y * this.width + x] = alive ? 1 : 0;
  }

  step() {
    const next = new Uint8Array(this.cells.length);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx || dy) n += this.get(x + dx, y + dy);
          }
        }
        const alive = this.cells[y * this.width + x];
        next[y * this.width + x] = (alive ? this.survival.has(n) : this.birth.has(n)) ? 1 : 0;
      }
    }
    this.cells = next;
  }
}

/**
 * Rule 30 as plainly (#215): one byte a cell, each cell's three neighbours read one by one. `line`
 * is Rule 30 (1D) on the first row only; otherwise the lab's 2D variant on the whole board, as
 * evolveRule30_2D() in matrixFunctions.js computes a layer: each row of the 3 × 3 neighbourhood
 * gives Rule 30's result, and the middle row's is flipped by the parity of the other two.
 */
export class ReferenceRule30 {
  /** @param {{width: number, height: number, edge: 'wrap' | 'walls', line?: boolean}} options */
  constructor({ width, height, edge, line = false }) {
    this.width = width;
    this.height = line ? 1 : height;
    this.wrap = edge === 'wrap';
    this.line = line;
    this.cells = new Uint8Array(width * this.height);
  }

  get(x, y) {
    if (this.wrap) {
      x = (x + this.width) % this.width;
      y = (y + this.height) % this.height;
    } else if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
      return 0; // beyond a wall
    }
    return this.cells[y * this.width + x];
  }

  set(x, y, alive) {
    this.cells[y * this.width + x] = alive ? 1 : 0;
  }

  // Rule 30 on row y's three cells about x: 100, 011, 010 and 001 give 1
  rowResult(x, y) {
    const pattern = `${this.get(x - 1, y)}${this.get(x, y)}${this.get(x + 1, y)}`;
    return ['100', '011', '010', '001'].includes(pattern) ? 1 : 0;
  }

  step() {
    const next = new Uint8Array(this.cells.length);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        let v = this.rowResult(x, y);
        if (!this.line) {
          // Beyond a wall a row is dead, and Rule 30 of 000 is 0
          if ((this.rowResult(x, y - 1) + this.rowResult(x, y + 1)) % 2 === 1) v ^= 1;
        }
        next[y * this.width + x] = v;
      }
    }
    this.cells = next;
  }
}
