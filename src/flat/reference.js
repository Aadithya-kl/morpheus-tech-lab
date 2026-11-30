// SPDX-License-Identifier: Apache-2.0
//
// A deliberately plain Game of Life 2D (#212): one byte a cell, each cell's eight neighbours
// counted one by one. It is slow, and simple enough to check by reading; the tests check the
// bit-packed engine (life.js) against it, cell for cell.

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
