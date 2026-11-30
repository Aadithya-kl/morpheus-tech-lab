// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's run loop (#212), on a fake clock: playing at a rate and flat out, playing
// backward down to generation 0, stepping and jumping, with the frames it posts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlatLoop } from '../../src/flat/loop.js';
import { Board, place } from '../../src/flat/board.js';
import { CONWAY } from '../../src/flat/rules.js';
import { parseRle, PATTERNS } from '../../src/guide/automata.js';

// A loop on a fake clock. `tick` ms pass on each reading of the clock, so flat-out work takes time.
function harness({ tick = 0 } = {}) {
  let time = 0;
  let queue = [];
  const frames = [];
  const errors = [];
  const loop = new FlatLoop({
    post: (m) => (m.type === 'frame' ? frames : errors).push(m),
    now: () => (time += tick),
    schedule: (fn, ms) => queue.push({ at: time + ms, fn }),
  });
  const advance = (ms) => {
    const end = time + ms;
    for (;;) {
      queue.sort((a, b) => a.at - b.at);
      const next = queue[0];
      if (!next || next.at > end) break;
      queue = queue.slice(1);
      time = Math.max(time, next.at);
      next.fn();
    }
    time = Math.max(time, end);
  };
  return { loop, frames, errors, advance, last: () => frames[frames.length - 1] };
}

function start(loop) {
  const board = new Board(32, 32);
  place(board, parseRle(PATTERNS.rPentomino), 14, 14);
  loop.receive({ type: 'start', width: 32, height: 32, words: board.words, rules: CONWAY, edge: 'wrap' });
  return board;
}

test('a run starts paused at generation 0, with a frame of its seed', () => {
  const { loop, last } = harness();
  const board = start(loop);
  assert.equal(last().generation, 0);
  assert.equal(last().playing, false);
  assert.equal(last().live, 5);
  assert.deepEqual(last().words, board.words);
});

test('playing at 10 generations a second makes about 10 in a second', () => {
  const { loop, advance, last } = harness();
  start(loop);
  loop.receive({ type: 'rate', rate: 10 });
  loop.receive({ type: 'play', direction: 1 });
  advance(1000);
  assert.ok(last().generation >= 9 && last().generation <= 11, `generation ${last().generation}`);
  loop.receive({ type: 'pause' });
  const at = last().generation;
  advance(1000);
  assert.equal(last().generation, at);
  assert.equal(last().playing, false);
  assert.equal(last().reached, at);
});

test('flat out, it works in slices and posts at most about 60 frames a second', () => {
  const { loop, advance, frames, last } = harness({ tick: 0.25 });
  start(loop);
  loop.receive({ type: 'rate', rate: null });
  loop.receive({ type: 'play', direction: 1 });
  advance(500);
  assert.ok(last().generation > 100, `generation ${last().generation}`);
  assert.ok(frames.length <= 40, `${frames.length} frames in half a second`);
});

test('flat out at hundreds of thousands of generations a second, the rate shown keeps one entry a turn (#215)', () => {
  // Rule 30 (1D) makes a row in well under a microsecond: a timestamp per generation, dropped one
  // shift() at a time, once stalled the Worker
  const { loop, advance, last } = harness({ tick: 0.0005 });
  const seed = new Board(64, 8);
  seed.set(32, 0, 1);
  loop.receive({ type: 'start', automaton: 'rule30', width: 64, height: 8, edge: 'wrap', rules: null, words: seed.words });
  loop.receive({ type: 'rate', rate: null });
  loop.receive({ type: 'play', direction: 1 });
  advance(1500);
  assert.ok(last().generation > 100_000, `generation ${last().generation}`);
  assert.ok(loop.measured.length < 200, `${loop.measured.length} entries`);
  assert.ok(last().rate > 50_000 && last().rate <= last().generation, `rate ${last().rate}`);
});

test('playing backward stops at generation 0', () => {
  const { loop, advance, last } = harness();
  start(loop);
  loop.receive({ type: 'seek', generation: 25 });
  assert.equal(last().generation, 25);
  loop.receive({ type: 'rate', rate: 50 });
  loop.receive({ type: 'play', direction: -1 });
  advance(2000);
  assert.equal(last().generation, 0);
  assert.equal(last().playing, false);
  assert.equal(last().live, 5);
});

test('a step goes one generation either way, and only while paused', () => {
  const { loop, frames, last } = harness();
  start(loop);
  loop.receive({ type: 'step', direction: 1 });
  loop.receive({ type: 'step', direction: 1 });
  assert.equal(last().generation, 2);
  const two = last().words;
  loop.receive({ type: 'step', direction: 1 });
  loop.receive({ type: 'step', direction: -1 });
  assert.equal(last().generation, 2);
  assert.deepEqual(last().words, two);
  loop.receive({ type: 'play', direction: 1 });
  const count = frames.length;
  loop.receive({ type: 'step', direction: 1 });
  assert.equal(frames.length, count, 'no step while playing');
});

test('a refused command posts an error and stops the run', () => {
  const { loop, errors } = harness();
  start(loop);
  loop.receive({ type: 'seek', generation: -5 });
  assert.equal(errors.length, 0, 'a seek below 0 goes to 0');
  loop.receive({ type: 'nonsense' });
  assert.equal(errors.length, 1);
  loop.receive({ type: 'start', width: 2, height: 2, words: new Uint32Array(2), rules: CONWAY, edge: 'wrap' });
  assert.equal(errors.length, 2);
});
