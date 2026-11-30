// SPDX-License-Identifier: Apache-2.0
//
// Rule 30's settings on the flat view (#215), state.rule30: which Rule 30 runs, 1D or the lab's
// 2D variant (Rule 30 with 3D on), and each one's board: its size, its edge and its seed. Each
// keeps its own, so switching 3D on and off comes back to what each had. For Rule 30 (1D) the
// board is the window of rows the view shows (line.js): its width, and how many rows it keeps.
// Settings are a plain value, replaced, never edited, and checked when made from the Board
// popover's fields. No DOM, so the tests run it in Node.

import { Board } from './board.js';
import { MIN_SIDE, EDGES } from './life.js';
import { MAX_SIDE, FlatSetupError } from './setup.js';
import { seededRandom } from '../guide/automata.js';

/** The seeds the popover offers, in its order. */
export const RULE30_SEEDS = Object.freeze([
  { key: 'single', name: 'One cell', about: 'One live cell in the middle: the classic start, which grows the familiar triangle, regular on its left and chaotic on its right.' },
  { key: 'random', name: 'Random', about: 'Each cell alive at random, at the density you set.' },
]);

/** The key of Rule 30 (1D)'s seed when it was set by clicking cells in the top row. */
export const CELLS = 'cells';

/** The settings Rule 30 opens with: 1D, one cell in the middle, wrapping around. */
export function defaultRule30Setup() {
  const single = Object.freeze({ key: 'single' });
  return Object.freeze({
    is3D: false,
    line: Object.freeze({ width: 1024, height: 512, edge: 'wrap', seed: single }),
    layer: Object.freeze({ width: 512, height: 512, edge: 'wrap', seed: single }),
  });
}

/** The board settings in use: the 2D variant's with 3D on, else Rule 30 (1D)'s. */
export function rule30Board(setup) {
  return setup.is3D ? setup.layer : setup.line;
}

/** What the run loop calls it (loop.js): 'rule30' or 'rule30_2D'. */
export function rule30Automaton(setup) {
  return setup.is3D ? 'rule30_2D' : 'rule30';
}

/**
 * Settings from the popover's fields, checked.
 * @param {{is3D: boolean, width: string | number, height: string | number, edge: string,
 *   seed: string, density: string | number}} fields
 * @param {number} number - the random seed's generator seed: a new one gives new cells
 * @param {object} current - the settings in use, whose clicked cells the seed field can keep (CELLS)
 * @throws {FlatSetupError} saying what's wrong
 */
export function readRule30Setup(fields, number, current) {
  const is3D = Boolean(fields.is3D);
  const side = (value, name) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < MIN_SIDE || n > MAX_SIDE) {
      throw new FlatSetupError(`The board's ${name} is a whole number of cells from ${MIN_SIDE} to ${MAX_SIDE.toLocaleString('en')}.`);
    }
    return n;
  };
  const width = side(fields.width, 'width');
  const height = side(fields.height, is3D ? 'height' : 'number of rows');
  if (!EDGES.includes(fields.edge)) throw new FlatSetupError('Choose what happens at the edge: it wraps around, or has walls.');
  let seed;
  if (fields.seed === CELLS) {
    seed = current?.line?.seed;
    if (is3D || seed?.key !== CELLS) throw new FlatSetupError('Choose a seed.');
    if (seed.cells.some((dx) => !insideRow(dx, width))) {
      throw new FlatSetupError(`Your cells reach ${seedReach(seed)} cells either side of the middle: the board must be ${2 * seedReach(seed) + 1} wide.`);
    }
  } else if (fields.seed === 'random') {
    const density = Number(fields.density);
    if (!(density > 0 && density <= 1)) throw new FlatSetupError('The density is a share of the cells, above 0 and at most 1, such as 0.5.');
    seed = Object.freeze({ key: 'random', density, number });
  } else if (fields.seed === 'single') {
    seed = Object.freeze({ key: 'single' });
  } else {
    throw new FlatSetupError('Choose a seed.');
  }
  const board = Object.freeze({ width, height, edge: fields.edge, seed });
  const base = current ?? defaultRule30Setup();
  return Object.freeze({ ...base, is3D, [is3D ? 'layer' : 'line']: board });
}

/** Generation 0 for `setup`: for Rule 30 (1D), the window with the seed row on top. */
export function rule30SeedBoard(setup) {
  const { width, height, seed } = rule30Board(setup);
  const board = new Board(width, height);
  const rows = setup.is3D ? height : 1;
  const middle = Math.floor(width / 2);
  if (seed.key === 'single') {
    board.set(middle, setup.is3D ? Math.floor(height / 2) : 0, 1);
  } else if (seed.key === 'random') {
    const random = seededRandom(seed.number);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < width; x++) if (random() < seed.density) board.set(x, y, 1);
    }
  } else if (seed.key === CELLS) {
    for (const dx of seed.cells) board.set(middle + dx, 0, 1);
  }
  return board;
}

/**
 * Rule 30 (1D)'s settings with the seed row's cell x switched: what a click on the top row does.
 * The seed becomes the cells clicked, kept as distances from the middle, so a board of another
 * width keeps them in the middle.
 */
export function withSeedCell(setup, x) {
  const { width } = setup.line;
  if (!Number.isInteger(x) || x < 0 || x >= width) throw new RangeError(`Cell ${x} is off the ${width}-cell row.`);
  const row = rule30SeedBoard({ ...setup, is3D: false });
  row.set(x, 0, row.get(x, 0) ? 0 : 1);
  const middle = Math.floor(width / 2);
  const cells = [];
  for (let i = 0; i < width; i++) if (row.get(i, 0)) cells.push(i - middle);
  const seed = Object.freeze({ key: CELLS, cells: Object.freeze(cells) });
  return Object.freeze({ ...setup, line: Object.freeze({ ...setup.line, seed }) });
}

/** The seed as the Board box says it: "One cell", "Random, 50%" or "Your cells, 3". */
export function rule30SeedText(seed) {
  if (seed.key === CELLS) return `Your cells, ${seed.cells.length.toLocaleString('en')}`;
  if (seed.key === 'random') return `Random, ${Math.round(seed.density * 100)}%`;
  return 'One cell';
}

/** The rule as the Board box says it. */
export function rule30RuleText(setup) {
  return setup.is3D ? 'Rule 30, 2D variant' : 'Rule 30';
}

function insideRow(dx, width) {
  const x = Math.floor(width / 2) + dx;
  return x >= 0 && x < width;
}

function seedReach(seed) {
  return Math.max(0, ...seed.cells.map(Math.abs));
}
