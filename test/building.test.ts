/** A picture coming from nothing, and going to nothing again. */
import { describe, expect, it } from 'vitest';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { building } from '../src/core/building';
import { MOTION_LIMITS, MOVEMENTS, usual, WAYS, type MovementId, type Path, type WayId } from '../src/core/movement';
import { settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS } from '../src/core/shapes';
import type { Stamp } from '../src/core/stamp';
import { bright, partClear, ring } from './pictures';

const KINDS = Object.keys(MOVEMENTS) as MovementId[];
const plain = (tiles: readonly DrawnTile[]) => tiles.map((tile) => ({ ...tile }));
const known = new Map<string, Scene>();
/** Laid once for all that are the same, as nothing may change a scene. */
function laid(some: Partial<Settings> = {}, image = bright()): Scene {
  const word = `${JSON.stringify(some)} ${Array.from(image.data).join('')}`;
  const scene = known.get(word) ?? layMosaic(image, settle({ across: 14, ...some }));
  known.set(word, scene);
  return scene;
}

/** How far a stamp goes from its centre. A letter is no wider than it is tall, but for a few. */
function reachOf(stamp: Stamp): number {
  if (stamp.kind === 'text') return stamp.size * 0.8;
  const { x, y, width, height } = stamp.box;
  return Math.hypot(Math.max(-x, x + width), Math.max(-y, y + height));
}

/** Whether there is anything at all to be seen of a tile. */
function shows({ width, height, stamps }: Scene, { x, y, scale, stamp, a, tip }: DrawnTile): boolean {
  const reach = reachOf(stamps[stamp]!) * scale;
  const open = tip ? 1 - (tip.x ** 2 + tip.y ** 2) : 1;
  if (a < 0.01 || reach < 0.02 || open < 0.01) return false;
  return x + reach > 0 && y + reach > 0 && x - reach < width && y - reach < height;
}

/** Each movement as it is, and with everything that can be said of it at one limit and at the other. */
const PATHS: [string, Path][] = KINDS.flatMap((kind) => {
  const of = (end: 'min' | 'max'): Path => ({
    ...usual(kind),
    spread: MOTION_LIMITS.spread[end],
    curve: MOTION_LIMITS.curve[end],
    spin: MOTION_LIMITS.spin[end],
  });
  return [
    [kind, usual(kind)],
    [`${kind}, least`, of('min')],
    [`${kind}, most`, of('max')],
  ] as [string, Path][];
});

describe.each(PATHS)('%s', (_, path) => {
  it.each(SHAPE_IDS)('comes from nothing to exactly the picture, and goes from it to nothing: %s', (shape) => {
    const scene = laid({ shape });
    const [comes, goes] = [building(scene, path, false, 1), building(scene, path, true, 1)];
    expect(comes(1)).toEqual(scene.tiles);
    expect(goes(0)).toEqual(scene.tiles);
    expect(comes(0)).toEqual([]);
    expect(goes(1)).toEqual([]);
    // Not taken away in sight, nor put there.
    for (const tiles of [comes(1e-7), goes(1 - 1e-7)]) expect(tiles.filter((tile) => shows(scene, tile))).toEqual([]);
    // Nor any one of them at any time: whatever is not there at a moment was out of sight just before.
    for (const part of [0.2, 0.5, 0.8]) {
      expect(comes(part).length).toBeLessThanOrEqual(scene.tiles.length);
      expect(comes(part).length + goes(part).length).toBeGreaterThan(0);
    }
  });

  it.each(['hex', 'spiral', 'words'] as const)('has no tile jump on the way: %s', (shape) => {
    // Each its own colour, to follow it by.
    const whole = laid({ shape, variance: 0 });
    const tiles = whole.tiles.map((tile, i) => ({ ...tile, r: i % 256, g: i >> 8, b: 0 }));
    const scene = { ...whole, tiles };
    const far = Math.hypot(scene.width, scene.height);
    const STEP = 1 / 4000;
    for (const leaving of [false, true]) {
      const at = building(scene, path, leaving, 1);
      const byColour = (part: number) => new Map(plain(at(part)).map((tile) => [tile.r + tile.g * 256, tile]));
      // Those that go quickest cross in a tenth of the time, and at their quickest at three times that.
      const quick = (far * 4 * 3 * STEP * 100) / path.spread;
      for (const start of [0, 0.05, 0.31, 0.5, 0.77, 0.95, 1 - 4 * STEP]) {
        let before = byColour(start);
        for (let i = 1; i <= 4; i++) {
          const now = byColour(start + i * STEP);
          for (const key of new Set([...before.keys(), ...now.keys()])) {
            const [was, is] = [before.get(key), now.get(key)];
            if (was && is) {
              expect(Math.hypot(was.x - is.x, was.y - is.y)).toBeLessThan(quick);
              expect(Math.abs(was.scale - is.scale)).toBeLessThan(0.1);
              expect(Math.abs(was.a - is.a)).toBeLessThan(0.1);
            } else {
              // It came or went between the two, so what there is of it is all but out of sight.
              const one = (was ?? is)!;
              const small = { ...one, scale: one.scale * (one.scale < 0.05 ? 0 : 0.97), a: one.a < 0.05 ? 0 : one.a };
              const tipped = one.tip && Math.hypot(one.tip.x, one.tip.y) > 0.8 ? { x: 1, y: 0 } : one.tip;
              expect(shows(scene, { ...small, tip: tipped }), `${key} at ${start} and ${i}`).toBe(false);
            }
          }
          before = now;
        }
      }
    }
  });
});

/** Each way, and how to say how far along it a place is. */
const ALONG: [WayId, (x: number, y: number) => number][] = [
  ['left', (x) => x],
  ['right', (x) => -x],
  ['top', (_, y) => y],
  ['bottom', (_, y) => -y],
  ['top-left', (x, y) => x + y],
  ['top-right', (x, y) => -x + y],
  ['bottom-left', (x, y) => x - y],
  ['bottom-right', (x, y) => -x - y],
  ['out', (x, y) => Math.hypot(x, y)],
  ['out-clockwise', (x, y) => Math.hypot(x, y)],
  ['in', (x, y) => -Math.hypot(x, y)],
  ['in-clockwise', (x, y) => -Math.hypot(x, y)],
];
const EVERY = ALONG.flatMap(([way, along]) =>
  KINDS.filter((kind) => way in WAYS[kind]).map((kind) => [kind, way, along] as const),
);

describe('the way it is told to', () => {
  const scene = laid({ shape: 'square', across: 20 }, ring());
  const { width, height, tiles } = scene;
  const place = ({ x, y }: DrawnTile) => `${x} ${y}`;

  it.each(EVERY)('goes first on the side it is named for, coming and going: %s, %s', (movement, way, along) => {
    const path = { ...usual(movement), way };
    const mean = (some: readonly DrawnTile[]) =>
      some.reduce((sum, { x, y }) => sum + along(x - width / 2, y - height / 2), 0) / some.length;
    for (const leaving of [false, true]) {
      // When some are in their places and some are not, which is sooner for those that go for longer.
      // A tile shows from when it sets off, and a wash has a wide edge.
      const at = movement === 'wash' ? 0.25 : movement === 'swirl' ? 0.65 : 0.5;
      const part = leaving ? 1 - at : at;
      const now = new Set(building(scene, path, leaving, 1)(part).map(place));
      const [there, not] = [tiles.filter((one) => now.has(place(one))), tiles.filter((one) => !now.has(place(one)))];
      // Those that turn where they are are in their places all the while they show.
      if (Math.min(there.length, not.length) < 10) throw new Error('Too few to tell.');
      const [first, last] = leaving ? [not, there] : [there, not];
      expect(mean(first)).toBeLessThan(mean(last));
    }
  });

  it.each(EVERY.filter(([kind]) => kind === 'sweep'))(
    'goes on across, and never back: %s, %s',
    (movement, way, along) => {
      const path = { ...usual(movement), way, curve: 0 };
      for (const leaving of [false, true]) {
        const at = building(scene, path, leaving, 1);
        const own = tiles.map((tile, i) => ({ ...tile, r: i % 256, g: i >> 8 }));
        const numbered = building({ ...scene, tiles: own }, path, leaving, 1);
        expect(at(0.5)).toHaveLength(numbered(0.5).length);
        const [before, after] = [0.5, 0.52].map(
          (part) => new Map(numbered(part).map(({ r, g, x, y }) => [r + g * 256, along(x, y)])),
        );
        let moved = 0;
        for (const [key, was] of before!) {
          const is = after!.get(key);
          if (is === undefined) continue;
          expect(is).toBeGreaterThanOrEqual(was - 1e-9);
          if (is > was) moved++;
        }
        expect(moved).toBeGreaterThan(5);
      }
    },
  );

  it.each([
    ['out', -1],
    ['out-clockwise', 1],
    ['in', -1],
    ['in-clockwise', 1],
  ] as const)('winds the way it says: %s', (way, sign) => {
    for (const leaving of [false, true]) {
      const own = tiles.map((tile, i) => ({ ...tile, r: i % 256, g: i >> 8 }));
      const at = building({ ...scene, tiles: own }, { ...usual('swirl'), way }, leaving, 1);
      const angles = (part: number) =>
        new Map(at(part).map(({ r, g, x, y }) => [r + g * 256, Math.atan2(y - height / 2, x - width / 2)]));
      const [before, after] = [angles(0.5), angles(0.501)];
      const turns = [...before].map(([key, was]) => {
        const by = (after.get(key) ?? was) - was;
        return Math.sign(Math.abs(by) < 1e-9 || Math.abs(by) > 3 ? 0 : by);
      });
      expect(turns.filter((one) => one === sign).length).toBeGreaterThan(10);
      expect(turns.filter((one) => one === -sign)).toEqual([]);
    }
  });
});

it.each([
  ['out', 1],
  ['out-clockwise', 1],
  ['in', -1],
  ['in-clockwise', -1],
] as const)('goes on outwards or inwards as it leaves, as it did as it came: %s', (way, sign) => {
  const whole = laid({ shape: 'square', across: 20 });
  const scene = { ...whole, tiles: whole.tiles.map((tile, i) => ({ ...tile, r: i % 256, g: i >> 8, b: 0 })) };
  for (const leaving of [false, true]) {
    const at = building(scene, { ...usual('swirl'), way }, leaving, 1);
    const far = (part: number) =>
      new Map(at(part).map(({ r, g, x, y }) => [r + g * 256, Math.hypot(x - scene.width / 2, y - scene.height / 2)]));
    const [before, after] = [far(0.5), far(0.51)];
    const on = [...before].map(([key, was]) => ((after.get(key) ?? was) - was) * sign);
    expect(on.filter((by) => by > 1e-6).length).toBeGreaterThan(20);
    expect(on.filter((by) => by < -1e-6)).toEqual([]);
  }
});

describe('what there is to build', () => {
  it('leaves the middle of a spiral where it is, growing solid', () => {
    const scene = laid({ shape: 'spiral' });
    const dot = scene.tiles.find(({ fixed }) => fixed)!;
    for (const leaving of [false, true]) {
      const at = building(scene, usual('sweep'), leaving, 1);
      const seen = [0.1, 0.5, 0.9].map((part) => ({ ...at(part).find(({ fixed }) => fixed)! }));
      for (const one of seen) expect(one).toMatchObject({ x: dot.x, y: dot.y, scale: dot.scale });
      const solid = seen.map(({ a }) => a);
      expect(solid).toEqual([...solid].sort((a, b) => (leaving ? b - a : a - b)));
      expect(new Set(solid).size).toBe(3);
    }
  });

  it('takes a picture that is partly clear, all clear, or one pixel', () => {
    expect(building(laid({}, partClear(bright(), 1)), usual('swirl'), false, 1)(0.5)).toEqual([]);
    const part = laid({}, partClear(ring()));
    expect(building(part, usual('scatter'), false, 1)(1)).toEqual(part.tiles);
    const dot = laid({}, bright(1, 1));
    expect(building(dot, usual('sweep'), true, 1)(0)).toEqual(dot.tiles);
  });

  it('is the same at a moment however it was come to, and another by another seed', () => {
    const scene = laid();
    const [one, other] = [building(scene, usual('scatter'), false, 1), building(scene, usual('scatter'), false, 1)];
    const straight = plain(one(0.4));
    for (const part of [0.9, 0.1, 1, 0]) other(part);
    expect(plain(other(0.4))).toEqual(straight);
    expect(plain(building(scene, usual('scatter'), false, 2)(0.4))).not.toEqual(straight);
  });
});
