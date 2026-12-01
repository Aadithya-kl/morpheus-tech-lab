// SPDX-License-Identifier: Apache-2.0
//
// How much memory a precomputed run takes, and the advice the settings dialog gives about it
// (#123): Game of Life 3D (bounded), Rule 30, the sine wave and the sandpile have no hard size or
// generation caps; their range hints open a popover with the estimate for the current settings,
// the sizes that suit a typical laptop and a strong desktop, and what happens past them. Above
// CONFIRM_BYTES, Apply asks first. No DOM; tested in Node.
//
// The estimate follows what the run holds at once (AGENTS.md, Risky operations):
// - every generation's grid, a size³ Uint8Array (Grid3D always allocates the whole cube, so
//   Rule 30 pays for it too). The sandpile (#219) is the exception: its frames keep one byte a
//   cell of its one layer, size² (size³ for the 3D pile, #229), and a generation keeps a second
//   frame only when its drop sets off an avalanche (sandpileFrames());
// - every generation's `active` list, about 40 bytes of JavaScript memory per live cell in Chrome
//   (measured: 77-86 bytes in Node, which has no pointer compression);
//   a sandpile frame builds its points only when it is shown, so it holds one frame's at most;
// - the point cloud's positions and colours, 24 bytes per cell of the grid (simulationModel.js),
//   or per point a sandpile can draw (pointCapacity()).
//
// Live cells aren't known before the run, so they are estimated per mode, from measurements of
// generateSimulation() on the CPU (#123): exact for the sine wave; fitted for Rule 30; and for
// Game of Life 3D (bounded), the default rules' growth: the pattern's box widens by about 0.4
// cells a generation from the seed's, with about 30% of it alive. Other rules can hold far fewer
// or far more, and the popover says so.

import { pointCapacity } from './sandpile/run.js';

export const MB = 1024 ** 2;
export const GB = 1024 ** 3;

/** What a typical laptop (8 GB of RAM) runs comfortably. */
export const LAPTOP_BYTES = 1.5 * GB;
/** What a strong desktop runs: about what one Chrome tab gets for JavaScript (MANUAL.md, Limits). */
export const DESKTOP_BYTES = 4 * GB;
/** Above this estimate, Apply asks before it starts the run. */
export const CONFIRM_BYTES = 2 * GB;

export const BYTES_PER_LIVE_CELL = 40;
export const VIEW_BYTES_PER_CELL = 24;
export const LIFE_GROWTH = 0.4;
export const LIFE_FILL = 0.3;
/**
 * The most grains a sandpile run drops in all, by its dimensions: its initial sand and every
 * generation's grains together. By the abelian property a pile's topplings depend only on the
 * grains dropped, not on when. On a flat pile they grow with the square of them: 100,000 grains
 * settle in a few seconds, 1,000,000 would take minutes. A 3D pile spreads its grains over more
 * cells, and its topplings grow as about the 5/3 power: 1,000,000 settle in a few seconds
 * (measured for #219).
 */
export const MAX_GRAINS = { 2: 100_000, 3: 1_000_000 };

/** The largest size and generations the suggestions search; past them they read "or more". */
export const SEARCH_MAX = { size: 100_000, generations: 10_000_000 };

/**
 * Rule 30's grid size for `generations`: it grows a cell a generation each way, so the grid is
 * 2g + 1 wide, plus 10% padding (15% in 3D). The size field follows it.
 * @param {number} generations
 * @param {boolean} is3D - the 3D toggle (`useRule30_2D` in the code)
 */
export function rule30Size(generations, is3D) {
  const padding = Math.ceil(generations * (is3D ? 0.15 : 0.1));
  return Math.max(2 * generations + 1 + padding, generations + 1 + padding);
}

/** The grains a sandpile run drops in all. */
export function sandpileGrains({ generations, initialSand = 0, perGeneration = 1 }) {
  return initialSand + perGeneration * generations;
}

/**
 * The sandpile's suggested size for a run that drops `grains` in all: wide enough that none fall
 * off. A flat pile of N grains settles within about 0.37·√N cells of the centre (measured for
 * #219: 37 cells at 10,000 grains, 116 at 100,000), a 3D pile within about 0.41·∛N (9 at
 * 10,000, 19 at 100,000, 41 at 1,000,000).
 */
export function sandpileSize(grains, dims = 2) {
  if (dims === 3) return Math.max(15, 2 * Math.ceil(0.44 * Math.cbrt(grains)) + 3);
  return Math.max(20, 2 * Math.ceil(0.4 * Math.sqrt(grains)) + 3);
}

/**
 * The frames a sandpile run keeps (sandpile/run.js): generation 0, a settled frame each
 * generation, and a drop frame for each drop that sets off an avalanche. At a grain a
 * generation a flat pile's centre counts round 0 to 3, so one drop in 4 does (a 3D pile's 0 to
 * 5, one in 6); from 4 grains a generation (6 in 3D), every drop does. Exact for an empty
 * start; initial sand can shift the count by a frame or so, and once the pile reaches the edge
 * it runs a few percent low.
 */
export function sandpileFrames({ generations, perGeneration = 1, dims = 2 }) {
  return 1 + Math.ceil(generations * (1 + Math.min(1, perGeneration / (2 * dims))));
}

/**
 * The seed's box side and live cells, for Game of Life 3D (bounded), from the dialog's shape
 * settings, as onConfirm (controls.js) builds the shape.
 * @param {{shape: string, size: number, density: number, regionSize?: number | null}} seed
 * @param {number} gridSize
 * @returns {{side: number, cells: number}}
 */
export function seedEstimate(seed, gridSize) {
  const size = Math.max(1, seed?.size || 1);
  const density = Math.min(1, Math.max(0, Number.isFinite(seed?.density) ? seed.density : 1));
  let side;
  let volume;
  switch (seed?.shape) {
    case 'cube': // N×N×N cells (#49)
      side = size;
      volume = side ** 3;
      break;
    case 'tetrahedron':
      side = size;
      volume = (size * (size + 1) * (size + 2)) / 6;
      break;
    case 'octahedron':
      side = 2 * size + 1;
      volume = ((2 * size + 1) * (2 * size * size + 2 * size + 3)) / 3;
      break;
    default: // perlin, worley: noise over a central region, the whole grid without one
      side = Math.min(gridSize, Math.max(1, seed?.regionSize || gridSize));
      volume = side ** 3;
  }
  side = Math.min(side, gridSize);
  return { side, cells: Math.min(volume, side ** 3) * density };
}

/** Live cells summed over every generation, by mode (see the top of this file). */
function liveCells({ mode, size, generations: g, seed }) {
  switch (mode) {
    case 'sineWave':
      return size * size * (g + 1);
    case 'rule30':
      return g ** 3 / 5.5 + g + 1;
    case 'rule30_2D':
      return 0.4 * g ** 3.55 + g + 1;
    default: { // gameOfLife
      const { side, cells } = seedEstimate(seed, size);
      const full = LIFE_FILL * size ** 3;
      // The box reaches the grid's side at generation `filled`; after that every generation holds
      // the same, so the loop never runs longer than the grid is wide
      const filled = Math.ceil((size - side) / LIFE_GROWTH);
      let total = cells;
      const last = Math.min(g, filled);
      for (let k = 1; k <= last; k++) {
        total += LIFE_FILL * Math.min(size, side + LIFE_GROWTH * k) ** 3;
      }
      if (g > last) total += (g - last) * full;
      return total;
    }
  }
}

/**
 * What a precomputed run holds in memory, in bytes, by part.
 * @param {object} run
 * @param {'gameOfLife'|'rule30'|'rule30_2D'|'sineWave'|'sandpile'} run.mode
 * @param {number} run.size - the grid's side (Rule 30's comes from rule30Size())
 * @param {number} run.generations
 * @param {object} [run.seed] - Game of Life 3D (bounded)'s shape settings (seedEstimate())
 * @param {number} [run.initialSand] - the sandpile's
 * @param {number} [run.perGeneration] - the sandpile's
 * @param {2|3} [run.dims] - the sandpile's: flat, or in the cube
 */
export function estimateRun(run) {
  const { mode, size, generations } = run;
  if (mode === 'sandpile') {
    const dims = run.dims ?? 2;
    const frames = sandpileFrames(run);
    const grids = size ** dims * frames;
    const cells = pointCapacity(size, dims); // the shown frame's points, the most it can draw
    const cellBytes = cells * BYTES_PER_LIVE_CELL;
    const view = cells * VIEW_BYTES_PER_CELL;
    return { frames, grids, cells, cellBytes, view, total: grids + cellBytes + view };
  }
  const frames = generations + 1;
  const grids = size ** 3 * frames;
  const cells = liveCells(run);
  const cellBytes = cells * BYTES_PER_LIVE_CELL;
  const depth = mode === 'rule30' ? 1 : size; // simulationModel.js draws Rule 30 (1D) flat
  const view = size * size * depth * VIEW_BYTES_PER_CELL;
  return { frames, grids, cells, cellBytes, view, total: grids + cellBytes + view };
}

/** Whether Apply should ask before starting `run`. */
export function needsConfirmation(run) {
  return estimateRun(run).total > CONFIRM_BYTES;
}

/**
 * The largest value of `field` whose run fits in `budget` bytes, the other settings as they are:
 * 0 if even 1 doesn't fit, SEARCH_MAX[field] if that still fits. Rule 30's size follows its
 * generations, so for Rule 30 only 'generations' applies.
 * @param {object} run - as estimateRun() takes it
 * @param {'size'|'generations'} field
 * @param {number} budget
 */
export function largestWithin(run, field, budget) {
  const fits = (value) => estimateRun(withField(run, field, value)).total <= budget;
  // A sandpile's generations stop where it would drop more than MAX_GRAINS
  const limit = run.mode === 'sandpile' && field === 'generations'
    ? Math.min(SEARCH_MAX.generations,
      Math.floor((MAX_GRAINS[run.dims ?? 2] - (run.initialSand ?? 0)) / (run.perGeneration ?? 1)))
    : SEARCH_MAX[field];
  if (limit < 1 || !fits(1)) return 0;
  let lo = 1;
  let hi = limit;
  if (fits(hi)) return hi;
  while (hi - lo > 1) { // fits(lo), !fits(hi)
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

function withField(run, field, value) {
  const next = { ...run, [field]: value };
  if (field === 'generations' && (run.mode === 'rule30' || run.mode === 'rule30_2D')) {
    next.size = rule30Size(value, run.mode === 'rule30_2D');
  }
  return next;
}

/** Bytes as the dialog says them: "under 1 MB", "820 MB", "1.5 GB", "64 GB". */
export function formatBytes(bytes) {
  if (bytes < MB) return 'under 1 MB';
  if (bytes < GB) return `${Math.round(bytes / MB).toLocaleString('en')} MB`;
  if (bytes < 10 * GB) return `${(bytes / GB).toFixed(1)} GB`;
  return `${Math.round(bytes / GB).toLocaleString('en')} GB`;
}

/** A count as the dialog says it: "830", "48,000", "5.0 million", "2.1 billion". */
export function formatCount(n) {
  if (n < 1e5) return Math.round(n).toLocaleString('en');
  if (n < 1e9) return `${(n / 1e6).toFixed(1)} million`;
  return `${(n / 1e9).toFixed(1)} billion`;
}

const count = (n) => Math.round(n).toLocaleString('en');

/**
 * "a 216³ grid over 100 generations"; for a sandpile, "a 50 × 50 pile over 1,000 generations",
 * or in 3D "a 37³ pile over 500 generations"
 */
export function describeRun({ mode, size, generations, dims = 2 }) {
  let grid = `${count(size)}³ grid`;
  if (mode === 'sandpile') grid = dims === 3 ? `${count(size)}³ pile` : `${count(size)} × ${count(size)} pile`;
  return `a ${grid} over ${count(generations)} generation${generations === 1 ? '' : 's'}`;
}

/**
 * The range hint's text: the range a typical laptop runs comfortably, the other settings as
 * they are ("1 - 230"), or "advice" when nothing fits.
 * @param {object} run
 * @param {'size'|'generations'} field
 */
export function hintText(run, field) {
  const laptop = largestWithin(run, field, LAPTOP_BYTES);
  if (laptop < 1) return 'advice';
  return `1 - ${count(laptop)}${laptop >= SEARCH_MAX[field] ? '+' : ''}`;
}

/**
 * What a size or generations popover says, as plain strings; adviceControl.js puts them on the
 * page. `field` is the setting whose hint opened it.
 * @param {object} run
 * @param {'size'|'generations'} field
 * @returns {{estimate: string, parts: string, cellsNote: string | null,
 *   suggestions: {label: string, text: string}[], past: string}}
 */
export function adviceFor(run, field) {
  const est = estimateRun(run);
  const others = field === 'size'
    ? `at ${count(run.generations)} generations`
    : run.mode === 'rule30' || run.mode === 'rule30_2D'
      ? '(the size follows)'
      : `at size ${count(run.size)}`;
  const range = (budget) => {
    const n = largestWithin(run, field, budget);
    if (n < 1) {
      return field === 'generations' ? 'none at this size: lower the size first' : 'none at these generations';
    }
    const unit = field === 'generations' ? ' generations' : '';
    return `up to ${count(n)}${n >= SEARCH_MAX[field] ? ' or more' : ''}${unit} ${others}`;
  };
  return {
    estimate: `About ${formatBytes(est.total)} for this run, by estimate.`,
    parts: run.mode === 'sandpile'
      ? `Frames: ${count(run.size)}${run.dims === 3 ? '³' : '²'} × ${count(est.frames)} = ${formatBytes(est.grids)}. `
        + `Points: at most ${formatCount(est.cells)}, built for the frame shown, ${formatBytes(est.cellBytes)}. `
        + `View: ${formatBytes(est.view)}.`
      : `Grids: ${count(run.size)}³ × ${count(est.frames)} = ${formatBytes(est.grids)}. `
        + `Live cells: about ${formatCount(est.cells)} in all generations, ${formatBytes(est.cellBytes)}. `
        + `View: ${formatBytes(est.view)}.`,
    cellsNote: run.mode === 'gameOfLife'
      ? 'Live cells are a guess before the run: under the default rules a pattern widens by about '
        + '0.4 cells a generation, with about 30% of it alive. Other rules can hold far fewer, or more.'
      : null,
    suggestions: [
      { label: `Typical laptop (${formatBytes(LAPTOP_BYTES)})`, text: range(LAPTOP_BYTES) },
      { label: `Strong desktop (${formatBytes(DESKTOP_BYTES)})`, text: range(DESKTOP_BYTES) },
    ],
    past: 'Past them, the run takes longer to compute, the view stutters as it draws more cells, '
      + 'and at last the browser refuses the memory, which stops the run with a message, or closes '
      + `the tab, which no page can catch. Above ${formatBytes(CONFIRM_BYTES)}, Apply asks first.`,
  };
}

/** The sandpile's Initial Sand popover, flat (2) or in 3D (3): the limit on grains, and why. */
export function sandAdvice(dims = 2) {
  const most = count(MAX_GRAINS[dims]);
  const growth = dims === 3
    ? `in 3D that grows a little faster than the grains, so ${most} settle in a few seconds`
    : `on a flat pile that grows with the square of the grains, so ${most} settle in a few `
      + 'seconds and ten times as many would take minutes';
  return 'The initial sand settles before generation 0, and every generation drops its grains at '
    + `the centre. A run drops at most ${most} grains in all: however they are dropped, they `
    + `topple about as often, and ${growth}. Grains that reach the edge fall off.`;
}

/** What Apply says before a run over CONFIRM_BYTES. */
export function confirmText(run) {
  const { total } = estimateRun(run);
  return `This run, ${describeRun(run)}, needs about ${formatBytes(total)} by estimate, more than `
    + `${formatBytes(CONFIRM_BYTES)}. On a typical laptop it may slow the page to a crawl, or the `
    + 'browser may close the tab. Run it anyway?';
}

/** What the page says when a run's memory was refused. */
export function outOfMemoryText(run) {
  const { total } = estimateRun(run);
  return `The browser refused the memory for ${describeRun(run)} (about ${formatBytes(total)} by `
    + 'estimate), so the run stopped. Open the settings to choose a smaller size or fewer generations.';
}

/** Whether `err` is the browser refusing memory: an allocation that failed or was too large. */
export function isOutOfMemory(err) {
  return err instanceof RangeError;
}
