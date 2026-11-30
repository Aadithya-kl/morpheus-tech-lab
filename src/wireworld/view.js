// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's view (#220): a circuit's conductors as points in the lab's 3D scene, coloured by
// state, and the box's outline. Empty cells aren't drawn. A circuit's cells never move, so the
// points' positions are written once, and each frame only recolours them; a slice (the control
// bar's 2D) draws the cells of one plane alone.

import * as THREE from 'three';
import { WIRE, HEAD, TAIL } from './circuit.js';
import { frameBox } from '../explore/framing.js';

/** Each state's colour, as [r, g, b] from 0 to 1: dim copper wire, bright heads, warm tails. */
export const COLOURS = Object.freeze({
  [WIRE]: [0.3, 0.17, 0.08],
  [HEAD]: [0.62, 0.95, 1],
  [TAIL]: [1, 0.42, 0.12],
});

export class WireView {
  /**
   * @param {THREE.Scene} scene
   * @param {import('./circuit.js').Circuit} circuit
   */
  constructor(scene, circuit) {
    this.circuit = circuit;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.material = new THREE.PointsMaterial({ size: 0.9, vertexColors: true, sizeAttenuation: true });
    const n = circuit.size;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * Math.max(1, n)), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * Math.max(1, n)), 3));
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.group.add(this.points);
    this.states = null;
    this.shown = null; // the conductors drawn, in draw order
    this.centre = [(circuit.width - 1) / 2, (circuit.height - 1) / 2, (circuit.depth - 1) / 2];
    this.outline();
    this.setSlice(null);
  }

  /** The box's size, centred on the origin, for framing the camera. */
  get size() {
    return [this.circuit.width, this.circuit.height, this.circuit.depth];
  }

  /**
   * Draws only the cells whose coordinate on `axis` (0, 1 or 2) is `index`, or every cell for
   * null.
   * @param {{axis: number, index: number} | null} slice
   */
  setSlice(slice) {
    const { circuit } = this;
    const shown = [];
    for (let i = 0; i < circuit.size; i++) {
      if (!slice || circuit.at(circuit.cells[i])[slice.axis] === slice.index) shown.push(i);
    }
    this.shown = Int32Array.from(shown);
    const positions = this.points.geometry.attributes.position.array;
    for (let k = 0; k < this.shown.length; k++) {
      const [x, y, z] = circuit.at(circuit.cells[this.shown[k]]);
      positions[3 * k] = x - this.centre[0];
      positions[3 * k + 1] = y - this.centre[1];
      positions[3 * k + 2] = z - this.centre[2];
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.shown.length);
    if (this.states) this.show(this.states);
  }

  /** Colours the cells by a generation's states, one byte a conductor. */
  show(states) {
    this.states = states;
    const colours = this.points.geometry.attributes.color.array;
    const { shown } = this;
    for (let k = 0; k < shown.length; k++) {
      const c = COLOURS[states[shown[k]]] ?? COLOURS[WIRE];
      colours[3 * k] = c[0];
      colours[3 * k + 1] = c[1];
      colours[3 * k + 2] = c[2];
    }
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  /** Points the camera at the box from above and in front, far enough to see all of it. */
  frameCamera(camera, controls) {
    const half = this.size.map((side) => (side - 1) / 2);
    const { distance } = frameBox({ min: half.map((h) => -h), max: half }, camera.fov, camera.aspect);
    const direction = new THREE.Vector3(0.3, 0.85, 0.75).normalize();
    controls.target.set(0, 0, 0);
    camera.position.copy(direction.multiplyScalar(distance));
    camera.far = Math.max(1000, 4 * distance);
    camera.updateProjectionMatrix();
    camera.lookAt(0, 0, 0);
    controls.update();
  }

  /** The cell size and the orientation toggle, every frame. */
  frame({ cellSize, flip }) {
    this.material.size = 0.75 * (cellSize ?? 1.2);
    this.group.scale.y = flip ? -1 : 1;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
    this.box?.geometry.dispose();
    this.box?.material.dispose();
    this.group.removeFromParent();
  }

  // The box's outline: its walls, half a cell outside the outermost cells
  outline() {
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(...this.size));
    const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 });
    this.box = new THREE.LineSegments(edges, material);
    this.group.add(this.box);
  }
}
