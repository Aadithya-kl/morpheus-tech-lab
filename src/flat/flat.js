// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D (#210): a mode on the flat view. Like Explore and Contests, it never reaches
// initSimulation(): the Mode popover's Apply calls enterFlat() (controls.js), which calls
// startFlat(), and leaving the mode calls stopFlat(). animate() calls flatFrame() and returns
// before the 3D render, so the 3D view waits behind the stage, drawing nothing.
//
// For now (#211) it shows a fixed test board; its engine comes with #212.

import { state } from '../state.js';
import { FlatView } from './view.js';
import { testBoard } from './board.js';
import { isFlatMode } from './modes.js';

export { FLAT_MODES, isFlatMode } from './modes.js';

let view = null;

export function isFlat() {
  return isFlatMode(state.simulationMode);
}

/** Shows the stage, starts the view on the test board, and fills the HUD's Board box. */
export async function startFlat() {
  stopFlat();
  state.autoRotateActive = false;
  const stage = document.getElementById('flat-stage');
  if (!stage) return;
  stage.hidden = false;
  document.body.classList.add('mode-flat');
  document.getElementById('loading-overlay')?.classList.add('hidden');
  const mine = new FlatView(stage, { onChange: showReadouts });
  view = mine;
  const board = testBoard();
  const kind = await mine.start({ gpu: Boolean(state.gpuCompute) });
  if (view !== mine) return; // the mode was left, or started again, while the GPU was asked
  if (!kind) {
    note("This browser can't draw the board: it has neither WebGPU nor WebGL2.");
    return;
  }
  mine.setBoard(board, { fit: true });
  setText('flat-board-size', `${n(board.width)} × ${n(board.height)}`);
  setText('flat-board-live', n(board.count()));
  setText('flat-board-drawn', kind === 'webgpu' ? 'WebGPU' : 'WebGL2');
  note(null);
}

/** Ends the mode: the view and its canvas go, and the stage hides. */
export function stopFlat() {
  if (!view) return;
  view.destroy();
  view = null;
  const stage = document.getElementById('flat-stage');
  if (stage) stage.hidden = true;
  document.body.classList.remove('mode-flat');
  note(null);
}

/** animate() calls this instead of the 3D frame. */
export function flatFrame() {
  view?.frame();
}

/** Fits the board to the view: the HUD's Fit button. */
export function fitFlat() {
  view?.fit();
  view?.canvas?.focus();
}

function showReadouts(v) {
  const { scale } = v.readout;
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

function n(value) {
  return value.toLocaleString('en');
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}
