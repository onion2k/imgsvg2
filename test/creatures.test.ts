import { describe, expect, it } from 'vitest';
import { clearOf, MOTIFS, motifOf, type MotifName } from '../src/core/creatures';
import { toPath } from '../src/core/outline';
import { seeded } from '../src/core/random';
import { area, contains, distanceToEdge, flatten, type P } from './path';

const SCALE = 1000;
const CREATURES = ['fish', 'birds', 'turtles', 'mantas', 'lizards', 'beetles', 'cats'] as const;

/** The outline, and then each of its marks, in tiles. */
const rings = (name: MotifName, kind: number, inward: number, steps = 8): P[][] =>
  toPath(motifOf(name).outline(kind, inward), SCALE)
    .split(/(?=M)/)
    .map((ring) => flatten(ring, steps).map(([x, y]): P => [x / SCALE, y / SCALE]));
const body = (name: MotifName, kind: number, inward: number, steps?: number) => rings(name, kind, inward, steps)[0]!;
const middle = (ring: P[]): P => [0, 1].map((k) => ring.reduce((sum, spot) => sum + spot[k]!, 0) / ring.length) as P;
/** The middles of two marks, the first and whichever is furthest across the creature from it. */
function twoMarks(name: MotifName, kind: number, inward: number): [P, P] {
  const across = (ring: P[], from: P[]) => Math.abs(middle(ring)[1] - middle(from)[1]);
  const [first, ...rest] = rings(name, kind, 0).slice(1);
  const furthest = rest.reduce((best, ring, i) => (across(ring, first!) > across(rest[best]!, first!) ? i : best), 0);
  const now = rings(name, kind, inward).slice(1);
  return [middle(now[0]!), middle(now[furthest + 1]!)];
}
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
    // These go all one way, and the rest half each way.
    const one = CREATURES.filter((name) => kindsOf(name).length === 1);
    expect(one).toEqual(['fish', 'beetles']);
    for (const name of CREATURES) expect(kindsOf(name).length).toBeLessThan(3);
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
    // Somewhere in the head, and in every leg, wing, flipper and tail there is.
    // prettier-ignore
    const parts: Record<(typeof CREATURES)[number], P[]> = {
      fish: [[0.44, 0.12], [0, 0], [-0.5, -0.02]],
      birds: [[0.32, 0.04], [0.04, 0.56], [0.04, -0.52], [-0.38, 0.02]],
      turtles: [[0.5, 0], [0.32, -0.55], [0.32, 0.55], [-0.47, -0.35], [-0.47, 0.35]],
      mantas: [[0.02, -0.7], [0, 0.66], [-0.5, 0.03], [0.48, -0.16], [0.46, 0.16]],
      lizards: [[0.62, 0], [-0.78, -0.03], [0.55, -0.52], [0.57, 0.54], [-0.36, -0.42], [-0.42, 0.5]],
      beetles: [[0.52, 0], [0.36, -0.47], [-0.03, -0.5], [-0.41, -0.41], [0.36, 0.45], [-0.04, 0.5], [-0.43, 0.45]],
      cats: [[0.6, -0.33], [0.72, 0.02], [-0.5, 0.4], [-0.3, 0.5], [-0.5, -0.4]],
    };
    for (const inward of INWARDS) {
      for (const kind of kindsOf(name)) {
        const shape = body(name, kind, inward, 3);
        // Reaching out this far is only for tiles of a pixel or two, where a loop in a corner is filled all the same.
        if (inward >= -0.12) expect(crossings(shape), `cut by ${inward}`).toBe(0);
        // The marks are moved and shrunk with the rest, so any two of them say where a place in it has gone.
        const [one, other] = [twoMarks(name, kind, 0), twoMarks(name, kind, inward)];
        const by = (other[1][1] - other[0][1]) / (one[1][1] - one[0][1]);
        const way = kind === 1 ? -1 : 1;
        for (const [x, y] of parts[name]) {
          const spot: P = [other[0][0] + (x * way - one[0][0]) * by, other[0][1] + (y * way - one[0][1]) * by];
          expect(contains(shape, spot), `cut by ${inward}, at ${x}, ${y}`).toBe(true);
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
      if (inward < 0.045) {
        cut.forEach((spot, i) => expect(off[i]! < 0.004 || contains(whole, spot), `${inward}`).toBe(true));
        expect(Math.min(...off)).toBeGreaterThan(inward - 0.005);
        // All but the corners, which are further from the sides that meet there.
        const even = off.filter((distance) => distance < inward + 0.006).length;
        expect(even / off.length, `${inward}`).toBeGreaterThan(0.85);
      }
    }
    // The widest gap leaves about as much as it does of a square.
    // Less of a lizard, which is mostly edge.
    expect(before).toBeGreaterThan(name === 'lizards' ? 0.32 : 0.38);
    expect(before).toBeLessThan(0.62);
  });

  it.each(CREATURES)('never touch, at any gap: %s', (name) => {
    const { steps, at } = motifOf(name);
    for (const inward of [0.012, 0.024, 0.0385, 0.06, 0.08, 0.1, 0.13, 0.167]) {
      const shapes = kindsOf(name).map((kind) => body(name, kind, inward, 3));
      let nearest = Infinity;
      for (let i = -3; i <= 3; i++) {
        for (let j = -3; j <= 3; j++) {
          at.forEach((off, kind) => {
            const [x, y] = [i * steps[0].x + j * steps[1].x + off.x, i * steps[0].y + j * steps[1].y + off.y];
            const distance = Math.hypot(x, y);
            if (distance < 0.01 || distance > 2.1) return;
            for (const [px, py] of shapes[0]!) {
              expect(contains(shapes[kind]!, [px - x, py - y]), `${inward}`).toBe(false);
              nearest = Math.min(nearest, distanceToEdge(shapes[kind]!, [px - x, py - y]));
            }
          });
        }
      }
      // Lizards, and cats about their tails, lie far into each other, so a wide gap is narrow in places.
      const least = name === 'lizards' ? 0.18 : name === 'cats' ? 0.3 : 0.4;
      expect(nearest / (2 * inward), `${inward}`).toBeGreaterThan(least);
    }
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
    for (const name of CREATURES.filter((each) => kindsOf(each).length === 2)) {
      const [one, other] = [body(name, 0, 0), body(name, 1, 0)];
      one.forEach(([x, y], i) => {
        expect(other[i]![0]).toBeCloseTo(-x, 2);
        expect(other[i]![1]).toBeCloseTo(-y, 2);
      });
    }
  });

  it('are written in few curves', () => {
    for (const name of CREATURES) {
      for (const inward of [0, 0.04, -0.04, 0.15]) {
        const path = toPath(motifOf(name).outline(0, inward), 13);
        expect(path.length, `${name} cut by ${inward}`).toBeLessThan(name === 'fish' || name === 'birds' ? 3000 : 5000);
      }
    }
  });
});

describe('how near a point is to an outline', () => {
  it('is told as if every side were looked at', () => {
    const shape = body('birds', 0, 0);
    // One long side too, which lies in many squares of the grid.
    for (const points of [shape, [...shape.slice(0, 40)]]) {
      const random = seeded(8);
      for (const enough of [0.0004, 0.003, 0.02, 0.05, 0.11, 0.25]) {
        const clear = clearOf(points.map(([x, y]) => ({ x, y })), enough); // prettier-ignore
        let near = 0;
        for (let n = 0; n < 1500; n++) {
          // Half of them about the edge, where it is in doubt.
          const [x, y] = points[Math.floor(random() * points.length)]!;
          const spread = n % 2 ? 2 : enough * 3;
          const spot: P = [x + (random() - 0.5) * spread, y + (random() - 0.5) * spread];
          const off = distanceToEdge(points, spot);
          if (Math.abs(off - enough) < 1e-9) continue;
          if (off < enough) near++;
          expect(clear({ x: spot[0], y: spot[1] }), `${spot.join()} by ${enough}`).toBe(off > enough);
        }
        expect(near).toBeGreaterThan(200);
      }
    }
  });
});
