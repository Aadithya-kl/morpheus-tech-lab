// SPDX-License-Identifier: Apache-2.0
//
// Wireworld 3D's editor view (#236): the circuit's box drawn into the lab's own renderer while the
// editor is open, with its own scene, camera and orbit controls, as the seed editor's view does
// (explore/editorView.js). Every conductor is a cube in its state's colour. The plane the editor
// works in, the one through the cursor across the axis, shows its empty cells as dots, to be
// clicked. The rest of the box is shown, faded or hidden: hidden, the editor shows one plane at a
// time. The selection is a translucent box, the cursor a wireframe cube with guides along the
// axes. It draws only when something changes.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EMPTY } from './circuit.js';
import { COLOURS } from './view.js';

/** The views the panel's buttons give: where the camera stands, from the box's centre. */
const VIEWS = {
  front: [0, 0, 1],
  top: [0, 1, 0.0001], // straight down onto a layer, with -z at the top of the screen
  side: [1, 0, 0],
  angled: [0.5, 0.75, 0.6],
};

const SELECTED_TINT = new THREE.Color(1, 0.92, 0.45);
const DOT = new THREE.Color(0.32, 0.36, 0.42);
const DOT_SELECTED = new THREE.Color(0.65, 0.92, 1);
const AXIS_COLOURS = [0xff5a5a, 0x5aff7a, 0x5a9cff]; // x red, y green, z blue

/** How the cells off the working plane are drawn: as they are, faded, or not at all. */
export const REST = ['show', 'fade', 'hide'];

export class WireEditorView {
  /**
   * @param {THREE.WebGLRenderer} renderer - the lab's renderer, borrowed while the editor is open
   * @param {{flip?: boolean}} [options] - flip: draw y downward, as the lab's orientation toggle does
   */
  constructor(renderer, { flip = false } = {}) {
    this.renderer = renderer;
    this.dirty = true;
    this.inset = { right: 0, bottom: 0 };
    this.size = [1, 1, 1];

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x141414);
    const light = new THREE.DirectionalLight(0xffffff, 1.6);
    light.position.set(1, 2, 3);
    this.scene.add(light, new THREE.AmbientLight(0xffffff, 0.9));

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = false;
    this.onChange = () => { this.dirty = true; };
    this.controls.addEventListener('change', this.onChange);

    this.group = new THREE.Group();
    this.group.scale.y = flip ? -1 : 1;
    this.scene.add(this.group);

    this.cubeGeometry = new THREE.BoxGeometry(0.84, 0.84, 0.84);
    this.solidMaterial = new THREE.MeshLambertMaterial();
    this.fadedMaterial = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.12, depthWrite: false });
    this.solid = null;
    this.faded = null;
    this.capacity = 0;
    this.solidPlaces = new Int32Array(0);
    this.grow(0); // the instanced meshes, before anything is drawn

    this.dotMaterial = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, sizeAttenuation: true });
    this.dots = new THREE.Points(new THREE.BufferGeometry(), this.dotMaterial);
    this.dots.frustumCulled = false;
    this.workPlane = null; // the plane clicks land on: {axis, at}
    this.group.add(this.dots);

    this.outline = null;
    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.selectionFill = new THREE.Mesh(unit, new THREE.MeshBasicMaterial({
      color: 0xffe066, transparent: true, opacity: 0.1, depthWrite: false,
    }));
    this.group.add(this.selectionFill);
    this.selectionEdges = this.edges(unit, 0xffe066, 0.95);
    this.cursor = this.edges(new THREE.BoxGeometry(1.12, 1.12, 1.12), 0xffffff, 1);
    this.guides = AXIS_COLOURS.map((colour) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.85 }));
      line.frustumCulled = false;
      this.group.add(line);
      return line;
    });

    this.raycaster = new THREE.Raycaster();
    this.fitScale = 1;
    this.resize();
  }

  /** The box's centre, where the camera looks. */
  get centre() {
    return new THREE.Vector3(...this.size.map((s) => (s - 1) / 2));
  }

  /**
   * Redraws from the model.
   * @param {import('./editorModel.js').WireDesign} model
   * @param {{rest?: 'show' | 'fade' | 'hide'}} [options]
   */
  update(model, { rest = 'show' } = {}) {
    if (model.size.some((s, a) => s !== this.size[a])) this.setBox(model.size);
    const { width, height, grid } = model;
    const sel = model.selection();
    const plane = model.plane();
    const within = (box, x, y, z) => x >= box.min[0] && x <= box.max[0] && y >= box.min[1] && y <= box.max[1]
      && z >= box.min[2] && z <= box.max[2];
    const count = model.count;
    if (count > this.capacity) this.grow(count);
    const matrix = new THREE.Matrix4();
    const colour = new THREE.Color();
    let solid = 0;
    let faded = 0;
    for (let i = 0; i < grid.length; i++) {
      const s = grid[i];
      if (s === EMPTY) continue;
      const x = i % width, y = Math.floor(i / width) % height, z = Math.floor(i / (width * height));
      const onPlane = within(plane, x, y, z);
      if (!onPlane && rest === 'hide') continue;
      colour.setRGB(...COLOURS[s]);
      if (within(sel, x, y, z)) colour.lerp(SELECTED_TINT, 0.5);
      matrix.makeTranslation(x, y, z);
      const dim = !onPlane && rest === 'fade';
      const mesh = dim ? this.faded : this.solid;
      const k = dim ? faded++ : solid++;
      mesh.setMatrixAt(k, matrix);
      mesh.setColorAt(k, colour);
      if (!dim) this.solidPlaces[k] = i;
    }
    for (const [mesh, n] of [[this.solid, solid], [this.faded, faded]]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.drawPlane(model, plane, sel, within);

    const size = sel.max.map((hi, a) => hi - sel.min[a] + 1);
    const middle = sel.min.map((lo, a) => (lo + sel.max[a]) / 2);
    for (const mesh of [this.selectionFill, this.selectionEdges]) {
      mesh.scale.set(size[0] + 0.06, size[1] + 0.06, size[2] + 0.06);
      mesh.position.set(...middle);
    }
    const c = model.cursor;
    this.cursor.position.set(...c);
    this.guides.forEach((line, a) => {
      const from = [...c];
      const to = [...c];
      from[a] = -0.5;
      to[a] = this.size[a] - 0.5;
      line.geometry.attributes.position.array.set([...from, ...to]);
      line.geometry.attributes.position.needsUpdate = true;
    });
    this.dirty = true;
  }

  // The working plane's empty cells, as dots to click
  drawPlane(model, plane, sel, within) {
    const places = [];
    for (let z = plane.min[2]; z <= plane.max[2]; z++) {
      for (let y = plane.min[1]; y <= plane.max[1]; y++) {
        for (let x = plane.min[0]; x <= plane.max[0]; x++) {
          const i = model.index(x, y, z);
          if (model.grid[i] === EMPTY) places.push(i);
        }
      }
    }
    const positions = new Float32Array(3 * places.length);
    const colours = new Float32Array(3 * places.length);
    const { width, height } = model;
    places.forEach((i, k) => {
      const x = i % width, y = Math.floor(i / width) % height, z = Math.floor(i / (width * height));
      positions.set([x, y, z], 3 * k);
      const dot = within(sel, x, y, z) ? DOT_SELECTED : DOT;
      colours.set([dot.r, dot.g, dot.b], 3 * k);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    this.dots.geometry.dispose();
    this.dots.geometry = geometry;
    this.dotWidth = width;
    this.dotHeight = height;
    this.workPlane = { axis: model.axis, at: model.cursor[model.axis] };
  }

  /** Puts the camera at one of the panel's views: 'front', 'top', 'side' or 'angled'. */
  setView(name) {
    const dir = new THREE.Vector3(...VIEWS[name]).normalize();
    const centre = this.centre;
    const radius = Math.hypot(...this.size) / 2 + 1;
    const distance = (1.15 * radius) / Math.sin((this.camera.fov * Math.PI) / 360);
    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(centre).addScaledVector(dir, distance * this.fitScale);
    this.controls.target.copy(centre);
    this.controls.minDistance = 2;
    this.controls.maxDistance = 6 * distance;
    this.camera.lookAt(centre);
    this.controls.update();
    this.dirty = true;
  }

  /** The camera's right, up and viewing directions in the box's coordinates, for moveFor(). */
  screenView() {
    this.camera.updateMatrixWorld();
    const e = this.camera.matrixWorld.elements;
    const flip = this.group.scale.y;
    const vector = (x, y, z) => [x, flip * y, z];
    return {
      right: vector(e[0], e[1], e[2]),
      up: vector(e[4], e[5], e[6]),
      forward: vector(-e[8], -e[9], -e[10]),
    };
  }

  /**
   * The cell under a point of the canvas: a drawn cube first, then the working plane's cell where
   * the ray meets it, so a click anywhere on the plane picks the nearest cell.
   * @returns {number[] | null} [x, y, z]
   */
  pick(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.scene.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    const toCell = (i) => [i % this.dotWidth, Math.floor(i / this.dotWidth) % this.dotHeight, Math.floor(i / (this.dotWidth * this.dotHeight))];
    const cube = this.raycaster.intersectObject(this.solid, false)[0];
    if (cube && cube.instanceId !== undefined) return toCell(this.solidPlaces[cube.instanceId]);
    if (!this.workPlane) return null;
    // The ray in the box's coordinates (the group may be flipped), against the plane
    const ray = this.raycaster.ray.clone().applyMatrix4(this.group.matrixWorld.clone().invert());
    const { axis, at } = this.workPlane;
    const normal = new THREE.Vector3().setComponent(axis, 1);
    const hit = ray.intersectPlane(new THREE.Plane(normal, -at), new THREE.Vector3());
    if (!hit) return null;
    const cell = [hit.x, hit.y, hit.z].map(Math.round);
    cell[axis] = at;
    return cell.every((c, a) => c >= 0 && c < this.size[a]) ? cell : null;
  }

  /** Keeps the box centred in the part of the window the panel leaves free. */
  setInset({ right = 0, bottom = 0 } = {}) {
    this.inset = { right, bottom };
    this.resize();
  }

  resize() {
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    const { right, bottom } = this.inset;
    this.camera.setViewOffset(width, height, right / 2, bottom / 2, width, height);
    const freeWidth = (width - right) / height;
    const freeHeight = (height - bottom) / height;
    this.fitScale = Math.max(1, 1 / Math.max(0.3, Math.min(freeWidth, freeHeight)));
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  render() {
    if (!this.dirty) return false;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    return true;
  }

  dispose() {
    this.controls.removeEventListener('change', this.onChange);
    this.controls.dispose();
    this.scene.traverse((object) => {
      if (object === this.solid || object === this.faded) object.dispose();
      object.geometry?.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material?.dispose();
    });
    this.cubeGeometry.dispose();
  }

  // ---- Parts ----

  // The box's outline, and the camera put back on it, when its sides change
  setBox(size) {
    const first = this.size.every((s) => s === 1) && !this.outline;
    this.size = [...size];
    if (this.outline) {
      this.group.remove(this.outline);
      this.outline.geometry.dispose();
      this.outline.material.dispose();
    }
    this.outline = this.edges(new THREE.BoxGeometry(...size), 0xffffff, 0.3);
    this.outline.position.copy(this.centre);
    if (first) this.setView('angled');
    else this.controls.target.copy(this.centre);
  }

  grow(count) {
    this.capacity = Math.max(count, 2 * this.capacity, 1024);
    for (const key of ['solid', 'faded']) {
      if (this[key]) {
        this.group.remove(this[key]);
        this[key].dispose();
      }
      const mesh = new THREE.InstancedMesh(this.cubeGeometry, key === 'solid' ? this.solidMaterial : this.fadedMaterial, this.capacity);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.setColorAt(0, new THREE.Color());
      this.group.add(mesh);
      this[key] = mesh;
    }
    this.solidPlaces = new Int32Array(this.capacity);
  }

  edges(geometry, colour, opacity) {
    const lines = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: colour, transparent: opacity < 1, opacity }),
    );
    this.group.add(lines);
    return lines;
  }
}
