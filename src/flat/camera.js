// SPDX-License-Identifier: Apache-2.0
//
// The flat view's camera (#211): which cell is at the middle of the view, and how many pixels a
// cell spans. Pan moves the middle; zoom changes the span about the pointer, so the cell under it
// stays under it. Board coordinates are cells, x across and y down; screen coordinates are CSS
// pixels from the view's top-left corner. No DOM, so the tests run it in Node.

/** The most a cell can span, in CSS pixels. */
export const MAX_CELL_PX = 64;
/** The space left around the board when it is fitted to the view, in CSS pixels, at the least. */
export const FIT_MARGIN = 24;

const NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

export class FlatCamera {
  constructor() {
    /** The board point at the middle of the view, in cells. */
    this.x = 0;
    this.y = 0;
    /** CSS pixels per cell. */
    this.scale = 1;
    /** The board's size and the view's, set by fit() and resize(). */
    this.board = { width: 1, height: 1 };
    this.view = { width: 1, height: 1 };
    /** What covers the view's edges (the top buttons, the control bar), kept clear by fit(), in CSS pixels. */
    this.insets = NO_INSETS;
  }

  // The part of the view fit() uses: the view less the insets and the margin
  fitArea() {
    const m = (side) => Math.max(this.insets[side], 0) + FIT_MARGIN;
    const left = m('left');
    const top = m('top');
    return {
      left, top,
      width: Math.max(1, this.view.width - left - m('right')),
      height: Math.max(1, this.view.height - top - m('bottom')),
    };
  }

  /** The scale at which the whole board fits in the view, clear of the insets and inside the margin. */
  fitScale() {
    const { width, height } = this.fitArea();
    return Math.min(width / this.board.width, height / this.board.height);
  }

  /** The smallest and largest scales: from a quarter of the fitted board's size, to MAX_CELL_PX. */
  limits() {
    const fit = this.fitScale();
    return { min: Math.min(fit / 4, 1), max: Math.max(MAX_CELL_PX, fit) };
  }

  /**
   * Shows the whole board, centred in the part of the view the insets leave clear.
   * @param {{width: number, height: number}} [board]
   * @param {{width: number, height: number}} [view]
   * @param {{top: number, right: number, bottom: number, left: number}} [insets]
   */
  fit(board = this.board, view = this.view, insets = this.insets) {
    this.board = { width: board.width, height: board.height };
    this.view = { width: view.width, height: view.height };
    this.insets = { ...NO_INSETS, ...insets };
    this.scale = this.fitScale();
    const area = this.fitArea();
    // The board's middle goes to the area's middle
    this.x = this.board.width / 2 - (area.left + area.width / 2 - this.view.width / 2) / this.scale;
    this.y = this.board.height / 2 - (area.top + area.height / 2 - this.view.height / 2) / this.scale;
  }

  /** The view changed size: the same board point stays in the middle. */
  resize(view) {
    this.view = { width: view.width, height: view.height };
    this.scale = clamp(this.scale, this.limits());
    this.keepInView();
  }

  /** The board point under screen point (px, py), in cells (fractional). */
  toBoard(px, py) {
    return [this.x + (px - this.view.width / 2) / this.scale, this.y + (py - this.view.height / 2) / this.scale];
  }

  /** The screen point over board point (x, y), in CSS pixels. */
  toScreen(x, y) {
    return [(x - this.x) * this.scale + this.view.width / 2, (y - this.y) * this.scale + this.view.height / 2];
  }

  /** Drags the board by (dx, dy) CSS pixels: it moves with the pointer. */
  panBy(dx, dy) {
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.keepInView();
  }

  /** Zooms by `factor` (above 1 nearer) about screen point (px, py), which stays over the same board point. */
  zoomAt(px, py, factor) {
    const [bx, by] = this.toBoard(px, py);
    this.scale = clamp(this.scale * factor, this.limits());
    this.x = bx - (px - this.view.width / 2) / this.scale;
    this.y = by - (py - this.view.height / 2) / this.scale;
    this.keepInView();
  }

  // The middle of the view stays on the board, so some of the board is always in sight
  keepInView() {
    this.x = Math.min(Math.max(this.x, 0), this.board.width);
    this.y = Math.min(Math.max(this.y, 0), this.board.height);
  }
}

function clamp(scale, { min, max }) {
  return Math.min(Math.max(scale, min), max);
}

/**
 * How strongly the grid lines show at `devicePxPerCell`: not at all below 6 device pixels a cell,
 * fully from 12, and in between in proportion.
 */
export function gridStrength(devicePxPerCell) {
  return Math.min(Math.max((devicePxPerCell - 6) / 6, 0), 1);
}
