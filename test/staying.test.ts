/** The movements in which tiles stay where they are, and one picture becomes the next in them. */
import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/core/image';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { joined, MOVEMENTS, moving, stays, usual, WAYS, type MovementId, type Path } from '../src/core/movement';
import { croppedLike, laySecond, matcher, rebuilt } from '../src/core/rebuild';
import { settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS } from '../src/core/shapes';
import type { Stamp } from '../src/core/stamp';
import { bright, partClear, ring } from './pictures';

const CALM = (Object.keys(MOVEMENTS) as MovementId[]).filter(stays);
const plain = (tiles: readonly DrawnTile[]) => tiles.map((tile) => ({ ...tile }));
const placeOf = ({ x, y }: DrawnTile) => `${x} ${y}`;
const lightOf = ({ r, g, b }: DrawnTile) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function set(some: Partial<Settings>, how: MovementId | Path, first: Pixels = bright(), second: Pixels = ring()) {
  const settings = settle({ across: 16, variance: 0, ...some });
  const from = layMosaic(first, settings);
  const to = laySecond(croppedLike(second, first), settings);
  const match = matcher(from, to, settings.seed);
  match.work(Infinity);
  const end = rebuilt(from, to, match.source, 1);
  const both = joined(from, to);
  const path = typeof how === 'string' ? usual(how) : how;
  return { from, end, both, at: moving(from, end, both, path, settings.seed) };
}

const byPlace = (tiles: readonly DrawnTile[]) => {
  const found = new Map<string, DrawnTile[]>();
  for (const tile of tiles) found.set(placeOf(tile), [...(found.get(placeOf(tile)) ?? []), tile]);
  return found;
};
const ones = (value: number): Pixels => ({
  width: 40,
  height: 30,
  data: Uint8ClampedArray.from({ length: 4800 }, (_, i) => (i % 4 === 3 ? 255 : value)),
});

/** How much of each point of a grid is covered, by what a square as large as each stamp would cover. */
function covered({ width, height }: Scene, stamps: readonly Stamp[], tiles: readonly DrawnTile[]): number[] {
  const MANY = 60;
  const bare = new Float64Array(MANY * MANY).fill(1);
  for (const { x, y, scale, stamp, a } of tiles) {
    const of = stamps[stamp]!;
    if (of.kind === 'text') throw new Error('Letters have no box.');
    const half = [(of.box.width / 2) * scale, (of.box.height / 2) * scale] as const;
    const [left, right] = [x - half[0], x + half[0]].map((at) => (at / width) * MANY - 0.5);
    const [top, bottom] = [y - half[1], y + half[1]].map((at) => (at / height) * MANY - 0.5);
    for (let row = Math.max(0, Math.ceil(top!)); row <= Math.min(MANY - 1, bottom!); row++)
      for (let i = Math.max(0, Math.ceil(left!)); i <= Math.min(MANY - 1, right!); i++) bare[row * MANY + i]! *= 1 - a;
  }
  return Array.from(bare, (part) => 1 - part);
}

it('knows which they are', () => {
  expect(CALM).toEqual(['fade', 'wash', 'speckle', 'shrink', 'light']);
  for (const kind of ['sweep', 'swirl', 'scatter', 'flip'] as const) expect(stays(kind)).toBe(false);
  expect(Object.keys(WAYS.light)).toEqual(['dark', 'bright']);
});

describe.each(CALM)('%s', (kind) => {
  it.each(SHAPE_IDS)('begins as the first picture, ends as the second, and moves nothing: %s', (shape) => {
    const { from, end, both, at } = set({ shape }, kind);
    expect(at(0)).toEqual(from.tiles);
    const look = (tiles: readonly DrawnTile[], stamps: readonly Stamp[]) => tiles.map((tile) => ({ ...tile, stamp: stamps[tile.stamp] })); // prettier-ignore
    expect(look(at(1), both.stamps)).toEqual(look(end.scene.tiles, end.scene.stamps));
    const places = new Set([...from.tiles, ...end.scene.tiles].map(placeOf));
    for (const moment of [0.05, 0.3, 0.5, 0.7, 0.95])
      for (const tile of at(moment)) {
        expect(places.has(placeOf(tile))).toBe(true);
        expect([tile.r, tile.g, tile.b].every(Number.isInteger)).toBe(true);
        expect(tile.stamp).toBeLessThan(both.stamps.length);
      }
  });

  const CASES: [string, Partial<Settings>, Pixels?][] = [
    ['one outline', { shape: 'hex' }],
    ['scaled by light', { shape: 'circle', scaling: 'strong' }],
    ['squares of many sizes', { shape: 'blocks' }],
    ['lines that turn', { shape: 'truchet', flow: 'contours' }],
    ['lines of many thicknesses', { shape: 'hilbert', scaling: 'strong' }],
    ['loose tiles that turn', { shape: 'square', scatter: 60, twist: 90, flow: 'contours', gap: 0 }],
    ['a picture part clear', { shape: 'square' }, partClear(ring(), 0.4)],
    ['the spiral', { shape: 'spiral' }],
  ];
  it.each(CASES)('changes nothing all at once: %s', (_, some, second) => {
    for (const spread of [10, 100]) {
      const { from, end, both, at } = set(some, { ...usual(kind), spread }, bright(), second);
      const STEP = 1 / 4000;
      // As much as there is of a tile, whatever it is, with a colour that weighs as much as it shows.
      const look = (moment: number) => {
        const found = new Map<string, number[]>();
        for (const [place, tiles] of byPlace(at(moment))) {
          const sum = [0, 0, 0, 0];
          for (const { r, g, b, a, scale, stamp } of tiles) {
            const of = both.stamps[stamp]!;
            const there = of.kind === 'text' ? a * scale : a * scale;
            [there, (r / 255) * there, (g / 255) * there, (b / 255) * there].forEach((by, i) => (sum[i]! += by));
          }
          found.set(place, sum);
        }
        return found;
      };
      for (const start of [0, 0.04, 0.31, 0.5, 0.62, 0.9, 1 - 4 * STEP]) {
        let before = look(start);
        for (let i = 1; i <= 4; i++) {
          const now = look(start + i * STEP);
          for (const place of new Set([...before.keys(), ...now.keys()]))
            for (let k = 0; k < 4; k++)
              expect(
                Math.abs((before.get(place)?.[k] ?? 0) - (now.get(place)?.[k] ?? 0)),
                `${place} at ${start + i * STEP}, ${spread}`,
              ).toBeLessThan(0.06);
          before = now;
        }
      }
      expect(from.tiles.length + end.scene.tiles.length).toBeGreaterThan(50);
    }
  });

  const WAYS_OF = Object.keys(WAYS[kind]) as Path['way'][];
  it.each(WAYS_OF)('has every tile there in time: %s', (way) => {
    for (const spread of [10, 100])
      for (const shape of ['hex', 'blocks'] as const) {
        const { from, end, at } = set({ shape }, { ...usual(kind), way, spread });
        const all = (tiles: readonly DrawnTile[], to: readonly DrawnTile[]) => {
          const [now, wanted] = [byPlace(plain(tiles).filter(({ a }) => a > 0.01)), byPlace(to)];
          for (const [place, [tile]] of wanted) {
            const is = now.get(place)?.at(-1);
            expect(is, place).toBeDefined();
            expect(Math.abs(is!.r - tile!.r)).toBeLessThan(3);
            expect(Math.abs(is!.scale - tile!.scale)).toBeLessThan(0.02);
          }
          for (const place of now.keys()) expect(wanted.has(place)).toBe(true);
        };
        all(at(0.0005), from.tiles);
        all(at(0.9995), end.scene.tiles);
      }
  });
});

describe('what is behind the tiles', () => {
  it.each(CALM.filter((kind) => kind !== 'shrink'))('is never bared between two solid pictures: %s', (kind) => {
    for (const some of [{ shape: 'square' }, { shape: 'blocks' }, { shape: 'blocks', across: 40 }] as const)
      for (const spread of [10, 40, 100]) {
        const { from, both, at } = set({ ...some, gap: 0 }, { ...usual(kind), spread });
        for (let moment = 0.02; moment < 1; moment += 0.07)
          expect(Math.min(...covered(from, both.stamps, at(moment))), `${spread} ${moment}`).toBeGreaterThan(0.99);
      }
  });

  it('is bared by one that shrinks, all of it if they go at once', () => {
    const { at } = set({ shape: 'square' }, { ...usual('shrink'), spread: 100 });
    expect(Math.max(...at(0.5).map(({ scale }) => scale), 0)).toBeLessThan(1e-6);
    const passing = set({ shape: 'square' }, 'shrink').at(0.5);
    expect(passing.some(({ scale }) => scale === 1)).toBe(true);
    expect(passing.some(({ scale }) => scale > 0 && scale < 0.5)).toBe(true);
  });

  it('shows where the next picture is clear, and nowhere else', () => {
    for (const kind of CALM) {
      const { from, end, at } = set({ shape: 'square' }, kind, bright(), partClear(ring(), 0.4));
      const kept = new Set(end.scene.tiles.map(placeOf));
      const goes = from.tiles.filter((tile) => !kept.has(placeOf(tile)));
      expect(goes.length).toBeGreaterThan(20);
      const there = (moment: number) => {
        const now = byPlace(at(moment));
        return goes.reduce((sum, tile) => sum + (now.get(placeOf(tile))?.[0]?.a ?? 0), 0) / goes.length;
      };
      const seen = [0.1, 0.3, 0.5, 0.7, 0.9].map(there);
      expect(seen).toEqual([...seen].sort((a, b) => b - a));
      expect(there(0.02)).toBeGreaterThan(0.9);
      expect(there(0.98)).toBeLessThan(0.1);
      // They fade where they are, unless it is by size that all of them go.
      if (kind !== 'shrink') for (const { scale } of at(0.5)) expect(scale).toBe(1);
    }
  });
});

describe('the order they change in', () => {
  /** Those that have begun to change, and those that have not. */
  const parted = (path: Path, moment = 0.5, first = bright(), some: Partial<Settings> = { shape: 'square' }) => {
    const { from, at } = set(some, path, first, ones(128));
    const now = byPlace(plain(at(moment)));
    const same = (tile: DrawnTile) => {
      const is = now.get(placeOf(tile))?.[0];
      return is?.r === tile.r && is.g === tile.g && is.b === tile.b && is.scale === tile.scale;
    };
    return { begun: from.tiles.filter((tile) => !same(tile)), still: from.tiles.filter(same), from };
  };
  const mean = (tiles: readonly DrawnTile[], of: (tile: DrawnTile) => number) =>
    tiles.reduce((sum, tile) => sum + of(tile), 0) / tiles.length;

  it.each(['wash', 'shrink'] as const)('passes across the way it is told to: %s', (kind) => {
    const by = (way: string, of: (tile: DrawnTile) => number) => {
      const { begun, still } = parted({ ...usual(kind), way: way as Path['way'], spread: 20 });
      return mean(begun, of) - mean(still, of);
    };
    expect(by('left', ({ x }) => x)).toBeLessThan(-50);
    expect(by('right', ({ x }) => x)).toBeGreaterThan(50);
    expect(by('top', ({ y }) => y)).toBeLessThan(-40);
    expect(by('bottom', ({ y }) => y)).toBeGreaterThan(40);
    const far = ({ x, y }: DrawnTile) => Math.hypot(x / 240 - 0.5, y / 180 - 0.5);
    expect(by('out', far)).toBeLessThan(-0.1);
    expect(by('in', far)).toBeGreaterThan(0.1);
  });

  it('is by light, from the darkest or from the brightest', () => {
    for (const [way, sign] of [
      ['dark', 1],
      ['bright', -1],
    ] as const) {
      // prettier-ignore
      const { begun, still } = parted({ ...usual('light'), way, spread: 20 });
      expect(Math.min(begun.length, still.length)).toBeGreaterThan(20);
      const [most, least] = [begun, still].map((tiles) => tiles.map((tile) => sign * lightOf(tile)));
      expect(Math.max(...most!)).toBeLessThanOrEqual(Math.min(...least!) + 1e-9);
    }
  });

  it('is as much by light in a pale picture as in one of every brightness', () => {
    const pale = {
      ...bright(),
      data: Uint8ClampedArray.from(bright().data, (v, i) => (i % 4 === 3 ? v : 200 + v / 8)),
    };
    const { begun, still } = parted({ ...usual('light'), spread: 20 }, 0.5, pale);
    expect(begun.length / (begun.length + still.length)).toBeGreaterThan(0.2);
    expect(begun.length / (begun.length + still.length)).toBeLessThan(0.9);
  });

  it('is all at once by light where there is only one brightness, and for a fade whatever it is told', () => {
    const flat = parted({ ...usual('light'), spread: 50 }, 0.25, ones(40));
    expect(flat.still).toEqual([]);
    expect(
      new Set(
        set({ shape: 'square' }, 'light', ones(40), ones(200))
          .at(0.2)
          .map(({ r }) => r),
      ).size,
    ).toBe(1);
    const { at, from } = set({ shape: 'square' }, { ...usual('fade'), spread: 10 }, ones(0), ones(200));
    expect(new Set(at(0.4).map(({ r }) => r)).size).toBe(1);
    expect(at(0.4)[0]!.r).toBeGreaterThan(from.tiles[0]!.r);
  });

  it('is anywhere for a speckle, a few at a time', () => {
    const { from, at } = set({ shape: 'square', across: 40 }, 'speckle', ones(0), ones(200));
    const now = at(0.5);
    const going = now.filter(({ r }) => r > 0 && r < 200).length / from.tiles.length;
    expect(going).toBeGreaterThan(0.1);
    expect(going).toBeLessThan(0.35);
    const done = now.filter(({ r }) => r === 200);
    expect(mean(done, ({ x }) => x) / from.width).toBeCloseTo(0.5, 1);
    expect(mean(done, ({ y }) => y) / from.height).toBeCloseTo(0.5, 1);
  });
});

it('changes the size of a tile with its colour, and turns it the short way round', () => {
  const { from, end, at } = set({ shape: 'circle', scaling: 'strong' }, 'fade');
  const [was, will] = [byPlace(from.tiles), byPlace(end.scene.tiles)];
  let some = 0;
  for (const tile of at(0.5)) {
    const [a, b] = [was.get(placeOf(tile))?.[0], will.get(placeOf(tile))?.[0]];
    if (!a || !b) continue;
    some++;
    expect(tile.scale).toBeCloseTo((a.scale + b.scale) / 2, 6);
    expect(Math.abs(tile.r - (a.r + b.r) / 2)).toBeLessThanOrEqual(1);
  }
  expect(some).toBeGreaterThan(50);
  const turned = set({ shape: 'square', flow: 'contours' }, 'fade');
  const [first, last] = [byPlace(turned.from.tiles), byPlace(turned.end.scene.tiles)];
  for (const tile of turned.at(0.5)) {
    const [a, b] = [first.get(placeOf(tile))![0]!.turn!, last.get(placeOf(tile))![0]!.turn!];
    expect(Math.abs(tile.turn! - a)).toBeLessThanOrEqual(90 + 1e-9);
    expect(Math.abs(Math.sin(((tile.turn! * 2 - a - b) * Math.PI) / 360))).toBeLessThan(1e-6);
  }
});

it('leaves the dot of a spiral as large as it is, changing colour all the while', () => {
  for (const kind of CALM) {
    const { from, at } = set({ shape: 'spiral' }, kind);
    const own = from.tiles.find(({ fixed }) => fixed)!;
    const dots = [0, 0.25, 0.5, 0.75, 1].map((moment) => ({ ...at(moment).find(({ fixed }) => fixed)! }));
    for (const dot of dots) expect(dot).toMatchObject({ x: own.x, y: own.y, scale: own.scale, a: 1 });
    expect(new Set(dots.map(({ r }) => r)).size).toBe(5);
  }
});

it('draws them in the order of each picture at its end, and never has two in one place swap about', () => {
  for (const kind of CALM) {
    const { from, end, at } = set({ shape: 'circle', scaling: 'strong', gap: 0 }, kind);
    const placesAt = (moment: number) => at(moment).filter(({ scale }) => scale > 0.01).map(placeOf); // prettier-ignore
    const order = (tiles: readonly DrawnTile[]) => tiles.map(placeOf);
    if (kind !== 'shrink') expect(placesAt(1e-7)).toEqual(order(from.tiles));
    if (kind !== 'shrink') expect(placesAt(1 - 1e-7)).toEqual(order(end.scene.tiles));
  }
});

it('is the same at a moment however it was come to', () => {
  for (const kind of CALM) {
    const [one, other] = [set({ scaling: 'soft' }, kind).at, set({ scaling: 'soft' }, kind).at];
    const straight = plain(one(0.4));
    for (const moment of [0.9, 0.1, 1, 0]) other(moment);
    expect(plain(other(0.4))).toEqual(straight);
  }
});

it('takes a picture that is clear all through, or one pixel', () => {
  for (const kind of CALM) {
    const gone = set({}, kind, bright(), partClear(ring(), 1));
    expect(gone.at(0.5).length).toBeGreaterThan(0);
    expect(gone.at(1)).toEqual([]);
    expect(set({}, kind, partClear(ring(), 1), partClear(bright(), 1)).at(0.5)).toEqual([]);
    const dot = set({}, kind, bright(1, 1), ring(1, 1));
    expect(dot.at(0.5).length).toBeLessThanOrEqual(dot.from.tiles.length);
  }
});

it('has a line go through the thicknesses between two, and not lie there twice', () => {
  const settings = settle({ shape: 'hilbert', across: 16, scaling: 'strong', variance: 0 });
  const wide = (scene: Scene): Scene => ({ ...scene, stamps: scene.thickens!.stamps() });
  const from = wide(layMosaic(bright(), settings));
  const to = wide(laySecond(croppedLike(ring(), bright()), settings));
  const match = matcher(from, to, settings.seed);
  match.work(Infinity);
  const both = joined(from, to);
  const at = moving(from, rebuilt(from, to, match.source, 1), both, usual('fade'), settings.seed);
  const thick = (tile: DrawnTile) => {
    const { box } = both.stamps[tile.stamp] as { box: { width: number; height: number } };
    return Math.min(box.width, box.height);
  };
  const [first, half, last] = [0, 0.5, 1].map((moment) => byPlace(plain(at(moment))));
  let changed = 0;
  for (const [place, tiles] of half!) {
    expect(tiles).toHaveLength(1);
    const [a, b] = [first, last].map((ones) => ones!.get(place)?.[0]);
    if (!a || !b) continue;
    if (Math.abs(thick(a) - thick(b)) > 2) changed++;
    expect(Math.abs(thick(tiles[0]!) - (thick(a) + thick(b)) / 2)).toBeLessThan(0.3);
  }
  expect(changed).toBeGreaterThan(20);
});

it('has an old outline go only once the new one over it is there', () => {
  // Lines that turn, two outlines in one place, and squares that are split another way, each in its own.
  for (const some of [{ shape: 'truchet', flow: 'contours' }, { shape: 'blocks' }] as const) {
    const { from, end, both, at } = set(some, 'fade');
    const look = (tile: DrawnTile, stamps: readonly Stamp[]) =>
      `${placeOf(tile)} ${JSON.stringify(stamps[tile.stamp])}`;
    const [old, fresh] = [
      new Set(from.tiles.map((tile) => look(tile, from.stamps))),
      new Set(end.scene.tiles.map((tile) => look(tile, end.scene.stamps))),
    ];
    let going = 0;
    for (const moment of [0.1, 0.3, 0.5, 0.69, 0.75, 0.9]) {
      for (const tile of at(moment)) {
        const word = look(tile, both.stamps);
        if (old.has(word) === fresh.has(word)) continue;
        if (moment < 0.7 && old.has(word)) expect(tile.a).toBe(1);
        if (moment > 0.7 && fresh.has(word)) expect(tile.a).toBe(1);
        if (moment > 0.7 && old.has(word)) going += tile.a < 1 ? 1 : 0;
      }
    }
    expect(going).toBeGreaterThan(10);
  }
});

it('brings in squares that are split another way by the light of what they come over', () => {
  // Dark on the left and bright on the right, and then the detail that splits it, the other way about in its light.
  const half = (left: number, right: number, checks: boolean): Pixels => ({
    width: 80,
    height: 60,
    data: Uint8ClampedArray.from({ length: 80 * 60 * 4 }, (_, i) => {
      const [x, y] = [Math.floor(i / 4) % 80, Math.floor(i / 320)];
      const check = checks && (Math.floor(x / 5) + Math.floor(y / 5)) % 2 ? 30 : 0;
      return i % 4 === 3 ? 255 : (x < 40 ? left : right) + check;
    }),
  });
  const path = { ...usual('light'), spread: 20 };
  const { from, end, at } = set({ shape: 'blocks' }, path, half(10, 220, false), half(200, 20, true));
  const old = new Set(from.tiles.map(placeOf));
  const fresh = end.scene.tiles.filter((tile) => !old.has(placeOf(tile)));
  expect(fresh.length).toBeGreaterThan(20);
  const now = new Set(at(0.5).map(placeOf));
  for (const tile of fresh) expect(now.has(placeOf(tile)), placeOf(tile)).toBe(tile.x < from.width / 2);
});

it('knows which thicknesses are of one line', () => {
  const settings = settle({ shape: 'truchet', across: 16, scaling: 'strong', flow: 'contours' });
  const { thickens, tiles } = layMosaic(bright(), settings);
  thickens!.stamps();
  const [thin, thick] = [0.5, 1.5].map((scale) => thickens!.stampFor(0, scale));
  expect(thickens!.between(thin!, thick!, 0)).toBe(thin);
  expect(thickens!.between(thin!, thick!, 1)).toBe(thick);
  expect(thickens!.between(thin!, thick!, 0.5)).toBe(thickens!.stampFor(0, 1));
  const others = new Set(tiles.map(({ stamp }) => thickens!.between(thin!, stamp, 0.5)));
  expect(others.has(undefined) && others.size > 1).toBe(true);
});
