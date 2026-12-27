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
  return `M${at(outline.start)}${parts.join('')}Z`;
}
