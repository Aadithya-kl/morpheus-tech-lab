// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's HUD (#220): the Circuit box's gear opens its popover, which picks a built-in
// circuit and says what it does; Apply starts a new run with it. The Run box's scrub bar goes to
// any generation the run has reached. The popover opens through explore/popover.js, as every HUD
// popover does.

import { state } from '../state.js';
import { openPopover, closePopover, isPopoverOpen, placeOpenPopover } from '../explore/popover.js';
import { EXAMPLES, exampleById } from './examples.js';
// wireworld.js imports this module too; each only calls the other's functions after both have loaded
import { wireSeek } from './wireworld.js';

let wired = false;
let hooks = { restart: () => {} };

/**
 * Wires the Circuit popover and the scrub bar, once.
 * @param {{restart: () => void}} options - restart: starts the mode again with its settings
 */
export function initWireHud(options) {
  hooks = { ...hooks, ...options };
  if (wired) return;
  const button = byId('wire-change-circuit');
  const popover = byId('wire-circuit-popover');
  if (!button || !popover) return;
  wired = true;

  const select = byId('wire-example');
  for (const example of EXAMPLES) {
    const option = document.createElement('option');
    option.value = example.id;
    option.textContent = example.name;
    select.append(option);
  }
  const about = () => {
    byId('wire-example-about').textContent = exampleById(select.value).note;
    placeOpenPopover();
  };
  select.onchange = about;
  button.onclick = () => {
    if (isPopoverOpen(popover)) {
      closePopover();
      return;
    }
    select.value = exampleById(state.wireworld?.example).id;
    about();
    openPopover(button, popover);
  };
  popover.querySelector('[data-cancel]').onclick = () => closePopover();
  popover.onsubmit = (e) => {
    e.preventDefault();
    state.wireworld = Object.freeze({ ...state.wireworld, example: exampleById(select.value).id });
    closePopover();
    hooks.restart();
  };

  const scrub = byId('wire-scrub');
  scrub.oninput = () => wireSeek(Number(scrub.value));
}

function byId(id) {
  return document.getElementById(id);
}
