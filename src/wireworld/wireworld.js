// SPDX-License-Identifier: Apache-2.0
//
// The Wireworld 3D mode (#220). Like Explore and the flat modes, it never reaches
// initSimulation(): the Mode popover's Apply calls enterWireworld() (controls.js), which calls
// startWireworld(), and leaving the mode calls stopWireworld(). animate() calls wireworldFrame(),
// then renders the 3D scene as it does for Explore.
//
// The run lives in a Web Worker (run.worker.js): the flat modes' loop and FlatRun, over an engine
// that steps the circuit (engine.js), so it plays and steps either way and jumps to any generation
// it has reached. Its frames carry the conductors' states, a byte each; the page recolours the
// view (view.js) with the latest. The circuit comes from the Circuit box's popover (hud.js), or
// from the editor (editor.js, #236), and the run starts paused at generation 0.

import { state } from '../state.js';
import { initSpace } from '../space.js';
import { holdWidth, countWidth } from '../readouts.js';
import { exampleById } from './examples.js';
import { Circuit } from './circuit.js';
import { WireView } from './view.js';
import { initWireHud } from './hud.js';
import { openWireEditor, closeWireEditor } from './editor.js';

/** The speed slider's top position runs flat out, as in the flat modes; below it, 10 generations a second a step. */
const SLIDER_MAX = 10;
const AXES = ['x', 'y', 'z'];

const session = {
  view: null,
  worker: null,
  circuit: null,
  states: null, // generation 0's states
  frame: null, // the latest frame, not yet drawn
  status: null, // the latest frame's {generation, reached, live, playing, direction, rate}
};

export function isWireworld() {
  return state.simulationMode === 'wireworld';
}

/**
 * The mode's settings: which circuit it runs, a built-in one by its id, or 'custom', the one in
 * `circuit` ({name, width, height, depth, grid}), from the editor. Replaced, never edited.
 */
export function defaultWireSetup() {
  return Object.freeze({ example: 'crossing', circuit: null });
}

/**
 * What the mode's settings run: the circuit's name, its note, its box, its cells and, for a
 * circuit that has them, where the camera looks (view.js frameCamera()) and how bright its idle
 * wire is (WireView's `wire`).
 */
export function circuitOf(setup) {
  if (setup?.example === 'custom' && setup.circuit) {
    const { name, width, height, depth, grid } = setup.circuit;
    return { name: name || 'Your circuit', note: CUSTOM_NOTE, width, height, depth, grid };
  }
  const example = exampleById(setup?.example);
  const { sketch, camera = null, wire = 1 } = example.view ? example.view() : { sketch: example.build() };
  return { name: example.name, note: example.note, width: sketch.width, height: sketch.height, depth: sketch.depth, grid: sketch.grid, camera, wire };
}

/** What the Circuit box says of a circuit from the editor. */
export const CUSTOM_NOTE = 'Your circuit, built or opened in the editor. Edit… changes it; Save, in the editor, keeps it as a file.';

/** Starts the mode in a fresh scene, with the circuit its settings name, paused at generation 0. */
export function startWireworld() {
  stopWireworld();
  state.reset();
  state.autoRotateActive = false;
  // 3D view; switched to 2D, a slice is a layer, a y plane, from the bottom one up
  state.viewMode = 'full';
  state.sliceAxis = 'y';
  state.sliceIndex = 0;
  showSliceAxis('y');
  state.wireworld ??= defaultWireSetup();
  initSpace();
  document.body.classList.add('mode-wireworld');
  document.getElementById('loading-overlay')?.classList.add('hidden');
  initWireHud({ restart: () => startWireworld() });

  const chosen = circuitOf(state.wireworld);
  const circuit = Circuit.fromGrid(chosen.width, chosen.height, chosen.depth, chosen.grid);
  const states = circuit.statesFrom(chosen.grid);
  session.circuit = circuit;
  session.states = states;
  session.name = chosen.name;
  session.view = new WireView(state.scene, circuit, { wire: chosen.wire });
  session.view.show(states);
  session.view.frameCamera(state.camera, state.controls, chosen.camera);
  showCircuit(chosen, circuit);
  wireworldViewChanged();
  startRun();
}

function startRun() {
  session.worker?.terminate();
  session.frame = null;
  session.status = null;
  const worker = new Worker(new URL('./run.worker.js', import.meta.url), { type: 'module' });
  session.worker = worker;
  worker.onmessage = (event) => receive(event.data);
  worker.onerror = (event) => note(`The run stopped: ${event?.message ?? 'its Worker failed'}.`);
  setWireSpeed(document.getElementById('speed-control')?.value);
  const { circuit, states } = session;
  const cells = circuit.cells.slice();
  const copy = states.slice();
  worker.postMessage({
    type: 'start', width: circuit.width, height: circuit.height, depth: circuit.depth, cells, states: copy,
  }, [cells.buffer, copy.buffer]);
}

/**
 * The Circuit box's Edit…: pauses the run and opens the editor on the generation shown. Use runs
 * the edited circuit, as Your circuit, from generation 0.
 */
export function openWireEdit() {
  const { circuit, view } = session;
  if (!circuit || !view) return;
  send({ type: 'pause' });
  const generation = session.status?.generation ?? 0;
  openWireEditor({
    circuit: { width: circuit.width, height: circuit.height, depth: circuit.depth, grid: circuit.toGrid(view.states ?? session.states), name: session.name },
    note: generation ? `The circuit as it is at generation ${generation.toLocaleString('en')}, electrons where they are now.` : null,
    returnFocus: document.getElementById('wire-edit'),
    onUse: (edited) => {
      state.wireworld = Object.freeze({ ...state.wireworld, example: 'custom', circuit: Object.freeze(edited) });
      startWireworld();
    },
  });
}

/** Ends the mode: the Worker and the view go. */
export function stopWireworld() {
  closeWireEditor();
  session.worker?.terminate();
  session.worker = null;
  session.frame = null;
  session.status = null;
  session.circuit = null;
  session.states = null;
  if (session.view) {
    session.view.dispose();
    session.view = null;
  }
  document.body.classList.remove('mode-wireworld');
  note(null);
}

/** animate() calls this before it renders: the latest frame recolours the view. */
export function wireworldFrame() {
  const { view, frame } = session;
  if (!view) return;
  if (frame) {
    session.frame = null;
    view.show(frame.words);
  }
  view.frame({ cellSize: state.cellSize, flip: state.flipOrientation });
}

/**
 * The control bar's 3D or 2D, its axis or the slice slider changed: the view draws the box whole,
 * or one plane of it, and the slider spans the box's side on the slice's axis.
 */
export function wireworldViewChanged() {
  const { view, circuit } = session;
  if (!view || !circuit) return;
  const a = Math.max(0, AXES.indexOf(state.sliceAxis));
  const side = [circuit.width, circuit.height, circuit.depth][a];
  const index = Math.min(side - 1, Math.max(0, state.sliceIndex ?? 0));
  state.sliceIndex = index;
  const slider = document.getElementById('slice-index');
  if (slider) {
    slider.min = '0';
    slider.max = `${side - 1}`;
    slider.value = `${index}`;
  }
  const slicing = state.viewMode === 'slice';
  if (slicing) {
    const display = document.getElementById('view-controls-display-text');
    if (display) {
      display.textContent = `${index} / ${side - 1}`;
      holdWidth(display, countWidth(side - 1));
    }
  }
  view.setSlice(slicing ? { axis: a, index } : null);
}

// The control bar's axis buttons show `axis` as the one a slice is taken along
function showSliceAxis(axis) {
  const tri = document.getElementById('triStateButton');
  if (!tri) return;
  for (const section of tri.querySelectorAll('.state-section')) {
    section.classList.toggle('active', section.dataset.value === axis);
  }
  for (const a of AXES) tri.classList.toggle(`state-active-${a}`, a === axis);
}

// ---- The control bar ----

/** Play or pause, in the control bar's direction. */
export function wireTogglePlay() {
  if (session.status?.playing) send({ type: 'pause' });
  else send({ type: 'play', direction: state.isReversing ? -1 : 1 });
}

/** One generation, in the control bar's direction, while paused. */
export function wireStep() {
  if (!session.status?.playing) send({ type: 'step', direction: state.isReversing ? -1 : 1 });
}

/** The direction changed: a playing run turns round. */
export function wireDirectionChanged() {
  if (session.status?.playing) send({ type: 'play', direction: state.isReversing ? -1 : 1 });
}

/** Back to generation 0, paused: the control bar's Restart. */
export function wireRestart() {
  send({ type: 'seek', generation: 0 });
}

/** The Run box's scrub bar: a generation reached so far. */
export function wireSeek(generation) {
  send({ type: 'seek', generation });
}

/** The speed slider. */
export function setWireSpeed(value) {
  const v = Number(value ?? SLIDER_MAX);
  const rate = v >= SLIDER_MAX ? null : Math.max(0.1, v) * 10;
  send({ type: 'rate', rate });
  setText('bottom-speed-value', rate === null ? 'max' : `${Math.round(rate)}`);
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
  setText('wire-generation', n(generation));
  setText('wire-electrons', n(live));
  setText('wire-rate', playing ? n(rate) : '0');
  const scrub = document.getElementById('wire-scrub');
  if (scrub && document.activeElement !== scrub) {
    scrub.max = String(reached);
    scrub.value = String(generation);
  } else if (scrub) {
    scrub.max = String(Math.max(Number(scrub.max), reached));
  }
  setText('wire-scrub-reached', n(reached));
  const bottomGen = document.getElementById('bottom-gen');
  if (bottomGen) {
    bottomGen.textContent = n(generation);
    holdWidth(bottomGen, countWidth(Math.max(reached, 9999)));
  }
  // The control bar follows the run: play or pause
  state.isPlaying = playing;
  const icon = document.getElementById('playPauseIcon');
  if (icon) icon.className = playing ? 'pause' : 'play';
  setText('bottom-state-value', playing ? 'play' : 'pause');
  document.getElementById('stepButton')?.classList.toggle('disabled', playing);
}

function showCircuit(chosen, circuit) {
  setText('wire-circuit-name', chosen.name);
  setText('wire-box', `${circuit.width} × ${circuit.height} × ${circuit.depth}`);
  setText('wire-conductors', circuit.size.toLocaleString('en'));
  setText('wire-circuit-note', chosen.note);
  ['wire-generation', 'wire-electrons', 'wire-rate'].forEach((id) => setText(id, '0'));
}

function note(text) {
  const el = document.getElementById('wire-note');
  if (!el) return;
  el.hidden = !text;
  el.textContent = text ?? '';
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}
