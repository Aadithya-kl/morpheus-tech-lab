// SPDX-License-Identifier: Apache-2.0
//
// The flat view's camera (#211): fitting the board, zooming about the pointer, panning with it,
// and the limits that keep the board in sight.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlatCamera, FIT_MARGIN, MAX_CELL_PX, gridStrength } from '../../src/flat/camera.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≠ ${b}`);
const fitted = (board = { width: 1000, height: 600 }, view = { width: 1200, height: 800 }) => {
  const camera = new FlatCamera();
  camera.fit(board, view);
  return camera;
};

test('fit centres the board and leaves the margin on its tighter side', () => {
  const camera = fitted();
  near(camera.scale, (1200 - 2 * FIT_MARGIN) / 1000);
  near(camera.x, 500);
  near(camera.y, 300);
  const [left] = camera.toScreen(0, 0);
  near(left, FIT_MARGIN);
});

test('fit keeps the board clear of what covers the top and bottom of the view', () => {
  const camera = new FlatCamera();
  camera.fit({ width: 1000, height: 600 }, { width: 1200, height: 800 }, { top: 70, bottom: 130 });
  near(camera.scale, (800 - 70 - 130 - 2 * FIT_MARGIN) / 600);
  const [, top] = camera.toScreen(0, 0);
  const [, bottom] = camera.toScreen(1000, 600);
  near(top, 70 + FIT_MARGIN);
  near(bottom, 800 - 130 - FIT_MARGIN);
  const [left] = camera.toScreen(0, 0);
  const [right] = camera.toScreen(1000, 0);
  near(left + right, 1200, 'centred across');
});

test('toBoard and toScreen undo each other', () => {
  const camera = fitted();
  camera.zoomAt(300, 200, 3.7);
  const [x, y] = camera.toBoard(123.5, 456.25);
  const [px, py] = camera.toScreen(x, y);
  near(px, 123.5);
  near(py, 456.25);
});

test('zooming keeps the board point under the pointer where it was', () => {
  const camera = fitted();
  const before = camera.toBoard(250, 610);
  camera.zoomAt(250, 610, 4);
  const after = camera.toBoard(250, 610);
  near(after[0], before[0]);
  near(after[1], before[1]);
});

test('a drag moves the board with the pointer', () => {
  const camera = fitted();
  camera.zoomAt(600, 400, 8);
  const before = camera.toScreen(500, 300);
  camera.panBy(40, -25);
  const after = camera.toScreen(500, 300);
  near(after[0] - before[0], 40);
  near(after[1] - before[1], -25);
});

test('zoom stops at MAX_CELL_PX near, and a quarter of the fitted size far', () => {
  const camera = fitted();
  camera.zoomAt(600, 400, 1e6);
  assert.equal(camera.scale, MAX_CELL_PX);
  camera.zoomAt(600, 400, 1e-6);
  near(camera.scale, camera.fitScale() / 4);
});

test('a board too large for the view can zoom out past one cell a pixel', () => {
  const camera = fitted({ width: 8192, height: 8192 });
  assert.ok(camera.fitScale() < 0.1);
  camera.zoomAt(600, 400, 1e-6);
  assert.ok(camera.scale < camera.fitScale());
});

test('the middle of the view never leaves the board', () => {
  const camera = fitted();
  camera.panBy(1e6, 1e6);
  assert.equal(camera.x, 0);
  assert.equal(camera.y, 0);
  camera.panBy(-1e7, -1e7);
  assert.equal(camera.x, 1000);
  assert.equal(camera.y, 600);
});

test('resizing keeps the same board point in the middle', () => {
  const camera = fitted();
  camera.zoomAt(100, 100, 5);
  const { x, y, scale } = camera;
  camera.resize({ width: 900, height: 500 });
  assert.equal(camera.x, x);
  assert.equal(camera.y, y);
  assert.equal(camera.scale, scale);
});

test('grid lines show from 6 device pixels a cell, fully from 12', () => {
  assert.equal(gridStrength(4), 0);
  assert.equal(gridStrength(6), 0);
  near(gridStrength(9), 0.5);
  assert.equal(gridStrength(12), 1);
  assert.equal(gridStrength(64), 1);
});
