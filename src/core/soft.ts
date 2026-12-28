/**
 * Straight sides bent, so that tiles become scales, pebbles and waves and still fit. Every side leaves its corners turned
 * towards one direction, shared by the whole pattern, and in the end the sides about a corner all lie along it: each
 * meets the next in a smooth line or in a point.
 *
 * A bent side is the same turned half round, so the tile on the other side of it bends it into the very same line, and
 * neither has to know of the other. What one half of a side takes from a tile the other half gives back.
 */
import { point, signedArea, type Outline, type Point, type Segment } from './outline';
import type { Box } from './tilings';

export interface Soft {
  /**
   * Each tile's outline, from 0 for straight to 1, pulled in by `inward` on every side. A gap can be too wide for the
   * softness asked for, and pinch a tile apart. All of them are then drawn as soft as it allows.
   */
  readonly outlines: (soft: number, inward: number) => Outline[];
  /** The box round each tile about its centre, however soft it is. */
  readonly boxes: readonly Box[];
}

/** One side of a tile: where it is and which way it goes, from 0 at one end to 1 at the other. */
type Side = readonly [Point, Point, Point, Point];

/** A side moved in by so much. `speed` is how fast it is gone along, and below nought it has turned back on itself. */
interface Spot {
  readonly at: Point;
  readonly way: Point;
  readonly speed: number;
}

/** The part of each side that is left once it is cut where it meets the next. */
interface Cut {
  readonly side: Side;
  from: number;
  to: number;
}

/** How finely a side is looked over for where it meets another. */
const STEPS = 24;
/** The curves each side is written as. A curve moved over is not a curve of the same kind, but in six it is as good. */
const PIECES = 6;
/** How far a side may be drawn out past a corner, for each unit it is moved out, or a point would be a spike. */
const LONGEST = 2;
/** The least of a tile that may be left, next to what the same gap leaves of it with straight sides. */
const LEAST = 0.6;

export function softened(tiles: readonly (readonly Point[])[]): Soft {
  const lean = leanOf(tiles);
  const clockwise = tiles.map((corners) => (signedArea(corners) < 0 ? [...corners].reverse() : corners));
  const cutAll = (soft: number, inward: number) =>
    clockwise.map((corners) => cut(sidesOf(corners, lean, soft), inward));

  /** By the gap, as looking for one takes longer than drawing the tiles. */
  const limits = new Map<number, number>();
  const limitOf = (inward: number): number => {
    const known = limits.get(inward);
    if (known !== undefined) return known;
    const straight = cutAll(0, inward).map((cuts) => areaOf(cuts, inward));
    const sound = (percent: number) =>
      cutAll(percent / 100, inward).every((cuts, i) => isSound(cuts, inward, straight[i]! * LEAST));
    let [low, high] = [0, 100];
    if (sound(high)) low = high;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (sound(middle)) low = middle;
      else high = middle;
    }
    limits.set(inward, low / 100);
    return low / 100;
  };

  return {
    outlines: (soft, inward) => cutAll(Math.min(soft, limitOf(inward)), inward).map((cuts) => outlineOf(cuts, inward)),
    boxes: clockwise.map((corners) => {
      const points = [...corners, ...pointsOf(cut(sidesOf(corners, lean, 1), 0), 0)];
      const [across, down] = [points.map(({ x }) => x), points.map(({ y }) => y)];
      return {
        left: Math.min(...across),
        right: Math.max(...across),
        top: Math.min(...down),
        bottom: Math.max(...down),
      };
    }),
  };
}

/**
 * The direction no side is square to, or as near as can be: such a side would not know which way to turn. It is square to
 * the middle of the widest gap between the ways the sides lie.
 */
function leanOf(tiles: readonly (readonly Point[])[]): number {
  // To a millionth, or sides that lie the same way would be told apart by rounding.
  const ways = tiles.flatMap((corners) =>
    corners.map((p, i) => {
      const q = corners[(i + 1) % corners.length]!;
      const way = Math.atan2(q.y - p.y, q.x - p.x) / Math.PI + 2;
      return (Math.round(way * 1e6) % 1e6) / 1e6;
    }),
  );
  const sorted = [...new Set(ways)].sort((a, b) => a - b);
  const gaps = sorted.map((way, i) => (sorted[i + 1] ?? sorted[0]! + 1) - way);
  const widest = Math.max(...gaps);
  const leans = sorted.flatMap((way, i) =>
    gaps[i]! > widest - 1e-5 ? [(Math.round((way + gaps[i]! / 2 + 0.5) * 1e5) % 1e5) / 1e5] : [],
  );
  return Math.min(...leans) * Math.PI;
}

function sidesOf(corners: readonly Point[], lean: number, soft: number): Side[] {
  return corners.map((p, i) => {
    const q = corners[(i + 1) % corners.length]!;
    const angle = Math.atan2(q.y - p.y, q.x - p.x);
    // The nearer way along the lean.
    const turn = Math.atan(Math.tan(lean - angle)) * soft;
    const handle = Math.hypot(q.x - p.x, q.y - p.y) * (1 / 3 + 0.2 * soft);
    const [x, y] = [Math.cos(angle + turn) * handle, Math.sin(angle + turn) * handle];
    return [p, point(p.x + x, p.y + y), point(q.x - x, q.y - y), q];
  });
}

/** Where a side moved in by so much is, so far along it. */
function spotOn([p, c1, c2, q]: Side, t: number, inward: number): Spot {
  const s = 1 - t;
  const place = (a: number, b: number, c: number, d: number) =>
    s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
  const first = (a: number, b: number, c: number, d: number) =>
    3 * (s * s * (b - a) + 2 * s * t * (c - b) + t * t * (d - c));
  const second = (a: number, b: number, c: number, d: number) => 6 * (s * (c - 2 * b + a) + t * (d - 2 * c + b));
  const [dx, dy] = [first(p.x, c1.x, c2.x, q.x), first(p.y, c1.y, c2.y, q.y)];
  const [ddx, ddy] = [second(p.x, c1.x, c2.x, q.x), second(p.y, c1.y, c2.y, q.y)];
  const pace = Math.hypot(dx, dy);
  const way = point(dx / pace, dy / pace);
  return {
    // The corners run clockwise, so the inside is a quarter turn clockwise from the way along.
    at: point(place(p.x, c1.x, c2.x, q.x) - way.y * inward, place(p.y, c1.y, c2.y, q.y) + way.x * inward),
    way,
    speed: pace - (inward * (dx * ddy - dy * ddx)) / (pace * pace),
  };
}

/** Cuts each side where it first meets the next, going back from their corner. */
function cut(sides: readonly Side[], inward: number): Cut[] {
  const cuts = sides.map((side): Cut => ({ side, from: 0, to: 1 }));
  if (inward <= 0) return cuts;
  const lines = sides.map((side) => Array.from({ length: STEPS + 1 }, (_, i) => spotOn(side, i / STEPS, inward).at));
  cuts.forEach((one, i) => {
    const j = (i + 1) % cuts.length;
    const [a, b] = [lines[i]!, lines[j]!];
    for (let steps = 0; steps < 2 * STEPS - 1; steps++) {
      for (let k = Math.max(0, steps - STEPS + 1); k <= Math.min(steps, STEPS - 1); k++) {
        const back = STEPS - 1 - (steps - k);
        const met = meeting(a[back]!, a[back + 1]!, b[k]!, b[k + 1]!);
        if (!met) continue;
        const [t, u] = closeIn(one.side, cuts[j]!.side, inward, (back + met[0]) / STEPS, (k + met[1]) / STEPS);
        one.to = t;
        cuts[j]!.from = u;
        return;
      }
    }
    // They never meet where they run smoothly on from one to the next, as their ends are in one place already.
  });
  return cuts;
}

/** How far along each of two straight lines they cross, if they do. */
function meeting(a: Point, b: Point, c: Point, d: Point): [number, number] | undefined {
  const [rx, ry, sx, sy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
  const cross = rx * sy - ry * sx;
  if (Math.abs(cross) < 1e-14) return undefined;
  const [x, y] = [c.x - a.x, c.y - a.y];
  const t = (x * sy - y * sx) / cross;
  const u = (x * ry - y * rx) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : undefined;
}

/** From where the short lines along two sides cross to where the sides themselves do, by Newton's method. */
function closeIn(a: Side, b: Side, inward: number, t: number, u: number): [number, number] {
  const [startT, startU] = [t, u];
  for (let i = 0; i < 6; i++) {
    const [p, q] = [spotOn(a, t, inward), spotOn(b, u, inward)];
    const cross = p.way.x * q.way.y - p.way.y * q.way.x;
    // Side by side, so there is nothing to steer by, and nowhere is much better than here.
    if (Math.abs(cross) < 1e-6) break;
    const [x, y] = [q.at.x - p.at.x, q.at.y - p.at.y];
    t += (x * q.way.y - y * q.way.x) / cross / p.speed;
    u += (x * p.way.y - y * p.way.x) / cross / q.speed;
  }
  const strayed = !(Math.abs(t - startT) < 2 / STEPS && Math.abs(u - startU) < 2 / STEPS);
  return strayed ? [startT, startU] : [Math.min(1, Math.max(0, t)), Math.min(1, Math.max(0, u))];
}

/** Places along what is left of the sides, near enough together to stand for them. */
const pointsOf = (cuts: readonly Cut[], inward: number): Point[] =>
  cuts.flatMap(({ side, from, to }) =>
    Array.from({ length: STEPS }, (_, i) => spotOn(side, from + ((to - from) * i) / STEPS, inward).at),
  );

const areaOf = (cuts: readonly Cut[], inward: number): number => signedArea(pointsOf(cuts, inward));

/** Whether a tile is still in one piece and worth seeing: no side turned back, and none across another. */
function isSound(cuts: readonly Cut[], inward: number, least: number): boolean {
  for (const { side, from, to } of cuts) {
    for (let i = 0; i <= STEPS; i++) {
      if (spotOn(side, from + ((to - from) * i) / STEPS, inward).speed <= 0) return false;
    }
  }
  const points = pointsOf(cuts, inward);
  if (signedArea(points) < least) return false;
  // The two sides of a thin tile can pass each other at its waist, and give no other sign of it.
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      if (meeting(points[i]!, points[i + 1]!, points[j]!, points[(j + 1) % points.length]!)) return false;
    }
  }
  return true;
}

function outlineOf(cuts: readonly Cut[], inward: number): Outline {
  const start = spotOn(cuts[0]!.side, cuts[0]!.from, inward).at;
  const segments = cuts.flatMap(({ side, from, to }, i): Segment[] => {
    const step = (to - from) / PIECES;
    const spots = Array.from({ length: PIECES + 1 }, (_, k) => spotOn(side, from + step * k, inward));
    const handle = ({ at, way, speed }: Spot, by: number) =>
      point(at.x + way.x * speed * by, at.y + way.y * speed * by);
    const curves = spots.slice(1).map((spot, k): Segment => ({
      kind: 'curve',
      c1: handle(spots[k]!, step / 3),
      c2: handle(spot, -step / 3),
      to: spot.at,
    }));
    const next = cuts[(i + 1) % cuts.length]!;
    const onward = spotOn(next.side, next.from, inward);
    if (inward < 0) return [...curves, ...cornerOf(spots.at(-1)!, onward, -inward)];
    // To the very place the next begins, as where they meet is only found so nearly.
    return [...curves.slice(0, -1), { ...curves.at(-1)!, to: onward.at }];
  });
  return { start, segments };
}

/** Out round a corner, where the sides have been moved apart: each goes straight on until they meet, or far enough. */
function cornerOf(end: Spot, start: Spot, outward: number): Segment[] {
  const turn = Math.atan2(
    end.way.x * start.way.y - end.way.y * start.way.x,
    end.way.x * start.way.x + end.way.y * start.way.y,
  );
  const further = outward * Math.min(LONGEST, Math.tan(Math.abs(turn) / 2));
  if (further < 1e-6) return [];
  return [
    { kind: 'line', to: point(end.at.x + end.way.x * further, end.at.y + end.way.y * further) },
    { kind: 'line', to: point(start.at.x - start.way.x * further, start.at.y - start.way.y * further) },
    { kind: 'line', to: start.at },
  ];
}
