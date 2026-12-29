/** Tiles that follow a clip: for any frame of it they are those of a mosaic laid from that frame alone. */
import { describe, expect, it } from 'vitest';
import { sampler, totalsFor, type Pixels } from '../src/core/image';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { passing } from '../src/core/passing';
import { laySecond, matcher, rebuilt } from '../src/core/rebuild';
import { settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS, SHAPES } from '../src/core/shapes';
import { bright, partClear, ring } from './pictures';

const plain = (width = 120, height = 90, level = 0): Pixels => ({
  width,
  height,
  data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : level)),
});
/**
 * Where each tile is and all that is seen of it, but not in what order. What cannot be seen is left out, and a stamp is
 * told by what it is, as numbers are given out in the order they are asked for.
 */
const looks = ({ stamps }: Scene, tiles: readonly DrawnTile[]) =>
  tiles
    .filter(({ a, scale }) => a >= 1 / 255 && scale > 0)
    .map(({ x, y, turn, scale, stamp, r, g, b, a }) => {
      const by = [x, y, turn ?? 0, scale, a].map((value) => (Math.round(value * 1e6) / 1e6 + 0).toFixed(6));
      return [...by, r, g, b, JSON.stringify(stamps[stamp])].join(' ');
    })
    .sort();

function follows(start: Pixels, frames: readonly Pixels[], settings: Settings) {
  const by = passing(layMosaic(start, settings), settings, start.width);
  const totals = totalsFor(start);
  for (const frame of frames) {
    const laid = layMosaic(frame, settings);
    expect(looks(by.scene, by.see(sampler(frame, totals)))).toEqual(looks(laid, laid.tiles));
  }
}

const LAID = SHAPE_IDS.filter((shape) => !SHAPES[shape].sized);

describe.each(LAID)('%s', (shape) => {
  const frames = [ring(120, 90), plain(), partClear(bright()), plain(120, 90, 255), bright()];
  it.each(['none', 'soft', 'strong'] as const)('is as if laid from each frame, scaled: %s', (scaling) => {
    follows(bright(), frames, settle({ shape, across: 14, scaling, shrink: 20, variance: 30 }));
  });

  it('has tiles come in that the first frame left out', () => {
    follows(plain(), [bright(), plain(), ring(120, 90)], settle({ shape, across: 14, scaling: 'strong' }));
    follows(partClear(plain(), 1), [bright()], settle({ shape, across: 14, scaling: 'soft' }));
  });

  // A Truchet that is steered keeps the lines it was laid with.
  it.skipIf(SHAPES[shape].steers)('turns along the edges of each frame', () => {
    const settings = settle({ shape, across: 14, scatter: 20, twist: 10, flow: 'contours' });
    follows(bright(), [ring(120, 90), plain(), bright()], settings);
    follows(plain(), [ring(120, 90)], settings);
  });

  it('never moves a tile', () => {
    const settings = settle({ shape, across: 14, scaling: 'strong', scatter: 40, flow: 'contours' });
    const by = passing(layMosaic(bright(), settings), settings, 120);
    const places = by.scene.tiles.map(({ x, y }) => [x, y]);
    for (const frame of frames) expect(by.see(sampler(frame)).map(({ x, y }) => [x, y])).toEqual(places);
  });
});

it('keeps the squares of Blocks and gives them the colours of the frame', () => {
  const settings = settle({ shape: 'blocks', across: 16, variance: 0 });
  const scene = layMosaic(bright(), settings);
  const by = passing(scene, settings, 120);
  const tiles = by.see(sampler(plain(120, 90, 90)));
  expect(tiles.map(({ x, y, stamp }) => [x, y, stamp])).toEqual(by.scene.tiles.map(({ x, y, stamp }) => [x, y, stamp]));
  for (const { r, g, b } of tiles) expect([r, g, b]).toEqual([90, 90, 90]);
});

it('is the scene itself for the frame it was laid from, in its order', () => {
  const settings = settle({ shape: 'penrose', across: 14, scaling: 'soft' });
  const scene = layMosaic(bright(), settings);
  const by = passing(scene, settings, 120);
  expect(by.see(sampler(bright())).slice(0, scene.tiles.length)).toEqual(scene.tiles);
});

/** A clip whose places are filled with the tiles of another picture. */
describe('in the tiles of another', () => {
  const made = (some: Partial<Settings>, recolour = 1, start = bright()) => {
    const settings = settle({ across: 14, ...some });
    const from = layMosaic(ring(120, 90), settings);
    const to = laySecond(start, settings);
    const match = matcher(from, to, settings.seed);
    while (!match.work(1e6));
    const all = rebuilt(from, to, match.source, recolour);
    return { settings, from, to, match, all, by: passing(all.scene, settings, start.width, { recolour }) };
  };

  it.each(LAID)('is as if made from each frame: %s', (shape) => {
    for (const scaling of ['none', 'soft', 'strong'] as const) {
      const { settings, by } = made({ shape, scaling, variance: 0 });
      for (const frame of [ring(120, 90), partClear(bright()), plain(), bright()]) {
        const laid = laySecond(frame, settings);
        expect(looks(by.scene, by.see(sampler(frame))), scaling).toEqual(looks(laid, laid.tiles));
      }
    }
  });

  it('has each tile keep the shade it came with, as a still made from the frame would', () => {
    const { settings, from, match, by } = made({ shape: 'square', variance: 40 });
    const frame = ring(120, 90);
    const still = rebuilt(from, laySecond(frame, settings), match.source, 1);
    expect(looks(still.scene, by.see(sampler(frame)))).toEqual(looks(still.scene, still.scene.tiles));
  });

  it.each([0, 0.3, 1])('is the still for the frame it was made from, and with none, recoloured by %d', (recolour) => {
    for (const some of [
      { shape: 'square', scaling: 'soft' },
      { shape: 'hilbert', scaling: 'strong' },
      { shape: 'spiral' },
    ] as const) {
      // prettier-ignore
      const { all, by } = made({ ...some, variance: 25 }, recolour, partClear(bright()));
      const wanted = looks(all.scene, all.scene.tiles);
      expect(looks(by.scene, by.see(sampler(partClear(bright()))))).toEqual(wanted);
      by.see(sampler(ring(120, 90)));
      expect(looks(by.scene, by.see(undefined))).toEqual(wanted);
    }
  });

  it('follows the clip only as far as it is recoloured', () => {
    const changed = (recolour: number) => {
      const { all, by } = made({ shape: 'square', variance: 0 }, recolour, plain());
      const now = by.see(sampler(plain(120, 90, 200)));
      return now.reduce((sum, { r }, i) => sum + r - all.scene.tiles[i]!.r, 0) / now.length;
    };
    expect(changed(0)).toBe(0);
    expect(changed(0.5)).toBeCloseTo(100, 0);
    expect(changed(1)).toBe(200);
  });

  it('goes by light only as far as its tiles have come to be as light', () => {
    const grown = (recolour: number) => {
      const { all, by } = made({ shape: 'square', scaling: 'strong', variance: 0 }, recolour, plain(120, 90, 100));
      const now = by.see(sampler(plain(120, 90, 200)));
      return now.reduce((sum, { scale }, i) => sum + scale - all.scene.tiles[i]!.scale, 0) / now.length;
    };
    const whole = grown(1);
    expect(whole).toBeGreaterThan(0.1);
    expect(grown(0)).toBeCloseTo(0, 9);
    expect(grown(0.25)).toBeCloseTo(whole / 2, 9);
    expect(grown(0.5)).toBeCloseTo(whole, 9);
  });

  it('leaves out again what the still does, and gives back the size that was set', () => {
    const { all, by } = made({ shape: 'square', scaling: 'strong', shrink: 100 }, 1, plain());
    expect(all.scene.spare.length).toBeGreaterThan(0);
    by.see(sampler(plain(120, 90, 255)));
    expect(looks(by.scene, by.see(undefined))).toEqual(looks(all.scene, all.scene.tiles));
    // Not black, and so with a size, though one too small to be drawn.
    const faint = made({ shape: 'square', scaling: 'strong' }, 1, plain(120, 90, 2));
    faint.by.see(sampler(plain(120, 90, 255)));
    expect(looks(faint.by.scene, faint.by.see(undefined))).toEqual(looks(faint.all.scene, faint.all.scene.tiles));
    const spiral = made({ shape: 'spiral', scaling: 'soft' });
    spiral.by.see(sampler(plain()));
    const sets = spiral.by.see(undefined).slice(0, spiral.all.scene.tiles.length);
    expect(sets.map(({ set }) => set)).toEqual(spiral.all.scene.tiles.map(({ set }) => set));
  });

  it('gives each stamp the number it has among others', () => {
    const { settings, all } = made({ shape: 'hilbert', scaling: 'strong' });
    const count = all.scene.thickens!.stamps().length;
    const numbers = Array.from({ length: count }, (_, i) => i + 100);
    const [own, other] = [undefined, numbers].map((numbers) => passing(all.scene, settings, 120, { numbers }));
    for (const frame of [undefined, sampler(ring(120, 90))])
      expect(other!.see(frame).map(({ stamp }) => stamp - 100)).toEqual(own!.see(frame).map(({ stamp }) => stamp));
  });
});
