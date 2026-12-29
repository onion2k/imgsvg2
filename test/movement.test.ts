/** The tiles on their way from one picture to the other. */
import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/core/image';
import { layMosaic, type DrawnTile } from '../src/core/mosaic';
import {
  joined,
  lengthOf,
  momentAt,
  MOTION_LIMITS,
  MOVEMENTS,
  moving,
  onwards,
  pathOf,
  retimed,
  arrivesAt,
  inSightAt,
  spansOf,
  startsOf,
  stays,
  stepAt,
  TIMES,
  usual,
  WAYS,
  type Path,
  type Route,
  type MovementId,
} from '../src/core/movement';
import { between, croppedLike, laySecond, matcher, rebuilt, type Rebuilt } from '../src/core/rebuild';
import { settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS } from '../src/core/shapes';
import type { Stamp } from '../src/core/stamp';
import { bright, partClear, ring } from './pictures';

const ALL = Object.keys(MOVEMENTS) as MovementId[];
/** Those in which tiles go somewhere. */
const KINDS = ALL.filter((kind) => kind !== 'flip' && !stays(kind));

function set(
  some: Partial<Settings>,
  how: MovementId | Path = 'sweep',
  first: Pixels = bright(),
  second: Pixels = ring(),
  recolour = 0,
) {
  const settings = settle({ across: 20, ...some });
  const motion = typeof how === 'string' ? usual(how) : how;
  const from = layMosaic(first, settings);
  const to = laySecond(croppedLike(second, first), settings);
  const match = matcher(from, to, settings.seed);
  match.work(Infinity);
  const end = rebuilt(from, to, match.source, recolour);
  const both = joined(from, to);
  return { from, to, end, both, at: moving(from, end, both, motion, settings.seed) };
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

/** A route by the usual sweep to so many more pictures. */
const by = (more: number, times: Partial<Route> = {}): Route => ({
  paths: Array.from({ length: more }, () => usual('sweep')),
  ...TIMES,
  ...times,
});

describe('there and back', () => {
  const plainly = by(1);

  it('stays, goes, stays and comes back, with no jump where it begins again', () => {
    expect(lengthOf(plainly)).toBe(9600);
    const at = (elapsed: number) => momentAt(elapsed, plainly);
    expect([0, 1199, 3000, 4801, 5999, 7800, 9600].map(at)).toEqual([0, 0, 0.5, 1, 1, 1.5, 0]);
    expect(at(9600 + 3000)).toBe(0.5);
    const [first, second] = [startsOf(plainly, 0), startsOf(plainly, 1)];
    expect([first, second].map(at)).toEqual([0, 1]);
    expect(at(first + 20)).toBeGreaterThan(0);
    expect(at(second + 20)).toBeGreaterThan(1);
  });

  it('goes home as it goes anywhere, from the start of the crossing to its end', () => {
    for (const part of [0.1, 0.25, 0.8]) {
      expect(stepAt(part, 2)).toEqual({ from: 0, to: 1, part });
      const home = stepAt(1 + part, 2);
      expect([home.from, home.to]).toEqual([1, 0]);
      expect(home.part).toBeCloseTo(part, 12);
    }
  });

  it('takes as long as it is told to, with or without a pause', () => {
    const quick = by(1, { duration: 1, pause: 0 });
    expect(lengthOf(quick)).toBe(2000);
    expect([0, 500, 1000, 1500, 2000].map((at) => momentAt(at, quick))).toEqual([0, 0.5, 1, 1.5, 0]);
    const slow = by(1, { duration: 10, pause: 5 });
    expect(lengthOf(slow)).toBe(30_000);
    expect([4999, 10_000, 15_000, 19_999, 25_000].map((at) => momentAt(at, slow))).toEqual([0, 0.5, 1, 1, 1.5]);
    // Tenths of a second come to whole thousandths, whatever they are as binary fractions.
    for (let tenths = 10; tenths <= 100; tenths++)
      expect(lengthOf(by(1, { duration: tenths / 10, pause: 0 }))).toBe(tenths * 200);
  });

  it.each([1, 2, 5])('is at the same moment when its times are changed, with %i more pictures', (more) => {
    const was = by(more);
    for (const other of [by(more, { duration: 10 }), by(more, { duration: 1, pause: 5 }), by(more, { pause: 0 })])
      for (const [old, now] of [
        [was, other],
        [other, was],
      ] as const)
        for (let elapsed = 0; elapsed < lengthOf(old); elapsed += 97) {
          const then = retimed(elapsed, old, now);
          // With no pause the end of the way home is the start.
          const [a, b] = [momentAt(elapsed, old), momentAt(then, now)];
          expect(Math.min(Math.abs(a - b), more + 1 - Math.abs(a - b))).toBeLessThan(1e-9);
          expect(then).toBeLessThanOrEqual(lengthOf(now));
        }
  });
});

describe('from picture to picture', () => {
  it('stands at each in turn, and goes home from the last', () => {
    const route = by(3);
    expect(lengthOf(route)).toBe(4 * 4800);
    for (let picture = 0; picture < 4; picture++) {
      expect(startsOf(route, picture)).toBe(picture * 4800 + 1200);
      expect(momentAt(picture * 4800 + 600, route)).toBe(picture);
      expect(momentAt(picture * 4800 + 3000, route)).toBeCloseTo(picture + 0.5, 12);
    }
    expect([1, 2.25, 3].map((moment) => stepAt(moment, 4))).toEqual([
      { from: 0, to: 1, part: 1 },
      { from: 2, to: 3, part: 0.25 },
      { from: 2, to: 3, part: 1 },
    ]);
    expect(stepAt(3.25, 4)).toEqual({ from: 3, to: 0, part: 0.25 });
    // Past the end, or with pictures taken away since, it is the first again.
    for (const moment of [0, 4, 9]) expect(stepAt(moment, 4)).toEqual({ from: 0, to: 1, part: 0 });
  });

  it('ends at the last picture where it is to go once, a crossing sooner', () => {
    for (const more of [1, 3, 5])
      for (const pause of [0, 1.2]) {
        const [once, loop] = [by(more, { pause, loops: false }), by(more, { pause })];
        expect(lengthOf(once)).toBe(lengthOf(loop) - 3600);
        expect(momentAt(lengthOf(once), once)).toBe(more);
      }
  });

  it('goes on for ever in a loop, and once is over as it comes to the end', () => {
    const [once, loop] = [by(2, { loops: false }), by(2)];
    expect(onwards(100, 16, loop)).toEqual({ elapsed: 116, over: false });
    expect(onwards(lengthOf(loop) - 10, 16, loop)).toEqual({ elapsed: 6, over: false });
    const end = lengthOf(once);
    expect(onwards(end - 20, 16, once)).toEqual({ elapsed: end - 4, over: false });
    expect(onwards(end - 10, 16, once).over).toBe(true);
    // Told so while on its way home, it goes on home and round.
    expect(onwards(end + 500, 16, once)).toEqual({ elapsed: end + 516, over: false });
    expect(onwards(lengthOf(loop) - 10, 16, once)).toEqual({ elapsed: 6, over: false });
  });
});

/** Three pictures, each with times unlike the others', and unlike the common 3.6 and 1.2 seconds. */
const UNEVEN = [{ duration: 7, pause: 2 }, { duration: 1.1, pause: 0 }, { duration: 4.5 }];

/** A stop and the crossing from it: which stop, how long it stands, how long the crossing takes, and whose time that is. */
type Laid = readonly [stop: number, stands: number, crosses: number, whose: number];

/** What is to come of UNEVEN, in every way of going round. 3 is the stop with nothing in it. */
const ROUNDS: [string, Partial<Route>, readonly Laid[]][] = [
  ['loop', {}, [[0, 2000, 1100, 1], [1, 0, 4500, 2], [2, 1200, 4500, 2]]],
  ['once', { loops: false }, [[0, 2000, 1100, 1], [1, 0, 4500, 2], [2, 1200, 4500, 2]]],
  ['loop, built', { build: usual('wash') }, [[0, 2000, 1100, 1], [1, 0, 4500, 2], [2, 1200, 7000, 0], [3, 250, 7000, 0]]],
  ['once, built', { build: usual('wash'), loops: false }, [[3, 250, 7000, 0], [0, 2000, 1100, 1], [1, 0, 4500, 2], [2, 1200, 7000, 0]]],
]; // prettier-ignore

const sum = (all: readonly number[]) => all.reduce((a, b) => a + b, 0);

/** How far apart two moments are, going either way round so many stops. */
const apart = (a: number, b: number, stops: number) => Math.min(Math.abs(a - b), stops - Math.abs(a - b));

describe('pictures with times of their own', () => {
  describe.each(ROUNDS)('%s', (_, some, laps) => {
    const route = by(2, { own: UNEVEN, ...some });
    const loops = route.loops;
    const starts = laps.map((_, i) => sum(laps.slice(0, i).map(([, stands, crosses]) => stands + crosses)));
    const length = sum(laps.map(([, stands, crosses]) => stands + crosses)) - (loops ? 0 : laps.at(-1)![2]);

    it('stands and crosses for exactly what was set', () => {
      expect(lengthOf(route)).toBe(length);
      laps.forEach(([stop, stands, crosses], i) => {
        const at = starts[i]!;
        expect(arrivesAt(route, stop)).toBe(at);
        expect(startsOf(route, stop)).toBe(at + stands);
        if (stands) expect(momentAt(at + stands - 1, route)).toBe(stop);
        if (!loops && i === laps.length - 1) return;
        expect(momentAt(at + stands + crosses / 4, route)).toBeCloseTo(stop + 0.25, 9);
        expect(momentAt(at + stands + crosses - 1, route)).toBeCloseTo(stop + 1 - 1 / crosses, 9);
      });
    });

    it('never jumps, and ends where it should', () => {
      let last = momentAt(0, route);
      for (let elapsed = 1; elapsed <= lengthOf(route); elapsed++) {
        const now = momentAt(elapsed, route);
        // The shortest crossing here is 1.1 seconds.
        expect(apart(now, last, laps.length)).toBeLessThan(1 / 1100 + 1e-9);
        last = now;
      }
      if (loops) expect(last).toBe(momentAt(0, route));
      else expect(last).toBe(2);
    });

    it('says of what is in sight how long its own crossings in and out are', () => {
      laps.forEach(([stop, stands, crosses], i) => {
        if (stop > 2) return;
        const before = i > 0 ? laps[i - 1]![2] : loops ? laps.at(-1)![2] : 0;
        const after = loops || i < laps.length - 1 ? crosses : 0;
        const seen = inSightAt(starts[i]! + stands / 2, route).find(({ picture }) => picture === stop);
        expect(seen).toMatchObject({ stands, comes: before, goes: after });
        // And the one it goes to, part of the way there, came by the same crossing.
        const next = laps[(i + 1) % laps.length]!;
        if (!after || next[0] > 2) return;
        const two = inSightAt(starts[i]! + stands + crosses / 2, route).find(({ picture }) => picture === next[0]);
        expect(two).toMatchObject({ since: -crosses / 2, comes: crosses });
      });
    });

    it('lays its spans end to end, as the video has them', () => {
      const spans = spansOf(route);
      const expected = laps.flatMap(([stop, stands, crosses, whose], i) => {
        const at = starts[i]!;
        const stands_ = { kind: 'stop', at, lasts: stands, stop, whose: stop > 2 ? undefined : stop };
        const to = laps[(i + 1) % laps.length]![0];
        const crossing = { kind: 'crossing', at: at + stands, lasts: crosses, stop: to, whose };
        return !loops && i === laps.length - 1 ? [stands_] : [stands_, crossing];
      });
      expect(spans).toEqual(expected);
      expect(sum(spans.map(({ lasts }) => lasts))).toBe(lengthOf(route));
      spans.forEach((span, i) => {
        expect(span.at).toBe(sum(spans.slice(0, i).map(({ lasts }) => lasts)));
        const next = spans[i + 1];
        if (span.kind === 'stop') {
          expect(span.at).toBe(arrivesAt(route, span.stop));
          if (span.lasts) expect(momentAt(span.at, route)).toBe(span.stop);
          if (next) expect(span.at + span.lasts).toBe(startsOf(route, span.stop));
        } else expect(momentAt(span.at, route)).toBe(spans[i - 1]!.stop);
      });
    });

    it('is at the same moment, going the same way, when the times are changed', () => {
      for (const other of [by(2, some), by(2, { ...some, own: [{ pause: 0 }, { duration: 10, pause: 5 }] })])
        for (const [old, now] of [
          [route, other],
          [other, route],
        ] as const) {
          expect(lengthOf(old)).not.toBe(lengthOf(now));
          for (let elapsed = 0; elapsed < lengthOf(old); elapsed += 97) {
            const then = retimed(elapsed, old, now);
            const moment = momentAt(then, now);
            expect(apart(momentAt(elapsed, old), moment, laps.length)).toBeLessThan(1e-9);
            // Onwards it is as it was, or a little further on, and never back.
            const on = momentAt(then + 1, now) - moment;
            expect(on < -1 ? on + laps.length : on).toBeGreaterThanOrEqual(0);
          }
        }
    });
  });

  it('takes the common time for whatever a picture does not say', () => {
    const some = by(2, { own: [{ pause: 3, duration: undefined }] });
    expect(spansOf(some).map(({ lasts }) => lasts)).toEqual([3000, 3600, 1200, 3600, 1200, 3600]);
  });

  it('has one picture by itself stand for its own pause and duration together', () => {
    const alone = (own: NonNullable<Route['own']>, some: Partial<Route> = {}) => by(0, { own, ...some });
    for (const loops of [true, false]) {
      const both = alone([{ pause: 2, duration: 5 }], { loops });
      expect(lengthOf(both)).toBe(7000);
      expect(spansOf(both)).toEqual([{ kind: 'stop', at: 0, lasts: 7000, stop: 0, whose: 0 }]);
      expect(inSightAt(100, both)).toMatchObject([{ comes: 0, goes: 0, stands: 7000 }]);
      expect(lengthOf(alone([{ pause: 0 }], { loops }))).toBe(3600);
      expect(lengthOf(alone([{ duration: 8 }], { loops }))).toBe(9200);
    }
    expect(lengthOf(alone([{ pause: 2, duration: 5 }], { build: usual('wash') }))).toBe(2000 + 5000 + 250 + 5000);
  });

  it('comes to whole thousandths for any tenth of a second', () => {
    for (let tenths = 10; tenths <= 100; tenths++) {
      const own = [{ pause: (tenths % 51) / 10, duration: tenths / 10 }];
      for (const { at, lasts } of spansOf(by(2, { duration: tenths / 10, own })))
        expect([Number.isInteger(at), Number.isInteger(lasts)]).toEqual([true, true]);
    }
  });
});

describe('between two that are made of the first', () => {
  const third: Pixels = {
    ...bright(),
    data: Uint8ClampedArray.from(bright().data, (v, i) => (i % 4 === 3 ? v : 255 - v)),
  };
  /** Every picture made of the first one's tiles, and the first itself. */
  const made = (some: Partial<Settings>, pictures: readonly Pixels[], recolour = 0) => {
    const settings = settle({ across: 20, ...some });
    const from = layMosaic(bright(), settings);
    const all: Rebuilt[] = [{ scene: from, source: Int32Array.from(from.tiles, (_, i) => i) }];
    for (const picture of pictures) {
      const to = laySecond(croppedLike(picture, bright()), settings);
      const match = matcher(from, to, settings.seed);
      match.work(Infinity);
      all.push(rebuilt(from, to, match.source, recolour));
    }
    return { settings, all };
  };
  const go = (one: Rebuilt, other: Rebuilt, path: Path, seed = 1) => {
    const both = joined(one.scene, other.scene);
    const source = between(one, other);
    return { source, both, at: moving(one.scene, { scene: other.scene, source }, both, path, seed) };
  };
  /** Which of the first picture's tiles is in each place, by where it is and how it looks. */
  const looks = (tiles: readonly DrawnTile[]) =>
    tiles.map(({ x, y, r, g, b, scale }) => [x, y, r, g, b, scale].join(' '));

  it('is the match itself from the first', () => {
    const { all } = made({}, [ring()]);
    expect(between(all[0]!, all[1]!)).toEqual(all[1]!.source);
  });

  it.each(SHAPE_IDS)('follows the same tiles from one to the other, start to end: %s', (shape) => {
    const { all } = made({ shape }, [ring(), third]);
    const [, one, other] = all as [Rebuilt, Rebuilt, Rebuilt];
    const { source } = go(one, other, usual('sweep'));
    let grown = 0;
    source.forEach((place, i) => {
      if (place < 0) grown++;
      else expect(one.source[place]).toBe(other.source[i]);
    });
    if (one.scene.tiles.length === other.scene.tiles.length && shape !== 'blocks') expect(grown).toBe(0);
    for (const movement of ALL) {
      const { at } = go(one, other, usual(movement));
      expect(looks(at(0))).toEqual(looks(one.scene.tiles));
      expect(looks(at(1))).toEqual(looks(other.scene.tiles));
      const near = new Set(looks(plain(at(1e-9)).map((tile) => ({ ...tile, scale: 0, x: Math.round(tile.x), y: Math.round(tile.y) })))); // prettier-ignore
      const was = looks(one.scene.tiles.map((tile) => ({ ...tile, scale: 0, x: Math.round(tile.x), y: Math.round(tile.y) }))); // prettier-ignore
      expect(was.filter((tile) => !near.has(tile)).length).toBeLessThanOrEqual(was.length / 50);
    }
  });

  it.each(KINDS)('grows those that were not there, and shrinks away those that are not to be: %s', (kind) => {
    const { all } = made({ shape: 'square', variance: 0 }, [partClear(ring(), 0.5), third, partClear(ring(), 1)]);
    const [, half, full, none] = all as [Rebuilt, Rebuilt, Rebuilt, Rebuilt];
    expect(half.scene.tiles.length).toBeLessThan(full.scene.tiles.length);
    const { at, source } = go(half, full, usual(kind));
    expect(source.filter((place) => place < 0).length).toBe(full.scene.tiles.length - half.scene.tiles.length);
    expect(at(0)).toHaveLength(half.scene.tiles.length);
    expect(at(1)).toHaveLength(full.scene.tiles.length);
    const smallest = (tiles: readonly DrawnTile[]) => Math.min(...tiles.map(({ scale }) => scale));
    let before = plain(at(0)).length;
    for (let i = 1; i <= 400; i++) {
      const now = plain(at(i / 400));
      // Whatever has come since is still small.
      if (now.length > before) expect(smallest(now)).toBeLessThan(0.3);
      expect(now.length).toBeGreaterThanOrEqual(before);
      before = now.length;
    }
    // Out of nothing and back into it.
    for (const [from, to] of [
      [none, full],
      [full, none],
    ] as const) {
      const all = go(from, to, usual(kind));
      expect(all.at(0)).toHaveLength(from.scene.tiles.length);
      expect(all.at(0.5).length).toBeGreaterThan(0);
      expect(all.at(1)).toHaveLength(to.scene.tiles.length);
    }
  });

  it('fades the dot of a spiral in and out where one picture has none', () => {
    const { all } = made({ shape: 'spiral' }, [partClear(ring(), 1), third], 1);
    const [first, none, full] = all as [Rebuilt, Rebuilt, Rebuilt];
    for (const [from, to] of [
      [none, full],
      [first, none],
    ] as const) {
      const { at } = go(from, to, usual('sweep'));
      const solid = (moment: number) => at(moment).find(({ fixed }) => fixed)?.a ?? 0;
      for (let i = 0; i < 100; i++) expect(Math.abs(solid(i / 100) - solid((i + 1) / 100))).toBeLessThan(0.06);
      expect(Math.abs(solid(0) - solid(1))).toBe(1);
    }
  });

  it('takes the nearest where one tile is in several places', () => {
    const tile = (x: number) => ({ x, y: 0 }) as DrawnTile;
    const scene = (places: number[]) => ({ tiles: places.map(tile) }) as unknown as Rebuilt['scene'];
    const one = { scene: scene([0, 10, 50]), source: Int32Array.of(7, 7, 3) };
    const other = { scene: scene([9, 1, 20, 30]), source: Int32Array.of(7, 7, 3, 5) };
    expect([...between(one, other)]).toEqual([1, 0, 2, -1]);
  });
});

describe('how the tiles go', () => {
  /** When each tile sets off and arrives, and how it went, by watching it. */
  const watch = (motion: Path, some: Partial<Settings> = {}) => {
    const { from, end, at } = set({ shape: 'square', variance: 100, ...some }, motion);
    return { from, end, at };
  };
  /** Where, on average, the tiles are that have left by a moment, from 0 to 1 each way. */
  const gone = (motion: Path, moment = 0.12) => {
    const { from, at } = watch(motion);
    const still = new Set(plain(at(moment)).map(({ x, y, tip }) => (tip ? '' : `${x} ${y}`)));
    const left = from.tiles.filter(({ x, y }) => !still.has(`${x} ${y}`));
    expect(left.length).toBeGreaterThan(3);
    const mean = (of: (tile: DrawnTile) => number) => left.reduce((sum, tile) => sum + of(tile), 0) / left.length;
    return {
      x: mean(({ x }) => x / from.width),
      y: mean(({ y }) => y / from.height),
      far: mean(({ x, y }) => Math.hypot(x / from.width - 0.5, y / from.height - 0.5)),
    };
  };

  it.each(['sweep', 'flip'] as const)('leaves first from where it is told to: %s', (movement) => {
    // Few places have been filled yet, but some have, so this is a tendency.
    const first = (way: string) => gone({ ...usual(movement), spread: 30, way: way as Path['way'] });
    expect(first('left').x).toBeLessThan(0.3);
    expect(first('right').x).toBeGreaterThan(0.7);
    expect(first('top').y).toBeLessThan(0.3);
    expect(first('bottom').y).toBeGreaterThan(0.7);
    for (const down of ['top', 'bottom'])
      for (const across of ['left', 'right']) {
        const { x, y } = first(`${down}-${across}`);
        if (across === 'left') expect(x).toBeLessThan(0.45);
        else expect(x).toBeGreaterThan(0.55);
        if (down === 'top') expect(y).toBeLessThan(0.45);
        else expect(y).toBeGreaterThan(0.55);
      }
  });

  it.each(['swirl', 'flip'] as const)('goes outwards or inwards: %s', (movement) => {
    const ways = Object.keys(WAYS[movement]) as Path['way'][];
    const far = (start: string) =>
      ways.filter((way) => way.startsWith(start)).map((way) => gone({ ...usual(movement), way, spread: 30 }).far);
    expect(far('out').length).toBeGreaterThan(0);
    for (const out of far('out')) for (const inwards of far('in')) expect(out).toBeLessThan(inwards - 0.15);
  });

  it('turns a swirl either way, each the mirror of the other', () => {
    const [one, other] = (['out', 'out-clockwise'] as const).map((way) =>
      watch({ ...usual('swirl'), way, spread: 100 }),
    );
    const [a, b] = [plain(one!.at(0.5)), plain(other!.at(0.5))];
    let bowed = 0;
    a.forEach((tile, i) => {
      const [from, to] = [one!.from.tiles[one!.end.source[i]!]!, one!.end.scene.tiles[i]!];
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      expect(tile.x - middle.x).toBeCloseTo(middle.x - b[i]!.x, 6);
      expect(tile.y - middle.y).toBeCloseTo(middle.y - b[i]!.y, 6);
      bowed += Math.hypot(tile.x - middle.x, tile.y - middle.y);
      // Clockwise as it is seen, with y going down: to the right of the way it goes is inside the bend.
      const cross = (to.x - from.x) * (b[i]!.y - middle.y) - (to.y - from.y) * (b[i]!.x - middle.x);
      expect(cross).toBeLessThanOrEqual(1e-6);
    });
    expect(bowed).toBeGreaterThan(100);
  });

  it('has each tile in the air for as much of it as it is told to', () => {
    for (const spread of [10, 40, 100]) {
      const { from, end, at } = watch({ ...usual('sweep'), spread });
      const STEPS = 200;
      const flying = Array.from({ length: STEPS + 1 }, (_, i) => {
        const places = new Set([...from.tiles, ...end.scene.tiles].map(({ x, y }) => `${x} ${y}`));
        return plain(at(i / STEPS)).filter(({ x, y }) => !places.has(`${x} ${y}`)).length / from.tiles.length;
      });
      // The part of the time a tile flies, on average, is the part of the tiles that fly, over the whole of it.
      expect(flying.reduce((sum, part) => sum + part, 0) / STEPS).toBeCloseTo(spread / 100, 1);
      if (spread === 100) expect(Math.min(...flying.slice(5, -5))).toBeGreaterThan(0.95);
    }
  });

  it('goes straight with no curve, and with all of it as far aside as it goes along', () => {
    const aside = (movement: MovementId, curve: number) => {
      const { from, end, at } = watch({ ...usual(movement), curve, spread: 100 });
      return plain(at(0.5)).map((tile, i) => {
        const [a, b] = [from.tiles[end.source[i]!]!, end.scene.tiles[i]!];
        const far = Math.hypot(b.x - a.x, b.y - a.y);
        return far < 1 ? 0 : Math.hypot(tile.x - (a.x + b.x) / 2, tile.y - (a.y + b.y) / 2) / far;
      });
    };
    for (const movement of KINDS) {
      expect(Math.max(...aside(movement, 0))).toBeLessThan(1e-9);
      const most = Math.max(...aside(movement, 100));
      expect(most).toBeGreaterThan(0.95);
      expect(most).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('spins each tile that many times, and lands it as it should lie', () => {
    for (const shape of ['hex', 'triangle', 'words'] as const) {
      const { from, end, both, at } = set({ shape }, { ...usual('scatter'), spin: 2, spread: 100 });
      let before = plain(at(0));
      const turned = before.map(() => 0);
      for (let i = 1; i < 400; i++) {
        const now = plain(at(i / 400));
        if (i > 1) now.forEach((tile, j) => (turned[j]! += tile.turn! - before[j]!.turn!));
        before = now;
      }
      before.forEach((tile, i) => {
        const [a, b] = [from.tiles[end.source[i]!]!, end.scene.tiles[i]!];
        const short = ((((b.turn ?? 0) - (a.turn ?? 0)) % 360) + 540) % 360 - 180; // prettier-ignore
        expect(turned[i]! / 360).toBeCloseTo(2 + short / 360, 2);
        expect(Math.abs((((tile.turn! - (b.turn ?? 0)) % 360) + 540) % 360 - 180)).toBeLessThan(0.1); // prettier-ignore
      });
      expect(at(1).map(({ turn }) => turn)).toEqual(end.scene.tiles.map(({ turn }) => turn));
      expect(both.stamps.length).toBeGreaterThan(0);
    }
    const dot = set({ shape: 'spiral' }, { ...usual('sweep'), spin: 3 }).at(0.5).find(({ fixed }) => fixed)!; // prettier-ignore
    expect(dot.turn ?? 0).toBe(0);
  });

  it('is as it was before it could be told anything', () => {
    // What the code said then, and by how much a path may differ from it.
    const then: Record<string, [number, number]> = { sweep: [0.32, 0.075], swirl: [0.43, 0.45], scatter: [0.5, 0.125] };
    for (const movement of KINDS) {
      const { spread, curve, spin } = usual(movement);
      expect([spread / 100, spin, TIMES.duration, TIMES.pause]).toEqual([then[movement]![0], 0, 3.6, 1.2]);
      expect(Math.abs(curve / 100 - then[movement]![1])).toBeLessThanOrEqual(0.0050001);
    }
  });

  it('knows which changes are to the paths', () => {
    const motion = usual('sweep');
    const others: Partial<Path>[] = [{ way: 'top' }, { spread: 33 }, { curve: 9 }, { spin: 1 }, { movement: 'flip' }];
    expect(new Set([motion, ...others.map((other) => ({ ...motion, ...other }))].map(pathOf)).size).toBe(6);
  });

  const EXTREMES = ALL.flatMap((movement) =>
    Object.keys(WAYS[movement]).flatMap((way) =>
      [MOTION_LIMITS.spread.min, MOTION_LIMITS.spread.max].map((spread): [string, Path] => [
        `${movement} ${way} ${spread}`,
        { ...usual(movement), way: way as Path['way'], spread, curve: MOTION_LIMITS.curve.max, spin: 3 },
      ]),
    ),
  );
  it.each(EXTREMES)('starts and ends exactly right, and is nearly there just before: %s', (_, motion) => {
    for (const some of [{ shape: 'creatures', scatter: 100 }, { shape: 'spiral' }] as const) {
      const { from, end, at } = set({ ...some, across: 12 }, motion);
      expect(at(0)).toEqual(from.tiles);
      const last = plain(at(1));
      expect(last.map(({ x, y, r }) => [x, y, r])).toEqual(end.scene.tiles.map(({ x, y, r }) => [x, y, r]));
      const near = (tiles: DrawnTile[], to: readonly DrawnTile[]) => {
        for (const tile of tiles)
          expect(to.some(({ x, y }) => Math.hypot(x - tile.x, y - tile.y) < from.width / 50)).toBe(true);
      };
      near(plain(at(0.0005)), from.tiles);
      near(plain(at(0.9995)), last);
    }
  });
});

describe('flipping', () => {
  /** How wide a tile looks along the way it tips, from 1 when it is flat to 0 when it is edge on. */
  const open = ({ tip }: DrawnTile) => (tip ? 1 - tip.x ** 2 - tip.y ** 2 : 1);
  const place = ({ x, y }: DrawnTile) => `${x} ${y}`;

  it.each(SHAPE_IDS)('keeps every tile in its place, and changes it only when it is edge on: %s', (shape) => {
    const { from, end, both, at } = set({ shape, variance: 0 }, 'flip', bright(), ring(), 1);
    const face = ({ x, y, r, g, b, a, scale, turn, stamp }: DrawnTile) =>
      [x, y, r, g, b, a, scale, turn ?? 0, stamp].join(' ');
    const [first, second] = [new Set(from.tiles.map(face)), new Set(at(1).map(face))];
    let [narrow, seen] = [1, 0];
    for (let i = 1; i < 100; i++) {
      const tiles = at(i / 100).filter(({ fixed }) => !fixed);
      for (const tile of tiles) {
        expect(first.has(face(tile)) || second.has(face(tile))).toBe(true);
        expect(open(tile)).toBeGreaterThanOrEqual(-1e-9);
        narrow = Math.min(narrow, open(tile));
        if (tile.tip) seen++;
      }
      // One to a place, so that nothing is bare for longer than it takes to turn.
      if (from.tiles.length === end.scene.tiles.length && !['blocks', 'spiral'].includes(shape))
        expect(new Set(tiles.map(place)).size).toBe(tiles.length);
    }
    expect(narrow).toBeLessThan(0.1);
    expect(seen).toBeGreaterThan(from.tiles.length);
    expect(both.stamps.length).toBeGreaterThan(0);
  });

  it('turns over smoothly, and once unless it is told to do so more often', () => {
    for (const [spin, spread] of [
      [0, 100],
      [2, 100],
      [0, 30],
    ] as const) {
      // prettier-ignore
      const { from, at } = set({ shape: 'square', variance: 0 }, { ...usual('flip'), spread, spin }, bright(), ring(), 1); // prettier-ignore
      const one = place(from.tiles[25]!);
      const own = from.tiles[25]!.r;
      let was = { open: 1, own: true };
      let changes = 0;
      for (let i = 1; i <= 1000; i++) {
        const tile = at(i / 1000).find((other) => place(other) === one)!;
        expect(at(i / 1000).filter((other) => place(other) === one)).toHaveLength(1);
        const now = { open: open(tile), own: tile.r === own };
        expect(Math.abs(now.open - was.open)).toBeLessThan(spread < 100 ? 0.08 : 0.05);
        if (now.own !== was.own) {
          changes++;
          expect(now.open + was.open).toBeLessThan(0.12);
        }
        was = now;
      }
      expect(changes).toBe(1 + 2 * spin);
    }
  });

  it('tips the way the wave goes', () => {
    const tips = (way: Path['way']) => {
      const { from, at } = set({ shape: 'square' }, { ...usual('flip'), way, spread: 100 });
      const tipped = plain(at(0.3)).filter(({ tip }) => tip);
      expect(tipped.length).toBeGreaterThan(from.tiles.length * 0.9);
      return tipped.map(({ tip, x, y }) => ({ along: Math.atan2(tip!.y, tip!.x), x: x - from.width / 2, y: y - from.height / 2 })); // prettier-ignore
    };
    for (const [way, along] of [
      ['left', 0],
      ['right', 0],
      ['top', 90],
      ['bottom', 90],
      ['top-left', 45],
      ['bottom-right', 45],
      ['top-right', -45],
      ['chance', 0],
    ] as const)
      // prettier-ignore
      for (const tile of tips(way)) expect(Math.abs(Math.sin(tile.along - (along * Math.PI) / 180))).toBeLessThan(1e-9);
    for (const { along, x, y } of tips('out'))
      if (Math.hypot(x, y) > 1) expect(Math.abs(Math.sin(along - Math.atan2(y, x)))).toBeLessThan(1e-9);
  });

  it('takes pictures that are part or all clear', () => {
    const { from, at, end } = set({}, 'flip', partClear(bright()), ring());
    expect(at(0)).toHaveLength(from.tiles.length);
    expect(at(1)).toHaveLength(end.scene.tiles.length);
    expect(at(1).length).toBeGreaterThan(from.tiles.length);
    const gone = set({}, 'flip', bright(), partClear(ring(), 1));
    expect(gone.at(0.99).length).toBeLessThan(gone.from.tiles.length / 4);
    expect(gone.at(1)).toEqual([]);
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

  it.each(['sweep', 'flip'] as const)('do not leave the dot in the middle to change all at once: %s', (kind) => {
    const { at } = set({ shape: 'spiral', variance: 0 }, kind, bright(), ring(), 1);
    const dot = (moment: number) => ({ ...at(moment).find(({ fixed }) => fixed)! });
    expect(gap(dot(0), dot(1))).toBeGreaterThan(20);
    for (let i = 0; i < 300; i++) expect(gap(dot(i / 300), dot((i + 1) / 300))).toBeLessThan(6);
  });
});

describe('built from nothing', () => {
  const build = usual('sweep');
  const shapes = [0, 1, 2, 5].flatMap((more) => [true, false].map((loops) => [more, loops] as const));

  it('starts a loop on the first picture, and is through nothing and back to it by the end', () => {
    const route = by(0, { build, pause: 3 });
    expect(lengthOf(route)).toBe(3000 + 3600 + 250 + 3600);
    const at = (elapsed: number) => momentAt(elapsed, route);
    expect([0, 3000, 4800, 6600, 6850, 8650, 10450].map(at)).toEqual([0, 0, 0.5, 1, 1, 1.5, 0]);
    expect(startsOf(route, 0)).toBe(3000);
  });

  it('starts from nothing and ends on the last picture where it plays once', () => {
    const one = by(0, { build, pause: 3, loops: false });
    expect(lengthOf(one)).toBe(250 + 3600 + 3000);
    expect([0, 250, 2050, 3850, 6850].map((elapsed) => momentAt(elapsed, one))).toEqual([1, 1, 1.5, 0, 0]);
    const three = by(2, { build, loops: false });
    expect(lengthOf(three)).toBe(250 + 3 * 3600 + 3 * 1200);
    expect(momentAt(0, three)).toBe(3);
    expect(momentAt(lengthOf(three), three)).toBe(2);
    expect(onwards(lengthOf(three) - 10, 20, three).over).toBe(true);
  });

  it.each(shapes)('goes on without a jump all the way round: %i more, looping %s', (more, loops) => {
    const route = by(more, { build, loops });
    const stops = more + 2;
    let before = momentAt(0, route);
    for (let elapsed = 10; elapsed <= lengthOf(route); elapsed += 10) {
      const now = momentAt(elapsed, route);
      const on = (now - before + stops) % stops;
      expect(on).toBeLessThan(0.01);
      before = now;
    }
    if (loops) expect(before).toBe(momentAt(0, route));
    else expect(before).toBe(more);
  });

  it('knows the stop with nothing in it as one past the last picture', () => {
    expect(stepAt(0.5, 1, true)).toEqual({ from: 0, to: 1, part: 0.5 });
    expect(stepAt(1, 1, true)).toEqual({ from: 0, to: 1, part: 1 });
    expect(stepAt(1.25, 1, true)).toEqual({ from: 1, to: 0, part: 0.25 });
    expect(stepAt(2.5, 3, true)).toEqual({ from: 2, to: 3, part: 0.5 });
    expect(stepAt(3.5, 3, true)).toEqual({ from: 3, to: 0, part: 0.5 });
    expect(stepAt(4, 3, true)).toMatchObject({ part: 0 });
    expect(stepAt(2.5, 3)).toEqual({ from: 2, to: 0, part: 0.5 });
  });

  it('keeps the moment it is at as it is told to take another time, or to end', () => {
    const was = by(2, { build });
    const others = [by(2, { build, loops: false }), by(2, { build, duration: 1, pause: 0 })];
    for (const now of others)
      for (let elapsed = 0; elapsed < lengthOf(was); elapsed += 170)
        expect(momentAt(retimed(elapsed, was, now), now)).toBeCloseTo(momentAt(elapsed, was), 6);
    // Without the stop there is nothing to come from, and the first picture stands instead.
    const without = by(2);
    expect(momentAt(retimed(startsOf(was, 3) - 100, was, without), without)).toBe(0);
    expect(momentAt(retimed(startsOf(was, 3) + 900, was, without), without)).toBe(0);
    expect(momentAt(retimed(startsOf(was, 1) + 1800, was, without), without)).toBeCloseTo(1.5);
  });

  it('lets one picture that is not built stand for as long as it would have stood and crossed', () => {
    for (const loops of [true, false]) {
      const route = by(0, { pause: 0, duration: 1, loops });
      expect(lengthOf(route)).toBe(1000);
      for (const elapsed of [0, 500, 999, 1000]) expect(momentAt(elapsed, route)).toBe(0);
      expect(onwards(990, 20, route).over).toBe(!loops);
    }
    const now = by(0, { build });
    expect(momentAt(retimed(400, by(0), now), now)).toBe(0);
    expect(momentAt(retimed(startsOf(now, 0) + 900, now, by(0)), by(0))).toBe(0);
  });
});
