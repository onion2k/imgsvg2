/**
 * Penrose's diamonds, and the eightfold tiling of Ammann and Beenker, by de Bruijn's method. Take a few sets of evenly
 * spaced parallel lines, each set at its own angle. Wherever two lines cross there is one diamond, its sides square to
 * the two, and its place is told by which lines of every other set the crossing lies between. So the tiles about any
 * place are found directly, with nothing to grow outwards from.
 */
import { APART, type Endless } from './endless';
import { point, type Point } from './outline';
import { seeded } from './random';

const DEGREES = 180 / Math.PI;

/** A diamond with sides of 1 lying along its longer way, or a square on its side. */
function diamond(angle: number): Point[] {
  if (Math.abs(angle - 90) < 1e-6) return [point(-0.5, -0.5), point(0.5, -0.5), point(0.5, 0.5), point(-0.5, 0.5)];
  const [long, short] = [Math.cos(angle / 2 / DEGREES), Math.sin(angle / 2 / DEGREES)];
  return [point(-long, 0), point(0, -short), point(long, 0), point(0, short)];
}

interface Grid {
  readonly name: string;
  readonly description: string;
  /** The way each set of lines faces, in degrees. */
  readonly faces: readonly number[];
  /** Each sharp corner a diamond can have, in degrees, and how many of that diamond there are to one of the last. */
  readonly corners: readonly (readonly [angle: number, share: number])[];
  /** Whether what the sets are shifted by must add up to a whole number. */
  readonly whole: boolean;
}

function multigrid({ name, description, faces, corners, whole }: Grid): Endless {
  const ways = faces.map((face) => point(Math.cos(face / DEGREES), Math.sin(face / DEGREES)));
  const shares = corners.reduce((sum, [, share]) => sum + share, 0);
  const average = corners.reduce((sum, [angle, share]) => sum + share * Math.sin(angle / DEGREES), 0) / shares;
  /** The side of a tile, for the average one to have an area of 1. */
  const side = 1 / Math.sqrt(average);

  const pairs = faces.flatMap((_, j) => faces.slice(j + 1).map((_, i) => [j, j + 1 + i] as const));
  const tiles = pairs.map(([j, k]) => {
    const between = faces[k]! - faces[j]!;
    const sharp = Math.min(between % 180, 180 - (between % 180));
    const middle = (faces[j]! + faces[k]!) / 2;
    return {
      kind: corners.findIndex(([angle]) => Math.abs(angle - sharp) < 1e-6),
      // Along the sharp corners, which lie between the two ways or square to that. A square goes by its sides.
      turn: sharp === 90 ? faces[j]! : between < 90 || between > 270 ? middle : middle - 90,
    };
  });

  return {
    name,
    description,
    softens: true,
    kinds: corners.map(([angle]) => diamond(angle).map(({ x, y }) => point(x * side, y * side))),
    tiles,
    find: (across, down, seed, put) => {
      const random = seeded(seed ^ APART);
      const shifts = ways.map(() => random());
      if (whole) shifts[shifts.length - 1] = -shifts.slice(0, -1).reduce((sum, shift) => sum + shift, 0);

      // A tile lies near its crossing, taken `spread` times as far out, once moved back by `offset`. Never further from
      // there than half a side for each of the other sets, so it is known which crossings are worth looking at. Without
      // the offset the tiles would only ever stand on the same few places, and two seeds could show the same part.
      const spread = ways.length / 2;
      const slack = (ways.length - 2) / 2;
      const offset = ways.reduce(
        (sum, way, l) => point(sum.x + (shifts[l]! + 0.5) * way.x, sum.y + (shifts[l]! + 0.5) * way.y),
        point(0, 0),
      );
      const [wide, high] = [across / side, down / side];
      const left = (-wide - slack) / spread;
      const right = (wide + slack) / spread;
      const top = (-high - slack) / spread;
      const bottom = (high + slack) / spread;

      pairs.forEach(([j, k], tile) => {
        const [a, b] = [ways[j]!, ways[k]!];
        const cross = a.x * b.y - a.y * b.x;
        const numbers = [left, right].flatMap((x) => [top, bottom].map((y) => x * a.x + y * a.y + shifts[j]!));
        const last = Math.max(...numbers);
        for (let p = Math.ceil(Math.min(...numbers)); p <= last; p++) {
          // Along line p of the first set, from where it comes into the rectangle to where it leaves.
          const u = p - shifts[j]!;
          const [x0, x1] = inside(u * a.x, -a.y, left, right);
          const [y0, y1] = inside(u * a.y, a.x, top, bottom);
          const [from, to] = [Math.max(x0, y0), Math.min(x1, y1)];
          if (from > to) continue;
          // And the lines of the second set it meets on the way.
          const at = (t: number) => (u * a.x - t * a.y) * b.x + (u * a.y + t * a.x) * b.y + shifts[k]!;
          const ends = [at(from), at(to)];
          const end = Math.max(...ends);
          for (let q = Math.ceil(Math.min(...ends)); q <= end; q++) {
            const v = q - shifts[k]!;
            const x = (u * b.y - v * a.y) / cross;
            const y = (v * a.x - u * b.x) / cross;
            let placeX = (p + 0.5) * a.x + (q + 0.5) * b.x - offset.x;
            let placeY = (p + 0.5) * a.y + (q + 0.5) * b.y - offset.y;
            for (let l = 0; l < ways.length; l++) {
              if (l === j || l === k) continue;
              const way = ways[l]!;
              const line = Math.ceil(x * way.x + y * way.y + shifts[l]!);
              placeX += line * way.x;
              placeY += line * way.y;
            }
            if (Math.abs(placeX) <= wide && Math.abs(placeY) <= high) {
              put(placeX * side, placeY * side, tile);
            }
          }
        }
      });
    },
  };
}

/** Where `from + t * step` is between two limits: the first and last t. */
function inside(from: number, step: number, low: number, high: number): [number, number] {
  if (Math.abs(step) < 1e-9) return from < low || from > high ? [Infinity, -Infinity] : [-Infinity, Infinity];
  const [a, b] = [(low - from) / step, (high - from) / step];
  return [Math.min(a, b), Math.max(a, b)];
}

export const penrose = multigrid({
  name: 'Penrose',
  description: 'Fat and thin diamonds that fall into stars and suns, and never repeat.',
  faces: [0, 72, 144, 216, 288],
  corners: [
    [72, (1 + Math.sqrt(5)) / 2],
    [36, 1],
  ],
  // Or it is another tiling of the same diamonds, without the stars.
  whole: true,
});

export const eightfold = multigrid({
  name: 'Eightfold',
  description: 'Squares and diamonds that fall into eight-pointed stars, and never repeat.',
  faces: [0, 45, 90, 135],
  corners: [
    [45, Math.SQRT2],
    [90, 1],
  ],
  whole: false,
});
