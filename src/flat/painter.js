// SPDX-License-Identifier: Apache-2.0
//
// Painting a seed on the flat view (#214). Paint, in the Board box, pauses the run and opens this
// panel over the board as it stands: the HUD and the control bar step aside, as for the 3D seed
// editor, and a drag on the board draws with the chosen tool instead of panning. Use makes the
// painted board the seed, generation 0 of a new run; Cancel, or Esc, leaves the run as it was.
//
// The model (paint.js) holds the cells and the history; the flat view draws them, and a 2D canvas
// over it shows what a drag would do before it is done: a line, a rectangle, a stamp, the selection.
// Patterns come in and go out as RLE (rle.js): Import… and Export, and the clipboard.

import { PaintModel, STAMPS, stampCells, orient, extent, boxBetween, lineCells, outlineCells } from './paint.js';
import { Board, bounds, crop, paste, forEachLive } from './board.js';
import { readRle, writeRle, MAX_RLE_CHARS } from './rle.js';
import { MAX_SIDE } from './setup.js';
import { ruleText } from './rules.js';
import { writeTextFile } from '../explore/explore.js';

/** The tools, each with its key. */
export const TOOLS = Object.freeze({
  draw: 'd', erase: 'e', line: 'l', rectangle: 'b', select: 's', stamp: 'p', pan: 'h',
});
/** Random fill's density until the visitor sets another. */
const DEFAULT_DENSITY = 0.25;
/** Above this many cells, a stamp's preview is its outline only. */
const PREVIEW_CELLS = 20000;
/** The suggested name for an exported pattern. */
const FILE_NAME = 'game-of-life-2d.rle';

const PREVIEW = 'rgba(140, 235, 255, 0.6)';
const PREVIEW_ERASE = 'rgba(255, 120, 120, 0.6)';
const HOVER = 'rgba(255, 255, 255, 0.55)';
const SELECTION = 'rgba(255, 214, 120, 0.95)';

/**
 * The open panel, or null.
 * @type {null | {model: PaintModel, view: import('./view.js').FlatView, rules: object, rulesFrom: string,
 *   imported: {name: string, version: number} | null, tool: string, stamp: {key: string, cells: number[][], turns: number, flip: boolean},
 *   pasted: {name: string, cells: number[][]} | null, selection: object | null, drag: object | null, hover: number[] | null,
 *   overlay: HTMLCanvasElement, overlayDirty: boolean, drawn: number, help: boolean,
 *   onUse: Function, onClose: Function, returnFocus: HTMLElement | null}}
 */
let session = null;
let wired = false;

export function isPainting() {
  return session !== null;
}

/**
 * Opens the panel over the flat view.
 * @param {object} options
 * @param {import('./view.js').FlatView} options.view
 * @param {Board} options.board - the board as shown; copied
 * @param {{rules: object, edge: string}} options.setup - the run's settings
 * @param {number} options.generation - the generation shown, for the panel's note
 * @param {(board: Board, rules: object, name: string) => void} options.onUse - starts a new run from the board
 * @param {() => void} options.onClose - the panel closed without Use: show the run again
 */
export function openPainter({ view, board, setup, generation, onUse, onClose }) {
  if (session) closePainter();
  wire();
  const stage = view.stage;
  const overlay = document.createElement('canvas');
  overlay.className = 'flat-paint-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  stage.append(overlay);
  session = {
    model: new PaintModel(board, { edge: setup.edge }),
    view,
    rules: setup.rules,
    startRules: setup.rules,
    rulesFrom: 'the Board box',
    imported: null,
    tool: 'draw',
    stamp: { key: STAMPS[0].key, cells: stampCells(STAMPS[0].key), turns: 0, flip: false },
    pasted: null,
    selection: null,
    drag: null,
    hover: null,
    overlay,
    overlayDirty: true,
    drawn: -1,
    help: false,
    onUse,
    onClose,
    returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
  };
  const fitted = view.fitted;
  document.body.classList.add('flat-painting');
  byId('flat-paint').hidden = false;
  if (fitted) view.fit(); // the whole board still, now beside the panel
  showNote('flat-paint-note', generation > 0
    ? `This is generation ${generation.toLocaleString('en')}. Use makes the board as you leave it the seed: generation 0 of a new run.`
    : null);
  showNote('flat-paint-status', null);
  showNote('flat-paint-error', null);
  byId('flat-paint-density').value = String(DEFAULT_DENSITY);
  showHelp(false);
  fillStamps();
  view.setTool(toolFor());
  view.setBoard(session.model.board);
  setTool('draw');
  refresh();
  view.canvas?.focus({ preventScroll: true });
}

/** Closes the panel without Use. */
export function closePainter({ quiet = false } = {}) {
  if (!session) return;
  const { view, overlay, onClose, returnFocus } = session;
  session = null;
  view.setTool(null);
  overlay.remove();
  const fitted = view.fitted;
  document.body.classList.remove('flat-painting');
  const panel = byId('flat-paint');
  if (panel) panel.hidden = true;
  if (fitted) view.fit(); // the whole board, clear of the HUD again
  if (quiet) return;
  onClose();
  if (returnFocus?.isConnected && !returnFocus.disabled && returnFocus.offsetParent) returnFocus.focus({ preventScroll: true });
}

/** Called every frame while painting: the board goes to the view if it changed, and the preview is drawn. */
export function painterFrame() {
  if (!session) return;
  if (session.drawn !== session.model.version) {
    session.drawn = session.model.version;
    session.view.setBoard(session.model.board);
    refresh();
  }
  if (session.overlayDirty) drawOverlay();
}

/** The view's camera moved: the preview moves with it. */
export function painterViewChanged() {
  if (session) session.overlayDirty = true;
}

// ---- The tool the view's drags go to ----

function toolFor() {
  return {
    down: (cell, e) => down(cell, e),
    move: (cell, e) => move(cell, e),
    up: (cell, e) => up(cell, e),
    cancel: () => {
      if (!session) return;
      session.model.cancel();
      session.drag = null;
      session.overlayDirty = true;
    },
    hover: (cell) => {
      if (!session) return;
      session.hover = cell;
      session.overlayDirty = true;
      showPointer(cell);
    },
  };
}

function down(cell, e) {
  if (!session) return false;
  const { model, tool } = session;
  showNote('flat-paint-error', null);
  session.hover = cell;
  switch (tool) {
    case 'draw':
    case 'erase': {
      // Drawing on a live cell erases instead, so a click switches a cell either way
      const alive = tool === 'draw' && !model.board.get(cell[0], cell[1]);
      session.drag = { alive, last: cell };
      model.begin();
      model.put(cell[0], cell[1], alive);
      return true;
    }
    case 'line':
    case 'rectangle':
    case 'select':
      session.drag = { start: cell, end: cell, filled: e.shiftKey };
      session.overlayDirty = true;
      return true;
    case 'stamp': {
      const { cells } = currentStamp();
      const [w, h] = extent(cells);
      model.stamp(cells, cell[0] - Math.floor(w / 2), cell[1] - Math.floor(h / 2));
      refresh();
      return true;
    }
    default:
      return false; // pan
  }
}

function move(cell, e) {
  if (!session?.drag) return;
  const { drag, model } = session;
  session.hover = cell;
  showPointer(cell);
  if ('alive' in drag) {
    // Every cell between the last point and this one, so a fast drag leaves no gaps
    const [x0, y0] = drag.last;
    for (const [x, y] of lineCells(x0, y0, cell[0], cell[1])) model.put(x, y, drag.alive);
    drag.last = cell;
  } else {
    drag.end = cell;
    drag.filled = e.shiftKey;
    session.overlayDirty = true;
  }
}

function up(cell, e) {
  if (!session) return;
  const { drag, model, tool } = session;
  session.drag = null;
  session.overlayDirty = true;
  if (!drag) return;
  if ('alive' in drag) {
    model.end();
  } else {
    const box = boxBetween(drag.start, cell, model.board);
    if (tool === 'line') model.line(drag.start[0], drag.start[1], cell[0], cell[1]);
    else if (tool === 'rectangle' && box) model.rectangle(box, { filled: e.shiftKey });
    else if (tool === 'select') session.selection = box;
  }
  refresh(); // a closed stroke can be undone now, though no cell changed as it closed
}

// ---- What the panel does ----

function act(action) {
  if (!session) return;
  const { model } = session;
  showNote('flat-paint-error', null);
  const all = { x: 0, y: 0, width: model.board.width, height: model.board.height };
  switch (action) {
    case 'undo':
      model.undo();
      break;
    case 'redo':
      model.redo();
      break;
    case 'random': {
      const field = byId('flat-paint-density');
      const density = Number(field.value);
      if (field.value === '' || !(density >= 0 && density <= 1)) {
        showNote('flat-paint-error', 'The density is a share of the cells, from 0 to 1, such as 0.25.');
        return;
      }
      if (!session.selection) {
        showNote('flat-paint-error', 'Select some cells first: the Select tool (S), or Ctrl+A for the whole board.');
        return;
      }
      model.randomFill(session.selection, density, Math.random);
      break;
    }
    case 'clear':
      if (!session.selection) {
        showNote('flat-paint-error', 'Select some cells first: the Select tool (S), or Ctrl+A for the whole board.');
        return;
      }
      model.fill(session.selection, false);
      break;
    case 'clear-all':
      model.fill(all, false);
      break;
    case 'select-all':
      session.selection = all;
      break;
    case 'deselect':
      session.selection = null;
      break;
    case 'copy':
      copySelection();
      return;
    case 'rotate':
    case 'flip':
      if (action === 'rotate') session.stamp.turns = (session.stamp.turns + 1) % 4;
      else session.stamp.flip = !session.stamp.flip;
      session.stamp.cells = orient(baseStamp(), session.stamp.turns, session.stamp.flip);
      if (session.tool !== 'stamp') setTool('stamp');
      break;
    case 'help':
      showHelp(!session.help);
      return;
    case 'import':
      byId('flat-paint-file').click();
      return;
    case 'export':
      exportBoard();
      return;
    case 'use':
      use();
      return;
    case 'cancel':
      closePainter();
      return;
    default:
      return;
  }
  session.overlayDirty = true;
  refresh();
}

function use() {
  const { model, rules, imported, onUse } = session;
  const changed = model.canUndo || rules !== session.startRules;
  if (!changed) {
    closePainter(); // nothing to start again from
    return;
  }
  const name = imported && imported.version === model.version ? imported.name : 'Painted';
  const board = model.board;
  closePainter({ quiet: true });
  onUse(board, rules, name);
}

function setTool(tool) {
  if (!session || !(tool in TOOLS)) return;
  session.tool = tool;
  session.drag = null;
  session.overlayDirty = true;
  for (const button of document.querySelectorAll('#flat-paint [data-tool]')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  }
  byId('flat-paint-stamp-row').hidden = tool !== 'stamp';
  session.view.canvas?.classList.toggle('is-panning-tool', tool === 'pan');
  const hints = {
    draw: 'Drag to draw. Starting on a live cell erases instead.',
    erase: 'Drag to erase.',
    line: 'Drag from one end of the line to the other.',
    rectangle: 'Drag from corner to corner. Hold Shift to fill it.',
    select: 'Drag a box round the cells to fill at random, clear or copy.',
    stamp: 'Click to put the pattern down, centred on the pointer.',
    pan: 'Drag to move the board.',
  };
  setText('flat-paint-hint', hints[tool]);
}

function baseStamp() {
  return session.stamp.key === 'pasted' && session.pasted ? session.pasted.cells : stampCells(session.stamp.key);
}

function currentStamp() {
  return session.stamp;
}

function chooseStamp(key) {
  if (!session) return;
  session.stamp = { key, cells: [], turns: 0, flip: false };
  session.stamp.cells = orient(baseStamp(), 0, false);
  setTool('stamp');
}

// The stamps, and a pasted pattern after them if there is one
function fillStamps() {
  const select = byId('flat-paint-stamp');
  const options = STAMPS.map(({ key, name }) => Object.assign(document.createElement('option'), { value: key, textContent: name }));
  if (session?.pasted) options.push(Object.assign(document.createElement('option'), { value: 'pasted', textContent: session.pasted.name }));
  select.replaceChildren(...options);
  select.value = session?.stamp.key ?? STAMPS[0].key;
}

// ---- RLE in and out ----

function copySelection(event = null) {
  if (!session?.selection) {
    showNote('flat-paint-error', 'Select some cells to copy first: the Select tool (S), or Ctrl+A for the whole board.');
    return false;
  }
  const part = crop(session.model.board, session.selection);
  const box = bounds(part);
  if (!box) {
    showNote('flat-paint-error', 'The selection has no live cells to copy.');
    return false;
  }
  const text = writeRle(crop(part, box), { rules: session.rules });
  const done = () => showNote('flat-paint-status', `Copied ${box.width} × ${box.height} cells as RLE. Paste them here with Ctrl+V, or into any Life program.`);
  if (event) {
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
    done();
  } else {
    navigator.clipboard?.writeText(text).then(done, () => showNote('flat-paint-error', 'The browser wouldn’t let the page copy: use Ctrl+C.'));
  }
  return true;
}

function pasteText(text) {
  if (!session) return;
  try {
    const read = readRle(text, { maxSide: MAX_SIDE });
    const cells = [];
    forEachLive(read.board, (x, y) => cells.push([x, y]));
    session.pasted = { name: read.name ? `Pasted: ${read.name}` : 'Pasted pattern', cells };
    fillStamps();
    chooseStamp('pasted');
    byId('flat-paint-stamp').value = 'pasted';
    const ruleNote = read.rules && ruleText(read.rules) !== ruleText(session.rules)
      ? ` Its rule, ${ruleText(read.rules)}, isn't taken: Import… brings a pattern's rule with it.`
      : '';
    showNote('flat-paint-status', `Pasted ${read.board.width} × ${read.board.height} cells: click to put them down. R turns them, M flips them.${ruleNote}`);
    showNote('flat-paint-error', null);
  } catch (err) {
    showNote('flat-paint-error', `That isn't a pattern this mode can use: ${err.message}`);
  }
  refresh();
}

async function importFile(file) {
  if (!session || !file) return;
  const open = session;
  try {
    if (file.size > MAX_RLE_CHARS) throw new Error(`${file.name} is larger than ${MAX_RLE_CHARS / 2 ** 20} MB.`);
    const read = readRle(await file.text(), { maxSide: MAX_SIDE });
    if (session !== open) return;
    const { width, height } = open.model.board;
    // The whole pattern, its empty margins too, so a board exported here comes back where it was;
    // if that doesn't fit, its live cells alone
    let pattern = read.board;
    if (pattern.width > width || pattern.height > height) pattern = crop(pattern, bounds(pattern));
    if (pattern.width > width || pattern.height > height) {
      throw new Error(`its cells take ${pattern.width.toLocaleString('en')} × ${pattern.height.toLocaleString('en')}, more than this ${width.toLocaleString('en')} × ${height.toLocaleString('en')} board. Make the board at least that, in the Board box, then import it again.`);
    }
    const board = new Board(width, height);
    paste(board, pattern, Math.floor((width - pattern.width) / 2), Math.floor((height - pattern.height) / 2));
    open.model.replace(board);
    const name = read.name || file.name;
    open.imported = { name, version: open.model.version };
    let ruleNote = '';
    if (read.rules) {
      open.rules = read.rules;
      open.rulesFrom = file.name;
      ruleNote = ` Its rule, ${ruleText(read.rules)}, comes with it.`;
    }
    showNote('flat-paint-status', `Imported ${name}: ${board.count().toLocaleString('en')} cells.${ruleNote} Undo goes back to the board before it.`);
    showNote('flat-paint-error', null);
  } catch (err) {
    if (session !== open) return;
    const message = err.message.startsWith(file.name) ? err.message : `${file.name} can't be used: ${err.message}`;
    showNote('flat-paint-error', message);
  }
  refresh();
}

async function exportBoard() {
  const { model, rules } = session;
  if (!bounds(model.board)) {
    showNote('flat-paint-error', 'The board has no live cells to export: draw some first.');
    return;
  }
  // The whole board, so Import puts every cell back where it was, on a board this size
  const text = writeRle(model.board, { rules });
  try {
    const status = await writeTextFile(FILE_NAME, text, { description: 'Life pattern (RLE)', type: 'text/plain', extension: '.rle' });
    showNote('flat-paint-status', `${status} An RLE pattern, with its rule: Import… opens it again, here or in any Life program.`);
  } catch (err) {
    if (err?.name !== 'AbortError') showNote('flat-paint-error', `Not exported: ${err.message}`);
  }
}

// ---- The preview over the board ----

function drawOverlay() {
  const { overlay, view, tool, drag, hover, selection } = session;
  session.overlayDirty = false;
  const { width, height } = view.viewSize();
  const dpr = view.dpr();
  const w = Math.max(1, Math.round(width * dpr)), h = Math.max(1, Math.round(height * dpr));
  if (overlay.width !== w || overlay.height !== h) {
    overlay.width = w;
    overlay.height = h;
  }
  const ctx = overlay.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { camera } = view;
  const size = Math.max(camera.scale, 1);
  const cell = (x, y) => {
    const [sx, sy] = camera.toScreen(x, y);
    if (sx + size < 0 || sy + size < 0 || sx > width || sy > height) return;
    ctx.fillRect(sx, sy, size, size);
  };
  const box = (b, color, dashed) => {
    const [x0, y0] = camera.toScreen(b.x, b.y);
    const [x1, y1] = camera.toScreen(b.x + b.width, b.y + b.height);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    if (dashed) ctx.setLineDash([6, 4]);
    ctx.strokeRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    ctx.restore();
  };

  if (selection) box(selection, SELECTION, true);
  if (drag && !('alive' in drag)) {
    const b = boxBetween(drag.start, drag.end, session.model.board);
    ctx.fillStyle = PREVIEW;
    if (tool === 'line') for (const [x, y] of lineCells(drag.start[0], drag.start[1], drag.end[0], drag.end[1])) cell(x, y);
    else if (tool === 'rectangle' && b) {
      if (drag.filled) {
        const [x0, y0] = camera.toScreen(b.x, b.y);
        const [x1, y1] = camera.toScreen(b.x + b.width, b.y + b.height);
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      } else for (const [x, y] of outlineCells(b)) cell(x, y);
    } else if (tool === 'select' && b) box(b, SELECTION, true);
    return;
  }
  if (!hover || drag) return;
  if (tool === 'stamp') {
    const { cells } = currentStamp();
    const [sw, sh] = extent(cells);
    const left = hover[0] - Math.floor(sw / 2), top = hover[1] - Math.floor(sh / 2);
    if (cells.length > PREVIEW_CELLS) box({ x: left, y: top, width: sw, height: sh }, PREVIEW, false);
    else {
      ctx.fillStyle = PREVIEW;
      for (const [x, y] of cells) cell(left + x, top + y);
    }
  } else if (tool !== 'pan' && session.model.board.inside(hover[0], hover[1])) {
    ctx.fillStyle = tool === 'erase' ? PREVIEW_ERASE : HOVER;
    cell(hover[0], hover[1]);
  }
}

// ---- The panel ----

function refresh() {
  if (!session) return;
  const { model, selection } = session;
  setText('flat-paint-count', model.count().toLocaleString('en'));
  byId('flat-paint-undo').disabled = !model.canUndo;
  byId('flat-paint-redo').disabled = !model.canRedo;
  for (const id of ['flat-paint-random', 'flat-paint-clear', 'flat-paint-copy']) byId(id).disabled = !selection;
  setText('flat-paint-selection', selection
    ? `Selected: ${selection.width.toLocaleString('en')} × ${selection.height.toLocaleString('en')} cells from (${selection.x}, ${selection.y})`
    : 'Nothing selected');
  setText('flat-paint-rules', `Rule ${ruleText(session.rules)}, from ${session.rulesFrom}.`);
}

function showPointer(cell) {
  const inside = cell && session?.model.board.inside(cell[0], cell[1]);
  setText('flat-paint-pointer', inside ? `${cell[0]}, ${cell[1]}` : '–');
}

function showHelp(open) {
  if (!session) return;
  session.help = open;
  byId('flat-paint-help').hidden = !open;
  byId('flat-paint-help-button').setAttribute('aria-expanded', String(open));
}

function wire() {
  if (wired) return;
  const panel = byId('flat-paint');
  if (!panel) return;
  wired = true;
  panel.addEventListener('click', (e) => {
    const button = e.target instanceof Element ? e.target.closest('button') : null;
    if (!button || !session) return;
    if (button.dataset.tool) setTool(button.dataset.tool);
    else if (button.dataset.action) act(button.dataset.action);
  });
  byId('flat-paint-stamp').addEventListener('change', (e) => chooseStamp(e.target.value));
  const file = byId('flat-paint-file');
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = ''; // so the same file can be chosen again
    importFile(chosen);
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('copy', (e) => {
    if (!session || typing(e.target)) return;
    if (session.selection) copySelection(e);
  });
  document.addEventListener('paste', (e) => {
    if (!session || typing(e.target)) return;
    const text = e.clipboardData?.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    pasteText(text);
  });
}

function typing(target) {
  return target instanceof HTMLElement && Boolean(target.closest('input, select, textarea'));
}

function onKey(e) {
  if (!session) return;
  const target = e.target;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (session.drag) toolFor().cancel();
    else if (session.help) showHelp(false);
    else if (session.selection) act('deselect');
    else closePainter();
    return;
  }
  if (typing(target)) return; // the density field and the stamp list take their own keys
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (ctrl && (key === 'z' || key === 'y')) {
    e.preventDefault();
    act(key === 'y' || e.shiftKey ? 'redo' : 'undo');
    return;
  }
  if (ctrl && key === 'a') {
    e.preventDefault();
    act('select-all');
    return;
  }
  if (ctrl || e.altKey) return; // Ctrl+C and Ctrl+V come as copy and paste
  const onButton = target instanceof HTMLElement && target.closest('button, a');
  const tool = Object.keys(TOOLS).find((t) => TOOLS[t] === key);
  if (tool) {
    e.preventDefault();
    setTool(tool);
  } else if (key === 'r' || key === 'm') {
    e.preventDefault();
    act(key === 'r' ? 'rotate' : 'flip');
  } else if (key === 'n') {
    e.preventDefault();
    act('random');
  } else if (key === 'Delete' || key === 'Backspace') {
    e.preventDefault();
    act('clear');
  } else if (key === 'Enter' && !onButton) {
    e.preventDefault();
    act('use');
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
