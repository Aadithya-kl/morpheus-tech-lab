// SPDX-License-Identifier: Apache-2.0
//
// The Abelian sandpile's initial sand, settled on the GPU (#230), with the kernels in
// src/shaders/sandpile.wgsl.
//
// The GPU settles in parallel passes, each sweeping the whole grid; the CPU (src/sandpile/pile.js)
// topples only the cells on its worklist. So the GPU pays only on a big settling. The initial
// sand is the one big settling a run has: 100,000 grains on a flat pile settle about 9 times as
// fast on the GPU, 1,000,000 in 3D about 7 times. A generation's drop is small, and its avalanche
// touches few cells, so the CPU settles it faster than one pass over the grid; and by the abelian
// property, a run's topplings depend only on the grains it drops, not on when, so no schedule of
// drops makes the GPU pay there (measured for #230). The CPU carries on from the pile the GPU
// settled, which is exactly the one it would have settled itself.
//
// Settling: submits of P toppling passes, each followed by a check that counts the cells still at
// or over the threshold. P starts at MIN_PASSES and doubles until a check reads 0, up to
// MAX_PASSES a submit, so a settling takes at most about twice the passes it needs, and no submit
// holds the GPU for long. Throws if the GPU fails or the device is lost; the caller then settles
// on the CPU.

import source from '../shaders/sandpile.wgsl?raw';

export { gpuPays } from '../sandpile/pile.js';

const WORKGROUP_SIZE = 64;
const MIN_PASSES = 16;
const MAX_PASSES = 4096;

/**
 * Settles `pile` (src/sandpile/pile.js) on the GPU, and gives it the settled counts.
 * @param {GPUDevice} device
 * @param {import('../sandpile/pile.js').Pile} pile
 */
export async function settleOnGpu(device, pile) {
  const { size, dims, threshold, cellCount } = pile;
  const bytes = cellCount * 4;
  if (bytes > device.limits.maxStorageBufferBindingSize) {
    throw new Error(`A sandpile of ${cellCount} cells is larger than this GPU's storage buffer limit`);
  }

  let lost = false;
  const lostSignal = device.lost.then(() => {
    lost = true;
    throw new Error('The GPU device was lost');
  });
  lostSignal.catch(() => {});

  // Kernels index cells as x + y · rowStride
  const groups = Math.ceil(cellCount / WORKGROUP_SIZE);
  const groupsX = Math.min(groups, device.limits.maxComputeWorkgroupsPerDimension);
  const dispatch = [groupsX, Math.ceil(groups / groupsX)];

  const buffers = [];
  const createBuffer = (descriptor) => {
    const buffer = device.createBuffer(descriptor);
    buffers.push(buffer);
    return buffer;
  };
  // Waits for `promise`, unless the device is lost first; throws on either error scope
  const settleScopes = async (promise, what) => {
    const errors = [device.popErrorScope(), device.popErrorScope()];
    if (promise) await Promise.race([promise, lostSignal]);
    const error = (await Promise.all(errors)).find(Boolean);
    if (lost || error) throw new Error(error ? `${what} failed: ${error.message}` : 'The GPU device was lost');
  };

  try {
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');
    const { layout, topple, check } = getPipelines(device);
    const params = createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(params, 0, new Uint32Array([size, dims, threshold, groupsX * WORKGROUP_SIZE]));
    const cells = [0, 1].map(() => createBuffer({
      size: bytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    }));
    device.queue.writeBuffer(cells[0], 0, pile.counts);
    const flag = createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const flagStaging = createBuffer({ size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const countsStaging = createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    // bindGroups[k] reads cells[k] and writes the other
    const bindGroups = [0, 1].map((k) => device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 1, resource: { buffer: cells[k] } },
        { binding: 2, resource: { buffer: cells[1 - k] } },
        { binding: 3, resource: { buffer: flag } },
      ],
    }));
    await settleScopes(null, 'GPU setup');

    let current = 0; // the buffer holding the pile
    let passes = 0;
    for (let batch = MIN_PASSES; ; batch = Math.min(MAX_PASSES, batch * 2)) {
      device.pushErrorScope('out-of-memory');
      device.pushErrorScope('validation');
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(topple);
      for (let p = 0; p < batch; p++) {
        pass.setBindGroup(0, bindGroups[current]);
        pass.dispatchWorkgroups(...dispatch);
        current = 1 - current;
      }
      pass.end();
      encoder.clearBuffer(flag);
      const tail = encoder.beginComputePass();
      tail.setPipeline(check);
      tail.setBindGroup(0, bindGroups[current]);
      tail.dispatchWorkgroups(...dispatch);
      tail.end();
      encoder.copyBufferToBuffer(flag, 0, flagStaging, 0, 4);
      device.queue.submit([encoder.finish()]);
      passes += batch;
      const mapped = flagStaging.mapAsync(GPUMapMode.READ);
      mapped.catch(() => {});
      await settleScopes(mapped, 'GPU settling');
      const unstable = new Uint32Array(flagStaging.getMappedRange())[0];
      flagStaging.unmap();
      if (unstable === 0) break;
    }

    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(cells[current], 0, countsStaging, 0, bytes);
    device.queue.submit([encoder.finish()]);
    const mapped = countsStaging.mapAsync(GPUMapMode.READ);
    mapped.catch(() => {});
    await settleScopes(mapped, 'GPU readback');
    pile.settledTo(new Uint32Array(countsStaging.getMappedRange()));
    countsStaging.unmap();
    return { passes };
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
}

// Compiled once per device
const pipelineCache = new WeakMap();

function getPipelines(device) {
  let cached = pipelineCache.get(device);
  if (cached) return cached;
  const entry = (binding, type) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
  const layout = device.createBindGroupLayout({
    entries: [entry(0, 'uniform'), entry(1, 'read-only-storage'), entry(2, 'storage'), entry(3, 'storage')],
  });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const module = device.createShaderModule({ label: 'sandpile.wgsl', code: source });
  const pipeline = (entryPoint) => device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } });
  cached = { layout, topple: pipeline('topple'), check: pipeline('check') };
  pipelineCache.set(device, cached);
  return cached;
}
