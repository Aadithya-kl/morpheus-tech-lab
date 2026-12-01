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
import { wireSeek, openWireEdit, CUSTOM_NOTE } from './wireworld.js';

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
  // The built-in circuits, and Your circuit once the editor has made one
  const fillList = () => {
    const custom = state.wireworld?.circuit;
    select.replaceChildren(...[...(custom ? [{ id: 'custom', name: custom.name || 'Your circuit' }] : []), ...EXAMPLES].map(({ id, name }) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = name;
      return option;
    }));
  };
  const about = () => {
    byId('wire-example-about').textContent = select.value === 'custom' ? CUSTOM_NOTE : exampleById(select.value).note;
    placeOpenPopover();
  };
  select.onchange = about;
  button.onclick = () => {
    if (isPopoverOpen(popover)) {
      closePopover();
      return;
    }
    fillList();
    select.value = state.wireworld?.example === 'custom' ? 'custom' : exampleById(state.wireworld?.example).id;
    about();
    openPopover(button, popover);
  };
  popover.querySelector('[data-cancel]').onclick = () => closePopover();
  popover.onsubmit = (e) => {
    e.preventDefault();
    const example = select.value === 'custom' ? 'custom' : exampleById(select.value).id;
    state.wireworld = Object.freeze({ ...state.wireworld, example });
    closePopover();
    hooks.restart();
  };

  const scrub = byId('wire-scrub');
  scrub.oninput = () => wireSeek(Number(scrub.value));
  byId('wire-edit').onclick = () => openWireEdit();
}

function byId(id) {
  return document.getElementById(id);
}
