/**
 * Which way tiles lie. A contour is judged against edges whose direction is known because the picture was drawn from it,
 * and never against the code that finds them.
 */
import { describe, expect, it } from 'vitest';
import { flowField, FLOWS, type Field, type Flow } from '../src/core/flow';
import { sampler, type Pixels } from '../src/core/image';
import { layMosaic, writeSvg } from '../src/core/mosaic';
import { DEFAULTS, fromLink, settle, toLink, type Settings } from '../src/core/settings';
import { SHAPE_IDS, SHAPES } from '../src/core/shapes';

type Shade = (x: number, y: number) => number | [number, number];
/** A grey picture, from the grey at each pixel and, where it matters, the alpha. */
function picture(width: number, height: number, shade: Shade): Pixels {
  const data = Array.from({ length: width * height }, (_, i) => {
    const found = shade(i % width, Math.floor(i / width));
    const [grey, alpha] = typeof found === 'number' ? [found, 255] : found;
    return [grey, grey, grey, alpha];
  }).flat();
  return { width, height, data };
}

const ACROSS = 40;
const DOWN = 30;
const PER = 8;
/** Level where there is no way to go, as a tile is laid. */
const levelled =
  (at: Field) =>
  (x: number, y: number): number =>
    at(x, y) ?? 0;
const field = (kind: Exclude<Flow, 'none'>, image: Pixels, seed = 1) =>
  levelled(
    flowField(kind, {
      sample: sampler(image),
      across: image.width / PER,
      down: image.height / PER,
      perTile: PER,
      seed,
    }),
  );
const drawn = (shade: Shade) => picture(ACROSS * PER, DOWN * PER, shade);

/** How far apart two lines lie, which have no head or tail: from 0 to 90. */
const between = (a: number, b: number) => {
  const by = (((a - b) % 180) + 180) % 180;
  return Math.min(by, 180 - by);
};
const DEG = 180 / Math.PI;
const spots = Array.from({ length: ACROSS * DOWN }, (_, i) => [(i % ACROSS) + 0.5, Math.floor(i / ACROSS) + 0.5]);

describe('contours', () => {
  it.each([0, 10, 27, 45, 63, 80, 90, 110, 117, 135, 140, 160, 170])(
    'lie along a straight edge at %i degrees, everywhere',
    (angle) => {
      const [nx, ny] = [-Math.sin(angle / DEG), Math.cos(angle / DEG)];
      const at = field(
        'contours',
        drawn((x, y) => ((x + 0.5 - 20 * PER) * nx + (y + 0.5 - 15 * PER) * ny > 0 ? 230 : 40)),
      );
      // Far from the edge as well: a flat part has no direction of its own, and takes the nearest.
      for (const [x, y] of spots) expect(between(at(x!, y!), angle), `at ${x}, ${y}`).toBeLessThan(3);
    },
  );

  it('lie along rings', () => {
    const at = field(
      'contours',
      drawn((x, y) => 128 + 90 * Math.sin(Math.hypot(x + 0.5 - 20 * PER, y + 0.5 - 15 * PER) / 20)),
    );
    const off = spots
      .filter(([x, y]) => Math.hypot(x! - 20, y! - 15) > 3)
      .map(([x, y]) => between(at(x!, y!), Math.atan2(y! - 15, x! - 20) * DEG + 90))
      .sort((a, b) => a - b);
    expect(off.length).toBeGreaterThan(1000);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(3);
  });

  it('are found afresh for another size of tile, though the picture is the same', () => {
    const image = drawn((x, y) => (x * y) % 251);
    const sample = sampler(image);
    const size = (across: number) => ({ sample, across, down: (across * 3) / 4, perTile: 320 / across, seed: 1 });
    const kept = [40, 20, 40].map((across) => levelled(flowField('contours', size(across))));
    const fresh = [40, 20].map((across) =>
      levelled(flowField('contours', { ...size(across), sample: sampler(image) })),
    );
    const turns = (at: (x: number, y: number) => number) => spots.map(([x, y]) => at(x! / 2, y! / 2));
    expect(turns(kept[0]!)).toEqual(turns(fresh[0]!));
    expect(turns(kept[1]!)).toEqual(turns(fresh[1]!));
    expect(turns(kept[2]!)).toEqual(turns(fresh[0]!));
  });

  it('are never upside down', () => {
    const at = field(
      'contours',
      drawn((x, y) => (x * y) % 251),
    );
    const turns = spots.map(([x, y]) => at(x!, y!));
    expect(Math.min(...turns)).toBeGreaterThanOrEqual(-90);
    expect(Math.max(...turns)).toBeLessThanOrEqual(90);
    expect(new Set(turns.map(Math.round)).size).toBeGreaterThan(20);
  });

  it.each([
    ['flat', drawn(() => 173)],
    ['one pixel', picture(1, 1, () => 90)],
    ['wholly clear', drawn((x) => [x % 256, 0])],
  ])('leave tiles upright where the picture has none: %s', (_, image) => {
    const at = field('contours', image);
    for (const [x, y] of spots) expect(at(x!, y!)).toBe(0);
  });

  it('follow the outline of a cut-out, whatever is hidden in what is clear', () => {
    const at = field(
      'contours',
      drawn((x, y) => (x > y ? [200, 255] : [(x * 7) % 256, 0])),
    );
    for (const [x, y] of spots) if (Math.abs(x! - y!) < 3 && x! < 29) expect(between(at(x!, y!), 45)).toBeLessThan(5);
  });

  it('follow where a picture of one colour grows fainter', () => {
    const at = field(
      'contours',
      drawn((x, y) => [200, x > y ? 255 : 80]),
    );
    for (const [x, y] of spots) if (Math.abs(x! - y!) < 3 && x! < 29) expect(between(at(x!, y!), 45)).toBeLessThan(5);
  });

  it('do not jump in a flat part, far from any edge', () => {
    // One small mark in the corner of an empty sky.
    const at = field(
      'contours',
      drawn((x, y) => (x + 2 * y < 60 ? 30 : 220)),
    );
    for (let y = 5; y < DOWN - 1; y++) {
      for (let x = 10; x < ACROSS - 1; x++) {
        const here = at(x + 0.5, y + 0.5);
        expect(between(here, at(x + 1.5, y + 0.5))).toBeLessThan(15);
        expect(between(here, at(x + 0.5, y + 1.5))).toBeLessThan(15);
      }
    }
  });
});

describe('the other flows', () => {
  const grey = drawn(() => 128);

  it('swirl runs round the middle', () => {
    const at = field('swirl', grey);
    expect(at(20, 5)).toBeCloseTo(0);
    expect(at(35, 15)).toBeCloseTo(90);
    expect(at(20, 25)).toBeCloseTo(180);
    for (const [x, y] of spots) {
      const [dx, dy] = [x! - 20, y! - 15];
      const turn = at(x!, y!) / DEG;
      expect(dx * Math.cos(turn) + dy * Math.sin(turn)).toBeCloseTo(0, 6);
    }
  });

  it('waves are smooth, go both ways, and grow from the seed', () => {
    const at = field('waves', grey);
    const turns = spots.map(([x, y]) => at(x!, y!));
    expect(Math.max(...turns)).toBeGreaterThan(40);
    expect(Math.min(...turns)).toBeLessThan(-40);
    expect(Math.max(...turns.map(Math.abs))).toBeLessThanOrEqual(120);
    // Across the whole numbers, where the swells meet.
    for (const [x, y] of spots) {
      expect(Math.abs(at(x! - 0.45, y!) - at(x! - 0.55, y!))).toBeLessThan(6);
      expect(Math.abs(at(x!, y! - 0.45) - at(x!, y! - 0.55))).toBeLessThan(6);
    }
    expect(field('waves', grey)(7, 9)).toBe(at(7, 9));
    expect(field('waves', grey, 2)(7, 9)).not.toBe(at(7, 9));
  });
});

describe('a mosaic that flows', () => {
  const slope = drawn((x, y) => ((x + 0.5 - 160) * 0.5 + (y + 0.5 - 120) * 0.866 > 0 ? 220 : 60));
  const lay = (some: Partial<Settings>, image = slope) =>
    layMosaic(image, settle({ ...DEFAULTS, across: ACROSS, variance: 0, ...some }));
  const FLOWING = ['contours', 'swirl', 'waves'] as const;

  it('has every kind there is to choose', () => {
    expect(Object.keys(FLOWS)).toEqual(['none', ...FLOWING]);
  });

  it.each(SHAPE_IDS.filter((id) => !SHAPES[id].joined && id !== 'paint'))(
    'turns each tile to the edge: %s',
    (shape) => {
      const { tiles } = lay({ shape, flow: 'contours' });
      // Blocks are few where there is nothing to either side of the edge.
      expect(tiles.length).toBeGreaterThan(shape === 'blocks' ? 300 : 900);
      for (const { turn } of tiles) expect(between(turn!, -30)).toBeLessThan(3);
    },
  );

  it('lays strokes along the flow in place of their own direction, and a little apart', () => {
    for (const direction of ['around', 'slant', 'random'] as const) {
      const off = lay({ shape: 'paint', flow: 'contours', direction }).tiles.map(({ turn }) => between(turn!, -30));
      expect(off.length).toBeGreaterThan(900);
      expect(Math.max(...off)).toBeLessThan(13);
      expect(Math.max(...off)).toBeGreaterThan(8);
    }
  });

  it('adds what is left to chance on top', () => {
    const turns = lay({ flow: 'contours', twist: 20 }).tiles.map(({ turn }) => between(turn!, -30));
    expect(Math.max(...turns)).toBeGreaterThan(17);
    expect(Math.max(...turns)).toBeLessThan(23);
  });

  it.each(FLOWING)('takes the flow where a tile lands: %s', (flow) => {
    const at = levelled(flowField(flow, { sample: sampler(slope), across: ACROSS, down: DOWN, perTile: PER, seed: 1 }));
    const { tiles } = lay({ shape: 'square', flow, scatter: 100 });
    for (const { x, y, turn } of tiles) expect(turn).toBeCloseTo(at(x / 13, y / 13), 6);
  });

  it.each(FLOWING)('leaves the joined line as it is: %s', (flow) => {
    expect(writeSvg(lay({ shape: 'hilbert', flow }))).toBe(writeSvg(lay({ shape: 'hilbert' })));
  });

  it('draws one pixel and the thinnest sliver', () => {
    for (const flow of FLOWING) {
      expect(
        lay(
          { flow, across: 2 },
          picture(1, 1, () => 9),
        ).tiles.length,
      ).toBeGreaterThan(2);
      expect(
        lay(
          { flow, across: 200 },
          picture(1, 1024, (_, y) => y % 256),
        ).tiles.length,
      ).toBeLessThan(72_000);
      expect(
        lay(
          { flow, across: 200 },
          picture(1024, 1, (x) => x % 256),
        ).tiles.length,
      ).toBeGreaterThan(200);
    }
  });

  it('is kept in the link, left out when there is none, and refused when unknown', () => {
    expect(toLink(DEFAULTS)).not.toContain('flow');
    expect(fromLink(toLink(settle({ flow: 'waves' }))).flow).toBe('waves');
    expect(fromLink('#flow=constructor')).toEqual(DEFAULTS);
  });
});
