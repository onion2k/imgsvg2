/** What the tiles do while a picture stands: they swell, or shine, and never leave their places. */
import { channel, type DrawnTile, type Scene } from './mosaic';
import { restingLuck, type Live } from './movement';
import { SHAPES, type ShapeId } from './shapes';

export type IdleId = 'none' | 'ripple' | 'breathe' | 'shimmer';

export const IDLES: Record<IdleId, string> = {
  none: 'Nothing',
  ripple: 'Ripple',
  breathe: 'Breathe',
  shimmer: 'Shimmer',
};

/** A place in the picture, from 0 to 1 each way. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

const TAU = 2 * Math.PI;

/** How long each takes to come round, in seconds, as near as goes into the whole a whole number of times. */
const PERIODS: Record<Exclude<IdleId, 'none'>, number> = { ripple: 4 / 3, breathe: 2, shimmer: 2 };

/** At their strongest: how much larger and smaller a ring is, how much smaller a breath, and how many levels a shine. */
const [SWELLS, SHRINKS, SHINES] = [0.45, 0.55, 55];
/** From ring to ring, and from shine to shine, in lengths of the longer side. */
const [RINGS, BANDS] = [0.28, 0.5];

/** What a shape can do of it: lines that are joined come apart if any piece of them changes its size. */
export const idleFor = (how: IdleId, shape: ShapeId): IdleId =>
  SHAPES[shape].joined && how !== 'shimmer' ? 'none' : how;

/** How many times it comes round in so many seconds: whole, so that what loops closes. */
export const timesRound = (how: IdleId, seconds: number): number =>
  how === 'none' ? 0 : Math.max(1, Math.round(seconds / PERIODS[how]));

/**
 * The tiles of a scene, wherever they are just now, as they are at a phase, of which 1 is once round, and so strongly,
 * from 0 to 1. What it gives is good until it is next asked, and what it is given is left as it was.
 */
export function idling(
  { width, height }: Scene,
  how: IdleId,
  about: Spot,
): (tiles: readonly DrawnTile[], phase: number, much: number, spot?: Spot) => readonly DrawnTile[] {
  const longer = Math.max(width, height);
  /** Kept and rewritten, as there can be 60,000 of them to a frame. */
  const kept: Live[] = [];
  const given: DrawnTile[] = [];

  return (tiles, phase, much, spot = about) => {
    if (how === 'none' || much <= 0) return tiles;
    const [middle, centre] = [spot.x * width, spot.y * height];
    given.length = tiles.length;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i]!;
      // The dot in the middle of a spiral must leave nothing bare.
      if (tile.fixed) {
        given[i] = tile;
        continue;
      }
      const now = (kept[i] ??= { ...tile });
      now.x = tile.x;
      now.y = tile.y;
      now.turn = tile.turn;
      now.scale = tile.scale;
      now.stamp = tile.stamp;
      now.r = tile.r;
      now.g = tile.g;
      now.b = tile.b;
      now.a = tile.a;
      now.shade = tile.shade;
      now.set = tile.set;
      now.fixed = tile.fixed;
      now.tip = tile.tip;
      now.luck = tile.luck;
      now.laid = tile.laid;
      given[i] = now;
      if (how === 'ripple') {
        const far = Math.hypot(tile.x - middle, tile.y - centre) / (longer * RINGS);
        now.scale *= 1 + SWELLS * much * Math.sin(TAU * (far - phase));
      } else if (how === 'breathe') {
        now.scale *= 1 - SHRINKS * much * (0.5 + 0.5 * Math.sin(TAU * (phase + (tile.luck ?? restingLuck(tile)))));
      } else {
        const along = (tile.x + 0.6 * tile.y) / (longer * BANDS);
        const by = SHINES * much * Math.sin(TAU * (along + 0.25 * (tile.luck ?? restingLuck(tile)) - phase));
        now.r = channel(tile.r + by);
        now.g = channel(tile.g + by);
        now.b = channel(tile.b + by);
      }
    }
    return given;
  };
}
