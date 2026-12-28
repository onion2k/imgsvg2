/**
 * A pattern wound into a centre, its tiles shrinking as they go, as in Escher's whirlpools. One sum does it, the complex
 * exponential: a step along the pattern becomes a turn and a scaling, the same wherever it is taken. So every tile is one
 * tile, turned and scaled, and they fit as they did when they lay flat.
 *
 * The pattern here is a plain grid of squares, one to each whole number across and down. The step (a, b) comes back to
 * where it began, once round, and the step square to that goes straight out.
 */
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
export function wind(across: number, down: number, centre: Point, degrees: number): Wound {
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
  const angle = (degrees * Math.PI) / 180;
  const [a, b] = [Math.round(low * Math.cos(angle)), Math.round(low * Math.sin(angle))];
  const round = Math.hypot(a, b);
  return { a, b, round, nearest: (LEAST * round) / (2 * Math.PI), centre };
}

/** How far the furthest corner of a tile is, as a share of the way once round. */
const halfAcross = ({ a, b, round }: Winding): number => (a + b) / (2 * round * round);

/** The dot that fills the centre: just large enough to leave nothing bare inside the smallest tiles. */
export const dotRadius = (winding: Winding): number => winding.nearest * Math.exp(2 * Math.PI * halfAcross(winding));

/**
 * One tile of the grid, `half` to a side from its middle, wound, turned level and brought to the size it had. All the
 * sides are cut in as much of themselves, so a gap grows with the tile and is as wide from either side of it.
 */
export function woundSquare({ a, b, round }: Winding, half: number): Outline {
  // The step (x, y) as a logarithm: how much further out it is, and how far round.
  const turn = (2 * Math.PI) / (round * round);
  const log = (x: number, y: number) => point((x * b - y * a) * turn, (x * a + y * b) * turn);
  // Taking off the way the whole tile is turned, which is told where it is placed.
  const level = (x: number, y: number): Point => {
    const scale = 1 / (round * round * turn);
    return point((x * b + y * a) * scale, (y * b - x * a) * scale);
  };
  const place = (x: number, y: number): Point => {
    const { x: out, y: angle } = log(x, y);
    const far = Math.exp(out);
    return level(far * Math.cos(angle) - 1, far * Math.sin(angle));
  };
  /** Which way, and how fast, the tile's outline goes at (x, y) for a step along the grid. */
  const pace = (x: number, y: number, dx: number, dy: number): Point => {
    const [at, by] = [log(x, y), log(dx, dy)];
    const far = Math.exp(at.x);
    const [c, s] = [far * Math.cos(at.y), far * Math.sin(at.y)];
    return level(c * by.x - s * by.y, c * by.y + s * by.x);
  };
  // One curve to a side is as good as the true one, but where only a few go round.
  const pieces = Math.max(1, Math.ceil(16 / round));
  const corners = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ] as const;
  const segments = corners.flatMap(([x, y], i): Segment[] => {
    const [nextX, nextY] = corners[(i + 1) % 4]!;
    const [dx, dy] = [(nextX - x) / pieces, (nextY - y) / pieces];
    return Array.from({ length: pieces }, (_, k) => {
      const [fromX, fromY, toX, toY] = [x + dx * k, y + dy * k, x + dx * (k + 1), y + dy * (k + 1)];
      const [from, to] = [place(fromX, fromY), place(toX, toY)];
      const [leaving, coming] = [pace(fromX, fromY, dx, dy), pace(toX, toY, dx, dy)];
      return {
        kind: 'curve',
        c1: point(from.x + leaving.x / 3, from.y + leaving.y / 3),
        c2: point(to.x - coming.x / 3, to.y - coming.y / 3),
        to,
      };
    });
  });
  return { start: place(-half, -half), segments };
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
  const { a, b, nearest, centre } = wound;
  const square = a * a + b * b;
  const rate = (2 * Math.PI) / wound.round;
  const own = (Math.atan2(a, b) * 180) / Math.PI;
  const outline = woundSquare(wound, 0.5);
  const ring = [outline.start, ...outline.segments.flatMap((s) => (s.kind === 'curve' ? [s.to, s.c1, s.c2] : [s.to]))];
  const reach = Math.max(...ring.map(({ x, y }) => Math.hypot(x, y)));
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
  const put = (out: number, about: number, dx: number, dy: number) => {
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
      for (const point of ring) {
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
    const tile = Math.floor((2 * Math.PI * out) / Math.log(LARGER) + sliver);
    stamps = Math.max(stamps, tile + 1);
    to.push({ x, y, tile, size, scale: size / sides[tile]!, turn: level ? 0 : turn });
  };

  /**
   * One row of tiles from (x, y), `stepX` or `stepY` on each time, until once round. A step is the same turn and scaling
   * wherever it is taken, so the sum itself is only worked out for the first.
   */
  const row = (x: number, y: number, stepX: number, stepY: number) => {
    let [out, about] = [(x * b - y * a) / square, (x * a + y * b) / square];
    const [outStep, aboutStep] = [(stepX * b - stepY * a) / square, (stepX * a + stepY * b) / square];
    const far = nearest * Math.exp(2 * Math.PI * out);
    let [dx, dy] = [far * Math.cos(2 * Math.PI * about), far * Math.sin(2 * Math.PI * about)];
    const grows = Math.exp(2 * Math.PI * outStep);
    const [c, s] = [grows * Math.cos(2 * Math.PI * aboutStep), grows * Math.sin(2 * Math.PI * aboutStep)];
    // The last is held off by a sliver, as it is the first of all come round again.
    for (; about < 1 - sliver; about += aboutStep, out += outStep) {
      if (out > -sliver && out <= last) put(out, about, dx, dy);
      [dx, dy] = [dx * c - dy * s, dx * s + dy * c];
    }
  };
  // Row by row, the way that has fewer rows.
  if (a >= b) {
    for (let y = -Math.ceil(last * a); y <= b; y++) row(Math.ceil((-y * b) / a), y, 1, 0);
  } else {
    for (let x = Math.ceil(last * b) + a; x >= 0; x--) row(x, Math.ceil((-x * a) / b), 0, 1);
  }
  return { shown, round, stamps };
}
