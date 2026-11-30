// SPDX-License-Identifier: Apache-2.0
//
// The flat view's WebGPU backend (#211), on the lab's one GPUDevice (src/gpu/device.js). The
// board's words go into a storage buffer as they are, and src/shaders/flatView.wgsl draws them:
// the same picture as the WebGL2 backend. Game of Life 2D's GPU path (#213) draws from the
// buffer its compute shader wrote last (useBuffer()), so nothing comes back to the CPU to be shown.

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
  const groups = new Map(); // a compute engine's buffer → its bind group, made once

  const groupFor = (buffer) => device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: paramsBuffer } },
      { binding: 1, resource: { buffer } },
    ],
  });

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
      }
      bindGroup = groupFor(wordsBuffer);
      device.queue.writeBuffer(wordsBuffer, 0, next.words);
      board = { width: next.width, height: next.height, stride: next.stride };
    },

    /**
     * Draws from `buffer`, a board's words already on this device: the one Game of Life 2D's GPU
     * engine wrote last. Nothing is copied.
     * @param {GPUBuffer} buffer
     * @param {{width: number, height: number, stride: number}} shape
     */
    useBuffer(buffer, shape) {
      if (!groups.has(buffer)) {
        if (groups.size >= 4) groups.clear(); // a new run's buffers: the old ones' groups go
        groups.set(buffer, groupFor(buffer));
      }
      bindGroup = groups.get(buffer);
      board = { width: shape.width, height: shape.height, stride: shape.stride };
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
