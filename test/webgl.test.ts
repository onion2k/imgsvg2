/**
 * What the WebGL renderer does about a lost context. A loss partway through a draw cannot be had from a browser at
 * will, so the context here is a stand-in that says yes to everything, and can be lost at a chosen call.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { greyPicture, sampler } from '../src/core/image';
import { layMosaic } from '../src/core/mosaic';
import { DEFAULTS, settle } from '../src/core/settings';
import { LostContext, type Surface, type View } from '../src/draw/renderer';
import { webglRenderer } from '../src/draw/webgl';

const ink = { actualBoundingBoxLeft: 4, actualBoundingBoxRight: 4, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 0 }; // prettier-ignore
const anything: unknown = new Proxy(() => anything, {
  get: (_, key) =>
    key === 'measureText' ? () => ink : key === 'getImageData' ? () => ({ data: new Uint8ClampedArray() }) : anything,
});

function context() {
  const state = { lost: false, loseAt: '', error: 0, calls: [] as string[] };
  const gl: unknown = new Proxy(
    {},
    {
      get: (_, key: string) => {
        if (key === 'NO_ERROR') return 0;
        if (key === 'CONTEXT_LOST_WEBGL') return 37442;
        if (/^[A-Z0-9_]+$/.test(key)) return 1;
        return () => {
          if (key === 'isContextLost') return state.lost;
          state.calls.push(key);
          if (key === state.loseAt) [state.lost, state.error] = [true, 37442];
          if (key === 'getError') return state.error;
          if (key === 'getParameter') return 4096;
          // As a real one, a lost context makes nothing.
          return state.lost && key.startsWith('create') ? null : {};
        };
      },
    },
  );
  const surface = { width: 1, height: 1, getContext: () => gl } as unknown as Surface;
  return { state, surface };
}

const view: View = { width: 200, height: 200, scale: 1, x: 0, y: 0 };
const picture = greyPicture(48, 32);
// Words, whose letters need no Path2D, which node has not.
const scene = layMosaic(picture, settle({ ...DEFAULTS, shape: 'words', across: 6 }), sampler(picture));

beforeEach(() => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => anything;
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const shown = () => {
  const made = context();
  const renderer = webglRenderer(made.surface);
  renderer.show(scene);
  return { ...made, renderer };
};

describe('a lost context', () => {
  it('is said as such when a renderer is made on it', () => {
    const { state, surface } = context();
    state.lost = true;
    expect(() => webglRenderer(surface)).toThrow(LostContext);
  });

  it('is said as such when it goes as the last of a renderer is made', () => {
    const { state, surface } = context();
    state.loseAt = 'clearColor';
    expect(() => webglRenderer(surface)).toThrow(LostContext);
  });

  it('has nothing drawn on it', () => {
    const { state, surface, renderer } = shown();
    state.lost = true;
    state.calls.length = 0;
    renderer.look(view);
    expect(state.calls).toEqual([]);
    expect(surface.width).toBe(1);
  });

  it('partway through a draw is not taken for a texture that could not be made', () => {
    const { state, renderer } = shown();
    state.loseAt = 'texImage2D';
    expect(() => renderer.look(view)).not.toThrow();
    expect(state.lost).toBe(true);
  });

  it('is not what an error from a context that is there gets taken for', () => {
    const { state, renderer } = shown();
    state.error = 1285;
    expect(() => renderer.look(view)).toThrow('could not make the textures: error 1285');
  });
});
