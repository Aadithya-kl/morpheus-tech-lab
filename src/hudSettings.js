// SPDX-License-Identifier: Apache-2.0
//
// Every mode's settings in the HUD (#130), as Game of Life 3D (unbounded) has had them since #69
// (src/explore/hud.js). The settings dialog these replace is gone:
//
// - The gear in the HUD panel's title, or the control bar's, opens the Mode popover, which picks
//   the mode. Each mode keeps its own settings, so switching back to one runs it as it was.
// - In the precomputed modes, Game of Life 3D (bounded), Rule 30's stacked 3D view, the sine wave
//   and the sandpile, the Grid, Seed and Rules boxes' gears open popovers beside their box, whose
//   Apply computes the run again. Grid: size and generations (the stacked view's size follows its
//   generations; the sandpile's follows the grains it drops until it is changed), the sandpile's
//   initial sand, grains per generation and 2D or 3D (#219), and the bounded mode's edge: wrapping around,
//   or walls with their own corner, edge and face rules. Seed: the bounded mode's shape. Rules:
//   its birth and survival.
// - Rule 30 is a flat mode (src/flat/, #215). Its stacked 3D view, Rule 30 with 3D on as it was
//   before, is the precomputed mode 'rule30Stack', which the Mode popover doesn't list: Rule 30's
//   Board popover opens it (openStackedRule30()), and its Grid popover goes back to the flat view.
//
// Above a high memory estimate, Apply asks first (#123), in the popover: Run anyway, or Change
// settings. Cancel, Esc or a click outside changes nothing (popover.js).

import { state } from './state.js';
import { initSimulation } from './simulationModel.js';
import { openPopover, closePopover, isPopoverOpen, placeOpenPopover } from './explore/popover.js';
import { parseCounts } from './explore/seed.js';
import { parseWalls } from './explore/setup.js';
import { rule30Size, sandpileSize, sandpileGrains, needsConfirmation, confirmText, MAX_GRAINS } from './memoryAdvice.js';
import { initAdvice, refreshAdvice, closeAdvice } from './adviceControl.js';
import { boundedShape } from './shapeGenerators.js';
import { FLAT_MODES } from './flat/modes.js';
import { defaultRule30Setup } from './flat/rule30Setup.js';

/** The modes the Mode popover offers, in its order; Contest opens from its banner. */
export const MODES = [
  {
    id: 'explore', name: 'Game of Life 3D', kind: 'Unbounded',
    about: "Conway's Game of Life in three dimensions, where each cell has 26 neighbours, in a world without walls: the pattern grows as far as it likes, for as long as you let it run. It computes on the CPU, in a background thread, keeping only the current generation, so its memory follows the live cells. Pause, step and restart it, try a preset simulation, a seed file or a seed of your own design, other rules, and an arena that ends the run, lets ships leave, wraps around or has walls.",
  },
  {
    id: 'gameOfLife', name: 'Game of Life 3D', kind: 'Bounded',
    about: "Conway's Game of Life in three dimensions, where each cell has 26 neighbours, in a fixed grid that wraps around, or has walls with their own corner, edge and face rules. The whole run is computed before it plays, so you can scrub it and play it backwards. It computes on your GPU with WebGPU where your browser has it, and on the CPU otherwise, with the same cells either way. It holds every generation in memory, so the grid's size and the run's length are what limit it.",
  },
  {
    id: 'life2d', name: 'Game of Life 2D', kind: 'Bounded',
    about: "Conway's Game of Life on a flat board that wraps around or has walls, where each cell has 8 neighbours, under any B/S rule. You pan and zoom the board rather than turning it in 3D, and a frame costs the same however many cells are alive. It computes on the CPU, in a background thread, 32 cells at a time, and keeps enough of the run to step and play it backwards or jump to any generation it has reached.",
  },
  {
    id: 'rule30', name: 'Rule 30', kind: 'Cellular',
    about: "A one-dimensional cellular automaton that generates complex, seemingly random patterns from simple rules. Each cell's state depends on its left, centre and right neighbours. It draws flat: each generation is a row down the board, which scrolls without end, and you set the seed by clicking cells in the top row. With 3D on, it runs the lab's 2D variant, a layer a generation, shown flat or stacked in 3D. It computes on the CPU, in a background thread, and steps and plays backwards too.",
  },
  {
    id: 'sineWave', name: 'Sine Wave', kind: 'Continuous',
    about: 'A continuous mathematical function visualised in discrete 3D space. It shows periodic oscillations and wave patterns, and how a continuous phenomenon can be sampled and displayed on a grid.',
  },
  {
    id: 'sandpile', name: 'Sandpile', kind: 'Abelian',
    about: 'The Abelian sandpile model, a self-organised critical system. Sand grains pile up and topple when they reach a threshold, setting off cascading avalanches with power-law sizes and fractal patterns.',
  },
  {
    id: 'wireworld', name: 'Wireworld 3D', kind: 'Circuits',
    about: "Wireworld, the cellular automaton for digital circuits, in three dimensions. Electrons run along wires: a head becomes a tail, a tail becomes wire, and a wire becomes a head when 1 or 2 of its 26 neighbours are heads. In 3D, wires cross by passing over each other. It computes on the CPU, in a background thread, and steps and plays backwards too.",
  },
];

/** The modes computed in full before they play, whose settings this module holds. */
const PRECOMPUTED = ['gameOfLife', 'rule30Stack', 'sineWave', 'sandpile'];

/** The bounded mode's shapes, their fields' names, and the largest size each takes. */
const SHAPES = [
  { key: 'cube', name: 'Cube' },
  { key: 'tetrahedron', name: 'Tetrahedron' },
  { key: 'octahedron', name: 'Octahedron' },
  { key: 'perlin', name: 'Perlin noise', noise: true, size: 'Noise detail', sizeMax: 100, density: 'Fill amount',
    about: 'Noise detail sets how fine the pattern is; fill amount how many cells live; the region how wide it spreads.' },
  { key: 'worley', name: 'Worley noise', noise: true, size: 'Feature points', sizeMax: 50, density: 'Activation distance',
    about: 'Feature points are the centres of its cells; activation distance how far from them cells live; the region how wide it spreads.' },
];
const shapeByKey = (key) => SHAPES.find((shape) => shape.key === key) ?? SHAPES[0];

/** The walls' kinds, as the bounded engine names them, and the neighbours each has. */
const WALLS = [
  { key: 'corner', state: 'corner', name: 'Corner', neighbours: 7 },
  { key: 'edge', state: 'edgeTwoFaces', name: 'Edge', neighbours: 11 },
  { key: 'face', state: 'face', name: 'Face', neighbours: 17 },
];

let wired = false;
/** What controls.js does around a run: reset the control bar, leave the streaming modes, etc. */
let hooks = { beforeRun: () => {}, afterRun: () => {}, enterExplore: () => {}, enterFlat: () => {}, enterWireworld: () => {}, showMode: () => {} };

/**
 * Wires the gears and the popovers. Runs once; controls.js calls it.
 * @param {{beforeRun: () => void, afterRun: () => void, enterExplore: () => void,
 *   enterFlat: (mode: string) => void, enterWireworld: () => void, showMode: () => void}} options -
 *   beforeRun: leaves Explore, Contests, the flat modes and Wireworld 3D, and resets the control
 *   bar; afterRun: refreshes the controls; enterExplore: starts Explore with its settings;
 *   enterFlat: starts a flat mode (src/flat/); enterWireworld: starts Wireworld 3D
 *   (src/wireworld/, #220); showMode: shows the mode's name and boxes
 */
export function initSettingsHud(options) {
  hooks = { ...hooks, ...options };
  if (wired) return;
  wired = true;
  wireMode();
  wireGrid();
  wireSeed();
  wireRules();
  initAdvice(() => (isPopoverOpen(byId('grid-popover')) ? adviceRun(gridDraft()) : adviceRun(runOf(state.simulationMode))));
}

/** Opens the Mode popover, from the control bar's gear as from the Mode box's. */
export function openModePopover() {
  const button = byId('hud-change-mode');
  if (button && !isPopoverOpen(byId('mode-popover'))) button.click();
}

// ---- A precomputed run: its settings, its estimate, and running it ----

/**
 * The settings of a precomputed mode, as they are now: its own size and generations, and the
 * settings it alone has.
 */
function runOf(mode) {
  const values = state.modeValues[mode] ?? {};
  const generations = values.generations ?? 100;
  const is3D = mode === 'rule30Stack'; // Rule 30 with 3D on, stacked
  const key = state.lifeShapeKey ?? 'cube';
  return {
    mode,
    generations,
    size: mode === 'rule30Stack' ? rule30Size(generations, true) : values.size ?? 50,
    is3D,
    initialSand: state.sandpileParams?.initialSand ?? 0,
    perGeneration: state.sandpileParams?.perGeneration ?? 1,
    dims: state.sandpileParams?.dims ?? 2,
    wrap: state.gridWrapping ?? true,
    walls: Object.fromEntries(WALLS.map((w) => [w.key, {
      birth: state.boundaryRules[w.state].birth, survival: state.boundaryRules[w.state].survival,
    }])),
    shape: { key, ...defaultParams(key), ...state.shapeParams[key] },
    rules: { birth: state.rules.birth, survival: state.rules.survival },
  };
}

function defaultParams(key) {
  return shapeByKey(key).noise ? { size: 10, density: 0.3, regionSize: 25 } : { size: 10, density: 1 };
}

/** A run as memoryAdvice.js's estimateRun() takes it. */
function adviceRun(run) {
  if (!run || !PRECOMPUTED.includes(run.mode)) return null;
  const { generations, size } = run;
  if (run.mode === 'rule30Stack') return { mode: 'rule30_2D', size, generations };
  if (run.mode === 'sineWave') return { mode: 'sineWave', size, generations };
  if (run.mode === 'sandpile') {
    const { initialSand, perGeneration, dims } = run;
    return { mode: 'sandpile', size, generations, initialSand, perGeneration, dims };
  }
  const { key, size: shapeSize, density, regionSize } = run.shape;
  return {
    mode: 'gameOfLife', size, generations,
    seed: { shape: key, size: shapeSize, density, regionSize: shapeByKey(key).noise ? regionSize : null },
  };
}

/** Runs `run`: its settings become the mode's, and the run is computed again. */
export async function startRun(run) {
  const { mode } = run;
  closeAdvice();
  state.simulationMode = mode;
  state.useRule30 = false; // Rule 30 (1D) is drawn flat (src/flat/, #215)
  state.useRule30_2D = mode === 'rule30Stack'; // the engine's name for Rule 30 in 3D
  state.useSineWave = mode === 'sineWave';
  state.useSandpile = mode === 'sandpile';
  state.modeValues[mode] = { ...state.modeValues[mode], size: run.size, generations: run.generations };
  state.sim_size = run.size;
  state.sim_generations = run.generations;
  if (mode === 'sandpile') {
    const { size, generations, initialSand, perGeneration, dims } = run;
    Object.assign(state.sandpileParams, { dims, initialSand, perGeneration });
    state.sandpileParams.byDims[dims] = { size, generations, initialSand, perGeneration };
  }
  if (mode === 'rule30Stack') state.shapeKey = 'rule30';
  if (mode === 'gameOfLife') {
    const { key, size, density, regionSize } = run.shape;
    const noise = shapeByKey(key).noise;
    const region = noise ? Math.min(run.size, regionSize) : null;
    state.shapes[key] = boundedShape(key, size, density, region);
    state.shapeKey = key;
    state.lifeShapeKey = key;
    state.shapeParams[key] = noise ? { size, density, regionSize: region } : { size, density };
    state.gridWrapping = run.wrap;
    state.rules = { ...run.rules, ...deathRules(run.rules.survival, 26) };
    for (const w of WALLS) {
      const rules = run.walls[w.key];
      state.boundaryRules[w.state] = { ...rules, ...deathRules(rules.survival, w.neighbours) };
    }
  }
  hooks.beforeRun();
  hooks.showMode();
  await initSimulation();
  hooks.afterRun();
  showBoxes();
}

/** Rule 30's stacked 3D view, from Rule 30's Board popover: its own precomputed run. */
export function openStackedRule30() {
  return startRun(runOf('rule30Stack'));
}

/** Isolation and overcrowding: the counts below and above every survival count. */
function deathRules(survival, neighbours) {
  if (!survival.length) return { isolation: [], overcrowding: [] };
  const all = Array.from({ length: neighbours + 1 }, (_, n) => n);
  return {
    isolation: all.filter((n) => n < survival[0]),
    overcrowding: all.filter((n) => n > survival[survival.length - 1]),
  };
}

/** Fills the precomputed modes' boxes from their settings. */
export function showBoxes() {
  const mode = state.simulationMode;
  if (!PRECOMPUTED.includes(mode)) return;
  const run = runOf(mode);
  setText('sim-size-value', n(state.sim_size));
  setText('sim-generations-value', n(state.sim_generations));
  setText('grid-edge-value', run.wrap ? 'wraps around' : 'walls');
  setText('grid-sand-value', n(run.initialSand));
  setText('grid-per-generation-value', n(run.perGeneration));
  setText('grid-sand-dims-value', run.dims === 3 ? 'in the cube (3D)' : 'flat (2D)');
  const shape = shapeByKey(run.shape.key);
  setText('shape-name-value', shape.name);
  setText('shape-size-value', String(run.shape.size));
  setText('shape-density-value', Number(run.shape.density).toFixed(2));
  setText('rules-birth', counts(state.rules.birth));
  setText('rules-survival', counts(state.rules.survival));
  setText('rules-isolation', counts(state.rules.isolation ?? []));
  setText('rules-overcrowd', counts(state.rules.overcrowding ?? []));
}

// ---- The popovers, shared ----

/**
 * Wires a gear to its popover. `build` gives the run Apply starts, or throws saying why not;
 * above a high memory estimate, Apply asks first.
 */
function wire(buttonId, popoverId, fill, build) {
  const button = byId(buttonId);
  const popover = byId(popoverId);
  if (!button || !popover) return;
  const error = popover.querySelector('.explore-error');
  const confirm = confirmBox(popover);
  button.onclick = () => {
    if (isPopoverOpen(popover)) {
      closePopover();
      return;
    }
    showError(error, null);
    confirm.hidden = true;
    fill();
    openPopover(button, popover, { onClose: closeAdvice });
    refreshAdvice();
  };
  popover.querySelector('[data-cancel]').onclick = () => closePopover();
  popover.addEventListener('input', () => {
    confirm.hidden = true;
    refreshAdvice();
  });
  const submit = (confirmed) => {
    let run;
    try {
      run = build();
    } catch (err) {
      showError(error, err.message);
      placeOpenPopover();
      return;
    }
    const advice = adviceRun(run);
    if (!confirmed && advice && needsConfirmation(advice)) {
      confirm.querySelector('p').textContent = confirmText(advice);
      confirm.hidden = false;
      confirm.querySelector('[data-run]').onclick = () => submit(true);
      confirm.querySelector('[data-back]').focus();
      placeOpenPopover();
      return;
    }
    closePopover();
    if (run.mode === 'explore') hooks.enterExplore();
    else if (FLAT_MODES.includes(run.mode)) hooks.enterFlat(run.mode);
    else if (run.mode === 'wireworld') hooks.enterWireworld();
    else if (run.mode !== 'none') startRun(run);
  };
  popover.onsubmit = (e) => {
    e.preventDefault();
    submit(false);
  };
}

// Apply's question above a high memory estimate (#123), at the popover's foot
function confirmBox(popover) {
  const box = document.createElement('div');
  box.className = 'memory-confirm hud-confirm';
  box.setAttribute('role', 'alertdialog');
  box.hidden = true;
  const text = document.createElement('p');
  const back = Object.assign(document.createElement('button'), { type: 'button', className: 'glass-button explore-small-button', textContent: 'Change settings' });
  back.dataset.back = '';
  back.onclick = () => {
    box.hidden = true;
    popover.querySelector('input, select')?.focus();
  };
  const run = Object.assign(document.createElement('button'), { type: 'button', className: 'glass-button explore-small-button', textContent: 'Run anyway' });
  run.dataset.run = '';
  const buttons = document.createElement('div');
  buttons.className = 'explore-save-actions';
  buttons.append(back, run);
  box.append(text, buttons);
  popover.append(box);
  return box;
}

// ---- Mode ----

let modeDraft = 'explore';

function wireMode() {
  const list = byId('mode-popover-list');
  if (!list) return;
  list.replaceChildren(...MODES.map((mode) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'mode-option';
    option.dataset.mode = mode.id;
    option.setAttribute('aria-pressed', 'false');
    const name = document.createElement('span');
    name.className = 'mode-option-name';
    name.textContent = mode.name;
    const kind = document.createElement('span');
    kind.className = 'mode-option-kind';
    kind.textContent = mode.kind;
    option.append(name, kind);
    option.onclick = () => {
      modeDraft = mode.id;
      showModeDraft();
    };
    return option;
  }));
  wire('hud-change-mode', 'mode-popover', () => {
    // In Contests, none of the list's modes; Rule 30's stacked view is Rule 30
    modeDraft = state.simulationMode === 'rule30Stack' ? 'rule30' : state.simulationMode;
    showModeDraft();
  }, () => {
    if (modeDraft === state.simulationMode) return { mode: 'none' }; // already running
    if (modeDraft === 'explore') return { mode: 'explore' };
    if (FLAT_MODES.includes(modeDraft) || modeDraft === 'wireworld') return { mode: modeDraft };
    return runOf(modeDraft);
  });
}

function showModeDraft() {
  for (const option of byId('mode-popover-list').children) {
    option.setAttribute('aria-pressed', String(option.dataset.mode === modeDraft));
  }
  const mode = MODES.find((m) => m.id === modeDraft);
  setText('mode-popover-about', mode?.about ?? '');
  let note = `Applying switches to ${mode?.name} (${mode?.kind.toLowerCase()}), with the settings it had last. Change them from its boxes.`;
  if (!mode) note = 'Choose a mode to leave the contests for it.';
  else if (FLAT_MODES.includes(modeDraft) || modeDraft === 'wireworld') note = `Applying switches to ${mode.name} (${mode.kind.toLowerCase()}).`;
  else if (modeDraft === state.simulationMode) note = 'This mode is running now.';
  setText('mode-popover-note', note);
  placeOpenPopover();
}

// ---- Grid: size, generations, and each mode's own ----

function wireGrid() {
  const generations = byId('sim-generations');
  const size = byId('sim-size');
  if (!generations || !size) return;
  // The stacked view's size follows its generations; the sandpile's starts from the grains it drops
  const follow = () => {
    const mode = state.simulationMode;
    const gens = Math.max(1, parseInt(generations.value, 10) || 1);
    if (mode === 'rule30Stack') size.value = String(rule30Size(gens, true));
    else if (mode === 'sandpile') {
      const { initialSand, perGeneration, dims } = gridDraft();
      const grains = sandpileGrains({
        generations: gens,
        initialSand: Math.max(0, initialSand || 0),
        perGeneration: Math.max(1, perGeneration || 1),
      });
      size.value = String(sandpileSize(grains, dims));
    }
  };
  for (const id of ['sim-generations', 'sandpile-initial-sand', 'sandpile-per-generation']) {
    byId(id).addEventListener('input', follow);
  }
  // The 2D/3D switch brings back the settings each had (#229). It listens to `input`, which
  // reaches it before the popover's own listener refreshes the advice from the fields.
  byId('sandpile-3d').addEventListener('input', () => {
    const dims = byId('sandpile-3d').checked ? 3 : 2;
    const params = state.sandpileParams;
    const values = dims === params.dims && state.simulationMode === 'sandpile'
      ? runOf('sandpile')
      : params.byDims[dims];
    byId('sim-size').value = String(values.size);
    byId('sim-generations').value = String(values.generations);
    byId('sandpile-initial-sand').value = String(values.initialSand);
    byId('sandpile-per-generation').value = String(values.perGeneration);
    showSandRange(dims);
  });
  for (const id of ['grid-edge-wrap', 'grid-edge-walls']) byId(id).addEventListener('change', showWallFields);
  wire('grid-change', 'grid-popover', fillGrid, () => {
    if (state.simulationMode === 'rule30Stack' && byId('rule30-flat').checked) {
      // Back to Rule 30's flat view, with 3D on: the 2D variant's current layer
      state.rule30 = Object.freeze({ ...(state.rule30 ?? defaultRule30Setup()), is3D: true });
      return { mode: 'rule30' };
    }
    const run = gridDraft();
    if (!Number.isInteger(run.generations) || run.generations < 1) throw new Error('Generations must be a whole number, 1 or more.');
    if (!Number.isInteger(run.size) || run.size < 1) throw new Error('Size must be a whole number, 1 or more.');
    if (run.mode === 'sandpile') {
      if (!Number.isInteger(run.initialSand) || run.initialSand < 0) throw new Error('Initial sand must be a whole number, 0 or more.');
      if (!Number.isInteger(run.perGeneration) || run.perGeneration < 1) throw new Error('Grains per generation must be a whole number, 1 or more.');
      const most = MAX_GRAINS[run.dims];
      if (sandpileGrains(run) > most) {
        throw new Error(`A ${run.dims === 3 ? '3D' : 'flat'} pile drops at most ${n(most)} grains in a run: the initial sand plus grains per generation × generations. More would take minutes to settle.`);
      }
    }
    if (run.mode === 'gameOfLife' && !run.wrap) run.walls = wallsFrom(parseWalls(wallTexts()));
    return run;
  });
}

function fillGrid() {
  const run = runOf(state.simulationMode);
  const mode = run.mode;
  byId('sim-size').value = String(run.size);
  byId('sim-generations').value = String(run.generations);
  byId('rule30-flat').checked = false;
  byId('sandpile-initial-sand').value = String(run.initialSand);
  byId('sandpile-per-generation').value = String(run.perGeneration);
  byId('sandpile-3d').checked = run.dims === 3;
  showSandRange(run.dims);
  byId('grid-edge-wrap').checked = run.wrap;
  byId('grid-edge-walls').checked = !run.wrap;
  for (const w of WALLS) {
    byId(`wall-${w.key}-birth`).value = counts(run.walls[w.key].birth);
    byId(`wall-${w.key}-survival`).value = counts(run.walls[w.key].survival);
  }
  byId('grid-size-row').hidden = mode === 'rule30Stack';
  byId('grid-rule30-row').hidden = mode !== 'rule30Stack';
  byId('grid-sand-row').hidden = mode !== 'sandpile';
  byId('grid-sand-dims-row').hidden = mode !== 'sandpile';
  byId('grid-edge-row').hidden = mode !== 'gameOfLife';
  setText('grid-size-about', mode === 'sandpile'
    ? 'The sandpile spreads as its grains pile up, so its size follows the grains it drops as you change them, wide enough that none fall off; you can still set it yourself. Grains that reach the edge fall off.' : '');
  byId('grid-size-about').hidden = mode !== 'sandpile';
  setText('grid-rule30-about', 'The stacked view starts from one cell in the middle, and its size follows its generations, so it has only those to set. It holds every generation in memory; the flat view keeps only the current layer, and runs without end.');
  setText('grid-note', 'Applying computes the run again, from generation 0.');
  showWallFields();
}

// The Grid popover's fields as a run, for the advice and for Apply
function gridDraft() {
  const run = runOf(state.simulationMode);
  const int = (id) => (byId(id).value.trim() === '' ? NaN : Number(byId(id).value));
  run.generations = int('sim-generations');
  run.size = run.mode === 'rule30Stack' ? rule30Size(Math.max(1, run.generations || 1), true) : int('sim-size');
  run.initialSand = int('sandpile-initial-sand');
  run.perGeneration = int('sandpile-per-generation');
  run.dims = byId('sandpile-3d').checked ? 3 : 2;
  run.wrap = byId('grid-edge-wrap').checked;
  return run;
}

/** The Initial Sand hint's range, for a flat pile (2) or a 3D one (3). */
function showSandRange(dims) {
  setText('sandpile-initial-sand-range-text', `0 - ${n(MAX_GRAINS[dims])}`);
  byId('sandpile-initial-sand').max = String(MAX_GRAINS[dims]);
}

function showWallFields() {
  byId('grid-walls').hidden = byId('grid-edge-wrap').checked;
  placeOpenPopover();
}

function wallTexts() {
  return Object.fromEntries(WALLS.map((w) => [w.key, {
    birth: byId(`wall-${w.key}-birth`).value, survival: byId(`wall-${w.key}-survival`).value,
  }]));
}

const wallsFrom = (walls) => Object.fromEntries(WALLS.map((w) => [w.key, walls[w.key]]));

// ---- Seed: the bounded mode's shape ----

function wireSeed() {
  const select = byId('life-shape');
  if (!select) return;
  select.replaceChildren(...SHAPES.map((shape) => new Option(shape.name, shape.key)));
  select.onchange = () => fillShapeFields(select.value);
  wire('life-change-seed', 'life-seed-popover', () => {
    const key = state.lifeShapeKey ?? 'cube';
    select.value = key;
    fillShapeFields(key);
  }, () => {
    const run = runOf('gameOfLife');
    const key = select.value;
    const shape = shapeByKey(key);
    const sizeMax = shape.sizeMax ?? run.size;
    const size = Number(byId('life-shape-size').value);
    const density = Number(byId('life-shape-density').value);
    const regionSize = Number(byId('life-shape-region').value);
    if (!Number.isInteger(size) || size < 1 || size > sizeMax) {
      throw new Error(`${shape.size ?? 'Size'} must be a whole number from 1 to ${sizeMax}${shape.sizeMax ? '' : ', the grid\'s size'}.`);
    }
    if (!(density >= 0 && density <= 1) || byId('life-shape-density').value.trim() === '') {
      throw new Error(`${shape.density ?? 'Density'} must be from 0 to 1.`);
    }
    if (shape.noise && (!Number.isInteger(regionSize) || regionSize < 1 || regionSize > run.size)) {
      throw new Error(`The region size must be a whole number from 1 to ${run.size}, the grid's size.`);
    }
    run.shape = shape.noise ? { key, size, density, regionSize } : { key, size, density };
    return run;
  });
}

// The shape's fields: its settings as they were last used
function fillShapeFields(key) {
  const shape = shapeByKey(key);
  const p = { ...defaultParams(key), ...state.shapeParams[key] };
  const gridSize = runOf('gameOfLife').size;
  setText('life-shape-size-label', shape.size ?? 'Size');
  setText('life-shape-size-hint', `1 - ${shape.sizeMax ?? gridSize}`);
  setText('life-shape-density-label', shape.density ?? 'Density');
  setText('life-shape-region-hint', `1 - ${gridSize}`);
  byId('life-shape-size').value = String(p.size);
  byId('life-shape-density').value = String(p.density);
  byId('life-shape-region').value = String(p.regionSize ?? 25);
  byId('life-shape-region-row').hidden = !shape.noise;
  setText('life-shape-about', shape.about ?? 'Density is the chance that each cell of the shape is alive.');
  setText('life-seed-note', 'Applying changes only the seed: the rules stay. It computes the run again, from generation 0.');
  placeOpenPopover();
}

// ---- Rules: the bounded mode's birth and survival ----

function wireRules() {
  const birth = byId('life-rule-birth');
  const survival = byId('life-rule-survival');
  if (!birth || !survival) return;
  survival.addEventListener('input', showDeathCounts);
  wire('life-change-rules', 'life-rules-popover', () => {
    birth.value = counts(state.rules.birth);
    survival.value = counts(state.rules.survival);
    setText('life-rules-note', 'Applying changes only the rules: the seed stays. It computes the run again, from generation 0.');
    showDeathCounts();
  }, () => {
    const run = runOf('gameOfLife');
    run.rules = { birth: parseCounts(birth.value, 'birth'), survival: parseCounts(survival.value, 'survival') };
    return run;
  });
}

function showDeathCounts() {
  let text = '–';
  let over = '–';
  try {
    const { isolation, overcrowding } = deathRules(parseCounts(byId('life-rule-survival').value, 'survival'), 26);
    text = isolation.length ? counts(isolation) : 'none';
    over = overcrowding.length ? counts(overcrowding) : 'none';
  } catch {
    // The field's message comes on Apply
  }
  setText('life-rules-isolation', text);
  setText('life-rules-overcrowding', over);
}

// ---- Small helpers ----

function byId(id) {
  return document.getElementById(id);
}

function setText(id, text) {
  const el = byId(id);
  if (el) el.textContent = text;
}

function showError(el, message) {
  if (!el) return;
  el.hidden = !message;
  el.textContent = message ?? '';
}

const n = (x) => Number(x).toLocaleString('en');

/** Counts as the HUD writes them, as the unbounded mode does: runs as ranges, such as 9-10 or 5-15. */
function counts(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    if (j > i) out.push(`${list[i]}-${list[j]}`);
    else out.push(String(list[i]));
    i = j;
  }
  return out.join(',');
}
