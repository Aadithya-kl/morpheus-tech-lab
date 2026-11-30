// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D's GPU engine (#213): a FlatRun engine (history.js) whose cells live on the
// GPU, stepped by src/shaders/life2d.wgsl, which takes the CPU's step (life.js) word for word.
//
// The board is two storage buffers, swapped each generation: the shader reads one and writes the
// other, and the flat view draws from the one written last, so a generation is never copied to
// be shown. The recent generations stay on the GPU too, in one ring buffer. What comes back to
// the CPU is the keyframes, so a run can be rebuilt, and the live-cell count, a few times a
// second. Work is recorded into one command encoder and sent by flush(), which FlatLoop calls
// once a turn and before each frame; it resolves when the GPU has done it, and the loop waits
// for that before it queues more, so the GPU never falls far behind.
//
// It runs on the page, on the lab's one GPUDevice (gpu/device.js), which the flat view's WebGPU
// backend draws with: a device can't be shared with a Worker.

import shaderSource from '../shaders/life2d.wgsl?raw';
import { LifeStepper } from './life.js';

const WORKGROUP_SIZE = 64;
const PARAMS_BYTES = 48;
/** The least time between two live-cell counts while running, in milliseconds. */
const COUNT_MS = 200;
/** How long one batch of generations should keep the GPU busy, in milliseconds. */
const BATCH_MS = 8;

export class GpuEngine {
  /**
   * @param {GPUDevice} device
   * @param {{seed: import('./board.js').Board, rules: object, edge: 'wrap' | 'walls', recentSlots: number}} options -
   *   recentSlots: how many generations the ring holds (FlatRun gives its recent limit, plus one
   *   for the moment between keeping one and dropping the oldest)
   * @param {{onCount?: () => void}} [more] - onCount: a new live-cell count has arrived
   * @throws if the device can't make the buffers or the pipelines
   */
  constructor(device, { seed, rules, edge, recentSlots = 3 }, { onCount = () => {} } = {}) {
    // The CPU's stepper checks the board and the rule, and gives the masks the shader needs
    const check = new LifeStepper({ width: seed.width, height: seed.height, rules, edge });
    this.device = device;
    this.width = seed.width;
    this.height = seed.height;
    this.stride = seed.stride;
    this.bytes = seed.words.byteLength;
    this.total = seed.words.length;
    this.onCount = onCount;
    const limits = device.limits;
    if (this.bytes > limits.maxStorageBufferBindingSize) throw new Error('The board is larger than this GPU binds at once.');

    const mask = (counts) => counts.reduce((m, n) => m | (1 << n), 0);
    const params = new Uint32Array(PARAMS_BYTES / 4);
    params.set([
      this.width, this.height, this.stride, edge === 'wrap' ? 1 : 0,
      check.lastMask, (this.width - 1) & 31, mask(check.rules.birth), mask(check.rules.survival), this.total,
    ]);
    const usage = GPUBufferUsage;
    this.params = device.createBuffer({ label: 'life 2D params', size: PARAMS_BYTES, usage: usage.UNIFORM | usage.COPY_DST });
    device.queue.writeBuffer(this.params, 0, params);
    const board = (label) => device.createBuffer({ label, size: this.bytes, usage: usage.STORAGE | usage.COPY_SRC | usage.COPY_DST });
    this.buffers = [board('life 2D board A'), board('life 2D board B')];
    this.current = 0; // the buffer holding the current generation
    device.queue.writeBuffer(this.buffers[0], 0, seed.words);

    // The recent generations, one slot each, in one buffer
    this.slots = recentSlots;
    if (this.slots * this.bytes > limits.maxBufferSize) throw new Error('The recent generations are larger than this GPU holds in one buffer.');
    this.ring = device.createBuffer({ label: 'life 2D recent', size: this.slots * this.bytes, usage: usage.COPY_SRC | usage.COPY_DST });
    this.free = Array.from({ length: this.slots }, (_, i) => this.slots - 1 - i);
    this.countBuffer = device.createBuffer({ label: 'life 2D count', size: 4, usage: usage.STORAGE | usage.COPY_SRC | usage.COPY_DST });
    this.countRead = device.createBuffer({ label: 'life 2D count read', size: 4, usage: usage.MAP_READ | usage.COPY_DST });

    const module = device.createShaderModule({ label: 'life 2D', code: shaderSource });
    this.stepPipeline = device.createComputePipeline({ label: 'life 2D step', layout: 'auto', compute: { module, entryPoint: 'step' } });
    this.countPipeline = device.createComputePipeline({ label: 'life 2D count', layout: 'auto', compute: { module, entryPoint: 'countLive' } });
    // Step bind groups: A → B and B → A; count bind groups: A and B
    this.stepGroups = [0, 1].map((from) => device.createBindGroup({
      layout: this.stepPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 1, resource: { buffer: this.buffers[from] } },
        { binding: 2, resource: { buffer: this.buffers[1 - from] } },
      ],
    }));
    this.countGroups = [0, 1].map((from) => device.createBindGroup({
      layout: this.countPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 1, resource: { buffer: this.buffers[from] } },
        { binding: 3, resource: { buffer: this.countBuffer } },
      ],
    }));
    const groups = Math.ceil(this.total / WORKGROUP_SIZE);
    const across = Math.min(groups, limits.maxComputeWorkgroupsPerDimension);
    this.dispatch = [across, Math.ceil(groups / across)];

    this.encoder = null;
    this.reads = []; // keyframes to read back once their copies are sent: [frame, staging]
    this.liveCount = seed.count();
    this.counting = false;
    this.countAt = -Infinity;
    this.countDue = false;
    this.countTimer = null; // a count put off until COUNT_MS has passed
    /** How many generations one turn of the loop may queue; it follows how fast the GPU goes. */
    this.batchLimit = 16;
    this.stepped = 0; // generations recorded since the last flush
    this.destroyed = false;
  }

  /** The buffer holding the current generation, for the flat view to draw. */
  get buffer() {
    return this.buffers[this.current];
  }

  get commands() {
    this.encoder ??= this.device.createCommandEncoder({ label: 'life 2D' });
    return this.encoder;
  }

  step() {
    const pass = this.commands.beginComputePass({ label: 'life 2D step' });
    pass.setPipeline(this.stepPipeline);
    pass.setBindGroup(0, this.stepGroups[this.current]);
    pass.dispatchWorkgroups(...this.dispatch);
    pass.end();
    this.current = 1 - this.current;
    this.countDue = true;
    this.stepped++;
  }

  keep() {
    if (!this.free.length) throw new Error('The ring of recent generations is full.');
    const slot = this.free.pop();
    this.commands.copyBufferToBuffer(this.buffer, 0, this.ring, slot * this.bytes, this.bytes);
    return slot;
  }

  restore(slot) {
    this.commands.copyBufferToBuffer(this.ring, slot * this.bytes, this.buffer, 0, this.bytes);
    this.countDue = true;
  }

  drop(slot) {
    this.free.push(slot);
  }

  capture() {
    const frame = { words: null };
    const staging = this.device.createBuffer({ label: 'life 2D keyframe', size: this.bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.commands.copyBufferToBuffer(this.buffer, 0, staging, 0, this.bytes);
    this.reads.push([frame, staging]);
    return frame;
  }

  load(words) {
    // writeBuffer goes ahead of commands still being recorded, so those go first
    this.flush();
    this.device.queue.writeBuffer(this.buffer, 0, words);
    this.countDue = true;
  }

  live() {
    return this.liveCount;
  }

  frameWords() {
    return null; // the view draws this.buffer where it is
  }

  /**
   * Sends what was recorded, then starts reading back the keyframes it copied and, when one is
   * due, the live-cell count. Resolves when the GPU has done the work sent.
   */
  flush() {
    if (this.destroyed) return Promise.resolve();
    const now = performance.now();
    const counting = this.countDue && !this.counting && now - this.countAt >= COUNT_MS;
    // A count due too soon is put off, not skipped, so a paused run still shows its last generation's
    if (this.countDue && !counting && !this.counting && !this.countTimer) {
      this.countTimer = setTimeout(() => {
        this.countTimer = null;
        this.flush();
      }, COUNT_MS - (now - this.countAt));
    }
    if (counting) {
      const commands = this.commands;
      commands.clearBuffer(this.countBuffer);
      const pass = commands.beginComputePass({ label: 'life 2D count' });
      pass.setPipeline(this.countPipeline);
      pass.setBindGroup(0, this.countGroups[this.current]);
      pass.dispatchWorkgroups(...this.dispatch);
      pass.end();
      commands.copyBufferToBuffer(this.countBuffer, 0, this.countRead, 0, 4);
    }
    if (this.encoder) {
      this.device.queue.submit([this.encoder.finish()]);
      this.encoder = null;
    }
    for (const [frame, staging] of this.reads) {
      staging.mapAsync(GPUMapMode.READ).then(() => {
        frame.words = new Uint32Array(staging.getMappedRange().slice(0));
        staging.destroy();
      }, () => staging.destroy());
    }
    this.reads = [];
    if (counting) {
      this.counting = true;
      this.countDue = false;
      this.countAt = now;
      this.countRead.mapAsync(GPUMapMode.READ).then(() => {
        if (this.destroyed) return;
        this.liveCount = new Uint32Array(this.countRead.getMappedRange())[0];
        this.countRead.unmap();
        this.counting = false;
        this.onCount();
        if (this.countDue) this.flush(); // generations made while this one was read
      }, () => {
        this.counting = false;
      });
    }
    // The next batch is sized from this one's time a generation, to take about BATCH_MS of the
    // GPU's; it grows at most fourfold at a time, so a misjudged batch is never long
    const stepped = this.stepped;
    this.stepped = 0;
    return this.device.queue.onSubmittedWorkDone().then(() => {
      if (stepped < 4) return; // too few to time
      const perGeneration = Math.max(1e-3, (performance.now() - now) / stepped);
      const fits = Math.floor(BATCH_MS / perGeneration);
      this.batchLimit = Math.max(1, Math.min(fits, 4 * this.batchLimit, 4096));
    });
  }

  /** The current generation's words, read back: for Paint, which edits them on the CPU. */
  async read() {
    const staging = this.device.createBuffer({ label: 'life 2D read', size: this.bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.commands.copyBufferToBuffer(this.buffer, 0, staging, 0, this.bytes);
    this.flush();
    await staging.mapAsync(GPUMapMode.READ);
    const words = new Uint32Array(staging.getMappedRange().slice(0));
    staging.destroy();
    return words;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.countTimer);
    for (const [, staging] of this.reads) staging.destroy();
    this.reads = [];
    for (const buffer of [...this.buffers, this.ring, this.params, this.countBuffer]) buffer.destroy();
    // A count being read back unmaps itself; destroying it mid-map is allowed and ends the map
    this.countRead.destroy();
  }
}
