/**
 * The hat: one tile of thirteen sides that fills the plane, and can only do it without ever repeating. It was found by
 * David Smith, Joseph Samuel Myers, Craig S. Kaplan and Chaim Goodman-Strauss in 2023.
 *
 * Hats fall into four clusters, called H, T, P and F after their shapes. Clusters fall into larger ones of the same four
 * shapes, and those into larger still, for ever. So a piece of the tiling is found from the top down, passing over any
 * cluster that lies nowhere near it.
 *
 * The clusters, and how larger ones are made of them, are those of hatviz, https://github.com/isohedral/hatviz.
 * Copyright (c) 2023, Craig S. Kaplan. BSD 3-Clause: the whole of it is in public/hatviz-licence.txt.
 */
import { APART, turned, type Endless } from './endless';
import { centroid, point, signedArea, type Point } from './outline';
import { seeded } from './random';

/** Takes x, y to a x + b y + c, d x + e y + f. */
type Move = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

const HALF_ROOT3 = Math.sqrt(3) / 2;
const SIXTH = Math.PI / 3;
const STAY: Move = [1, 0, 0, 0, 1, 0];

const after = ([a, b, c, d, e, f]: Move, [g, h, i, j, k, l]: Move): Move => [
  a * g + b * j,
  a * h + b * k,
  a * i + b * l + c,
  d * g + e * j,
  d * h + e * k,
  d * i + e * l + f,
];
const moved = ([a, b, c, d, e, f]: Move, { x, y }: Point): Point => point(a * x + b * y + c, d * x + e * y + f);
const add = (p: Point, q: Point): Point => point(p.x + q.x, p.y + q.y);
const less = (p: Point, q: Point): Point => point(p.x - q.x, p.y - q.y);
const by = (p: Point): Move => [1, 0, p.x, 0, 1, p.y];
const turn = (angle: number): Move => [Math.cos(angle), -Math.sin(angle), 0, Math.sin(angle), Math.cos(angle), 0];
const turnAbout = (p: Point, angle: number): Move => after(by(p), after(turn(angle), by(point(-p.x, -p.y))));

/** The turn, move and change of size that takes the line from p to q onto the line from r to s. */
function onto(p: Point, q: Point, r: Point, s: Point): Move {
  const [from, to] = [less(q, p), less(s, r)];
  const length2 = from.x ** 2 + from.y ** 2;
  const c = (to.x * from.x + to.y * from.y) / length2;
  const d = (to.y * from.x - to.x * from.y) / length2;
  return [c, -d, r.x - c * p.x + d * p.y, d, c, r.y - d * p.x - c * p.y];
}

/** Where the line through p and q meets the one through r and s. */
function meet(p: Point, q: Point, r: Point, s: Point): Point {
  const [one, two, apart] = [less(q, p), less(s, r), less(p, r)];
  const along = (two.x * apart.y - two.y * apart.x) / (two.y * one.x - two.x * one.y);
  return point(p.x + along * one.x, p.y + along * one.y);
}

const corners = (list: readonly (readonly [number, number])[]) => list.map(([x, y]) => point(x, y * HALF_ROOT3));

/** The hat's corners, on a grid of triangles. The clusters hold it at half this size. */
const HAT = corners(
  ([[0, 0], [-1, -1], [0, -2], [2, -2], [2, -1], [4, -2], [5, -1], [4, 0], [3, 0], [2, 2], [0, 3], [0, 2], [-1, 2]] as const) // prettier-ignore
    .map(([x, y]) => [x + y / 2, y]),
);
const HAT_SIZE = 0.5;

/** A cluster: its outline, by which others are fitted to it, and what it is made of, which is hats where `of` is none. */
interface Cluster {
  readonly outline: readonly Point[];
  readonly parts: readonly { readonly move: Move; readonly of?: Cluster }[];
  /** A circle that holds every hat in it. */
  readonly middle: Point;
  readonly reach: number;
}
type Name = 'H' | 'T' | 'P' | 'F';
type Clusters = Readonly<Record<Name, Cluster>>;

const HAT_MIDDLE = centroid(HAT);
const HAT_REACH = HAT_SIZE * Math.max(...HAT.map((p) => Math.hypot(p.x - HAT_MIDDLE.x, p.y - HAT_MIDDLE.y)));

function cluster(outline: readonly Point[], parts: Cluster['parts']): Cluster {
  const circles = parts.map(({ move, of }) => ({
    at: moved(move, of ? of.middle : HAT_MIDDLE),
    reach: of ? of.reach : HAT_REACH,
  }));
  const middleOf = (along: (p: Point) => number) =>
    (Math.min(...circles.map(({ at, reach }) => along(at) - reach)) +
      Math.max(...circles.map(({ at, reach }) => along(at) + reach))) /
    2;
  const middle = point(middleOf(({ x }) => x), middleOf(({ y }) => y)); // prettier-ignore
  const reach = Math.max(...circles.map(({ at, reach: own }) => Math.hypot(at.x - middle.x, at.y - middle.y) + own));
  return { outline, parts, middle, reach };
}

function smallest(): Clusters {
  const H = corners([[0, 0], [4, 0], [4.5, 1], [2.5, 5], [1.5, 5], [-0.5, 1]]); // prettier-ignore
  const upright = (x: number): Move => [HAT_SIZE, 0, x, 0, HAT_SIZE, HALF_ROOT3];
  const pair = [
    { move: upright(1.5) },
    { move: after(by(point(0, 2 * HALF_ROOT3)), after(turn(-SIXTH), [HAT_SIZE, 0, 0, 0, HAT_SIZE, 0])) },
  ];
  return {
    H: cluster(H, [
      { move: onto(HAT[5]!, HAT[7]!, H[5]!, H[0]!) },
      { move: onto(HAT[9]!, HAT[11]!, H[1]!, H[2]!) },
      { move: onto(HAT[5]!, HAT[7]!, H[3]!, H[4]!) },
      // The one that is mirrored, with the three round it.
      { move: after(by(point(2.5, HALF_ROOT3)), after(turn(2 * SIXTH), [HAT_SIZE, 0, 0, 0, -HAT_SIZE, 0])) },
    ]),
    T: cluster(corners([[0, 0], [3, 0], [1.5, 3]]), [{ move: upright(0.5) }]), // prettier-ignore
    P: cluster(corners([[0, 0], [4, 0], [3, 2], [-1, 2]]), pair), // prettier-ignore
    F: cluster(corners([[0, 0], [3, 0], [3.5, 1], [3, 2], [-1, 2]]), pair), // prettier-ignore
  };
}

/**
 * A patch of clusters, each laid against ones before it: an edge of the new one, by its first corner, goes from one
 * corner of an earlier cluster to another corner of it or of one more. It holds one of each of the next size up.
 */
const PATCH: readonly (readonly [Name, edge: number, from: [number, number], to: [number, number]])[] = [
  ['P', 2, [0, 1], [0, 0]],
  ['H', 2, [1, 1], [1, 0]],
  ['P', 2, [2, 1], [2, 0]],
  ['H', 2, [3, 1], [3, 0]],
  ['P', 2, [4, 5], [4, 4]],
  ['F', 3, [0, 5], [0, 4]],
  ['F', 3, [2, 5], [2, 4]],
  ['F', 0, [3, 2], [4, 1]],
  ['H', 0, [8, 4], [8, 3]],
  ['P', 0, [9, 3], [9, 2]],
  ['H', 0, [10, 3], [10, 2]],
  ['P', 2, [11, 5], [11, 4]],
  ['H', 2, [12, 1], [12, 0]],
  ['F', 3, [13, 1], [13, 0]],
  ['F', 1, [14, 3], [14, 2]],
  ['H', 4, [15, 4], [15, 3]],
  ['F', 1, [8, 3], [8, 2]],
  ['H', 0, [17, 4], [17, 3]],
  ['P', 0, [18, 3], [18, 2]],
  ['H', 2, [19, 3], [19, 2]],
  ['F', 3, [20, 5], [20, 4]],
  ['P', 2, [20, 1], [20, 0]],
  ['H', 2, [22, 1], [22, 0]],
  ['F', 3, [23, 5], [23, 4]],
  ['F', 3, [23, 1], [23, 0]],
  ['P', 2, [16, 1], [16, 0]],
  ['T', 2, [0, 2], [9, 4]],
  ['F', 3, [4, 1], [4, 0]],
];

/** The clusters one size up. */
function larger(clusters: Clusters): Clusters {
  const patch: { move: Move; of: Cluster }[] = [{ move: STAY, of: clusters.H }];
  const at = (which: number, corner: number): Point => {
    const { move, of } = patch[which]!;
    return moved(move, of.outline[corner % of.outline.length]!);
  };
  for (const [name, edge, from, to] of PATCH) {
    const of = clusters[name];
    const next = of.outline[(edge + 1) % of.outline.length]!;
    patch.push({ move: onto(of.outline[edge]!, next, at(...from), at(...to)), of });
  }
  const made = (outline: Point[], parts: number[]) => cluster(outline, parts.map((i) => patch[i]!)); // prettier-ignore

  const tip = at(8, 2);
  const end = at(6, 2);
  const first = meet(tip, moved(turnAbout(tip, -2 * SIXTH), at(21, 2)), end, at(7, 2));
  const step = moved(turn(-SIXTH), less(end, first));
  const H = [first, tip, add(tip, step), at(14, 2), less(at(14, 2), moved(turn(-SIXTH), step)), end];
  const corner = add(H[1]!, less(H[4]!, H[5]!));
  const side = less(tip, first);
  return {
    H: made(H, [0, 9, 16, 27, 26, 6, 1, 8, 10, 15]),
    T: made([corner, moved(turnAbout(corner, -SIXTH), H[2]!), H[2]!], [11]),
    P: made([at(7, 2), add(at(7, 2), side), tip, first], [7, 2, 3, 4, 28]),
    F: made([at(21, 2), at(24, 2), at(25, 0), at(25, 2), less(at(25, 2), side)], [21, 20, 22, 23, 24, 25]),
  };
}

/** The side of a tile of area 1, in the clusters' own measure. */
const TILE = HAT_SIZE * Math.sqrt(Math.abs(signedArea(HAT)));

/** How many times larger clusters are made: one H is then some 47,000 tiles across. */
const LEVELS = 10;
/** How far about the middle of an H, as a share of its reach, there is nothing but tiles. Measured: 0.300 at every size. */
const SOLID = 0.29;
/** How much of that the seed wanders over, to pick out a part. */
const WANDER = 0.1;

let made: Clusters | undefined;
function top(reach: number): Cluster {
  if (!made) {
    made = smallest();
    for (let i = 0; i < LEVELS; i++) made = larger(made);
  }
  // No picture asks for as much. If one did, there would be more, and another part of the tiling.
  while (reach > made.H.reach * (SOLID - WANDER)) made = larger(made);
  return made.H;
}

/** About its own centre, at its own size, and so that the longest line across it lies level. */
function level(outline: readonly Point[]): { turn: number; corners: Point[] } {
  let [longest, way] = [0, 0];
  for (const a of outline) {
    for (const b of outline) {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length > longest + 1e-9) [longest, way] = [length, (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI];
    }
  }
  const middle = centroid(outline);
  const size = HAT_SIZE / TILE;
  const about = outline.map((p) => point((p.x - middle.x) * size, (p.y - middle.y) * size));
  return { turn: way, corners: turned(about, -way) };
}
const KINDS = [level(HAT), level(HAT.map(({ x, y }) => point(-x, y)))];

export const hat: Endless = {
  name: 'Hat',
  description: 'One tile of thirteen sides, found in 2023, that can only be laid without repeating.',
  kinds: KINDS.map(({ corners: own }) => own),
  tiles: KINDS.flatMap((own, kind) => [0, 1, 2, 3, 4, 5].map((sixths) => ({ kind, turn: own.turn + 60 * sixths }))),
  find: (across, down, seed, put) => {
    const [wide, high] = [across * TILE, down * TILE];
    const whole = top(Math.hypot(wide, high));
    const random = seeded(seed ^ APART);
    const [angle, far] = [2 * Math.PI * random(), WANDER * whole.reach * Math.sqrt(random())];
    // Written out in numbers, since it is done for every cluster there is about the place, and a list for each is slow.
    const look = (a: number, b: number, c: number, d: number, e: number, f: number, of: Cluster) => {
      for (const { move, of: next } of of.parts) {
        const { x: middleX, y: middleY } = next ? next.middle : HAT_MIDDLE;
        const ownX = move[0] * middleX + move[1] * middleY + move[2];
        const ownY = move[3] * middleX + move[4] * middleY + move[5];
        const x = a * ownX + b * ownY + c;
        const y = d * ownX + e * ownY + f;
        const reach = next ? next.reach : 0;
        if (Math.abs(x) > wide + reach || Math.abs(y) > high + reach) continue;
        const g = a * move[0] + b * move[3];
        const h = a * move[1] + b * move[4];
        const k = d * move[0] + e * move[3];
        const l = d * move[1] + e * move[4];
        if (next) {
          look(g, h, a * move[2] + b * move[5] + c, k, l, d * move[2] + e * move[5] + f, next);
          continue;
        }
        const mirrored = g * l - h * k < 0;
        const sixths = Math.round((mirrored ? Math.atan2(-k, -g) : Math.atan2(k, g)) / SIXTH);
        put(x / TILE, y / TILE, ((sixths + 6) % 6) + (mirrored ? 6 : 0));
      }
    };
    look(1, 0, far * Math.cos(angle) - whole.middle.x, 0, 1, far * Math.sin(angle) - whole.middle.y, whole);
  },
};
