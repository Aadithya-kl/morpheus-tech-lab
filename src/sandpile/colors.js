// SPDX-License-Identifier: Apache-2.0
//
// The sandpile's colours (#219), as 0xRRGGBB numbers, for the point cloud and the cell wireframes
// alike (simulationModel.js). A flat pile's grains are coloured by their height in the column: a
// settled cell is at most 3 grains tall, so heights 0 to 3 have colours of their own, a grain at 4
// (the threshold, about to topple) is white, and anything above fades to light grey.
//
// A 3D pile's cells are coloured by their count (#229): a settled cell holds 1 to 5 grains, each
// with its own colour, from cool to warm, and a cell holding 6 or more (about to topple) is white.

const BY_HEIGHT = [0x1a237e, 0x4caf50, 0x9c27b0, 0xffd700, 0xffffff];
const WHITE = 0xffffff;
const LIGHT_GREY = 0xe0e0e0;
// Heights above the threshold reach LIGHT_GREY this many grains up
const FADE = 10;

/** The colour of a flat pile's grain at `height` (0 at the bottom of its column). */
export function grainColor(height) {
  if (height < BY_HEIGHT.length) return BY_HEIGHT[height];
  return mix(WHITE, LIGHT_GREY, Math.min(1, (height - (BY_HEIGHT.length - 1)) / FADE));
}

/** `a` blended toward `b` by `t`, channel by channel. */
function mix(a, b, t) {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const ca = (a >> shift) & 0xff;
    const cb = (b >> shift) & 0xff;
    out |= Math.round(ca + (cb - ca) * t) << shift;
  }
  return out;
}

const BY_COUNT = [0x3f51b5, 0x26a69a, 0x8bc34a, 0xffc107, 0xff5722];

/** The colour of a 3D pile's cell holding `count` grains (1 or more). */
export function countColor(count) {
  return count > BY_COUNT.length ? WHITE : BY_COUNT[count - 1];
}
