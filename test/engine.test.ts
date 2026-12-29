/**
 * The engine's choosing and remembering, which need no drawing: the canvases here only say whether they have a context.
 * What it draws is held by smoke/.
 */
import { describe, expect, it } from 'vitest';
import { greyPicture } from '../src/core/image';
import { makeMosaic, type Scene } from '../src/core/mosaic';
import { DEFAULTS, settle } from '../src/core/settings';
import { createEngine, type Look } from '../src/draw/engine';
import type { Renderer, Surface, View } from '../src/draw/renderer';

const ink = {
  actualBoundingBoxLeft: 0,
  actualBoundingBoxRight: 0,
  actualBoundingBoxAscent: 0,
  actualBoundingBoxDescent: 0,
};

/** A canvas that gives what contexts it is told to, and notes what it was asked for. Its 2D context does nothing. */
function surface(webgl: null | 'broken', twod = true) {
  const asked: { kind: string; options: unknown }[] = [];
  const nothing: unknown = new Proxy(() => nothing, {
    // Letters are measured before they are drawn, and these have no size.
    get: (_, key) => (key === 'measureText' ? () => ink : nothing),
  });
  const made = {
    width: 1,
    height: 1,
    addEventListener() {},
    removeEventListener() {},
    getContext(kind: string, options?: unknown) {
      asked.push({ kind, options });
      // A context that was had, on which nothing can then be made.
      if (kind === 'webgl2') return webgl === null ? null : { isContextLost: () => false };
      return twod ? nothing : null;
    },
  };
  return { surface: made as unknown as Surface, asked };
}

const view: View = { width: 100, height: 100, scale: 1, x: 0, y: 0 };
const settings = settle({ ...DEFAULTS, shape: 'square', across: 6 });

describe('which renderer', () => {
  it('asks for WebGL2 that is not done in software, and takes the 2D canvas when it is refused', () => {
    const { surface: canvas, asked } = surface(null);
    expect(createEngine(canvas).kind).toBe('canvas');
    expect(asked.map(({ kind }) => kind)).toEqual(['webgl2', '2d']);
    expect(asked[0]!.options).toMatchObject({ failIfMajorPerformanceCaveat: true });
  });

  it('asks only for the 2D canvas when that is forced', () => {
    const { surface: canvas, asked } = surface(null);
    expect(createEngine(canvas, 'canvas').kind).toBe('canvas');
    expect(asked.map(({ kind }) => kind)).toEqual(['2d']);
  });

  it('takes software WebGL when WebGL is forced, and still falls back where it is refused', () => {
    const { surface: canvas, asked } = surface(null);
    expect(createEngine(canvas, 'webgl').kind).toBe('canvas');
    expect(asked[0]).toEqual({ kind: 'webgl2', options: expect.objectContaining({ failIfMajorPerformanceCaveat: false }) as unknown }); // prettier-ignore
  });

  it('asks for a new canvas where one that has been WebGL cannot be 2D, and says why if that will not do either', () => {
    const spent: string[] = [];
    const engine = createEngine(surface('broken', false).surface, undefined, { spent: (why) => spent.push(why) });
    expect(spent).toHaveLength(1);
    expect(() => engine.canvas(surface(null, false).surface)).toThrow(spent[0]);
  });
});

describe('the scene', () => {
  const engine = () => {
    const made = createEngine(surface(null).surface, 'canvas');
    made.picture(greyPicture(48, 32));
    return made;
  };

  it('writes the file that makeMosaic writes, with the shape it was written for', () => {
    const drawing = engine();
    // Words have no paths to make, which node cannot.
    const words = settle({ ...settings, shape: 'words' });
    drawing.show(words, view);
    expect(drawing.svg()).toEqual({ svg: makeMosaic(greyPicture(48, 32), words).svg, shape: 'words' });
  });

  it('writes it once for each scene and keeps it until the next', () => {
    const drawing = engine();
    drawing.show(settle({ ...settings, shape: 'words' }), view);
    const first = drawing.svg();
    expect(drawing.svg()).toBe(first);
    drawing.look({ ...view, scale: 2 });
    expect(drawing.svg()).toBe(first);
    drawing.show(settle({ ...settings, shape: 'words', seed: 2 }), view);
    expect(drawing.svg()).not.toBe(first);
    expect(drawing.svg().svg).not.toBe(first.svg);
  });

  it('writes a new file for a new picture under the same settings', () => {
    const drawing = engine();
    const words = settle({ ...settings, shape: 'words' });
    drawing.show(words, view);
    const first = drawing.svg().svg;
    drawing.picture({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) });
    drawing.show(words, view);
    expect(drawing.svg().svg).not.toBe(first);
  });

  it('says how many tiles it drew', () => {
    const words = settle({ ...settings, shape: 'words' });
    expect(engine().show(words, view)).toEqual({ tiles: makeMosaic(greyPicture(48, 32), words).tiles });
  });

  it('has no file before there is a scene', () => {
    expect(() => engine().svg()).toThrow('nothing');
  });
});

describe('a clip', () => {
  /** What the renderer was last given to draw. */
  const setUp = () => {
    let tiles: Scene['tiles'] = [];
    const renderer: Renderer = {
      show: (scene) => (tiles = scene.tiles),
      move: (next) => (tiles = next),
      look() {},
      dispose() {},
    };
    const engine = createEngine(surface(null).surface, 'canvas', { make: () => renderer });
    engine.picture(greyPicture(48, 32));
    const words = settle({ ...settings, shape: 'words', variance: 0 });
    engine.show(words, view);
    const colours = () => new Set(tiles.map(({ r, g, b }) => `${r} ${g} ${b}`));
    return { engine, colours, words, picture: [...colours()] };
  };
  const flat = (level: number, width = 48) => ({
    width,
    height: 32,
    data: new Uint8ClampedArray(width * 32 * 4).map((_, i) => (i % 4 === 3 ? 255 : level)),
  });

  it('has the tiles take the colours of each frame, and then the picture’s again', () => {
    const { engine, colours, picture } = setUp();
    engine.frame(flat(10), view);
    expect([...colours()]).toEqual(['10 10 10']);
    engine.frame(flat(200), view);
    expect([...colours()]).toEqual(['200 200 200']);
    engine.look({ ...view, scale: 2 });
    expect([...colours()]).toEqual(['200 200 200']);
    engine.frame(undefined, view);
    expect([...colours()]).toEqual(picture);
  });

  it('leaves the file that of the picture', () => {
    const { engine, words } = setUp();
    engine.frame(flat(10), view);
    expect(engine.svg().svg).toBe(makeMosaic(greyPicture(48, 32), words).svg);
  });

  it('is gone once anything is shown anew, and a frame of another clip is not drawn', () => {
    const { engine, colours, words, picture } = setUp();
    engine.frame(flat(10), view);
    engine.show(words, view);
    expect([...colours()]).toEqual(picture);
    engine.frame(flat(10, 40), view);
    expect([...colours()]).toEqual(picture);
  });
});

describe('clips among pictures', () => {
  const flat = (level: number, width = 48, height = 32) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).map((_, i) => (i % 4 === 3 ? 255 : level)),
  });
  const setUp = () => {
    let tiles: Scene['tiles'] = [];
    const renderer: Renderer = {
      show: (scene) => (tiles = scene.tiles),
      move: (next) => (tiles = next),
      look() {},
      dispose() {},
    };
    const engine = createEngine(surface(null).surface, 'canvas', { make: () => renderer });
    engine.picture({ ...flat(10), clip: true });
    // The second has other proportions, and the third is a picture.
    engine.others([{ ...flat(20, 40, 40), clip: true }, flat(30)]);
    engine.show(settle({ ...settings, variance: 0 }), { ...view, recolour: 1 });
    engine.finish(Infinity);
    const at = (moment: number): Look => {
      const pictures = [...new Set([Math.floor(moment), Math.ceil(moment)])];
      const aim = { how: 'still', close: 1, spot: { x: 0.5, y: 0.5 }, part: 0 } as const;
      return {
        ...view,
        recolour: 1,
        moment,
        stage: {
          sights: pictures.map((picture) => ({ picture, aim })),
          footage: pictures.filter((picture) => picture < 2).map((picture) => ({ picture, seconds: 0 })),
        },
      };
    };
    const levels = () => [...new Set(tiles.map(({ r }) => r))].sort((a, b) => a - b);
    return { engine, at, levels };
  };

  it('each show the frame that is theirs, and what they were laid from until there is one', () => {
    const { engine, at, levels } = setUp();
    engine.look(at(0));
    expect(levels()).toEqual([10]);
    engine.look(at(0), new Map([[0, flat(100)], [1, flat(200, 40, 40)]])); // prettier-ignore
    expect(levels()).toEqual([100]);
    engine.look(at(1));
    expect(levels()).toEqual([200]);
    engine.look(at(1), new Map([[1, flat(210, 40, 40)]]));
    expect(levels()).toEqual([210]);
    engine.look(at(2));
    expect(levels()).toEqual([30]);
  });

  it('are as they were laid once no footage is asked for, or anything is shown anew', () => {
    const { engine, at, levels } = setUp();
    engine.look(at(1), new Map([[1, flat(200, 40, 40)]]));
    engine.look({ ...view, recolour: 1, moment: 1 });
    expect(levels()).toEqual([20]);
    engine.look(at(1));
    expect(levels()).toEqual([20]);
  });

  it('take no frame of another size, or of what is not a clip', () => {
    const { engine, at, levels } = setUp();
    engine.look(at(1), new Map([[1, flat(200)]]));
    expect(levels()).toEqual([20]);
    engine.look(at(2), new Map([[2, flat(200)], [7, flat(200)]])); // prettier-ignore
    expect(levels()).toEqual([30]);
  });

  it('leave the files those of what they were laid from', () => {
    const { engine, at } = setUp();
    const before = [0, 1, 2].map((picture) => engine.svg(picture, 1).svg);
    engine.look(at(0.5), new Map([[0, flat(100)], [1, flat(200, 40, 40)]])); // prettier-ignore
    expect([0, 1, 2].map((picture) => engine.svg(picture, 1).svg)).toEqual(before);
  });
});
