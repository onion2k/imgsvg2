/** One picture made from another's tiles: which goes where, and the still picture they make. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/core/image';
import { toLab, toRgb } from '../src/core/lab';
import { layMosaic, writeSvg, type DrawnTile, type Scene } from '../src/core/mosaic';
import { croppedLike, laySecond, matcher, rebuilt, TRIES } from '../src/core/rebuild';
import { settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS } from '../src/core/shapes';
import { bright, partClear, ring } from './pictures';

const image = bright();

function pair(some: Partial<Settings>, first: Pixels = image, second: Pixels = ring()) {
  const settings = settle({ across: 44, ...some });
  const from = layMosaic(first, settings);
  const to = laySecond(croppedLike(second, first), settings);
  return { settings, from, to };
}

function make(some: Partial<Settings>, first?: Pixels, second?: Pixels) {
  const { from, to, settings } = pair(some, first, second);
  const match = matcher(from, to, settings.seed);
  while (!match.work(100_000));
  return { from, to, match, ...rebuilt(from, to, match.source) };
}

const lightness = ({ r, g, b }: DrawnTile) => {
  const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * x! + 0.7152 * y! + 0.0722 * z!;
};
/** Each tile's place in order of brightness, from 0 to 1, those alike sharing the middle of theirs. */
function ranks(tiles: readonly DrawnTile[]): number[] {
  const lights = tiles.map(lightness);
  const sorted = [...lights].sort((a, b) => a - b);
  return lights.map((light) => (sorted.indexOf(light) + sorted.lastIndexOf(light)) / 2 / (sorted.length - 1));
}
/** By where it is, since the tiles may be stacked in another order. */
const key = ({ x, y }: DrawnTile) => `${x} ${y}`;
/** How far each place's rank is, on average, from the second picture's there. */
function misplaced(scene: Scene, to: Scene): number {
  const wanted = new Map(ranks(to.tiles).map((rank, i) => [key(to.tiles[i]!), rank]));
  const had = ranks(scene.tiles);
  return had.reduce((sum, rank, i) => sum + Math.abs(rank - wanted.get(key(scene.tiles[i]!))!), 0) / had.length;
}

describe('every shape', () => {
  it.each(SHAPE_IDS)('is made again from its own tiles, each used once: %s', (shape) => {
    const { from, to, scene, source } = make({ shape });
    expect(scene.tiles).toHaveLength(to.tiles.length);
    if (from.tiles.length === to.tiles.length) expect(new Set(source).size).toBe(from.tiles.length);
    else expect(shape).toBe('blocks');
    scene.tiles.forEach((tile, i) => {
      const { r, g, b, a, set, scale } = from.tiles[source[i]!]!;
      expect(tile).toMatchObject({ r, g, b, a });
      expect(tile.set ?? tile.scale).toBe(set ?? scale);
    });
    expect(misplaced(scene, to)).toBeLessThan(0.04);
  });

  it.each(SHAPE_IDS)('writes the file it always has: %s', (shape) => {
    const cases: Partial<Settings>[] = [{}, { gap: 0, scaling: 'soft', seed: 7 }];
    const hashes = cases.map((some) =>
      createHash('sha256')
        .update(writeSvg(make({ across: 24, ...some, shape }).scene))
        .digest('hex')
        .slice(0, 16),
    );
    expect(hashes).toMatchSnapshot();
  });
});

describe('a tile', () => {
  it.each(['penrose', 'pentagon', 'creatures', 'words', 'truchet', 'triangle'] as const)(
    'goes only where its own outline is: %s',
    (shape) => {
      const { from, scene, source } = make({ shape, creature: 'cats' });
      scene.tiles.forEach((tile, i) => expect(from.tiles[source[i]!]!.stamp).toBe(tile.stamp));
    },
  );

  it('goes anywhere where few are like it, as at the edges of a puzzle', () => {
    const { from, to, scene, source } = make({ shape: 'puzzle', across: 110 });
    const like = scene.tiles.filter((tile, i) => from.tiles[source[i]!]!.stamp === tile.stamp).length;
    expect(like).toBeLessThan(to.tiles.length);
    // Most are of a kind there are many of, and keep to it.
    expect(like).toBeGreaterThan(to.tiles.length / 2);
  });

  it('keeps its size with its colour, and the larger still lie over the smaller', () => {
    const { from, scene, source } = make({ shape: 'hex', scaling: 'strong' });
    const scales = scene.tiles.map(({ scale }) => scale);
    expect(scales).toEqual([...scales].sort((a, b) => a - b));
    scene.tiles.forEach((tile, i) => expect(tile.scale).toBe(from.tiles[source[i]!]!.scale));
  });

  it('of a spiral takes the size of its place, and the dot is made of the dot', () => {
    const { from, to, scene, source } = make({ shape: 'spiral', scaling: 'soft' });
    const places = new Map(to.tiles.map((tile) => [key(tile), tile]));
    scene.tiles.forEach((tile, i) => {
      const place = places.get(key(tile))!;
      const old = from.tiles[source[i]!]!;
      expect(tile.fixed).toBe(old.fixed);
      if (!tile.fixed) expect(tile.scale / tile.set!).toBeCloseTo(place.scale / place.set!, 10);
    });
  });
});

describe('the match', () => {
  it('is the same however it is cut up, and starts from brightness alone', () => {
    const { from, to, settings } = pair({});
    const [whole, cut] = [matcher(from, to, settings.seed), matcher(from, to, settings.seed)];
    expect(misplaced(rebuilt(from, to, whole.source).scene, to)).toBeLessThan(0.02);
    expect(whole.work(Infinity)).toBe(true);
    let turns = 1;
    while (!cut.work(777)) turns++;
    expect(turns).toBe(Math.ceil((to.tiles.length * TRIES) / 777));
    expect(cut.source).toEqual(whole.source);
  });

  it('brings the colours nearer than brightness alone does', () => {
    const { from, to, settings } = pair({ variance: 0 }, image, bright(90, 120));
    const match = matcher(from, to, settings.seed);
    const off = () =>
      to.tiles.reduce((sum, { r, g, b }, i) => {
        const tile = from.tiles[match.source[i]!]!;
        return sum + Math.abs(tile.r - tile.g - r + g) + Math.abs(tile.b - tile.g - b + g);
      }, 0);
    const before = off();
    match.work(Infinity);
    expect(off()).toBeLessThan(before / 2);
  });
});

describe('scenes made by hand', () => {
  /** So many tiles with one outline and then so many with another, light and dark by turns. */
  const scene = (ones: number, others: number): Scene => {
    const { from } = pair({ shape: 'triangle' });
    const tiles = Array.from({ length: ones + others }, (_, i) => ({
      ...from.tiles[0]!,
      x: i,
      stamp: i < ones ? 0 : 1,
      r: (i * 37) % 256,
    }));
    return { ...from, tiles };
  };

  it('use every tile once though there are more of an outline in one than in the other', () => {
    const [from, to] = [scene(300, 150), scene(150, 300)];
    const match = matcher(from, to, 1);
    match.work(Infinity);
    expect(new Set(match.source).size).toBe(450);
  });
});

it('goes by the second picture as it is, not by the shades it would be given', () => {
  const { to, settings } = pair({ variance: 100 });
  const calm = laySecond(croppedLike(ring(), image), { ...settings, variance: 0 });
  expect(to.tiles).toEqual(calm.tiles);
});

describe('recolouring', () => {
  /** How far one is from the other in lightness, and in colour alone. */
  const apart = (one: DrawnTile, other: DrawnTile) => {
    const [a, b] = [toLab(one.r, one.g, one.b), toLab(other.r, other.g, other.b)];
    return { light: Math.abs(a[0] - b[0]), colour: Math.hypot(a[1] - b[1], a[2] - b[2]) };
  };
  const recoloured = (some: Partial<Settings>, by: number, first?: Pixels) => {
    const { from, to, match } = make(some, first);
    const { scene, source } = rebuilt(from, to, match.source, by);
    const places = new Map(to.tiles.map((tile) => [key(tile), tile]));
    const each = scene.tiles.map((tile, i) => ({ tile, own: from.tiles[source[i]!]!, place: places.get(key(tile))! }));
    return { from, to, scene, each };
  };

  it('goes from a colour to how it looks and back to the same colour', () => {
    for (let r = 0; r < 256; r += 15)
      for (let g = 0; g < 256; g += 15)
        for (let b = 0; b < 256; b += 15) {
          const back = toRgb(...toLab(r, g, b));
          for (const [i, was] of [r, g, b].entries()) expect(Math.abs(back[i]! - was)).toBeLessThanOrEqual(1);
        }
    // Brighter than there is comes out as bright as can be.
    expect(toRgb(100, 90, 90).every((value) => value >= 0 && value <= 255 && Number.isInteger(value))).toBe(true);
  });

  it('is not done where it is not asked for', () => {
    const { from, to, match } = make({ scaling: 'soft' });
    expect(rebuilt(from, to, match.source, 0)).toEqual(rebuilt(from, to, match.source));
  });

  it.each(SHAPE_IDS)('is all the way the second picture itself: %s', (shape) => {
    const { to, scene } = recoloured({ shape, scaling: 'soft', variance: 0 }, 1);
    const look = ({ x, y, r, g, b, stamp, scale }: DrawnTile) => [x, y, r, g, b, stamp, scale.toFixed(9)].join(' ');
    expect(scene.tiles.map(look).sort()).toEqual(to.tiles.map(look).sort());
  });

  it('is halfway as light and dark as the second, and half way to its colours', () => {
    const { each } = recoloured({ variance: 0 }, 0.5);
    let [light, colour, was] = [0, 0, 0];
    for (const { tile, own, place } of each) {
      light += apart(tile, place).light / each.length;
      colour += apart(tile, place).colour / each.length;
      was += apart(own, place).colour / each.length;
    }
    // A few colours are more than a screen can show, and are taken in.
    expect(light).toBeLessThan(1.5);
    expect(colour / was).toBeGreaterThan(0.4);
    expect(colour / was).toBeLessThan(0.6);
  });

  it('comes nearer the more there is of it', () => {
    const off = [0, 0.25, 0.5, 0.75, 1].map((by) => {
      const { each } = recoloured({ variance: 0 }, by);
      return each.reduce((sum, { tile, place }) => {
        const { light, colour } = apart(tile, place);
        return sum + Math.hypot(light, colour);
      }, 0);
    });
    for (let i = 1; i < off.length; i++) expect(off[i]).toBeLessThan(off[i - 1]! * 0.85);
  });

  it('leaves each tile its own shade', () => {
    const { each } = recoloured({ variance: 60 }, 1);
    const shades = each.map(({ tile, place }) => tile.g - place.g);
    expect(Math.max(...shades)).toBeGreaterThan(20);
    expect(Math.min(...shades)).toBeLessThan(-8);
    expect(Math.max(...shades.map(Math.abs))).toBeLessThanOrEqual(31);
  });

  it('takes a tile from a faint picture to as solid as the second is there, and no further than is asked', () => {
    const faint = { ...image, data: Uint8ClampedArray.from(image.data, (value, i) => (i % 4 === 3 ? 51 : value)) };
    for (const [by, a] of [
      [0, 0.2],
      [0.5, 0.6],
      [1, 1],
    ] as const)
      // prettier-ignore
      for (const { tile } of recoloured({}, by, faint).each) expect(tile.a).toBeCloseTo(a, 6);
  });

  it('gives a tile the size that goes with how light it now is', () => {
    for (const shape of ['hex', 'spiral', 'blocks'] as const) {
      for (const { tile, place } of recoloured({ shape, scaling: 'strong' }, 0.5).each)
        expect(tile.scale).toBeCloseTo(place.scale, 9);
    }
  });

  it('stacks the tiles by their new sizes', () => {
    const { scene } = recoloured({ shape: 'hex', scaling: 'strong' }, 0.5);
    const scales = scene.tiles.map(({ scale }) => scale);
    expect(scales).toEqual([...scales].sort((a, b) => a - b));
  });
});

describe('unlike pictures', () => {
  it('crops the second to the shape of the first, from its middle', () => {
    // Stripes of one colour to a tenth of its width.
    const stripes = {
      width: 100,
      height: 20,
      data: Uint8ClampedArray.from({ length: 100 * 20 * 4 }, (_, i) =>
        i % 4 === 3 ? 255 : Math.floor((Math.floor(i / 4) % 100) / 10) * 20,
      ),
    };
    const cropped = croppedLike(stripes, { width: 30, height: 30 });
    expect(cropped.width).toBe(cropped.height);
    const row = Array.from({ length: cropped.width }, (_, x) => cropped.data[x * 4]);
    expect([...new Set(row)]).toEqual([80, 100]);
    expect(row.filter((value) => value === 80)).toHaveLength(cropped.width / 2);
  });

  it.each([
    [3, 1000],
    [1000, 3],
    [1, 1],
    [641, 427],
  ])('has the same places as a first picture of %i by %i', (width, height) => {
    const { from, to } = pair({ shape: 'penrose', across: 12 }, bright(width, height), ring());
    expect(to.tiles.map(key)).toEqual(from.tiles.map(key));
    expect([to.width, to.height]).toEqual([from.width, from.height]);
  });

  it('uses some twice where the first has too few, and leaves some out where it has too many', () => {
    const few = make({ shape: 'penrose', across: 80 }, partClear(image, 0.5));
    expect(few.scene.tiles).toHaveLength(few.to.tiles.length);
    expect(few.from.tiles.length).toBeLessThan(few.to.tiles.length);
    expect(new Set(few.source).size).toBe(few.from.tiles.length);
    few.scene.tiles.forEach((tile, i) => expect(few.from.tiles[few.source[i]!]!.stamp).toBe(tile.stamp));

    const many = make({ shape: 'penrose', across: 80 }, image, partClear(ring(), 0.5));
    expect(many.scene.tiles.length).toBeLessThan(many.from.tiles.length);
    expect(new Set(many.source).size).toBe(many.scene.tiles.length);
    expect(misplaced(few.scene, few.to)).toBeLessThan(0.04);
    expect(misplaced(many.scene, many.to)).toBeLessThan(0.04);
  });

  it('makes nothing of a picture that is all clear, either way', () => {
    expect(make({}, partClear(image, 1)).scene.tiles).toEqual([]);
    expect(make({}, image, partClear(ring(), 1)).scene.tiles).toEqual([]);
  });

  it('takes one colour, one tile and the same picture twice', () => {
    expect(make({}, image, bright(1, 1)).scene.tiles.length).toBeGreaterThan(1000);
    expect(make({ shape: 'square', across: 2 }, bright(50, 1)).scene.tiles.length).toBeGreaterThan(0);
    const { from, scene } = make({ variance: 0 }, image, image);
    const off = scene.tiles.map(({ r, g, b }, i) => {
      const old = from.tiles[i]!;
      return (Math.abs(r - old.r) + Math.abs(g - old.g) + Math.abs(b - old.b)) / 3;
    });
    expect(off.reduce((sum, one) => sum + one, 0) / off.length).toBeLessThan(16);
  });
});

it.each<[string, Partial<Settings>]>([
  ['contours', { shape: 'hex', flow: 'contours' }],
  ['steered lines', { shape: 'truchet', flow: 'contours' }],
  ['loose tiles', { shape: 'hex', scatter: 60, twist: 60, shrink: 40 }],
  ['thick and thin lines', { shape: 'hilbert', scaling: 'strong' }],
  ['no gap', { shape: 'creatures', creature: 'lizards', gap: 0 }],
])('looks like the second picture with %s', (_, some) => {
  const { scene, to } = make(some);
  expect(misplaced(scene, to)).toBeLessThan(0.04);
});
