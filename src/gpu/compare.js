// SPDX-License-Identifier: Apache-2.0
//
// Checks that the GPU gives exactly the CPU's generations. The app doesn't import this; run it
// from the browser console while `npm run dev` is up, in a browser with WebGPU:
//
//   const { compareGpuWithCpu } = await import('/src/gpu/compare.js');
//   await compareGpuWithCpu({ mode: 'gameOfLife3D', size: 50, generations: 100, wrapping: false });
//
// It seeds one grid, evolves it with the CPU reference and with the GPU, and compares every
// generation: each cell, and that `active` lists exactly the live cells. Run it after any change
// to a shader, src/gpu/engine.js or a CPU evolve step.
//
// Game of Life 2D (#213) has its own, against src/flat/life.js:
//
//   const { compareFlatGpuWithCpu, compareFlatAll } = await import('/src/gpu/compare.js');
//   await compareFlatGpuWithCpu({ width: 1000, height: 600, edge: 'walls', rule: 'B36/S23' });
//   await compareFlatAll(); // every edge, five rules, widths either side of a word
//
// Run it after any change to src/shaders/life2d.wgsl, src/flat/gpuEngine.js or src/flat/life.js.
//
// The sandpile (#230) has its own too: a pile settled on the GPU against the same pile settled
// by src/sandpile/pile.js, cell for cell:
//
//   const { compareSandpileGpuWithCpu, compareSandpileAll } = await import('/src/gpu/compare.js');
//   await compareSandpileGpuWithCpu({ dims: 3, size: 87, initialSand: 1_000_000 });
//   await compareSandpileAll(); // flat and 3D, an edge reached and not, scattered sand
//
// Run it after any change to src/shaders/sandpile.wgsl, src/gpu/sandpile.js or src/sandpile/.

import { state } from '../state.js';
import { Grid3D } from '../grid3D.js';
import { convolve3D, evolveRule30, evolveRule30_2D } from '../matrixFunctions.js';
import { rule30Shape } from '../shapeGenerators.js';
import { getGpuDevice } from './device.js';
import { evolveOnGpu } from './engine.js';
import { Board } from '../flat/board.js';
import { LifeStepper } from '../flat/life.js';
import { FlatRun } from '../flat/history.js';
import { GpuEngine } from '../flat/gpuEngine.js';
import { parseRule } from '../flat/rules.js';
import { startPile } from '../sandpile/run.js';
import { settleOnGpu } from './sandpile.js';

const CPU_STEP = { gameOfLife3D: convolve3D, rule30: evolveRule30, rule30_2D: evolveRule30_2D };

/**
 * @param {object} options
 * @param {'gameOfLife3D'|'rule30'|'rule30_2D'} [options.mode]
 * @param {number} [options.size]
 * @param {number} [options.generations]
 * @param {boolean} [options.wrapping]
 * @param {number} [options.density] - Game of Life 3D: the share of cells alive in the random seed,
 *   which fills the whole grid so that faces, edges and corners are tested too
 * @param {number} [options.randomSeed] - makes the random seed repeatable
 * @param {object} [options.rules] - Game of Life 3D rules; default: state.rules
 * @param {object} [options.boundaryRules] - default: state.boundaryRules
 * @returns {Promise<object>} a summary; `mismatch` is null, or the first difference found
 */
export async function compareGpuWithCpu({
  mode = 'gameOfLife3D', size = 50, generations = 100, wrapping = true,
  density = 0.3, randomSeed = 1, rules = state.rules, boundaryRules = state.boundaryRules,
} = {}) {
  const device = await getGpuDevice();
  if (!device) throw new Error('No GPU device here, so there is nothing to compare');

  const seed = new Grid3D(size, 0);
  if (mode === 'gameOfLife3D') {
    const random = repeatableRandom(randomSeed);
    for (let z = 0; z < size; z++) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (random() < density) seed.set(x, y, z, 1);
        }
      }
    }
  } else {
    rule30Shape()(seed, size);
  }

  // The CPU steps read these from state, so set them for the run and put them back after
  const saved = { gridWrapping: state.gridWrapping, rules: state.rules, boundaryRules: state.boundaryRules };
  Object.assign(state, { gridWrapping: wrapping, rules, boundaryRules });
  try {
    let started = performance.now();
    const cpu = [seed];
    for (let g = 0; g < generations; g++) cpu.push(CPU_STEP[mode](cpu[g]));
    const cpuMs = performance.now() - started;

    started = performance.now();
    const gpu = [seed];
    for await (const grid of evolveOnGpu(device, { mode, seed, generations, wrapping, rules, boundaryRules })) {
      gpu.push(grid);
    }
    const gpuMs = performance.now() - started;

    let mismatch = gpu.length === cpu.length ? null : { reason: `GPU gave ${gpu.length - 1} generations` };
    for (let g = 1; g < cpu.length && !mismatch; g++) {
      mismatch = firstDifference(cpu[g], gpu[g], g);
    }
    return {
      mode, size, generations, wrapping,
      cpuMs: Math.round(cpuMs), gpuMs: Math.round(gpuMs),
      liveCells: { first: seed.active.length, last: cpu[cpu.length - 1].active.length },
      mismatch,
    };
  } finally {
    Object.assign(state, saved);
  }
}

function firstDifference(cpu, gpu, generation) {
  for (let i = 0; i < cpu.data.length; i++) {
    if (cpu.data[i] !== gpu.data[i]) {
      return { generation, index: i, cpu: cpu.data[i], gpu: gpu.data[i] };
    }
  }
  for (const [name, grid] of [['cpu', cpu], ['gpu', gpu]]) {
    if (!activeListsLiveCells(grid)) return { generation, reason: `${name} active list doesn't match its cells` };
  }
  return null;
}

// True if `active` names every cell whose value is 1, each once, and nothing else
function activeListsLiveCells(grid) {
  const seen = new Uint8Array(grid.data.length);
  for (const [x, y, z] of grid.active) {
    const i = grid._idx(x, y, z);
    if (grid.data[i] !== 1 || seen[i]) return false;
    seen[i] = 1;
  }
  return grid.data.every((v, i) => (v === 1) === (seen[i] === 1));
}

// A small repeatable random number generator (xorshift32), so a failing seed can be rerun
function repeatableRandom(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * Checks Game of Life 2D's GPU engine against the CPU's, word for word: every generation going
 * forward, then a run on the GPU jumping back and forth at random, as stepping back does.
 * @param {object} [options]
 * @param {number} [options.width]
 * @param {number} [options.height]
 * @param {'wrap'|'walls'} [options.edge]
 * @param {string} [options.rule] - B…/S…
 * @param {number} [options.generations]
 * @param {number} [options.density] - the share of cells alive in the random seed
 * @param {number} [options.randomSeed]
 * @param {number} [options.jumps] - how many jumps the backward check makes
 * @returns {Promise<object>} a summary; `mismatch` and `backward.mismatch` are null, or the first difference
 */
export async function compareFlatGpuWithCpu({
  width = 1000, height = 600, edge = 'wrap', rule = 'B3/S23', generations = 200,
  density = 0.3, randomSeed = 1, jumps = 40,
} = {}) {
  const device = await getGpuDevice();
  if (!device) throw new Error('No GPU device here, so there is nothing to compare');
  const rules = parseRule(rule);
  const seed = new Board(width, height);
  const random = repeatableRandom(randomSeed);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (random() < density) seed.set(x, y, 1);

  // The CPU's generations
  let started = performance.now();
  const stepper = new LifeStepper({ width, height, rules, edge });
  const truth = [seed.words.slice()];
  let a = new Board(width, height), b = new Board(width, height);
  a.words.set(seed.words);
  for (let g = 1; g <= generations; g++) {
    stepper.step(a, b);
    [a, b] = [b, a];
    truth.push(a.words.slice());
  }
  const cpuMs = performance.now() - started;

  // The GPU's, timed without reading back, then read back one by one
  const timed = new GpuEngine(device, { seed, rules, edge });
  started = performance.now();
  for (let g = 1; g <= generations; g++) timed.step();
  await timed.flush();
  const gpuMs = performance.now() - started;
  timed.destroy();

  let mismatch = null;
  const engine = new GpuEngine(device, { seed, rules, edge });
  for (let g = 1; g <= generations && !mismatch; g++) {
    engine.step();
    mismatch = firstWordDifference(truth[g], await engine.read(), g, seed.stride);
  }
  engine.destroy();

  // Back and forth on a run with small budgets, so most jumps rebuild from a keyframe
  const bytes = seed.words.byteLength;
  const run = new FlatRun({
    seed, rules, edge, keyframeBytes: 6 * bytes, recentBytes: 3 * bytes, every: 4,
    engine: (o) => new GpuEngine(device, o),
  });
  let backward = null;
  const targets = [];
  for (let i = 0; i < jumps && !backward; i++) {
    const target = Math.floor(random() * (generations + 1));
    targets.push(target);
    run.goTo(target);
    backward = firstWordDifference(truth[target], await run.engine.read(), target, seed.stride);
  }
  for (let g = run.generation; g > Math.max(0, run.generation - 20) && !backward; g--) {
    run.back();
    backward = firstWordDifference(truth[g - 1], await run.engine.read(), g - 1, seed.stride);
  }
  run.destroy();

  return {
    width, height, edge, rule, generations,
    cpuMs: Math.round(cpuMs), gpuMs: Math.round(gpuMs),
    liveCells: { first: seed.count(), last: countWords(truth[generations]) },
    mismatch,
    backward: { jumps: targets.length, mismatch: backward },
  };
}

/** compareFlatGpuWithCpu() over both edges, five rules, and boards either side of a word. */
export async function compareFlatAll({ generations = 60, jumps = 12 } = {}) {
  const sizes = [[3, 3], [5, 4], [31, 7], [32, 6], [33, 9], [64, 5], [65, 11], [100, 13], [257, 40], [1024, 1024]];
  const rules = ['B3/S23', 'B36/S23', 'B2/S', 'B3678/S34678', 'B1/S012345678'];
  const failures = [];
  let runs = 0;
  for (const edge of ['wrap', 'walls']) {
    for (const rule of rules) {
      for (const [width, height] of sizes) {
        const result = await compareFlatGpuWithCpu({ width, height, edge, rule, generations, jumps, randomSeed: runs + 1 });
        runs++;
        if (result.mismatch || result.backward.mismatch) failures.push(result);
      }
    }
  }
  return { runs, failures };
}

function firstWordDifference(cpu, gpu, generation, stride) {
  for (let i = 0; i < cpu.length; i++) {
    if (cpu[i] !== gpu[i]) {
      const y = Math.floor(i / stride), word = i % stride;
      return { generation, y, cells: [word * 32, word * 32 + 31], cpu: cpu[i] >>> 0, gpu: gpu[i] >>> 0 };
    }
  }
  return null;
}

function countWords(words) {
  let n = 0;
  for (let w of words) for (; w; w &= w - 1) n++;
  return n;
}

/**
 * Settles one sandpile's initial sand on the CPU and on the GPU, and compares the piles cell for
 * cell, and the grains that fell off.
 * @param {object} options
 * @param {number} [options.size]
 * @param {2|3} [options.dims]
 * @param {number} [options.initialSand]
 * @param {number} [options.randomSand] - also scatter up to this many grains a cell at random,
 *   so the pile isn't symmetric and every cell is tested
 * @param {number} [options.randomSeed] - makes the scatter repeatable
 * @returns {Promise<object>} a summary; `mismatch` is null, or the first difference found
 */
export async function compareSandpileGpuWithCpu({
  size = 101, dims = 2, initialSand = 20_000, randomSand = 0, randomSeed = 1,
} = {}) {
  const device = await getGpuDevice();
  if (!device) throw new Error('No GPU device here, so there is nothing to compare');
  const make = () => {
    const pile = startPile({ size, dims, initialSand });
    const random = repeatableRandom(randomSeed);
    if (randomSand > 0) {
      for (let i = 0; i < pile.cellCount; i++) pile.drop(i, Math.floor(random() * (randomSand + 1)));
    }
    return pile;
  };
  const cpu = make();
  let t0 = performance.now();
  cpu.settle();
  const cpuMs = Math.round(performance.now() - t0);
  const gpu = make();
  t0 = performance.now();
  const { passes } = await settleOnGpu(device, gpu);
  const gpuMs = Math.round(performance.now() - t0);
  let mismatch = cpu.lost === gpu.lost ? null : { lost: { cpu: cpu.lost, gpu: gpu.lost } };
  for (let i = 0; !mismatch && i < cpu.cellCount; i++) {
    if (cpu.counts[i] !== gpu.counts[i]) mismatch = { cell: i, cpu: cpu.counts[i], gpu: gpu.counts[i] };
  }
  return { size, dims, initialSand, randomSand, topplings: cpu.topplings, passes, cpuMs, gpuMs, mismatch };
}

/** compareSandpileGpuWithCpu() over flat and 3D piles, edges reached or not, symmetric or not. */
export async function compareSandpileAll() {
  const runs = [
    { dims: 2, size: 101, initialSand: 20_000 },
    { dims: 2, size: 31, initialSand: 50_000 }, // most fall off the edge
    { dims: 2, size: 64, initialSand: 5_000, randomSand: 9, randomSeed: 2 }, // an even size, scattered
    { dims: 2, size: 1, initialSand: 1_000 },
    { dims: 3, size: 41, initialSand: 100_000 },
    { dims: 3, size: 15, initialSand: 100_000 }, // most fall off the edge
    { dims: 3, size: 24, initialSand: 10_000, randomSand: 13, randomSeed: 3 },
    { dims: 3, size: 2, initialSand: 500 },
  ];
  const results = [];
  for (const run of runs) results.push(await compareSandpileGpuWithCpu(run));
  return { runs: results.length, failures: results.filter((r) => r.mismatch), results };
}
