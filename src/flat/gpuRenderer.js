// SPDX-License-Identifier: Apache-2.0
//
// The flat view's WebGPU backend (#211), on the lab's one GPUDevice (src/gpu/device.js). The
// board's words go into a storage buffer as they are, and src/shaders/flatView.wgsl draws them:
// the same picture as the WebGL2 backend. Game of Life 2D's GPU path (#213) will draw from the
// buffer its compute shader writes, so nothing needs to come back to the CPU to be shown.

import shaderSource from '../shaders/flatView.wgsl?raw';

const PARAMS_BYTES = 7 * 16; // seven vec4f

/**
 * Starts the WebGPU backend on `canvas`, or returns null if it can't (no context, say).
 * @param {HTMLCanvasElement} canvas
 * @param {GPUDevice} device
 * @param {{live: number[], dead: number[], outside: number[], grid: number[]}} palette - RGB, 0 to 1
 */
export function createGpuRenderer(canvas, device, palette) {
  const context = canvas.getContext('webgpu');
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const module = device.createShaderModule({ label: 'flat view', code: shaderSource });
  const pipeline = device.createRenderPipeline({
    label: 'flat view',
    layout: 'auto',
    vertex: { module, entryPoint: 'vertexMain' },
    fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  });

  const params = new Float32Array(PARAMS_BYTES / 4);
  params.set([...palette.live, 1], 12);
  params.set([...palette.dead, 1], 16);
  params.set([...palette.outside, 1], 20);
  params.set([...palette.grid, 1], 24);
  const paramsBuffer = device.createBuffer({ label: 'flat view params', size: PARAMS_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let wordsBuffer = null;
  let bindGroup = null;
  let board = null; // the board's size: {width, height, stride}

  return {
    kind: 'webgpu',
    /** Whether this backend can draw `board`: its words must fit one storage binding. */
    fits(board) {
      return board.words.byteLength <= device.limits.maxStorageBufferBindingSize;
    },

    /** Uploads the board's words: a new buffer if its size changed, else in place. */
    setBoard(next) {
      const bytes = next.words.byteLength;
      if (!wordsBuffer || wordsBuffer.size !== bytes) {
        wordsBuffer?.destroy();
        wordsBuffer = device.createBuffer({ label: 'flat view board', size: Math.max(4, bytes), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: paramsBuffer } },
            { binding: 1, resource: { buffer: wordsBuffer } },
          ],
        });
      }
      device.queue.writeBuffer(wordsBuffer, 0, next.words);
      board = { width: next.width, height: next.height, stride: next.stride };
    },

    /** Draws one frame. @param {{width: number, height: number, x: number, y: number, scale: number, gridAlpha: number}} frame - device pixels */
    draw(frame) {
      if (!board) return;
      params.set([board.width, board.height, board.stride, 0], 0);
      params.set([frame.width, frame.height, frame.x, frame.y], 4);
      params.set([frame.scale, frame.gridAlpha, 0, 0], 8);
      device.queue.writeBuffer(paramsBuffer, 0, params);
      const encoder = device.createCommandEncoder({ label: 'flat view' });
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },

    destroy() {
      wordsBuffer?.destroy();
      paramsBuffer.destroy();
      context.unconfigure();
    },
  };
}
