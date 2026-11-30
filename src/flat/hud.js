// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's HUD (#212): the Board box's gear opens its popover (the board's size, its
// edge, the rule and the seed), whose Apply starts a new run with them; the Run box's scrub bar
// goes to any generation the run has reached. The popover opens through explore/popover.js, as
// every HUD popover does.

import { state } from '../state.js';
import { openPopover, closePopover, isPopoverOpen, placeOpenPopover } from '../explore/popover.js';
import { readSetup, SEEDS, MAX_SIDE } from './setup.js';
import { MIN_SIDE } from './life.js';
import { ruleText } from './rules.js';
// flat.js imports this module too; each only calls the other's functions after both have loaded
import { flatCanDraw, flatSeek } from './flat.js';

let wired = false;
let hooks = { restart: () => {} };

/**
 * Wires the Board popover and the scrub bar, once.
 * @param {{restart: () => void}} options - restart: starts a new run with state.flat
 */
export function initFlatHud(options) {
  hooks = { ...hooks, ...options };
  if (wired) return;
  const button = byId('flat-change-board');
  const popover = byId('flat-board-popover');
  if (!button || !popover) return;
  wired = true;

  const seed = byId('flat-seed');
  seed.replaceChildren(...SEEDS.map(({ key, name }) => Object.assign(document.createElement('option'), { value: key, textContent: name })));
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
  popover.querySelector('[data-cancel]').onclick = () => closePopover();
  popover.onsubmit = (e) => {
    e.preventDefault();
    let setup;
    try {
      setup = readSetup({
        width: byId('flat-width').value,
        height: byId('flat-height').value,
        edge: byId('flat-edge-walls').checked ? 'walls' : 'wrap',
        rule: byId('flat-rule').value,
        seed: seed.value,
        density: byId('flat-density').value,
      }, Math.floor(Math.random() * 2 ** 31)); // a new soup on every Apply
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

// The popover's fields from state.flat
function fill() {
  const setup = state.flat;
  byId('flat-width').value = String(setup.width);
  byId('flat-height').value = String(setup.height);
  byId('flat-edge-wrap').checked = setup.edge === 'wrap';
  byId('flat-edge-walls').checked = setup.edge === 'walls';
  byId('flat-rule').value = ruleText(setup.rules);
  byId('flat-seed').value = setup.seed.key;
  byId('flat-density').value = String(setup.seed.key === 'random' ? setup.seed.density : 0.25);
  showSeed();
}

function showSeed() {
  const kind = SEEDS.find((s) => s.key === byId('flat-seed').value);
  byId('flat-density-row').hidden = kind?.key !== 'random';
  setText('flat-seed-about', kind?.about ?? '');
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
