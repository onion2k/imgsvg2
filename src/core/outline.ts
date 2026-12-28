/**
 * The outline of one tile, about the tile's own centre, and what can be done to it: moved, measured, written as an
 * SVG path, and pulled in from its edges to leave a gap.
 */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Segment =
  | { readonly kind: 'line'; readonly to: Point }
  /** An arc of a circle, never more than half of it. `clockwise` is as seen on screen, where y runs down. */
  | { readonly kind: 'arc'; readonly to: Point; readonly radius: number; readonly clockwise: boolean }
  | { readonly kind: 'curve'; readonly to: Point; readonly c1: Point; readonly c2: Point };

export interface Outline {
  readonly start: Point;
  readonly segments: readonly Segment[];
  /** What is cut out of it, each running the other way round, so that it is left bare however the path is filled. */
  readonly holes?: readonly Outline[];
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const point = (x: number, y: number): Point => ({ x, y });

export function polygon(points: readonly Point[]): Outline {
  const [start, ...rest] = points;
  if (!start || rest.length < 2) throw new Error('A polygon needs at least three points.');
  return { start, segments: rest.map((to) => ({ kind: 'line', to })) };
}

/** Twice the signed area is positive when the points run clockwise on screen. */
export function signedArea(points: readonly Point[]): number {
  let twice = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    twice += p.x * q.y - q.x * p.y;
  });
  return twice / 2;
}

export function centroid(points: readonly Point[]): Point {
  const area = signedArea(points);
  let x = 0;
  let y = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    const cross = p.x * q.y - q.x * p.y;
    x += (p.x + q.x) * cross;
    y += (p.y + q.y) * cross;
  });
  return point(x / (6 * area), y / (6 * area));
}

/**
 * The polygon with every edge moved inward by `distance`. Two tiles that share an edge each give up half the gap, so
 * the gap is the same width along every edge of every shape. Shrinking a tile about its centre does not do that: a
 * cross or a pentagon comes out with wide gaps on some sides and narrow ones on others.
 */
export function inset(points: readonly Point[], distance: number): Point[] {
  if (distance === 0) return [...points];
  const turn = Math.sign(signedArea(points));
  const edges = points.map((p, i) => {
    const q = points[(i + 1) % points.length]!;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    const dx = (q.x - p.x) / length;
    const dy = (q.y - p.y) / length;
    return { x: p.x - dy * turn * distance, y: p.y + dx * turn * distance, dx, dy };
  });
  return edges.map((edge, i) => {
    const before = edges[(i + edges.length - 1) % edges.length]!;
    const cross = before.dx * edge.dy - before.dy * edge.dx;
    const along = ((edge.x - before.x) * edge.dy - (edge.y - before.y) * edge.dx) / cross;
    return point(before.x + before.dx * along, before.y + before.dy * along);
  });
}

/** Rounded to a thousandth of a pixel, which no eye can see and which keeps the file small. */
export const tidy = (n: number): string => String(Math.round(n * 1000) / 1000 + 0);

/**
 * The points furthest along each axis that the arc passes through between its ends. The centre is found as a browser
 * finds it: of the two circles through both ends, the one on which the way round asked for is the short one.
 */
function arcExtremes(from: Point, { to, radius, clockwise }: Segment & { kind: 'arc' }): Point[] {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const chord = Math.hypot(dx, dy);
  if (chord === 0) return [];
  // A radius too small to reach across is taken as half the way across.
  const r = Math.max(radius, chord / 2);
  const way = clockwise ? 1 : -1;
  const rise = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) * way;
  const centre = point((from.x + to.x) / 2 - (dy / chord) * rise, (from.y + to.y) / 2 + (dx / chord) * rise);
  const angleOf = (p: Point) => Math.atan2(p.y - centre.y, p.x - centre.x);
  const begin = angleOf(from);
  /** How far round from the start, going the arc's way. */
  const along = (angle: number) => ((((angle - begin) * way) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const turn = along(angleOf(to));
  const quarters = [
    point(centre.x + r, centre.y),
    point(centre.x, centre.y + r),
    point(centre.x - r, centre.y),
    point(centre.x, centre.y - r),
  ];
  return quarters.filter((_, i) => along((i * Math.PI) / 2) <= turn);
}

/**
 * The box round the outline once scaled. Exact for lines and arcs. A curve is taken by its handles, which it never goes
 * past, so the box may be larger than the shape but is never smaller.
 */
export function boundsOf({ start, segments }: Outline, scale: number): Box {
  let [left, top, right, bottom] = [start.x, start.y, start.x, start.y];
  const take = ({ x, y }: Point) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  };
  let from = start;
  for (const s of segments) {
    take(s.to);
    if (s.kind === 'arc') arcExtremes(from, s).forEach(take);
    if (s.kind === 'curve') [s.c1, s.c2].forEach(take);
    from = s.to;
  }
  return { x: left * scale, y: top * scale, width: (right - left) * scale, height: (bottom - top) * scale };
}

export function toPath(outline: Outline, scale: number): string {
  const at = (p: Point) => `${tidy(p.x * scale)} ${tidy(p.y * scale)}`;
  const parts = outline.segments.map((s) => {
    switch (s.kind) {
      case 'line':
        return `L${at(s.to)}`;
      case 'arc':
        return `A${tidy(s.radius * scale)} ${tidy(s.radius * scale)} 0 0 ${s.clockwise ? 1 : 0} ${at(s.to)}`;
      case 'curve':
        return `C${at(s.c1)} ${at(s.c2)} ${at(s.to)}`;
    }
  });
  const holes = (outline.holes ?? []).map((hole) => toPath(hole, scale));
  return `M${at(outline.start)}${parts.join('')}Z${holes.join('')}`;
}
