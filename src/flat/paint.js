// SPDX-License-Identifier: Apache-2.0
//
// Painting a board (#214), apart from the page, so the tests run it in Node: drawing and erasing
// cells, lines, rectangles, filling a selection at random or clearing it, stamping patterns turned
// and flipped, and undo and redo. painter.js drives it from the flat view.
//
// Undo keeps what changed, not whole boards: each change is the words it touched, before and
// after, so a stroke across an 8,192² board costs a few words, not 8 MB.

import { copyBoard } from './board.js';
import { parseRle, PATTERNS } from '../guide/automata.js';

/** How many changes undo can step back through, at most. */
export const HISTORY_STEPS = 200;
/** And in bytes: a change keeps 12 bytes for each word it touched. */
export const HISTORY_BYTES = 96 * 2 ** 20;

/** The patterns the Stamp tool puts down, in its list's order. */
export const STAMPS = Object.freeze([
  { key: 'glider', name: 'Glider', rle: PATTERNS.glider },
  { key: 'lwss', name: 'Lightweight spaceship', rle: 'bo2bo$o$o3bo$4o!' },
  { key: 'rPentomino', name: 'R-pentomino', rle: PATTERNS.rPentomino },
  { key: 'gosperGun', name: 'Gosper glider gun', rle: PATTERNS.gosperGun },
].map(Object.freeze));

/** A stamp's live cells, [x, y] from its top-left corner. */
export function stampCells(key) {
  const stamp = STAMPS.find((s) => s.key === key);
  if (!stamp) throw new RangeError(`There is no stamp "${key}".`);
  return parseRle(stamp.rle);
}

/**
 * Cells turned a quarter clockwise `turns` times, as seen on the board (y down), after a
 * left-right flip if `flip`; then moved so the smallest x and y are 0.
 * @param {[number, number][]} cells
 */
export function orient(cells, turns = 0, flip = false) {
  let out = cells.map(([x, y]) => [flip ? -x : x, y]);
  for (let t = 0; t < ((turns % 4) + 4) % 4; t++) out = out.map(([x, y]) => [-y, x]);
  let minX = Infinity, minY = Infinity;
  for (const [x, y] of out) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
  }
  return out.map(([x, y]) => [x - minX, y - minY]);
}

/** The size of a set of cells, as [width, height]. */
export function extent(cells) {
  let w = 0, h = 0;
  for (const [x, y] of cells) {
    w = Math.max(w, x + 1);
    h = Math.max(h, y + 1);
  }
  return [w, h];
}

/**
 * The box between two corner cells, either way round, cut to the board; null if none of it is on
 * the board.
 * @returns {{x: number, y: number, width: number, height: number} | null}
 */
export function boxBetween([x0, y0], [x1, y1], board) {
  const left = Math.max(0, Math.min(x0, x1));
  const top = Math.max(0, Math.min(y0, y1));
  const right = Math.min(board.width - 1, Math.max(x0, x1));
  const bottom = Math.min(board.height - 1, Math.max(y0, y1));
  if (right < left || bottom < top) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The cells of a straight line from (x0, y0) to (x1, y1), both ends included (Bresenham's). */
export function lineCells(x0, y0, x1, y1) {
  const cells = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    cells.push([x0, y0]);
    if (x0 === x1 && y0 === y1) return cells;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** The cells round the edge of a box, each once. */
export function outlineCells({ x, y, width, height }) {
  const cells = [];
  for (let i = 0; i < width; i++) {
    cells.push([x + i, y]);
    if (height > 1) cells.push([x + i, y + height - 1]);
  }
  for (let j = 1; j < height - 1; j++) {
    cells.push([x, y + j]);
    if (width > 1) cells.push([x + width - 1, y + j]);
  }
  return cells;
}

export class PaintModel {
  /**
   * @param {Board} board - the board to paint; copied
   * @param {{edge?: 'wrap' | 'walls'}} [options] - with 'wrap', a stamp off one edge comes back on
   *   the opposite one; with walls, cells off the board are left out
   */
  constructor(board, { edge = 'walls' } = {}) {
    this.board = copyBoard(board);
    this.wrap = edge === 'wrap';
    this.past = [];
    this.future = [];
    this.historyBytes = 0;
    this.stroke = null; // word index → its value before the stroke, while one is open
    /** Goes up with every change, so the page knows when to draw again. */
    this.version = 0;
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  /** The number of live cells. */
  count() {
    return this.board.count();
  }

  // ---- Strokes: changes made a cell at a time, undone as one ----

  /** Opens a stroke: every change until end() is undone as one. */
  begin() {
    this.stroke ??= new Map();
  }

  /** Closes the stroke; true if it changed anything, which undo can then take back. */
  end() {
    const stroke = this.stroke;
    this.stroke = null;
    if (!stroke) return false;
    const index = [], before = [], after = [];
    const { words } = this.board;
    for (const [i, old] of stroke) {
      if (words[i] === old) continue;
      index.push(i);
      before.push(old);
      after.push(words[i]);
    }
    if (!index.length) return false;
    this.record({ index: Uint32Array.from(index), before: Uint32Array.from(before), after: Uint32Array.from(after) });
    return true;
  }

  /** Takes back everything since begin(), and closes the stroke. */
  cancel() {
    const stroke = this.stroke;
    this.stroke = null;
    if (!stroke?.size) return;
    for (const [i, old] of stroke) this.board.words[i] = old;
    this.version++;
  }

  /** Sets a cell alive or dead; off the board, nothing happens. Opens a stroke if none is. */
  put(x, y, alive) {
    if (!this.board.inside(x, y)) return;
    const { words, stride } = this.board;
    const i = y * stride + (x >> 5);
    const old = words[i];
    const bit = 1 << (x & 31);
    const value = (alive ? old | bit : old & ~bit) >>> 0;
    if (value === old) return;
    this.begin();
    if (!this.stroke.has(i)) this.stroke.set(i, old);
    words[i] = value;
    this.version++;
  }

  // ---- Changes, each undone as one ----

  /** A straight line of cells, alive or dead. */
  line(x0, y0, x1, y1, alive = true) {
    return this.atomically(() => {
      for (const [x, y] of lineCells(x0, y0, x1, y1)) this.put(x, y, alive);
    });
  }

  /** A rectangle's outline, or the whole of it if `filled`, alive or dead. */
  rectangle(box, { filled = false, alive = true } = {}) {
    if (filled) return this.fill(box, alive);
    return this.atomically(() => {
      for (const [x, y] of outlineCells(box)) this.put(x, y, alive);
    });
  }

  /** Every cell in the box alive, or dead (clearing it). */
  fill(box, alive) {
    return this.region(box, (word, mask) => (alive ? word | mask : word & ~mask));
  }

  /**
   * Each cell in the box alive at random, with chance `density`, dead otherwise.
   * @param {() => number} random - from 0 to 1, as Math.random
   */
  randomFill(box, density, random) {
    return this.region(box, (word, mask) => {
      let bits = 0;
      for (let b = 0; b < 32; b++) if ((mask >>> b) & 1 && random() < density) bits |= 1 << b;
      return (word & ~mask) | bits;
    });
  }

  /**
   * Brings cells to life, as a stamp does, with their top-left corner at (x, y). On a board that
   * wraps, cells off an edge come back on the opposite one; with walls, they are left out.
   * @param {[number, number][]} cells
   */
  stamp(cells, x, y) {
    const { width, height } = this.board;
    return this.atomically(() => {
      for (const [cx, cy] of cells) {
        let px = x + cx, py = y + cy;
        if (this.wrap) {
          px = ((px % width) + width) % width;
          py = ((py % height) + height) % height;
        }
        this.put(px, py, true);
      }
    });
  }

  /** Undoes the last change; false if there is none. */
  undo() {
    const change = this.past.pop();
    if (!change) return false;
    this.apply(change.index, change.before);
    this.future.push(change);
    return true;
  }

  /** Redoes the last change undone; false if there is none. */
  redo() {
    const change = this.future.pop();
    if (!change) return false;
    this.apply(change.index, change.after);
    this.past.push(change);
    return true;
  }

  /** Puts a whole board in place, as one change: an imported pattern, say. */
  replace(board) {
    if (board.width !== this.board.width || board.height !== this.board.height) {
      throw new RangeError(`A ${board.width} × ${board.height} board can't replace a ${this.board.width} × ${this.board.height} one.`);
    }
    return this.region({ x: 0, y: 0, width: board.width, height: board.height }, (_word, _mask, i) => board.words[i]);
  }

  // ---- Inside ----

  atomically(fn) {
    const open = !this.stroke;
    this.begin();
    fn();
    return open ? this.end() : false;
  }

  // Changes the words a box covers, each through change(word, mask, index), where mask has the
  // box's cells in that word; kept as one change. A whole-board change is many words, so they are
  // kept in arrays from the start rather than through a stroke's map.
  region(box, change) {
    this.end();
    const { words, stride } = this.board;
    const first = box.x >> 5, last = (box.x + box.width - 1) >> 5;
    const index = [], before = [], after = [];
    for (let y = box.y; y < box.y + box.height; y++) {
      for (let j = first; j <= last; j++) {
        const lo = Math.max(box.x, j << 5) - (j << 5);
        const hi = Math.min(box.x + box.width, (j + 1) << 5) - (j << 5); // exclusive
        const mask = (hi - lo === 32 ? 0xffffffff : ((1 << (hi - lo)) - 1) << lo) >>> 0;
        const i = y * stride + j;
        const old = words[i];
        const value = change(old, mask, i) >>> 0;
        if (value === old) continue;
        words[i] = value;
        index.push(i);
        before.push(old);
        after.push(value);
      }
    }
    if (!index.length) return false;
    this.version++;
    this.record({ index: Uint32Array.from(index), before: Uint32Array.from(before), after: Uint32Array.from(after) });
    return true;
  }

  record(change) {
    change.bytes = change.index.byteLength * 3;
    this.past.push(change);
    this.historyBytes += change.bytes;
    for (const undone of this.future) this.historyBytes -= undone.bytes;
    this.future = [];
    while (this.past.length > 1 && (this.past.length > HISTORY_STEPS || this.historyBytes > HISTORY_BYTES)) {
      this.historyBytes -= this.past.shift().bytes;
    }
  }

  apply(index, values) {
    const { words } = this.board;
    for (let k = 0; k < index.length; k++) words[index[k]] = values[k];
    this.version++;
  }
}
