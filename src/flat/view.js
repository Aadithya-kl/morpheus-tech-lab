// SPDX-License-Identifier: Apache-2.0
//
// The flat view (#211): a board of cells on a plane, panned and zoomed rather than orbited. It
// draws on its own canvas, in #flat-stage over the lab's 3D view, which waits behind it, as the
// Guide's canvas does. The backend is WebGPU when GPU compute is on and a device is ready, and
// WebGL2 otherwise; a canvas keeps the kind of context it first gave, so each backend gets a fresh
// canvas. It draws only when something changed: the board, the camera or the view's size.
//
// Drag pans; the wheel, a pinch or + and − zoom about the pointer (or the middle, from the keys);
// the arrow keys pan; F or 0 fits the board to the view. While a tool is set (painting, #214), one
// pointer's drag goes to the tool instead, and the middle button, Space held down, or two fingers pan.

import { FlatCamera, gridStrength } from './camera.js';
import { createGlRenderer } from './glRenderer.js';
import { createGpuRenderer } from './gpuRenderer.js';
import { getGpuDevice } from '../gpu/device.js';

/** The lab's colours for a board, RGB from 0 to 1: live cells in the 3D views' cyan. */
export const PALETTE = Object.freeze({
  live: rgb(0, 180, 200),
  dead: rgb(28, 32, 38),
  outside: rgb(20, 20, 20), // the page's background, #141414
  grid: rgb(70, 78, 90),
});

/** How far one wheel notch zooms, and one + or − press. */
const WHEEL_ZOOM = 0.0015;
const KEY_ZOOM = 1.25;
/** How far an arrow key pans, in CSS pixels. */
const KEY_PAN = 48;

export class FlatView {
  /**
   * @param {HTMLElement} stage - the element the canvas fills
   * @param {{onChange?: (view: FlatView) => void}} [options] - onChange: the camera moved or the
   *   board changed, for the HUD's readouts
   */
  constructor(stage, { onChange = () => {} } = {}) {
    this.stage = stage;
    this.onChange = onChange;
    this.camera = new FlatCamera();
    this.board = null;
    this.renderer = null;
    this.canvas = null;
    this.dirty = true;
    this.pointers = new Map(); // pointerId → [x, y], while pressed
    this.pinch = null; // the distance between two pointers, while pinching
    /**
     * What a drag does instead of panning, or null: {down(cell, event) → true if it takes the drag,
     * move(cell, event), up(cell, event), cancel(), hover(cell | null), painting?}. A cell is [x, y],
     * whole cells, maybe off the board. A tool with `painting: false` takes clicks without being a
     * paint tool: no crosshair, and a double click still fits the board.
     */
    this.tool = null;
    this.drawing = null; // the pointerId the tool has, while it has one
    this.spaceDown = false; // Space held: drags pan even with a tool
    this.closed = false;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(stage);
  }

  /**
   * Picks the backend and makes its canvas. Resolves to its kind, 'webgpu' or 'webgl2', or null if
   * neither can draw here.
   * @param {{gpu: boolean}} options - gpu: try WebGPU first
   */
  async start({ gpu }) {
    const device = gpu ? await getGpuDevice() : null;
    if (this.closed) return null;
    if (device) {
      try {
        this.use((canvas) => createGpuRenderer(canvas, device, PALETTE));
        device.lost.then(() => {
          if (!this.closed && this.renderer?.kind === 'webgpu') this.use((canvas) => createGlRenderer(canvas, PALETTE));
        });
      } catch (err) {
        console.warn('The flat view could not start on WebGPU; drawing with WebGL2.', err);
        this.renderer = null;
      }
    }
    if (!this.renderer) this.use((canvas) => createGlRenderer(canvas, PALETTE));
    return this.renderer?.kind ?? null;
  }

  // A fresh canvas for `make`'s backend, in place of the last one
  use(make) {
    this.renderer?.destroy();
    this.renderer = null;
    this.canvas?.remove();
    const canvas = document.createElement('canvas');
    canvas.className = 'flat-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'The board. Drag to pan, scroll or pinch to zoom; arrow keys pan, + and − zoom, F fits the board to the view.');
    this.stage.prepend(canvas);
    this.canvas = canvas;
    canvas.classList.toggle('is-painting', isPainting(this.tool));
    this.wire(canvas);
    this.sizeCanvas();
    this.renderer = make(canvas);
    // A board drawn from a GPU buffer has no words here: whoever drew it gives them again (flat.js)
    if (this.renderer && this.board?.words) this.renderer.setBoard(this.board);
    this.dirty = true;
  }

  /** Shows `board`; `fit` frames it, as for a new board. */
  setBoard(board, { fit = false } = {}) {
    if (this.renderer && !this.renderer.fits(board)) {
      throw new RangeError(`This browser can't draw a ${board.width} × ${board.height} board.`);
    }
    const sized = !this.board || this.board.width !== board.width || this.board.height !== board.height;
    this.board = board;
    this.renderer?.setBoard(board);
    if (fit || sized) this.fit();
    this.changed();
  }

  /** Whether the whole board is framed as fit() frames it, so a refit after the page changes keeps it so. */
  get fitted() {
    return Boolean(this.board) && Math.abs(this.camera.scale - this.camera.fitScale()) < 1e-9;
  }

  /**
   * Shows a board whose words are in a GPU buffer, on this view's WebGPU device (#213): Game of
   * Life 2D's GPU engine's. Only the WebGPU backend can; false if this one can't.
   * @param {GPUBuffer} buffer
   * @param {{width: number, height: number, stride: number}} shape
   */
  showBuffer(buffer, shape) {
    if (this.renderer?.kind !== 'webgpu') return false;
    const sized = !this.board || this.board.width !== shape.width || this.board.height !== shape.height;
    this.board = { width: shape.width, height: shape.height, stride: shape.stride };
    this.renderer.useBuffer(buffer, shape);
    if (sized) this.fit();
    this.changed();
    return true;
  }

  /** Frames the whole board, centred, clear of the top buttons and the control bar. */
  fit() {
    if (!this.board) return;
    this.camera.fit(this.board, this.viewSize(), this.insets());
    this.changed();
  }

  // How far the top buttons, the control bar and the HUD reach into the view, in CSS pixels. The
  // HUD counts only beside the board, where it is narrow; on a phone the board goes under it
  insets() {
    const view = this.stage.getBoundingClientRect();
    const box = (selector) => {
      const el = document.querySelector(selector);
      return el && el.getClientRects().length ? el.getBoundingClientRect() : null; // null: missing, or not shown
    };
    const top = box('#top-actions');
    const bottom = box('#bottom-controls-container');
    const hud = box('#glass-info-mode');
    const left = hud && hud.right - view.left < 0.4 * view.width ? hud.right - view.left : 0;
    // The paint panel (#214): at the right, or across the foot on a phone
    const paint = box('#flat-paint');
    const paintRight = paint && paint.left > view.left + 0.4 * view.width;
    return {
      top: top ? Math.max(0, top.bottom - view.top) : 0,
      bottom: Math.max(0, bottom ? view.bottom - bottom.top : 0, paint && !paintRight ? view.bottom - paint.top : 0),
      left: Math.max(0, left),
      right: paintRight ? Math.max(0, view.right - paint.left) : 0,
    };
  }

  /** The cell under a point in the view, in CSS pixels from its top-left corner, as [x, y]. */
  cellAt(px, py) {
    const [x, y] = this.camera.toBoard(px, py);
    return [Math.floor(x), Math.floor(y)];
  }

  /** Sets what a drag does: a tool (see the constructor), or null to pan. */
  setTool(tool) {
    if (this.drawing !== null) this.tool?.cancel();
    this.drawing = null;
    this.tool = tool;
    this.canvas?.classList.toggle('is-painting', isPainting(tool));
  }

  /** The board point at the middle of the view, and CSS pixels per cell. */
  get readout() {
    return { x: this.camera.x, y: this.camera.y, scale: this.camera.scale };
  }

  /** Draws, if anything changed since the last frame. */
  frame() {
    if (!this.dirty || !this.renderer || !this.board || !this.canvas) return;
    this.dirty = false;
    const dpr = this.dpr();
    this.renderer.draw({
      width: this.canvas.width,
      height: this.canvas.height,
      x: this.camera.x,
      y: this.camera.y,
      scale: this.camera.scale * dpr,
      gridAlpha: gridStrength(this.camera.scale * dpr),
    });
  }

  destroy() {
    this.closed = true;
    this.resizeObserver.disconnect();
    this.renderer?.destroy();
    this.renderer = null;
    this.canvas?.remove();
    this.canvas = null;
  }

  // ---- Size ----

  dpr() {
    return Math.min(window.devicePixelRatio || 1, 3);
  }

  viewSize() {
    const { width, height } = this.stage.getBoundingClientRect();
    return { width: Math.max(1, width), height: Math.max(1, height) };
  }

  sizeCanvas() {
    if (!this.canvas) return;
    const { width, height } = this.viewSize();
    const dpr = this.dpr();
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
  }

  resize() {
    this.sizeCanvas();
    this.camera.resize(this.viewSize());
    this.changed();
  }

  changed() {
    this.dirty = true;
    this.onChange(this);
  }

  // ---- Input ----

  wire(canvas) {
    const local = (e) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    canvas.addEventListener('pointerdown', (e) => {
      const mouse = e.pointerType === 'mouse';
      if (mouse && e.button !== 0 && e.button !== 1) return; // the middle button pans, as the left does without a tool
      if (mouse && e.button === 1) e.preventDefault(); // not the browser's scroll mode
      canvas.setPointerCapture(e.pointerId);
      const at = local(e);
      if (this.drawing !== null) {
        // A second finger while drawing: the stroke is taken back, and the two pinch and pan
        this.tool.cancel();
        this.drawing = null;
      } else if (this.tool && !this.pointers.size && !this.spaceDown && !(mouse && e.button === 1)) {
        if (this.tool.down(this.cellAt(...at), e)) {
          this.drawing = e.pointerId;
          this.pointers.set(e.pointerId, at);
          return;
        }
      }
      this.pointers.set(e.pointerId, at);
      this.pinch = this.pointers.size === 2 ? spread(this.pointers) : null;
      canvas.classList.add('is-dragging');
    });
    canvas.addEventListener('pointermove', (e) => {
      const last = this.pointers.get(e.pointerId);
      const now = local(e);
      if (this.drawing === e.pointerId) {
        this.pointers.set(e.pointerId, now);
        this.tool.move(this.cellAt(...now), e);
        return;
      }
      if (!last) {
        if (!this.pointers.size) this.tool?.hover(this.cellAt(...now));
        return;
      }
      if (this.pointers.size === 1) {
        this.camera.panBy(now[0] - last[0], now[1] - last[1]);
        this.pointers.set(e.pointerId, now);
      } else {
        // Two pointers: pan with their middle, and zoom by how their distance changed
        const before = middle(this.pointers);
        this.pointers.set(e.pointerId, now);
        const after = middle(this.pointers);
        const distance = spread(this.pointers);
        this.camera.panBy(after[0] - before[0], after[1] - before[1]);
        if (this.pinch) this.camera.zoomAt(after[0], after[1], distance / this.pinch);
        this.pinch = distance;
      }
      this.changed();
    });
    const release = (e) => {
      if (this.drawing === e.pointerId) {
        this.drawing = null;
        if (e.type === 'pointercancel') this.tool.cancel();
        else this.tool.up(this.cellAt(...local(e)), e);
      }
      this.pointers.delete(e.pointerId);
      this.pinch = this.pointers.size === 2 ? spread(this.pointers) : null;
      if (!this.pointers.size) canvas.classList.remove('is-dragging');
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => {
      if (!this.pointers.size) this.tool?.hover(null);
    });
    canvas.addEventListener('auxclick', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = local(e);
      // A line or page of scroll counts as about 40 pixels' worth
      const delta = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1);
      this.camera.zoomAt(x, y, Math.exp(-delta * WHEEL_ZOOM));
      this.changed();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => {
      if (!isPainting(this.tool)) this.fit(); // with a painting tool, a double click is two clicks of it
    });
    canvas.addEventListener('keyup', (e) => {
      if (e.key === ' ') this.spaceDown = false;
    });
    canvas.addEventListener('blur', () => {
      this.spaceDown = false;
    });
    canvas.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' && isPainting(this.tool)) {
        e.preventDefault();
        this.spaceDown = true;
        return;
      }
      const { width, height } = this.viewSize();
      const pans = { ArrowLeft: [KEY_PAN, 0], ArrowRight: [-KEY_PAN, 0], ArrowUp: [0, KEY_PAN], ArrowDown: [0, -KEY_PAN] };
      if (pans[e.key]) this.camera.panBy(...pans[e.key]);
      else if (e.key === '+' || e.key === '=') this.camera.zoomAt(width / 2, height / 2, KEY_ZOOM);
      else if (e.key === '-' || e.key === '_') this.camera.zoomAt(width / 2, height / 2, 1 / KEY_ZOOM);
      else if (e.key === 'f' || e.key === 'F' || e.key === '0') {
        e.preventDefault();
        this.fit();
        return;
      } else return;
      e.preventDefault();
      this.changed();
    });
  }
}

// A tool paints unless it says it doesn't (Rule 30 (1D)'s seed row, #215)
function isPainting(tool) {
  return Boolean(tool) && tool.painting !== false;
}

function middle(pointers) {
  const [a, b] = [...pointers.values()];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function spread(pointers) {
  const [a, b] = [...pointers.values()];
  return Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
}

function rgb(r, g, b) {
  return [r / 255, g / 255, b / 255];
}
