// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's HUD (#212): the Board box's gear opens its popover (the board's size, its
// edge, the rule and the seed), whose Apply starts a new run with them; the Run box's scrub bar
// goes to any generation the run has reached. A seed painted or imported (#214) stays on the
// popover's list, as Your pattern, until another seed is applied. The popover opens through explore/popover.js, as
// every HUD popover does.
//
// In Rule 30 (#215) the same popover sets state.rule30 instead: 1D or, with 3D on, the lab's 2D
// variant, each with its own board and seed, and no rule to set. With 3D on it also offers the
// stacked 3D view, which is the precomputed run Rule 30 with 3D had before (hudSettings.js); its
// Apply leaves the flat view for it.

import { state } from '../state.js';
import { openPopover, closePopover, isPopoverOpen, placeOpenPopover } from '../explore/popover.js';
import { readSetup, SEEDS, MAX_SIDE, PATTERN } from './setup.js';
import { MIN_SIDE } from './life.js';
import { ruleText } from './rules.js';
import { readRule30Setup, rule30Board, RULE30_SEEDS, CELLS } from './rule30Setup.js';
// flat.js imports this module too; each only calls the other's functions after both have loaded
import { flatCanDraw, flatSeek } from './flat.js';

let wired = false;
let hooks = { restart: () => {}, stacked: () => {} };

const isRule30 = () => state.simulationMode === 'rule30';
/** The board's fields, which the stacked 3D view doesn't use. */
const FIELDS = ['flat-width', 'flat-height', 'flat-seed', 'flat-edge-wrap', 'flat-edge-walls', 'flat-density'];

/**
 * Wires the Board popover and the scrub bar, once.
 * @param {{restart: () => void, stacked: () => void}} options - restart: starts a new run with
 *   the mode's settings; stacked: leaves the flat view for Rule 30's stacked 3D view
 */
export function initFlatHud(options) {
  hooks = { ...hooks, ...options };
  if (wired) return;
  const button = byId('flat-change-board');
  const popover = byId('flat-board-popover');
  if (!button || !popover) return;
  wired = true;

  const seed = byId('flat-seed');
  for (const id of ['flat-width-hint', 'flat-height-hint']) setText(id, `${MIN_SIDE} - ${MAX_SIDE.toLocaleString('en')}`);
  const error = popover.querySelector('.explore-error');

  button.onclick = () => {
    if (isPopoverOpen(popover)) {
      closePopover();
      return;
    }
    fill();
    showError(error, null);
    openPopover(button, popover);
  };
  seed.onchange = () => {
    showSeed();
    placeOpenPopover();
  };
  // Rule 30: 3D on or off brings that one's own board and seed into the fields
  byId('flat-rule30-3d').onchange = () => {
    fillRule30(byId('flat-rule30-3d').checked);
    placeOpenPopover();
  };
  for (const id of ['flat-view-flat', 'flat-view-stacked']) byId(id).onchange = showView;
  popover.querySelector('[data-cancel]').onclick = () => closePopover();
  popover.onsubmit = (e) => {
    e.preventDefault();
    if (isRule30()) {
      applyRule30(error);
      return;
    }
    let setup;
    try {
      setup = readSetup({
        width: byId('flat-width').value,
        height: byId('flat-height').value,
        edge: byId('flat-edge-walls').checked ? 'walls' : 'wrap',
        rule: byId('flat-rule').value,
        seed: seed.value,
        density: byId('flat-density').value,
      }, Math.floor(Math.random() * 2 ** 31), state.flat); // a new soup on every Apply
    } catch (err) {
      showError(error, err.message);
      placeOpenPopover();
      return;
    }
    if (!flatCanDraw(setup.width, setup.height)) {
      showError(error, `This browser can't draw a ${setup.width.toLocaleString('en')} × ${setup.height.toLocaleString('en')} board: try a smaller one.`);
      placeOpenPopover();
      return;
    }
    state.flat = setup;
    closePopover();
    hooks.restart();
  };
  const scrub = byId('flat-scrub');
  scrub?.addEventListener('input', () => flatSeek(Number(scrub.value)));
}

// Rule 30's Apply: a new run on the flat view, or the stacked 3D view
function applyRule30(error) {
  const is3D = byId('flat-rule30-3d').checked;
  let setup;
  try {
    setup = readRule30Setup({
      is3D,
      width: byId('flat-width').value,
      height: byId('flat-height').value,
      edge: byId('flat-edge-walls').checked ? 'walls' : 'wrap',
      seed: byId('flat-seed').value,
      density: byId('flat-density').value,
    }, Math.floor(Math.random() * 2 ** 31), state.rule30);
  } catch (err) {
    showError(error, err.message);
    placeOpenPopover();
    return;
  }
  if (is3D && byId('flat-view-stacked').checked) {
    state.rule30 = setup; // so the flat view, from the stacked one, opens with 3D on
    closePopover();
    hooks.stacked();
    return;
  }
  const { width, height } = rule30Board(setup);
  if (!flatCanDraw(width, height)) {
    showError(error, `This browser can't draw a ${width.toLocaleString('en')} × ${height.toLocaleString('en')} board: try a smaller one.`);
    placeOpenPopover();
    return;
  }
  state.rule30 = setup;
  closePopover();
  hooks.restart();
}

// The popover's fields from the mode's settings
function fill() {
  const rule30 = isRule30();
  byId('flat-rule30-row').hidden = !rule30;
  byId('flat-rule-row').hidden = rule30;
  if (rule30) {
    byId('flat-rule30-3d').checked = state.rule30.is3D;
    byId('flat-view-flat').checked = true;
    fillRule30(state.rule30.is3D);
    return;
  }
  setText('flat-height-label', 'Height');
  for (const id of FIELDS) byId(id).disabled = false;
  const setup = state.flat;
  byId('flat-width').value = String(setup.width);
  byId('flat-height').value = String(setup.height);
  byId('flat-edge-wrap').checked = setup.edge === 'wrap';
  byId('flat-edge-walls').checked = setup.edge === 'walls';
  byId('flat-rule').value = ruleText(setup.rules);
  // The seeds, and the visitor's own pattern first while it is the seed
  const options = SEEDS.map(({ key, name }) => Object.assign(document.createElement('option'), { value: key, textContent: name }));
  if (setup.seed.key === PATTERN) {
    options.unshift(Object.assign(document.createElement('option'), { value: PATTERN, textContent: `Your pattern: ${setup.seed.name}` }));
  }
  byId('flat-seed').replaceChildren(...options);
  byId('flat-seed').value = setup.seed.key;
  byId('flat-density').value = String(setup.seed.key === 'random' ? setup.seed.density : 0.25);
  showSeed();
}

// Rule 30's fields for 1D, or for the 2D variant with 3D on, from what each had last
function fillRule30(is3D) {
  const board = rule30Board({ ...state.rule30, is3D });
  byId('flat-width').value = String(board.width);
  byId('flat-height').value = String(board.height);
  setText('flat-height-label', is3D ? 'Height' : 'Rows shown');
  byId('flat-edge-wrap').checked = board.edge === 'wrap';
  byId('flat-edge-walls').checked = board.edge === 'walls';
  const options = RULE30_SEEDS.map(({ key, name }) => Object.assign(document.createElement('option'), { value: key, textContent: name }));
  if (!is3D && board.seed.key === CELLS) {
    options.unshift(Object.assign(document.createElement('option'), { value: CELLS, textContent: 'Your cells' }));
  }
  byId('flat-seed').replaceChildren(...options);
  byId('flat-seed').value = board.seed.key;
  byId('flat-density').value = String(board.seed.key === 'random' ? board.seed.density : 0.5);
  showView();
  showSeed();
}

// The 2D variant's view: flat, or stacked in 3D, which has its own settings
function showView() {
  const is3D = byId('flat-rule30-3d').checked;
  const stacked = is3D && byId('flat-view-stacked').checked;
  byId('flat-view-row').hidden = !is3D;
  for (const id of FIELDS) byId(id).disabled = stacked;
  setText('flat-rule30-about', !is3D
    ? 'Rule 30 (1D): each generation is a row down the board, which scrolls once it is full. The board keeps the rows shown; the run goes on without end.'
    : stacked
      ? 'The stacked view is a run of its own, one cell in the middle, computed before it plays: set its generations in its Grid box. The fields below are the flat view\'s.'
      : 'The 2D variant: each cell\'s rows of three each give a Rule 30 result, and the rows above and below flip the middle one\'s. The board shows the current layer.');
  placeOpenPopover();
}

function showSeed() {
  if (isRule30()) {
    const key = byId('flat-seed').value;
    byId('flat-density-row').hidden = key !== 'random';
    setText('flat-seed-about', key === CELLS
      ? 'The cells you clicked in the top row, kept in the middle on a board of another width.'
      : RULE30_SEEDS.find((s) => s.key === key)?.about ?? '');
    return;
  }
  const key = byId('flat-seed').value;
  const kind = SEEDS.find((s) => s.key === key);
  byId('flat-density-row').hidden = kind?.key !== 'random';
  setText('flat-seed-about', key === PATTERN ? patternAbout(state.flat.seed) : kind?.about ?? '');
}

function patternAbout({ pattern, count }) {
  const n = count.toLocaleString('en');
  if (!pattern) return 'The board you painted, with no live cells. Paint, in this box, changes it.';
  return `The pattern you painted or imported: ${n} ${count === 1 ? 'cell' : 'cells'} in a ${pattern.width} × ${pattern.height} box. On a board of another size it goes in the middle. Paint, in this box, changes it.`;
}

function showError(el, text) {
  if (!el) return;
  el.hidden = !text;
  el.textContent = text ?? '';
}

function byId(id) {
  return document.getElementById(id);
}

function setText(id, text) {
  const el = byId(id);
  if (el) el.textContent = text;
}
