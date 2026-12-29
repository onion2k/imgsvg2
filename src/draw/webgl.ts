/**
 * Draws a scene with WebGL2: every tile is one instance of a square textured from the atlas, all in one draw call, so
 * that they lie over each other in the scene's order whichever stamp each is. Redrawing a view costs next to nothing,
 * which is what lets a great picture be zoomed and dragged. Anything that goes wrong is thrown as a plain Error, so that
 * the caller can draw with the 2D canvas instead. While the context is lost nothing is drawn and nothing thrown, since
 * it may be given back, and then a renderer is made anew. Small tiles are drawn large and averaged down: see
 * supersample.ts.
 */
import type { Scene } from '../core/mosaic';
import { drawAtlas, PADDING, planAtlas, type Atlas } from './atlas';
import {
  edgesOf,
  fitSurface,
  inSight,
  LostContext,
  solidAlpha,
  type Edges,
  type Renderer,
  type Surface,
  type View,
} from './renderer';
import { overlaid } from './over';
import { build } from './shader';
import { readyStamp, type ReadyStamp } from './stamp2d';
import { chooseTimes, enlarged, timesFor, MOST_TIMES, SMALL_MOVING, type Region } from './supersample';

export interface WebglOptions {
  /** Refuse a WebGL that is done in software, where the 2D canvas would be the faster. */
  readonly failIfMajorPerformanceCaveat?: boolean;
  /** The most times larger small tiles are drawn, each way. 1 draws everything straight to the canvas. */
  readonly mostTimes?: number;
}

/** The largest atlas asked for, on a card that would take larger: past this it is slow to draw and to send. */
const LARGEST = 4096;

/** Numbers to each instance: x, y, turn, scale, stamp as floats, then colour and alpha as four bytes, then its tip. */
const FLOATS = 8;

/** Texels to each stamp in the table of stamps: its box, its place in the atlas, and what kind it is. */
const TEXELS = 3;

const VERTEX = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec2 at;
layout(location=2) in vec2 turnScale;
layout(location=3) in float stamp;
layout(location=4) in vec4 colour;
layout(location=5) in vec2 tip;
uniform vec3 view;
uniform vec2 size;
uniform float times;
uniform bool moving;
uniform highp sampler2D stamps;
out vec2 uv;
flat out vec4 tint;
flat out vec2 kind;
void main() {
  int s = int(stamp);
  vec4 box = texelFetch(stamps, ivec2(0, s), 0);
  vec4 cell = texelFetch(stamps, ivec2(1, s), 0);
  vec4 what = texelFetch(stamps, ivec2(2, s), 0);
  kind = what.xy;
  // The background reaches a pixel further than it is, so that a pixel it only half covers is still drawn.
  if (kind.y > 0.5) box += vec4(-1.0, -1.0, 2.0, 2.0) / view.x;
  vec2 p = (box.xy + corner * box.zw) * turnScale.y;
  float c = cos(turnScale.x), n = sin(turnScale.x);
  vec2 r = vec2(c * p.x - n * p.y, n * p.x + c * p.y);
  // One that is turning over is narrowed along its tip.
  vec2 q = (r - tip * dot(tip, r) + at) * view.x + view.yz;
  // The file's letters stand on whole pixels of the canvas, of which "times" of these make one, so they are moved to
  // stand on the same ones. A turned letter stands where it falls. One turned by less than the file writes, which is a
  // tenth of a degree, is upright there, and so is one that is turning over straight up or across. Under a camera that
  // moves none do, or they would step from pixel to pixel.
  if (!moving && what.z > 0.5 && abs(turnScale.x) < radians(0.05) && abs(tip.x * tip.y) < 1e-4) {
    float base = at.y * view.x + view.z + ceil(what.w * turnScale.y * (1.0 - tip.y * tip.y) * view.x / times * 64.0) / 64.0 * times;
    q.y += floor(base / times + 0.5) * times - base;
  }
  gl_Position = vec4(q.x / size.x * 2.0 - 1.0, 1.0 - q.y / size.y * 2.0, 0.0, 1.0);
  uv = cell.xy + corner * cell.zw;
  tint = colour;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
flat in vec4 tint;
flat in vec2 kind;
uniform sampler2D atlas;
uniform vec2 size;
uniform vec4 edges;
out vec4 o;
void main() {
  // How much of this pixel lies inside the mosaic.
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 inside = clamp(min(p + 0.5, edges.zw) - max(p - 0.5, edges.xy), 0.0, 1.0);
  float k = inside.x * inside.y * tint.a;
  // A level finer than would be chosen, or the smaller copies of the texture blur edges over two pixels, and the
  // background shows between tiles that touch.
  vec4 texel = kind.y > 0.5 ? vec4(1.0) : texture(atlas, uv, -1.0);
  // An emoji keeps its own colours, which are already multiplied by their alpha.
  o = kind.x > 0.5 ? texel * k : vec4(tint.rgb * texel.a, texel.a) * k;
}`;

interface Held {
  readonly scene: Scene;
  readonly stamps: ReadyStamp[];
  /** The largest any tile is scaled by, which sets how fine the atlas must be. */
  readonly most: number;
  readonly instances: number;
}

export function webglRenderer(surface: Surface, options: WebglOptions = {}): Renderer {
  const gl = (surface as OffscreenCanvas).getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: options.failIfMajorPerformanceCaveat ?? false,
  });
  if (!gl) throw new Error('There is no WebGL2 here.');
  // On a lost context every call gives nothing back, which would otherwise be read as a fault of the card's.
  try {
    const made = rendererOn(gl, surface, options);
    if (gl.isContextLost()) throw new LostContext();
    return made;
  } catch (error) {
    throw gl.isContextLost() ? new LostContext() : error;
  }
}

function rendererOn(gl: WebGL2RenderingContext, surface: Surface, options: WebglOptions): Renderer {
  const measure = new OffscreenCanvas(1, 1).getContext('2d');
  if (!measure) throw new Error('No canvas to measure letters on.');
  // Asked for now, since a context that is lost gives no extensions.
  const loser = gl.getExtension('WEBGL_lose_context');
  const slanted = gl.getExtension('EXT_texture_filter_anisotropic');
  // A context that has been given back may still have its loss to report, which is no fault of anything made here.
  gl.getError();

  const program = build(gl, VERTEX, FRAGMENT);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [uView, uSize, uEdges, uTimes] = [uniform('view'), uniform('size'), uniform('edges'), uniform('times')];
  const uMoving = uniform('moving');
  const larger = enlarged(gl);
  const over = overlaid(gl);
  const vertices = gl.createVertexArray();
  const corners = gl.createBuffer();
  const data = gl.createBuffer();
  const atlasTexture = texture(gl, 0, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
  const stampTexture = texture(gl, 1, gl.NEAREST, gl.NEAREST);
  gl.useProgram(program);
  gl.uniform1i(uniform('atlas'), 0);
  gl.uniform1i(uniform('stamps'), 1);

  gl.bindVertexArray(vertices);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, data);
  const stride = FLOATS * 4;
  const each = (at: number, count: number, type: number, normal: boolean, offset: number) => {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, count, type, normal, stride, offset);
    gl.vertexAttribDivisor(at, 1);
  };
  each(1, 2, gl.FLOAT, false, 0);
  each(2, 2, gl.FLOAT, false, 8);
  each(3, 1, gl.FLOAT, false, 16);
  each(4, 4, gl.UNSIGNED_BYTE, true, 20);
  each(5, 2, gl.FLOAT, false, 24);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.DITHER);
  gl.clearColor(0, 0, 0, 0);
  const largest = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const limit = Math.min(LARGEST, largest);

  const mostTimes = options.mostTimes ?? MOST_TIMES;

  let held: Held | undefined;
  /** The atlas on the card, the resolution it was asked for, and which stamps are in it. */
  let atlas: { wanted: number; whole: boolean; members: Set<number> } | undefined;

  const seen = ({ scene, stamps }: Held, view: View): number[] => {
    const edges = edgesOf(scene, view);
    const found = new Set<number>();
    for (const tile of scene.tiles) {
      if (!found.has(tile.stamp) && inSight(tile, stamps[tile.stamp]!.reach, view, edges)) found.add(tile.stamp);
    }
    return [...found];
  };

  const stampAtlas = (now: Held, view: View, wanted: number) => {
    const boxes = now.stamps.map(({ box }) => box);
    const plan = planAtlas(boxes, wanted, limit, () => seen(now, view));
    const drawn = drawAtlas(plan, now.stamps);
    send(drawn, now);
    atlas = { wanted, whole: drawn.whole, members: new Set(drawn.members) };
  };

  /** The atlas, and the table that says where in it each stamp is, and how large a square it is stamped on. */
  const send = (drawn: Atlas, { scene, stamps }: Held) => {
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawn.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    // One row past the stamps, for the background.
    const table = new Float32Array((stamps.length + 1) * TEXELS * 4);
    const { resolution } = drawn;
    drawn.members.forEach((member, i) => {
      const { box, baseline } = stamps[member]!;
      const cell = drawn.cells[i]!;
      table.set(
        [
          box.x - PADDING / resolution,
          box.y - (PADDING + drawn.shifts[i]!) / resolution,
          cell.width / resolution,
          cell.height / resolution,
          cell.x / drawn.width,
          cell.y / drawn.height,
          cell.width / drawn.width,
          cell.height / drawn.height,
          drawn.coloured[i] ? 1 : 0,
          0,
          baseline === undefined ? 0 : 1,
          baseline ?? 0,
        ],
        member * TEXELS * 4,
      );
    });
    table.set([0, 0, scene.width, scene.height, 0, 0, 0, 0, 0, 1], stamps.length * TEXELS * 4);
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TEXELS, stamps.length + 1, 0, gl.RGBA, gl.FLOAT, table);
    const error = gl.getError();
    if (error !== gl.NO_ERROR) throw new Error(`WebGL could not make the textures: error ${error}.`);
  };

  const draw = (view: View) => {
    fitSurface(surface, view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, view.width, view.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    over.keep(view.sheets ?? []);
    if (!held) return;
    const { scene } = held;
    // Covered all over, its tiles are not to be seen.
    if (!view.over || view.over.part < 1) drawTiles(held, view);
    over.draw(scene, view, edgesOf(scene, view));
  };

  const drawTiles = (held: Held, view: View) => {
    const { scene } = held;
    const region = regionOf(edgesOf(scene, view), view);
    // By the smallest, or the centre of a spiral comes out dark.
    const pitch = (scene.width / scene.across) * scene.finest * view.scale;
    // Where only some are that small, no larger than they need, as the stamps of the rest are large to draw as it is.
    const uneven = scene.finest < 1;
    // Under a camera that moves it comes down a step at a time, each too small to be seen.
    const small = view.moving ? SMALL_MOVING : undefined;
    const enough = uneven || small ? Math.min(mostTimes, timesFor(pitch, small)) : mostTimes;
    let times = chooseTimes(pitch, region.width, region.height, largest, enough, small);
    if (times > 1 && !larger.begin(region.width * times, region.height * times)) times = 1;
    // Zoomed in, or with no room, the frame is not wanted and is given back.
    if (times === 1) larger.free();
    // What is drawn into: the canvas itself, or the region of it, `times` as large.
    const { within } = view;
    const onto: View =
      times === 1
        ? view
        : {
            width: region.width * times,
            height: region.height * times,
            scale: view.scale * times,
            x: (view.x - region.x) * times,
            y: (view.y - region.y) * times,
            ...(within && {
              within: {
                left: (within.left - region.x) * times,
                top: (within.top - region.y) * times,
                right: (within.right - region.x) * times,
                bottom: (within.bottom - region.y) * times,
              },
            }),
          };
    // A power of two, two to four times as fine as what is drawn into, so that it is drawn again only now and then.
    // Those drawn large and averaged down are fine enough at half that.
    const finer = uneven && times > 1 ? 0 : 1;
    const wanted = 2 ** (Math.ceil(Math.log2(onto.scale * held.most)) + finer);
    const stale =
      !atlas || atlas.wanted !== wanted || (!atlas.whole && seen(held, onto).some((s) => !atlas!.members.has(s)));
    if (stale) stampAtlas(held, onto, wanted);
    const edges = edgesOf(scene, onto);
    gl.useProgram(program);
    gl.bindVertexArray(vertices);
    gl.uniform3f(uView, onto.scale, onto.x, onto.y);
    gl.uniform2f(uSize, onto.width, onto.height);
    gl.uniform1f(uTimes, times);
    gl.uniform1i(uMoving, view.moving ? 1 : 0);
    gl.uniform4f(uEdges, edges.left, edges.top, edges.right, edges.bottom);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, held.instances);
    if (times > 1) larger.resolve(region, times, view.height);
  };

  /**
   * A tile that is nearly edge on is far finer one way than the other, and by itself the card would blur it both ways.
   * Asked for only while some are, as it is slower and would change what lies flat.
   */
  let sharpened = 1;
  const sharpen = (tips: boolean) => {
    if (!slanted) return;
    const wanted = tips ? Math.min(16, gl.getParameter(slanted.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 1;
    if (wanted === sharpened) return;
    sharpened = wanted;
    gl.activeTexture(gl.TEXTURE0);
    gl.texParameterf(gl.TEXTURE_2D, slanted.TEXTURE_MAX_ANISOTROPY_EXT, wanted);
  };

  /** Kept from one frame to the next, and longer than is wanted where there are fewer tiles now. */
  let floats = new Float32Array(0);
  /** Sends where the tiles are, over the background, and says how many instances that makes. */
  const put = ({ tiles, background, stamps }: Scene): number => {
    const under = background ? 1 : 0;
    const instances = tiles.length + under;
    if (floats.length < instances * FLOATS) floats = new Float32Array(instances * FLOATS);
    const bytes = new Uint8Array(floats.buffer);
    if (background) {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(background.slice(at, at + 2), 16));
      floats.set([0, 0, 0, 1, stamps.length, 0, 0, 0]);
      bytes.set([r!, g!, b!, 255], 20);
    }
    // One number at a time: a list made for each tile would be most of the work of a frame.
    let at = under * FLOATS;
    let tips = false;
    for (const { x, y, turn = 0, scale, stamp, r, g, b, a, tip } of tiles) {
      floats[at] = x;
      floats[at + 1] = y;
      floats[at + 2] = (turn * Math.PI) / 180;
      floats[at + 3] = scale;
      floats[at + 4] = stamp;
      if (tip) tips = true;
      floats[at + 6] = tip ? tip.x : 0;
      floats[at + 7] = tip ? tip.y : 0;
      const colour = at * 4 + 20;
      bytes[colour] = r;
      bytes[colour + 1] = g;
      bytes[colour + 2] = b;
      bytes[colour + 3] = Math.round(solidAlpha(a) * 255);
      at += FLOATS;
    }
    sharpen(tips);
    gl.bindBuffer(gl.ARRAY_BUFFER, data);
    gl.bufferData(gl.ARRAY_BUFFER, floats, gl.DYNAMIC_DRAW, 0, instances * FLOATS);
    return instances;
  };

  return {
    show(scene) {
      const most = scene.tiles.reduce((largest, { scale }) => Math.max(largest, scale), scene.grows ?? 0) || 1;
      held = { scene, stamps: scene.stamps.map((stamp) => readyStamp(measure, stamp)), most, instances: put(scene) };
      // The stamps may all be others now.
      atlas = undefined;
    },
    move(tiles) {
      if (!held) return;
      const scene = { ...held.scene, tiles };
      held = { ...held, scene, instances: put(scene) };
    },
    look(view) {
      // The loss may not have been heard of yet: nothing is drawn, and nothing is thrown for it.
      if (gl.isContextLost()) return;
      try {
        // A loss partway through reads as a texture that could not be made, which it is not.
        draw(view);
      } catch (error) {
        if (!gl.isContextLost()) throw error;
      }
    },
    lose() {
      if (!loser) return undefined;
      loser.loseContext();
      return () => loser.restoreContext();
    },
    dispose() {
      held = undefined;
      atlas = undefined;
      gl.deleteVertexArray(vertices);
      gl.deleteBuffer(corners);
      gl.deleteBuffer(data);
      gl.deleteTexture(atlasTexture);
      gl.deleteTexture(stampTexture);
      gl.deleteProgram(program);
      larger.dispose();
      over.dispose();
    },
  };
}

/** The whole canvas pixels that the mosaic is on, any part of. */
function regionOf({ left, top, right, bottom }: Edges, { width, height }: View): Region {
  const x = Math.min(width, Math.max(0, Math.floor(left)));
  const y = Math.min(height, Math.max(0, Math.floor(top)));
  return {
    x,
    y,
    width: Math.max(0, Math.min(width, Math.ceil(right)) - x),
    height: Math.max(0, Math.min(height, Math.ceil(bottom)) - y),
  };
}

function texture(gl: WebGL2RenderingContext, unit: number, small: number, large: number): WebGLTexture {
  const made = gl.createTexture();
  if (!made) throw new Error('WebGL would not make a texture.');
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, large);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return made;
}
