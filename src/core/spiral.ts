/**
 * A pattern wound into a centre, its tiles shrinking as they go, as in Escher's whirlpools. One sum does it, the complex
 * exponential: a step along the pattern becomes a turn and a scaling, the same wherever it is taken. So every tile is one
 * tile, turned and scaled, and they fit as they did when they lay flat.
 *
 * The pattern is any that repeats by two steps, a plain grid of squares or one of creatures. The way (a, b) across it, which
 * is some number of each step, comes back to where it began, once round, and the way square to that goes straight out.
 */
import { motifOf, type Motif } from './creatures';
import { point, type Outline, type Point, type Segment } from './outline';
import { FURTHEST, type Placed } from './tilings';

export interface Winding {
  readonly a: number;
  readonly b: number;
  /** How many tiles go once round: the length of (a, b). */
  readonly round: number;
  /** How far from the centre the smallest tiles are, in tiles. */
  readonly nearest: number;
}

export interface Wound extends Winding {
  readonly motif: Motif;
  readonly centre: Point;
}

/** The side of the smallest tile, next to the average one's. They would go on shrinking for ever, so a dot takes over. */
export const LEAST = 0.1;

/**
 * How much larger each stamp is than the last. One would do for every tile, but drawn thirty times its size it would have
 * to be far finer than the small ones need. So there is one to every so many sizes, and none is scaled by much.
 */
const LARGER = 1.25;
/** The side of the tile that a stamp holds, in tiles. */
export const sideOf = (stamp: number): number => LEAST * LARGER ** stamp;

/** Any fewer and a tile is bent right round the centre. */
const FEWEST = 3;

/** How many ways out from the centre are looked along, to find how much of the picture lies how far out. */
const WAYS = 360;

/**
 * Winds the grid for the average tile in the picture to have an area of 1. At a distance r a tile has a side of
 * 2 pi r / round, so how many there are follows from the logarithm of how far the picture goes each way.
 */
export function wind(across: number, down: number, centre: Point, degrees: number, motif = motifOf('square')): Wound {
  const lengths = Float64Array.from({ length: WAYS }, (_, i) => {
    const angle = ((i + 0.5) / WAYS) * 2 * Math.PI;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    return Math.log(Math.min((x > 0 ? across - centre.x : -centre.x) / x, (y > 0 ? down - centre.y : -centre.y) / y));
  });
  const count = (round: number) => {
    const nearest = Math.log((LEAST * round) / (2 * Math.PI));
    let sum = 0;
    for (const length of lengths) if (length > nearest) sum += length - nearest;
    return (round * round * sum) / (2 * Math.PI * WAYS);
  };
  // More to a round is more in all, but only until the dot has grown to a good part of the picture. Then it is fewer.
  let high = FEWEST;
  while (count(high) < across * down && count(high * 1.1) > count(high)) high *= 1.1;
  let low = Math.max(FEWEST, high / 1.1);
  for (let i = 0; i < 18; i++) {
    const middle = (low + high) / 2;
    if (count(middle) < across * down) low = middle;
    else high = middle;
  }
  const angle = (motif.way * degrees * Math.PI) / 180;
  const { x: a, y: b } = nearestRepeat(motif, point(low * Math.cos(angle), low * Math.sin(angle)));
  const round = Math.hypot(a, b);
  return { a, b, round, nearest: (LEAST * round) / (2 * Math.PI), centre, motif };
}

/** The place nearest to this one where the pattern is as it is at the start. */
function nearestRepeat({ steps: [u, v], strict }: Motif, { x, y }: Point): Point {
  const under = u.x * v.y - u.y * v.x;
  const [i, j] = [Math.round((x * v.y - y * v.x) / under), Math.round((u.x * y - u.y * x) / under)];
  let [best, least] = [point(0, 0), Infinity];
  const length = Math.hypot(x, y);
  for (let m = i - 2; m <= i + 2; m++) {
    for (let n = j - 2; n <= j + 2; n++) {
      const at = point(m * u.x + n * v.x, m * u.y + n * v.y);
      // How long it is says how many tiles there are, which matters more than a degree or two of the way they go.
      const off = Math.hypot(at.x - x, at.y - y) + strict * Math.abs(Math.hypot(at.x, at.y) - length);
      if (off < least) [best, least] = [at, off];
    }
  }
  return best;
}

/** The furthest that any tile goes out or in from its middle, as a share of the way once round. */
function halfAcross({ a, b, round, motif }: Wound): number {
  const outs = motif.at.flatMap((_, kind) =>
    pointsOf(motif.outline(kind, 0)).map(({ x, y }) => Math.abs(x * b - y * a) / (round * round)),
  );
  return Math.max(...outs);
}

/** An outline's points and handles, which it lies wholly within. */
const pointsOf = ({ start, segments }: Outline): Point[] => [
  start,
  ...segments.flatMap((s) => (s.kind === 'curve' ? [s.to, s.c1, s.c2] : [s.to])),
];

/** The dot that fills the centre: just large enough to leave nothing bare inside the smallest tiles. */
export const dotRadius = (wound: Wound): number => wound.nearest * Math.exp(2 * Math.PI * halfAcross(wound));

/**
 * One of the pattern's tiles, wound, turned level and brought to the size it had. It is cut in while still flat, so a gap
 * grows with the tile and is as wide from either side of it.
 */
export function woundTile({ a, b, round, motif }: Wound, kind: number, inward: number): Outline {
  // The step (x, y) as a logarithm: how much further out it is, and how far round.
  const turn = (2 * Math.PI) / (round * round);
  // Taking off the way the whole tile is turned, which is told where it is placed.
  const level = (x: number, y: number): Point => {
    const scale = 1 / (round * round * turn);
    return point((x * b + y * a) * scale, (y * b - x * a) * scale);
  };
  /** Where a point goes, and a handle that is (dx, dy) from it: a step so small is only turned and scaled. */
  const place = ({ x, y }: Point): { at: Point; handle: (to: Point) => Point } => {
    const angle = (x * a + y * b) * turn;
    const far = Math.exp((x * b - y * a) * turn);
    const [c, s] = [far * Math.cos(angle), far * Math.sin(angle)];
    const at = level(c - 1, s);
    return {
      at,
      handle: (to) => {
        const [dx, dy] = [to.x - x, to.y - y];
        const [out, about] = [(dx * b - dy * a) * turn, (dx * a + dy * b) * turn];
        const by = level(c * out - s * about, c * about + s * out);
        return point(at.x + by.x, at.y + by.y);
      },
    };
  };
  // A curve is as good as the true one, but where only a few go round. There it is cut up.
  const pieces = Math.max(1, Math.ceil((16 * motif.longest) / round));
  const wound = ({ start, segments, holes }: Outline): Outline => {
    let from = start;
    return {
      start: place(start).at,
      segments: segments.flatMap((segment) => {
        if (segment.kind !== 'curve') throw new Error('Only curves can be wound.');
        const cut = halves(from, segment, pieces);
        from = segment.to;
        return cut.map(([begin, { c1, c2, to }]): Segment => {
          const [one, other] = [place(begin), place(to)];
          return { kind: 'curve', c1: one.handle(c1), c2: other.handle(c2), to: other.at };
        });
      }),
      ...(holes && { holes: holes.map(wound) }),
    };
  };
  return wound(motif.outline(kind, inward));
}

type Curve = Segment & { kind: 'curve' };

/** The same curve in so many equal parts, each with where it begins. */
function halves(from: Point, curve: Curve, parts: number): [Point, Curve][] {
  const between = (p: Point, q: Point, t: number) => point(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
  const cut: [Point, Curve][] = [];
  let [start, { c1, c2 }] = [from, curve];
  for (let left = parts; left > 1; left--) {
    const t = 1 / left;
    const [p, q, r] = [between(start, c1, t), between(c1, c2, t), between(c2, curve.to, t)];
    const [s, u] = [between(p, q, t), between(q, r, t)];
    const at = between(s, u, t);
    cut.push([start, { kind: 'curve', c1: p, c2: s, to: at }]);
    [start, c1, c2] = [at, u, r];
  }
  cut.push([start, { kind: 'curve', c1, c2, to: curve.to }]);
  return cut;
}

/**
 * Every tile that could show in the rectangle, `grown` times its size, from the outside in, and how many stamps they use.
 * `level` leaves them unturned, for a flow to turn.
 * Where tiles stray, those that could stray into sight are added after the rest, so that these keep their shades.
 */
export function coverWound(
  wound: Wound,
  {
    across,
    down,
    grown,
    strays,
    level,
  }: { across: number; down: number; grown: number; strays: boolean; level: boolean },
): { shown: Placed[]; round: Placed[]; stamps: number } {
  const { a, b, nearest, centre, motif } = wound;
  const kinds = motif.at.length;
  const square = a * a + b * b;
  const rate = (2 * Math.PI) / wound.round;
  const own = (Math.atan2(a, b) * 180) / Math.PI;
  const rings = motif.at.map((_, kind) => pointsOf(woundTile(wound, kind, 0)));
  const reach = Math.max(...rings.flat().map(({ x, y }) => Math.hypot(x, y)));
  const furthest = Math.hypot(Math.max(centre.x, across - centre.x), Math.max(centre.y, down - centre.y));
  // As far out as a tile can be and reach back in, in turns of the sum. Beyond a few tiles further they grow so fast that
  // they would never stop reaching.
  const further = 3 / wound.round;
  const lastShown = Math.log(furthest / nearest) / (2 * Math.PI) + halfAcross(wound) + (grown > 1 ? further : 0);
  const last = lastShown + (strays ? further : 0);
  // A tile that only touches the edge does not show; the sliver keeps rounding from letting it in.
  const sliver = 1e-9;

  let stamps = 0;
  const largest = Math.floor((2 * Math.PI * last) / Math.log(LARGER)) + 1;
  const sides = Array.from({ length: largest + 1 }, (_, i) => sideOf(i));
  const shown: Placed[] = [];
  const round: Placed[] = [];

  /** Looks at the tile `out` turns of the sum further out than the nearest and `about` of a turn round, at (dx, dy). */
  const put = (kind: number, out: number, about: number, dx: number, dy: number) => {
    const size = Math.sqrt(dx * dx + dy * dy) * rate;
    const [x, y] = [centre.x + dx, centre.y + dy];
    const most = reach * size * grown;
    const turn = about * 360 + own;
    let to = out <= lastShown ? shown : round;
    if (x <= most || y <= most || x >= across - most || y >= down - most) {
      const loose = strays ? most + FURTHEST * size : most;
      if (x <= -loose || y <= -loose || x >= across + loose || y >= down + loose) return;
      const angle = (turn * Math.PI) / 180;
      const [c, s] = [Math.cos(angle) * size * grown, Math.sin(angle) * size * grown];
      let [left, right, up, below] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const point of rings[kind]!) {
        const [px, py] = [x + point.x * c - point.y * s, y + point.x * s + point.y * c];
        left = Math.min(left, px);
        right = Math.max(right, px);
        up = Math.min(up, py);
        below = Math.max(below, py);
      }
      if (right <= sliver || below <= sliver || left >= across - sliver || up >= down - sliver) {
        if (!strays) return;
        to = round;
      }
    }
    // The sliver is for the very smallest, which is just as large as its stamp.
    const stamp = Math.floor((2 * Math.PI * out) / Math.log(LARGER) + sliver);
    stamps = Math.max(stamps, stamp + 1);
    to.push({ x, y, tile: stamp * kinds + kind, size, scale: size / sides[stamp]!, turn: level ? 0 : turn });
  };

  /** How much further round a step across the pattern goes, and how much further out. */
  const goes = ({ x, y }: Point) => ({ about: (x * a + y * b) / square, out: (x * b - y * a) / square });
  // Rows go along whichever step goes further round, and forwards.
  const [u, v] = motif.steps;
  const [longer, shorter] = Math.abs(goes(u).about) >= Math.abs(goes(v).about) ? [u, v] : [v, u];
  const step = goes(longer).about < 0 ? point(-longer.x, -longer.y) : longer;
  const each = goes(step);
  const next = goes(shorter);
  const grows = Math.exp(2 * Math.PI * each.out);
  const [c, s] = [grows * Math.cos(2 * Math.PI * each.about), grows * Math.sin(2 * Math.PI * each.about)];

  /**
   * One row of tiles, the `index`th, until once round. A step is the same turn and scaling wherever it is taken, so the
   * sum itself is only worked out for the first.
   */
  const row = (kind: number, index: number) => {
    const off = motif.at[kind]!;
    const [x, y] = [shorter.x * index + off.x, shorter.y * index + off.y];
    const first = Math.ceil(-goes(point(x, y)).about / each.about - sliver);
    let { about, out } = goes(point(x + step.x * first, y + step.y * first));
    const far = nearest * Math.exp(2 * Math.PI * out);
    let [dx, dy] = [far * Math.cos(2 * Math.PI * about), far * Math.sin(2 * Math.PI * about)];
    // The last is held off by a sliver, as it is the first of all come round again.
    for (; about < 1 - sliver; about += each.about, out += each.out) {
      if (out > -sliver && out <= last) put(kind, out, about, dx, dy);
      [dx, dy] = [dx * c - dy * s, dx * s + dy * c];
    }
  };
  // How much further out each row is than the one before, at the same place round; and the rows that come into the ring
  // from the nearest to the last, for a tile anywhere in a repeat.
  const rise = next.out - (next.about * each.out) / each.about;
  const ends = motif.at.flatMap((off) => {
    const { about, out } = goes(off);
    return [0, last].flatMap((to) => [0, 1].map((at) => (to - out - ((at - about) * each.out) / each.about) / rise));
  });
  const [low, high] = [Math.floor(Math.min(...ends)), Math.ceil(Math.max(...ends))];
  // From the outside in.
  for (let i = 0; i <= high - low; i++) {
    for (let kind = 0; kind < kinds; kind++) row(kind, rise < 0 ? low + i : high - i);
  }
  return { shown, round, stamps };
}
