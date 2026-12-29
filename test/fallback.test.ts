/**
 * What happens when WebGL goes wrong: which renderer ends up drawing, on which canvas, what, and that every request is
 * still answered. The renderers, canvases and timer here are stand-ins, so that each fault can be put exactly where it
 * is wanted and no test waits. That the real ones behave as these do is held by smoke/.
 */
import { describe, expect, it, vi } from 'vitest';
import { greyPicture } from '../src/core/image';
import type { Scene } from '../src/core/mosaic';
import { usual } from '../src/core/movement';
import { DEFAULTS, settle } from '../src/core/settings';
import { createEngine, LOST_WAIT, type Engine, type Kind, type Opened } from '../src/draw/engine';
import { LostContext, type Renderer, type Surface, type View } from '../src/draw/renderer';
import { createHandler } from '../src/page/handle';
import type { FromWorker } from '../src/page/messages';

/** Set to have the core fail as it lays a scene out, which is not the renderer's fault. */
const layout = vi.hoisted(() => ({ broken: false }));
vi.mock('../src/core/mosaic', async (actual) => {
  const real = await actual<typeof import('../src/core/mosaic')>();
  return {
    ...real,
    layMosaic: (...args: Parameters<typeof real.layMosaic>) => {
      if (layout.broken) throw new Error('layout broke');
      return real.layMosaic(...args);
    },
  };
});

type Step = 'construct' | 'show' | 'move' | 'look';

class Canvas {
  readonly listeners = new Map<string, (event: Event) => void>();
  width = 1;
  height = 1;
  prevented = 0;
  /** As a real one, it cannot be 2D once it has been WebGL. */
  webgl = false;
  constructor(readonly name: string) {}
  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, listener);
  }
  removeEventListener(type: string, listener: (event: Event) => void) {
    if (this.listeners.get(type) === listener) this.listeners.delete(type);
  }
  fire(type: 'webglcontextlost' | 'webglcontextrestored') {
    this.listeners.get(type)?.({ preventDefault: () => this.prevented++ } as unknown as Event);
  }
}

interface Made {
  kind: Kind;
  on: string;
  shown: Scene | undefined;
  /** The tiles last put on it, whether with a scene or moved, and how often a scene was shown. */
  tiles: Scene['tiles'];
  shows: number;
  view: View | undefined;
  disposed: boolean;
}

function rig() {
  const made: Made[] = [];
  /** What is to throw next, by kind and step: taken once. */
  const faults = new Map<string, Error>();
  const trip = (kind: Kind, step: Step) => {
    const fault = faults.get(`${kind} ${step}`);
    if (!fault) return;
    faults.delete(`${kind} ${step}`);
    throw fault;
  };
  const make = (kind: Kind, surface: Surface): Renderer => {
    const canvas = surface as unknown as Canvas;
    if (kind === 'webgl') canvas.webgl = true;
    else if (canvas.webgl) throw new Error('This canvas has been WebGL.');
    trip(kind, 'construct');
    const one: Made = { kind, on: (surface as unknown as Canvas).name, shown: undefined, tiles: [], shows: 0, view: undefined, disposed: false }; // prettier-ignore
    made.push(one);
    return {
      show(scene) {
        trip(kind, 'show');
        one.shown = scene;
        one.tiles = scene.tiles;
        one.shows++;
      },
      move(tiles) {
        trip(kind, 'move');
        one.tiles = [...tiles];
      },
      look(view) {
        trip(kind, 'look');
        one.view = view;
      },
      dispose: () => {
        one.disposed = true;
      },
      lose: kind === 'webgl' ? () => () => first.fire('webglcontextrestored') : undefined,
    };
  };
  const timers: { task: () => void; ms: number; live: boolean }[] = [];
  const later = (task: () => void, ms: number) => {
    const timer = { task, ms, live: true };
    timers.push(timer);
    return () => {
      timer.live = false;
    };
  };
  const elapse = () =>
    timers
      .filter((t) => t.live)
      .forEach((t) => {
        t.live = false;
        t.task();
      });
  const first = new Canvas('first');
  const second = new Canvas('second');
  return { made, faults, make, later, timers, elapse, first, second };
}

const view = (scale: number): View => ({ width: 100, height: 100, scale, x: 0, y: 0 });
const settings = (seed: number) => settle({ ...DEFAULTS, shape: 'square', across: 6, seed });

function engineOn(r: ReturnType<typeof rig>, force?: Kind) {
  const said: [Kind, boolean][] = [];
  const spent: string[] = [];
  const engine = createEngine(r.first as unknown as Surface, force, {
    make: r.make,
    later: r.later,
    drawing: (kind, lost) => said.push([kind, lost]),
    spent: (reason) => spent.push(reason),
  });
  engine.picture(greyPicture(48, 32));
  const give = () => engine.canvas(r.second as unknown as Surface);
  return { engine, said, spent, give };
}

/** What is drawing now: the last renderer made, which must be the only one not put away. */
function drawing(r: ReturnType<typeof rig>): Made {
  const live = r.made.filter((one) => !one.disposed);
  expect(live).toHaveLength(1);
  return live[0]!;
}

describe('WebGL that fails', () => {
  const cases: [string, Step, 'before' | 'after'][] = [
    ['as it is made, before there is a scene', 'construct', 'before'],
    ['as the first scene is shown', 'show', 'before'],
    ['as the first scene is looked at', 'look', 'before'],
    ['as a later scene is shown', 'show', 'after'],
    ['as a later view is looked at', 'look', 'after'],
  ];
  for (const [name, step, when] of cases) {
    it(`${name}, ends in 2D on a new canvas with the newest scene and view`, () => {
      const r = rig();
      const fault = () => r.faults.set(`webgl ${step}`, new Error('put there'));
      if (when === 'before') fault();
      const { engine, spent, said, give } = engineOn(r);
      engine.show(settings(1), view(1));
      if (when === 'after') {
        fault();
        if (step === 'show') engine.show(settings(2), view(2));
        else engine.look(view(2));
      }
      expect(r.faults.size).toBe(0);
      expect(spent).toEqual(['put there']);
      // While the new canvas is on its way, what is wanted is kept.
      engine.show(settings(3), view(3));
      engine.look(view(4));
      give();
      const now = drawing(r);
      expect([now.kind, now.on, now.view!.scale]).toEqual(['canvas', 'second', 4]);
      expect(engine.svg().svg).toContain('<svg');
      expect(now.shown).toBeDefined();
      expect(said.at(-1)).toEqual(['canvas', false]);
      expect(engine.kind).toBe('canvas');
      expect(r.first.listeners.size).toBe(0);
      expect(r.timers.filter((t) => t.live)).toEqual([]);
    });
  }

  it('shows the scene laid last on the new canvas', () => {
    const r = rig();
    const { engine, give } = engineOn(r);
    engine.show(settings(1), view(1));
    const old = drawing(r).shown;
    r.faults.set('webgl show', new Error('put there'));
    engine.show(settings(2), view(2));
    give();
    expect(drawing(r).shown).toBeDefined();
    expect(drawing(r).shown).not.toEqual(old);
  });

  it('takes a second new canvas for nothing, having swapped once', () => {
    const r = rig();
    const { engine, spent, give } = engineOn(r);
    r.faults.set('webgl show', new Error('put there'));
    engine.show(settings(1), view(1));
    give();
    give();
    expect(r.made.filter((one) => one.kind === 'canvas')).toHaveLength(1);
    // Nothing after the swap asks for another: what goes wrong in 2D is for whoever called to say.
    r.faults.set('canvas show', new Error('2D broke'));
    expect(() => engine.show(settings(2), view(2))).toThrow('2D broke');
    expect(spent).toHaveLength(1);
  });

  it('says what was wrong with WebGL where 2D fails too', () => {
    const r = rig();
    const { engine, give } = engineOn(r);
    r.faults.set('webgl look', new Error('WebGL broke'));
    engine.show(settings(1), view(1));
    r.faults.set('canvas construct', new Error('2D broke'));
    expect(give).toThrow('WebGL broke');
  });

  it('is not blamed for a fault in laying out the scene', () => {
    const r = rig();
    const { engine, spent } = engineOn(r);
    engine.show(settings(1), view(1));
    layout.broken = true;
    expect(() => engine.show(settings(2), view(1))).toThrow('layout broke');
    layout.broken = false;
    expect(spent).toEqual([]);
    expect(drawing(r).kind).toBe('webgl');
  });
});

describe('a lost context', () => {
  const started = () => {
    const r = rig();
    const made = engineOn(r);
    made.engine.show(settings(1), view(1));
    return { r, ...made };
  };

  it('is asked to be given back, and draws nothing until it is, then the newest of all', () => {
    const { r, engine, said, spent } = started();
    const old = drawing(r);
    r.first.fire('webglcontextlost');
    expect(r.first.prevented).toBe(1);
    expect(old.disposed).toBe(true);
    expect(said.at(-1)).toEqual(['webgl', true]);
    expect(r.timers.filter((t) => t.live).map((t) => t.ms)).toEqual([LOST_WAIT]);
    expect(LOST_WAIT).toBe(2000);
    expect(engine.show(settings(2), view(2))).toEqual({ tiles: expect.any(Number) as number });
    engine.look(view(3));
    expect(engine.svg().svg).toContain('<svg');
    expect(r.made).toHaveLength(1);
    r.first.fire('webglcontextrestored');
    const now = drawing(r);
    expect([now.kind, now.on, now.view!.scale]).toEqual(['webgl', 'first', 3]);
    expect(now.shown).toBeDefined();
    expect(now.shown).not.toEqual(old.shown);
    expect(said.at(-1)).toEqual(['webgl', false]);
    expect(r.timers.filter((t) => t.live)).toEqual([]);
    expect(spent).toEqual([]);
  });

  it('and not given back in time is a canvas spent, and a late return is ignored', () => {
    const { r, engine, spent, give } = started();
    r.first.fire('webglcontextlost');
    engine.look(view(5));
    r.elapse();
    expect(spent).toHaveLength(1);
    expect(r.first.listeners.size).toBe(0);
    r.first.fire('webglcontextrestored');
    give();
    r.first.fire('webglcontextrestored');
    const now = drawing(r);
    expect([now.kind, now.on, now.view!.scale]).toEqual(['canvas', 'second', 5]);
    expect(r.made).toHaveLength(2);
  });

  it('before the first renderer is made is waited for, not given up', () => {
    const r = rig();
    r.faults.set('webgl construct', new LostContext());
    const { engine, spent, said } = engineOn(r);
    engine.show(settings(1), view(2));
    expect([spent, said]).toEqual([[], [['webgl', true]]]);
    r.first.fire('webglcontextrestored');
    expect([drawing(r).kind, drawing(r).view!.scale]).toEqual(['webgl', 2]);
  });

  it('can be lost twice', () => {
    const { r, spent } = started();
    for (let i = 0; i < 2; i++) {
      r.first.fire('webglcontextlost');
      r.first.fire('webglcontextrestored');
    }
    expect(r.made).toHaveLength(3);
    expect(drawing(r).kind).toBe('webgl');
    r.elapse();
    expect(spent).toEqual([]);
  });

  it('that is lost again as it is remade is waited for again', () => {
    const { r, spent } = started();
    r.first.fire('webglcontextlost');
    r.faults.set('webgl construct', new LostContext());
    r.first.fire('webglcontextrestored');
    expect(spent).toEqual([]);
    expect(r.timers.filter((t) => t.live)).toHaveLength(1);
    r.first.fire('webglcontextrestored');
    expect(drawing(r).kind).toBe('webgl');
  });

  it('that will not be remade ends in 2D', () => {
    const { r, spent, give } = started();
    r.first.fire('webglcontextlost');
    r.faults.set('webgl construct', new Error('still broken'));
    r.first.fire('webglcontextrestored');
    expect(spent).toEqual(['still broken']);
    give();
    expect(drawing(r).kind).toBe('canvas');
  });

  it('is lost when told to be, and given back when told to be', () => {
    const { r, engine } = started();
    const done: boolean[] = [];
    engine.loseContext(50, (happened) => done.push(happened));
    expect(done).toEqual([]);
    r.first.fire('webglcontextlost');
    expect(done).toEqual([true]);
    expect(r.timers.filter((t) => t.live).map((t) => t.ms)).toEqual([LOST_WAIT, 50]);
    engine.loseContext(undefined, (happened) => done.push(happened));
    expect(done).toEqual([true, false]);
  });

  it('forgets the return it was told of once the canvas is spent', () => {
    const { r, engine } = started();
    engine.loseContext(5000, () => {});
    r.first.fire('webglcontextlost');
    r.timers[0]!.task();
    expect(r.timers.slice(1).filter((t) => t.live)).toEqual([]);
  });
});

describe('the worker’s messages', () => {
  const start = () => {
    const r = rig();
    const posted: FromWorker[] = [];
    const handle = createHandler((message) => posted.push(message), { make: r.make, later: r.later });
    handle({ type: 'start', canvas: r.first as unknown as OffscreenCanvas, force: undefined });
    handle({ type: 'picture', picture: greyPicture(48, 32) as never });
    const replies = () => posted.flatMap((m) => ('id' in m ? [`${m.id} ${m.type}`] : []));
    const of = (type: FromWorker['type']) => posted.filter((m) => m.type === type);
    return { r, handle, posted, replies, of };
  };
  const all = (handle: ReturnType<typeof start>['handle'], from: number) => {
    handle({ id: from, type: 'show', settings: settings(from), view: view(1) });
    handle({ id: from + 1, type: 'look', view: view(2) });
    handle({ id: from + 2, type: 'svg', picture: 0 });
    handle({ id: from + 3, type: 'size', picture: 0 });
  };
  const answers = (from: number) => [`${from} shown`, `${from + 1} looked`, `${from + 2} svg`, `${from + 3} size`];

  it('answer each request once while the context is lost', () => {
    const { r, handle, replies, of } = start();
    r.first.fire('webglcontextlost');
    all(handle, 1);
    expect(replies()).toEqual(answers(1));
    expect(of('failed')).toEqual([]);
    expect(of('spent')).toEqual([]);
  });

  it('answer the request in which WebGL failed, once, and ask for a canvas', () => {
    const { r, handle, replies, of } = start();
    r.faults.set('webgl look', new Error('put there'));
    all(handle, 1);
    expect(replies()).toEqual(answers(1));
    expect(of('spent')).toEqual([{ type: 'spent', reason: 'put there' }]);
    expect(of('failed')).toEqual([]);
    handle({ type: 'canvas', canvas: r.second as unknown as OffscreenCanvas });
    expect(of('drawing').at(-1)).toEqual({ type: 'drawing', renderer: 'canvas', lost: false });
    expect(replies()).toEqual(answers(1));
  });

  it('say it failed where 2D fails too', () => {
    const { r, handle, of } = start();
    r.faults.set('webgl show', new Error('put there'));
    all(handle, 1);
    r.faults.set('canvas show', new Error('2D broke'));
    handle({ type: 'canvas', canvas: r.second as unknown as OffscreenCanvas });
    expect(of('failed')).toEqual([{ type: 'failed', message: 'put there' }]);
  });

  it('answer that the context was lost only once it is', () => {
    const { r, handle, replies } = start();
    handle({ id: 1, type: 'lose' });
    expect(replies()).toEqual([]);
    r.first.fire('webglcontextlost');
    expect(replies()).toEqual(['1 lose']);
  });
});

describe('one picture by itself', () => {
  const build = usual('sweep');
  const spot = { x: 0.5, y: 0.5 };
  const kept = (r: ReturnType<typeof rig>) => JSON.stringify(drawing(r).tiles);

  it('comes from nothing and goes to it, and stands again as it stood', () => {
    const r = rig();
    const { engine } = engineOn(r);
    const { tiles } = engine.show(settings(1), view(1));
    const before = kept(r);
    const at = (moment: number) => engine.look({ ...view(1), moment, paths: [], build });
    at(0.5);
    expect(kept(r)).not.toBe(before);
    at(1);
    expect(drawing(r).tiles).toEqual([]);
    // Though it is nothing that is on show, the mosaic is as many tiles as it is.
    expect(engine.show(settings(1), { ...view(1), moment: 1, paths: [], build })).toEqual({ tiles });
    at(1.5);
    expect(drawing(r).tiles.length).toBeGreaterThan(0);
    at(0);
    expect(kept(r)).toBe(before);
    expect(engine.finish(5)).toBe(1);
  });

  it('moves as it stands, is seen by the camera, and is itself again once neither is wanted', () => {
    const r = rig();
    const { engine } = engineOn(r);
    engine.show(settings(1), view(1));
    const before = kept(r);
    const idle = (phase: number) => ({ how: 'ripple' as const, much: 1, phase, spot });
    const seen = [0.1, 0.2].map((phase) => {
      engine.look({ ...view(1), stage: { idle: idle(phase) } });
      return kept(r);
    });
    expect(new Set([before, ...seen]).size).toBe(3);
    engine.look({ ...view(1), stage: { camera: { how: 'in', close: 4, spot, part: 1 } } });
    expect(kept(r)).toBe(before);
    expect(drawing(r).view).toMatchObject({ scale: 4, moving: true });
    engine.look(view(1));
    expect(drawing(r).view!.scale).toBe(1);
    expect(drawing(r).view!.moving).toBeUndefined();
    // Its lines are joined, so it keeps their size.
    engine.show({ ...settings(1), shape: 'truchet' }, view(1));
    const lines = kept(r);
    engine.look({ ...view(1), stage: { idle: idle(0.1) } });
    expect(kept(r)).toBe(lines);
  });

  it('is in a close-up still on a context given back, and on the canvas that takes over', () => {
    const r = rig();
    const { engine, give } = engineOn(r);
    const close = { ...view(1), moment: 0.5, paths: [], build, stage: { idle: { how: 'shimmer' as const, much: 1, phase: 0.3, spot }, camera: { how: 'back' as const, close: 4, spot, part: 0 } } }; // prettier-ignore
    engine.show(settings(1), close);
    const before = kept(r);
    r.first.fire('webglcontextlost');
    r.first.fire('webglcontextrestored');
    expect(kept(r)).toBe(before);
    expect(drawing(r).view!.scale).toBe(4);
    r.first.fire('webglcontextlost');
    r.elapse();
    give();
    expect(drawing(r).kind).toBe('canvas');
    expect(kept(r)).toBe(before);
    expect(drawing(r).view!.scale).toBe(4);
  });
});

describe('a picture that moves under its tiles', () => {
  const second = { width: 8, height: 8, data: Uint8ClampedArray.from({ length: 256 }, (_, i) => (i % 4 === 3 ? 255 : i)) }; // prettier-ignore
  const sight = (picture: number, close: number) => ({ picture, aim: { how: 'in' as const, close, spot: { x: 0, y: 0 }, part: 1 } }); // prettier-ignore
  const kept = (r: ReturnType<typeof rig>) => JSON.stringify(drawing(r).tiles.map(({ x, y, r, g, b }) => [x, y, r, g, b])); // prettier-ignore

  it('is seen closer in with its tiles where they are, and is itself again once it stops', () => {
    const r = rig();
    const { engine } = engineOn(r);
    engine.others([second]);
    engine.show(settings(1), view(1));
    while (!engine.finish(5));
    const paths = [usual('sweep')];
    const stills = [0, 1].map((moment) => (engine.look({ ...view(1), moment, paths, recolour: 1 }), kept(r)));
    const looks = [0, 1].map((picture) => {
      engine.look({ ...view(1), moment: picture, paths, recolour: 1, stage: { sights: [sight(picture, 4)] } });
      return kept(r);
    });
    expect(new Set([...stills, ...looks]).size).toBe(4);
    // The tiles are no larger for it.
    expect(drawing(r).view!.scale).toBe(1);
    engine.look({ ...view(1), moment: 0.5, paths, recolour: 1, stage: { sights: [sight(0, 4), sight(1, 2)] } });
    expect(looks).not.toContain(kept(r));
    for (const moment of [0, 1]) {
      engine.look({ ...view(1), moment, paths, recolour: 1 });
      expect(kept(r)).toBe(stills[moment]);
    }
    // The file is of the whole picture, whatever is on show.
    const file = engine.svg().svg;
    engine.look({ ...view(1), stage: { sights: [sight(0, 4)] } });
    expect(engine.svg().svg).toBe(file);
  });

  it('is laid afresh as the settings change, and a second is seen where it is cut', () => {
    const r = rig();
    const { engine } = engineOn(r);
    // Red in its middle, and blue to either side of that.
    const wide = { width: 60, height: 10, data: Uint8ClampedArray.from({ length: 2400 }, (_, i) => { const x = (i >> 2) % 60; return [x > 19 && x < 40 ? 255 : 0, 0, x > 19 && x < 40 ? 0 : 255, 255][i % 4]!; }) }; // prettier-ignore
    engine.others([wide]);
    const paths = [usual('sweep')];
    const look = { ...view(1), moment: 1, paths, recolour: 1, stage: { sights: [{ picture: 1, aim: { how: 'in' as const, close: 1.5, spot: { x: 0.5, y: 0.5 }, part: 1 } }] } }; // prettier-ignore
    const lookAt = (across: number) => {
      engine.show({ ...settings(1), across, variance: 0 }, look);
      while (!engine.finish(5));
      engine.look(look);
      return drawing(r).tiles;
    };
    const few = lookAt(8);
    expect(few.length).toBeGreaterThan(8);
    for (const { r: red, b: blue } of few) expect([red, blue]).toEqual([255, 0]);
    expect(lookAt(16).length).toBeGreaterThan(few.length * 3);
  });

  it('is read from the finer copy, where there is one, and laid from the other', () => {
    const r = rig();
    const { engine } = engineOn(r);
    const plain = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) };
    const fine = {
      width: 4,
      height: 4,
      data: Uint8ClampedArray.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 255 : 9)),
    };
    engine.picture({ ...plain, fine });
    engine.show({ ...settings(1), variance: 0 }, view(1));
    expect(drawing(r).tiles.every((tile) => tile.r === 255)).toBe(true);
    engine.look({ ...view(1), stage: { sights: [sight(0, 4)] } });
    expect(drawing(r).tiles.every((tile) => tile.r === 9)).toBe(true);
  });

  it('stays as it is where the picture lays out the shape', () => {
    const r = rig();
    const { engine } = engineOn(r);
    engine.show({ ...settings(1), shape: 'blocks' }, view(1));
    const before = kept(r);
    engine.look({ ...view(1), stage: { sights: [sight(0, 4)] } });
    expect(kept(r)).toBe(before);
  });

  it('is as it was on a context given back, and on the canvas that takes over', () => {
    const r = rig();
    const { engine, give } = engineOn(r);
    engine.show(settings(1), { ...view(1), stage: { sights: [sight(0, 3)] } });
    const before = kept(r);
    r.first.fire('webglcontextlost');
    r.first.fire('webglcontextrestored');
    expect(kept(r)).toBe(before);
    r.first.fire('webglcontextlost');
    r.elapse();
    give();
    expect(drawing(r).kind).toBe('canvas');
    expect(kept(r)).toBe(before);
  });
});

describe('a second picture', () => {
  const second = { width: 8, height: 8, data: Uint8ClampedArray.from({ length: 256 }, (_, i) => (i % 4 === 3 ? 255 : i)) }; // prettier-ignore
  const at = (moment: number, scale = 1) => ({ ...view(scale), moment, paths: [usual('scatter')] });
  const held = (r: ReturnType<typeof rig>) => {
    const all = engineOn(r);
    all.engine.others([second]);
    all.engine.show(settings(1), at(1));
    while (!all.engine.finish(5));
    return all;
  };
  const places = (tiles: Scene['tiles']) => tiles.map(({ x, y, r }) => `${Math.round(x)} ${Math.round(y)} ${r}`);

  it('is made from the tiles of the first, and the first comes back without its stamps being made again', () => {
    const r = rig();
    const { engine } = held(r);
    const now = drawing(r);
    const rebuilt = places(now.tiles);
    const { shows } = now;
    engine.look(at(0.5));
    engine.look(at(0));
    const first = places(now.tiles);
    expect(first).not.toEqual(rebuilt);
    expect(first.map((one) => one.split(' ')[2]).sort()).toEqual(rebuilt.map((one) => one.split(' ')[2]).sort());
    engine.look(at(1));
    expect(places(now.tiles)).toEqual(rebuilt);
    expect(now.shows).toBe(shows);
  });

  it('writes a file of each, the rebuilt one from the finished match', () => {
    const [r, other] = [rig(), rig()];
    const { engine } = held(r);
    const hasty = engineOn(other).engine;
    hasty.others([second]);
    hasty.show(settings(1), at(1));
    expect(hasty.svg(1).svg).toBe(engine.svg(1).svg);
    expect(engine.svg(0).svg).not.toBe(engine.svg(1).svg);
    // Written unasked for, what is on show is yet to be brought up to it.
    expect(hasty.finish(0)).toBe(1);
    expect(places(drawing(other).tiles)).toEqual(places(drawing(r).tiles));
  });

  it('is recoloured without its stamps or its match being made again, in the drawing and in the file', () => {
    const r = rig();
    const { engine } = held(r);
    const now = drawing(r);
    const [own, { shows }] = [places(now.tiles), now];
    const file = engine.svg(1).svg;
    engine.look({ ...at(1), recolour: 1 });
    const all = places(now.tiles);
    expect(all).not.toEqual(own);
    expect(now.shows).toBe(shows);
    expect(engine.svg(1).svg).toBe(file);
    const recoloured = engine.svg(1, 1).svg;
    expect(recoloured).not.toBe(file);
    expect(engine.svg(1, 1).svg).toBe(recoloured);
    engine.look({ ...at(0.5), recolour: 1 });
    const [half] = [places(now.tiles)];
    engine.look({ ...at(0.5), recolour: 0 });
    expect(places(now.tiles)).not.toEqual(half);
    engine.look(at(1));
    expect(places(now.tiles)).toEqual(own);
    expect(engine.svg(1).svg).toBe(file);
    expect(engine.svg(0, 1)).toEqual(engine.svg());
  });

  it('is sent again for a change to its path, and not for one to that of another or to the view', () => {
    const r = rig();
    const { engine } = held(r);
    const half = at(0.5);
    engine.look(half);
    const { tiles } = drawing(r);
    const before = places(tiles);
    engine.look({ ...half, paths: [usual('scatter'), usual('flip')], scale: 2 });
    expect(drawing(r).tiles).toBe(tiles);
    engine.look({ ...half, paths: [{ ...usual('scatter'), spread: 100, curve: 90 }] });
    expect(places(drawing(r).tiles)).not.toEqual(before);
    engine.look({ ...half, paths: [usual('flip')] });
    expect(drawing(r).tiles.some(({ tip }) => tip)).toBe(true);
    engine.look(half);
    expect(places(drawing(r).tiles)).toEqual(before);
  });

  it('is forgotten when it is taken away, and nothing is as if it had been', () => {
    const [r, plain] = [rig(), rig()];
    const { engine } = held(r);
    engine.others([]);
    engine.show(settings(1), at(1));
    const without = engineOn(plain).engine;
    without.show(settings(1), view(1));
    expect(drawing(r).tiles).toEqual(drawing(plain).tiles);
    expect(engine.svg(1)).toEqual(without.svg(0));
    expect(engine.finish(5)).toBe(1);
  });

  it('is at the same moment on a context given back, and on the canvas that takes over', () => {
    const r = rig();
    const { engine, give } = held(r);
    engine.look(at(0.4, 3));
    const before = places(drawing(r).tiles);
    r.first.fire('webglcontextlost');
    r.first.fire('webglcontextrestored');
    expect(places(drawing(r).tiles)).toEqual(before);
    r.faults.set('webgl move', new Error('put there'));
    engine.look(at(0.6, 3));
    give();
    engine.look(at(0.4, 3));
    const now = drawing(r);
    expect([now.kind, now.view!.scale]).toEqual(['canvas', 3]);
    expect(places(now.tiles)).toEqual(before);
  });

  it('brings what is on show up to the finished match, still or on its way', () => {
    const many = settle({ ...settings(1), across: 30 });
    for (const moment of [1, 0.5]) {
      const [r, other] = [rig(), rig()];
      const { engine } = engineOn(r);
      engine.others([second]);
      engine.show(many, at(moment));
      const before = places(drawing(r).tiles);
      while (engine.finish(5) < 1);
      const after = places(drawing(r).tiles);
      expect(after).not.toEqual(before);
      // One that is not looked at until the match is done has nothing old to be left with.
      const late = engineOn(other).engine;
      late.others([second]);
      late.show(many, at(0));
      while (late.finish(5) < 1);
      late.look(at(moment));
      expect(places(drawing(other).tiles)).toEqual(after);
    }
  });

  it('works on for no longer than it is given, and is asked again', () => {
    const r = rig();
    const { engine } = engineOn(r);
    engine.others([second]);
    engine.show(settle({ ...settings(1), across: 100 }), at(1));
    const started = performance.now();
    expect(engine.finish(5)).toBeLessThan(1);
    expect(performance.now() - started).toBeLessThan(400);
    while (engine.finish(40) < 1);
  });
});

describe('several pictures', () => {
  const like = (shade: (x: number, y: number) => number, name = 0) => ({
    width: 12,
    height: 8,
    data: Uint8ClampedArray.from({ length: 12 * 8 * 4 }, (_, i) =>
      i % 4 === 3 ? 255 : shade((i >> 2) % 12, Math.floor((i >> 2) / 12)) + name + (i % 4),
    ),
  });
  const PICTURES = [like((x) => x * 20), like((_, y) => y * 30), like((x, y) => (x * y * 40) % 250)];
  const at = (moment: number) => ({
    ...view(1),
    moment,
    paths: [usual('sweep'), usual('swirl'), usual('flip')],
    recolour: 1,
  });
  const many = settle({ ...settings(3), across: 14 });
  const all = (tiles: Scene['tiles']) => tiles.map(({ x, y, r, g, b, scale, tip }) => [x, y, r, g, b, scale, tip]);
  const holding = (pictures: readonly Opened[], r = rig()) => {
    const { engine } = engineOn(r);
    engine.others(pictures);
    engine.show(many, at(0));
    while (engine.finish(50) < 1);
    return { r, engine };
  };
  const seen = ({ r, engine }: ReturnType<typeof holding>, moment: number) => {
    engine.look(at(moment));
    return all(drawing(r).tiles);
  };

  it('are each as they would be were they the only one', () => {
    const together = holding(PICTURES);
    PICTURES.forEach((picture, i) => {
      const alone = holding([picture]);
      expect(seen(together, i + 1)).toEqual(seen(alone, 1));
      expect(together.engine.svg(i + 1, 1)).toEqual(alone.engine.svg(1, 1));
      expect(together.engine.svg(i + 1, 0)).toEqual(alone.engine.svg(1, 0));
    });
    expect(together.engine.svg(9)).toEqual(together.engine.svg(0));
  });

  it('are gone through one after another, and home with the motion of the last', () => {
    const { r, engine } = holding(PICTURES);
    const scenes = [0, 1, 2, 3].map((moment) => seen({ r, engine }, moment));
    expect(new Set(scenes.map((one) => JSON.stringify(one))).size).toBe(4);
    for (const moment of [0.5, 1.5, 2.5, 3.5]) {
      const now = JSON.stringify(seen({ r, engine }, moment));
      for (const scene of scenes) expect(now).not.toBe(JSON.stringify(scene));
    }
    const alone = holding([PICTURES[2]!]);
    alone.engine.look({ ...at(1.25), paths: [usual('flip')] });
    expect(seen({ r, engine }, 3.25)).toEqual(all(drawing(alone.r).tiles));
    expect(seen({ r, engine }, 4)).toEqual(scenes[0]);
    // The stamps of all of them were made once.
    expect(drawing(r).shows).toBe(2);
  });

  it('are not matched again as others come, go and change places', () => {
    const { r, engine } = holding(PICTURES);
    const third = engine.svg(3, 1).svg;
    engine.others([PICTURES[2]!, PICTURES[0]!]);
    engine.show(many, at(1));
    // Nothing is left to be done, though there is no time to do it in.
    expect(engine.finish(0)).toBe(1);
    expect(engine.svg(1, 1).svg).toBe(third);
    const other = like((x, y) => x * 9 + y * 11, 3);
    engine.others([PICTURES[2]!, other, PICTURES[0]!]);
    engine.show(many, at(1));
    expect(engine.finish(0, 1)).toBe(1);
    expect(engine.finish(0, 3)).toBe(1);
    expect(seen({ r, engine }, 1)).toEqual(seen(holding([PICTURES[2]!]), 1));
    // But for other settings all of them are.
    engine.show(settle({ ...many, across: 100 }), at(0));
    expect(engine.finish(0, 1)).toBeLessThan(1);
  });

  it('are cropped or whole each for itself, and only the one that changes is matched again', () => {
    const wide = { width: 24, height: 8, data: Uint8ClampedArray.from({ length: 24 * 8 * 4 }, (_, i) => (i % 4 === 3 ? 255 : ((i >> 2) % 24) * 10)) }; // prettier-ignore
    const whole = { ...wide, proportions: 'whole' as const };
    const { r, engine } = holding([PICTURES[0]!, wide]);
    const [first, cropped] = [engine.svg(1, 1).svg, engine.svg(2, 1).svg];
    engine.others([PICTURES[0]!, whole]);
    engine.show(settle({ ...many, across: 14 }), at(2));
    expect(engine.finish(0, 1)).toBe(1);
    while (engine.finish(50) < 1);
    expect(engine.svg(1, 1).svg).toBe(first);
    expect(engine.svg(2, 1).svg).not.toBe(cropped);
    expect(seen({ r, engine }, 2)).toEqual(seen(holding([whole]), 1));
    engine.others([PICTURES[0]!, wide]);
    engine.show(many, at(2));
    while (engine.finish(50) < 1);
    expect(engine.svg(2, 1).svg).toBe(cropped);
  });

  it('are whole as they move too', () => {
    const flat = (r: number) => [r, r, r, 255];
    // White with a black edge, so that all round it is black: cropped, there is none of that above it.
    const data = Uint8ClampedArray.from(
      Array.from({ length: 48 * 8 }, (_, i) => flat((i % 48) % 47 && Math.floor(i / 48) % 7 ? 250 : 0)).flat(),
    );
    const { r, engine } = holding([{ width: 48, height: 8, data, proportions: 'whole' }]);
    const aim = { how: 'in', close: 1.5, spot: { x: 0.5, y: 0.5 }, part: 1 } as const;
    engine.look({ ...at(1), stage: { sights: [{ picture: 1, aim }] } });
    const { tiles } = drawing(r);
    const heights = tiles.map(({ y }) => y);
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    const round = tiles.filter(({ y }) => y < low + (high - low) * 0.15);
    expect(round.length).toBeGreaterThan(5);
    for (const { r: red } of round) expect(red).toBeLessThan(60);
    expect(Math.max(...tiles.map(({ r: red }) => red))).toBeGreaterThan(150);
  });

  describe('shown sharp', () => {
    const big = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }); // prettier-ignore
    const stage = (picture: number, part = 1, more: object = {}) => ({ sharp: [0, 1, 2], over: { picture, part }, ...more }); // prettier-ignore
    const wide = { ...big(24, 8), fine: big(48, 16) };
    const look = (engine: Engine, picture: number, part = 1, more: object = {}) =>
      engine.look({ ...at(picture), stage: stage(picture, part, more) });

    it('are laid where their tiles have them, from the finer copy, over the background', () => {
      const { r, engine } = holding([wide, { ...wide, proportions: 'whole' }]);
      look(engine, 0, 0.25);
      const first = drawing(r).view!.over!;
      expect(first.part).toBe(0.25);
      expect(first.sheet).toMatchObject({
        left: 0,
        top: 0,
        width: 48,
        height: 32,
        background: drawing(r).shown!.background,
      });
      expect([first.sheet.image.width, first.sheet.round]).toEqual([48, undefined]);
      look(engine, 1);
      // Its middle: as tall as it is, and half as wide.
      expect(drawing(r).view!.over!.sheet).toMatchObject({ left: 12, top: 0, width: 24, height: 16, image: wide.fine });
      expect(drawing(r).view!.over!.sheet.round).toBeUndefined();
      look(engine, 2);
      expect(drawing(r).view!.over!.sheet).toMatchObject({ left: 0, top: -8, width: 48, height: 32, round: { r: 255, g: 255, b: 255, a: 1 } }); // prettier-ignore
    });

    it('are made once, before they are wanted, and let go of when they are not', () => {
      const { r, engine } = holding([wide, PICTURES[1]!]);
      engine.look({ ...at(0), stage: { sharp: [0, 1, 2] } });
      const { over, sheets } = drawing(r).view!;
      expect(over).toBeUndefined();
      expect(sheets).toHaveLength(3);
      for (const picture of [0, 1, 2, 1]) {
        look(engine, picture, 0.5);
        expect(drawing(r).view!.over!.sheet).toBe(sheets![picture]);
        expect(drawing(r).view!.sheets).toEqual(sheets);
      }
      // On a context given back too.
      r.first.fire('webglcontextlost');
      r.first.fire('webglcontextrestored');
      expect(drawing(r).view!.over!.sheet).toBe(sheets![1]);
      engine.look(at(0));
      expect(drawing(r).view!.sheets ?? []).toEqual([]);
      // One in other proportions is another, and so is each on another background.
      engine.others([{ ...wide, proportions: 'whole' }, PICTURES[1]!]);
      engine.show(many, { ...at(1), stage: stage(1) });
      const now = drawing(r).view!.sheets!;
      expect(now[1]).not.toBe(sheets![1]);
      expect(now[2]).toBe(sheets![2]);
      engine.show(settle({ ...many, background: 'white' }), { ...at(1), stage: stage(1) });
      expect(drawing(r).view!.over!.sheet).toMatchObject({ background: '#ffffff' });
    });

    it('are seen through the window that their tiles are', () => {
      const { r, engine } = holding([wide]);
      const aim = { how: 'in', close: 4, spot: { x: 0.2, y: 0.5 }, part: 1 } as const;
      look(engine, 1, 1, { sights: [{ picture: 1, aim }] });
      expect(drawing(r).view!.over!.window.nearer).toBe(4);
      expect(drawing(r).view!.over!.window.x).toBeLessThan(0.3);
      look(engine, 1);
      expect(drawing(r).view!.over!.window.nearer).toBe(1);
      // A camera that goes closer on the tiles takes it along as part of the mosaic.
      const camera = { how: 'in', close: 4, spot: { x: 0.2, y: 0.5 }, part: 1 } as const;
      look(engine, 1, 1, { camera });
      expect(drawing(r).view!).toMatchObject({ scale: 4, over: { window: { nearer: 1 } } });
    });

    it('are still tiles in the file, and gone with their picture', () => {
      const { r, engine } = holding([wide]);
      const file = engine.svg(1, 1).svg;
      look(engine, 1);
      expect(engine.svg(1, 1).svg).toBe(file);
      engine.others([]);
      engine.show(many, { ...at(1), stage: stage(1) });
      expect(drawing(r).view!.over).toBeUndefined();
      expect(drawing(r).view!.sheets).toHaveLength(1);
    });
  });

  it('say how much has been matched, of one or of all', () => {
    const { engine } = engineOn(rig());
    engine.others(PICTURES);
    engine.show(settle({ ...many, across: 60 }), at(0));
    let before = 0;
    for (let part = 0; part < 1;) {
      part = engine.finish(1);
      expect(part).toBeGreaterThanOrEqual(before);
      before = part;
    }
    expect(before).toBe(1);
  });

  it('are the same whichever of them are clear, in part or all through', () => {
    const clear = (part: number) => {
      const image = like((x) => x * 20);
      const data = image.data.map((v, i) => (i % 4 === 3 && (i >> 2) % 12 < 12 * part ? 0 : v));
      return { ...image, data };
    };
    const held = holding([clear(0.5), clear(1), PICTURES[1]!]);
    for (let moment = 0; moment < 4; moment += 0.125) seen(held, moment);
    expect(seen(held, 2)).toEqual([]);
    expect(seen(held, 2.5).length).toBeGreaterThan(0);
    expect(seen(held, 3)).toEqual(seen(holding([PICTURES[1]!]), 1));
  });

  it('are kept by the worker by their numbers, however they are sent', () => {
    const posted: FromWorker[] = [];
    const r = rig();
    const handle = createHandler((message) => posted.push(message), { make: r.make, later: r.later });
    handle({ type: 'start', canvas: r.first as unknown as OffscreenCanvas, force: undefined });
    handle({ type: 'picture', picture: greyPicture(48, 32) as never });
    const files = (numbers: number[], fresh: [number, (typeof PICTURES)[0]][], whole: number[] = []) => {
      handle({ type: 'others', numbers, fresh: new Map(fresh), whole });
      handle({ id: 1, type: 'show', settings: many, view: at(0) });
      return numbers.map((_, i) => {
        handle({ id: 2, type: 'svg', picture: i + 1, recolour: 1 });
        return (posted.at(-1) as unknown as { svg: string }).svg;
      });
    };
    const [a, b] = files([4, 7], [[4, PICTURES[0]!], [7, PICTURES[1]!]]); // prettier-ignore
    expect(files([7, 9, 4], [[9, PICTURES[2]!]])).toEqual([b, holding([PICTURES[2]!]).engine.svg(1, 1).svg, a]);
    const tall = { width: 8, height: 40, data: Uint8ClampedArray.from({ length: 8 * 40 * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor((i >> 2) / 8) * 6)) }; // prettier-ignore
    // Neither has the first's proportions, so either would show it were it whole.
    const wide = { ...tall, width: 40, height: 8 };
    const [cut, still] = files([5, 6], [[5, tall], [6, wide]]); // prettier-ignore
    const [all, same] = files([5, 6], [], [5]);
    expect(all).toBe(holding([{ ...tall, proportions: 'whole' }]).engine.svg(1, 1).svg);
    expect(all).not.toBe(cut);
    expect(same).toBe(still);
    expect(files([5, 6], [], [6])[1]).not.toBe(still);
    expect(files([5, 6], [])).toEqual([cut, still]);

    // Only the one that changes is matched again: this many take longer than it works for at a time.
    const large = settle({ ...many, across: 100 });
    const finish = (picture: number) => {
      handle({ id: 3, type: 'finish', picture });
      return (posted.at(-1) as unknown as { done: number }).done;
    };
    const show = (whole: number[]) => {
      handle({ type: 'others', numbers: [5, 6], fresh: new Map(), whole });
      handle({ id: 1, type: 'show', settings: large, view: at(0) });
    };
    show([6]);
    for (const picture of [1, 2]) while (finish(picture) < 1);
    show([5, 6]);
    expect(finish(2)).toBe(1);
    expect(finish(1)).toBeLessThan(1);
    expect(files([6], [])).toHaveLength(1);
    expect(posted.filter(({ type }) => type === 'failed')).toEqual([]);
  });
});
