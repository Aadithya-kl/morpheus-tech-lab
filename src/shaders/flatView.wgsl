// SPDX-License-Identifier: Apache-2.0
//
// The flat view's WebGPU draw (#211): the same picture as the WebGL2 backend's fragment shader in
// src/flat/glRenderer.js. The board's words are a storage buffer, 32 cells to a u32, row after
// row; one triangle covers the canvas, and each pixel reads the bit of the cell under it. Zoomed
// out past a cell a pixel, it shows the share of live cells under it, from up to 4 × 4 samples.

struct Params {
  board: vec4f,    // width, height (cells), stride (words per row), unused
  view: vec4f,     // width, height (device pixels), the board point at the middle (cells)
  zoom: vec4f,     // device pixels per cell, grid lines' strength (0 to 1), unused, unused
  live: vec4f,
  dead: vec4f,
  outside: vec4f,
  grid: vec4f,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> words: array<u32>;

@vertex
fn vertexMain(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  // One triangle that covers the canvas: (-1,-1), (3,-1), (-1,3)
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

fn cellAt(p: vec2f) -> f32 {
  let c = vec2i(floor(p));
  if (c.x < 0 || c.y < 0 || c.x >= i32(params.board.x) || c.y >= i32(params.board.y)) {
    return 0.0;
  }
  let w = words[u32(c.y) * u32(params.board.z) + (u32(c.x) >> 5u)];
  return f32((w >> (u32(c.x) & 31u)) & 1u);
}

@fragment
fn fragmentMain(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  // WebGPU's framebuffer origin is the top-left, as the board's is
  let scale = params.zoom.x;
  let p = params.view.zw + (frag.xy - 0.5 * params.view.xy) / scale;
  if (p.x < 0.0 || p.y < 0.0 || p.x >= params.board.x || p.y >= params.board.y) {
    return vec4f(params.outside.rgb, 1.0);
  }
  var live: f32;
  if (scale >= 1.0) {
    live = cellAt(p);
  } else {
    let n = i32(min(ceil(1.0 / scale), 4.0));
    var sum = 0.0;
    for (var j = 0; j < n; j++) {
      for (var i = 0; i < n; i++) {
        sum += cellAt(p + ((vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5) / scale);
      }
    }
    live = sqrt(sum / f32(n * n));
  }
  var c = mix(params.dead.rgb, params.live.rgb, live);
  let gridAlpha = params.zoom.y;
  if (gridAlpha > 0.0) {
    let f = fract(p);
    let d = min(f, 1.0 - f) * scale; // device pixels to the nearest cell edge
    c = mix(c, params.grid.rgb, gridAlpha * step(min(d.x, d.y), 0.5));
  }
  return vec4f(c, 1.0);
}
