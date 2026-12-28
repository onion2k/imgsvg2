/**
 * The tilings that never repeat. What is measured is the layout and the paths it writes, so this shares nothing with the
 * code that works them out.
 */
import { describe, expect, it } from 'vitest';
import { swatch } from '../src/core/mosaic';
import { seeded } from '../src/core/random';
import { DEFAULTS } from '../src/core/settings';
import { SHAPES, type ShapeId, type Space } from '../src/core/shapes';
import { area, contains, distanceToEdge, flatten, type P } from './path';

const ENDLESS = ['penrose', 'octagon', 'hat'] as const;
const PHI = (1 + Math.sqrt(5)) / 2;
/** Written large, so that rounding in the path is far below what is being measured. */
const SCALE = 1000;
/** A gap of half the tile's size: size 2, gap 1, half on each side. And no gap at the smallest size, half a pixel over. */
const WIDEST = 1 / 6;
const OVER = -0.25;

type Laid = { shapes: P[][]; placed: readonly { x: number; y: number; tile: number; turn?: number }[] };

function lay(id: ShapeId, across: number, down: number, some: Partial<Space> = {}): Laid {
  const space = {
    ...DEFAULTS,
    inward: 0,
    grown: 1,
    strays: false,
    flowing: false,
    pitch: SCALE,
    picture: { sample: () => ({ r: 128, g: 128, b: 128, a: 1 }), perTile: 1 },
    ...some,
    across,
    down,
  };
  const { stamps, placed } = SHAPES[id].layOut(space);
  const shapes = stamps.map((stamp) => {
    if (stamp.kind !== 'path') throw new Error('Not a path.');
    return flatten(stamp.d).map(([x, y]): P => [x / SCALE, y / SCALE]);
  });
  return { shapes, placed };
}

/** The tiles near a spot, by whole squares, so that the largest mosaic can be looked at in reasonable time. */
function byPlace({ placed }: Laid) {
  const cells = new Map<string, number[]>();
  placed.forEach(({ x, y }, i) => {
    const key = `${Math.floor(x)} ${Math.floor(y)}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  });
  return ([x, y]: P): number[] => {
    const found: number[] = [];
    for (let i = -2; i <= 2; i++) {
      for (let j = -2; j <= 2; j++) found.push(...(cells.get(`${Math.floor(x) + i} ${Math.floor(y) + j}`) ?? []));
    }
    return found;
  };
}

/** How many tiles are over each spot, leaving out spots on an edge, where either side is right. */
function covers(laid: Laid, spots: P[]): number[] {
  const near = byPlace(laid);
  return spots.flatMap((spot) => {
    const about = near(spot).map((i): [P[], P] => {
      const { x, y, tile } = laid.placed[i]!;
      return [laid.shapes[tile]!, [spot[0] - x, spot[1] - y]];
    });
    if (about.some(([shape, at]) => distanceToEdge(shape, at) < 1e-4)) return [];
    return [about.filter(([shape, at]) => contains(shape, at)).length];
  });
}

/** Spots all over a rectangle, and as many again crowded into its four corners. */
function spotsIn(width: number, height: number, count: number, seed = 7): P[] {
  const random = seeded(seed);
  return Array.from({ length: count }, (_, i): P => {
    if (i % 2) return [random() * width, random() * height];
    const [x, y] = [random() * Math.min(3, width), random() * Math.min(3, height)];
    return [i % 4 ? x : width - x, i % 8 < 4 ? y : height - y];
  });
}

const keyOf = (x: number, y: number, tile: number) => `${Math.round(x * 1000)} ${Math.round(y * 1000)} ${tile}`;

/** Every place within a thousandth, as a rounded number may fall either side. */
function holder(placed: Laid['placed']) {
  const keys = new Set(placed.map(({ x, y, tile }) => keyOf(x, y, tile)));
  return (x: number, y: number, tile: number) =>
    [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => keys.has(keyOf(x + i / 1000, y + j / 1000, tile))));
}

/** The shifts of up to 20 tiles that lay the middle of a tiling on itself. */
function repeats(id: ShapeId): number {
  const { placed } = lay(id, 64, 64);
  const has = holder(placed);
  const middle = placed.filter(({ x, y }) => Math.abs(x - 32) < 10 && Math.abs(y - 32) < 10);
  const first = middle[0]!;
  return placed.filter(({ x, y, tile }) => {
    const [dx, dy] = [x - first.x, y - first.y];
    if (tile !== first.tile || Math.hypot(dx, dy) < 0.01 || Math.hypot(dx, dy) > 20) return false;
    return middle.every((one) => has(one.x + dx, one.y + dy, one.tile));
  }).length;
}

/** Which way the longest line across a shape lies, in degrees from level. */
function lie(shape: P[]): number {
  let [longest, way] = [0, 0];
  for (const a of shape) {
    for (const b of shape) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length > longest + 1e-4) [longest, way] = [length, (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI];
    }
  }
  return ((way % 180) + 180) % 180;
}

describe.each(ENDLESS)('%s', (id) => {
  it('covers every spot once, whatever the seed', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const laid = lay(id, 30, 20, { seed: seed === 40 ? 999_999 : seed * seed });
      const found = covers(laid, spotsIn(30, 20, 400, seed));
      expect(found.length).toBeGreaterThan(350);
      expect(new Set(found), `seed ${seed}`).toEqual(new Set([1]));
    }
  });

  it.each([
    [200, 300],
    [7, 7168],
    [7168, 7],
    [2, 2],
    [1, 1],
  ])('covers every spot once, %d by %d', (across, down) => {
    for (const seed of [1, 2, 999_999]) {
      const laid = lay(id, across, down, { seed });
      expect(new Set(covers(laid, spotsIn(across, down, 2000))), `seed ${seed}`).toEqual(new Set([1]));
    }
  });

  it('reaches both ends of the longest picture, whatever the seed', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const laid = lay(id, 7, 7168, { seed });
      const ends = spotsIn(7, 30, 60, seed).map(([x, y], i): P => [x, i % 2 ? y : 7168 - y]);
      expect(new Set(covers(laid, ends)), `seed ${seed}`).toEqual(new Set([1]));
    }
  });

  it('has as many tiles as any other shape, and none out of sight', () => {
    const { shapes, placed } = lay(id, 100, 100);
    expect(placed.length).toBeGreaterThan(10_000);
    expect(placed.length).toBeLessThan(10_500);
    const sizes = placed.reduce((sum, { tile }) => sum + area(shapes[tile]!), 0);
    expect(sizes / placed.length).toBeCloseTo(1, 2);
    for (const { x, y, tile } of placed) {
      const xs = shapes[tile]!.map((p) => p[0] + x);
      const ys = shapes[tile]!.map((p) => p[1] + y);
      expect(Math.max(...xs) > 0 && Math.max(...ys) > 0 && Math.min(...xs) < 100 && Math.min(...ys) < 100).toBe(true);
    }
  });

  it('does not repeat', () => expect(repeats(id)).toBe(0));

  it('leaves the gap asked for along every edge, and no overlap', () => {
    const inward = 0.03;
    const whole = lay(id, 12, 9);
    const shrunk = lay(id, 12, 9, { inward });
    const near = byPlace(whole);
    let checked = 0;
    for (const spot of spotsIn(12, 9, 2500)) {
      const at = (i: number): P => [spot[0] - whole.placed[i]!.x, spot[1] - whole.placed[i]!.y];
      const own = near(spot).find((i) => contains(whole.shapes[whole.placed[i]!.tile]!, at(i)));
      if (own === undefined) continue;
      const edge = distanceToEdge(whole.shapes[whole.placed[own]!.tile]!, at(own));
      const over = near(spot).filter((i) => contains(shrunk.shapes[shrunk.placed[i]!.tile]!, at(i)));
      if (Math.abs(edge - inward) < 0.001) continue;
      // Corners are kept sharp, so just inside a corner a spot may be past the gap and still outside the tile.
      if (edge < inward) expect(over).toEqual([]);
      else if (edge > 4 * inward) expect(over).toEqual([own]);
      checked++;
    }
    expect(checked).toBeGreaterThan(2000);
  });

  it('loses no tile at the widest gap, and shows nothing between them with none', () => {
    const { shapes } = lay(id, 12, 9);
    lay(id, 12, 9, { inward: WIDEST }).shapes.forEach((shape, i) => {
      expect(area(shape)).toBeGreaterThan(0.05);
      expect(area(shape)).toBeLessThan(area(shapes[i]!));
      for (const p of shape) expect(contains(shapes[i]!, p)).toBe(true);
    });
    expect(Math.min(...covers(lay(id, 12, 9, { inward: OVER }), spotsIn(12, 9, 1500)))).toBeGreaterThanOrEqual(1);
  });

  it('is the same for the same seed, and another part for another', () => {
    const places = (seed: number) => lay(id, 20, 20, { seed }).placed;
    expect(places(5)).toEqual(places(5));
    for (let seed = 1; seed < 300; seed++) {
      const has = holder(places(seed));
      const shared = places(seed + 1).filter(({ x, y, tile }) => has(x, y, tile)).length;
      expect(shared, `seeds ${seed} and ${seed + 1}`).toBeLessThan(20);
    }
  });

  it('keeps to the same part about the middle as the detail or the proportions change', () => {
    const [small, large] = [lay(id, 20, 14, { seed: 3 }).placed, lay(id, 90, 130, { seed: 3 }).placed];
    const has = holder(large);
    for (const { x, y, tile } of small) expect(has(x + 35, y + 58, tile)).toBe(true);
  });

  it('has every tile that could stray into sight, after the rest and in no other order', () => {
    const plain = lay(id, 14, 9, { grown: 1.75 }).placed;
    const wide = lay(id, 14, 9, { grown: 1.75, strays: true }).placed;
    expect(plain.length).toBeGreaterThan(lay(id, 14, 9).placed.length);
    expect(wide.slice(0, plain.length)).toEqual(plain);
    expect(new Set(wide.map(({ x, y, tile }) => keyOf(x, y, tile))).size).toBe(wide.length);
    // Against a larger piece of the same part. A tile may go one tile from its place, and lie any way.
    const { shapes, placed } = lay(id, 34, 29);
    const has = holder(wide);
    let round = 0;
    for (const { x: ownX, y: ownY, tile } of placed) {
      const [x, y] = [ownX - 10, ownY - 10];
      const reach = 1 + 1.75 * Math.max(...shapes[tile]!.map((p) => Math.hypot(...p)));
      if (x + reach < 0.01 || y + reach < 0.01 || x - reach > 13.99 || y - reach > 8.99) continue;
      expect(has(x, y, tile)).toBe(true);
      round++;
    }
    expect(round).toBeGreaterThan(plain.length + 50);
  });

  it('has its tiles lie level in a flow, in the places they had', () => {
    const wide = lay(id, 14, 9, { strays: true });
    const level = lay(id, 14, 9, { strays: true, flowing: true });
    expect(level.shapes).toHaveLength(2);
    for (const shape of level.shapes) {
      const square = shape.length === 4 && Math.abs(Math.hypot(...shape[0]!) - Math.hypot(...shape[1]!)) < 0.01;
      // A square is as long both ways, and lies on its side, as the plain square does.
      expect(Math.min(lie(shape) % (square ? 45 : 180), 180 - lie(shape))).toBeLessThan(0.1);
    }
    expect(level.placed.map(({ x, y }) => [x, y])).toEqual(wide.placed.map(({ x, y }) => [x, y]));
    level.placed.forEach(({ tile, turn }, i) => {
      expect(turn).toBeUndefined();
      expect(area(level.shapes[tile]!)).toBeCloseTo(area(wide.shapes[wide.placed[i]!.tile]!), 3);
    });
  });
});

it('knows a tiling that does repeat', () => expect(repeats('hex')).toBeGreaterThan(100));

it('Hat grows a larger piece for a picture longer than there can be', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const ends = spotsIn(2, 30, 30, seed).map(([x, y], i): P => [x, i % 2 ? y : 28_000 - y]);
    expect(new Set(covers(lay('hat', 2, 28_000, { seed }), ends)), `seed ${seed}`).toEqual(new Set([1]));
  }
});

it.each(['penrose', 'octagon'] as const)('%s has more and smaller tiles on its button, which they still fill', (id) => {
  const button = swatch(id, 3, 2);
  expect(button).toContain('viewBox="0 0 48 32"');
  const places = [...button.matchAll(/translate\((\S+) (\S+)\)/g)].map(([, x, y]) => [Number(x), Number(y)] as const);
  expect(places.length).toBeGreaterThan(16);
  expect(Math.max(...places.map(([x]) => x))).toBeGreaterThan(40);
  expect(Math.max(...places.map(([, y]) => y))).toBeGreaterThan(26);
  expect(Math.max(...places.map(([x]) => x))).toBeLessThan(60);
});

describe('each is the tiling it says it is', () => {
  /** How many of one kind there are to one of another. */
  const ratio = (id: ShapeId, isFirst: (shape: P[]) => boolean) => {
    const { shapes, placed } = lay(id, 200, 150);
    const first = shapes.map(isFirst);
    const count = placed.filter(({ tile }) => first[tile]).length;
    return count / (placed.length - count);
  };
  const within = (found: number, wanted: number) => expect(Math.abs(found / wanted - 1)).toBeLessThan(0.03);

  it('Penrose has φ fat diamonds to each thin one', () =>
    within(
      ratio('penrose', (s) => area(s) > 1),
      PHI,
    ));

  it('Eightfold has √2 diamonds to each square', () =>
    within(
      ratio('octagon', (s) => area(s) < 1),
      Math.SQRT2,
    ));

  it('Hat has φ⁴ hats to each mirrored one, all of one size', () => {
    const wise = (shape: P[]) => shape.reduce((sum, [x, y], i) => sum + x * shape[(i + 1) % 13]![1] - y * shape[(i + 1) % 13]![0], 0) > 0; // prettier-ignore
    const found = ratio('hat', wise);
    within(Math.max(found, 1 / found), PHI ** 4);
    for (const shape of lay('hat', 2, 2).shapes) {
      expect(shape).toHaveLength(13);
      expect(area(shape)).toBeCloseTo(1, 4);
    }
  });

  /** The corners that meet at each point, in tenths or eighths of a turn round it, by how many ways there are. */
  const meetings = (id: ShapeId) => {
    const found = new Map<string, number[]>();
    const { shapes, placed } = lay(id, 100, 100);
    for (const { x, y, tile } of placed) {
      const shape = shapes[tile]!;
      shape.forEach(([px, py], i) => {
        const [a, b] = [shape[(i + 3) % 4]!, shape[(i + 1) % 4]!];
        const turn = Math.abs(Math.atan2(a[1] - py, a[0] - px) - Math.atan2(b[1] - py, b[0] - px));
        const key = `${Math.round((x + px) * 50)} ${Math.round((y + py) * 50)}`;
        found.set(key, [...(found.get(key) ?? []), Math.round((Math.min(turn, 2 * Math.PI - turn) * 180) / Math.PI)]);
      });
    }
    const whole = [...found.values()].filter((angles) => Math.abs(angles.reduce((a, b) => a + b, 0) - 360) < 3);
    return new Set(whole.map((angles) => angles.sort((a, b) => a - b).join()));
  };

  // The same diamonds can be laid without a repeat in other ways, with corners that Penrose's rules never let meet.
  it('Penrose has only the meetings of corners that its rules allow', () => {
    expect([...meetings('penrose')].sort()).toEqual([
      '108,108,144',
      '36,36,36,36,72,72,72',
      '36,36,72,108,108',
      '36,36,72,72,72,72',
      '72,144,144',
      '72,72,72,144',
      '72,72,72,72,72',
    ]);
  });

  it('Eightfold has only the six meetings of corners that its rules allow', () => {
    expect(meetings('octagon').size).toBe(6);
  });
});
