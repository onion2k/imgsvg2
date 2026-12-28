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
import { createEngine, LOST_WAIT, type Kind } from '../src/draw/engine';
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
    handle({ id: from + 2, type: 'svg', rebuilt: false });
    handle({ id: from + 3, type: 'size', rebuilt: false });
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

describe('a second picture', () => {
  const second = { width: 8, height: 8, data: Uint8ClampedArray.from({ length: 256 }, (_, i) => (i % 4 === 3 ? 255 : i)) }; // prettier-ignore
  const at = (moment: number, scale = 1) => ({ ...view(scale), moment, motion: usual('scatter') });
  const held = (r: ReturnType<typeof rig>) => {
    const all = engineOn(r);
    all.engine.second(second);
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
    hasty.second(second);
    hasty.show(settings(1), at(1));
    expect(hasty.svg(true).svg).toBe(engine.svg(true).svg);
    expect(engine.svg(false).svg).not.toBe(engine.svg(true).svg);
    // Written unasked for, what is on show is yet to be brought up to it.
    expect(hasty.finish(0)).toBe(true);
    expect(places(drawing(other).tiles)).toEqual(places(drawing(r).tiles));
  });

  it('is recoloured without its stamps or its match being made again, in the drawing and in the file', () => {
    const r = rig();
    const { engine } = held(r);
    const now = drawing(r);
    const [own, { shows }] = [places(now.tiles), now];
    const file = engine.svg(true).svg;
    engine.look({ ...at(1), recolour: 1 });
    const all = places(now.tiles);
    expect(all).not.toEqual(own);
    expect(now.shows).toBe(shows);
    expect(engine.svg(true).svg).toBe(file);
    const recoloured = engine.svg(true, 1).svg;
    expect(recoloured).not.toBe(file);
    expect(engine.svg(true, 1).svg).toBe(recoloured);
    engine.look({ ...at(0.5), recolour: 1 });
    const [half] = [places(now.tiles)];
    engine.look({ ...at(0.5), recolour: 0 });
    expect(places(now.tiles)).not.toEqual(half);
    engine.look(at(1));
    expect(places(now.tiles)).toEqual(own);
    expect(engine.svg(true).svg).toBe(file);
    expect(engine.svg(false, 1)).toEqual(engine.svg());
  });

  it('is sent again for a change to the paths, and not for one to how long they take', () => {
    const r = rig();
    const { engine } = held(r);
    const half = at(0.5);
    engine.look(half);
    const { tiles } = drawing(r);
    const before = places(tiles);
    const motion = usual('scatter');
    engine.look({ ...half, motion: { ...motion, duration: 9, pause: 0 } });
    expect(drawing(r).tiles).toBe(tiles);
    engine.look({ ...half, motion: { ...motion, spread: 100, curve: 90 } });
    expect(places(drawing(r).tiles)).not.toEqual(before);
    engine.look({ ...half, motion: usual('flip') });
    expect(drawing(r).tiles.some(({ tip }) => tip)).toBe(true);
    engine.look(half);
    expect(places(drawing(r).tiles)).toEqual(before);
  });

  it('is forgotten when it is taken away, and nothing is as if it had been', () => {
    const [r, plain] = [rig(), rig()];
    const { engine } = held(r);
    engine.second(undefined);
    engine.show(settings(1), at(1));
    const without = engineOn(plain).engine;
    without.show(settings(1), view(1));
    expect(drawing(r).tiles).toEqual(drawing(plain).tiles);
    expect(engine.svg(true)).toEqual(without.svg(false));
    expect(engine.finish(5)).toBe(true);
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
      engine.second(second);
      engine.show(many, at(moment));
      const before = places(drawing(r).tiles);
      while (!engine.finish(5));
      const after = places(drawing(r).tiles);
      expect(after).not.toEqual(before);
      // One that is not looked at until the match is done has nothing old to be left with.
      const late = engineOn(other).engine;
      late.second(second);
      late.show(many, at(0));
      while (!late.finish(5));
      late.look(at(moment));
      expect(places(drawing(other).tiles)).toEqual(after);
    }
  });

  it('works on for no longer than it is given, and is asked again', () => {
    const r = rig();
    const { engine } = engineOn(r);
    engine.second(second);
    engine.show(settle({ ...settings(1), across: 100 }), at(1));
    const started = performance.now();
    expect(engine.finish(5)).toBe(false);
    expect(performance.now() - started).toBeLessThan(400);
    while (!engine.finish(40));
  });
});
