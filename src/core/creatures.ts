/**
 * What can be wound into a spiral: a square, a fish or a bird, each a pattern that covers the plane. The fish and the
 * bird are drawings of our own, bent as little as it took for them to fit: a solver found, for every way round, the
 * nearest outline whose sides come in pairs that match, and these are its points.
 */
import { point, signedArea, type Outline, type Point, type Segment } from './outline';

export const MOTIFS = { square: 'Square', fish: 'Fish', birds: 'Birds' } as const;
export type MotifName = keyof typeof MOTIFS;

export interface Motif {
  /** The two steps that repeat the pattern. */
  readonly steps: readonly [Point, Point];
  /** Where each different tile of a repeat is. A tile has an area of 1. */
  readonly at: readonly Point[];
  /** Which way the pattern turns as it is wound: for a creature, so that it goes into the centre and not out of it. */
  readonly way: 1 | -1;
  /** How much more it matters that as many go round as are wanted than that they go quite the way that is wanted. */
  readonly strict: number;
  /** How long the longest curve of an outline is. */
  readonly longest: number;
  /** One of the tiles, all of curves, cut in by `inward` from every side for the gap, or reaching out where it is less. */
  outline(kind: number, inward: number): Outline;
}

type Pair = readonly [number, number];
interface Creature {
  readonly points: readonly Pair[];
  /** The points where three tiles meet. The sides between them are what match, so each is a curve of its own. */
  readonly corners: readonly number[];
  readonly steps: readonly [Point, Point];
  /** Where the same creature is, turned half round, if the pattern has it so. */
  readonly turned?: Point;
  /** How far in it can be cut before its narrowest part is gone. */
  readonly limit: number;
  /** Where each eye is, and how large. */
  readonly eyes: readonly (readonly [number, number, number])[];
  /** Strokes, each through three points. */
  readonly strokes: readonly (readonly [Pair, Pair, Pair])[];
}

const FISH: Creature = {
  // prettier-ignore
  points: [
    [-0.8935, 0.3452], [-0.8233, 0.3393], [-0.7587, 0.2118], [-0.6453, 0.1341], [-0.5177, 0.1722], [-0.3971, 0.2635],
    [-0.2651, 0.3383], [-0.1645, 0.4171], [-0.0768, 0.452], [0.0147, 0.4482], [0.1356, 0.4677], [0.2573, 0.486],
    [0.3976, 0.4365], [0.5368, 0.3597], [0.6352, 0.2122], [0.714, 0.086], [0.7108, -0.0433], [0.636, -0.1722],
    [0.4949, -0.2414], [0.4072, -0.2762], [0.3065, -0.355], [0.1745, -0.4298], [0.0539, -0.5212], [-0.0737, -0.5593],
    [-0.187, -0.4816], [-0.2517, -0.354], [-0.3219, -0.3481], [-0.461, -0.2714], [-0.6013, -0.2218], [-0.723, -0.2402],
    [-0.844, -0.2597], [-0.9354, -0.2559], [-0.7942, -0.1867], [-0.7195, -0.0578], [-0.7163, 0.0715], [-0.795, 0.1977],
  ],
  corners: [0, 8, 13, 18, 26, 31],
  steps: [point(0.5716, -0.6934), point(-0.8587, -0.7079)],
  limit: 0.06,
  eyes: [[0.5, -0.07, 0.062]],
  strokes: [
    [
      [0.35, -0.19],
      [0.265, 0.03],
      [0.34, 0.3],
    ],
    [
      [0.1, 0.075],
      [-0.02, 0.105],
      [-0.09, 0.17],
    ],
    [
      [-0.06, 0.225],
      [0.01, 0.255],
      [0.1, 0.25],
    ],
    [
      [-0.05, -0.43],
      [-0.01, -0.35],
      [0.01, -0.26],
    ],
    [
      [-0.16, -0.38],
      [-0.13, -0.31],
      [-0.12, -0.24],
    ],
    [
      [-0.63, -0.11],
      [-0.55, -0.08],
      [-0.46, -0.06],
    ],
    [
      [-0.62, 0.03],
      [-0.54, 0.03],
      [-0.45, 0.02],
    ],
  ],
};

const BIRD: Creature = {
  // prettier-ignore
  points: [
    [0.3577, -0.4782], [0.2864, -0.6207], [0.215, -0.7632], [0.058, -0.8188], [-0.0813, -0.8665], [-0.143, -0.7778],
    [-0.1581, -0.6359], [-0.1916, -0.4882], [-0.2252, -0.3406], [-0.2402, -0.1987], [-0.302, -0.1099], [-0.4412, -0.1576],
    [-0.5983, -0.2133], [-0.6007, -0.0514], [-0.5948, 0.0964], [-0.595, 0.2246], [-0.4159, 0.2304], [-0.2726, 0.1714],
    [-0.2137, 0.262], [-0.2032, 0.4044], [-0.1744, 0.553], [-0.1456, 0.7016], [-0.1351, 0.844], [-0.0762, 0.9346],
    [0.0671, 0.8755], [0.102, 0.7767], [0.2167, 0.6943], [0.2843, 0.5717], [0.3036, 0.4205], [0.3229, 0.2693],
    [0.3905, 0.1467], [0.5052, 0.0643], [0.5401, -0.0345], [0.3611, -0.0404], [0.3612, -0.1686], [0.3553, -0.3163],
  ],
  corners: [0, 2, 12, 16, 24, 32],
  steps: [point(0.956, -0.2649), point(0.9904, 1.8175)],
  turned: point(0.6072, 0.8411),
  limit: 0.045,
  eyes: [
    [0.3, 0.01, 0.024],
    [0.3, 0.095, 0.024],
  ],
  strokes: [
    [
      [0.17, 0.24],
      [0.11, 0.44],
      [0, 0.69],
    ],
    [
      [0.18, -0.15],
      [0.14, -0.36],
      [0.02, -0.63],
    ],
    [
      [-0.36, 0.085],
      [-0.43, 0.095],
      [-0.51, 0.11],
    ],
    [
      [-0.36, -0.025],
      [-0.43, -0.04],
      [-0.51, -0.055],
    ],
  ],
};

/** Half as wide as a stroke is at its middle. It comes to a point at both ends. */
const STROKE = 0.02;
/** How many straight pieces a curve is taken as, to be cut. */
const FINE = 6;
/** How far a fitted curve may be from what it stands for: a twentieth of a pixel, for a tile of thirteen. */
const NEAR = 0.004;
/** The line round a cut corner goes on this near to where it left off, or it has jumped past a part that is gone. */
const JUMP = 0.03;

const plus = (a: Point, b: Point, times = 1): Point => point(a.x + b.x * times, a.y + b.y * times);
const minus = (a: Point, b: Point): Point => plus(a, b, -1);
const far = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: Point): Point => {
  const length = Math.hypot(a.x, a.y) || 1;
  return point(a.x / length, a.y / length);
};

type Curve = Segment & { kind: 'curve' };
const curve = (c1: Point, c2: Point, to: Point): Curve => ({ kind: 'curve', c1, c2, to });

/** The point of a curve a share `t` of the way along. */
function along(from: Point, { c1, c2, to }: Curve, t: number): Point {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return point(a * from.x + b * c1.x + c * c2.x + d * to.x, a * from.y + b * c1.y + c * c2.y + d * to.y);
}

/** A smooth line through the points. It is the same line from either end, and turned or moved with them. */
function through(points: readonly Point[]): Curve[] {
  const last = points.length - 1;
  const middle = (i: number) =>
    point((points[i + 1]!.x - points[i - 1]!.x) / 2, (points[i + 1]!.y - points[i - 1]!.y) / 2);
  const slopes = points.map((_, i) => {
    if (last === 1) return minus(points[1]!, points[0]!);
    // At an end, as the parabola through the last three goes.
    if (i === 0) return minus(plus(minus(points[1]!, points[0]!), minus(points[1]!, points[0]!)), middle(1));
    if (i === last) {
      const step = minus(points[last]!, points[last - 1]!);
      return minus(plus(step, step), middle(last - 1));
    }
    return middle(i);
  });
  return points
    .slice(1)
    .map((to, i) => curve(plus(points[i]!, slopes[i]!, 1 / 3), plus(to, slopes[i + 1]!, -1 / 3), to));
}

/** Curves near enough to a line of many points. Where one will not do, it is halved at the worst place. */
function fitted(points: readonly Point[], leaving: Point, coming: Point): Curve[] {
  const last = points.length - 1;
  const [from, to] = [points[0]!, points[last]!];
  const lengths = [0];
  for (let i = 1; i <= last; i++) lengths.push(lengths[i - 1]! + far(points[i - 1]!, points[i]!));
  const whole = lengths[last]!;
  if (last === 1) return [curve(plus(from, leaving, whole / 3), plus(to, coming, -whole / 3), to)];

  // How far out each handle is, by least squares: what the points are, less what the ends alone make of them.
  let [aa, ab, bb, ax, bx] = [0, 0, 0, 0, 0];
  const cosine = -(leaving.x * coming.x + leaving.y * coming.y);
  points.forEach((p, i) => {
    const t = lengths[i]! / whole;
    const u = 1 - t;
    const [m, n] = [3 * u * u * t, 3 * u * t * t];
    const [atStart, atEnd] = [u * u * u + m, t * t * t + n];
    const [x, y] = [p.x - from.x * atStart - to.x * atEnd, p.y - from.y * atStart - to.y * atEnd];
    aa += m * m;
    ab += m * n * cosine;
    bb += n * n;
    ax += m * (x * leaving.x + y * leaving.y);
    bx -= n * (x * coming.x + y * coming.y);
  });
  const under = aa * bb - ab * ab;
  let [first, second] = [(ax * bb - bx * ab) / under, (bx * aa - ax * ab) / under];
  if (!(first > whole / 20 && second > whole / 20 && first < whole && second < whole)) first = second = whole / 3;
  const one = curve(plus(from, leaving, first), plus(to, coming, -second), to);

  let [worst, at] = [0, 0];
  points.forEach((p, i) => {
    const off = far(p, along(from, one, lengths[i]! / whole));
    if (i > 0 && i < last && off > worst) [worst, at] = [off, i];
  });
  if (worst < NEAR) return [one];
  const way = unit(minus(points[at + 1]!, points[at - 1]!));
  return [...fitted(points.slice(0, at + 1), leaving, way), ...fitted(points.slice(at), way, coming)];
}

/** How far it is from a point to the nearest side of a polygon, or less than `enough` as soon as that is known. */
function clear(points: readonly Point[], { x, y }: Point, enough: number): boolean {
  const least = enough * enough;
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[i]!, points[(i + 1) % points.length]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const [px, py] = [x - a.x, y - a.y];
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
    const [offX, offY] = [px - t * dx, py - t * dy];
    if (offX * offX + offY * offY < least) return false;
  }
  return true;
}

const crossOf = (a: Point, b: Point) => a.x * b.y - a.y * b.x;

/**
 * Where a narrow part is gone, the line jumps across to what is past it and later jumps back. Both jumps are longer than
 * any round a corner, and the smaller side of the two is left off.
 */
function unhung(points: Point[], sharp: boolean[]): [Point[], boolean[]] {
  const jumps = points.flatMap((p, i) => {
    const next = (i + 1) % points.length;
    return sharp[next] && far(p, points[next]!) > JUMP ? [i] : [];
  });
  const [i, j] = jumps;
  if (i === undefined || j === undefined) return [points, sharp];
  const inner = points.slice(i + 1, j + 1);
  const outer = [...points.slice(j + 1), ...points.slice(0, i + 1)];
  return Math.abs(signedArea(inner)) > Math.abs(signedArea(outer))
    ? unhung(inner, [true, ...sharp.slice(i + 2, j + 1)])
    : unhung(outer, [true, ...sharp.slice(j + 2), ...sharp.slice(0, i + 1)]);
}

/**
 * Where the outline crosses itself, the smaller side of the crossing is left off: a scrap past a tail's narrowest part,
 * or a loop too small to see in a corner. The crossing becomes a corner.
 */
function unlooped(points: Point[], sharp: boolean[]): [Point[], boolean[]] {
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const ab = minus(points[(i + 1) % points.length]!, a);
    for (let j = i + 2; j < points.length - (i === 0 ? 1 : 0); j++) {
      const c = points[j]!;
      const cd = minus(points[(j + 1) % points.length]!, c);
      const under = crossOf(ab, cd);
      if (under === 0) continue;
      const [t, u] = [crossOf(minus(c, a), cd) / under, crossOf(minus(c, a), ab) / under];
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const at = plus(a, ab, t);
      const inner = [at, ...points.slice(i + 1, j + 1)];
      const outer = [at, ...points.slice(j + 1), ...points.slice(0, i + 1)];
      return Math.abs(signedArea(inner)) > Math.abs(signedArea(outer))
        ? unlooped(inner, [true, ...sharp.slice(i + 1, j + 1)])
        : unlooped(outer, [true, ...sharp.slice(j + 1), ...sharp.slice(0, i + 1)]);
    }
  }
  return [points, sharp];
}

/**
 * The outline with every side moved in, or out where `inward` is less than nought. Each point is moved square to the
 * sides it is on, and any that then lies nearer to another side than that is left out: so a corner is cut off where its
 * sides pass each other, and a notch closes up.
 */
function moved(points: readonly Point[], inward: number): Outline {
  // The points run anticlockwise on screen, so the inside is to the left.
  const enough = Math.abs(inward) * 0.995;
  let kept: Point[] = [];
  let sharp: boolean[] = [];
  let missed = false;
  points.forEach((p, i) => {
    const [before, after] = [points[(i + points.length - 1) % points.length]!, points[(i + 1) % points.length]!];
    const [one, other] = [unit(minus(p, before)), unit(minus(after, p))];
    const turn = Math.atan2(one.x * other.y - one.y * other.x, one.x * other.x + one.y * other.y);
    // On the inside of a bend the two sides meet at one point. On the outside there is a bend to go round, in steps.
    const inside = turn * inward < 0;
    const steps = inside ? 0 : Math.ceil(Math.abs(turn) / 0.4);
    const reach = inside ? inward / Math.max(0.1, Math.cos(turn / 2)) : inward;
    for (let k = 0; k <= steps; k++) {
      const angle = steps ? (turn * k) / steps : turn / 2;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const way = point(one.x * c - one.y * s, one.x * s + one.y * c);
      const at = point(p.x + way.y * reach, p.y - way.x * reach);
      if (!clear(points, at, enough)) {
        missed = true;
        continue;
      }
      if (kept.length && far(kept.at(-1)!, at) < 1e-4) continue;
      kept.push(at);
      sharp.push(missed);
      missed = false;
    }
  });
  if (missed) sharp[0] = true;
  if (inward > 0) [kept, sharp] = unhung(kept, sharp);
  [kept, sharp] = unlooped(kept, sharp);

  // Anything that turns by much from one step to the next is a corner too.
  const wayFrom = (i: number) => unit(minus(kept[(i + 1) % kept.length]!, kept[i]!));
  const isCorner = kept.map((_, i) => {
    const [one, other] = [wayFrom((i + kept.length - 1) % kept.length), wayFrom(i)];
    return sharp[i]! || one.x * other.x + one.y * other.y < 0.8;
  });
  const first = Math.max(0, isCorner.indexOf(true));
  const round = [...kept.slice(first), ...kept.slice(0, first), kept[first]!];
  const corners = [...isCorner.slice(first), ...isCorner.slice(0, first), true];
  corners[0] = true;
  const segments: Curve[] = [];
  let from = 0;
  for (let i = 1; i < round.length; i++) {
    if (!corners[i]) continue;
    const run = round.slice(from, i + 1);
    segments.push(...fitted(run, unit(minus(run[1]!, run[0]!)), unit(minus(run.at(-1)!, run.at(-2)!))));
    from = i;
  }
  return { start: round[0]!, segments };
}

/** A round hole, of four curves. The outlines run anticlockwise on screen, so this runs clockwise. */
function eye([x, y, radius]: readonly [number, number, number]): Outline {
  const handle = radius * 0.5523;
  const quarter = (fromX: number, fromY: number, toX: number, toY: number) =>
    curve(
      point(x + fromX * radius - fromY * handle, y + fromY * radius + fromX * handle),
      point(x + toX * radius + toY * handle, y + toY * radius - toX * handle),
      point(x + toX * radius, y + toY * radius),
    );
  return {
    start: point(x + radius, y),
    segments: [quarter(1, 0, 0, 1), quarter(0, 1, -1, 0), quarter(-1, 0, 0, -1), quarter(0, -1, 1, 0)],
  };
}

/** A hole along three points, widest at the middle one. */
function stroke([from, middle, to]: readonly [Pair, Pair, Pair]): Outline {
  const [a, b, c] = [point(...from), point(...middle), point(...to)];
  const way = unit(minus(c, a));
  const [left, right] = [1, -1].map((side) => point(b.x + way.y * STROKE * side, b.y - way.x * STROKE * side));
  return { start: a, segments: [...through([a, left!, c]), ...through([c, right!, a])] };
}

const changed = ({ start, segments, holes }: Outline, by: number): Outline => {
  const at = ({ x, y }: Point) => point(x * by, y * by);
  return {
    start: at(start),
    segments: segments.map((s) => (s.kind === 'curve' ? curve(at(s.c1), at(s.c2), at(s.to)) : { ...s, to: at(s.to) })),
    ...(holes && { holes: holes.map((hole) => changed(hole, by)) }),
  };
};

function creature({ points, corners, steps, turned, limit, eyes, strokes }: Creature): Motif {
  const all = points.map((pair) => point(...pair));
  const sides = corners.map((from, i) => {
    const to = corners[i + 1] ?? corners[0]! + all.length;
    return Array.from({ length: to - from + 1 }, (_, k) => all[(from + k) % all.length]!);
  });
  const whole = { start: all[corners[0]!]!, segments: sides.flatMap(through) };
  let from = whole.start;
  const fine = whole.segments.flatMap((segment) => {
    const cut = Array.from({ length: FINE }, (_, k) => along(from, segment, (k + 1) / FINE));
    from = segment.to;
    return cut;
  });
  const holes = [...eyes.map(eye), ...strokes.map(stroke)];

  /** Those cut already: a slider for anything but the gap asks for the same ones again. */
  const known = new Map<number, Outline>();
  const outline = (inward: number): Outline => {
    const found = known.get(inward);
    if (found) return found;
    const cut = Math.min(inward, limit);
    // Past what its tail can bear the whole creature shrinks, by as much as a square does.
    const made = changed({ ...(cut === 0 ? whole : moved(fine, cut)), holes }, 1 - 2 * Math.max(0, inward - limit));
    if (known.size > 60) known.clear();
    known.set(inward, made);
    return made;
  };
  return {
    steps,
    at: turned ? [point(0, 0), turned] : [point(0, 0)],
    way: -1,
    strict: 3,
    longest: 0.25,
    outline: (kind, inward) => (kind === 1 ? changed(outline(inward), -1) : outline(inward)),
  };
}

const square: Motif = {
  steps: [point(1, 0), point(0, 1)],
  at: [point(0, 0)],
  way: 1,
  strict: 0,
  longest: 1,
  outline(_, inward) {
    const half = 0.5 - inward;
    const corners = [point(-half, -half), point(half, -half), point(half, half), point(-half, half)];
    return { start: corners[0]!, segments: corners.flatMap((p, i) => through([p, corners[(i + 1) % 4]!])) };
  },
};

const ALL: Record<MotifName, Motif> = { square, fish: creature(FISH), birds: creature(BIRD) };
export const motifOf = (name: MotifName): Motif => ALL[name];
