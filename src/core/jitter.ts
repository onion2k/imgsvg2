/**
 * How far each tile strays from its pattern by chance. It has a stream of chance to itself: drawn from the one the
 * shades come from, it would reshuffle every mosaic already shared as a link.
 */
import { seeded } from './random';

export interface JitterOptions {
  /** How far a tile may move across and down, as a percentage of a tile. */
  readonly scatter: number;
  /** How far a tile may turn either way, in degrees. */
  readonly twist: number;
  /** How much smaller a tile may be drawn, as a percentage. */
  readonly shrink: number;
}

export interface Stray {
  /** In tiles. */
  readonly x: number;
  readonly y: number;
  /** Degrees clockwise. */
  readonly turn: number;
  /** What its size is multiplied by. */
  readonly scale: number;
}

/** Sets this stream apart from every other grown from the same seed. */
const APART = 0x2f6e2b1;

/** Gives the next tile's stray each time it is asked. */
export function jitter({ scatter, twist, shrink }: JitterOptions, seed: number): () => Stray {
  const random = seeded(seed ^ APART);
  const eitherWay = (most: number) => (random() * 2 - 1) * most;
  // All four are always drawn, and in this order, so that one setting does not reshuffle another.
  return () => ({
    x: eitherWay(scatter / 100),
    y: eitherWay(scatter / 100),
    turn: eitherWay(twist),
    scale: 1 - (random() * shrink) / 100,
  });
}
