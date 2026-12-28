import { describe, expect, it } from 'vitest';
import { layMosaic, makeMosaic } from '../src/core/mosaic';
import { seeded } from '../src/core/random';
import { DEFAULTS, fromLink, settle, toLink, widestGap, type Settings } from '../src/core/settings';
import { SHAPE_IDS, SHAPES, type ShapeId, type Space } from '../src/core/shapes';
import { area, contains, distanceToEdge, flatten, type P } from './path';

const SOFT = ['triangle', 'square', 'pentagon', 'bricks', 'penrose', 'octagon'] as const satisfies readonly ShapeId[];
/** Large, so that the thousandth a path is rounded to is nothing. */
const SCALE = 1000;
const TENS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

const space = (some: Partial<Space> = {}): Space => ({
  ...DEFAULTS,
  across: 9.3,
  down: 7.6,
  inward: 0,
  grown: 1,
  strays: false,
  flowing: false,
  pitch: SCALE,
  picture: { sample: () => ({ r: 128, g: 128, b: 128, a: 1 }), perTile: 1 },
  ...some,
});

const layOut = (id: ShapeId, some: Partial<Space> = {}) => SHAPES[id].layOut(space(some));

const pathsOf = (id: ShapeId, some: Partial<Space> = {}): string[] =>
  layOut(id, some).stamps.map((stamp) => {
    if (stamp.kind !== 'path') throw new Error('Not a path.');
    return stamp.d;
  });

/** Each different tile, as points in tiles. */
const outlines = (id: ShapeId, some: Partial<Space> = {}, steps = 48): P[][] =>
  pathsOf(id, some).map((d) => flatten(d, steps).map(([x, y]): P => [x / SCALE, y / SCALE]));

const side = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Whether an outline goes over itself anywhere, by more than rounding could make it. */
function crossesItself(points: P[]): boolean {
  const ends = points.filter((p, i) => {
    const before = points[(i + points.length - 1) % points.length]!;
    return Math.hypot(p[0] - before[0], p[1] - before[1]) > 1e-5;
  });
  const n = ends.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = [ends[i]!, ends[(i + 1) % n]!];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [c, d] = [ends[j]!, ends[(j + 1) % n]!];
      if (side(a, b, c) * side(a, b, d) < -1e-15 && side(c, d, a) * side(c, d, b) < -1e-15) return true;
    }
  }
  return false;
}

/** How many tiles are over each spot, leaving out spots on an edge, where either side is right. */
function covers(id: ShapeId, some: Partial<Space>, spots: P[]): number[] {
  const { placed } = layOut(id, some);
  const shapes = outlines(id, some);
  return spots.flatMap(([x, y]) => {
    const near = placed.filter((p) => Math.abs(p.x - x) < 2 && Math.abs(p.y - y) < 2);
    const about = near.map((p): [P[], P] => [shapes[p.tile]!, [x - p.x, y - p.y]]);
    if (about.some(([shape, at]) => distanceToEdge(shape, at) < 1e-3)) return [];
    return [about.filter(([shape, at]) => contains(shape, at)).length];
  });
}

/** Spots all over a rectangle, half of them crowded along its edges, where a tile left out would show. */
function spotsIn(width: number, height: number, count: number): P[] {
  const random = seeded(11);
  return Array.from({ length: count }, (_, i): P => {
    const [x, y] = [random() * width, random() * height];
    const in_ = random() * 0.1;
    return [
      [x, y],
      [x, in_],
      [x, y],
      [x, height - in_],
      [x, y],
      [in_, y],
      [x, y],
      [width - in_, y],
    ][i % 8] as P;
  });
}

describe.each(SOFT)('%s, softened', (id) => {
  it('covers the plane exactly once, right up to the edge, however soft', () => {
    for (const soft of [1, 30, 50, 80, 100]) {
      const counts = covers(id, { soft }, spotsIn(9.3, 7.6, 400));
      expect(counts.length).toBeGreaterThan(340);
      expect(
        counts.filter((count) => count !== 1),
        `${soft}%`,
      ).toEqual([]);
    }
  });

  it('keeps the area of every tile, and where it goes', () => {
    const plain = layOut(id);
    const areas = outlines(id).map(area);
    for (const soft of TENS) {
      outlines(id, { soft }).forEach((points, i) => expect(area(points)).toBeCloseTo(areas[i]!, 3));
      // Others may come in at the edge, but after these, so that no tile changes its shade.
      expect(layOut(id, { soft }).placed.slice(0, plain.placed.length)).toEqual(plain.placed);
    }
  });

  it('turns every corner into a smooth line or a point at the most, and half way there at half', () => {
    /** How far the line turns at each place where one side becomes the next, in degrees. */
    const turnsOf = (soft: number) =>
      pathsOf(id, { soft }).map((d) => {
        const n = [...d.matchAll(/-?[\d.]+(?:e-?\d+)?/g)].map(Number);
        const points = Array.from({ length: n.length / 2 }, (_, i): P => [n[2 * i]!, n[2 * i + 1]!]);
        const pieces = (points.length - 1) / 3;
        return Array.from({ length: pieces }, (_, i) => {
          const end = (3 * i + 3) % (3 * pieces);
          const [before, at, after] = [points[3 * i + 2]!, points[3 * i + 3]!, points[end + 1]!];
          const turn =
            Math.atan2(after[1] - at[1], after[0] - at[0]) - Math.atan2(at[1] - before[1], at[0] - before[0]);
          return Math.abs((Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI);
        });
      });
    const [none, half, all] = [0.0001, 50, 100].map(turnsOf) as [number[][], number[][], number[][]];
    all.flat().forEach((turn) => expect(Math.min(turn, 180 - turn)).toBeLessThan(0.5));
    // Something has come to a point or gone smooth that was neither.
    expect(none.flat().some((turn) => turn > 20 && turn < 160)).toBe(true);
    half.forEach((turns, i) =>
      turns.forEach((turn, k) => expect(turn).toBeCloseTo((none[i]![k]! + all[i]![k]!) / 2, -0.5)),
    );
  });

  it('leaves the same gap all the way round', () => {
    // Up to where the first of them is held back.
    for (const [size, gap] of [
      [12, 1],
      [12, 2],
      [60, 2],
      [60, 10],
    ] as const) {
      const pitch = size + gap;
      const inward = gap / 2 / pitch;
      for (const soft of [20, 50, 80, 100]) {
        const whole = outlines(id, { soft }, 60);
        outlines(id, { soft, inward }, 7).forEach((points, i) => {
          for (const at of points) {
            const off = (distanceToEdge(whole[i]!, at) - inward) * pitch;
            expect(Math.abs(off), `${size}/${gap} px at ${soft}%`).toBeLessThan(0.05);
          }
        });
      }
    }
  });

  it('never crosses itself or vanishes, at any gap or softness', () => {
    for (const [size, gap] of [
      ...[0, 1, 2, 3, 4, 5, 6].map((each) => [12, each]),
      ...[0, 1].map((each) => [2, each]),
      // Where one comes nearest to crossing itself.
      [3, 0],
      [5, 0],
      [21, 8],
      [38, 7],
      [44, 14],
      [59, 11],
      [60, 19],
      ...[0, 11, 20].map((each) => [40, each]),
    ] as [number, number][]) {
      expect(gap).toBeLessThanOrEqual(widestGap(size));
      const inward = (gap === 0 ? -0.5 : gap / 2) / (size + gap);
      const straight = outlines(id, { inward }).map(area);
      for (const soft of TENS) {
        outlines(id, { soft, inward }, 12).forEach((points, i) => {
          expect(crossesItself(points), `${size}/${gap} px at ${soft}%`).toBe(false);
          expect(area(points)).toBeGreaterThan(straight[i]! * 0.55);
          expect(area(points)).toBeLessThan(straight[i]! * 1.2);
        });
      }
    }
  });

  it('grows softer with every step, until the gap allows no more', () => {
    for (const inward of [1 / 26, 1 / 6]) {
      const drawn = [0, ...TENS].map((soft) => pathsOf(id, { soft, inward }).join());
      const held = drawn.findIndex((d, i) => d === drawn[i + 1]);
      // Only the widest gap holds any back, and only those with thin parts to pinch.
      const thin = id === 'pentagon' || id === 'penrose' || id === 'octagon';
      expect(held !== -1).toBe(inward > 0.1 && thin);
      const steps = held === -1 ? drawn : drawn.slice(0, held + 1);
      expect(new Set(steps).size).toBe(steps.length);
      // From there on it stays the same, and does not wander.
      if (held !== -1) expect(new Set(drawn.slice(held)).size).toBe(1);
      // A gap of a twelfth holds nothing back, and the widest leaves some softness to every shape.
      expect(steps.length).toBeGreaterThan(inward < 0.1 ? 10 : 3);
    }
  });

  it('reaches as far over its neighbours all the way round with no gap, at the corners too', () => {
    for (const soft of [1, 50, 100]) {
      const over = 0.5 / 12;
      const reaching = outlines(id, { soft, inward: -over }, 24);
      outlines(id, { soft }, 24).forEach((points, i) => {
        for (const at of points) expect(distanceToEdge(reaching[i]!, at) * 12, `${soft}%`).toBeGreaterThan(0.45);
      });
    }
  });

  it('reaches no further past a corner than a straight tile may, where tiles lie over each other', () => {
    for (const soft of TENS) {
      const whole = outlines(id, { soft }, 60);
      outlines(id, { soft, inward: -0.5 / 12 }, 12).forEach((points, i) => {
        for (const at of points) expect(distanceToEdge(whole[i]!, at) * 12).toBeLessThan(1.2);
      });
    }
  });
});

const data = Array.from({ length: 30 * 20 }, (_, i) => [(i * 7) % 256, (i * 13) % 256, 90, 255]).flat();
const image = { width: 30, height: 20, data };
const lay = (some: Partial<Settings>) => layMosaic(image, settle({ across: 20, ...some }));

describe('in a flow', () => {
  it.each(['penrose', 'octagon'] as const)('%s lies level, one stamp to a kind of tile', (id) => {
    const some = { flowing: true, strays: true };
    const [plain, soft] = [layOut(id, some), layOut(id, { ...some, soft: 60 })];
    expect(soft.stamps).toHaveLength(plain.stamps.length);
    const areas = outlines(id, some).map(area);
    outlines(id, { ...some, soft: 60 }).forEach((points, i) => expect(area(points)).toBeCloseTo(areas[i]!, 3));
  });
});

describe('the setting', () => {
  it('belongs to six shapes, and does nothing to the rest', () => {
    expect(SHAPE_IDS.filter((id) => SHAPES[id].options.includes('soft')).sort()).toEqual([...SOFT].sort());
    for (const shape of SHAPE_IDS) {
      const [plain, soft] = [0, 60].map((each) => makeMosaic(image, settle({ shape, across: 12, soft: each })).svg);
      expect(plain === soft, shape).toBe(!(SOFT as readonly string[]).includes(shape));
    }
  });

  it('is left out of a link until it is moved, and survives one', () => {
    for (const shape of ['square', 'hex', 'penrose'] as const) {
      expect(toLink({ ...DEFAULTS, shape })).not.toContain('soft=');
      const moved = { ...DEFAULTS, shape, soft: 35 };
      expect(toLink(moved)).toContain('soft=35');
      expect(fromLink(toLink(moved))).toEqual(moved);
    }
    expect(fromLink('shape=square&soft=wavy').soft).toBe(0);
    expect(fromLink('soft=900').soft).toBe(100);
    expect(fromLink('soft=-5').soft).toBe(0);
  });

  it('leaves every tile its place, its shade and its size', () => {
    for (const shape of SOFT) {
      for (const some of [{}, { scaling: 'random', shrink: 40 }, { gap: 0 }] as Partial<Settings>[]) {
        const key = ({ x, y, r, g, b, scale }: { [K in 'x' | 'y' | 'r' | 'g' | 'b' | 'scale']: number }) =>
          [x, y, r, g, b, scale].join();
        const soft = new Set(lay({ shape, soft: 70, ...some }).tiles.map(key));
        for (const tile of lay({ shape, ...some }).tiles) expect(soft.has(key(tile)), shape).toBe(true);
      }
    }
  });

  it('goes with loose tiles and a flow, and adds only a little to the file', () => {
    for (const shape of SOFT) {
      const loose = { shape, scatter: 40, twist: 30, flow: 'swirl' } as const;
      const [plain, soft] = [0, 100].map((each) => makeMosaic(image, settle({ ...loose, across: 60, soft: each })));
      expect(soft!.svg).toMatch(/<path[^>]* d="M[^"]*C/);
      expect(soft!.svg.length - plain!.svg.length, shape).toBeLessThan(plain!.svg.length * 0.05 + 12 * 1024);
      const still = [0, 100].map((each) => makeMosaic(image, settle({ shape, across: 60, soft: each })).svg.length);
      expect(still[1]! - still[0]!, shape).toBeLessThan(12 * 1024 + 60 * 6 * 80);
    }
  });
});
