// SPDX-License-Identifier: Apache-2.0
//
// The Web Worker that serves one Game of Life 2D run (#212): the page never steps the engine
// itself, so it stays responsive however hard the run works. The loop and its messages are in
// loop.js.

import { FlatLoop } from './loop.js';

const loop = new FlatLoop({
  post: (message, transfer) => self.postMessage(message, transfer ?? []),
  now: () => performance.now(),
  schedule: (fn, ms) => setTimeout(fn, ms),
});

self.onmessage = (event) => loop.receive(event.data);
