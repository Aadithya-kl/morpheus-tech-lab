#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's circuit builder on the command line (#238):
//
//   node scripts/wireworld.mjs list
//   node scripts/wireworld.mjs build <circuit> [out.w3d]
//   node scripts/wireworld.mjs rule30 [--cells N] [--seed i,j,...] [--display G] [out.w3d]
//   node scripts/wireworld.mjs life <pattern.rle> [out.w3d]
//   node scripts/wireworld.mjs search <part> [--width W] [--height H] [--a R] [--b R] [--out R]
//                                            [--mirror] [--skew S] [--limit N]
//
// list names the built-in circuits (src/wireworld/examples.js). build writes one as a circuit file,
// which the circuit editor's Open… reads (src/wireworld/format.js); without a file name it prints
// it. rule30 builds the Rule 30 machine (src/wireworld/rule30machine.js) with other cells, seeds or
// display, and says how long its lap is. life builds the Game of Life computer
// (src/wireworld/lifeComputer.js) seeded with a pattern of at most 8 × 8 cells, in RLE, the text
// format Life programs share, read as Game of Life 2D's Import reads it; its rule must be B3/S23.
// search finds parts as the lab's were found
// (src/wireworld/search.js): diode, or, xor, andnot, and, each with the window and rows it was
// found in, unless given others, and prints the smallest. A big window takes minutes.
//
// Exit status: 0 done, 1 nothing found, 2 a mistake on the command line.

import { readFile, writeFile } from 'node:fs/promises';
import { EXAMPLES } from '../src/wireworld/examples.js';
import { writeCircuit } from '../src/wireworld/format.js';
import { rule30Machine, DEFAULT_CELLS, DEFAULT_DISPLAY } from '../src/wireworld/rule30machine.js';
import { searchParts, FUNCTIONS } from '../src/wireworld/search.js';
import { lifeComputer, SIDE } from '../src/wireworld/lifeComputer.js';
import { readRle } from '../src/flat/rle.js';
import { forEachLive } from '../src/flat/board.js';

const USAGE = `Usage:
  node scripts/wireworld.mjs list
  node scripts/wireworld.mjs build <circuit> [out.w3d]
  node scripts/wireworld.mjs rule30 [--cells N] [--seed i,j,...] [--display G] [out.w3d]
  node scripts/wireworld.mjs life <pattern.rle> [out.w3d]
  node scripts/wireworld.mjs search <part> [--width W] [--height H] [--a R] [--b R] [--out R] [--mirror] [--skew S] [--limit N]`;

/** Where each of the lab's parts was found: its window and its wires' rows. */
const FOUND_IN = {
  diode: { width: 4, height: 3, a: 1, out: 1 },
  or: { width: 5, height: 5, a: 0, b: 4, out: 2, mirror: true },
  xor: { width: 5, height: 7, a: 0, b: 6, out: 3, mirror: true },
  andnot: { width: 4, height: 5, a: 0, b: 4, out: 0, skew: -2 },
  and: { width: 4, height: 5, a: 0, b: 4, out: 0 },
};

function usage(message) {
  console.error(`${message}\n${USAGE}`);
  process.exit(2);
}

function options(args) {
  const named = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--mirror') named.mirror = true;
    else if (arg.startsWith('--')) {
      if (i + 1 >= args.length) usage(`${arg} needs a value.`);
      named[arg.slice(2)] = args[++i];
    } else rest.push(arg);
  }
  return { named, rest };
}

function number(value, name, min = 0) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) usage(`--${name} is a whole number from ${min}, not ${value}.`);
  return n;
}

async function output(sketch, name, file) {
  const text = writeCircuit({ ...sketch, name });
  if (!file) {
    process.stdout.write(text);
    return;
  }
  await writeFile(file, text);
  console.log(`Wrote ${file}: ${sketch.width} × ${sketch.height} × ${sketch.depth}.`);
}

const [command, ...args] = process.argv.slice(2);
const { named, rest } = options(args);

switch (command) {
  case 'list':
    for (const example of EXAMPLES) console.log(`${example.id.padEnd(12)} ${example.name}`);
    break;
  case 'build': {
    const [id, file] = rest;
    const example = EXAMPLES.find((e) => e.id === id);
    if (!example) usage(`No circuit "${id ?? ''}": see list.`);
    await output(example.build(), example.name, file);
    break;
  }
  case 'rule30': {
    const cells = named.cells === undefined ? DEFAULT_CELLS : number(named.cells, 'cells', 1);
    const seed = named.seed === undefined ? [Math.floor(cells / 2)] : named.seed.split(',').map((s) => number(s, 'seed'));
    if (seed.some((i) => i >= cells)) usage(`A seed cell is from 0 to ${cells - 1}.`);
    const display = named.display === undefined ? DEFAULT_DISPLAY : number(named.display, 'display');
    const machine = rule30Machine({ cells, seed, display });
    console.error(`A lap, one generation of Rule 30, takes ${machine.lap} generations of Wireworld.`);
    await output(machine.sketch, `Rule 30 machine, ${cells} cells`, rest[0]);
    break;
  }
  case 'life': {
    const [file, out] = rest;
    if (!file) usage('life needs a pattern file, in RLE.');
    let pattern;
    try {
      pattern = readRle(await readFile(file, 'utf8'), { maxSide: SIDE });
    } catch (error) {
      usage(`${file}: ${error.message}`);
    }
    const { board, rules } = pattern;
    if (board.width > SIDE || board.height > SIDE) usage(`The board is ${SIDE} × ${SIDE}: the pattern is ${board.width} × ${board.height}.`);
    if (rules && (rules.birth.join() !== '3' || rules.survival.join() !== '2,3')) usage('The computer plays B3/S23 only.');
    const seed = [];
    forEachLive(board, (x, y) => seed.push([x, y]));
    const machine = lifeComputer({ seed });
    console.error(`${seed.length} live cells. A lap, one generation of Life, takes ${machine.lap} generations of Wireworld.`);
    await output(machine.sketch, `Game of Life computer${pattern.name ? `: ${pattern.name}` : ''}`, out);
    break;
  }
  case 'search': {
    const part = rest[0];
    if (!(part in FUNCTIONS)) usage(`No part "${part ?? ''}": ${Object.keys(FUNCTIONS).join(', ')}.`);
    const window = { ...FOUND_IN[part] };
    for (const key of ['width', 'height', 'a', 'b', 'out', 'limit']) if (named[key] !== undefined) window[key] = number(named[key], key);
    if (named.skew !== undefined) {
      window.skew = Number(named.skew);
      if (!Number.isInteger(window.skew)) usage(`--skew is a whole number, not ${named.skew}.`);
    }
    if (named.mirror) window.mirror = true;
    if (part === 'diode') delete window.b;
    console.error(`Searching ${part} in a ${window.width} × ${window.height} window${window.mirror ? ', mirrored' : ''}${window.skew ? `, B ${Math.abs(window.skew)} generations ${window.skew < 0 ? 'before' : 'after'} A` : ''}…`);
    const found = searchParts({ part, ...window });
    console.log(`${found.length} found.`);
    for (const p of found.slice(0, 3)) console.log(`\n${p.cells} cells, latency ${p.latency}:\n${p.rows.join('\n')}`);
    process.exit(found.length ? 0 : 1);
    break;
  }
  default:
    usage(command ? `No command "${command}".` : 'No command.');
}
