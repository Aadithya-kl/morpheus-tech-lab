// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's Game of Life computer (#239, #245): an 8 × 8 board of Life cells (lifeCell.js)
// that wraps at its edges, each cell's state a stream of pulses round a loop, one lap a
// generation of Life, shown on a screen of lamps. Built with builder.js. No DOM, no `state`, so
// the tests run it against the lab's own Game of Life.
//
// The board. Cell (i, j), Life's column i and row j, sits in a block of PZ rows and PY layers:
// columns along z, rows along y, every cell's logic running along +x from one column of entries,
// x = XE. A cell's state is a pulse in every slot of its loop while it is alive, none while it is
// dead. The loop: out of the cell's logic at its east end, up into a channel two layers above
// it, back west over the cell and the links, round at the west end, and east again as the cell's
// trunk, which forks to the 9 cells that read it, its 8 neighbours and itself.
//
// The links. Every link runs forward, one cell along x a step, so a pulse keeps its lag, and all
// of them leave their forks on one column and reach their entries on another: whatever its
// length, every cell's 9 inputs arrive level, as its logic needs. A link carries its source's
// state to one of its target's entries, the one for the neighbour it is (di, dj). Each link goes
// through the same stages, each in its own stretch of x, so that wires that move only ever move
// side by side:
//   comb      the trunk, in layer COMB, sends a branch to each of 9 rows, one row for each kind
//             of link: what neighbour it is, and which way it will go in y;
//   stage z   each link drops to a layer for what neighbour it is and which way it goes in z, and
//             moves to its target's column of blocks: every link in one layer moves the same way
//             and as far, in step, so none crosses another;
//   stage y   each link rises or drops to its entry's band, and moves to its target's row of
//             blocks, along its own row, again in step with every link in that row;
//   last      each link turns along z to its entry's row, its band holding just 3 links, one
//             after another, the one ahead first: diagonals side by side 2 rows apart touch.
// The board wraps: a link from the last column to the first moves the whole board's width the
// other way, in a layer of its own, and likewise in y.
//
// The seed. Each slot of a loop is its own copy of the board, and every copy is the seed: the
// circuit starts as the board would be had each live cell's logic sent out the seed for one whole
// lap, which is worked out by running it so, a pulse a slot into each live cell's loop, for a
// lap. At generation 0 every loop holds the seed, and the lamps show it.
//
// The screen. Each cell's state also runs east past the machine and into a lamp, a wire that
// zigzags down a square of 12 × 11 cells on a screen facing -z, the x-y plane z = SCREEN_Z, and
// back up it two cells behind, between the first one's runs: Life's
// columns along -x and its rows down y, so that seen from in front, as the view starts, the
// board reads as Life's does, row 0 at the top and column 0 on the left.

import { Builder, forwardPath, pathCells, pulseTime, PERIOD } from './builder.js';
import { HEAD, TAIL, WireStepper } from './circuit.js';
import { placeLifeCell, BAND, CELL_LAG, CELL_LAYERS, CELL_ROWS } from './lifeCell.js';

/** The board's side, in cells. */
export const SIDE = 8;
/** Rows and layers between one cell and the next. */
export const PZ = 34;
export const PY = 14;

const Z0 = 2; // the first block's first row
const SCREEN_Z = 0; // the lamps' plane
const LAMP = 14; // the lamps' pitch along x
const TRUNK = 30; // the row a trunk runs along, and the loop's channel over it
const COMB = 10; // the trunk's layer
const CHANNEL = 12; // the loop's channel back west
// A link's entry: its band by dj, its row by di; the cell's own state is (0, 0), entry 8
const ENTRY_BAND = { '-1': 0, 1: 1, 0: 2 };
const ENTRY_ROW = { '-1': 0, 1: 19, 0: 26 };
const PLACE = { '-1': 0, 1: 1, 0: 2 }; // a link's place in its group of rows, as its entry row's
// Stage z's layers, by what neighbour a link is (di) and which way it moves along z
const Z_LAYER = { '0:0': 0, '-1:-1': 2, '-1:1': 4, '1:1': 6, '1:-1': 8 };
// Stage y's groups of 3 rows, by dj and which way a link moves along y
const Y_GROUP = { '0:0': 0, '-1:-1': 1, '-1:1': 2, '1:1': 3, '1:-1': 4 };

/** The cell's logic, built once and copied into each block. */
let template = null;
function cellTemplate() {
  if (!template) {
    const b = new Builder(412, CELL_LAYERS + 4, CELL_ROWS + 8);
    const cell = placeLifeCell(b, [1, 0, 4]);
    template = { sketch: b.sketch, cell, at: [1, 0, 4] };
  }
  return template;
}

/** A forward wire's cells through `points`, each step one cell along +x; the first and last left out. */
function forwardCells(points) {
  const cells = pathCells(points);
  let x = points[0][0];
  for (const c of cells) {
    if (c[0] !== ++x) throw new Error(`A link fails to run forward at (${c.join(', ')}).`);
  }
  if (points[points.length - 1][0] !== x + 1) throw new Error('A link fails to run forward to its end.');
  return cells;
}

/**
 * Builds the computer.
 * @param {{seed?: number[][]}} [options] - seed: the board's live cells, as [column, row]
 * @returns {{sketch: import('./sketch.js').Sketch, lap: number, side: number, states:
 *   number[][][], lamps: number[][][], camera: object}} lap: a generation of Life, in generations of
 *   Wireworld; states: for each [column][row], the cell where its state leaves its logic, which
 *   carries generation 1 in the first lap from generation 0, 2 in the next, and so on; lamps:
 *   where its lamp starts; camera: for the view, the screen from in front
 */
export function lifeComputer({ seed = [] } = {}) {
  const n = SIDE;
  for (const [i, j] of seed) {
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= n || j >= n) {
      throw new RangeError(`A seed cell is a column and a row from 0 to ${n - 1}, not (${i}, ${j}).`);
    }
  }
  const { sketch: cellSketch, cell, at: cellAt } = cellTemplate();
  const zc = (i) => Z0 + PZ * (n - 1 - i);
  const yc = (j) => PY * (n - 1 - j);

  // x: the west turn, the trunk and its comb, stage z, stage y, the last turns, the cells, the screen
  const XW = 2;
  const X1 = XW + 12; // the trunk's lag, which makes a lap whole slots, is taken before here
  const FORK = X1 + 2; // the comb's first fork; one every 4 columns after it
  const TURN = FORK + 4 * 7 + 4; // where the trunk itself turns to its own row
  const XR1 = TURN + TRUNK + 2; // the comb is done: down to stage z's layers
  const XZ0 = XR1 + COMB + 1;
  const XZ1 = XZ0 + PZ * (n - 1) + 1;
  const XR2 = XZ1 + 1; // up or down to the entries' bands
  const XY0 = XR2 + 2 * BAND + 1;
  const XY1 = XY0 + PY * (n - 1) + 1;
  const XE = XY1 + 4 + TRUNK + 2; // the last turns, staggered by up to 4
  const XO = XE + cell.output[0] - cellAt[0];
  const XS = XO + 8; // the screen's west edge: lamps from here east
  const width = XS + LAMP * n + 2;
  const b = new Builder(width, PY * n, Z0 + PZ * n);
  const s = b.sketch;

  // The cells' logic, and each cell's way out: the output on to D, where it forks east to the
  // lamp and up into the loop's channel
  const blocks = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const y = yc(j);
      const z = zc(i);
      s.stamp(cellSketch, XE - cellAt[0], y - cellAt[1], z - cellAt[2]);
      const out = [XO, y, z + 6];
      const D = [XO + 2, y, z + 6];
      s.set(XO + 1, y, z + 6);
      s.set(...D);
      // The lamp: east along the cell's row, up past the top of its square at x0 - 1, along -z
      // to the screen, and down the square in a zigzag, a run along x every second layer; then
      // back up it two cells behind, in the layers between, so that from in front it is solid
      const x0 = XS + LAMP * (n - 1 - i) + 1;
      const lamp = [[x0 - 1, y, z + 6], [x0 - 1, y + 11, z + 6], [x0 - 1, y + 11, SCREEN_Z + 1], [x0, y + 10, SCREEN_Z]];
      const zigzag = (front, layers) => layers.forEach((layer, k) => {
        const [from, to] = k % 2 === 0 ? [x0, x0 + 9] : [x0 + 9, x0];
        lamp.push([from, y + layer, front], [to, y + layer, front]);
        const next = layers[k + 1];
        if (next !== undefined) lamp.push([to + (to > from ? 1 : -1), y + (layer + next) / 2, front]);
      });
      zigzag(SCREEN_Z, [10, 8, 6, 4, 2, 0]);
      lamp.push([x0 - 1, y, SCREEN_Z + 1]);
      zigzag(SCREEN_Z + 2, [1, 3, 5, 7, 9]);
      b.draw([...pathCells([D, ...lamp]), lamp[lamp.length - 1]], D, null);
      // The loop: up past the cell's end, into the channel, back west, round at the west end and
      // down to S, where the trunk starts east
      const S = [XW, y + COMB, z + TRUNK];
      s.set(...S);
      const back = [D, [XO + 4, y + 2, z + 6], [XO + 5, y + 3, z + 6], [XO + 5, y + CHANNEL - 1, z + 6], [XO + 4, y + CHANNEL, z + 6],
        [XO + 4 - (TRUNK - 6), y + CHANNEL, z + TRUNK], [XW, y + CHANNEL, z + TRUNK], [XW - 1, y + CHANNEL - 1, z + TRUNK], S];
      b.draw(pathCells(back), D, S, 2);
      blocks.push({ i, j, y, z, out, D, S, lampStart: [x0, y + 10, SCREEN_Z] });
    }
  }

  // A lap: the loop from D round to S, then forward to the entries, through the logic and out to
  // D. Its trunk takes the lag that makes it whole slots
  const { D: d0, S: s0 } = blocks[0];
  const loop = pulseTime(s, d0, s0) + (XE - XW) + (XO - XE) + CELL_LAG + 2;
  const tune = (PERIOD - (loop % PERIOD)) % PERIOD;
  const lap = loop + tune;

  // The links: each cell's trunk, its comb, and a link to each of the 9 cells that read it.
  // The 3 links in a band turn to their entries' rows one after another, the one ahead first:
  // two diagonals side by side two rows apart would touch
  const stagger = (q, ez) => {
    const place = (q % 6) / 2;
    return ez > q ? 2 * (2 - place) : ez < q ? 2 * place : 0;
  };
  const entryOf = (k) => cell.entries[k].map((c, a) => c - cellAt[a]); // an entry, in its block
  const entryIndex = (di, dj) => cell.entries.findIndex((e) => e[1] - cellAt[1] === BAND * ENTRY_BAND[dj] && e[2] - cellAt[2] === ENTRY_ROW[di]);
  for (const { i, j, y, z, S } of blocks) {
    const links = [];
    for (const di of [-1, 0, 1]) {
      for (const dj of [-1, 0, 1]) {
        const it = (i - di + n) % n;
        const jt = (j - dj + n) % n;
        const dz = zc(it) - z;
        const dy = yc(jt) - y;
        const lz = Z_LAYER[`${di}:${Math.sign(dz)}`];
        const q = 6 * Y_GROUP[`${dj}:${Math.sign(dy)}`] + 2 * PLACE[di];
        const k = entryIndex(di, dj);
        const [, ey, ez] = entryOf(k);
        const band = ey;
        const entry = [XE, yc(jt) + ey, zc(it) + ez];
        // From the comb's row q on: stage z, stage y, the last turn
        const after = [
          [XR1, y + COMB, z + q], [XR1 + COMB, y + lz, z + q], [XZ0, y + lz, z + q], [XZ1, y + lz, z + dz + q],
          [XR2, y + lz, z + dz + q], [XR2 + 2 * BAND, y + band, z + dz + q], [XY0, y + band, z + dz + q],
          [XY1, y + dy + band, z + dz + q], [XY1 + stagger(q, ez), y + dy + band, z + dz + q],
          [XE - 1, y + dy + band, z + dz + ez], entry,
        ];
        links.push({ q, after, entry });
      }
    }
    links.sort((p, r) => p.q - r.q);
    // The trunk is the link to the nearest row; the others branch off it, the furthest first
    const trunk = links.pop();
    const T1 = [X1, y + COMB, z + TRUNK];
    const trunkCells = [...forwardPath(S, T1, tune, -1), T1, ...forwardCells([T1, [TURN, y + COMB, z + TRUNK], ...trunk.after])];
    b.draw(trunkCells, S, trunk.entry);
    links.forEach((link, k) => {
      const fork = [FORK + 4 * k, y + COMB, z + TRUNK];
      b.draw(forwardCells([fork, ...link.after]), fork, link.entry, 2);
    });
  }

  // The seed: each live cell's logic sends out a pulse every slot for one lap, at D, its tail
  // behind it; the board as it then stands is generation 0
  const { circuit, states } = s.build();
  const index = (c) => circuit.cells.indexOf(s.index(...c));
  const live = seed.map(([i, j]) => blocks.find((k) => k.i === i && k.j === j));
  const inject = live.map(({ D, out }) => [index(D), index([out[0] + 1, out[1], out[2]])]);
  const stepper = new WireStepper(circuit, states);
  for (let t = 0; t < lap; t++) {
    if (t % PERIOD === 0 && inject.length) {
      const now = stepper.states;
      for (const [h, tail] of inject) {
        now[h] = HEAD;
        now[tail] = TAIL;
      }
      stepper.load(now);
    }
    stepper.step();
  }
  s.grid.set(circuit.toGrid(stepper.states));

  const outs = [];
  const lamps = [];
  for (let i = 0; i < n; i++) {
    outs.push([]);
    lamps.push([]);
    for (let j = 0; j < n; j++) {
      const k = blocks.find((q) => q.i === i && q.j === j);
      outs[i].push(k.D);
      lamps[i].push(k.lampStart);
    }
  }
  const camera = { look: 'front', box: { min: [XS, 0, SCREEN_Z], max: [width - 1, PY * n - 1, SCREEN_Z + 2] } };
  return { sketch: s, lap, side: n, states: outs, lamps, camera };
}

/** The gallery's seeds, as [column, row]: a glider, a blinker and a B-heptomino. */
export const LIFE_SEEDS = Object.freeze({
  glider: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  blinker: [[3, 4], [4, 4], [5, 4]],
  'b-heptomino': [[2, 3], [4, 3], [5, 3], [2, 4], [3, 4], [4, 4], [3, 5]],
});

// Each machine is built once a page: its seed's simulated lap takes a moment
const built = new Map();
function lifeDemo(seedName) {
  if (!built.has(seedName)) {
    const m = lifeComputer({ seed: LIFE_SEEDS[seedName] });
    built.set(seedName, m);
  }
  const m = built.get(seedName);
  // A copy each time, so that nothing done with one changes the next
  const sketch = Object.assign(Object.create(Object.getPrototypeOf(m.sketch)), m.sketch, { grid: m.sketch.grid.slice() });
  const probes = { outputs: {} };
  m.states.forEach((col, i) => col.forEach((c, j) => { probes.outputs[`cell${i},${j}`] = c; }));
  return { sketch, probes, lap: m.lap, camera: m.camera, wire: 0.2 };
}

const NOTE = 'A computer that plays Game of Life, B3/S23, on an 8 × 8 board that wraps at its edges, built of nothing but Wireworld\'s wire. Each of its 64 cells is 39 of the gallery\'s parts: adders count its neighbours, and gates decide. Each cell\'s state goes round a loop of wire, a pulse every 6 generations while it is alive, and one lap of 1,782 generations is one generation of Life. Its links carry each state to the 8 neighbours, the ones across the edges included. The screen in front shows the board, a lamp a cell, row 0 at the top.';

/** The Game of Life computer in the Circuit popover, after the gallery, one entry a seed. */
export const LIFE_EXAMPLES = [
  { id: 'life', name: 'Game of Life computer', seed: 'glider', note: `${NOTE} It starts with a glider, which crosses the board and comes back every 32 generations.` },
  { id: 'life-blinker', name: 'Game of Life computer: blinker', seed: 'blinker', note: `${NOTE} It starts with a blinker, which turns every generation.` },
  { id: 'life-b-heptomino', name: 'Game of Life computer: B-heptomino', seed: 'b-heptomino', note: `${NOTE} It starts with a B-heptomino, which changes for 81 generations before it settles into a block.` },
].map(({ seed, ...entry }) => ({ ...entry, demo: () => lifeDemo(seed), build: () => lifeDemo(seed).sketch, view: () => lifeDemo(seed) }));
