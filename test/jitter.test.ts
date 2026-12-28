/**
 * Tiles that stray from their pattern. What must hold is that each stays within what was asked, that one setting does
 * not disturb what another decided, and that the picture and its edges survive it.
 */
import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/core/image';
import { layMosaic, MOST_TILES, writeSvg, type DrawnTile, type Scene } from '../src/core/mosaic';
import { seeded } from '../src/core/random';
import { DEFAULTS, fromLink, settle, toLink, type Settings } from '../src/core/settings';
import { SHAPE_IDS } from '../src/core/shapes';
import { cover, TILING_IDS, TILINGS } from '../src/core/tilings';
import { contains, flatten, type P } from './path';

function picture(width: number, height: number, colour: (x: number, y: number) => number[]): Pixels {
  const data = Array.from({ length: width * height }, (_, i) => colour(i % width, Math.floor(i / width))).flat();
  return { width, height, data };
}
const flat = picture(40, 30, () => [120, 130, 140, 255]);

const PITCH = 13;
const lay = (some: Partial<Settings>, image = flat): Scene =>
  layMosaic(image, settle({ ...DEFAULTS, across: 20, variance: 60, ...some }));
const shadeOf = ({ r, g, b }: DrawnTile) => `${r} ${g} ${b}`;
const byPlace = ({ tiles }: Scene) => new Map(tiles.map((tile) => [`${tile.x} ${tile.y}`, tile]));

/** Shapes whose every tile stays in sight wherever it strays, so that tiles can be told by their order. */
const STAYING = ['square', 'puzzle', 'words'] as const;

describe('jitter', () => {
  it.each(STAYING)('moves each tile no further than asked, both ways and evenly: %s', (shape) => {
    const still = lay({ shape }).tiles;
    for (const scatter of [1, 40, 100]) {
      const moved = lay({ shape, scatter }).tiles;
      const by = still.flatMap((tile, i) => [moved[i]!.x - tile.x, moved[i]!.y - tile.y]).map((d) => d / PITCH);
      const most = scatter / 100;
      expect(Math.max(...by)).toBeLessThanOrEqual(most + 1e-9);
      expect(Math.min(...by)).toBeGreaterThanOrEqual(-most - 1e-9);
      expect(Math.max(...by)).toBeGreaterThan(most * 0.95);
      expect(Math.min(...by)).toBeLessThan(-most * 0.95);
      expect(Math.abs(by.reduce((sum, d) => sum + d, 0) / by.length)).toBeLessThan(most * 0.1);
    }
  });

  it('turns each tile no further than asked, either way, on top of its own turn', () => {
    for (const twist of [1, 45, 180]) {
      const turns = lay({ shape: 'hex', twist }).tiles.map(({ turn }) => turn!);
      expect(Math.max(...turns)).toBeLessThanOrEqual(twist);
      expect(Math.min(...turns)).toBeGreaterThanOrEqual(-twist);
      expect(Math.max(...turns)).toBeGreaterThan(twist * 0.95);
      expect(Math.min(...turns)).toBeLessThan(-twist * 0.95);
    }
    const own = byPlace(lay({ shape: 'paint' }));
    const turned = byPlace(lay({ shape: 'paint', twist: 30 }));
    let compared = 0;
    for (const [place, tile] of turned) {
      const by = Math.abs(tile.turn! - own.get(place)!.turn!);
      expect(by).toBeLessThanOrEqual(30);
      if (by > 0) compared++;
    }
    expect(compared).toBeGreaterThan(300);
  });

  it('only shrinks, by no more than asked, and by a share of what the scaling makes it', () => {
    const scales = lay({ shrink: 70 }).tiles.map(({ scale }) => scale);
    expect(Math.max(...scales)).toBeLessThanOrEqual(1);
    expect(Math.min(...scales)).toBeGreaterThanOrEqual(0.3);
    expect(Math.min(...scales)).toBeLessThan(0.35);
    expect(scales).toEqual([...scales].sort((a, b) => a - b));
    const scaled = byPlace(lay({ scaling: 'random' }));
    let compared = 0;
    for (const [place, { scale }] of byPlace(lay({ scaling: 'random', shrink: 50 }))) {
      const share = scale / scaled.get(place)!.scale;
      expect(share).toBeGreaterThanOrEqual(0.5 - 1e-9);
      expect(share).toBeLessThanOrEqual(1);
      compared++;
    }
    expect(compared).toBeGreaterThan(300);
  });

  it.each(STAYING)('leaves the turns, sizes and shades alone as one of them is moved: %s', (shape) => {
    const plain = lay({ shape }).tiles.map(shadeOf);
    // From nought, since a setting that is off must still use up its chance.
    const near = lay({ shape, scatter: 0, twist: 50 }).tiles;
    const far = lay({ shape, scatter: 90, twist: 50 }).tiles;
    plain.forEach((shade, i) => {
      expect(shadeOf(near[i]!)).toBe(shade);
      expect(shadeOf(far[i]!)).toBe(shade);
      expect(far[i]!.turn).toBe(near[i]!.turn);
    });
    const before = byPlace(lay({ shape, scatter: 40, twist: 20 }));
    const shrunk = byPlace(lay({ shape, scatter: 40, twist: 20, shrink: 60 }));
    const turned = byPlace(lay({ shape, scatter: 40, twist: 90 }));
    expect(shrunk.size).toBeGreaterThanOrEqual(plain.length);
    for (const [place, tile] of shrunk) {
      expect(shadeOf(tile)).toBe(shadeOf(before.get(place)!));
      expect(tile.turn).toBe(before.get(place)!.turn);
    }
    expect([...turned.keys()]).toEqual([...before.keys()]);
    for (const [place, tile] of turned) expect(tile.turn).toBeCloseTo(before.get(place)!.turn! * 4.5, 6);
  });

  it('is the same for the same seed, and not for another', () => {
    const loose = { scatter: 30, twist: 30, shrink: 30, variance: 0 };
    const file = (seed: number) => writeSvg(lay({ ...loose, seed }));
    expect(file(5)).toBe(file(5));
    expect(file(5)).not.toBe(file(6));
  });

  // Blocks are larger than a tile, and have a test of their own.
  it.each(SHAPE_IDS.filter((id) => id !== 'blocks'))('takes the colour of where a tile lands: %s', (shape) => {
    const halves = picture(80, 60, (x) => (x < 40 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const { tiles, width } = lay({ shape, scatter: 100, twist: 180, variance: 0 }, halves);
    // The furthest of a spiral's tiles are over four times as large, and many of the rest are about the middle.
    const [reach, enough] = shape === 'spiral' ? [2.5, 80] : [0.6, 250];
    const clear = tiles.filter(({ x }) => Math.abs(x - width / 2) > reach * PITCH);
    expect(clear.length).toBeGreaterThan(enough);
    for (const { x, r, b } of clear) expect([r, b]).toEqual(x < width / 2 ? [255, 0] : [0, 255]);
  });

  it('leaves out a tile that lands on what is clear', () => {
    const cutOut = picture(80, 60, (x) => (x < 40 ? [9, 9, 9, 255] : [0, 0, 0, 0]));
    const { tiles, width } = lay({ shape: 'square', scatter: 100 }, cutOut);
    expect(tiles.length).toBeGreaterThan(100);
    expect(Math.max(...tiles.map(({ x }) => x))).toBeLessThan(width / 2 + PITCH);
  });

  it.each([...TILING_IDS, 'penrose', 'octagon', 'hat', 'blocks'] as const)(
    'leaves the edges no barer than the middle: %s',
    (shape) => {
      const found = { edge: 0, middle: 0 };
      const spots = 300;
      // As much of what is measured to a tile, which in a flat picture is only the largest of the blocks.
      const side = shape === 'blocks' ? 4 : 1;
      // Over several seeds: in any one, whole runs of an edge are bare or crowded together by luck.
      const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
      for (const seed of seeds) {
        const loose = { shape, scatter: 100, twist: 180, gap: 0, across: 40 * side, size: PITCH, seed };
        const { tiles, stamps, width, height } = lay(loose);
        const outlines = stamps.map((stamp) => (stamp.kind === 'path' ? flatten(stamp.d) : []));
        const covered = ([x, y]: P) =>
          tiles.some((tile) => {
            const [dx, dy] = [x - tile.x, y - tile.y];
            if (Math.hypot(dx, dy) > 2 * PITCH * side) return false;
            const angle = (-tile.turn! * Math.PI) / 180;
            const [c, s] = [Math.cos(angle), Math.sin(angle)];
            return contains(outlines[tile.stamp]!, [c * dx - s * dy, s * dx + c * dy]);
          });
        const random = seeded(seed);
        for (let i = 0; i < spots; i++) {
          const [along, inwards] = [random(), random() * 0.5 * PITCH * side];
          const edges: P[] = [
            [along * width, inwards],
            [along * width, height - inwards],
            [inwards, along * height],
            [width - inwards, along * height],
          ];
          if (covered(edges[i % 4]!)) found.edge++;
          if (covered([width * (0.2 + 0.6 * random()), height * (0.2 + 0.6 * random())])) found.middle++;
        }
      }
      const all = spots * seeds.length;
      expect(found.middle / all).toBeGreaterThan(0.3);
      expect(found.edge / all).toBeGreaterThan(found.middle / all - 0.05);
    },
  );

  it('keeps a line that must stay joined where it is, and only thins it', () => {
    const still = lay({ shape: 'hilbert' });
    expect(writeSvg(lay({ shape: 'hilbert', scatter: 100, twist: 180 }))).toBe(writeSvg(still));
    const thinned = lay({ shape: 'hilbert', scatter: 100, twist: 180, shrink: 70 });
    expect(new Set(byPlace(thinned).keys())).toEqual(new Set(byPlace(still).keys()));
    expect(thinned.tiles.every(({ scale, turn }) => scale === 1 && turn === undefined)).toBe(true);
    expect(thinned.stamps.length).toBeGreaterThan(still.stamps.length + 10);
  });

  it.each(['hex', 'tapestry', 'fans'] as const)('does not go far past the most tiles for a sliver: %s', (shape) => {
    const loose = { shape, across: 200, scatter: 100, twist: 180 };
    // As thin as a picture can be once the page has made it no more than 1024 long.
    const sliver = picture(1, 1024, () => [1, 2, 3, 255]);
    const { tiles } = lay(loose, sliver);
    expect(tiles.length).toBeGreaterThan(MOST_TILES * 0.8);
    expect(tiles.length).toBeLessThan(MOST_TILES * 1.2);
    const dot = picture(1, 1, () => [1, 2, 3, 255]);
    expect(lay({ ...loose, across: 2 }, dot).tiles.length).toBeGreaterThan(3);
  });
});

describe('a cover for tiles that stray', () => {
  it.each(TILING_IDS)('begins with the plain one, and adds each tile round it once: %s', (id) => {
    const plain = cover(TILINGS[id], 9, 7, 1.75);
    const wide = cover(TILINGS[id], 9, 7, 1.75, true);
    expect(wide.slice(0, plain.length)).toEqual(plain);
    expect(wide.length).toBeGreaterThan(plain.length);
    expect(new Set(wide.map(({ x, y }) => `${x.toFixed(6)} ${y.toFixed(6)}`)).size).toBe(wide.length);
  });
});

describe('the settings for it', () => {
  it('are left out of a link while they are nought, and come back as they went', () => {
    expect(toLink(DEFAULTS)).not.toMatch(/scatter|twist|shrink/);
    const loose = settle({ scatter: 12, twist: 34, shrink: 56 });
    expect(toLink(loose)).toContain('scatter=12&twist=34&shrink=56');
    expect(fromLink(toLink(loose))).toEqual(loose);
  });

  it('are held to their limits, whatever the link says', () => {
    expect(fromLink('#scatter=1e9&twist=999&shrink=99')).toMatchObject({ scatter: 100, twist: 180, shrink: 70 });
    expect(fromLink('#scatter=-1&twist=-5&shrink=-9')).toMatchObject({ scatter: 0, twist: 0, shrink: 0 });
    expect(fromLink('#scatter=lots&twist=&shrink=NaN')).toEqual(DEFAULTS);
  });
});
