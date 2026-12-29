/** What the tiles do while they stand: that they stay where they are, and come round to where they began. */
import { describe, expect, it } from 'vitest';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { IDLES, idleFor, idling, timesRound, type IdleId } from '../src/core/idle';
import { joined, MOVEMENTS, moving, usual, type MovementId } from '../src/core/movement';
import { building } from '../src/core/building';
import { croppedLike, laySecond, matcher, rebuilt } from '../src/core/rebuild';
import { settle } from '../src/core/settings';
import { SHAPE_IDS, SHAPES } from '../src/core/shapes';
import { bright, partClear, ring } from './pictures';

const KINDS = (Object.keys(IDLES) as IdleId[]).filter((how) => how !== 'none');
const SPOT = { x: 0.4, y: 0.6 };
const plain = (tiles: readonly DrawnTile[]) => tiles.map((tile) => ({ ...tile }));
/** All of a tile that nothing it does as it stands may change. */
const bare = (tile: DrawnTile) => ({ ...tile, scale: 0, r: 0, g: 0, b: 0, luck: 0 });

describe.each(SHAPE_IDS)('%s', (shape) => {
  const scene = layMosaic(bright(), settle({ shape, across: 14 }));

  it.each(KINDS)('moves no tile from its place, and closes: %s', (how) => {
    const at = idling(scene, how, SPOT);
    for (const strength of [0.01, 0.4, 1]) {
      const [start, end] = [plain(at(scene.tiles, 0, strength)), plain(at(scene.tiles, 3, strength))];
      start.forEach((tile, i) => {
        expect(end[i]!.scale).toBeCloseTo(tile.scale, 9);
        for (const key of ['r', 'g', 'b'] as const) expect(Math.abs(end[i]![key] - tile[key])).toBeLessThanOrEqual(1);
      });
      for (const phase of [0, 0.21, 0.5, 0.83]) {
        const now = at(scene.tiles, phase, strength);
        expect(now).toHaveLength(scene.tiles.length);
        now.forEach((tile, i) => {
          const own = scene.tiles[i]!;
          expect(bare(tile)).toEqual(bare(own));
          // A size that is still a size, and colours that can be written.
          expect(tile.scale).toBeGreaterThan(own.scale * 0.4);
          expect(tile.scale).toBeLessThan(own.scale * 1.5);
          for (const key of ['r', 'g', 'b'] as const) {
            expect(Number.isInteger(tile[key]) && tile[key] >= 0 && tile[key] <= 255).toBe(true);
          }
          if (own.fixed) expect(tile).toEqual(own);
          else if (how === 'shimmer') expect(tile.scale).toBe(own.scale);
          else expect([tile.r, tile.g, tile.b]).toEqual([own.r, own.g, own.b]);
        });
      }
    }
    // It leaves the scene as it was, and is the scene where it is of no strength.
    expect(at(scene.tiles, 0.3, 0)).toBe(scene.tiles);
  });
});

it('keeps lines that are joined from coming apart, where only their colours may change', () => {
  for (const shape of SHAPE_IDS)
    for (const how of KINDS) expect(idleFor(how, shape)).toBe(SHAPES[shape].joined && how !== 'shimmer' ? 'none' : how);
  expect(SHAPE_IDS.filter((shape) => SHAPES[shape].joined)).toEqual(['hilbert', 'truchet']);
});

it('is as strong as it was chosen to be', () => {
  const scene: Scene = layMosaic(bright(), settle({ shape: 'hex', across: 40, variance: 0 }));
  const over = (how: IdleId, of: (now: DrawnTile, own: DrawnTile) => number) => {
    const at = idling(scene, how, SPOT);
    return Math.max(
      ...Array.from({ length: 20 }, (_, i) =>
        Math.max(...at(scene.tiles, i / 20, 1).map((tile, j) => of(tile, scene.tiles[j]!))),
      ),
    );
  };
  expect(over('ripple', (now, own) => now.scale / own.scale)).toBeCloseTo(1.45, 1);
  expect(over('breathe', (now, own) => 1 - now.scale / own.scale)).toBeCloseTo(0.55, 1);
  expect(over('shimmer', (now, own) => Math.abs(now.r - own.r))).toBe(55);
});

it('goes a whole number of times round, however short it is', () => {
  for (const how of KINDS)
    for (const seconds of [0.1, 1, 3.7, 90]) {
      const times = timesRound(how, seconds);
      expect(Number.isInteger(times) && times >= 1).toBe(true);
      if (seconds > 4) expect(Math.abs(seconds / times - 1.7)).toBeLessThan(0.5);
    }
});

describe('through a crossing', () => {
  const settings = settle({ shape: 'penrose', across: 14, variance: 0 });
  const [first, second] = [bright(), partClear(ring(), 0.2)];
  const from = layMosaic(first, settings);
  const to = laySecond(croppedLike(second, first), settings);
  const match = matcher(from, to, settings.seed);
  match.work(Infinity);
  const end = rebuilt(from, to, match.source, 0);
  const both = joined(from, to);
  const scene = { ...from, stamps: both.stamps };

  it.each(Object.keys(MOVEMENTS) as MovementId[])('is carried along without a jump: %s', (movement) => {
    const crossing = moving(from, end, both, usual(movement), settings.seed);
    const ways = [crossing, building(from, usual(movement), true, 1), building(from, usual(movement), false, 1)];
    for (const how of KINDS) {
      const idle = idling(scene, how, SPOT);
      for (const at of ways)
        for (const moment of [0, 0.3, 0.6, 1 - 1e-7]) {
          const look = (part: number) => {
            const tiles = at(part);
            // How far each is from what it would be by itself.
            const own = tiles.map(({ scale, r }) => ({ scale, r }));
            const places = tiles.map(({ x, y }) => ({ x, y }));
            return idle(tiles, 0.37, 1).map(({ scale, r }, i) => ({
              ...places[i]!,
              by: how === 'shimmer' ? (own[i]!.r > 60 && own[i]!.r < 195 ? (r - own[i]!.r) / 55 : 0) : own[i]!.scale > 0.3 ? scale / own[i]!.scale : 1, // prettier-ignore
            }));
          };
          const [before, after] = [look(moment), look(moment + 1e-7)];
          let followed = 0;
          for (const one of after) {
            const near = before.filter(({ x, y }) => Math.hypot(x - one.x, y - one.y) < 0.05);
            if (!near.length) continue;
            followed++;
            expect(Math.min(...near.map(({ by }) => Math.abs(by - one.by)))).toBeLessThan(0.03);
          }
          expect(followed).toBeGreaterThanOrEqual(after.length * 0.95);
        }
    }
  });
});

it.each(['sweep', 'swirl', 'scatter'] as MovementId[])(
  'keeps its own time as it flies, and does not flutter: %s',
  (movement) => {
    const settings = settle({ shape: 'square', across: 14, variance: 0 });
    const image = bright();
    const whole = layMosaic(image, settings);
    // Each its own colour, to follow it by.
    const from = { ...whole, tiles: whole.tiles.map((tile, i) => ({ ...tile, r: i % 256, g: i >> 8, b: 0 })) };
    const to = laySecond(croppedLike(ring(), image), settings);
    const match = matcher(from, to, settings.seed);
    match.work(Infinity);
    const crossing = moving(from, rebuilt(from, to, match.source, 0), joined(from, to), usual(movement), settings.seed);
    const breathes = idling(from, 'breathe', SPOT);
    for (const at of [crossing, building(from, usual(movement), true, 1), building(from, usual(movement), false, 1)]) {
      const breath = (part: number) => {
        const own = at(part).map(({ scale }) => scale);
        return new Map(breathes(at(part), 0.2, 1).map(({ r, g, scale }, i) => [r + g * 256, scale / own[i]!]));
      };
      for (const start of [0.3, 0.5, 0.7]) {
        const [before, after] = [breath(start), breath(start + 1 / 500)];
        const jumps = [...before].map(([key, was]) => Math.abs((after.get(key) ?? was) - was));
        expect(jumps.length).toBeGreaterThan(20);
        expect(Math.max(...jumps)).toBeLessThan(0.05);
      }
    }
  },
);

it('has rings go out from wherever they are told to, from one time to the next', () => {
  const scene = layMosaic(bright(), settle({ shape: 'hex', across: 14 }));
  const other = { x: 0.9, y: 0.1 };
  const at = idling(scene, 'ripple', SPOT);
  const here = plain(at(scene.tiles, 0.2, 1));
  expect(plain(at(scene.tiles, 0.2, 1, other))).toEqual(plain(idling(scene, 'ripple', other)(scene.tiles, 0.2, 1)));
  expect(plain(at(scene.tiles, 0.2, 1))).toEqual(here);
});
