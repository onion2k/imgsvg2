import { describe, expect, it } from 'vitest';
import { toPath } from '../src/core/outline';
import { seeded } from '../src/core/random';
import { cover, patchArea, TILING_IDS, TILINGS, type Tiling } from '../src/core/tilings';
import { area, contains, distanceToEdge, flatten, shifted, type P } from './path';

/** Written large, so that rounding in the path is far below what is being measured. */
const SCALE = 1000;
const WIDTH = 6;
const HEIGHT = 5;

const tileShapes = (tiling: Tiling, gap: number) => tiling.tiles.map((t) => flatten(toPath(t.outline(gap), SCALE)));

function placedShapes(tiling: Tiling, gap: number): P[][] {
  const shapes = tileShapes(tiling, gap);
  return cover(tiling, WIDTH, HEIGHT).map(({ x, y, tile }) => shifted(shapes[tile]!, x * SCALE, y * SCALE));
}

function spots(count: number): P[] {
  const random = seeded(7);
  return Array.from({ length: count }, () => [random() * WIDTH * SCALE, random() * HEIGHT * SCALE]);
}

describe.each(TILING_IDS)('%s', (id) => {
  const tiling: Tiling = TILINGS[id];

  it('has one unit of area for every tile', () => {
    expect(patchArea(tiling)).toBeCloseTo(tiling.tiles.length, 9);
    if (!tiling.tessellates) return;
    for (const shape of tileShapes(tiling, 0)) expect(area(shape) / SCALE ** 2).toBeCloseTo(1, 2);
  });

  it('covers every spot once, corner to corner', () => {
    const shapes = placedShapes(tiling, 0);
    for (const spot of spots(1500)) {
      // Nearer to an edge than the arcs are flattened to, either side is right.
      if (shapes.some((shape) => distanceToEdge(shape, spot) < 1)) continue;
      const over = shapes.filter((shape) => contains(shape, spot)).length;
      if (tiling.tessellates) expect(over, `at ${spot.join()}`).toBe(1);
      else expect(over).toBeLessThanOrEqual(1);
    }
  });

  it('leaves the gap asked for along every edge, and no overlap', () => {
    const gap = 0.06;
    const whole = placedShapes(tiling, 0);
    const shrunk = placedShapes(tiling, gap / 2);
    let checked = 0;
    for (const spot of spots(1500)) {
      const i = whole.findIndex((shape) => contains(shape, spot));
      const edge = i < 0 ? 0 : distanceToEdge(whole[i]!, spot) / SCALE;
      const over = shrunk.filter((shape) => contains(shape, spot)).length;
      expect(over).toBeLessThanOrEqual(1);
      if (!tiling.tessellates || Math.abs(edge - gap / 2) < 0.002) continue;
      // Corners are kept sharp, so just inside a corner a spot may be past the gap and still outside the tile.
      if (edge < gap / 2) expect(over, `at ${spot.join()}`).toBe(0);
      else if (edge > gap) expect(over, `at ${spot.join()}`).toBe(1);
      checked++;
    }
    if (tiling.tessellates) expect(checked).toBeGreaterThan(1000);
  });

  it('is still a shape inside its own outline at the widest gap', () => {
    const wide = 1 / 6; // A gap of half the tile's size: size 2, gap 1, half on each side.
    const whole = tileShapes(tiling, 0);
    let before = Infinity;
    for (const gap of [0, wide / 3, (2 * wide) / 3, wide]) {
      const shapes = tileShapes(tiling, gap);
      const size = area(shapes[0]!);
      expect(size).toBeGreaterThan(0.05 * SCALE ** 2);
      expect(size).toBeLessThan(before);
      before = size;
      if (gap === 0) continue;
      shapes.forEach((shape, i) => shape.forEach((p) => expect(contains(whole[i]!, p), `gap ${gap}`).toBe(true)));
    }
  });

  it('has a box that just holds it', () => {
    tileShapes(tiling, 0).forEach((shape, i) => {
      const { left, right, top, bottom } = tiling.tiles[i]!.box;
      const xs = shape.map((p) => p[0] / SCALE);
      const ys = shape.map((p) => p[1] / SCALE);
      expect(Math.min(...xs)).toBeCloseTo(left, 2);
      expect(Math.max(...xs)).toBeCloseTo(right, 2);
      expect(Math.min(...ys)).toBeCloseTo(top, 2);
      expect(Math.max(...ys)).toBeCloseTo(bottom, 2);
    });
  });
});

describe('the stitches', () => {
  /** The nearest any tile comes to the one in the middle of the patch, measured outline to outline. */
  function nearest(id: 'tapestry' | 'crossstitch', gap: number): number {
    const tiling: Tiling = TILINGS[id];
    const [shape] = tileShapes(tiling, gap / 2);
    const { at } = tiling.tiles[0]!;
    const others = cover(tiling, WIDTH, HEIGHT)
      .map(({ x, y }) => shifted(shape!, (x - at.x) * SCALE, (y - at.y) * SCALE))
      .filter((other) => Math.hypot(other[0]![0] - shape![0]![0], other[0]![1] - shape![0]![1]) > 1);
    return Math.min(...others.flatMap((other) => other.map((p) => distanceToEdge(shape!, p)))) / SCALE;
  }

  it.each(['tapestry', 'crossstitch'] as const)('of %s touch with no gap, and keep the gap asked for', (id) => {
    expect(nearest(id, 0)).toBeLessThan(0.002);
    expect(nearest(id, 0.1)).toBeCloseTo(0.1, 2);
  });

  it('of tapestry slant up to the right, longer than they are wide', () => {
    const [shape] = tileShapes(TILINGS.tapestry, 0);
    const along = shape!.map(([x, y]) => (x - y) / Math.SQRT2 / SCALE);
    const across = shape!.map(([x, y]) => (x + y) / Math.SQRT2 / SCALE);
    const ratio = Math.max(...along) / Math.max(...across);
    expect(ratio).toBeGreaterThan(1.5);
    expect(ratio).toBeLessThan(1.7);
  });

  it('of cross stitch show the background between their arms', () => {
    const [shape] = tileShapes(TILINGS.crossstitch, 0);
    const at = (x: number, y: number) => contains(shape!, [x * SCALE, y * SCALE]);
    for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) expect(at(x * 0.4, y * 0.4)).toBe(true); // prettier-ignore
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) expect(at(x * 0.4, y * 0.4)).toBe(false); // prettier-ignore
  });
});

describe('cover', () => {
  it('gives exactly the squares that fit, and none that only touch the edge', () => {
    expect(cover(TILINGS.square, 7, 4)).toHaveLength(28);
  });

  it('gives about the same number of tiles whatever the shape', () => {
    for (const id of TILING_IDS) {
      const count = cover(TILINGS[id], 100, 100).length;
      expect(count, id).toBeGreaterThanOrEqual(10_000);
      expect(count, id).toBeLessThan(10_500);
    }
  });

  it('manages a long thin picture either way up', () => {
    for (const id of TILING_IDS) {
      expect(cover(TILINGS[id], 2, 5000).length).toBeLessThan(25_000);
      expect(cover(TILINGS[id], 5000, 2).length).toBeLessThan(25_000);
    }
  });
});
