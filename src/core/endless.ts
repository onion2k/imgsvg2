/**
 * What a tiling that never repeats is to the rest: a few kinds of tile, each turned a few ways, and a way to find the
 * ones about any place. There is no patch and there are no steps, so `cover` in tilings.ts cannot lay it.
 */
import { point, type Point } from './outline';
import { FURTHEST, type Box, type Placed } from './tilings';

export interface Endless {
  readonly name: string;
  readonly description: string;
  /** Each kind of tile, by its corners about its centre, lying with its long side level. The average area is 1. */
  readonly kinds: readonly (readonly Point[])[];
  /** Each kind each way it is turned, in degrees. */
  readonly tiles: readonly { readonly kind: number; readonly turn: number }[];
  /** Whether its sides can be bent, as soft.ts does. */
  readonly softens?: true;
  /**
   * Hands over every tile whose centre is within so far, across and down, of the place the seed picks out, given about
   * that place. They come in the same order however far is asked for.
   */
  readonly find: (
    across: number,
    down: number,
    seed: number,
    put: (x: number, y: number, tile: number) => void,
  ) => void;
}

/** So that which part of a tiling is shown is not drawn from the same chances as its shades. */
export const APART = 0x3c6ef372;

export function turned(corners: readonly Point[], degrees: number): Point[] {
  const angle = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return corners.map(({ x, y }) => point(x * c - y * s, x * s + y * c));
}

export const cornersOf = ({ kinds, tiles }: Endless): Point[][] =>
  tiles.map(({ kind, turn }) => turned(kinds[kind]!, turn));

/**
 * As `cover` does for a patch: what shows in the rectangle, then what could stray into it, each in a settled order. Tiles
 * whose sides are bent reach further, and those that show only for that come after the rest: `boxes` are round those.
 */
export function coverEndless(
  tiling: Endless,
  {
    across,
    down,
    seed,
    grown,
    strays,
    boxes,
  }: { across: number; down: number; seed: number; grown: number; strays: boolean; boxes?: readonly Box[] | undefined },
): Placed[] {
  const most = (sizes: number[]) => grown * Math.max(...sizes);
  const sizes = cornersOf(tiling).map((corners, tile) => {
    const box = boxes?.[tile];
    // As far as it goes whichever way it is turned.
    const reach = most([
      ...corners.map(({ x, y }) => Math.hypot(x, y)),
      ...(box ? [Math.hypot(Math.max(-box.left, box.right), Math.max(-box.top, box.bottom))] : []),
    ]);
    return {
      left: most(corners.map(({ x }) => -x)),
      right: most(corners.map(({ x }) => x)),
      up: most(corners.map(({ y }) => -y)),
      down: most(corners.map(({ y }) => y)),
      reach: reach + FURTHEST,
    };
  });
  const beyond = Math.max(...sizes.map(({ reach }) => reach)) - (strays ? 0 : FURTHEST);
  // A tile that only touches the edge does not show; the sliver keeps rounding from letting it in.
  const sliver = 1e-9;
  const within = (at: number, before: number, after: number, size: number) =>
    at + after > sliver && at - before < size - sliver;

  const shown: Placed[] = [];
  const round: Placed[] = [];
  // About the middle, so that changing the detail closes in on the same part.
  tiling.find(across / 2 + beyond, down / 2 + beyond, seed, (fromMiddle, below, tile) => {
    const x = fromMiddle + across / 2;
    const y = below + down / 2;
    const size = sizes[tile]!;
    if (within(x, size.left, size.right, across) && within(y, size.up, size.down, down)) shown.push({ x, y, tile });
    else if (strays) {
      if (within(x, size.reach, size.reach, across) && within(y, size.reach, size.reach, down))
        round.push({ x, y, tile });
    } else if (boxes) {
      const box = boxes[tile]!;
      const [left, right, up, below] = [-box.left, box.right, -box.top, box.bottom].map((size) => size * grown) as [
        number,
        number,
        number,
        number,
      ];
      if (within(x, left, right, across) && within(y, up, below, down)) round.push({ x, y, tile });
    }
  });
  // Not spread into a push: there can be more than a call takes.
  return round.length ? shown.concat(round) : shown;
}
