// SPDX-License-Identifier: Apache-2.0
//
// The sandpile's engine (#219): grains conserved, the order of topplings not mattering, the
// engine against the reference, and a published fact about recurrent piles.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pile, gpuPays, settleCost } from '../../src/sandpile/pile.js';
import { referencePile, referenceSettle } from '../../src/sandpile/reference.js';
import { runSandpile, startPile, runFrom, pointCapacity, stackCap, FRAME_MAX } from '../../src/sandpile/run.js';
import { sandpileFrames, sandpileSize } from '../../src/memoryAdvice.js';

/** A small seeded random number generator (mulberry32), so the tests repeat. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random counts for a pile of `cells`, each from 0 to `most`. */
function randomCounts(rand, cells, most) {
  return Array.from({ length: cells }, () => Math.floor(rand() * (most + 1)));
}

test('grains are conserved: those kept plus those fallen off equal those dropped', () => {
  for (const [size, grains] of [[1, 7], [2, 50], [9, 1000], [21, 5000], [5, 100_000]]) {
    const pile = new Pile(size, 2);
    pile.drop(pile.centre(), grains);
    pile.settle();
    assert.equal(pile.grains() + pile.lost, grains, `size ${size}, ${grains} grains`);
    assert.ok(pile.counts.every((c) => c < 4), 'settled: every cell under the threshold');
  }
});

test('the edge is open: a single cell gives every grain it topples away', () => {
  const pile = new Pile(1, 2);
  pile.drop(0, 13);
  pile.settle();
  assert.equal(pile.counts[0], 1);
  assert.equal(pile.lost, 12);
});

test('the engine settles every pile to exactly what the reference does', () => {
  const rand = random(219);
  for (let k = 0; k < 40; k++) {
    const size = 1 + Math.floor(rand() * 7);
    const counts = randomCounts(rand, size * size, 12);
    const pile = new Pile(size, 2);
    pile.load(counts);
    const topplings = pile.settle();
    const ref = referencePile(size, 2);
    ref.cells = counts.slice();
    const refTopplings = referenceSettle(ref);
    assert.deepEqual(Array.from(pile.counts), ref.cells, `pile ${k}, size ${size}`);
    assert.equal(pile.lost, ref.lost, `pile ${k}: grains lost`);
    assert.equal(topplings, refTopplings, `pile ${k}: topplings`);
  }
});

test('the order of topplings does not change the settled pile', () => {
  const rand = random(1987);
  for (let k = 0; k < 20; k++) {
    const size = 2 + Math.floor(rand() * 5);
    const counts = randomCounts(rand, size * size, 9);
    const settled = [];
    for (let o = 0; o < 4; o++) {
      const order = counts.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { // shuffle
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const ref = referencePile(size, 2);
      ref.cells = counts.slice();
      const topplings = referenceSettle(ref, order);
      settled.push({ cells: ref.cells, lost: ref.lost, topplings });
    }
    for (const other of settled.slice(1)) assert.deepEqual(other, settled[0], `pile ${k}`);
  }
});

test('dropping grains one at a time settles to the same pile as dropping them at once', () => {
  const once = new Pile(15, 2);
  once.drop(once.centre(), 700);
  once.settle();
  const slowly = new Pile(15, 2);
  for (let g = 0; g < 700; g++) {
    slowly.drop(slowly.centre(), 1);
    slowly.settle();
  }
  assert.deepEqual(slowly.counts, once.counts);
  assert.equal(slowly.topplings, once.topplings, 'the same topplings in all');
});

test('a pile dropped at the centre keeps the square\'s symmetry', () => {
  const size = 41;
  const pile = new Pile(size, 2);
  pile.drop(pile.centre(), 2 ** 12);
  pile.settle();
  const at = (x, y) => pile.counts[pile.index(x, y)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = at(x, y);
      assert.equal(at(size - 1 - x, y), c);
      assert.equal(at(x, size - 1 - y), c);
      assert.equal(at(y, x), c);
    }
  }
});

/** The determinant of an integer matrix, exactly (Bareiss elimination, in BigInt). */
function determinant(rows) {
  const m = rows.map((r) => r.map(BigInt));
  const n = m.length;
  let sign = 1n;
  let prev = 1n;
  for (let k = 0; k < n - 1; k++) {
    if (m[k][k] === 0n) {
      const swap = m.findIndex((r, i) => i > k && r[k] !== 0n);
      if (swap < 0) return 0n;
      [m[k], m[swap]] = [m[swap], m[k]];
      sign = -sign;
    }
    for (let i = k + 1; i < n; i++) {
      for (let j = k + 1; j < n; j++) m[i][j] = (m[i][j] * m[k][k] - m[i][k] * m[k][j]) / prev;
    }
    prev = m[k][k];
  }
  return sign * m[n - 1][n - 1];
}

test('on a 3 × 3 grid, the recurrent piles number as many as the spanning trees', () => {
  // Dhar (1990): the recurrent piles of a sandpile with an open edge are as many as the spanning
  // trees of the grid with its edge cells joined to one sink, which by the matrix-tree theorem
  // is the determinant of the grid's Laplacian. Both are counted here from scratch.
  const size = 3;
  const cells = size * size;
  const laplacian = Array.from({ length: cells }, (_, i) => Array.from({ length: cells }, (_, j) => {
    if (i === j) return 4;
    const [xi, yi, xj, yj] = [i % size, Math.floor(i / size), j % size, Math.floor(j / size)];
    return Math.abs(xi - xj) + Math.abs(yi - yj) === 1 ? -1 : 0;
  }));
  const trees = determinant(laplacian);

  // A stable pile is recurrent exactly when adding one grain for each side a cell has on the
  // edge, and settling, makes every cell topple once and gives the pile back (the burning test)
  const pile = new Pile(size, 2);
  const edgeSides = Array.from({ length: cells }, (_, i) => {
    const x = i % size;
    const y = Math.floor(i / size);
    return (x === 0) + (x === size - 1) + (y === 0) + (y === size - 1);
  });
  let recurrent = 0;
  const counts = new Array(cells);
  for (let code = 0; code < 4 ** cells; code++) {
    for (let i = 0, c = code; i < cells; i++, c >>= 2) counts[i] = c & 3;
    pile.load(counts.map((c, i) => c + edgeSides[i]));
    pile.topplings = 0;
    pile.settle();
    if (pile.topplings === cells && counts.every((c, i) => pile.counts[i] === c)) recurrent++;
  }
  assert.equal(BigInt(recurrent), trees);
  assert.equal(recurrent, 100_352);
});

test('a run: generation 0 settled, a drop frame only before an avalanche, no frame repeated', () => {
  const frames = runSandpile({ size: 25, generations: 400, initialSand: 300 });
  assert.equal(frames[0].generation, 0);
  assert.ok(frames[0].data.every((c) => c < 4), 'generation 0 is settled');
  assert.equal(frames.at(-1).generation, 400);
  for (let k = 1; k < frames.length; k++) {
    assert.notDeepEqual(frames[k].data, frames[k - 1].data, `frame ${k} repeats the one before`);
    const g = frames[k].generation;
    const settled = frames[k].data.every((c) => c < 4);
    if (!settled) {
      assert.equal(frames[k + 1].generation, g, 'a drop frame is followed by its settled frame');
      assert.ok(frames[k + 1].data.every((c) => c < 4));
    }
  }
  assert.equal(frames.length, sandpileFrames({ generations: 400, perGeneration: 1 }), 'the estimate is exact');
  assert.equal(runSandpile({ size: 31, generations: 300, perGeneration: 6 }).length,
    sandpileFrames({ generations: 300, perGeneration: 6 }), 'every drop of 4 or more topples');
});

test('a frame keeps one layer, one byte a cell, and builds its points when read', () => {
  const [frame] = runSandpile({ size: 9, generations: 0, initialSand: 100 });
  assert.equal(frame.data.length, 81);
  const grains = frame.data.reduce((a, b) => a + b, 0);
  assert.equal(frame.active.length, grains, 'a point for every grain');
  for (const [x, y, h] of frame.active) assert.ok(h < frame.count(x, y));
  assert.notEqual(frame.active, frame.active, 'built on each read, never stored');
  // A drop frame's centre is clipped for the picture, and its column capped
  const big = runSandpile({ size: 5, generations: 1, perGeneration: 1000 });
  assert.equal(big[1].count(2, 2), FRAME_MAX);
  assert.ok(big[1].active.length <= pointCapacity(5, 2));
  assert.equal(big[1].active.filter(([x, y]) => x === 2 && y === 2).length, stackCap(5));
});

test('the suggested size holds every grain', () => {
  for (const grains of [1000, 10_000]) {
    const size = sandpileSize(grains);
    const pile = new Pile(size, 2);
    pile.drop(pile.centre(), grains);
    pile.settle();
    assert.equal(pile.lost, 0, `${grains} grains at size ${size}`);
  }
});

test('grains a cell can hold are bounded, and a drop past them is refused', () => {
  const pile = new Pile(3, 2);
  pile.drop(0, 0xfffffff0);
  assert.throws(() => pile.drop(0, 0x20), RangeError);
  assert.throws(() => new Pile(0, 2), RangeError);
  assert.throws(() => new Pile(4, 4), RangeError);
});

// ---- The 3D pile (#229) ----

test('3D: grains are conserved, and every settled cell holds under 6', () => {
  for (const [size, grains] of [[1, 20], [3, 500], [9, 10_000], [15, 60_000]]) {
    const pile = new Pile(size, 3);
    pile.drop(pile.centre(), grains);
    pile.settle();
    assert.equal(pile.grains() + pile.lost, grains, `size ${size}, ${grains} grains`);
    assert.ok(pile.counts.every((c) => c < 6));
  }
});

test('3D: the engine settles every pile to exactly what the reference does', () => {
  const rand = random(229);
  for (let k = 0; k < 30; k++) {
    const size = 1 + Math.floor(rand() * 4);
    const counts = randomCounts(rand, size ** 3, 16);
    const pile = new Pile(size, 3);
    pile.load(counts);
    const topplings = pile.settle();
    const ref = referencePile(size, 3);
    ref.cells = counts.slice();
    const refTopplings = referenceSettle(ref);
    assert.deepEqual(Array.from(pile.counts), ref.cells, `pile ${k}, size ${size}`);
    assert.equal(pile.lost, ref.lost, `pile ${k}: grains lost`);
    assert.equal(topplings, refTopplings, `pile ${k}: topplings`);
  }
});

test('3D: the order of topplings does not change the settled pile', () => {
  const rand = random(6);
  for (let k = 0; k < 10; k++) {
    const size = 2 + Math.floor(rand() * 3);
    const counts = randomCounts(rand, size ** 3, 12);
    const settled = [];
    for (let o = 0; o < 3; o++) {
      const order = counts.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const ref = referencePile(size, 3);
      ref.cells = counts.slice();
      settled.push({ cells: ref.cells, lost: ref.lost, topplings: referenceSettle(ref, order) });
    }
    for (const other of settled.slice(1)) assert.deepEqual(other, settled[0], `pile ${k}`);
  }
});

test('3D: dropping grains a few at a time settles to the same pile as at once', () => {
  const once = new Pile(13, 3);
  once.drop(once.centre(), 5000);
  once.settle();
  const slowly = new Pile(13, 3);
  for (let g = 0; g < 50; g++) {
    slowly.drop(slowly.centre(), 100);
    slowly.settle();
  }
  assert.deepEqual(slowly.counts, once.counts);
  assert.equal(slowly.topplings, once.topplings);
});

test("3D: a pile dropped at the centre keeps the cube's symmetry", () => {
  const size = 21;
  const pile = new Pile(size, 3);
  pile.drop(pile.centre(), 20_000);
  pile.settle();
  const at = (x, y, z) => pile.counts[pile.index(x, y, z)];
  const m = size - 1;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const c = at(x, y, z);
        assert.equal(at(m - x, y, z), c);
        assert.equal(at(x, y, m - z), c);
        assert.equal(at(y, x, z), c);
        assert.equal(at(z, y, x), c);
      }
    }
  }
});

test('on a 2 × 2 × 2 cube, the recurrent piles number as many as the spanning trees', () => {
  // As on the 3 × 3 grid: Dhar's burning test over every stable pile, against the determinant of
  // the Laplacian with every cell's missing neighbours joined to the sink: 6I − A, A the cube
  // graph's adjacency. A's eigenvalues are 3, 1, 1, 1, −1, −1, −1, −3, so the determinant is
  // 3 · 5³ · 7³ · 9 = 1,157,625.
  const size = 2;
  const cells = size ** 3;
  const coords = (i) => [i % 2, (i >> 1) % 2, i >> 2];
  const laplacian = Array.from({ length: cells }, (_, i) => Array.from({ length: cells }, (_, j) => {
    if (i === j) return 6;
    const [a, b] = [coords(i), coords(j)];
    return a.reduce((d, v, k) => d + Math.abs(v - b[k]), 0) === 1 ? -1 : 0;
  }));
  const trees = determinant(laplacian);

  const pile = new Pile(size, 3);
  const edgeSides = new Array(cells).fill(3); // every cell of a 2³ cube has 3 faces on the edge
  let recurrent = 0;
  const counts = new Array(cells);
  for (let code = 0; code < 6 ** cells; code++) {
    for (let i = 0, c = code; i < cells; i++, c = Math.floor(c / 6)) counts[i] = c % 6;
    pile.load(counts.map((c, i) => c + edgeSides[i]));
    pile.topplings = 0;
    pile.settle();
    if (pile.topplings === cells && counts.every((c, i) => pile.counts[i] === c)) recurrent++;
  }
  assert.equal(BigInt(recurrent), trees);
  assert.equal(recurrent, 1_157_625);
});

test('3D: a run keeps a cube a frame, and points one a cell with its count', () => {
  const frames = runSandpile({ size: 11, dims: 3, generations: 60, perGeneration: 50 });
  assert.equal(frames.length, sandpileFrames({ generations: 60, perGeneration: 50, dims: 3 }));
  assert.equal(runSandpile({ size: 15, dims: 3, generations: 600 }).length,
    sandpileFrames({ generations: 600, perGeneration: 1, dims: 3 }), 'one drop in 6 topples');
  const last = frames.at(-1);
  assert.equal(last.data.length, 11 ** 3);
  const points = last.active;
  assert.equal(points.length, last.data.filter((c) => c > 0).length, 'a point for every cell with grains');
  for (const [x, y, z, count] of points) {
    assert.equal(count, last.count(x, y, z));
    assert.ok(count >= 1 && count <= 5);
  }
  assert.ok(points.length <= pointCapacity(11, 3));
  // A drop frame's centre is about to topple: 6 or more
  const drop = frames.find((f, k) => k > 0 && f.data.some((c) => c >= 6));
  assert.ok(drop, 'a drop frame');
});

test('3D: the suggested size holds every grain', () => {
  for (const grains of [1000, 50_000, 200_000]) {
    const size = sandpileSize(grains, 3);
    const pile = new Pile(size, 3);
    pile.drop(pile.centre(), grains);
    pile.settle();
    assert.equal(pile.lost, 0, `${grains} grains at size ${size}`);
  }
});

// ---- Settled elsewhere (#230) ----

test('a run carries on from a pile settled elsewhere, with the same frames', () => {
  for (const run of [
    { size: 41, dims: 2, generations: 300, initialSand: 3000, perGeneration: 2 },
    { size: 17, dims: 3, generations: 80, initialSand: 9000, perGeneration: 40 },
  ]) {
    // Settle the initial sand with the reference, as the GPU would, and hand it over
    const pile = startPile(run);
    const ref = referencePile(run.size, run.dims);
    ref.cells = Array.from(pile.counts);
    referenceSettle(ref);
    pile.settledTo(Uint32Array.from(ref.cells));
    assert.equal(pile.lost, ref.lost, 'the grains that fell off');
    const carried = runFrom(pile, run);
    const plain = runSandpile(run);
    assert.equal(carried.length, plain.length);
    for (let f = 0; f < plain.length; f++) {
      assert.deepEqual(carried[f].data, plain[f].data, `frame ${f}`);
      assert.equal(carried[f].generation, plain[f].generation);
    }
  }
  assert.throws(() => new Pile(3, 2).settledTo(new Uint32Array(9).fill(4)), RangeError, 'unsettled counts');
});

test('the GPU settles only an initial sand big enough to pay', () => {
  assert.equal(gpuPays(1, 2), false, 'a grain a generation');
  assert.equal(gpuPays(5000, 2), false);
  assert.equal(gpuPays(20_000, 2), true);
  assert.equal(gpuPays(10_000, 3), false);
  assert.equal(gpuPays(100_000, 3), true);
  // The estimate is near the real count
  for (const [grains, dims, size] of [[10_000, 2, 81], [100_000, 3, 41]]) {
    const pile = new Pile(size, dims);
    pile.drop(pile.centre(), grains);
    pile.settle();
    const ratio = settleCost(grains, dims) / pile.topplings;
    assert.ok(ratio > 0.8 && ratio < 1.25, `${dims}D, ${grains} grains: ${pile.topplings} topplings`);
  }
});
