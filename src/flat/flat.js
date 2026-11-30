// SPDX-License-Identifier: Apache-2.0
//
// The flat modes (#210): Game of Life 2D, and Rule 30 (#215). Like Explore and Contests, they never reach
// initSimulation(): the Mode popover's Apply calls enterFlat() (controls.js), which calls
// startFlat(), and leaving the mode calls stopFlat(). animate() calls flatFrame() and returns
// before the 3D render, so the 3D view waits behind the stage, drawing nothing.
//
// On the CPU, the run lives in a Web Worker (run.worker.js, loop.js), which keeps what it needs
// to go backward (history.js) and posts frames; the page draws the latest one and fills the HUD's
// boxes. On the GPU (#213), with the GPU toggle on and the view drawing with WebGPU, the same
// loop runs on the page, since the view and the compute shader must share one GPUDevice: its
// engine (gpuEngine.js) only queues GPU work, and the view draws from the buffer it wrote last.
// Any GPU failure, at the start or a device lost mid-run, carries the run on on the CPU. Its settings, state.flat, come from the Board box's popover (hud.js). Paint pauses the
// run and opens the paint panel (painter.js) on the board shown; Use starts a new run from the
// painted board, in the same view.
//
// Rule 30 (#215) runs the same way, on the CPU only, with its settings in state.rule30
// (rule30Setup.js): Rule 30 (1D) as a window of its latest rows (line.js), whose top row, while it
// is generation 0, takes clicks that switch the seed's cells; or, with 3D on, the lab's 2D variant,
// a board like Game of Life 2D's. It has no Paint.

import { state } from '../state.js';
import { FlatView } from './view.js';
import { Board, wordsPerRow } from './board.js';
import { isFlatMode } from './modes.js';
import { defaultSetup, seedBoard, seedText, patternSeed, withSeed } from './setup.js';
import { openPainter, closePainter, isPainting, painterFrame, painterViewChanged } from './painter.js';
import { ruleText } from './rules.js';
import { initFlatHud } from './hud.js';
import { holdWidth, countWidth } from '../readouts.js';
import { getGpuDevice } from '../gpu/device.js';
import { FlatLoop } from './loop.js';
import { FlatRun } from './history.js';
import { GpuEngine } from './gpuEngine.js';
import {
  defaultRule30Setup, rule30Board, rule30Automaton, rule30SeedBoard, rule30SeedText, rule30RuleText, withSeedCell,
} from './rule30Setup.js';

export { FLAT_MODES, isFlatMode } from './modes.js';

/** The speed slider's top position runs flat out, as in Explore; below it, 10 generations a second a step. */
const SLIDER_MAX = 10;

const session = {
  view: null,
  device: null, // the GPUDevice the view draws with, if it draws with WebGPU
  runner: null, // the run: a Worker, or the GPU's loop on the page; both take postMessage() and terminate()
  seed: null, // generation 0's Board, for a run that moves from the GPU to the CPU
  board: null, // the Board the view draws; each CPU frame's words go into it
  frame: null, // the latest frame, not yet drawn
  status: null, // the latest frame's {generation, reached, live, playing, direction, rate}
};

/** What controls.js does for the flat modes: stacked, leave Rule 30's flat view for its stacked 3D view. */
const hooks = { stacked: () => {} };

/** Sets the hooks; controls.js calls it. */
export function setFlatHooks(options) {
  Object.assign(hooks, options);
}

export function isFlat() {
  return isFlatMode(state.simulationMode);
}

function isRule30() {
  return state.simulationMode === 'rule30';
}

// The run the mode's settings make: what steps it, its board, and generation 0
function runSettings() {
  if (isRule30()) {
    const { width, height, edge } = rule30Board(state.rule30);
    return { automaton: rule30Automaton(state.rule30), width, height, edge, rules: null, seed: () => rule30SeedBoard(state.rule30) };
  }
  const { width, height, edge, rules } = state.flat;
  return { automaton: 'life', width, height, edge, rules, seed: () => seedBoard(state.flat) };
}

/** Shows the stage, starts the view, and starts a run with the mode's settings, paused. */
export async function startFlat() {
  stopFlat();
  state.autoRotateActive = false;
  state.flat ??= defaultSetup();
  state.rule30 ??= defaultRule30Setup();
  initFlatHud({ restart: () => startFlat(), stacked: () => hooks.stacked() });
  const stage = document.getElementById('flat-stage');
  if (!stage) return;
  stage.hidden = false;
  document.body.classList.add('mode-flat');
  document.getElementById('loading-overlay')?.classList.add('hidden');
  showSetup();

  const view = new FlatView(stage, {
    onChange: (v) => {
      showZoom(v);
      painterViewChanged();
    },
  });
  session.view = view;
  const kind = await view.start({ gpu: Boolean(state.gpuCompute) });
  if (session.view !== view) return; // the mode was left, or started again, while the GPU was asked
  if (!kind) {
    note("This browser can't draw the board: it has neither WebGPU nor WebGL2.");
    return;
  }
  setText('flat-board-drawn', kind === 'webgpu' ? 'WebGPU' : 'WebGL2');
  session.device = kind === 'webgpu' ? await getGpuDevice() : null;
  if (session.view !== view) return;

  const seed = runSettings().seed();
  try {
    view.setBoard(seed, { fit: true });
  } catch (err) {
    note(err.message);
    return;
  }
  note(null);
  if (isRule30() && !state.rule30.is3D) view.setTool(seedRowTool());
  startRun(seed);
}

// A new run from `seed` with state.flat's settings, paused at generation 0: on the GPU when the
// toggle is on and the view draws with WebGPU, else in a Worker on the CPU
function startRun(seed) {
  session.runner?.terminate();
  session.runner = null;
  session.frame = null;
  session.status = null;
  session.seed = seed;
  session.board = new Board(seed.width, seed.height);
  session.board.words.set(seed.words);
  // Game of Life 2D computes on the GPU; Rule 30 on the CPU, whatever draws it
  if (!isRule30() && session.device && state.gpuCompute && session.view?.renderer?.kind === 'webgpu') {
    try {
      startGpuRun(seed, session.device);
      return;
    } catch (err) {
      console.warn('Game of Life 2D could not start on the GPU; it runs on the CPU.', err);
    }
  }
  startCpuRun(seed);
}

function startCpuRun(seed, generation = 0) {
  const worker = new Worker(new URL('./run.worker.js', import.meta.url), { type: 'module' });
  session.runner = worker;
  worker.onmessage = (event) => receive(event.data);
  worker.onerror = (event) => note(`The run stopped: ${event?.message ?? 'its Worker failed'}.`);
  setText('flat-computed', 'CPU');
  setFlatSpeed(document.getElementById('speed-control')?.value);
  const { automaton, width, height, edge, rules } = runSettings();
  const words = seed.words.slice();
  worker.postMessage({ type: 'start', automaton, width, height, edge, rules, words }, [words.buffer]);
  if (generation > 0) worker.postMessage({ type: 'seek', generation });
}

// The run on the page, on the GPU: FlatLoop as the Worker runs it, with a GpuEngine under its FlatRun
function startGpuRun(seed, device) {
  let engine = null;
  const loop = new FlatLoop({
    post: (message) => {
      if (session.runner === runner || !session.runner) receive(message);
    },
    now: () => performance.now(),
    schedule: (fn, ms) => setTimeout(fn, ms),
    makeRun: (options) => new FlatRun({
      ...options,
      engine: (o) => (engine = new GpuEngine(device, o, { onCount: () => loop.frame() })),
    }),
  });
  const runner = {
    gpu: true,
    get engine() {
      return engine;
    },
    postMessage: (message) => loop.receive(message),
    terminate: () => loop.stop(),
  };
  session.runner = runner;
  // A shader that doesn't compile, or a board too big for the GPU's memory, shows up as an error
  // the device reports later, not as an exception: catch those too, and carry on on the CPU
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  const { width, height, edge, rules } = state.flat;
  loop.receive({ type: 'start', width, height, edge, rules, words: seed.words.slice() });
  const scopes = [device.popErrorScope(), device.popErrorScope()];
  if (!engine) {
    session.runner = null;
    Promise.all(scopes).catch(() => {});
    throw new Error('The GPU engine did not start.');
  }
  setText('flat-computed', 'GPU');
  setFlatSpeed(document.getElementById('speed-control')?.value);
  Promise.all(scopes).then(([invalid, memory]) => {
    const error = invalid ?? memory;
    if (error && session.runner === runner) moveToCpu(`The GPU couldn't run this board (${error.message}), so it runs on the CPU`);
  }, () => {});
  device.lost.then(() => {
    if (session.runner === runner) moveToCpu('The GPU stopped, so the run carries on on the CPU');
  });
}

// The GPU failed: the run starts again on the CPU and goes to the generation it was at. A lost
// device has already moved the view to WebGL2 (view.js), and the next run starts on the CPU too
function moveToCpu(why) {
  const generation = session.status?.generation ?? 0;
  session.runner?.terminate();
  session.runner = null;
  session.frame = null;
  session.status = null;
  session.device = null;
  setText('flat-board-drawn', session.view?.renderer?.kind === 'webgpu' ? 'WebGPU' : 'WebGL2');
  note(`${why}${generation ? `, from generation ${generation.toLocaleString('en')}` : ''}.`);
  if (session.seed) startCpuRun(session.seed, generation);
}

// What the view draws for the run: the GPU's buffer, or the words the Worker sent last
function showRun() {
  const { view, runner, board } = session;
  if (!view || !board) return;
  if (runner?.gpu && runner.engine && view.showBuffer(runner.engine.buffer, board)) return;
  view.setBoard(board);
}

/** Paint, in the Board box: pauses the run and opens the paint panel on the board shown. */
export async function openFlatPaint() {
  if (isRule30()) return; // Rule 30 has no Paint: Rule 30 (1D)'s seed takes clicks in its top row
  if (!session.view || !session.board || isPainting() || session.reading) return;
  send({ type: 'pause' });
  const { runner } = session;
  if (runner?.gpu && runner.engine) {
    // The one time the board comes back from the GPU: Paint edits it on the CPU
    session.reading = true;
    try {
      const words = await runner.engine.read();
      if (session.runner !== runner || !session.board) return;
      session.board.words.set(words);
    } catch (err) {
      note(`The board couldn't be read from the GPU: ${err.message}`);
      return;
    } finally {
      session.reading = false;
    }
  }
  openPainter({
    view: session.view,
    board: session.board,
    setup: state.flat,
    generation: session.status?.generation ?? 0,
    onUse: (board, rules, name) => {
      // The painted board is the seed now: Restart and the Board popover come back to it
      state.flat = withSeed(state.flat, patternSeed(board, name), rules);
      showSetup();
      const seed = seedBoard(state.flat);
      session.view?.setBoard(seed);
      startRun(seed);
    },
    onClose: () => showRun(),
  });
}

/** Ends the mode: the run's Worker, the view and its canvas go, and the stage hides. */
export function stopFlat() {
  closePainter({ quiet: true });
  session.runner?.terminate();
  session.runner = null;
  session.seed = null;
  session.device = null;
  session.frame = null;
  session.status = null;
  session.board = null;
  if (!session.view) return;
  session.view.destroy();
  session.view = null;
  const stage = document.getElementById('flat-stage');
  if (stage) stage.hidden = true;
  document.body.classList.remove('mode-flat');
  note(null);
}

/** animate() calls this instead of the 3D frame: the latest frame goes to the view, which draws if anything changed. */
export function flatFrame() {
  const frame = session.frame;
  if (frame && session.board && session.view) {
    session.frame = null;
    if (frame.words) session.board.words.set(frame.words); // a CPU frame; a GPU one is in the GPU's buffer
    if (!isPainting()) showRun(); // while painting, the view shows the painted board
  }
  painterFrame();
  session.view?.frame();
}

/** Fits the board to the view: the HUD's Fit button. */
export function fitFlat() {
  session.view?.fit();
  session.view?.canvas?.focus();
}

// ---- Rule 30 (1D)'s seed row ----

// While the window's top row is generation 0, which it is for the first `height` generations, a
// click on one of its cells switches that cell in the seed: the run starts again from the new
// seed and goes to the generation it was at, playing if it was. Anywhere else, or later, a drag
// pans as it always does.
function seedRowTool() {
  let pressed = null;
  const onSeedRow = ([x, y]) => {
    const { width, height } = state.rule30.line;
    return y === 0 && x >= 0 && x < width && (session.status?.generation ?? 0) < height;
  };
  return {
    painting: false, // a tool of the view's that isn't painting: no crosshair, and a double click still fits
    down(cell) {
      if (!onSeedRow(cell)) return false; // the drag pans
      pressed = cell;
      return true;
    },
    move() {},
    up(cell) {
      const was = pressed;
      pressed = null;
      if (was && cell[0] === was[0] && cell[1] === was[1] && onSeedRow(cell)) switchSeedCell(cell[0]);
    },
    cancel() {
      pressed = null;
    },
    hover(cell) {
      session.view?.canvas?.classList.toggle('is-seed-row', Boolean(cell) && onSeedRow(cell));
    },
  };
}

function switchSeedCell(x) {
  const { generation = 0, playing = false } = session.status ?? {};
  state.rule30 = withSeedCell(state.rule30, x);
  showSetup();
  startRun(rule30SeedBoard(state.rule30));
  if (generation > 0) send({ type: 'seek', generation });
  if (playing) send({ type: 'play', direction: state.isReversing ? -1 : 1 });
}

// ---- The control bar ----

/** Play or pause, in the control bar's direction. */
export function flatTogglePlay() {
  if (isPainting()) return; // the run waits while the board is painted
  if (session.status?.playing) send({ type: 'pause' });
  else send({ type: 'play', direction: state.isReversing ? -1 : 1 });
}

/** One generation, in the control bar's direction, while paused. */
export function flatStep() {
  if (!session.status?.playing && !isPainting()) send({ type: 'step', direction: state.isReversing ? -1 : 1 });
}

/** The direction changed: a playing run turns round. */
export function flatDirectionChanged() {
  if (session.status?.playing) send({ type: 'play', direction: state.isReversing ? -1 : 1 });
}

/** Back to generation 0, paused: the control bar's Restart. */
export function flatRestart() {
  if (!isPainting()) send({ type: 'seek', generation: 0 });
}

/** The Run box's scrub bar: a generation reached so far. */
export function flatSeek(generation) {
  if (!isPainting()) send({ type: 'seek', generation });
}

/** The speed slider. */
export function setFlatSpeed(value) {
  const rate = rateFromSlider(value);
  send({ type: 'rate', rate });
  setText('bottom-speed-value', rate === null ? 'max' : `${Math.round(rate)}`);
}

function rateFromSlider(value) {
  const v = Number(value ?? SLIDER_MAX);
  return v >= SLIDER_MAX ? null : Math.max(0.1, v) * 10;
}

function send(message) {
  session.runner?.postMessage(message);
}

// ---- What the run sends ----

function receive(message) {
  if (message.type === 'error') {
    note(`The run stopped: ${message.message}`);
    return;
  }
  if (message.type !== 'frame') return;
  session.frame = message;
  const { words, ...status } = message;
  session.status = status;
  showStatus(status);
}

function showStatus({ generation, reached, live, playing, rate }) {
  const n = (x) => x.toLocaleString('en');
  setText('flat-generation', n(generation));
  setText('flat-live', n(live));
  setText('flat-rate', playing ? n(rate) : '0');
  const scrub = document.getElementById('flat-scrub');
  if (scrub && document.activeElement !== scrub) {
    scrub.max = String(reached);
    scrub.value = String(generation);
  } else if (scrub) {
    scrub.max = String(Math.max(Number(scrub.max), reached));
  }
  setText('flat-scrub-reached', n(reached));
  const bottomGen = document.getElementById('bottom-gen');
  if (bottomGen) {
    bottomGen.textContent = n(generation);
    holdWidth(bottomGen, countWidth(Math.max(reached, 9999)));
  }
  // The control bar follows the run: play or pause, and its direction when it stopped by itself
  state.isPlaying = playing;
  const icon = document.getElementById('playPauseIcon');
  if (icon) icon.className = playing ? 'pause' : 'play';
  setText('bottom-state-value', playing ? 'play' : 'pause');
  document.getElementById('stepButton')?.classList.toggle('disabled', playing);
}

function showSetup() {
  const rule30 = isRule30();
  const setup = rule30 ? rule30Board(state.rule30) : state.flat;
  const line = rule30 && !state.rule30.is3D;
  setText('flat-board-size-label', line ? 'Width, rows' : 'Size');
  setText('flat-board-size', `${setup.width.toLocaleString('en')} × ${setup.height.toLocaleString('en')}`);
  setText('flat-board-edge', setup.edge === 'wrap' ? 'wraps around' : 'walls');
  setText('flat-board-rule', rule30 ? rule30RuleText(state.rule30) : ruleText(setup.rules));
  setText('flat-board-seed', rule30 ? rule30SeedText(setup.seed) : seedText(setup.seed));
  setText('flat-live-label', line ? 'Live in the row' : 'Live cells');
  const help = document.getElementById('flat-seed-help');
  if (help) help.hidden = !line;
  ['flat-generation', 'flat-live', 'flat-rate'].forEach((id) => setText(id, '0'));
}

function showZoom(view) {
  const { scale } = view.readout;
  setText('flat-board-zoom', scale >= 1 ? `${trim(scale)} px a cell` : `${trim(1 / scale)} cells a px`);
}

function note(text) {
  const el = document.getElementById('flat-note');
  if (!el) return;
  el.hidden = !text;
  el.textContent = text ?? '';
}

function trim(value) {
  return value >= 10 ? String(Math.round(value)) : value.toFixed(1).replace(/\.0$/, '');
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

/** Whether the view can draw a board this size, for the Board popover's check before Apply. */
export function flatCanDraw(width, height) {
  const stride = wordsPerRow(width);
  const shape = { width, height, stride, words: { byteLength: stride * height * 4 } };
  return session.view?.renderer ? session.view.renderer.fits(shape) : true;
}
