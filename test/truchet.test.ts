/** The Truchet tiles, by the paths they write: the lines are read back and followed from square to square. */
import { describe, expect, it } from 'vitest';
import { FLOWS } from '../src/core/flow';
import type { Pixels } from '../src/core/image';
import { layMosaic, writeSvg } from '../src/core/mosaic';
import { DEFAULTS, settle, type Settings } from '../src/core/settings';
import { SHAPES, type Space } from '../src/core/shapes';
import type { Stamp } from '../src/core/stamp';
import { area, contains, distanceToEdge, flatten, type P } from './path';

const CORNERS = ['round', 'square'] as const;
const FLOWING = (Object.keys(FLOWS) as (keyof typeof FLOWS)[]).filter((flow) => flow !== 'none');

const space = (some: Partial<Space> = {}): Space => ({
  ...DEFAULTS,
  across: 12,
  down: 9,
  inward: 0,
  grown: 1,
  strays: false,
  flowing: false,
  pitch: 100,
  picture: { sample: () => ({ r: 128, g: 128, b: 128, a: 1 }), perTile: 1 },
  ...some,
});
const layOut = (some: Partial<Space> = {}) => SHAPES.truchet.layOut(space(some));

/** The two lines of a stamp, each as its own shape. */
function linesOf(stamp: Stamp): P[][] {
  if (stamp.kind !== 'path') throw new Error('Not a path.');
  return stamp.d.match(/M[^M]*/g)!.map((d) => flatten(d));
}

/** Right, down, left, up, as they are numbered round a square. */
const SIDES: readonly P[] = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // prettier-ignore

/** Which sides each line of a stamp goes out by, at the middle of the side. */
const waysOf = (lines: P[][], pitch: number): number[][] =>
  lines.map((line) => [0, 1, 2, 3].filter((i) => contains(line, [SIDES[i]![0] * pitch * 0.4999, SIDES[i]![1] * pitch * 0.4999]))); // prettier-ignore

const falls = (lines: P[][], pitch: number) => waysOf(lines, pitch).some((ways) => ways.join() === '0,3');

const nearest = ([one, other]: P[][]) =>
  Math.min(...one!.map((p) => distanceToEdge(other!, p)), ...other!.map((p) => distanceToEdge(one!, p)));

function drawn(at: (x: number, y: number) => number, width = 80, height = 60): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const grey = at(i % width, Math.floor(i / width));
    data.set([grey, grey, grey, 255], i * 4);
  }
  return { width, height, data };
}
const flat = drawn(() => 160);
const lay = (some: Partial<Settings>, image = flat) =>
  layMosaic(image, settle({ shape: 'truchet', across: 40, variance: 0, ...some }));

describe.each(CORNERS)('the lines, %s', (corners) => {
  it.each([
    { thickness: 10, inward: 0, pitch: 100 },
    { thickness: 60, inward: 0.05, pitch: 13 },
    { thickness: 90, inward: 0, pitch: 100 },
    { thickness: 90, inward: 1 / 6, pitch: 3 },
    { thickness: 60, inward: 0, pitch: 2 },
  ])('go out by the middle of all four sides, two by two: $thickness%, $pitch px', (some) => {
    const { stamps } = layOut({ corners, ...some });
    expect(stamps).toHaveLength(2);
    const ways = stamps.map((stamp) => waysOf(linesOf(stamp), some.pitch).map(String).sort().join(' '));
    expect(ways.sort()).toEqual(['0,1 2,3', '0,3 1,2']);
  });

  it('leave no background across a line where two squares meet', () => {
    for (const thickness of [10, 60, 90]) {
      const { stamps, placed } = layOut({ corners, thickness });
      const lines = stamps.map(linesOf);
      const inked = ([x, y]: P) =>
        placed.some((one) => {
          const at: P = [x - one.x * 100, y - one.y * 100];
          return Math.max(...at.map(Math.abs)) < 60 && lines[one.tile]!.some((line) => contains(line, at));
        });
      // How wide a line is along the side, measured well inside a square's own edge.
      const reach = [...Array(500).keys()].filter((i) => lines[0]!.some((line) => contains(line, [49.99, i / 10]))).length / 10; // prettier-ignore
      expect(reach).toBeGreaterThan(1);
      for (const { x, y } of placed.filter((one) => one.x < 11 && one.y < 8)) {
        for (const along of [-0.97, -0.5, 0, 0.5, 0.97]) {
          for (const past of [-0.3, 0.001, 0.3]) {
            expect(inked([(x + 0.5) * 100 + past, y * 100 + along * (reach - 0.4)]), `${thickness}% beside`).toBe(true);
            expect(inked([x * 100 + along * (reach - 0.4), (y + 0.5) * 100 + past]), `${thickness}% below`).toBe(true);
          }
        }
      }
    }
  });

  it('run on under the next square, and no further than what it covers, which would show as a notch', () => {
    const all = layOut({ corners, thickness: 60, pitch: 20 }).stamps.map(linesOf);
    for (const lines of all) {
      for (const [dx, dy] of SIDES) {
        const over = lines.flat().filter(([x, y]) => x * dx + y * dy > 10.01);
        // Half a pixel, or the background shows through as a hairline where two smoothed edges meet.
        expect(Math.max(...over.map(([x, y]) => x * dx + y * dy))).toBeCloseTo(10.5, 2);
        // Whichever way that square is turned.
        for (const next of all) {
          for (const [x, y] of over) {
            const there: P = [x - 20 * dx, y - 20 * dy];
            const edge = Math.min(...next.map((line) => distanceToEdge(line, there)));
            expect(next.some((line) => contains(line, there)) || edge < 0.02).toBe(true);
          }
        }
      }
    }
  });

  it('never touch each other, however thick they are asked to be', () => {
    for (const gap of [0, 1]) {
      for (const scaling of ['none', 'soft', 'strong', 'random'] as const) {
        const white = drawn(() => 255);
        const { stamps, tiles } = lay({ corners, thickness: 90, gap, scaling }, white);
        for (const stamp of new Set(tiles.map((tile) => tile.stamp))) {
          const lines = linesOf(stamps[stamp]!);
          expect(lines).toHaveLength(2);
          expect(nearest(lines)).toBeGreaterThan(0.1);
          expect(contains(lines[0]!, lines[1]![0]!)).toBe(false);
        }
      }
    }
  });

  it('are as thick as they are told, of the room there is, less the gap', () => {
    const room = corners === 'round' ? Math.SQRT2 - 1 : Math.SQRT1_2;
    const long = corners === 'round' ? Math.PI / 4 : Math.SQRT1_2;
    const ink = (some: Partial<Space>) =>
      linesOf(layOut({ corners, pitch: 1000, ...some }).stamps[0]!).reduce((sum, line) => sum + area(line), 0) / 1e6;
    expect(ink({ thickness: 60 })).toBeCloseTo(2 * long * room * 0.6, 2);
    expect(ink({ thickness: 60, inward: 0.05 })).toBeCloseTo(2 * long * (room - 0.1) * 0.6, 2);
    expect(ink({ thickness: 30 })).toBeCloseTo(2 * long * room * 0.3, 2);
  });

  it('get thicker and thinner with the picture, and are never scaled or moved', () => {
    const light = drawn((x) => x * 3);
    const still = lay({ corners }, light);
    for (const some of [{ scaling: 'soft' }, { shrink: 60 }, { scaling: 'random' }] as const) {
      const { tiles, stamps } = lay({ corners, ...some }, light);
      expect(new Set(tiles.map(({ stamp }) => stamp)).size).toBeGreaterThan(12);
      expect(stamps.length).toBeLessThanOrEqual(50);
      expect(tiles.every(({ scale, turn }) => scale === 1 && turn === undefined)).toBe(true);
      expect(new Set(tiles.map(({ x, y }) => `${x} ${y}`))).toEqual(new Set(still.tiles.map(({ x, y }) => `${x} ${y}`))); // prettier-ignore
    }
    const { tiles, stamps } = lay({ corners, scaling: 'soft' }, light);
    const ink = (from: number, to: number) => {
      const some = tiles.filter(({ x }) => x > from * 520 && x < to * 520);
      return some.reduce((sum, { stamp }) => sum + area(linesOf(stamps[stamp]!)[0]!), 0) / some.length;
    };
    expect(ink(0.8, 1)).toBeGreaterThan(2 * ink(0, 0.2));
  });
});

it('a line is never thinned to nothing, which would break it', () => {
  const { stamps, tiles } = lay(
    { thickness: 10, shrink: 70, scaling: 'soft' },
    drawn(() => 0),
  );
  expect(tiles).toHaveLength(1200);
  for (const { stamp } of tiles) {
    for (const line of linesOf(stamps[stamp]!)) expect(area(line)).toBeGreaterThan(0.01 * 13 * 13);
  }
});

describe('which way a square is turned', () => {
  const turns = (some: Partial<Space>) => {
    const { stamps, placed } = layOut(some);
    const fall = stamps.map((stamp) => falls(linesOf(stamp), 100));
    return placed.map(({ tile }) => fall[tile]!);
  };

  it('is chance, about half each way, and the same for the same seed', () => {
    const all = turns({ across: 100, down: 100 });
    expect(all).toHaveLength(10_000);
    expect(all.filter(Boolean).length / all.length).toBeCloseTo(0.5, 1);
    // Nothing to do with the one beside it, or the one above.
    for (const by of [1, 100]) {
      const alike = all.slice(by).filter((one, i) => one === all[i]).length;
      expect(alike / all.length).toBeCloseTo(0.5, 1);
    }
    expect(turns({ seed: 4 })).toEqual(turns({ seed: 4 }));
    expect(turns({ seed: 4 })).not.toEqual(turns({ seed: 5 }));
  });

  it('is square to the grid, and cut off at the edge of the picture', () => {
    const { placed } = layOut({ across: 5, down: 3.4 });
    expect(placed).toHaveLength(20);
    for (const { x, y } of placed) expect([x % 1, y % 1]).toEqual([0.5, 0.5]);
  });

  /** Where a line that is followed for so many squares ends up, as an angle from level, for a flow one way everywhere. */
  function followed(angle: number, start: number): number {
    const size = 260;
    const layout = layOut({ across: size, down: size });
    const tiles = layout.placed.map((_, i) => layout.steered!(i, angle));
    const ways = layout.stamps.map((stamp) => waysOf(linesOf(stamp), 100));
    const cells = new Map(layout.placed.map(({ x, y }, i) => [Math.floor(y) * size + Math.floor(x), tiles[i]!]));
    let [x, y, from] = [size / 2 + start, size / 2 + 3 * start, 2];
    const [firstX, firstY] = [x, y];
    for (let i = 0; i < 120; i++) {
      const line = ways[cells.get(y * size + x)!]!.find((way) => way.includes(from))!;
      const to = line.find((way) => way !== from)!;
      [x, y] = [x + SIDES[to]![0], y + SIDES[to]![1]];
      from = (to + 2) % 4;
    }
    return (Math.atan2(y - firstY, x - firstX) * 180) / Math.PI;
  }
  const apart = (a: number, b: number) => {
    const off = (((a - b) % 180) + 180) % 180;
    return Math.min(off, 180 - off);
  };

  it('has the lines run along a flow, whichever way it goes', () => {
    for (let angle = -180; angle <= 180; angle += 15) {
      for (const start of [0, 1, 2, 3]) expect(apart(followed(angle, start), angle), `${angle}°`).toBeLessThan(22.5);
    }
    // Some three seconds of work, which a busy machine makes more than the five a test is given.
  }, 20_000);

  it('is left to chance where a flow has no direction', () => {
    expect(writeSvg(lay({ flow: 'contours' }))).toBe(writeSvg(lay({})));
    const layout = layOut();
    layout.placed.forEach(({ tile }, i) => expect(layout.steered!(i, undefined)).toBe(tile));
  });

  it('follows an edge that is exactly level, which is not the same as no edge', () => {
    const { tiles, stamps } = lay({ flow: 'contours' }, drawn((_, y) => y * 4)); // prettier-ignore
    const fall = stamps.map((stamp) => falls(linesOf(stamp), 13));
    // Turn by turn along every row, and the same all the way down.
    for (const { x, y, stamp } of tiles) {
      const across = Math.floor(x / 13);
      const first = tiles.find((one) => Math.floor(one.x / 13) === across % 2 && one.y === y)!;
      expect(fall[stamp]).toBe(fall[first.stamp]);
    }
    expect(fall[tiles[0]!.stamp]).not.toBe(fall[tiles[1]!.stamp]);
  });

  it.each(FLOWING)('is all that a flow changes: %s', (flow) => {
    const image = drawn((x, y) => 128 + 100 * Math.sin(Math.hypot(x - 30, y - 20) / 6));
    const [still, steered] = [lay({ variance: 40 }, image), lay({ variance: 40, flow }, image)];
    expect(writeSvg(steered)).not.toContain('rotate');
    expect(writeSvg(steered)).not.toBe(writeSvg(still));
    const plain = (tile: (typeof still.tiles)[number]) => ({ ...tile, stamp: 0, laid: { ...tile.laid, stamp: 0 } });
    expect(steered.tiles.map(plain)).toEqual(still.tiles.map(plain));
  });

  it('is not moved by Position or Turn, which would take the lines apart', () => {
    for (const flow of ['none', 'swirl'] as const) {
      expect(writeSvg(lay({ flow, scatter: 100, twist: 180 }))).toBe(writeSvg(lay({ flow })));
    }
  });

  it('has a flow and a scaling at once', () => {
    const image = drawn((x, y) => (x * 2 + y) % 256);
    const [one, both] = [lay({ flow: 'swirl' }, image), lay({ flow: 'swirl', scaling: 'soft' }, image)];
    const turned = ({ tiles, stamps }: typeof one) =>
      new Map(tiles.map(({ x, y, stamp }) => [`${x} ${y}`, falls(linesOf(stamps[stamp]!), 13)]));
    expect(turned(both)).toEqual(turned(one));
  });
});
