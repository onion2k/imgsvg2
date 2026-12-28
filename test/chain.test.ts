/** The steps between pictures that are both made of the first one's tiles, from the scenes themselves. */
import { expect, it } from 'vitest';
import { sampler } from '../src/core/image';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { usual } from '../src/core/movement';
import { croppedLike } from '../src/core/rebuild';
import { settle } from '../src/core/settings';
import { stampMarkup } from '../src/core/stamp';
import { chainOf, finishLink, linkOf, type Link } from '../src/draw/chain';
import { bright, partClear, ring } from './pictures';

const PATHS = [usual('scatter'), usual('scatter')];

it('keeps every tile its own colour from picture to picture, where none is recoloured', () => {
  const settings = settle({ shape: 'penrose', across: 16, variance: 0 });
  const image = bright();
  const from = layMosaic(image, settings);
  const links = [ring(), partClear(ring(60, 90), 0)].map((picture) => {
    const fitted = croppedLike(picture, image);
    const link = linkOf(from, { image: fitted, sample: sampler(fitted) }, settings);
    finishLink(link, Infinity);
    return link;
  });
  const chain = chainOf(from, links, settings);
  const colours = (tiles: readonly DrawnTile[]) => tiles.map(({ r, g, b }) => `${r} ${g} ${b}`).sort();
  for (const moment of [0, 0.5, 1, 1.2, 1.5, 1.8, 2, 2.5])
    expect(colours(chain.at(moment, PATHS))).toEqual(colours(from.tiles));
});

it('sets off with the outlines it stood with, though each picture numbers them its own way', () => {
  const settings = settle({ shape: 'penrose', across: 16 });
  const from = layMosaic(bright(), settings);
  const last = from.stamps.length - 1;
  const reversed: Scene = {
    ...from,
    stamps: [...from.stamps].reverse(),
    tiles: from.tiles.map((tile) => ({ ...tile, stamp: last - tile.stamp })),
  };
  const link = (to: Scene): Link => ({
    to,
    match: { source: Int32Array.from(to.tiles, (_, i) => i), done: 1, work: () => true },
    finished: true,
    version: 1,
    made: undefined,
  });
  const chain = chainOf(from, [link(reversed), link(from)], settings);
  expect(last).toBeGreaterThan(3);
  expect(chain.scene.stamps).toHaveLength(from.stamps.length);
  const looks = (moment: number) =>
    chain
      .at(moment, PATHS)
      .map(({ x, y, stamp }) => `${Math.round(x)} ${Math.round(y)} ${stampMarkup(chain.scene.stamps[stamp]!, '')}`)
      .sort();
  for (const moment of [1, 1 + 1e-9, 2]) expect(looks(moment)).toEqual(looks(0));
});
