/**
 * One line through every cell of a grid, never crossing itself. A true Hilbert curve only fills a square with a power
 * of two to a side; the first version drew that, and squashed every picture into it. This is the same idea for any
 * rectangle: halve the longer way until what is left is a single row. (After Jakub Červený's "gilbert" curve.)
 */
import { point, type Outline, type Point, type Segment } from './outline';

export const CORNERS = { round: 'Round', square: 'Square' } as const;
export type Corners = keyof typeof CORNERS;

export interface Cell {
  readonly column: number;
  readonly row: number;
}

/** The cells in the order the line visits them. Each is beside the last so long as both counts are even. */
export function lineThrough(columns: number, rows: number): Cell[] {
  const cells: Cell[] = [];
  /** Fills the block that is `a` one way from (x, y) and `b` the other, and leaves by the far end of `a`. */
  const fill = (x: number, y: number, ax: number, ay: number, bx: number, by: number): void => {
    const long = Math.abs(ax + ay);
    const wide = Math.abs(bx + by);
    const [dax, day, dbx, dby] = [ax, ay, bx, by].map(Math.sign) as [number, number, number, number];
    if (wide === 1 || long === 1) {
      const [dx, dy] = wide === 1 ? [dax, day] : [dbx, dby];
      for (let i = 0; i < Math.max(long, wide); i++) cells.push({ column: x + i * dx, row: y + i * dy });
      return;
    }
    let [ax2, ay2, bx2, by2] = [ax, ay, bx, by].map((n) => Math.floor(n / 2)) as [number, number, number, number];
    if (2 * long > 3 * wide) {
      // Keep the halves even: an odd one would need a slanting step.
      if (Math.abs(ax2 + ay2) % 2 && long > 2) [ax2, ay2] = [ax2 + dax, ay2 + day];
      fill(x, y, ax2, ay2, bx, by);
      fill(x + ax2, y + ay2, ax - ax2, ay - ay2, bx, by);
      return;
    }
    if (Math.abs(bx2 + by2) % 2 && wide > 2) [bx2, by2] = [bx2 + dbx, by2 + dby];
    fill(x, y, bx2, by2, ax2, ay2);
    fill(x + bx2, y + by2, ax, ay, bx - bx2, by - by2);
    fill(x + ax - dax + bx2 - dbx, y + ay - day + by2 - dby, -bx2, -by2, ax2 - ax, ay2 - ay);
  };
  if (columns >= rows) fill(0, 0, columns, 0, 0, rows);
  else fill(0, 0, 0, rows, columns, 0);
  return cells;
}

/** A way out of a cell, in quarter turns clockwise: 0 right, 1 down, 2 left, 3 up. */
export type Way = 0 | 1 | 2 | 3;

export function wayTo(from: Cell, to: Cell): Way {
  if (to.row === from.row) return to.column > from.column ? 0 : 2;
  return to.row > from.row ? 1 : 3;
}

export interface Strand {
  /** The size of the cell. */
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  readonly corners: Corners;
  /** How far the line runs past the cell's edge, under the next piece, so that no seam shows between them. */
  readonly past: number;
}

/** The line's piece of one cell, about the cell's centre: where it goes out by two sides, or by one at either end. */
export function strandOutline(ways: readonly Way[], { width, height, thickness, corners, past }: Strand): Outline {
  const [first, second] = ways;
  if (first === undefined) throw new Error('A piece of the line has to go somewhere.');
  // Each piece is drawn going right, or right and down, and then turned.
  const turn = second !== undefined && (second + 1) % 4 === first ? second : first;
  const [toSide, toFoot] = turn % 2 ? [height / 2, width / 2] : [width / 2, height / 2];
  const at = (x: number, y: number): Point => {
    for (let i = 0; i < turn; i++) [x, y] = [-y, x];
    return point(x, y);
  };
  const line = (x: number, y: number): Segment => ({ kind: 'line', to: at(x, y) });
  const arc = (x: number, y: number, radius: number, clockwise: boolean): Segment => {
    return { kind: 'arc', to: at(x, y), radius, clockwise };
  };
  const half = thickness / 2;
  const right = toSide + past;
  const foot = toFoot + past;

  if (second === undefined) {
    const cap = corners === 'round' ? arc(0, -half, half, true) : line(-half, -half);
    const from = corners === 'round' ? 0 : -half;
    return { start: at(from, half), segments: [cap, line(right, -half), line(right, half)] };
  }
  if ((first + 2) % 4 === second) {
    return { start: at(-right, -half), segments: [line(right, -half), line(right, half), line(-right, half)] };
  }
  if (corners === 'square') {
    return {
      start: at(right, -half),
      segments: [line(-half, -half), line(-half, foot), line(half, foot), line(half, half), line(right, half)],
    };
  }
  const bend = Math.min(toSide, toFoot);
  return {
    start: at(right, -half),
    segments: [
      line(bend, -half),
      arc(-half, bend, bend + half, false),
      line(-half, foot),
      line(half, foot),
      line(half, bend),
      arc(bend, half, bend - half, true),
      line(right, half),
    ],
  };
}
