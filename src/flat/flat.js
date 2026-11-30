// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D (#210): a mode on the flat view. Like Explore and Contests, it never reaches
// initSimulation(): the Mode popover's Apply calls enterFlat() (controls.js), which calls
// startFlat(), and leaving the mode calls stopFlat(). animate() calls flatFrame() and returns
// before the 3D render, so the 3D view waits behind the stage, drawing nothing.
//
// The run lives in a Web Worker (run.worker.js, loop.js), which keeps what it needs to go
// backward (history.js) and posts frames; the page draws the latest one and fills the HUD's
// boxes. Its settings, state.flat, come from the Board box's popover (hud.js). Paint pauses the
// run and opens the paint panel (painter.js) on the board shown; Use starts a new run from the
// painted board, in the same view.

import { state } from '../state.js';
import { FlatView } from './view.js';
import { wordsPerRow } from './board.js';
import { isFlatMode } from './modes.js';
import { defaultSetup, seedBoard, seedText, patternSeed, withSeed } from './setup.js';
import { openPainter, closePainter, isPainting, painterFrame, painterViewChanged } from './painter.js';
import { ruleText } from './rules.js';
import { initFlatHud } from './hud.js';
import { holdWidth, countWidth } from '../readouts.js';

export { FLAT_MODES, isFlatMode } from './modes.js';

/** The speed slider's top position runs flat out, as in Explore; below it, 10 generations a second a step. */
const SLIDER_MAX = 10;

const session = {
  view: null,
  worker: null,
  board: null, // the Board the view draws; each frame's words go into it
  frame: null, // the latest frame, not yet drawn
  status: null, // the latest frame's {generation, reached, live, playing, direction, rate}
};

export function isFlat() {
  return isFlatMode(state.simulationMode);
}

/** Shows the stage, starts the view, and starts a run with state.flat's settings, paused. */
export async function startFlat() {
  stopFlat();
  state.autoRotateActive = false;
  state.flat ??= defaultSetup();
  initFlatHud({ restart: () => startFlat() });
  const stage = document.getElementById('flat-stage');
  if (!stage) return;
  stage.hidden = false;
  document.body.classList.add('mode-flat');
  document.getElementById('loading-overlay')?.classList.add('hidden');
  showSetup(state.flat);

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

  const seed = seedBoard(state.flat);
  try {
    view.setBoard(seed, { fit: true });
  } catch (err) {
    note(err.message);
    return;
  }
  note(null);
  startRun(seed);
}

// A new run in a fresh Worker, from `seed` with state.flat's settings, paused at generation 0
function startRun(seed) {
  session.worker?.terminate();
  session.frame = null;
  session.status = null;
  session.board = seed;
  const worker = new Worker(new URL('./run.worker.js', import.meta.url), { type: 'module' });
  session.worker = worker;
  worker.onmessage = (event) => receive(event.data);
  worker.onerror = (event) => note(`The run stopped: ${event?.message ?? 'its Worker failed'}.`);
  setFlatSpeed(document.getElementById('speed-control')?.value);
  const { width, height, edge, rules } = state.flat;
  const words = seed.words.slice();
  worker.postMessage({ type: 'start', width, height, edge, rules, words }, [words.buffer]);
}

/** Paint, in the Board box: pauses the run and opens the paint panel on the board shown. */
export function openFlatPaint() {
  if (!session.view || !session.board || isPainting()) return;
  send({ type: 'pause' });
  openPainter({
    view: session.view,
    board: session.board,
    setup: state.flat,
    generation: session.status?.generation ?? 0,
    onUse: (board, rules, name) => {
      // The painted board is the seed now: Restart and the Board popover come back to it
      state.flat = withSeed(state.flat, patternSeed(board, name), rules);
      showSetup(state.flat);
      const seed = seedBoard(state.flat);
      session.view?.setBoard(seed);
      startRun(seed);
    },
    onClose: () => {
      if (session.view && session.board) session.view.setBoard(session.board);
    },
  });
}

/** Ends the mode: the run's Worker, the view and its canvas go, and the stage hides. */
export function stopFlat() {
  closePainter({ quiet: true });
  session.worker?.terminate();
  session.worker = null;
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
    session.board.words.set(frame.words);
    if (!isPainting()) session.view.setBoard(session.board); // while painting, the view shows the painted board
  }
  painterFrame();
  session.view?.frame();
}

/** Fits the board to the view: the HUD's Fit button. */
export function fitFlat() {
  session.view?.fit();
  session.view?.canvas?.focus();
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
  session.worker?.postMessage(message);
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

function showSetup(setup) {
  setText('flat-board-size', `${setup.width.toLocaleString('en')} × ${setup.height.toLocaleString('en')}`);
  setText('flat-board-edge', setup.edge === 'wrap' ? 'wraps around' : 'walls');
  setText('flat-board-rule', ruleText(setup.rules));
  setText('flat-board-seed', seedText(setup.seed));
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
