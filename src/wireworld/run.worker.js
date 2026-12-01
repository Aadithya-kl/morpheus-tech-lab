// SPDX-License-Identifier: Apache-2.0
//
// The Web Worker that serves one Wireworld 3D run (#220): the flat modes' loop (flat/loop.js)
// over a FlatRun whose engine steps a circuit (engine.js), so the run plays and steps either way
// and jumps to any generation it has reached, as Game of Life 2D's does. The page never steps
// the engine itself.
//
// In:  {type: 'start', width, height, depth, cells, states}, then the loop's commands
// Out: the loop's frames, whose words are the conductors' states, one byte each

import { FlatLoop } from '../flat/loop.js';
import { FlatRun } from '../flat/history.js';
import { wireSeed, WireEngine } from './engine.js';

const loop = new FlatLoop({
  post: (message, transfer) => self.postMessage(message, transfer ?? []),
  now: () => performance.now(),
  schedule: (fn, ms) => setTimeout(fn, ms),
  makeSeed: wireSeed,
  makeRun: (options) => new FlatRun({ ...options, engine: (o) => new WireEngine(o) }),
});

self.onmessage = (event) => loop.receive(event.data);
