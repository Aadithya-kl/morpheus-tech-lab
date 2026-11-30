// SPDX-License-Identifier: Apache-2.0
//
// A sandpile run (#219), precomputed as frames for the 3D view to play.
//
// Generation 0 is the initial sand, settled. Each generation then drops its grains at the centre:
// if they set off an avalanche, one frame shows the pile just after the drop and the next shows
// it settled; if not, only the settled frame is saved, so no two frames in a row are the same.
//
// A frame keeps one byte a cell, and only the cells the pile has: one layer for a flat pile, the
// cube for a 3D one. Settled cells hold fewer grains than the threshold; only the centre of a
// drop frame can hold more, and its byte saves at most 255 of them. That is the picture alone:
// the pile itself (pile.js) keeps every grain. A frame builds its points when it is shown, not
// before, so the run holds no list of points per frame.

import { Pile } from './pile.js';

/** The most grains a frame's byte keeps for one cell. */
export const FRAME_MAX = 255;

/** How many grains tall a flat pile's column is drawn, at most. */
export function stackCap(size) {
  return Math.max(4, size);
}

/** The most points one frame of a run draws, for the point cloud's buffers. */
export function pointCapacity(size, dims) {
  if (dims === 3) return size ** 3;
  // Every cell but the centre holds 3 grains or fewer; the centre's column is capped
  return 3 * size * size + stackCap(size);
}

/** One saved frame of a run. */
export class SandpileFrame {
  /**
   * @param {Pile} pile - copied, clipped to FRAME_MAX a cell
   * @param {number} generation
   */
  constructor(pile, generation) {
    this.size = pile.size;
    this.dims = pile.dims;
    this.threshold = pile.threshold;
    this.generation = generation;
    const data = new Uint8Array(pile.cellCount);
    const counts = pile.counts;
    for (let i = 0; i < data.length; i++) data[i] = counts[i] > FRAME_MAX ? FRAME_MAX : counts[i];
    this.data = data;
  }

  /** The grains a cell holds in this frame (at most FRAME_MAX). */
  count(x, y, z = 0) {
    return this.data[x + y * this.size + z * this.size * this.size];
  }

  /**
   * The points to draw, built on each read. A flat pile gives [x, y, height] for each grain,
   * stacked from height 0 (a column at most stackCap() tall); a 3D pile gives [x, y, z, count]
   * for each cell holding grains.
   */
  get active() {
    const { size, data } = this;
    const points = [];
    if (this.dims === 3) {
      let i = 0;
      for (let z = 0; z < size; z++) {
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++, i++) if (data[i]) points.push([x, y, z, data[i]]);
        }
      }
      return points;
    }
    const cap = stackCap(size);
    let i = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++, i++) {
        const height = Math.min(data[i], cap);
        for (let h = 0; h < height; h++) points.push([x, y, h]);
      }
    }
    return points;
  }
}

/**
 * Runs a sandpile and returns its frames.
 * @param {object} run
 * @param {number} run.size - cells a side
 * @param {2|3} [run.dims] - 2, a flat pile, or 3, a pile in the cube
 * @param {number} run.generations
 * @param {number} [run.initialSand] - grains at the centre before generation 0 settles
 * @param {number} [run.perGeneration] - grains dropped at the centre each generation
 * @returns {SandpileFrame[]}
 */
export function runSandpile(run) {
  return runFrom(startPile(run), run);
}

/** A run's pile with its initial sand dropped at the centre, not yet settled. */
export function startPile({ size, dims = 2, initialSand = 0 }) {
  const pile = new Pile(size, dims);
  pile.drop(pile.centre(), initialSand);
  return pile;
}

/**
 * A run's frames from its pile as startPile() made it, settled or not: the GPU may have settled
 * the initial sand already (src/gpu/sandpile.js, #230), which gives the same pile.
 */
export function runFrom(pile, { generations, perGeneration = 1 }) {
  const centre = pile.centre();
  pile.settle();
  const frames = [new SandpileFrame(pile, 0)];
  for (let g = 1; g <= generations; g++) {
    pile.drop(centre, perGeneration);
    if (pile.isUnstable()) {
      frames.push(new SandpileFrame(pile, g));
      pile.settle();
    }
    frames.push(new SandpileFrame(pile, g));
  }
  return frames;
}
