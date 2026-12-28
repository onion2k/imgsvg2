/**
 * Truchet tiles: a square with two lines through it, each from the middle of one side to the middle of the next. However
 * its neighbours are turned the lines go on into them, so turning the squares changes only how the lines run: chance makes
 * a maze of it, and a flow can steer them.
 */
import { strandOutline, type Corners, type Way } from './hilbert';
import { point, polygon, type Outline } from './outline';

/** Whether a square's lines fall from left to right, as a backslash does, or rise. There is no third way to turn it. */
export type Falls = boolean;

/** Which sides each line goes out by. */
const SIDES: Record<'falls' | 'rises', readonly (readonly [Way, Way])[]> = {
  falls: [[0, 3], [1, 2]], // prettier-ignore
  rises: [[0, 1], [2, 3]], // prettier-ignore
};

/** How thick the two lines of a square could be before they touch in its middle. */
export const ROOM: Record<Corners, number> = { round: Math.SQRT2 - 1, square: Math.SQRT1_2 };

/** The two lines, in a square of 1 about its centre. `past` is how far they run on under the next square's. */
export function linesThrough(falls: Falls, corners: Corners, thickness: number, past: number): Outline[] {
  return SIDES[falls ? 'falls' : 'rises'].map((ways) =>
    corners === 'round'
      ? strandOutline(ways, { width: 1, height: 1, corners, thickness, past })
      : straight(ways, thickness, past),
  );
}

/**
 * A straight line between two sides, cut off along them, so that it meets the next square's whichever way that goes. What
 * runs on past the side narrows as it goes, or a corner of it would show beside a line that turns there.
 */
function straight([one, other]: readonly [Way, Way], thickness: number, past: number): Outline {
  // About the corner of the square that the line cuts off, which way in is along each side.
  const across = one === 0 || other === 0 ? -1 : 1;
  const down = one === 1 || other === 1 ? -1 : 1;
  const half = thickness * Math.SQRT1_2;
  const [near, far] = [0.5 - half, 0.5 + half];
  const on = Math.min(past, half * 0.9);
  const corners = [
    [near, 0],
    [near + on, -on],
    [far - on, -on],
    [far, 0],
    [0, far],
    [-on, far - on],
    [-on, near + on],
    [0, near],
  ] as const;
  return polygon(corners.map(([u, v]) => point(across * (u - 0.5), down * (v - 0.5))));
}

/**
 * How to turn a square for its lines to run along a direction, in degrees clockwise from level. Near a slant every square
 * is turned to it. Near level they take turns along the row, and near upright down the column, so that a line goes up as
 * often as down and runs between.
 */
export function fallsAlong(angle: number, column: number, row: number): Falls {
  const twice = (angle * Math.PI) / 90;
  const slant = Math.sin(twice);
  if (Math.abs(slant) > Math.SQRT1_2) return slant > 0;
  return (Math.cos(twice) > 0 ? column : row) % 2 === 1;
}
