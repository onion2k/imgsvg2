/** The steps between pictures that are both made of the first one's tiles, from the scenes themselves. */
import { expect, it } from 'vitest';
import { sampler } from '../src/core/image';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { usual, type MovementId, type WayId } from '../src/core/movement';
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

/** Each way, and how to say how far along it a place is. */
const ALONG: [WayId, (x: number, y: number) => number][] = [
  ['left', (x) => x],
  ['right', (x) => -x],
  ['top', (_, y) => y],
  ['bottom', (_, y) => -y],
  ['top-left', (x, y) => x + y],
  ['bottom-right', (x, y) => -x - y],
  ['out', (x, y) => Math.hypot(x, y)],
  ['in', (x, y) => -Math.hypot(x, y)],
];
const EVERY = ALONG.flatMap(([way, along]) => {
  const movements: MovementId[] = way === 'out' || way === 'in' ? ['swirl', 'flip'] : ['sweep', 'flip'];
  return movements.map((movement) => [movement, way, along] as const);
});

it.each(EVERY)('goes the way it is told to at every crossing, home among them: %s, %s', (movement, way, along) => {
  const settings = settle({ shape: 'square', across: 16 });
  const image = bright();
  const from = layMosaic(image, settings);
  const links = [ring(), ring(60, 90)].map((picture) => {
    const fitted = croppedLike(picture, image);
    const link = linkOf(from, { image: fitted, sample: sampler(fitted) }, settings);
    finishLink(link, Infinity);
    return link;
  });
  const chain = chainOf(from, links, settings);
  const path = { ...usual(movement), way };
  const look = ({ x, y, r, g, b }: DrawnTile) => [x, y, r, g, b].join(' ');
  const mean = (tiles: readonly DrawnTile[]) =>
    tiles.reduce((sum, { x, y }) => sum + along(x - from.width / 2, y - from.height / 2), 0) / tiles.length;
  for (const picture of [0, 1, 2]) {
    const before = [...chain.at(picture, [path, path], 1)];
    const now = new Set(chain.at(picture + 0.4, [path, path], 1).map(look));
    const waiting = before.filter((tile) => now.has(look(tile)));
    const gone = before.filter((tile) => !now.has(look(tile)));
    expect(Math.min(waiting.length, gone.length)).toBeGreaterThan(10);
    expect(mean(gone)).toBeLessThan(mean(waiting));
  }
});

it('is built from nothing and goes to nothing, whether it is one picture or several', () => {
  const settings = settle({ shape: 'penrose', across: 16 });
  const image = bright();
  const from = layMosaic(image, settings);
  const fitted = croppedLike(ring(), image);
  const link = linkOf(from, { image: fitted, sample: sampler(fitted) }, settings);
  finishLink(link, Infinity);
  const build = usual('sweep');
  for (const links of [[], [link]]) {
    const chain = chainOf(from, links, settings);
    const paths = links.map(() => usual('scatter'));
    const [last, none] = [links.length, links.length + 1];
    const at = (moment: number) => chain.at(moment, paths, 0, build).map((tile) => ({ ...tile }));
    const look = (tiles: readonly DrawnTile[]) =>
      tiles.map(({ x, y, stamp, r, g, b }) => [x, y, r, g, b, stampMarkup(chain.scene.stamps[stamp]!, '')].join(' '));
    expect(look(at(0))).toEqual(look(from.tiles));
    expect(at(none)).toEqual([]);
    expect(look(at(last + 1e-9)).sort()).toEqual(look(at(last)).sort());
    expect(look(at(none + 1 - 1e-9)).sort()).toEqual(look(from.tiles).sort());
    for (const moment of [last + 0.5, none + 0.5]) expect(at(moment).length).toBeGreaterThan(20);
    // A moment is another where it is built another way, but only where it is being built.
    const word = (moment: number, by = build) => chain.wordAt(moment, paths, 0, by);
    expect(word(none + 0.5)).not.toBe(word(none + 0.5, usual('flip')));
    if (last) expect(word(0.5)).toBe(word(0.5, usual('flip')));
  }
  // With nothing to go to, it stands.
  const alone = chainOf(from, [], settings);
  for (const moment of [0, 0.4]) expect(alone.at(moment, [])).toEqual(from.tiles);
});
