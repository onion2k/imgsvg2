/**
 * Two pictures in the tiles of the first, as the engine needs them: the match, worked at a little at a time, and what
 * there is to draw at any moment between the one and the other.
 */
import type { Sampler, Pixels } from '../core/image';
import type { DrawnTile, Scene } from '../core/mosaic';
import { joined, moving, pathOf, type Motion } from '../core/movement';
import { laySecond, matcher, rebuilt, type Rebuilt } from '../core/rebuild';
import type { Settings } from '../core/settings';

/** Swaps between looks at the clock: well under a millisecond. */
const TURN = 2000;

export interface Pair {
  /** The first picture's tiles with the stamps of both, to be shown before any of `at` is drawn. */
  readonly scene: Scene;
  /** Goes up whenever what is drawn at a moment comes to differ. */
  readonly version: number;
  /**
   * The tiles from 0, the first picture, to 1, the second made from them, recoloured so far towards its colours. Good
   * until it is next asked.
   */
  at(moment: number, motion: Motion, recolour?: number): readonly DrawnTile[];
  /** Works at the match for so long, in milliseconds, and says whether it is finished. */
  finish(ms: number): boolean;
  /** The second picture as it is made just now. */
  still(recolour?: number): Scene;
}

export function pairOf(
  from: Scene,
  { image, sample }: { readonly image: Pixels; readonly sample: Sampler },
  settings: Settings,
): Pair {
  const to = laySecond(image, settings, sample);
  const both = joined(from, to);
  const match = matcher(from, to, settings.seed);
  let finished = false;
  let version = 0;
  let made: { recolour: number; rebuilt: Rebuilt } | undefined;
  let path: { kind: string; recolour: number; at: (moment: number) => readonly DrawnTile[] } | undefined;
  const now = (recolour: number) => {
    if (made?.recolour !== recolour) made = { recolour, rebuilt: rebuilt(from, to, match.source, recolour) };
    return made.rebuilt;
  };
  return {
    scene: { ...to, finest: Math.min(from.finest, to.finest), stamps: both.stamps, tiles: from.tiles },
    get version() {
      return version;
    },
    at(moment, motion, recolour = 0) {
      // Not made again for a change to how long they take, which says only when each moment is.
      const kind = pathOf(motion);
      if (path?.kind !== kind || path.recolour !== recolour)
        path = { kind, recolour, at: moving(from, now(recolour), both, motion, settings.seed) };
      return path.at(moment);
    },
    finish(ms) {
      if (finished) return true;
      const until = performance.now() + ms;
      do finished = match.work(TURN);
      while (!finished && performance.now() < until);
      if (finished) {
        // Only now, or the picture would seethe while it was worked at.
        made = undefined;
        path = undefined;
        version++;
      }
      return finished;
    },
    still: (recolour = 0) => now(recolour).scene,
  };
}
