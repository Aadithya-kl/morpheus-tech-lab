// SPDX-License-Identifier: Apache-2.0
//
// The Abelian sandpile on the GPU (#230), flat (4 neighbours) or in the cube (6), with an open
// edge. Counts are one u32 a cell, index x + y·size + z·size², as src/sandpile/pile.js keeps
// them. src/gpu/sandpile.js runs the kernels:
//
//   topple  one parallel pass: every cell keeps its count mod the threshold and gains one grain
//           for each time a neighbour inside the grid topples. Every cell at or over the
//           threshold topples as often as it can at once, which is a legal order of topplings,
//           so passes until none is left give exactly the CPU's settled pile (abelian).
//   check   counts the cells at or over the threshold into flag.

struct Params {
  size: u32,
  dims: u32,
  threshold: u32,
  rowStride: u32,  // threads in one row of workgroups: index = x + y * rowStride
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> cellsIn: array<u32>;
@group(0) @binding(2) var<storage, read_write> cellsOut: array<u32>;
@group(0) @binding(3) var<storage, read_write> flag: atomic<u32>;

fn cellCount() -> u32 {
  var n = params.size * params.size;
  if (params.dims == 3u) {
    n = n * params.size;
  }
  return n;
}

@compute @workgroup_size(64)
fn topple(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x + id.y * params.rowStride;
  if (i >= cellCount()) {
    return;
  }
  let size = params.size;
  let th = params.threshold;
  let last = size - 1u;
  let layer = size * size;
  let x = i % size;
  let y = (i / size) % size;
  var c = cellsIn[i] % th;
  if (x > 0u) { c += cellsIn[i - 1u] / th; }
  if (x < last) { c += cellsIn[i + 1u] / th; }
  if (y > 0u) { c += cellsIn[i - size] / th; }
  if (y < last) { c += cellsIn[i + size] / th; }
  if (params.dims == 3u) {
    let z = i / layer;
    if (z > 0u) { c += cellsIn[i - layer] / th; }
    if (z < last) { c += cellsIn[i + layer] / th; }
  }
  cellsOut[i] = c;
}

@compute @workgroup_size(64)
fn check(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x + id.y * params.rowStride;
  if (i < cellCount() && cellsIn[i] >= params.threshold) {
    atomicAdd(&flag, 1u);
  }
}
