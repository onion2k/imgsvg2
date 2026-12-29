/** Tiles that follow a clip: for any frame of it they are those of a mosaic laid from that frame alone. */
import { describe, expect, it } from 'vitest';
import { sampler, totalsFor, type Pixels } from '../src/core/image';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { passing } from '../src/core/passing';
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
