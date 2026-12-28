/** The tiles on their way from one picture to the other. */
import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/core/image';
import { layMosaic, type DrawnTile } from '../src/core/mosaic';
import { joined, LASTS, momentAt, MOVEMENTS, moving, STARTS, type MovementId } from '../src/core/movement';
import { croppedLike, laySecond, matcher, rebuilt } from '../src/core/rebuild';
import { settle, type Settings } from '../src/core/settings';
import type { Stamp } from '../src/core/stamp';
import { bright, partClear, ring } from './pictures';

const KINDS = Object.keys(MOVEMENTS) as MovementId[];

function set(
  some: Partial<Settings>,
  kind: MovementId = 'sweep',
  first: Pixels = bright(),
  second: Pixels = ring(),
  recolour = 0,
) {
  const settings = settle({ across: 20, ...some });
  const from = layMosaic(first, settings);
  const to = laySecond(croppedLike(second, first), settings);
  const match = matcher(from, to, settings.seed);
  match.work(Infinity);
  const end = rebuilt(from, to, match.source, recolour);
  const both = joined(from, to);
  return { from, to, end, both, at: moving(from, end, both, kind, settings.seed) };
}

const plain = (tiles: readonly DrawnTile[]) => tiles.map((tile) => ({ ...tile }));
/** How large a tile is to look at, whichever stamp it has. */
const sizeOf = (stamp: Stamp) => (stamp.kind === 'text' ? stamp.size : Math.max(stamp.box.width, stamp.box.height));

const CASES: [string, Partial<Settings>][] = [
  ['one outline', { shape: 'hex' }],
  ['several', { shape: 'penrose' }],
  ['many sizes', { shape: 'spiral' }],
  ['squares of three sizes', { shape: 'blocks' }],
  ['lines', { shape: 'truchet', flow: 'contours', scaling: 'soft' }],
  ['one line of many thicknesses', { shape: 'hilbert', scaling: 'strong' }],
  ['strokes', { shape: 'paint' }],
  ['loose tiles', { shape: 'creatures', scatter: 50, twist: 180, scaling: 'soft' }],
];

describe.each(CASES)('%s', (_, some) => {
  it('starts as the first picture and ends as the rebuilt one, exactly', () => {
    const { from, end, both, at } = set(some);
    expect(at(0)).toEqual(from.tiles);
    expect(both.stamps.slice(0, from.stamps.length)).toEqual(from.stamps);
    const last = at(1);
    expect(last.map((tile) => ({ ...tile, stamp: both.stamps[tile.stamp] }))).toEqual(
      end.scene.tiles.map((tile) => ({ ...tile, stamp: end.scene.stamps[tile.stamp] })),
    );
  });

  it.each(KINDS)('goes smoothly from the one to the other: %s', (kind) => {
    const { from, both, at } = set(some, kind);
    const STEPS = 2000;
    const far = Math.hypot(from.width, from.height);
    // Told apart by their colours, which they keep: those of one colour are followed by the nearest of them.
    const byColour = (tiles: readonly DrawnTile[]) => {
      const found = new Map<string, DrawnTile[]>();
      for (const tile of plain(tiles)) {
        const colour = `${tile.r} ${tile.g} ${tile.b}`;
        found.set(colour, [...(found.get(colour) ?? []), tile]);
      }
      return found;
    };
    for (const start of [0, 0.13, 0.5, 0.77, 1 - 4 / STEPS]) {
      let before = byColour(at(start));
      for (let i = 1; i <= 4; i++) {
        const now = byColour(at(start + i / STEPS));
        for (const [colour, tiles] of now) {
          for (const tile of tiles) {
            const size = tile.scale * sizeOf(both.stamps[tile.stamp]!);
            const near = (before.get(colour) ?? []).some(
              (was) =>
                Math.hypot(was.x - tile.x, was.y - tile.y) < far / 80 &&
                Math.abs(was.scale * sizeOf(both.stamps[was.stamp]!) - size) < from.width / from.across / 10,
            );
            // One that is made of another comes out from just where that is.
            expect(near, `${colour} at ${start} and ${i}`).toBe(true);
          }
        }
        before = now;
      }
    }
  });
});

describe('on the way', () => {
  it.each(KINDS)('has every tile once, those that move over those that do not: %s', (kind) => {
    const { from, end, both, at } = set({ shape: 'hex' }, kind);
    const still = new Set([...from.tiles, ...at(1)].map(({ x, y }) => `${x} ${y}`));
    for (const moment of [0.1, 0.3, 0.6, 0.9]) {
      const tiles = plain(at(moment));
      expect(tiles).toHaveLength(end.scene.tiles.length);
      const moved = tiles.map(({ x, y }) => !still.has(`${x} ${y}`));
      const first = moved.indexOf(true);
      expect(first).toBeGreaterThanOrEqual(0);
      // But for the few on their way to where they are.
      expect(moved.slice(first).filter((one) => !one).length).toBeLessThan(tiles.length / 50);
      expect(tiles.every(({ stamp }) => stamp < both.stamps.length)).toBe(true);
    }
  });

  it('is the same at a moment however it was come to', () => {
    const [one, other] = [set({}, 'scatter'), set({}, 'scatter')];
    const straight = plain(one.at(0.4));
    for (const moment of [0.9, 0.1, 1, 0]) other.at(moment);
    expect(plain(other.at(0.4))).toEqual(straight);
  });

  it('leaves the middle of a spiral where it is, over the tiles that are still', () => {
    const { from, at } = set({ shape: 'spiral' });
    const dot = from.tiles.find(({ fixed }) => fixed)!;
    for (const moment of [0, 0.3, 0.7, 1]) {
      const now = at(moment).filter(({ fixed }) => fixed);
      expect(now).toHaveLength(1);
      expect(now[0]).toMatchObject({ x: dot.x, y: dot.y, scale: dot.scale });
    }
  });

  it('parts one tile into several where there are too few, and shrinks those left over away', () => {
    const few = set({}, 'swirl', partClear(bright(), 0.5));
    expect(few.at(0)).toHaveLength(few.from.tiles.length);
    expect(few.at(0.5).length).toBeGreaterThan(few.from.tiles.length);
    expect(few.at(1)).toHaveLength(few.to.tiles.length);
    const many = set({}, 'swirl', bright(), partClear(ring(), 0.5));
    expect(many.at(0.001)).toHaveLength(many.from.tiles.length);
    const smallest = Math.min(...many.at(0.4).map(({ scale }) => scale));
    expect(smallest).toBeLessThan(0.7);
    expect(many.at(1)).toHaveLength(many.to.tiles.length);
  });

  it('takes a picture that is all clear, either way', () => {
    const none = set({}, 'sweep', partClear(bright(), 1));
    expect([0, 0.5, 1].map((moment) => none.at(moment).length)).toEqual([0, 0, 0]);
    const gone = set({}, 'sweep', bright(), partClear(ring(), 1));
    expect(gone.at(0.5).length).toBeGreaterThan(0);
    expect(gone.at(1)).toEqual([]);
  });
});

describe('there and back', () => {
  it('stays, goes, stays and comes back, with no jump where it begins again', () => {
    expect(LASTS).toBe(9600);
    expect([0, 1199, 3000, 4801, 5999, 7800, 9600].map(momentAt)).toEqual([0, 0, 0.5, 1, 1, 0.5, 0]);
    expect(momentAt(LASTS + 3000)).toBe(0.5);
    expect(momentAt(STARTS.first)).toBe(0);
    expect(momentAt(STARTS.rebuilt)).toBe(1);
    expect(momentAt(STARTS.first + 20)).toBeGreaterThan(0);
    expect(momentAt(STARTS.rebuilt + 20)).toBeLessThan(1);
  });
});

describe('recoloured tiles', () => {
  const gap = (a: DrawnTile, b: DrawnTile) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

  it.each(CASES)('go the same way as they would in their own colours, in whole numbers: %s', (_, some) => {
    // With no scaling, as a recoloured tile has the size of what it now looks like.
    const calm = { ...some, variance: 0, scaling: 'none' as const };
    const [own, other] = [0, 1].map((by) => set(calm, 'swirl', bright(), ring(), by));
    for (const moment of [0, 0.2, 0.37, 0.8, 1]) {
      const [was, now] = [plain(own!.at(moment)), plain(other!.at(moment))];
      expect(now.map(({ x, y, scale, stamp }) => [x, y, scale, stamp])).toEqual(
        was.map(({ x, y, scale, stamp }) => [x, y, scale, stamp]),
      );
      for (const { r, g, b } of now) expect([r, g, b].every(Number.isInteger)).toBe(true);
      expect(now.some((tile, i) => gap(tile, was[i]!) > 5)).toBe(moment > 0);
    }
  });

  it('are near their first colour as they set off and near their last as they arrive', () => {
    // One tile going from red to blue, seen the whole way.
    const alone = (r: number, b: number): Pixels => ({ width: 1, height: 1, data: Uint8ClampedArray.of(r, 0, b, 255) });
    const { at } = set({ shape: 'square', across: 2, variance: 0 }, 'scatter', alone(200, 0), alone(0, 200), 1);
    let before = plain(at(0));
    for (let i = 1; i <= 500; i++) {
      const now = plain(at(i / 500));
      for (const tile of now) expect(before.some((was) => gap(was, tile) <= 4)).toBe(true);
      before = now;
    }
    const half = plain(at(0.5));
    expect(half.some(({ r, b }) => r > 0 && r < 200 && Math.abs(r + b - 200) <= 1)).toBe(true);
    expect(at(1)[0]).toMatchObject({ r: 0, b: 200 });
  });

  it('grow solid as they go, where the first picture is faint', () => {
    const faint = { ...bright(), data: Uint8ClampedArray.from(bright().data, (v, i) => (i % 4 === 3 ? 51 : v)) };
    for (const shape of ['hex', 'spiral'] as const) {
      const { at } = set({ shape }, 'scatter', faint, ring(), 1);
      const seen = [0, 0.3, 0.5, 0.7, 1].map((moment) => plain(at(moment)).map(({ a }) => a));
      const mean = seen.map((all) => all.reduce((sum, a) => sum + a, 0) / all.length);
      for (let i = 1; i < mean.length; i++) expect(mean[i]).toBeGreaterThan(mean[i - 1]!);
      expect(seen[2]!.some((a) => a > 0.3 && a < 0.9)).toBe(true);
      expect(mean[4]).toBeCloseTo(1, 6);
      const dots = [0, 0.5, 1].map((moment) => at(moment).find(({ fixed }) => fixed)?.a);
      if (shape === 'spiral') expect(dots[1]).toBeCloseTo((dots[0]! + dots[2]!) / 2, 6);
    }
  });

  it('do not leave the dot in the middle to change all at once', () => {
    const { at } = set({ shape: 'spiral', variance: 0 }, 'sweep', bright(), ring(), 1);
    const dot = (moment: number) => ({ ...at(moment).find(({ fixed }) => fixed)! });
    expect(gap(dot(0), dot(1))).toBeGreaterThan(20);
    for (let i = 0; i < 300; i++) expect(gap(dot(i / 300), dot((i + 1) / 300))).toBeLessThan(6);
  });
});
