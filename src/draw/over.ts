/** Lays a picture over what is drawn already, with WebGL: some way, so that the two fade into each other, or all. */
import type { Edges, View } from './renderer';
import { placeOver } from './renderer';
import { build } from './shader';
import { drawSheet, keeping, type Sheet } from './sheet';

/** The texture unit it is drawn from, clear of the atlas, the table of stamps and the frame. */
const UNIT = 3;

/** One triangle over the whole viewport. */
const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D sheet;
uniform vec4 place;
uniform vec4 edges;
uniform float height;
out vec4 o;
void main() {
  vec2 p = vec2(gl_FragCoord.x, height - gl_FragCoord.y);
  // How much of this pixel lies inside the mosaic, as for its tiles.
  vec2 inside = clamp(min(p + 0.5, edges.zw) - max(p - 0.5, edges.xy), 0.0, 1.0);
  // Four looks in a pixel where it is made smaller, each at a finer copy: one as coarse as a pixel is softer than it
  // need be. Where it is not, they are one look, or it would be blurred.
  vec2 fine = vec2(textureSize(sheet, 0)) / place.zw;
  float apart = clamp(max(fine.x, fine.y) - 1.0, 0.0, 1.0) * 0.5;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 aside = (vec2(i & 1, i >> 1) - 0.5) * apart;
    sum += texture(sheet, (p + aside - place.xy) / place.zw, -1.5);
  }
  o = sum / 4.0 * inside.x * inside.y;
}`;

export interface Over {
  keep(sheets: readonly Sheet[]): void;
  draw(size: { readonly width: number; readonly height: number }, view: View, edges: Edges): void;
  dispose(): void;
}

export function overlaid(gl: WebGL2RenderingContext): Over {
  const program = build(gl, VERTEX, FRAGMENT);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [uPlace, uEdges, uHeight] = [uniform('place'), uniform('edges'), uniform('height')];
  gl.useProgram(program);
  gl.uniform1i(uniform('sheet'), UNIT);
  const empty = gl.createVertexArray();

  const made = keeping(
    (sheet) => {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + UNIT);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawSheet(sheet));
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw new Error(`WebGL could not take a picture: error ${error}.`);
      return texture;
    },
    (texture) => gl.deleteTexture(texture),
  );

  return {
    keep: (sheets) => made.keep(sheets),
    draw(size, view, edges) {
      const { over } = view;
      if (!over) return;
      const texture = made.get(over.sheet);
      const { x, y, width, height } = placeOver(size, view, over.window);
      gl.activeTexture(gl.TEXTURE0 + UNIT);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, view.width, view.height);
      gl.useProgram(program);
      gl.bindVertexArray(empty);
      gl.uniform4f(uPlace, x, y, width, height);
      gl.uniform4f(uEdges, edges.left, edges.top, edges.right, edges.bottom);
      gl.uniform1f(uHeight, view.height);
      // So much of the one and the rest of the other, which is right for what is clear in either.
      gl.blendColor(0, 0, 0, over.part);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    dispose() {
      made.keep([]);
      gl.deleteVertexArray(empty);
      gl.deleteProgram(program);
    },
  };
}
