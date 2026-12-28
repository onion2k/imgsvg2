/** Blocks: that the picture decides them and nothing else does, and that they cover it once and show it well. */
import { describe, expect, it } from 'vitest';
import { blocksOf, nthOf, type Block } from '../src/core/blocks';
import { sampler, type Pixels } from '../src/core/image';
import { layMosaic, makeMosaic, MOST_TILES, writeSvg, type Scene } from '../src/core/mosaic';
import { seeded } from '../src/core/random';
import { DEFAULTS, fromLink, settle, toLink, type Settings } from '../src/core/settings';
import { area, flatten } from './path';

type Shade = (x: number, y: number) => number | [number, number, number, number];

function drawn(shade: Shade, width = 160, height = 120): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const it = shade(i % width, Math.floor(i / width));
    data.set(typeof it === 'number' ? [it, it, it, 255] : it, i * 4);
  }
  return { width, height, data };
}

const flat = drawn(() => 130);
const chance = seeded(5);
const NOISE = Array.from({ length: 160 * 120 }, () => chance() * 255);
const noise = drawn((x, y) => NOISE[y * 160 + x]!);
/** Smooth over most of it, with rings that close up towards one place and a hard edge. */
const detailed = drawn((x, y) => {
  const far = Math.hypot(x - 50, y - 40);
  return far < 34 ? 128 + 110 * Math.sin((far * far) / 45) : x > 110 ? 220 - y / 4 : 60 + x / 4;
});

const blocks = (image: Pixels, across: number): readonly Block[] =>
  blocksOf({ sample: sampler(image), perTile: image.width / across }, across, (across * image.height) / image.width);

/** How far a square of the picture is from its own average in all, over pixels, sharing nothing with the core. */
function errorOf(image: Pixels, { x, y, size }: Block, perTile: number, cell: number): number {
  const means: number[] = [];
  const sample = sampler(image);
  for (let v = y - size / 2 + cell / 2; v < y + size / 2; v += cell) {
    for (let u = x - size / 2 + cell / 2; u < x + size / 2; u += cell) {
      if (u * perTile < image.width && v * perTile < image.height) {
        means.push(sample(u * perTile, v * perTile, cell * perTile).r);
      }
    }
  }
  const mean = means.reduce((sum, value) => sum + value, 0) / means.length;
  return means.reduce((sum, value) => sum + (value - mean) ** 2, 0);
}

describe('the blocks', () => {
  it.each([
    ['rings and an edge', detailed, 40],
    ['noise', noise, 40],
    ['flat', flat, 17],
    ['tall', drawn((x, y) => (x * y) % 256, 7, 300), 5],
    ['wide', drawn((x, y) => (x * 9 + y) % 256, 300, 7), 50],
    ['one pixel', drawn(() => 9, 1, 1), 2],
  ])('cover the picture exactly once: %s', (_, image, across) => {
    const down = (across * image.height) / image.width;
    const all = blocks(image, across);
    // Counted over the smallest squares there are, by their middles.
    const counts = new Map<string, number>();
    for (const { x, y, size } of all) {
      expect([4, 2, 1, 0.5]).toContain(size);
      expect(x - size / 2).toBeLessThan(across);
      expect(y - size / 2).toBeLessThan(down);
      for (let v = y - size / 2; v < y + size / 2; v += 0.5) {
        for (let u = x - size / 2; u < x + size / 2; u += 0.5) {
          counts.set(`${u} ${v}`, (counts.get(`${u} ${v}`) ?? 0) + 1);
        }
      }
    }
    for (let v = 0; v < down; v += 0.5) {
      for (let u = 0; u < across; u += 0.5) expect(counts.get(`${u} ${v}`), `${u} ${v}`).toBe(1);
    }
    expect(new Set(counts.values())).toEqual(new Set([1]));
  });

  it('are never more than the squares there would be, and nearly as many where there is enough to show', () => {
    for (const across of [2, 3, 10, 24, 41, 100, 200]) {
      const most = across * Math.ceil(across * 0.75);
      for (const image of [noise, detailed, flat]) expect(blocks(image, across).length).toBeLessThanOrEqual(most);
    }
    // A little fewer where a square that is split is partly past the edge.
    for (const across of [24, 40]) expect(blocks(noise, across).length).toBeGreaterThan(across * across * 0.75 * 0.95);
    // All as different from their averages as each other, which must not let them all be split.
    const checked = drawn((x, y) => ((x >> 1) + (y >> 1)) % 2 && 255);
    expect(blocks(checked, 41).length).toBeLessThanOrEqual(41 * 31);
    // Nor keep them all from it.
    expect(blocks(checked, 41).length).toBeGreaterThan(41 * 31 * 0.9);
    expect(MOST_TILES).toBeGreaterThan(200 * 200);
  });

  it('are all the largest in a flat picture, and in one with no more than a shade of noise', () => {
    for (const image of [
      flat,
      drawn((x, y) => 130 + (NOISE[(y >> 1) * 160 + (x >> 1)]! > 128 ? 1 : 0)),
      drawn(() => [0, 0, 0, 0]),
    ]) {
      expect(new Set(blocks(image, 40).map(({ size }) => size))).toEqual(new Set([4]));
    }
  });

  it('are small only about the one dot there is', () => {
    const all = blocks(
      drawn((x, y) => (x === 81 && y === 61 ? 255 : 20)),
      40,
    );
    const small = all.filter(({ size }) => size < 4);
    expect(small).toHaveLength(3 + 3 + 4);
    for (const { x, y } of small) expect(Math.max(Math.abs(x - 22), Math.abs(y - 14))).toBeLessThan(2);
    const smallest = small.filter(({ size }) => size === 0.5);
    expect(smallest).toHaveLength(4);
    expect(smallest.some(({ x, y }) => Math.hypot(x - 20.25, y - 15.25) < 0.01)).toBe(true);
  });

  it('are small along an edge and large to either side of it', () => {
    const all = blocks(
      drawn((x) => (x < 82 ? 40 : 200)),
      40,
    );
    for (const { x, size } of all) {
      // Cut by the edge, at 20.5 tiles, which the smallest are not.
      expect(Math.abs(x - 20.5) < size / 2).toBe(false);
      if (Math.abs(x - 20.5) > 4) expect(size).toBe(4);
    }
    expect(all.filter(({ size }) => size === 0.5).length).toBe(2 * 2 * 30);
  });

  it('are split at the edge of a cut-out, though what is clear is black and so is the rest', () => {
    const cut = blocks(
      drawn((x) => [0, 0, 0, x < 82 ? 255 : 0]),
      40,
    );
    expect(cut.filter(({ size }) => size === 0.5).length).toBe(2 * 2 * 30);
    // What colour is hidden in what is all but clear does not matter.
    const hidden = blocks(
      drawn((x, y) => [NOISE[y * 160 + x]!, 0, 0, 1]),
      40,
    );
    expect(hidden.every(({ size }) => size === 4)).toBe(true);
  });

  it('split what differs most from its own average before what differs less', () => {
    for (const image of [noise, detailed]) {
      const across = 40;
      const all = blocks(image, across);
      const whole = all.filter(({ size }) => size > 0.5);
      const split = new Map<string, Block>();
      for (const { x, y, size } of all) {
        for (let up = size * 2; up <= 4; up *= 2) {
          const parent = {
            ...all[0]!,
            x: (Math.floor(x / up) + 0.5) * up,
            y: (Math.floor(y / up) + 0.5) * up,
            size: up,
          };
          split.set(`${parent.x} ${parent.y} ${up}`, parent);
        }
      }
      const error = (block: Block) => errorOf(image, block, 4, 0.5);
      expect(whole.length).toBeGreaterThan(50);
      expect(split.size).toBeGreaterThan(50);
      expect(Math.min(...[...split.values()].map(error))).toBeGreaterThanOrEqual(Math.max(...whole.map(error)) - 1e-6);
    }
  });
});

describe('picking one number out by its place', () => {
  it('gives what sorting them would', () => {
    const random = seeded(3);
    for (let length = 1; length < 60; length++) {
      // Whole numbers from few, so that many are the same, and then all different.
      for (const spread of [1, 4, 1e6]) {
        const numbers = Float64Array.from({ length }, () => Math.floor(random() * spread));
        const sorted = numbers.slice().sort();
        for (let place = 0; place < length; place++) expect(nthOf(numbers.slice(), place)).toBe(sorted[place]);
      }
    }
  });
});

const lay = (some: Partial<Settings>, image = detailed): Scene =>
  layMosaic(image, settle({ ...DEFAULTS, shape: 'blocks', across: 40, variance: 0, ...some }));
/** The side of each stamp, from its path, and with it the size of the block it is for. */
const sidesOf = ({ stamps }: Scene) =>
  stamps.map((stamp) => {
    if (stamp.kind !== 'path') throw new Error('Not a path.');
    const across = flatten(stamp.d).map(([x]) => x);
    return Math.max(...across) - Math.min(...across);
  });

describe('the shape made of them', () => {
  it('is nearer to a detailed picture than as many squares are', () => {
    const rms = (scene: Scene, sizes: number[]) => {
      let sum = 0;
      let seen = 0;
      for (const { x, y, r, stamp } of scene.tiles) {
        const [cx, cy, half] = [(x / 13) * 4, (y / 13) * 4, sizes[stamp]! * 2];
        for (let v = Math.round(cy - half); v < Math.min(120, cy + half); v++) {
          for (let u = Math.round(cx - half); u < Math.min(160, cx + half); u++) {
            sum += (detailed.data[(v * 160 + u) * 4]! - r) ** 2;
            seen++;
          }
        }
      }
      expect(seen).toBe(160 * 120);
      return Math.sqrt(sum / seen);
    };
    const [ours, squares] = [lay({}), lay({ shape: 'square' })];
    expect(ours.tiles.length).toBeLessThanOrEqual(squares.tiles.length);
    expect(rms(ours, [4, 2, 1, 0.5])).toBeLessThan(0.9 * rms(squares, [1]));
  });

  it('gives each block the average of all that is under it', () => {
    const { tiles, stamps } = lay({});
    expect(stamps).toHaveLength(4);
    const large = tiles.filter(({ stamp }) => stamp === 0);
    expect(large.length).toBeGreaterThan(5);
    for (const { x, y, r } of tiles) {
      const it = tiles.find((tile) => tile.x === x && tile.y === y)!;
      const half = [8, 4, 2, 1][it.stamp]!;
      const [cx, cy] = [(x / 13) * 4, (y / 13) * 4];
      let [sum, count] = [0, 0];
      for (let v = cy - half; v < Math.min(120, cy + half); v++) {
        for (let u = cx - half; u < Math.min(160, cx + half); u++) {
          sum += detailed.data[(Math.round(v) * 160 + Math.round(u)) * 4]!;
          count++;
        }
      }
      expect(Math.abs(r - sum / count)).toBeLessThan(0.51);
    }
  });

  it.each(['square', 'round'] as const)('leaves the same gap round every size: %s', (block) => {
    for (const [size, gap] of [
      [12, 1],
      [12, 6],
      [40, 20],
      [2, 1],
    ] as const) {
      const pitch = size + gap;
      const sides = sidesOf(lay({ block, size, gap }));
      sides.forEach((side, i) => expect(side).toBeCloseTo([4, 2, 1, 0.5][i]! * pitch - gap, 2));
      expect(Math.min(...sides)).toBeGreaterThan(0);
    }
    // Over their neighbours by half a pixel each way, or the background shows as a hairline.
    sidesOf(lay({ block, gap: 0 })).forEach((side, i) => expect(side).toBeCloseTo([4, 2, 1, 0.5][i]! * 12 + 1, 2));
  });

  it('is of squares, or of circles', () => {
    const inks = (block: 'square' | 'round') =>
      lay({ block, gap: 0 }).stamps.map((stamp) => (stamp.kind === 'path' ? area(flatten(stamp.d)) : 0));
    const [squares, circles] = [inks('square'), inks('round')];
    squares.forEach((ink, i) => expect(circles[i]! / ink).toBeCloseTo(Math.PI / 4, 2));
  });

  it('lays small over large however they are scaled, moved or turned, and the brighter over the darker of a size', () => {
    for (const some of [
      {},
      { scaling: 'soft' },
      { shrink: 60 },
      { scatter: 80, twist: 90 },
      { flow: 'swirl', scaling: 'random' },
    ] as const) {
      const { tiles } = lay(some);
      expect(new Set(tiles.map(({ stamp }) => stamp)).size).toBe(4);
      tiles.slice(1).forEach(({ stamp, scale }, i) => {
        const before = tiles[i]!;
        expect(stamp).toBeGreaterThanOrEqual(before.stamp);
        if (stamp === before.stamp) expect(scale).toBeGreaterThanOrEqual(before.scale);
      });
    }
  });

  it('keeps the blocks where the picture put them, whatever else is set', () => {
    const places = (some: Partial<Settings>) => {
      const { tiles } = lay(some);
      return tiles.map(({ x, y, stamp }) => `${x} ${y} ${stamp}`).sort();
    };
    const still = places({});
    for (const some of [
      { seed: 9 },
      { variance: 90 },
      { scaling: 'soft' },
      { block: 'round' },
      { background: 'white' },
    ] as const) {
      expect(places(some)).toEqual(still);
    }
    // Moved, but the same ones: as many of each size and more only from outside.
    const loose = lay({ scatter: 10 }).tiles;
    [1, 2, 3].forEach((stamp) => {
      const count = (tiles: Scene['tiles']) => tiles.filter((tile) => tile.stamp === stamp).length;
      expect(count(loose)).toBe(count(lay({}).tiles));
    });
    expect(places({ across: 41 })).not.toEqual(still);
  });

  it('moves each block by a share of its own size', () => {
    const all = blocks(noise, 40);
    const { tiles } = lay({ scatter: 100 }, noise);
    // Whatever is laid outside is of the largest, so the rest are in their own order.
    const small = all.filter(({ size }) => size === 0.5);
    const moved = tiles.filter(({ stamp }) => stamp === 3);
    const inside = small.map(({ x, y }, i) => ({ x, y, to: moved[i] }));
    const off = inside.slice(0, 20).map(({ x, y, to }) => Math.max(Math.abs(to!.x / 13 - x), Math.abs(to!.y / 13 - y)));
    expect(Math.max(...off)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...off)).toBeGreaterThan(0.25);
  });

  it('gives a block that strays the colour of where it lands', () => {
    const halves = drawn((x) => (x < 80 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const { tiles, width } = lay({ scatter: 100, twist: 180 }, halves);
    const clear = tiles.filter(({ x }) => Math.abs(x - width / 2) > 2.1 * 13);
    expect(clear.length).toBeGreaterThan(50);
    for (const { x, r, b } of clear) expect([r, b]).toEqual(x < width / 2 ? [255, 0] : [0, 255]);
  });

  it('gives the same file from a picture seen before as from one that is new', () => {
    const sample = sampler(detailed);
    const file = (across: number, by = sampler(detailed)) =>
      writeSvg(layMosaic(detailed, settle({ shape: 'blocks', across }), by));
    for (const across of [40, 40, 20, 40]) expect(file(across, sample)).toBe(file(across));
  });

  it('is empty where the picture is clear, and no more than the most tiles for a tall one', () => {
    expect(
      makeMosaic(
        drawn(() => [9, 9, 9, 0]),
        settle({ shape: 'blocks' }),
      ).tiles,
    ).toBe(0);
    const tall = drawn((x, y) => NOISE[(y * 3 + x) % NOISE.length]!, 2, 1000);
    const { tiles } = makeMosaic(tall, settle({ shape: 'blocks', across: 200 }));
    expect(tiles).toBeLessThanOrEqual(MOST_TILES);
    expect(tiles).toBeGreaterThan(400);
  });
});

describe('the setting for it', () => {
  it('goes in the link of this shape, and is left out of any other at its default', () => {
    expect(toLink(settle({ shape: 'blocks' }))).toContain('block=square');
    expect(toLink(DEFAULTS)).not.toContain('block');
    const round = settle({ shape: 'blocks', block: 'round' });
    expect(fromLink(toLink(round))).toEqual(round);
    expect(fromLink('#shape=blocks&block=oval').block).toBe('square');
  });
});
