/**
 * What can be wound into a spiral: a square, or one of the creatures in `drawings.ts`, each a pattern that covers the
 * plane, and the creatures can be laid flat as well. A creature is cut in for the gap, or out where there is none, in one whole piece.
 */
import { BEETLE, BIRD, CAT, FISH, LIZARD, MANTA, TURTLE, type Creature, type Pair } from './drawings';
import { point, signedArea, type Outline, type Point, type Segment } from './outline';

export const CREATURES = {
  fish: 'Fish',
  birds: 'Birds',
  turtles: 'Turtles',
  mantas: 'Manta rays',
  lizards: 'Lizards',
  beetles: 'Beetles',
  cats: 'Cats',
} as const;
export type CreatureName = keyof typeof CREATURES;

export const MOTIFS = { square: 'Square', ...CREATURES } as const;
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

/** The least a square of the grid is to a side, in tiles. Smaller, and a side would lie in too many of them. */
const SQUARE = 0.05;

/**
 * Whether a point is at least `enough` from every side of a polygon. It is asked of a thousand points, so each side is
 * first put down in every square of a grid that it could be too near to, and only those of a point's own are looked at.
 */
export function clearOf(points: readonly Point[], enough: number): (at: Point) => boolean {
  const least = enough * enough;
  const square = Math.max(SQUARE, enough);
  const place = (v: number) => Math.floor(v / square);
  const grid = new Map<string, number[]>();
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    for (let x = place(Math.min(a.x, b.x) - enough); x <= place(Math.max(a.x, b.x) + enough); x++) {
      for (let y = place(Math.min(a.y, b.y) - enough); y <= place(Math.max(a.y, b.y) + enough); y++) {
        const key = `${x},${y}`;
        const there = grid.get(key);
        if (there) there.push(i);
        else grid.set(key, [i]);
      }
    }
  });
  return ({ x, y }) => {
    for (const i of grid.get(`${place(x)},${place(y)}`) ?? []) {
      const [a, b] = [points[i]!, points[(i + 1) % points.length]!];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const [px, py] = [x - a.x, y - a.y];
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
      const [offX, offY] = [px - t * dx, py - t * dy];
      if (offX * offX + offY * offY < least) return false;
    }
    return true;
  };
}

/** More than a sum can be out by. */
const SLIVER = 1e-9;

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
  // The box about each side. Nearly every two lie apart, which is told far sooner than where their lines would cross.
  const boxes = points.map((p, i) => {
    const q = points[(i + 1) % points.length]!;
    return [
      Math.min(p.x, q.x) - SLIVER,
      Math.max(p.x, q.x) + SLIVER,
      Math.min(p.y, q.y) - SLIVER,
      Math.max(p.y, q.y) + SLIVER,
    ] as const;
  });
  for (let i = 0; i < points.length; i++) {
    const [left, right, top, bottom] = boxes[i]!;
    const a = points[i]!;
    const ab = minus(points[(i + 1) % points.length]!, a);
    for (let j = i + 2; j < points.length - (i === 0 ? 1 : 0); j++) {
      const box = boxes[j]!;
      if (box[0] > right || box[1] < left || box[2] > bottom || box[3] < top) continue;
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
  const clear = clearOf(points, Math.abs(inward) * 0.995);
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
      if (!clear(at)) {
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

/** The outline, so many times the size about a place, or turned half round it where that is less than nought. */
const changed = ({ start, segments, holes }: Outline, by: number, about = point(0, 0)): Outline => {
  const at = ({ x, y }: Point) => point(about.x * (1 - by) + x * by, about.y * (1 - by) + y * by);
  return {
    start: at(start),
    segments: segments.map((s) => (s.kind === 'curve' ? curve(at(s.c1), at(s.c2), at(s.to)) : { ...s, to: at(s.to) })),
    ...(holes && { holes: holes.map((hole) => changed(hole, by, about)) }),
  };
};

/** The outline, and its holes, turned about the middle by so many degrees. */
export function turnedBy({ start, segments, holes }: Outline, degrees: number): Outline {
  const at = turning(degrees);
  return {
    start: at(start),
    segments: segments.map((s) => (s.kind === 'curve' ? curve(at(s.c1), at(s.c2), at(s.to)) : { ...s, to: at(s.to) })),
    ...(holes && { holes: holes.map((hole) => turnedBy(hole, degrees)) }),
  };
}

export function turning(degrees: number): (p: Point) => Point {
  const angle = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return ({ x, y }) => point(x * c - y * s, x * s + y * c);
}

function creature({ points, corners, steps, turned, limit, about, eyes, strokes }: Creature): Motif {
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
    const made = changed(
      { ...(cut === 0 ? whole : moved(fine, cut)), holes },
      1 - 2 * Math.max(0, inward - limit),
      about,
    );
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

const ALL: Record<MotifName, Motif> = {
  square,
  fish: creature(FISH),
  birds: creature(BIRD),
  turtles: creature(TURTLE),
  mantas: creature(MANTA),
  lizards: creature(LIZARD),
  beetles: creature(BEETLE),
  cats: creature(CAT),
};
export const motifOf = (name: MotifName): Motif => ALL[name];
