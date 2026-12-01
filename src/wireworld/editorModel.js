// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's editor model (#236): a circuit's box, one byte a cell, the cursor, the selection,
// the brush, and undo and redo. No DOM and no Three.js, so the tests run it in Node.
//
// It works as the seed editor's model does (explore/editorModel.js), for a box of any size and four
// states: a selection is a box of cells (a cell, a line along an axis, a plane across one, a box
// from an anchor to the cursor, or all of it), and a change paints the selection with the brush.
// A circuit can be large, so an undo step keeps only the cells a change touched, before and
// after, never a copy of the box; resizing keeps the whole box once.

import { EMPTY, WIRE, HEAD, TAIL, STATE_NAMES, checkBox } from './circuit.js';

export const KINDS = ['cell', 'line', 'plane', 'box', 'all'];
export const AXIS_NAMES = ['x', 'y', 'z'];
/** The brushes, in the order of the panel's buttons. */
export const BRUSHES = [WIRE, HEAD, TAIL, EMPTY];
export const BRUSH_NAMES = { [WIRE]: 'Wire', [HEAD]: 'Head', [TAIL]: 'Tail', [EMPTY]: 'Empty' };
/** How many changes undo can step back through. */
export const HISTORY_STEPS = 200;

export class WireDesign {
  /**
   * @param {{width: number, height: number, depth: number, grid?: Uint8Array | null, name?: string | null}} box
   */
  constructor({ width, height, depth, grid = null, name = null }) {
    checkBox(width, height, depth);
    this.width = width;
    this.height = height;
    this.depth = depth;
    this.grid = grid ? Uint8Array.from(grid) : new Uint8Array(width * height * depth);
    if (this.grid.length !== width * height * depth) throw new RangeError('A grid has one byte for each cell of its box.');
    for (let i = 0; i < this.grid.length; i++) {
      if (this.grid[i] > TAIL) throw new RangeError(`A cell is empty, wire, head or tail, not state ${this.grid[i]}.`);
    }
    this.name = name;
    // The cursor starts at the middle of the bottom layer, where a circuit is usually drawn
    this.cursor = [Math.floor(width / 2), 0, Math.floor(depth / 2)];
    this.kind = 'cell';
    this.axis = 1; // a plane across y is a layer
    this.anchor = null;
    this.brush = WIRE;
    this.past = [];
    this.future = [];
  }

  get size() {
    return [this.width, this.height, this.depth];
  }

  /** The number of conductors: cells that aren't empty. */
  get count() {
    let n = 0;
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] !== EMPTY) n++;
    return n;
  }

  inBox(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.width && y < this.height && z < this.depth;
  }

  index(x, y, z) {
    return x + this.width * (y + this.height * z);
  }

  get(x, y, z) {
    return this.inBox(x, y, z) ? this.grid[this.index(x, y, z)] : EMPTY;
  }

  // ---- The cursor, the selection and the brush ----

  clamp(cell) {
    return cell.map((c, a) => Math.min(this.size[a] - 1, Math.max(0, Math.round(c))));
  }

  setCursor(cell) {
    this.cursor = this.clamp(cell);
  }

  moveCursor(axis, delta) {
    const next = [...this.cursor];
    next[axis] += delta;
    this.setCursor(next);
  }

  setKind(kind) {
    if (!KINDS.includes(kind)) throw new Error(`No selection kind ${kind}`);
    this.kind = kind;
    this.anchor = kind === 'box' ? [...this.cursor] : null;
  }

  setAxis(axis) {
    if (![0, 1, 2].includes(axis)) throw new Error(`No axis ${axis}`);
    this.axis = axis;
  }

  /** A box's anchor (Shift+click): the selection becomes a box from there to the cursor. */
  setAnchor(cell) {
    this.kind = 'box';
    this.anchor = this.clamp(cell);
  }

  setBrush(state) {
    if (!BRUSHES.includes(state)) throw new Error(`No brush ${state}`);
    this.brush = state;
  }

  /** The selected cells, as a box. @returns {{min: number[], max: number[]}} */
  selection() {
    const c = this.cursor;
    const a = this.axis;
    const hi = this.size.map((s) => s - 1);
    switch (this.kind) {
      case 'line':
        return { min: c.map((v, i) => (i === a ? 0 : v)), max: c.map((v, i) => (i === a ? hi[i] : v)) };
      case 'plane':
        return { min: c.map((v, i) => (i === a ? v : 0)), max: c.map((v, i) => (i === a ? v : hi[i])) };
      case 'box': {
        const anchor = this.anchor ?? c;
        return { min: c.map((v, i) => Math.min(v, anchor[i])), max: c.map((v, i) => Math.max(v, anchor[i])) };
      }
      case 'all':
        return { min: [0, 0, 0], max: hi };
      default:
        return { min: [...c], max: [...c] };
    }
  }

  /**
   * The plane the editor works in: the plane through the cursor across the axis. One plane at a
   * time shows it alone, or the rest faded; its empty cells are drawn, to be picked.
   * @returns {{min: number[], max: number[]}}
   */
  plane() {
    const c = this.cursor;
    const a = this.axis;
    return { min: c.map((v, i) => (i === a ? v : 0)), max: c.map((v, i) => (i === a ? v : this.size[i] - 1)) };
  }

  /** The selection's places, in the box's order. */
  selectedPlaces() {
    const { min, max } = this.selection();
    const out = [];
    for (let z = min[2]; z <= max[2]; z++) {
      for (let y = min[1]; y <= max[1]; y++) {
        for (let x = min[0]; x <= max[0]; x++) out.push(this.index(x, y, z));
      }
    }
    return out;
  }

  /** How many cells the selection covers, and how many of them conduct. */
  selectionCount() {
    const places = this.selectedPlaces();
    let conductors = 0;
    for (const i of places) if (this.grid[i] !== EMPTY) conductors++;
    return { cells: places.length, conductors };
  }

  // ---- Changes, each one undo step ----

  /** Paints the selection in `state`. @returns {boolean} whether anything changed */
  paint(state) {
    return this.change(this.selectedPlaces(), state);
  }

  /**
   * Space or Enter: paints the selection with the brush, or empties it if it is all the brush
   * already. @returns {'painted' | 'cleared'}
   */
  switchSelection() {
    const places = this.selectedPlaces();
    const full = places.every((i) => this.grid[i] === this.brush);
    this.change(places, full ? EMPTY : this.brush);
    return full ? 'cleared' : 'painted';
  }

  /**
   * Sets `places` to `state`, keeping the cells that changed, before and after, as one undo step;
   * a change that changes nothing leaves none.
   */
  change(places, state) {
    const changed = [];
    for (const i of places) if (this.grid[i] !== state) changed.push(i);
    if (!changed.length) return false;
    const at = Int32Array.from(changed);
    const before = new Uint8Array(at.length);
    for (let k = 0; k < at.length; k++) {
      before[k] = this.grid[at[k]];
      this.grid[at[k]] = state;
    }
    this.record({ at, before, after: new Uint8Array(at.length).fill(state) });
    return true;
  }

  /**
   * Gives the box new sides, keeping each cell where it is; cells outside the new box go. The whole
   * box is one undo step. @returns {boolean} whether the box changed
   */
  resize(width, height, depth) {
    checkBox(width, height, depth);
    if (width === this.width && height === this.height && depth === this.depth) return false;
    const before = this.snapshot();
    this.setBox(width, height, depth, regrid(this, width, height, depth));
    this.record({ box: { before, after: this.snapshot() } });
    return true;
  }

  /** Replaces the box and every cell, as Open… does: one undo step. */
  replace({ width, height, depth, grid, name = null }) {
    checkBox(width, height, depth);
    const before = this.snapshot();
    this.setBox(width, height, depth, Uint8Array.from(grid));
    this.name = name;
    this.record({ box: { before, after: this.snapshot() } });
  }

  snapshot() {
    return { width: this.width, height: this.height, depth: this.depth, grid: this.grid.slice(), name: this.name };
  }

  setBox(width, height, depth, grid) {
    this.width = width;
    this.height = height;
    this.depth = depth;
    this.grid = grid;
    this.cursor = this.clamp(this.cursor);
    if (this.anchor) this.anchor = this.clamp(this.anchor);
  }

  record(step) {
    this.past.push(step);
    if (this.past.length > HISTORY_STEPS) this.past.shift();
    this.future = [];
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  /** @returns {boolean} whether there was a change to undo */
  undo() {
    const step = this.past.pop();
    if (!step) return false;
    this.apply(step, 'before');
    this.future.push(step);
    return true;
  }

  /** @returns {boolean} whether there was a change to redo */
  redo() {
    const step = this.future.pop();
    if (!step) return false;
    this.apply(step, 'after');
    this.past.push(step);
    return true;
  }

  apply(step, side) {
    if (step.box) {
      const { width, height, depth, grid, name } = step.box[side];
      this.setBox(width, height, depth, grid.slice());
      this.name = name;
      return;
    }
    const values = step[side];
    for (let k = 0; k < step.at.length; k++) this.grid[step.at[k]] = values[k];
  }
}

// The cells of `design` in a box of new sides, each where it was
function regrid(design, width, height, depth) {
  const grid = new Uint8Array(width * height * depth);
  const w = Math.min(width, design.width), h = Math.min(height, design.height), d = Math.min(depth, design.depth);
  for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) {
    const from = design.index(0, y, z);
    grid.set(design.grid.subarray(from, from + w), width * (y + height * z));
  }
  return grid;
}

// ---- What the panel says ----

/** The cursor's coordinates: "x 2, y 0, z 4". */
export function cursorText(cell) {
  return cell.map((c, a) => `${AXIS_NAMES[a]} ${c}`).join(', ');
}

/** The selection, named: "Plane across y, at y 0: 1,200 cells, 87 conducting." */
export function selectionText(model) {
  const { cells, conductors } = model.selectionCount();
  const n = (x) => x.toLocaleString('en');
  const axis = AXIS_NAMES[model.axis];
  const c = model.cursor;
  const others = [0, 1, 2].filter((a) => a !== model.axis).map((a) => `${AXIS_NAMES[a]} ${c[a]}`).join(', ');
  const tally = `${n(cells)} cells, ${n(conductors)} conducting.`;
  switch (model.kind) {
    case 'cell':
      return `Cell at ${cursorText(c)}: ${STATE_NAMES[model.get(...c)]}.`;
    case 'line':
      return `Line along ${axis}, at ${others}: ${tally}`;
    case 'plane':
      return `Plane across ${axis}, at ${axis} ${c[model.axis]}: ${tally}`;
    case 'box': {
      const { min, max } = model.selection();
      const size = max.map((hi, a) => hi - min[a] + 1).join('×');
      return `Box ${size}, from ${cursorText(min)} to ${cursorText(max)}: ${tally}`;
    }
    default:
      return `All ${n(cells)} cells: ${n(conductors)} conducting.`;
  }
}
