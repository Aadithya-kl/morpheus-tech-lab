// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's settings (#212): the board's size, its edge, the rule, and the seed, and the
// seed board they make. Settings are a plain value, replaced, never edited, and checked when made
// from the Board popover's fields. No DOM, so the tests run it in Node.

import { Board, place } from './board.js';
import { MIN_SIDE, EDGES } from './life.js';
import { CONWAY, parseRule } from './rules.js';
import { parseRle, PATTERNS, seededRandom } from '../guide/automata.js';

/** The largest board side the popover takes: 8,192² cells is 8 MB a generation. */
export const MAX_SIDE = 8192;

/** The seeds, in the popover's order. A pattern goes in the board's middle. */
export const SEEDS = Object.freeze([
  { key: 'random', name: 'Random soup', about: 'Each cell alive at random, at the density you set: the usual way to see what a rule does.' },
  { key: 'rPentomino', name: 'R-pentomino', rle: PATTERNS.rPentomino, about: 'Five cells that take 1,103 generations to settle, sending off six gliders.' },
  // Charles Corderman's acorn: seven cells that settle after 5,206 generations
  { key: 'acorn', name: 'Acorn', rle: 'bo$3bo$2o2b3o!', about: 'Seven cells that take 5,206 generations to settle, on a board wide enough.' },
  { key: 'gosperGun', name: 'Gosper glider gun', rle: PATTERNS.gosperGun, about: 'Bill Gosper’s gun (1970), which fires a glider every 30 generations.' },
  { key: 'glider', name: 'Glider', rle: PATTERNS.glider, about: 'The smallest spaceship: it moves one cell diagonally every 4 generations.' },
]);

export class FlatSetupError extends Error {}

/** The settings the mode opens with. */
export function defaultSetup() {
  return Object.freeze({
    width: 1024,
    height: 1024,
    edge: 'wrap',
    rules: CONWAY,
    seed: Object.freeze({ key: 'random', density: 0.25, number: 1 }),
  });
}

/**
 * Settings from the popover's fields, checked.
 * @param {{width: string | number, height: string | number, edge: string, rule: string, seed: string,
 *   density: string | number}} fields
 * @param {number} number - the random soup's generator seed: a new one gives a new soup
 * @throws {FlatSetupError | import('./rules.js').RuleError} saying what's wrong
 */
export function readSetup(fields, number) {
  const side = (value, name) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < MIN_SIDE || n > MAX_SIDE) {
      throw new FlatSetupError(`The board's ${name} is a whole number of cells from ${MIN_SIDE} to ${MAX_SIDE.toLocaleString('en')}.`);
    }
    return n;
  };
  const width = side(fields.width, 'width');
  const height = side(fields.height, 'height');
  if (!EDGES.includes(fields.edge)) throw new FlatSetupError('Choose what happens at the edge: it wraps around, or has walls.');
  const rules = parseRule(fields.rule);
  const kind = SEEDS.find((s) => s.key === fields.seed);
  if (!kind) throw new FlatSetupError('Choose a seed.');
  let density = 0;
  if (kind.key === 'random') {
    density = Number(fields.density);
    if (!(density > 0 && density <= 1)) throw new FlatSetupError('The density is a share of the cells, above 0 and at most 1, such as 0.25.');
  } else {
    const [w, h] = patternSize(kind.rle);
    if (w > width || h > height) throw new FlatSetupError(`The ${kind.name} is ${w} × ${h} cells: the board must be at least that.`);
  }
  return Object.freeze({ width, height, edge: fields.edge, rules, seed: Object.freeze({ key: kind.key, density, number }) });
}

/** Generation 0 for `setup`. */
export function seedBoard(setup) {
  const board = new Board(setup.width, setup.height);
  const kind = SEEDS.find((s) => s.key === setup.seed.key);
  if (kind.key === 'random') {
    const random = seededRandom(setup.seed.number);
    const { density } = setup.seed;
    for (let y = 0; y < board.height; y++) {
      for (let x = 0; x < board.width; x++) if (random() < density) board.set(x, y, 1);
    }
  } else {
    const cells = parseRle(kind.rle);
    const [w, h] = patternSize(kind.rle);
    place(board, cells, Math.floor((board.width - w) / 2), Math.floor((board.height - h) / 2));
  }
  return board;
}

/** A seed as the Board box says it: "Random soup, 25%" or "R-pentomino". */
export function seedText(seed) {
  const kind = SEEDS.find((s) => s.key === seed.key);
  return kind.key === 'random' ? `${kind.name}, ${Math.round(seed.density * 100)}%` : kind.name;
}

function patternSize(rle) {
  const cells = parseRle(rle);
  return [Math.max(...cells.map(([x]) => x)) + 1, Math.max(...cells.map(([, y]) => y)) + 1];
}
