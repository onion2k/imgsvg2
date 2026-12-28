import { describe, expect, it } from 'vitest';
import { sampler, greyPicture, type Pixels } from '../src/core/image';
import { acrossWithin, makeMosaic, MOST_TILES } from '../src/core/mosaic';
import { DEFAULTS, fromLink, settle, toLink, type Settings } from '../src/core/settings';
import { SHAPE_IDS } from '../src/core/shapes';

type Rgba = [number, number, number, number];

function picture(width: number, height: number, colour: (x: number, y: number) => Rgba): Pixels {
  const data: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.push(...colour(x, y));
  return { width, height, data };
}

const flat = (...colour: Rgba) => picture(20, 20, () => colour);
const settings = (some: Partial<Settings>): Settings => settle({ ...DEFAULTS, variance: 0, ...some });
const uses = (svg: string) =>
  [...svg.matchAll(/<use [^>]*translate\((\S+) (\S+)\)(?: rotate\(\S+\))?(?: scale\((\S+)\))?" fill="(#\w+)"/g)].map(
    (m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      scale: Number(m[3] ?? 1),
      fill: m[4]!,
    }),
  );

describe('the mosaic', () => {
  it.each(SHAPE_IDS)('keeps the picture its own proportions: %s', (shape) => {
    const made = makeMosaic(
      picture(60, 30, () => [9, 9, 9, 255]),
      settings({ shape, across: 20, size: 10, gap: 2 }),
    );
    expect(made.width).toBe(240);
    expect(made.height).toBe(120);
  });

  it.each(SHAPE_IDS)('puts each colour where it is in the picture: %s', (shape) => {
    const quarters = picture(80, 80, (x, y) => [x < 40 ? 0 : 255, y < 40 ? 0 : 255, 0, 255]);
    const made = makeMosaic(quarters, settings({ shape, across: 24, size: 10, gap: 0 }));
    const middle = made.width / 2;
    // The furthest of a spiral's tiles are some four times as large, and many of the rest are about the middle.
    const reach = shape === 'spiral' ? 22 : 12;
    const clear = uses(made.svg).filter((t) => Math.abs(t.x - middle) > reach && Math.abs(t.y - middle) > reach);
    // A flat picture takes only the largest blocks.
    const enough: Partial<Record<typeof shape, number>> = { blocks: 30, spiral: 120 };
    expect(clear.length).toBeGreaterThan(enough[shape] ?? 300);
    for (const t of clear) expect(t.fill).toBe(`#${t.x < middle ? '00' : 'ff'}${t.y < middle ? '00' : 'ff'}00`);
  });

  it('is the same every time for the same seed, and not for another', () => {
    const image = greyPicture(60, 40);
    const make = (seed: number) => makeMosaic(image, settings({ variance: 40, scaling: 'random', seed })).svg;
    expect(make(3)).toBe(make(3));
    expect(make(3)).not.toBe(make(4));
  });

  it('gives exactly the colour of the picture when the variance is nought', () => {
    const fills = new Set(uses(makeMosaic(flat(18, 52, 86, 255), settings({})).svg).map((t) => t.fill));
    expect([...fills]).toEqual(['#123456']);
  });

  it('keeps shades in range at both ends', () => {
    for (const level of [0, 255]) {
      const { svg, tiles } = makeMosaic(flat(level, level, level, 255), settings({ variance: 128 }));
      const found = uses(svg);
      expect(found).toHaveLength(tiles);
      for (const t of found) expect(t.fill).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('draws black tiles small or not at all when brighter is bigger', () => {
    const black = flat(0, 0, 0, 255);
    expect(makeMosaic(black, settings({ scaling: 'strong' })).tiles).toBe(0);
    expect(uses(makeMosaic(black, settings({ scaling: 'soft' })).svg).every((t) => t.scale === 0.25)).toBe(true);
  });

  it('puts bigger tiles on top', () => {
    const scales = uses(makeMosaic(greyPicture(60, 40), settings({ scaling: 'random' })).svg).map((t) => t.scale);
    expect(scales.length).toBeGreaterThan(500);
    expect(scales).toEqual([...scales].sort((a, b) => a - b));
  });

  it('leaves out what is transparent, and does not let its hidden colour into what is next to it', () => {
    const cutOut = picture(40, 40, (x) => (x < 21 ? [200, 100, 50, 255] : [0, 255, 0, 0]));
    const found = uses(makeMosaic(cutOut, settings({ shape: 'square', across: 10 })).svg);
    expect(found).toHaveLength(60);
    expect(new Set(found.map((t) => t.fill))).toEqual(new Set(['#c86432']));
  });

  it('draws a background only when there is one', () => {
    expect(makeMosaic(flat(1, 1, 1, 255), settings({ background: 'white' })).svg).toContain('<rect');
    expect(makeMosaic(flat(1, 1, 1, 255), settings({ background: 'none' })).svg).not.toContain('<rect');
  });

  it('manages a single pixel and a sliver, and says when it drew fewer tiles across', () => {
    expect(
      makeMosaic(
        picture(1, 1, () => [1, 2, 3, 255]),
        settings({}),
      ).tiles,
    ).toBeGreaterThan(0);
    const tall = makeMosaic(
      picture(2, 2000, () => [1, 2, 3, 255]),
      settings({ across: 200 }),
    );
    expect(tall.across).toBe(7);
    expect(tall.tiles).toBeLessThan(MOST_TILES * 1.2);
    expect(acrossWithin(48, 1)).toBe(48);
  });
});

describe('the sampler', () => {
  it('averages the box it is asked for', () => {
    const sample = sampler(picture(4, 1, (x) => [x * 10, 0, 0, 255]));
    expect(sample(2, 0.5, 2).r).toBeCloseTo(15);
    expect(sample(-5, 0.5, 1).r).toBe(0);
    expect(sample(50, 0.5, 1).r).toBe(30);
  });
});

describe('settings in a link', () => {
  it('come back as they went', () => {
    const chosen = settle({
      shape: 'fans',
      across: 77,
      size: 9,
      gap: 3,
      variance: 0,
      scaling: 'soft',
      background: 'none',
      seed: 42,
    });
    expect(chosen.variance).toBe(0);
    expect(fromLink(`#${toLink(chosen)}`)).toEqual(chosen);
  });

  it('fall back to the defaults for anything unknown', () => {
    expect(fromLink('')).toEqual(DEFAULTS);
    expect(fromLink('#shape=constructor&across=lots&size=&background="/><script>&scaling=toString')).toEqual(DEFAULTS);
  });

  it('are held to their limits, and the gap to the size of the tile', () => {
    const extreme = fromLink('#across=1e9&size=4&gap=19&variance=-5&seed=0');
    expect(extreme).toMatchObject({ across: 200, size: 4, gap: 2, variance: 0, seed: 1 });
  });
});
