// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's circuit file (#220): plain text, the lab's own format. A file comes from
// strangers, so readCircuit() checks every count, size and character before it makes a box, and
// never runs anything.
//
//   # Wireworld 3D circuit
//   #N Crossing
//   x = 40, y = 4, z = 30
//   5W$W3.W$5W/ ... !
//
// - Lines starting with # are comments; "#N name" names the circuit.
// - The header gives the box: x is its width, y its height (the layers) and z its depth.
// - Then the cells, layer by layer from y = 0 up; in a layer, row by row from z = 0; in a row, cell
//   by cell from x = 0. A cell is . (empty), W (wire), H (an electron's head) or T (its tail).
//   $ ends a row, / ends a layer and ! ends the cells. A count before a cell repeats it, and before
//   $ or / ends that many rows or layers, so runs of empty space take a few characters. A row's
//   trailing empty cells, and a layer's or the box's trailing empty rows and layers, may be left
//   out. Whitespace between tokens is ignored.

import { EMPTY, WIRE, HEAD, TAIL, MAX_SIDE, MAX_CONDUCTORS } from './circuit.js';

/** The largest file read, in bytes of text. */
export const MAX_FILE_BYTES = 32 * 1024 * 1024;
/** A circuit file's extension and media type, for saving. */
export const FILE_KIND = Object.freeze({ description: 'Wireworld 3D circuit', type: 'text/plain', extension: '.w3d' });

const SYMBOLS = { '.': EMPTY, W: WIRE, H: HEAD, T: TAIL };
const LETTERS = ['.', 'W', 'H', 'T'];

export class CircuitFileError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CircuitFileError';
  }
}

/**
 * Reads a circuit file.
 * @param {string} text
 * @returns {{name: string | null, width: number, height: number, depth: number, grid: Uint8Array}}
 * @throws {CircuitFileError} saying what is wrong
 */
export function readCircuit(text) {
  if (typeof text !== 'string') throw new CircuitFileError('A circuit file is text.');
  if (text.length > MAX_FILE_BYTES) throw new CircuitFileError(`A circuit file is at most ${MAX_FILE_BYTES / 2 ** 20} MB.`);
  const lines = text.split(/\r\n|\n|\r/);
  let name = null;
  let header = null;
  let at = 0;
  for (; at < lines.length; at++) {
    const line = lines[at].trim();
    if (line === '') continue;
    if (line.startsWith('#')) {
      if (line.startsWith('#N ') && name === null) name = line.slice(3).trim().slice(0, 80) || null;
      continue;
    }
    header = line;
    at++;
    break;
  }
  if (!header) throw new CircuitFileError('This file has no header: a line such as "x = 40, y = 4, z = 30".');
  const match = /^x\s*=\s*(\d+)\s*,\s*y\s*=\s*(\d+)\s*,\s*z\s*=\s*(\d+)$/.exec(header);
  if (!match) throw new CircuitFileError(`The header should read "x = …, y = …, z = …", not "${header.slice(0, 60)}".`);
  const [width, height, depth] = match.slice(1).map(Number);
  for (const [axis, side] of [['x', width], ['y', height], ['z', depth]]) {
    if (!Number.isSafeInteger(side) || side < 1 || side > MAX_SIDE) {
      throw new CircuitFileError(`The box's ${axis} side is from 1 to ${MAX_SIDE} cells, not ${match[0].length > 60 ? 'that' : side}.`);
    }
  }
  const grid = new Uint8Array(width * height * depth);
  const body = lines.slice(at).filter((line) => !line.trim().startsWith('#')).join('');
  let x = 0, y = 0, z = 0;
  let conductors = 0;
  let count = '';
  let ended = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === ' ' || c === '\t') continue;
    if (c >= '0' && c <= '9') {
      count += c;
      if (count.length > 9) throw new CircuitFileError(`A count is too long, near character ${i + 1} of the cells.`);
      continue;
    }
    const n = count === '' ? 1 : Number(count);
    count = '';
    if (n < 1) throw new CircuitFileError(`A count is at least 1, near character ${i + 1} of the cells.`);
    if (c in SYMBOLS) {
      if (z >= depth || y >= height) throw new CircuitFileError('A cell lies outside the box.');
      if (x + n > width) throw new CircuitFileError(`Row ${z} of layer ${y} has more than ${width} cells.`);
      const state = SYMBOLS[c];
      if (state !== EMPTY) {
        conductors += n;
        if (conductors > MAX_CONDUCTORS) throw new CircuitFileError(`A circuit has at most ${MAX_CONDUCTORS.toLocaleString('en')} conductors.`);
        grid.fill(state, x + width * (y + height * z), x + n + width * (y + height * z));
      }
      x += n;
    } else if (c === '$') {
      z += n;
      x = 0;
      if (z > depth) throw new CircuitFileError(`Layer ${y} has more than ${depth} rows.`);
    } else if (c === '/') {
      y += n;
      z = 0;
      x = 0;
      if (y > height) throw new CircuitFileError(`The box has more than ${height} layers.`);
    } else if (c === '!') {
      ended = true;
      if (body.slice(i + 1).trim() !== '') throw new CircuitFileError('Nothing may follow the ! that ends the cells.');
      break;
    } else {
      throw new CircuitFileError(`"${c}" isn't a cell: use . W H or T, $ / and !, near character ${i + 1} of the cells.`);
    }
  }
  if (count !== '') throw new CircuitFileError('The cells end with a count and nothing to count.');
  if (!ended) throw new CircuitFileError('The cells should end with !.');
  return { name, width, height, depth, grid };
}

/**
 * Writes a circuit file that reads back to the same box and cells.
 * @param {{width: number, height: number, depth: number, grid: Uint8Array, name?: string | null}} circuit
 * @returns {string}
 */
export function writeCircuit({ width, height, depth, grid, name = null }) {
  const out = ['# Wireworld 3D circuit, Morpheus Tech Lab'];
  if (name) out.push(`#N ${String(name).replace(/[\r\n]+/g, ' ').slice(0, 80)}`);
  out.push(`x = ${width}, y = ${height}, z = ${depth}`);
  const tokens = [];
  let pendingRows = 0;
  let pendingLayers = 0;
  const flush = (n, symbol) => tokens.push(n > 1 ? `${n}${symbol}` : symbol);
  for (let y = 0; y < height; y++) {
    pendingRows = 0;
    let layerHasCells = false;
    for (let z = 0; z < depth; z++) {
      const row = width * (y + height * z);
      let end = width;
      while (end > 0 && grid[row + end - 1] === EMPTY) end--;
      if (end === 0) {
        if (layerHasCells) pendingRows++;
        continue;
      }
      if (pendingLayers) {
        flush(pendingLayers, '/');
        pendingLayers = 0;
      }
      if (!layerHasCells && z > 0) flush(z, '$');
      else if (pendingRows) flush(pendingRows + 1, '$');
      else if (layerHasCells) tokens.push('$');
      pendingRows = 0;
      layerHasCells = true;
      for (let x = 0; x < end;) {
        const s = grid[row + x];
        let run = 1;
        while (x + run < end && grid[row + x + run] === s) run++;
        flush(run, LETTERS[s]);
        x += run;
      }
    }
    pendingLayers++;
  }
  tokens.push('!');
  // Lines of at most about 70 characters
  let line = '';
  for (const token of tokens) {
    if (line.length + token.length > 70) {
      out.push(line);
      line = '';
    }
    line += token;
  }
  out.push(line);
  return `${out.join('\n')}\n`;
}
