/**
 * Drawing small tiles larger and averaging them down. Where tiles are only a few pixels across, most of their pixels are
 * partly covered, and two part covers laid one over the other show some of the background through even where the tiles
 * meet or a neighbour covers the rest: the whole mosaic comes out darker than the file, or its gaps are lost. More
 * samples of the texture do not help, since each tile is still blended by the pixel. Blending at several times the size,
 * and only then averaging, does.
 */
import { build } from './shader';

/** A tile whose pitch on screen is under this many device pixels is drawn large. */
const SMALL = 12;
/** The same under a camera that moves, where the change from the one to the other must not be seen as it goes by. */
export const SMALL_MOVING = 24;
/** The most times larger each way. */
export const MOST_TIMES = 4;
/** The most pixels drawn into, about 80 MB of them. */
export const MOST_PIXELS = 20_000_000;

/**
 * How many times larger each way to draw a region this size, whose tiles are `pitch` pixels apart: 1 where they are
 * large enough not to need it, and never so many that the region passes the pixel budget or a side passes the largest
 * texture there is.
 */
export function chooseTimes(
  pitch: number,
  width: number,
  height: number,
  largest: number,
  most = MOST_TIMES,
  small = SMALL,
): number {
  if (pitch >= small || width < 1 || height < 1) return 1;
  const within = Math.floor(Math.sqrt(MOST_PIXELS / (width * height)));
  return Math.max(1, Math.min(most, within, Math.floor(largest / Math.max(width, height))));
}

/** How many times larger makes tiles this many pixels apart large enough. */
export const timesFor = (pitch: number, small = SMALL): number => Math.max(1, Math.ceil(small / pitch));

/** Whole canvas pixels, from the top left. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Enlarged {
  /**
   * Has what is drawn next go to a clear frame of this size, and says whether it could: where there is no room for one,
   * it is drawn straight to the canvas instead.
   */
  begin(width: number, height: number): boolean;
  /** Averages each `times` by `times` of the frame into one pixel of the region of the canvas. */
  resolve(region: Region, times: number, canvasHeight: number): void;
  /** Gives the frame back. It is made again if it is wanted again. */
  free(): void;
  dispose(): void;
}

/** One triangle over the whole viewport. */
const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

// Colours are multiplied by their alpha, so a plain average is right over a clear background as over any other.
const FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2D frame;
uniform ivec2 origin;
uniform int times;
out vec4 o;
void main() {
  ivec2 from = (ivec2(gl_FragCoord.xy) - origin) * times;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < times; y++) {
    for (int x = 0; x < times; x++) sum += texelFetch(frame, from + ivec2(x, y), 0);
  }
  o = sum / float(times * times);
}`;

/** The texture unit the frame is kept on, clear of the atlas and the table of stamps. */
const UNIT = 2;

export function enlarged(gl: WebGL2RenderingContext): Enlarged {
  const program = build(gl, VERTEX, FRAGMENT);
  const uOrigin = gl.getUniformLocation(program, 'origin');
  const uTimes = gl.getUniformLocation(program, 'times');
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, 'frame'), UNIT);
  const empty = gl.createVertexArray();

  let held: { buffer: WebGLFramebuffer; texture: WebGLTexture; width: number; height: number } | undefined;
  /** A size there was no room for, which is not asked for again. */
  let refused = Infinity;

  const free = () => {
    if (!held) return;
    gl.deleteFramebuffer(held.buffer);
    gl.deleteTexture(held.texture);
    held = undefined;
  };

  const make = (width: number, height: number): boolean => {
    free();
    const texture = gl.createTexture();
    const buffer = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    // Asked for whatever the status, so that an error left here is not taken for one of the atlas's.
    const error = gl.getError();
    if (whole && error === gl.NO_ERROR) {
      held = { buffer, texture, width, height };
      return true;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(buffer);
    gl.deleteTexture(texture);
    return false;
  };

  return {
    begin(width, height) {
      if (width * height >= refused) return false;
      // Kept while it is big enough and not twice too big, so that a drag or a zoom does not make one at every step.
      const fits = held && held.width >= width && held.height >= height;
      if (!fits || held!.width * held!.height > 2 * width * height) {
        if (!make(width, height)) {
          refused = width * height;
          return false;
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, held!.buffer);
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return true;
    },
    resolve({ x, y, width, height }, times, canvasHeight) {
      const bottom = canvasHeight - y - height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(x, bottom, width, height);
      gl.useProgram(program);
      gl.bindVertexArray(empty);
      gl.uniform2i(uOrigin, x, bottom);
      gl.uniform1i(uTimes, times);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
    },
    free,
    dispose() {
      free();
      gl.deleteVertexArray(empty);
      gl.deleteProgram(program);
    },
  };
}
