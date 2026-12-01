// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's editor (#236): building a circuit cell by cell in its box, in 3D, a plane at a
// time or whole. It opens from the Circuit box's Edit…, pauses the run and takes over the main
// view, as the seed editor does in Game of Life 3D (unbounded) (explore/editor.js): its view
// (editorView.js) draws into the lab's renderer, and a panel at the side holds the tools, each
// with a key. Use starts a new run from the circuit; Cancel, or Esc, leaves everything as it was.
//
// The model (editorModel.js) holds the box, the cursor, the selection, the brush and the history.
// Open… reads a circuit file (format.js) as untrusted data; Save writes one.

import { state } from '../state.js';
import { WireDesign, KINDS, AXIS_NAMES, BRUSHES, BRUSH_NAMES, cursorText, selectionText } from './editorModel.js';
import { WireEditorView, REST } from './editorView.js';
import { readCircuit, writeCircuit, FILE_KIND, MAX_FILE_BYTES } from './format.js';
import { MOVE_KEYS, moveFor } from '../explore/editorModel.js';
import { writeTextFile } from '../explore/explore.js';
import { EMPTY, WIRE, HEAD, TAIL, MAX_SIDE } from './circuit.js';

/** A click that moves the pointer less than this, in pixels, picks a cell rather than turning the view. */
const CLICK_SLOP = 5;
const BRUSH_KEYS = { w: WIRE, h: HEAD, t: TAIL, e: EMPTY };
const REST_NAMES = { show: 'Show the rest', fade: 'Fade the rest', hide: 'One plane only' };

/**
 * The open editor, or null.
 * @type {{model: WireDesign, view: WireEditorView, rest: string, paintOnClick: boolean,
 *   onUse: (circuit: object) => void, returnFocus: HTMLElement | null, help: boolean,
 *   down: {x: number, y: number} | null} | null}
 */
let session = null;
let wired = false;

export function isWireEditorOpen() {
  return session !== null;
}

/** Called every frame instead of the mode's: draws the editor if anything changed. */
export function wireEditorFrame() {
  session?.view.render();
}

/**
 * Opens the editor over the main view.
 * @param {object} options
 * @param {{width: number, height: number, depth: number, grid: Uint8Array, name?: string | null}} options.circuit
 * @param {(circuit: {width: number, height: number, depth: number, grid: Uint8Array, name: string | null}) => void} options.onUse
 * @param {string | null} [options.note] - shown at the panel's head
 * @param {HTMLElement | null} [options.returnFocus]
 */
export function openWireEditor({ circuit, onUse, note = null, returnFocus = null }) {
  if (session) closeWireEditor();
  wire();
  const canvas = state.renderer.domElement;
  if (state.controls) state.controls.enabled = false;
  const view = new WireEditorView(state.renderer, { flip: Boolean(state.flipOrientation) });
  session = {
    model: new WireDesign(circuit),
    view,
    rest: 'fade',
    paintOnClick: false,
    onUse,
    returnFocus,
    help: false,
    down: null,
  };
  document.body.classList.add('wire-editor-open');
  byId('wire-editor').hidden = false;
  showNote('wire-editor-note', note);
  showNote('wire-editor-status', null);
  showNote('wire-editor-error', null);
  showHelp(false);
  fitToPanel();
  refresh();
  view.setView('angled');
  fillSize();
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'The circuit\'s box. Arrow keys and Page Up / Page Down move the cursor; Space paints the selection; ? lists every key.');
  canvas.focus({ preventScroll: true });
}

/** Closes the editor without using the circuit. */
export function closeWireEditor() {
  if (!session) return;
  const { view, returnFocus } = session;
  session = null;
  view.dispose();
  const canvas = state.renderer?.domElement;
  if (canvas) {
    canvas.removeAttribute('tabindex');
    canvas.removeAttribute('aria-label');
  }
  if (state.controls) state.controls.enabled = true;
  document.body.classList.remove('wire-editor-open');
  byId('wire-editor').hidden = true;
  if (returnFocus?.isConnected && !returnFocus.disabled) returnFocus.focus({ preventScroll: true });
}

// ---- What the editor does ----

function act(action) {
  if (!session) return;
  const { model } = session;
  showNote('wire-editor-error', null);
  switch (action) {
    case 'switch':
      model.switchSelection();
      break;
    case 'erase':
      model.paint(EMPTY);
      break;
    case 'undo':
      model.undo();
      fillSize();
      break;
    case 'redo':
      model.redo();
      fillSize();
      break;
    case 'rest':
      session.rest = REST[(REST.indexOf(session.rest) + 1) % REST.length];
      break;
    case 'plane-up':
      model.moveCursor(model.axis, 1);
      break;
    case 'plane-down':
      model.moveCursor(model.axis, -1);
      break;
    case 'paint-on-click':
      session.paintOnClick = !session.paintOnClick;
      break;
    case 'resize':
      resize();
      break;
    case 'help':
      showHelp(!session.help);
      return;
    case 'use':
      use();
      return;
    case 'cancel':
      closeWireEditor();
      return;
    case 'open':
      byId('wire-editor-file').click();
      return;
    case 'save':
      save();
      return;
    default:
      return;
  }
  refresh();
}

function use() {
  const { model, onUse } = session;
  if (!model.count) {
    showNote('wire-editor-error', 'The circuit has no conductors: paint some wire first.');
    return;
  }
  try {
    onUse({ width: model.width, height: model.height, depth: model.depth, grid: model.grid.slice(), name: model.name });
    closeWireEditor();
  } catch (err) {
    showNote('wire-editor-error', err.message);
  }
}

function resize() {
  const sides = ['wire-editor-width', 'wire-editor-height', 'wire-editor-depth'].map((id) => Number(byId(id).value));
  if (!sides.every((s) => Number.isInteger(s) && s >= 1 && s <= MAX_SIDE)) {
    showNote('wire-editor-error', `Each side is a whole number of cells from 1 to ${MAX_SIDE}.`);
    return;
  }
  if (sides[0] * sides[1] * sides[2] > 2 ** 27) {
    showNote('wire-editor-error', 'That box is too big to edit: keep it under 134 million cells.');
    return;
  }
  const lost = countOutside(session.model, sides);
  session.model.resize(...sides);
  showNote('wire-editor-status', lost
    ? `The box is ${sides.join(' × ')} now; ${lost.toLocaleString('en')} conductors outside it went. Undo brings them back.`
    : `The box is ${sides.join(' × ')} now.`);
}

function countOutside(model, [w, h, d]) {
  let n = 0;
  for (let i = 0; i < model.grid.length; i++) {
    if (model.grid[i] === EMPTY) continue;
    const x = i % model.width, y = Math.floor(i / model.width) % model.height, z = Math.floor(i / (model.width * model.height));
    if (x >= w || y >= h || z >= d) n++;
  }
  return n;
}

async function save() {
  const { model } = session;
  const text = writeCircuit(model);
  const name = `${(model.name ?? 'circuit').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'circuit'}${FILE_KIND.extension}`;
  try {
    const status = await writeTextFile(name, text, FILE_KIND);
    showNote('wire-editor-status', `${status} Open it again here with Open….`);
  } catch (err) {
    if (err?.name !== 'AbortError') showNote('wire-editor-error', `Not saved: ${err.message}`);
  }
}

async function open(file) {
  if (!session || !file) return;
  const opened = session;
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than ${MAX_FILE_BYTES / 2 ** 20} MB.`);
    const circuit = readCircuit(await file.text());
    if (session !== opened) return;
    opened.model.replace({ ...circuit, name: circuit.name ?? file.name.replace(/\.[^.]*$/, '') });
    fillSize();
    showNote('wire-editor-status', `Opened ${file.name}: ${circuit.width} × ${circuit.height} × ${circuit.depth}, ${opened.model.count.toLocaleString('en')} conductors. Undo goes back to the circuit before it.`);
    showNote('wire-editor-error', null);
    opened.view.setView('angled');
  } catch (err) {
    if (session !== opened) return;
    showNote('wire-editor-error', `${file.name} can't be opened: ${err.message}`);
  }
  refresh();
}

function move(key) {
  const step = moveFor(key, session.view.screenView());
  if (!step) return;
  session.model.moveCursor(step.axis, step.delta);
  refresh();
}

// ---- The page ----

function refresh() {
  if (!session) return;
  const { model, view, rest, paintOnClick } = session;
  view.update(model, { rest });
  setText('wire-editor-count', model.count.toLocaleString('en'));
  setText('wire-editor-box', model.size.join(' × '));
  setText('wire-editor-cursor', cursorText(model.cursor));
  setText('wire-editor-selection', selectionText(model));
  const axis = AXIS_NAMES[model.axis];
  setText('wire-editor-plane', `${axis} ${model.cursor[model.axis]} of 0 – ${model.size[model.axis] - 1}`);
  for (const button of document.querySelectorAll('#wire-editor [data-kind]')) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === model.kind));
  }
  for (const button of document.querySelectorAll('#wire-editor [data-axis]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.axis) === model.axis));
  }
  for (const button of document.querySelectorAll('#wire-editor [data-brush]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.brush) === model.brush));
  }
  for (const button of document.querySelectorAll('#wire-editor [data-rest]')) {
    button.setAttribute('aria-pressed', String(button.dataset.rest === rest));
  }
  byId('wire-editor-undo').disabled = !model.canUndo;
  byId('wire-editor-redo').disabled = !model.canRedo;
  byId('wire-editor-paint-on-click').setAttribute('aria-pressed', String(paintOnClick));
  setText('wire-editor-rest-name', REST_NAMES[rest]);
}

function fillSize() {
  if (!session) return;
  const [w, h, d] = session.model.size;
  byId('wire-editor-width').value = `${w}`;
  byId('wire-editor-height').value = `${h}`;
  byId('wire-editor-depth').value = `${d}`;
}

function fitToPanel() {
  if (!session) return;
  const rect = byId('wire-editor').getBoundingClientRect();
  const atFoot = rect.top > window.innerHeight / 3;
  session.view.setInset(atFoot ? { bottom: window.innerHeight - rect.top } : { right: window.innerWidth - rect.left });
}

function showHelp(on) {
  if (session) session.help = on;
  byId('wire-editor-help').hidden = !on;
  byId('wire-editor-help-button').setAttribute('aria-expanded', String(on));
}

function wire() {
  if (wired) return;
  wired = true;
  const panel = byId('wire-editor');
  const canvas = state.renderer.domElement;

  panel.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button || !session) return;
    const { model } = session;
    if (button.dataset.action) act(button.dataset.action);
    else if (button.dataset.kind) {
      model.setKind(button.dataset.kind);
      refresh();
    } else if (button.dataset.axis) {
      model.setAxis(Number(button.dataset.axis));
      refresh();
    } else if (button.dataset.brush) {
      model.setBrush(Number(button.dataset.brush));
      refresh();
    } else if (button.dataset.rest) {
      session.rest = button.dataset.rest;
      refresh();
    } else if (button.dataset.move) move(button.dataset.move);
    else if (button.dataset.view) session.view.setView(button.dataset.view);
    // A button pressed with the pointer hands the keys back to the view
    if (session && e.detail > 0) canvas.focus({ preventScroll: true });
  });
  byId('wire-editor-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    open(file);
  });

  // A click on a cell moves the cursor there (and paints it, with Click paints on); Shift+click sets
  // a box's corner. A drag turns the view.
  canvas.addEventListener('pointerdown', (e) => {
    if (session && e.button === 0) session.down = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!session?.down) return;
    const { x, y } = session.down;
    session.down = null;
    if (Math.hypot(e.clientX - x, e.clientY - y) > CLICK_SLOP) return;
    const cell = session.view.pick(e.clientX, e.clientY);
    if (!cell) return;
    const { model } = session;
    if (e.shiftKey) model.setAnchor(cell);
    else {
      model.setCursor(cell);
      if (session.paintOnClick) {
        const kind = model.kind;
        model.kind = 'cell';
        model.switchSelection();
        model.kind = kind;
      }
    }
    refresh();
  });

  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => {
    if (session) fitToPanel();
  });
}

function onKey(e) {
  if (!session) return;
  const target = e.target;
  const typing = target instanceof HTMLElement && target.closest('input, select, textarea');
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (session.help) showHelp(false);
    else closeWireEditor();
    return;
  }
  if (typing) return;
  const onButton = target instanceof HTMLElement && target.closest('button, a');
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (ctrl && (key === 'z' || key === 'y')) {
    e.preventDefault();
    act(key === 'y' || e.shiftKey ? 'redo' : 'undo');
    return;
  }
  if (ctrl || e.altKey) return;
  if (MOVE_KEYS[e.key]) {
    e.preventDefault();
    move(e.key);
    return;
  }
  if (key === ' ' || key === 'Enter') {
    if (onButton) return;
    e.preventDefault();
    act('switch');
    return;
  }
  const { model } = session;
  const kind = KINDS[Number(key) - 1];
  if (kind) {
    e.preventDefault();
    model.setKind(kind);
    refresh();
  } else if (AXIS_NAMES.includes(key)) {
    e.preventDefault();
    model.setAxis(AXIS_NAMES.indexOf(key));
    refresh();
  } else if (key in BRUSH_KEYS) {
    e.preventDefault();
    model.setBrush(BRUSH_KEYS[key]);
    refresh();
  } else if (key === 'Delete' || key === 'Backspace') {
    e.preventDefault();
    act('erase');
  } else if (key === ']') {
    e.preventDefault();
    act('plane-up');
  } else if (key === '[') {
    e.preventDefault();
    act('plane-down');
  } else if (key === 'f') {
    e.preventDefault();
    act('rest');
  } else if (key === 'p') {
    e.preventDefault();
    act('paint-on-click');
  } else if (key === '?') {
    e.preventDefault();
    act('help');
  }
}

function byId(id) {
  return document.getElementById(id);
}

function setText(id, text) {
  const el = byId(id);
  if (el) el.textContent = text;
}

function showNote(id, text) {
  const el = byId(id);
  if (!el) return;
  el.hidden = !text;
  el.textContent = text ?? '';
}

export { BRUSHES, BRUSH_NAMES };
