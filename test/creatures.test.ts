import { describe, expect, it } from 'vitest';
import { MOTIFS, motifOf, type MotifName } from '../src/core/creatures';
import { toPath } from '../src/core/outline';
import { seeded } from '../src/core/random';
import { area, contains, distanceToEdge, flatten, type P } from './path';

const SCALE = 1000;
const CREATURES = ['fish', 'birds'] as const;

/** The outline, and then each of its marks, in tiles. */
const rings = (name: MotifName, kind: number, inward: number, steps = 8): P[][] =>
  toPath(motifOf(name).outline(kind, inward), SCALE)
    .split(/(?=M)/)
    .map((ring) => flatten(ring, steps).map(([x, y]): P => [x / SCALE, y / SCALE]));
const body = (name: MotifName, kind: number, inward: number, steps?: number) => rings(name, kind, inward, steps)[0]!;
const kindsOf = (name: MotifName) => motifOf(name).at.map((_, kind) => kind);

const signed = (points: P[]) =>
  points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length]!;
    return sum + (x * nextY - nextX * y) / 2;
  }, 0);

/** How many times an outline crosses itself. */
function crossings(points: P[]): number {
  const side = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let found = 0;
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[i]!, points[(i + 1) % points.length]!];
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const [c, d] = [points[j]!, points[(j + 1) % points.length]!];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) found++;
    }
  }
  return found;
}

/** From the furthest a small tile reaches over, to half of the widest gap there is, which is half a tile's size. */
const INWARDS = [
  ...Array.from({ length: 26 }, (_, i) => -i / 100),
  ...Array.from({ length: 57 }, (_, i) => (i * 3) / 1000),
];

describe('the creatures', () => {
  it('are all there is to choose beside the square', () => {
    expect(Object.keys(MOTIFS)).toEqual(['square', ...CREATURES]);
    expect(kindsOf('fish')).toHaveLength(1);
    expect(kindsOf('birds')).toHaveLength(2);
  });

  it.each(CREATURES)('cover the plane exactly once, laid flat: %s', (name) => {
    const { steps, at } = motifOf(name);
    const shapes = kindsOf(name).map((kind) => body(name, kind, 0));
    expect(shapes.reduce((sum, shape) => sum + area(shape), 0)).toBeCloseTo(shapes.length, 2);
    const laid: P[][] = [];
    for (let i = -7; i <= 7; i++) {
      for (let j = -7; j <= 7; j++) {
        at.forEach((off, kind) => {
          const [x, y] = [i * steps[0].x + j * steps[1].x + off.x, i * steps[0].y + j * steps[1].y + off.y];
          if (Math.hypot(x, y) < 4) laid.push(shapes[kind]!.map(([px, py]) => [px + x, py + y]));
        });
      }
    }
    const random = seeded(3);
    let looked = 0;
    for (let n = 0; n < 1500; n++) {
      const spot: P = [random() * 4 - 2, random() * 4 - 2];
      const over = laid.filter((shape) => contains(shape, spot)).length;
      if (over === 1) looked++;
      // A thousandth of a tile is a fiftieth of a pixel at most.
      else expect(Math.min(...laid.map((shape) => distanceToEdge(shape, spot))), spot.join()).toBeLessThan(1e-3);
    }
    expect(looked).toBeGreaterThan(1480);
  });

  it.each(CREATURES)('are one whole piece at every gap: %s', (name) => {
    // Somewhere in the head, the tail, and in a bird each wing.
    const parts: Record<(typeof CREATURES)[number], P[]> = {
      fish: [[0.55, 0.15], [0, 0], [-0.62, -0.03]], // prettier-ignore
      birds: [[0.4, 0.05], [0.05, 0.7], [0.05, -0.65], [-0.48, 0.03]], // prettier-ignore
    };
    for (const inward of INWARDS) {
      for (const kind of kindsOf(name)) {
        const shape = body(name, kind, inward, 3);
        // Reaching out this far is only for tiles of a pixel or two, where a loop in a corner is filled all the same.
        if (inward >= -0.12) expect(crossings(shape), `cut by ${inward}`).toBe(0);
        const way = kind === 1 ? -1 : 1;
        for (const [x, y] of parts[name]) {
          expect(contains(shape, [x * way * 0.8, y * way * 0.8]), `cut by ${inward}, at ${x}, ${y}`).toBe(true);
        }
      }
    }
  });

  it.each(CREATURES)('are cut in by as much all round, or shrink where a tail would go: %s', (name) => {
    const whole = body(name, 0, 0);
    let before = Infinity;
    for (const inward of INWARDS.filter((n) => n > 0)) {
      const cut = body(name, 0, inward, 3);
      const size = area(cut);
      expect(size).toBeLessThan(before);
      before = size;
      const off = cut.map((spot) => distanceToEdge(whole, spot));
      // A curve may be out by a twentieth of a pixel, which is more than the narrowest of these gaps.
      cut.forEach((spot, i) => expect(off[i]! < 0.004 || contains(whole, spot), `${inward}`).toBe(true));
      if (inward < 0.045) {
        expect(Math.min(...off)).toBeGreaterThan(inward - 0.005);
        // All but the corners, which are further from the sides that meet there.
        const even = off.filter((distance) => distance < inward + 0.006).length;
        expect(even / off.length, `${inward}`).toBeGreaterThan(0.85);
      }
    }
    // The widest gap leaves about as much as it does of a square.
    expect(before).toBeGreaterThan(0.38);
    expect(before).toBeLessThan(0.62);
  });

  it.each(CREATURES)('reach over by as much all round: %s', (name) => {
    const whole = body(name, 0, 0);
    for (const inward of [-0.02, -0.04, -0.1, -0.25]) {
      const over = body(name, 0, inward, 3);
      const off = over.map((spot) => distanceToEdge(whole, spot));
      for (const spot of whole) expect(contains(over, spot)).toBe(true);
      expect(Math.min(...off)).toBeGreaterThan(-inward * 0.8);
      expect(Math.max(...off)).toBeLessThan(-inward * 1.1 + 0.004);
    }
  });

  it.each(CREATURES)('have marks that are holes, wholly inside and apart: %s', (name) => {
    for (const kind of kindsOf(name)) {
      for (const inward of INWARDS) {
        const [shape, ...marks] = rings(name, kind, inward, 3);
        expect(marks.length).toBeGreaterThan(4);
        marks.forEach((mark, i) => {
          // The other way round, or they would be filled.
          expect(Math.sign(signed(mark))).toBe(-Math.sign(signed(shape!)));
          expect(area(mark)).toBeGreaterThan(0.0005);
          expect(crossings(mark)).toBe(0);
          for (const spot of mark) {
            expect(contains(shape!, spot), `mark ${i}, cut by ${inward}`).toBe(true);
            expect(distanceToEdge(shape!, spot), `mark ${i}, cut by ${inward}`).toBeGreaterThan(0.008);
          }
          for (const other of marks.slice(i + 1)) {
            expect(mark.some((spot) => contains(other, spot))).toBe(false);
          }
        });
      }
    }
  });

  it('lie level, head first, and the other birds the other way', () => {
    for (const name of CREATURES) {
      const [eye] = rings(name, 0, 0).slice(1);
      expect(eye!.every(([x]) => x > 0.2)).toBe(true);
    }
    const [one, other] = [body('birds', 0, 0), body('birds', 1, 0)];
    one.forEach(([x, y], i) => {
      expect(other[i]![0]).toBeCloseTo(-x, 2);
      expect(other[i]![1]).toBeCloseTo(-y, 2);
    });
  });

  it('are written in few curves', () => {
    for (const name of CREATURES) {
      for (const inward of [0, 0.04, -0.04, 0.15]) {
        const path = toPath(motifOf(name).outline(0, inward), 13);
        expect(path.length, `${name} cut by ${inward}`).toBeLessThan(3000);
      }
    }
  });
});
