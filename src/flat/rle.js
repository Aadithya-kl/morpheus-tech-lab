// SPDX-License-Identifier: Apache-2.0
//
// RLE, the usual text format for Life patterns (#214): Game of Life 2D's seeds go out and come
// back in it. A pattern is optional comment lines starting with #, a header giving its size and,
// often, its rule (x = 3, y = 3, rule = B3/S23), then its cells, row by row from the top: b a dead
// cell, o a live one, $ the end of a row, ! the end of the pattern, each tag after an optional
// count (3o is three live cells). A row's trailing dead cells, and the rows after the last live
// one, are left out.
//
// Patterns come from strangers, so they are read as data only, with every count and size checked
// before anything is made. No DOM, so the tests run it in Node.

import { Board, forEachLive } from './board.js';
import { parseRule, ruleText, RuleError } from './rules.js';

/** The longest pattern text read, in characters. */
export const MAX_RLE_CHARS = 128 * 2 ** 20;
/** The longest line written, as Golly and most Life programs write them. */
export const LINE_LENGTH = 70;

export class RleError extends Error {}

/**
 * Reads a pattern.
 * @param {string} text
 * @param {{maxSide?: number}} [options] - maxSide: the widest and tallest pattern taken
 * @returns {{board: Board, rules: {birth: number[], survival: number[]} | null, comments: string[],
 *   name: string | null}} the pattern on a board its size (the header's, or its cells' if they
 *   reach further); its rule, if it gives one; its comment lines as written; its #N name
 * @throws {RleError} saying what's wrong
 */
export function readRle(text, { maxSide = Infinity } = {}) {
  if (typeof text !== 'string') throw new RleError('A pattern is text.');
  if (text.length > MAX_RLE_CHARS) throw new RleError(`The pattern is longer than ${MAX_RLE_CHARS / 2 ** 20} MB of text.`);
  const comments = [];
  let header = null;
  let body = '';
  let ended = false;
  for (const raw of text.split(/\r?\n/)) {
    if (ended) break; // anything after the ! is free text
    const line = raw.trim();
    if (!body && !header && line.startsWith('#')) comments.push(raw.trimEnd());
    else if (line.startsWith('#')) continue;
    else if (!body && !header && /^x\s*=/i.test(line)) header = readHeader(line);
    else {
      body += line;
      ended = line.includes('!');
    }
  }
  if (!ended) body += '!'; // a pattern cut short of its ! still means what it says

  // First, how far the cells reach, so the board is made once and at its size
  let reachX = 0, reachY = 0;
  walk(body, maxSide, (x, y, n) => {
    reachX = Math.max(reachX, x + n);
    reachY = Math.max(reachY, y + 1);
  });
  if (!reachX) throw new RleError('The pattern has no live cells.');
  const width = Math.max(reachX, header?.width ?? 0);
  const height = Math.max(reachY, header?.height ?? 0);
  if (width > maxSide || height > maxSide) {
    throw new RleError(`The pattern is ${size(width, height)} cells: the largest board is ${size(maxSide, maxSide)}.`);
  }
  const board = new Board(width, height);
  walk(body, maxSide, (x, y, n) => {
    for (let i = 0; i < n; i++) board.set(x + i, y, 1);
  });
  const named = comments.find((c) => /^#N\s/.test(c));
  return { board, rules: header?.rules ?? null, comments, name: named ? named.slice(2).trim() : null };
}

// x = 3, y = 3, rule = B3/S23, where the rule is optional, and may be written S/B (23/3) or carry
// Golly's bounded-grid suffix (B3/S23:T64,64), which the lab's own edge setting stands in for
function readHeader(line) {
  const match = /^x\s*=\s*(\d+)\s*,\s*y\s*=\s*(\d+)\s*(?:,\s*rule\s*=\s*(\S+))?\s*$/i.exec(line);
  if (!match) throw new RleError(`The header "${clip(line)}" isn't x = width, y = height, then an optional rule.`);
  const width = Number(match[1]);
  const height = Number(match[2]);
  let rules = null;
  if (match[3]) {
    const written = match[3].split(':')[0];
    const sb = /^S?(\d*)\/B?(\d*)$/i.exec(written);
    const asBs = /^B\d*\/S\d*$/i.test(written) ? written : sb ? `B${sb[2]}/S${sb[1]}` : null;
    if (!asBs) throw new RleError(`The pattern's rule, ${clip(written)}, isn't a B/S rule such as B3/S23, which is what this mode runs.`);
    try {
      rules = parseRule(asBs);
    } catch (err) {
      if (err instanceof RuleError) throw new RleError(`The pattern's rule, ${clip(written)}, can't run here: ${err.message}`);
      throw err;
    }
  }
  return { width, height, rules };
}

// Calls live(x, y, n) for each run of n live cells, checking every count and position
function walk(body, maxSide, live) {
  const limit = Math.min(maxSide, 2 ** 30);
  let x = 0, y = 0, count = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch >= '0' && ch <= '9') {
      count += ch;
      if (count.length > 10) throw new RleError('A count in the pattern is too large.');
      continue;
    }
    if (ch === ' ' || ch === '\t') continue;
    const n = count ? Number(count) : 1;
    count = '';
    if (ch === '!') return;
    if (ch === 'b' || ch === '.') x += n;
    else if (ch === 'o') {
      if (x + n > limit) throw new RleError(`A row of the pattern runs past ${limit.toLocaleString('en')} cells.`);
      live(x, y, n);
      x += n;
    } else if (ch === '$') {
      y += n;
      x = 0;
    } else if (/[A-Za-z]/.test(ch)) {
      throw new RleError(`The pattern has cells marked "${ch}": it is for an automaton with more than two states, alive and dead.`);
    } else {
      throw new RleError(`The pattern has an unexpected "${ch}" in its cells.`);
    }
    if (x > limit || y >= limit) throw new RleError(`The pattern runs past ${limit.toLocaleString('en')} cells.`);
  }
}

/**
 * Writes a whole board as a pattern: its size is the board's, and its rows run from the top.
 * Lines are at most LINE_LENGTH characters, and a count is never split from its tag.
 * @param {Board} board
 * @param {{rules?: {birth: number[], survival: number[]} | null, comments?: string[]}} [options] -
 *   rules: written in the header; comments: lines starting with #, written first, as they are
 * @returns {string} ending in a newline
 */
export function writeRle(board, { rules = null, comments = [] } = {}) {
  const lines = comments.map((c) => {
    if (!/^#/.test(c) || /[\r\n]/.test(c)) throw new RleError('A comment is one line starting with #.');
    return c;
  });
  lines.push(`x = ${board.width}, y = ${board.height}${rules ? `, rule = ${ruleText(rules)}` : ''}`);

  let line = '';
  const put = (n, tag) => {
    const token = n > 1 ? `${n}${tag}` : tag;
    if (line.length + token.length > LINE_LENGTH) {
      lines.push(line);
      line = '';
    }
    line += token;
  };
  // Runs are made from the live cells, which come row by row, left to right
  let row = 0; // the row the next run is on
  let x = 0; // the column after the last run written on that row
  let runStart = -1, runEnd = -1, runRow = -1;
  const flush = () => {
    if (runStart < 0) return;
    if (runRow > row) {
      put(runRow - row, '$');
      row = runRow;
      x = 0;
    }
    if (runStart > x) put(runStart - x, 'b');
    put(runEnd - runStart, 'o');
    x = runEnd;
  };
  forEachLive(board, (cx, cy) => {
    if (cy === runRow && cx === runEnd) {
      runEnd++;
      return;
    }
    flush();
    runStart = cx;
    runEnd = cx + 1;
    runRow = cy;
  });
  flush();
  put(1, '!');
  lines.push(line);
  return `${lines.join('\n')}\n`;
}

function size(width, height) {
  return `${width.toLocaleString('en')} × ${height.toLocaleString('en')}`;
}

function clip(text) {
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}
