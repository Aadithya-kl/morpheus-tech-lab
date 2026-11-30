// SPDX-License-Identifier: Apache-2.0
//
// The flat view's WebGL2 backend (#211). The board's words go into an R32UI texture, one texel per
// word, as they are; one triangle covers the canvas, and its fragment shader finds the cell under
// each pixel and reads its bit. So a frame costs the same however many cells are alive, and the
// board is uploaded only when it changes. Zoomed out past a cell a pixel, a pixel shows the share
// of live cells under it, from up to 4 × 4 samples, so sparse cells fade rather than vanish.

const VERTEX = `#version 300 es
void main() {
  // One triangle that covers the canvas: (-1,-1), (3,-1), (-1,3)
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D board;
uniform vec2 boardSize;   // cells
uniform vec2 viewSize;    // device pixels
uniform vec2 centre;      // the board point at the middle of the view, in cells
uniform float scale;      // device pixels per cell
uniform float gridAlpha;  // 0 to 1
uniform vec3 liveColour;
uniform vec3 deadColour;
uniform vec3 outsideColour;
uniform vec3 gridColour;
out vec4 colour;

float cellAt(vec2 p) {
  ivec2 c = ivec2(floor(p));
  if (c.x < 0 || c.y < 0 || c.x >= int(boardSize.x) || c.y >= int(boardSize.y)) return 0.0;
  uint w = texelFetch(board, ivec2(c.x >> 5, c.y), 0).r;
  return float((w >> uint(c.x & 31)) & 1u);
}

void main() {
  // gl_FragCoord's origin is the bottom-left; the board's is the top-left
  vec2 px = vec2(gl_FragCoord.x, viewSize.y - gl_FragCoord.y);
  vec2 p = centre + (px - 0.5 * viewSize) / scale;
  if (p.x < 0.0 || p.y < 0.0 || p.x >= boardSize.x || p.y >= boardSize.y) {
    colour = vec4(outsideColour, 1.0);
    return;
  }
  float live;
  if (scale >= 1.0) {
    live = cellAt(p);
  } else {
    int n = int(min(ceil(1.0 / scale), 4.0));
    float sum = 0.0;
    for (int j = 0; j < 4; j++) {
      for (int i = 0; i < 4; i++) {
        if (i < n && j < n) sum += cellAt(p + ((vec2(i, j) + 0.5) / float(n) - 0.5) / scale);
      }
    }
    live = sqrt(sum / float(n * n));
  }
  vec3 c = mix(deadColour, liveColour, live);
  if (gridAlpha > 0.0) {
    vec2 f = fract(p);
    vec2 d = min(f, 1.0 - f) * scale; // device pixels to the nearest cell edge
    c = mix(c, gridColour, gridAlpha * step(min(d.x, d.y), 0.5));
  }
  colour = vec4(c, 1.0);
}`;

/**
 * Starts the WebGL2 backend on `canvas`, or returns null if the browser has no WebGL2.
 * @param {HTMLCanvasElement} canvas
 * @param {{live: number[], dead: number[], outside: number[], grid: number[]}} palette - RGB, 0 to 1
 */
export function createGlRenderer(canvas, palette) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;

  const program = link(gl, VERTEX, FRAGMENT);
  const at = (name) => gl.getUniformLocation(program, name);
  const u = {
    board: at('board'), boardSize: at('boardSize'), viewSize: at('viewSize'), centre: at('centre'),
    scale: at('scale'), gridAlpha: at('gridAlpha'),
  };
  gl.useProgram(program);
  gl.uniform1i(u.board, 0);
  gl.uniform3fv(at('liveColour'), palette.live);
  gl.uniform3fv(at('deadColour'), palette.dead);
  gl.uniform3fv(at('outsideColour'), palette.outside);
  gl.uniform3fv(at('gridColour'), palette.grid);
  const vao = gl.createVertexArray();

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  // An integer texture is read with texelFetch only, but must still say NEAREST to be complete
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let shape = null; // the texture's [stride, height], once it has one
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  return {
    kind: 'webgl2',
    /** Whether this backend can draw `board`: its words must fit one texture. */
    fits(board) {
      return board.stride <= maxTexture && board.height <= maxTexture;
    },

    /** Uploads the board's words: a new texture if its size changed, else in place. */
    setBoard(board) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      if (!shape || shape[0] !== board.stride || shape[1] !== board.height) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, board.stride, board.height, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, board.words);
        shape = [board.stride, board.height];
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, board.stride, board.height, gl.RED_INTEGER, gl.UNSIGNED_INT, board.words);
      }
      gl.useProgram(program);
      gl.uniform2f(u.boardSize, board.width, board.height);
    },

    /** Draws one frame. @param {{width: number, height: number, x: number, y: number, scale: number, gridAlpha: number}} frame - device pixels */
    draw(frame) {
      if (!shape) return;
      gl.viewport(0, 0, frame.width, frame.height);
      gl.useProgram(program);
      gl.uniform2f(u.viewSize, frame.width, frame.height);
      gl.uniform2f(u.centre, frame.x, frame.y);
      gl.uniform1f(u.scale, frame.scale);
      gl.uniform1f(u.gridAlpha, frame.gridAlpha);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },

    destroy() {
      gl.deleteTexture(texture);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

function link(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`The flat view's shader didn't compile: ${gl.getShaderInfoLog(shader)}`);
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`The flat view's shaders didn't link: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}
