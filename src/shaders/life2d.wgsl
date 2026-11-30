// SPDX-License-Identifier: Apache-2.0
//
// Game of Life 2D on the GPU (#213): one generation of the bit-packed board, the step that
// src/flat/life.js takes on the CPU, which is the reference. Each invocation makes one word, 32
// cells, of the next generation: the eight neighbour rows are shifted words, a tree of bitwise
// adders sums them into four bit-planes of each cell's count, and the rule picks the counts that
// are born and survive. The edges are the CPU's, bit for bit: a board that wraps reads across
// the wrap, one with walls reads 0 beyond them, and the bits past a row's width stay 0.
//
// countLive adds up the live cells of a board, for the run's statistics.

struct Params {
  width: u32,
  height: u32,
  stride: u32,    // words per row
  wrap: u32,      // 1: a torus; 0: walls
  lastMask: u32,  // the live bits of a row's last word
  lastBit: u32,   // the bit of a row's last cell in its last word
  born: u32,      // bit n: n neighbours bring a dead cell to life
  stays: u32,     // bit n: n neighbours keep a live cell alive
  total: u32,     // words in the board
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> src: array<u32>;
@group(0) @binding(2) var<storage, read_write> dst: array<u32>;
@group(0) @binding(3) var<storage, read_write> count: atomic<u32>;

// Word i of the row starting at `row`, shifted so bit x holds the cell at x - 1
fn westOf(row: u32, i: u32) -> u32 {
  let last = params.stride - 1u;
  var before = 0u;
  if (i > 0u) {
    before = src[row + i - 1u] >> 31u;
  } else if (params.wrap == 1u) {
    before = (src[row + last] >> params.lastBit) & 1u;
  }
  var w = (src[row + i] << 1u) | before;
  if (i == last) {
    w = w & params.lastMask;
  }
  return w;
}

// Word i of the row starting at `row`, shifted so bit x holds the cell at x + 1
fn eastOf(row: u32, i: u32) -> u32 {
  let last = params.stride - 1u;
  var after = 0u;
  if (i < last) {
    after = src[row + i + 1u] << 31u;
  }
  var w = (src[row + i] >> 1u) | after;
  // The last cell's east neighbour is the first cell, across the wrap
  if (i == last && params.wrap == 1u && (src[row] & 1u) == 1u) {
    w = w | (1u << params.lastBit);
  }
  return w;
}

fn pick(n: u32, bit: u32, plane: u32) -> u32 {
  return select(~plane, plane, (n & bit) != 0u);
}

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let index = id.x + id.y * groups.x * 64u;
  if (index >= params.total) {
    return;
  }
  let stride = params.stride;
  let i = index % stride;
  let y = index / stride;
  let row = y * stride;

  // The rows above and below: across the wrap, or none beyond a wall
  var a = 0u; var b = 0u; var c = 0u;
  var f = 0u; var g = 0u; var h = 0u;
  if (y > 0u || params.wrap == 1u) {
    let up = select(params.height - 1u, y - 1u, y > 0u) * stride;
    a = westOf(up, i);
    b = src[up + i];
    c = eastOf(up, i);
  }
  if (y < params.height - 1u || params.wrap == 1u) {
    let down = select(0u, y + 1u, y < params.height - 1u) * stride;
    f = westOf(down, i);
    g = src[down + i];
    h = eastOf(down, i);
  }
  let d = westOf(row, i);
  let e = eastOf(row, i);

  // Sum the eight, 32 cells at once: three full adders and a half adder give the ones and four
  // carries of weight 2; those sum to the twos and two carries of weight 4
  let s0 = a ^ b ^ c; let c0 = (a & b) | (c & (a ^ b));
  let s1 = d ^ e ^ f; let c1 = (d & e) | (f & (d ^ e));
  let s2 = g ^ h; let c2 = g & h;
  let ones = s0 ^ s1 ^ s2; let c3 = (s0 & s1) | (s2 & (s0 ^ s1));
  let t = c0 ^ c1 ^ c2; let c4 = (c0 & c1) | (c2 & (c0 ^ c1));
  let twos = t ^ c3; let c5 = t & c3;
  let fours = c4 ^ c5; let eights = c4 & c5;

  var birth = 0u;
  var survive = 0u;
  for (var n = 0u; n <= 8u; n++) {
    let born = (params.born >> n) & 1u;
    let stays = (params.stays >> n) & 1u;
    if (born == 0u && stays == 0u) {
      continue;
    }
    let has = pick(n, 1u, ones) & pick(n, 2u, twos) & pick(n, 4u, fours) & pick(n, 8u, eights);
    if (born == 1u) { birth = birth | has; }
    if (stays == 1u) { survive = survive | has; }
  }
  let alive = src[row + i];
  var next = (~alive & birth) | (alive & survive);
  if (i == stride - 1u) {
    next = next & params.lastMask;
  }
  dst[index] = next;
}

var<workgroup> partial: atomic<u32>;

@compute @workgroup_size(64)
fn countLive(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) local: u32,
  @builtin(num_workgroups) groups: vec3u,
) {
  if (local == 0u) {
    atomicStore(&partial, 0u);
  }
  workgroupBarrier();
  let index = id.x + id.y * groups.x * 64u;
  if (index < params.total) {
    atomicAdd(&partial, countOneBits(src[index]));
  }
  workgroupBarrier();
  if (local == 0u) {
    atomicAdd(&count, atomicLoad(&partial));
  }
}
