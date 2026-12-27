/**
 * A complete jigsaw: flat round the outside, and a tab in every edge between two pieces. Both pieces draw the edge from
 * the same circles, one from each side, so they fit whatever the gap.
 */
import type { Grid } from './grid';
import { point, type Outline, type Point, type Segment } from './outline';
import type { Random } from './random';

export const TABS = { random: 'Random', regular: 'Regular' } as const;
export type Tabs = keyof typeof TABS;

/** What one side of a piece has: a tab of its own, a socket for its neighbour's, or neither. */
export type Side = 'tab' | 'socket' | 'flat';
/** Top, right, bottom, left. */
export type Sides = readonly [Side, Side, Side, Side];

/** Every piece's sides, row by row. */
export function cutPieces({ columns, rows }: Grid, tabs: Tabs, random: Random): Sides[] {
  // Whether the piece to the left, or above, owns the tab in the edge after it.
  const cut = (lean: number) =>
    Array.from({ length: columns * rows }, (_, i) => {
      const luck = random() < 0.5;
      return tabs === 'random' ? luck : ((i % columns) + Math.floor(i / columns)) % 2 === lean;
    });
  const rightOwned = cut(0);
  const belowOwned = cut(1);
  const side = (owned: boolean): Side => (owned ? 'tab' : 'socket');
  return rightOwned.map((_, i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    return [
      row === 0 ? 'flat' : side(!belowOwned[i - columns]),
      column === columns - 1 ? 'flat' : side(rightOwned[i]!),
      row === rows - 1 ? 'flat' : side(belowOwned[i]!),
      column === 0 ? 'flat' : side(!rightOwned[i - 1]),
    ];
  });
}

/**
 * The tab, from the radius of its head: a circle standing off the edge, joined to it by a smaller circle in the crook of
 * each side. All measured from the middle of the edge. Moving an edge made of circles in or out only changes their
 * radii, so the gap is exactly as wide round the tab as along the straight.
 */
function tab(head: number) {
  const crook = 0.4 * head;
  const stand = 1.38 * head;
  const foot = Math.sqrt((head + crook) ** 2 - (stand - crook) ** 2);
  return { head, crook, stand, foot };
}

/**
 * Whether there is room for tabs at all. A wide gap eats a tab's neck from both sides, and pushes the sockets of one
 * piece into each other; past that the pieces are cut straight.
 */
function hasRoom({ head, crook, stand, foot }: ReturnType<typeof tab>, { width, height }: Grid, gap: number): boolean {
  const neck = foot - crook - gap;
  const besideEachOther = Math.hypot(width / 2 - stand, height / 2 - stand) - 2 * (head + gap);
  const acrossFromEachOther = Math.min(width, height) - 2 * (stand + head + gap);
  return Math.min(neck, besideEachOther, acrossFromEachOther) > 0.01;
}

/** One piece about its centre, pulled in by `gap`. `size` is the radius of a tab's head, as a part of the piece. */
export function pieceOutline(sides: Sides, grid: Grid, size: number, gap: number): Outline {
  const { width, height } = grid;
  const least = Math.min(width, height);
  const pulled = Math.min(gap, least / 4);
  const shape = tab(size * least);
  const room = hasRoom(shape, grid, pulled);
  const corner = point(width / 2 - pulled, height / 2 - pulled);

  const segments = sides.flatMap((side, quarter): Segment[] => {
    const [half, out] = quarter % 2 ? [corner.y, width / 2] : [corner.x, height / 2];
    /** From along this side and outward from its true edge, to the page. Clockwise: right, down, left, up. */
    const at = (along: number, outward: number): Point => {
      let [x, y] = [along, -(out + outward)];
      for (let i = 0; i < quarter; i++) [x, y] = [-y, x];
      return point(x, y);
    };
    const end: Segment = { kind: 'line', to: at(half, -pulled) };
    if (side === 'flat' || !room) return [end];

    // Worked out as a tab. A socket is the same edge seen from the other side: mirrored, and pulled the other way.
    const facing = side === 'tab' ? 1 : -1;
    const pull = pulled * facing;
    const head = shape.head - pull;
    const crook = shape.crook + pull;
    const arc = (along: number, outward: number, radius: number, clockwise: boolean): Segment => ({
      kind: 'arc',
      to: at(along, outward * facing),
      radius,
      clockwise: clockwise === (facing === 1),
    });
    const top = arc(0, shape.stand + head, head, true);
    if (crook <= 0) {
      // The gap is wider than the crook is round, and the head runs straight into the edge.
      const foot = Math.sqrt(head ** 2 - (shape.stand + pull) ** 2);
      return [{ kind: 'line', to: at(-foot, -pulled) }, top, arc(foot, -pull, head, true), end];
    }
    const share = head / (shape.head + shape.crook);
    const neck = shape.foot * share;
    const rise = shape.stand - (shape.stand - shape.crook) * share;
    return [
      { kind: 'line', to: at(-shape.foot, -pulled) },
      arc(-neck, rise, crook, false),
      top,
      arc(neck, rise, head, true),
      arc(shape.foot, -pull, crook, false),
      end,
    ];
  });
  return { start: point(-corner.x, -corner.y), segments };
}
